// SuperPNJ — client.test.ts — test unit ApiError + bentuk error OpenAPI §1.4.
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha.
// Yang diuji: normalisasi error (code + request_id), credentials: 'include',
// X-Request-Id, amplop { data }, 204, dan kegagalan jaringan. fetch di-mock
// per test; tidak ada request HTTP sungguhan.
import { afterEach, describe, expect, test } from 'bun:test'
import { ApiError, api, onSessionExpired, unwrapData } from './client'
import { isApiErrorBody } from '@superpnj/shared'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

function mockFetch(res: Response, capture?: { url?: string; init?: RequestInit }): void {
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (capture) {
      capture.url = url
      capture.init = init
    }
    return res
  }) as typeof fetch
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

describe('ApiError', () => {
  test('membawa status + code + requestId + message', () => {
    const e = new ApiError(409, 'CONFLICT_DETECTED', 'req_abc123', 'Ruangan sudah dipakai')
    expect(e.status).toBe(409)
    expect(e.code).toBe('CONFLICT_DETECTED')
    expect(e.requestId).toBe('req_abc123')
    expect(e.message).toBe('Ruangan sudah dipakai')
  })

  test('membawa details + alternatives + retryAfter', () => {
    const e = new ApiError(409, 'CONFLICT_DETECTED', 'req_1', 'Bentrok', [
      { field: 'jam_mulai', issue: 'overlap' },
    ], [{ tanggal: '2026-11-26', jam_mulai: '13:00', jam_selesai: '15:00' }])
    expect(e.details?.[0]?.field).toBe('jam_mulai')
    expect(e.alternatives?.[0]?.jam_mulai).toBe('13:00')
    const rate = new ApiError(429, 'RATE_LIMITED', 'req_2', 'Terlalu banyak', undefined, undefined, 60)
    expect(rate.retryAfter).toBe(60)
  })
})

describe('isApiErrorBody', () => {
  test('mengenali bentuk { error: { code, message }, request_id }', () => {
    expect(isApiErrorBody({ error: { code: 'NOT_FOUND', message: 'x' }, request_id: 'req_1' })).toBe(true)
  })
  test('menolak bentuk lain', () => {
    expect(isApiErrorBody({ message: 'x' })).toBe(false)
    expect(isApiErrorBody(null)).toBe(false)
  })
})

describe('api — credentials + request-id', () => {
  test('GET mengirim credentials:include + X-Request-Id', async () => {
    const capture: { url?: string; init?: RequestInit } = {}
    mockFetch(jsonResponse({ data: { ok: true } }), capture)
    await api.get('/api/v1/health')
    expect(capture.init?.credentials).toBe('include')
    const headers = capture.init?.headers as Record<string, string>
    expect(typeof headers['X-Request-Id']).toBe('string')
    expect(headers['X-Request-Id'].startsWith('req_')).toBe(true)
    expect(capture.url).toContain('/api/v1/health')
  })

  test('POST mengirim JSON + credentials:include', async () => {
    const capture: { url?: string; init?: RequestInit } = {}
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      capture.init = init
      return jsonResponse({ data: {} })
    }) as typeof fetch
    await api.post('/api/v1/auth/login', { email: 'a@b.c', password: 'x' })
    expect(capture.init?.credentials).toBe('include')
    expect(capture.init?.method).toBe('POST')
    expect(JSON.parse(String(capture.init?.body)).email).toBe('a@b.c')
  })
})

describe('api — normalisasi error OpenAPI §1.4', () => {
  test('error {error:{code,message},request_id} → ApiError (request_id body menang)', async () => {
    mockFetch(
      jsonResponse(
        { error: { code: 'CONFLICT_DETECTED', message: 'Bentrok' }, request_id: 'req_body123' },
        409,
        { 'x-request-id': 'req_header999' },
      ),
    )
    try {
      await api.get('/api/v1/x')
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError)
      const err = e as ApiError
      expect(err.status).toBe(409)
      expect(err.code).toBe('CONFLICT_DETECTED')
      expect(err.requestId).toBe('req_body123')
      expect(err.message).toBe('Bentrok')
    }
  })

  test('tanpa request_id di body → pakai header x-request-id', async () => {
    mockFetch(
      jsonResponse({ error: { code: 'NOT_FOUND', message: 'Tidak ada' } }, 404, {
        'x-request-id': 'req_hdr42',
      }),
    )
    try {
      await api.get('/api/v1/x')
      expect.unreachable()
    } catch (e) {
      expect((e as ApiError).requestId).toBe('req_hdr42')
      expect((e as ApiError).code).toBe('NOT_FOUND')
    }
  })

  test('details + alternatives ikut dinormalisasi', async () => {
    mockFetch(
      jsonResponse(
        {
          error: {
            code: 'CONFLICT_DETECTED',
            message: 'Bentrok',
            details: [{ field: 'jam_mulai', issue: 'overlap' }],
            alternatives: [{ tanggal: '2026-11-27', jam_mulai: '10:00', jam_selesai: '12:00' }],
          },
          request_id: 'req_9',
        },
        409,
      ),
    )
    try {
      await api.get('/api/v1/x')
      expect.unreachable()
    } catch (e) {
      const err = e as ApiError
      expect(err.details?.[0]?.field).toBe('jam_mulai')
      expect(err.alternatives?.[0]?.tanggal).toBe('2026-11-27')
    }
  })

  test('429 membawa retryAfter dari header Retry-After', async () => {
    mockFetch(
      jsonResponse({ error: { code: 'RATE_LIMITED', message: 'Kebanyakan' }, request_id: 'req_r' }, 429, {
        'retry-after': '60',
      }),
    )
    try {
      await api.get('/api/v1/x')
      expect.unreachable()
    } catch (e) {
      expect((e as ApiError).retryAfter).toBe(60)
    }
  })

  test('problem+json (RFC 9457) dipetakan ke kode kontrak', async () => {
    mockFetch(
      new Response(JSON.stringify({ type: 'about:blank', title: 'Not Found', status: 404, detail: 'Route tidak ada' }), {
        status: 404,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    )
    try {
      await api.get('/api/v1/x')
      expect.unreachable()
    } catch (e) {
      expect((e as ApiError).code).toBe('NOT_FOUND')
      expect((e as ApiError).message).toBe('Route tidak ada')
    }
  })

  test('body bukan JSON pada 500 → INTERNAL_ERROR', async () => {
    mockFetch(new Response('<!doctype html>error', { status: 500 }))
    try {
      await api.get('/api/v1/x')
      expect.unreachable()
    } catch (e) {
      expect((e as ApiError).code).toBe('INTERNAL_ERROR')
      expect((e as ApiError).status).toBe(500)
    }
  })

  test('fetch melempar (jaringan mati) → UPSTREAM_UNAVAILABLE status 0', async () => {
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    try {
      await api.get('/api/v1/x')
      expect.unreachable()
    } catch (e) {
      expect((e as ApiError).code).toBe('UPSTREAM_UNAVAILABLE')
      expect((e as ApiError).status).toBe(0)
      expect((e as ApiError).requestId.startsWith('req_')).toBe(true)
    }
  })
})

describe('api — amplop { data }', () => {
  test('getData membuka amplop { data }', async () => {
    mockFetch(jsonResponse({ data: { id: 'u1', nama: 'Rani' } }))
    const me = await api.getData<{ id: string; nama: string }>('/api/v1/auth/me')
    expect(me.id).toBe('u1')
    expect(me.nama).toBe('Rani')
  })

  test('getList membuka amplop { data: [], meta }', async () => {
    mockFetch(
      jsonResponse({
        data: [{ id: '1' }],
        meta: { page: 1, per_page: 20, total: 1, total_pages: 1 },
      }),
    )
    const { items, meta } = await api.getList<{ id: string }>('/api/v1/laporan')
    expect(items).toHaveLength(1)
    expect(meta?.total).toBe(1)
  })

  test('unwrapData toleran bila body sudah resource langsung', () => {
    expect(unwrapData({ id: 'u1' })).toEqual({ id: 'u1' })
    expect(unwrapData({ data: { id: 'u2' } })).toEqual({ id: 'u2' })
  })

  test('204 No Content → null', async () => {
    mockFetch(new Response(null, { status: 204 }))
    expect(await api.del('/api/v1/x')).toBeNull()
  })
})

describe('api — penanganan 401 sesi mati (Fase 4)', () => {
  // Antrean respons fetch berurutan (request asli → revalidasi → retry).
  function mockFetchQueue(responses: Response[]): Array<{ url: string; init?: RequestInit }> {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    let i = 0
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      const res = responses[Math.min(i, responses.length - 1)]
      i += 1
      return res
    }) as typeof fetch
    return calls
  }

  function unauthorizedResponse(): Response {
    return jsonResponse(
      { error: { code: 'UNAUTHORIZED', message: 'Sesi tidak valid' }, request_id: 'req_sesi' },
      401,
    )
  }

  const unsubscribers: Array<() => void> = []
  function subscribe(counter: { n: number }): void {
    unsubscribers.push(onSessionExpired(() => {
      counter.n += 1
    }))
  }

  afterEach(() => {
    while (unsubscribers.length > 0) unsubscribers.pop()?.()
  })

  test('401 pada endpoint data + revalidasi gagal → subscriber diberitahu + ApiError 401', async () => {
    const counter = { n: 0 }
    subscribe(counter)
    const calls = mockFetchQueue([unauthorizedResponse(), unauthorizedResponse()])
    try {
      await api.get('/api/v1/perpustakaan/buku')
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError)
      expect((e as ApiError).status).toBe(401)
      expect((e as ApiError).code).toBe('UNAUTHORIZED')
    }
    expect(counter.n).toBe(1)
    expect(calls).toHaveLength(2)
    expect(calls[0]?.url).toContain('/api/v1/perpustakaan/buku')
    expect(calls[1]?.url).toContain('/api/v1/auth/me')
  })

  test('401 + revalidasi sukses → request diulang sekali dan berhasil, tanpa notifikasi', async () => {
    const counter = { n: 0 }
    subscribe(counter)
    const calls = mockFetchQueue([
      unauthorizedResponse(),
      jsonResponse({ data: { id: 'u1', nama: 'Rani' } }),
      jsonResponse({ data: { ok: true } }),
    ])
    const result = await api.get<{ data: { ok: boolean } }>('/api/v1/x')
    expect(result.data.ok).toBe(true)
    expect(counter.n).toBe(0)
    expect(calls).toHaveLength(3)
    expect(calls[1]?.url).toContain('/api/v1/auth/me')
    expect(calls[2]?.url).toContain('/api/v1/x')
  })

  test('401 pada /auth/me → tanpa revalidasi, tanpa notifikasi', async () => {
    const counter = { n: 0 }
    subscribe(counter)
    const calls = mockFetchQueue([unauthorizedResponse()])
    try {
      await api.getData('/api/v1/auth/me')
      expect.unreachable()
    } catch (e) {
      expect((e as ApiError).status).toBe(401)
    }
    expect(counter.n).toBe(0)
    expect(calls).toHaveLength(1)
  })

  test('401 pada /auth/login → tanpa revalidasi, tanpa notifikasi', async () => {
    const counter = { n: 0 }
    subscribe(counter)
    const calls = mockFetchQueue([unauthorizedResponse()])
    try {
      await api.post('/api/v1/auth/login', { email: 'a@b.c', password: 'salah' })
      expect.unreachable()
    } catch (e) {
      expect((e as ApiError).status).toBe(401)
    }
    expect(counter.n).toBe(0)
    expect(calls).toHaveLength(1)
  })

  test('unsubscribe menghentikan notifikasi', async () => {
    const counter = { n: 0 }
    const unsub = onSessionExpired(() => {
      counter.n += 1
    })
    unsub()
    mockFetchQueue([unauthorizedResponse(), unauthorizedResponse()])
    try {
      await api.get('/api/v1/x')
      expect.unreachable()
    } catch (e) {
      expect((e as ApiError).status).toBe(401)
    }
    expect(counter.n).toBe(0)
  })
})
