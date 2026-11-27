// SuperPNJ — src/core/telemetry.test.ts — POST /api/v1/telemetry/client-error,
// temuan putaran 3 Fase 2:
//   #1 (MEDIUM): cookie/Bearer PALSU -> 401 (derive auth), bukan 202.
//   #2 (MEDIUM): isi laporan (message/stack/route/url) DICATAT di log, bukan dibuang.
//   N3: requestContext membaca status dari raw Response (429, bukan 200).
//   N4: OpenAPI punya summary/tags/description/requestBody + 422/429 membawa request_id.
//   B2(a): 401 pra-cek tercatat di metrics (status_counts).
// Route test via app.handle (tanpa port) + harness standalone observabilityPlugin
// (dengan `auth` diinjeksikan — sama seperti app.ts). Bun test.

import { afterAll, describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'
import { AppError } from '../errors'
import { auth } from './auth'
import { generateApiKey } from './api-keys-auth'
import { getSql } from './db'
import {
  Logger,
  metricsStore,
  observabilityPlugin,
  resetClientErrorRateLimit,
  telemetryPlugin,
} from './logger'
import { MetricsStore } from './metrics'
import {
  MHS2_USER_ID,
  MHS_USER_ID,
  bodyInit,
  cleanupSessionTokens,
  expectErrorEnvelope,
  expectRequestId,
  expectUnauthenticated,
  reqJson,
  sessionCookie,
  skipDb,
  skipRoutes,
  uuid,
  type ReqResult,
} from '../modules/facility/facility.helpers.test'

export const BASE = 'http://localhost'

type SqlFn = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Array<Record<string, unknown>>>

// --- Probe lokal -----------------------------------------------------------

async function probeTelemetry(): Promise<{ appOk: boolean; routes: boolean; db: boolean }> {
  const p = { appOk: false, routes: false, db: false }
  let app: { handle: (req: Request) => Promise<Response> } | null = null
  try {
    const mod = (await import('../app')) as { app: { handle: (req: Request) => Promise<Response> } }
    app = mod.app
    p.appOk = true
  } catch {
    return p
  }
  try {
    const res = await app.handle(
      new Request(`${BASE}/api/v1/telemetry/client-error`, { method: 'POST' }),
    )
    // Route ADA bila bukan 404 (tanpa auth -> 401 pra-cek).
    p.routes = res.status !== 404
  } catch {
    p.routes = false
  }
  try {
    const { pingDb } = (await import('./db')) as typeof import('./db')
    p.db = await pingDb()
  } catch {
    p.db = false
  }
  return p
}

const probe = await probeTelemetry()
const skipTelemetryApp = skipRoutes || !probe.appOk || !probe.routes
const skipTelemetryDb = skipDb || skipTelemetryApp || !probe.db

// --- Harness standalone (plugin + auth asli, tanpa app.ts) -----------------
// Logger penangkap: menegaskan isi laporan masuk ke baris log (temuan #2).

function buildHarness() {
  const lines: string[] = []
  const log = new Logger({ level: 'info', write: (l) => lines.push(l) })
  const store = new MetricsStore()
  const app = new Elysia()
    .use(observabilityPlugin({ log, metricsStore: store }))
    // onError aplikasi (meniru app.ts): AppError -> envelope §1.4.
    // Didaftarkan SEBELUM .use(telemetryPlugin) — seperti app.ts (onError
    // global sebelum modul): route plugin yang dipakai sesudah onError-lah
    // yang mendapat envelope ini untuk error derive/validasi (temuan
    // putaran 3 #1, lanjutan — probe P1/P3 vs P2/P4).
    .onError(({ error, set }) => {
      const status =
        error instanceof AppError
          ? error.status
          : typeof (error as { status?: unknown })?.status === 'number'
            ? (error as { status: number }).status
            : 500
      const code =
        error instanceof AppError
          ? error.code
          : status === 404
            ? 'NOT_FOUND'
            : status === 400
              ? 'VALIDATION_ERROR'
              : 'INTERNAL_ERROR'
      set.status = status
      return {
        error: { code, message: error instanceof Error ? error.message : 'Terjadi kesalahan' },
        request_id: 'req_test',
      }
    })
    .use(telemetryPlugin({ log, auth }))
    // Route Response mentah 429 (temuan N3): requestContext harus mencatat
    // 429 dari responseValue, bukan 200 dari set.status.
    .get('/raw-429', () => new Response('terlalu banyak', { status: 429 }))
  const parsed = () => lines.map((l) => JSON.parse(l) as Record<string, unknown>)
  const frontendLines = () => parsed().filter((l) => l.module === 'frontend')
  return { app, lines, parsed, frontendLines, store }
}

const TELEMETRY = '/api/v1/telemetry/client-error'

function telemetryInit(
  body: unknown,
  opts: { cookie?: string; bearer?: string; ip?: string } = {},
): RequestInit {
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(opts.cookie ? { cookie: opts.cookie } : {}),
      ...(opts.bearer ? { authorization: `Bearer ${opts.bearer}` } : {}),
      ...(opts.ip ? { 'x-real-ip': opts.ip } : {}),
    },
    body: JSON.stringify(body),
  }
}

const cookies: string[] = []
const keyIds: string[] = []

async function cookieFor(userId: string, role: 'mahasiswa' | 'dosen'): Promise<string> {
  const c = await sessionCookie(userId, role)
  cookies.push(c)
  return c
}

/** Sisipkan baris key langsung via SQL (bypass rate-limit pembuatan key). */
async function sisipkanKunci(userId: string): Promise<{ id: string; key: string }> {
  const sql = getSql() as unknown as SqlFn
  const { key, keyPrefix, keyHash } = generateApiKey()
  const rows = await sql`
    INSERT INTO api_keys (user_id, nama, key_prefix, key_hash)
    VALUES (${userId}, 'Kunci uji telemetry', ${keyPrefix}, ${keyHash})
    RETURNING id`
  const id = String(rows[0]?.id)
  keyIds.push(id)
  return { id, key }
}

afterAll(async () => {
  try {
    const sql = getSql() as unknown as SqlFn
    for (const id of keyIds) {
      await sql`DELETE FROM api_keys WHERE id = ${id}`
    }
  } catch {
    // best-effort
  }
  await cleanupSessionTokens(cookies)
})

describe('telemetry — probe lingkungan', () => {
  test('probe: app + route telemetry + DB terdokumentasi', () => {
    console.log(
      `[telemetry] probe appOk=${probe.appOk} routes=${probe.routes} db=${probe.db} ` +
        `skipRoutes=${skipRoutes} skipDb=${skipDb}`,
    )
    expect(typeof probe.appOk).toBe('boolean')
  })
})

describe('POST /api/v1/telemetry/client-error — auth (temuan putaran 3 #1) [app penuh]', () => {
  test.skipIf(skipTelemetryApp)('tanpa auth -> 401 (pra-cek)', async () => {
    const { status, body, headers } = await reqJson(
      TELEMETRY,
      bodyInit('POST', { message: 'x' }),
    )
    expect(status).toBe(401)
    expectUnauthenticated(body)
    expectRequestId(headers)
  })

  test.skipIf(skipTelemetryDb)('cookie PALSU -> 401 (derive memvalidasi sesi, bukan sekadar ada)', async () => {
    resetClientErrorRateLimit()
    const { status, body } = await reqJson(
      TELEMETRY,
      bodyInit('POST', { message: 'x' }, '__Host-sid=palsu123', { 'x-real-ip': '10.7.7.1' }),
    )
    expect(status).toBe(401)
    expectUnauthenticated(body)
  })

  test.skipIf(skipTelemetryDb)('Bearer PALSU -> 401 (derive memvalidasi key, bukan sekadar ada)', async () => {
    resetClientErrorRateLimit()
    const { status, body } = await reqJson(
      TELEMETRY,
      bodyInit('POST', { message: 'x' }, undefined, {
        authorization: 'Bearer spnj_palsu1234567890',
        'x-real-ip': '10.7.7.2',
      }),
    )
    expect(status).toBe(401)
    expectUnauthenticated(body)
  })

  test.skipIf(skipTelemetryDb)('cookie sesi SAH -> 202 { ok: true, request_id }', async () => {
    resetClientErrorRateLimit()
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { status, body, headers } = await reqJson(
      TELEMETRY,
      bodyInit('POST', { message: 'Gagal memuat jadwal' }, mhs, { 'x-real-ip': '10.7.7.3' }),
    )
    expect(status).toBe(202)
    const b = body as { ok?: unknown; request_id?: unknown }
    expect(b.ok).toBe(true)
    expect(typeof b.request_id).toBe('string')
    expectRequestId(headers)
  })

  test.skipIf(skipTelemetryDb)('Bearer spnj_… SAH -> 202 (key per-user berlaku di sini)', async () => {
    resetClientErrorRateLimit()
    const { id, key } = await sisipkanKunci(MHS2_USER_ID)
    try {
      const { status, body } = await reqJson(
        TELEMETRY,
        bodyInit('POST', { message: 'Gagal via key' }, undefined, {
          authorization: `Bearer ${key}`,
          'x-real-ip': '10.7.7.4',
        }),
      )
      expect(status).toBe(202)
      expect((body as { ok?: unknown }).ok).toBe(true)
    } finally {
      const sql = getSql() as unknown as SqlFn
      await sql`DELETE FROM api_keys WHERE id = ${id}`
      keyIds.splice(keyIds.indexOf(id), 1)
    }
  })

  test.skipIf(skipTelemetryDb)(
    'message > 500 karakter -> 400 VALIDATION_ERROR envelope §1.4 (bukan 422 RFC 9457)',
    async () => {
      // Lanjutan temuan #1: route ini dulu tidak mendapat onError global
      // (hidup di observabilityPlugin sebelum .onError) sehingga error
      // validasi skema jatuh ke handler default Elysia: 422 RFC 9457 +
      // SELURUH pesan di-echo di `found`. Setelah route pindah ke
      // telemetryPlugin (dipakai sesudah .onError), responsnya envelope
      // §1.4 + 400 seperti route lain, tanpa echo.
      resetClientErrorRateLimit()
      const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
      const { status, body } = await reqJson(
        TELEMETRY,
        bodyInit('POST', { message: 'y'.repeat(600) }, mhs, { 'x-real-ip': '10.7.7.9' }),
      )
      expect(status).toBe(400)
      expectErrorEnvelope(body, 'VALIDATION_ERROR')
      expect((body as { request_id?: unknown }).request_id).toMatch(/^req_/)
      expect(JSON.stringify(body)).not.toContain('y'.repeat(100))
    },
  )
})

describe('POST /api/v1/telemetry/client-error — isi laporan di-log (temuan #2) [standalone]', () => {
  test.skipIf(skipTelemetryDb)('202 + baris log memuat message/stack/route/url TANPA query string', async () => {
    resetClientErrorRateLimit()
    const h = buildHarness()
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const stack25 = Array.from({ length: 25 }, (_, i) => `    at baris${i} (app.js:1:1)`).join('\n')
    const res = await h.app.handle(
      new Request(
        `${BASE}${TELEMETRY}`,
        telemetryInit(
          {
            message: 'Gagal memuat jadwal kuliah',
            stack: `Error: Gagal memuat jadwal kuliah\n${stack25}`,
            route: '/jadwal',
            url: 'https://app.ajsb.tech/jadwal?token=rahasia&x=1',
          },
          { cookie: mhs, ip: '10.7.7.5' },
        ),
      ),
    )
    expect(res.status).toBe(202)
    const lines = h.frontendLines()
    expect(lines).toHaveLength(1)
    const line = lines[0]!
    expect(line.level).toBe('warn')
    expect(line.client_message).toBe('Gagal memuat jadwal kuliah')
    expect(typeof line.client_stack).toBe('string')
    expect(String(line.client_stack)).toContain('Error: Gagal memuat jadwal kuliah')
    // Stack dipotong maks. 20 baris (bukan 26 baris asli).
    expect(String(line.client_stack).split('\n').length).toBeLessThanOrEqual(20)
    expect(line.client_route).toBe('/jadwal')
    // URL TANPA query string: token di query tidak boleh masuk log.
    expect(line.client_url).toBe('https://app.ajsb.tech/jadwal')
    expect(h.lines.join('\n')).not.toContain('token=rahasia')
  })

  test.skipIf(skipTelemetryDb)('secret di dalam message di-redact, tidak masuk log', async () => {
    resetClientErrorRateLimit()
    const h = buildHarness()
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const fakeKey = `spnj_${'k'.repeat(43)}`
    const res = await h.app.handle(
      new Request(
        `${BASE}${TELEMETRY}`,
        telemetryInit({ message: `kunci bocor: ${fakeKey} di pesan` }, { cookie: mhs, ip: '10.7.7.6' }),
      ),
    )
    expect(res.status).toBe(202)
    const joined = h.lines.join('\n')
    expect(joined).not.toContain(fakeKey)
    expect(joined).toContain('[REDACTED]')
  })
})

describe('POST /api/v1/telemetry/client-error — 422/429 + request_id (temuan N4) [standalone]', () => {
  test.skipIf(skipTelemetryDb)('tanpa message -> 422 + request_id top-level', async () => {
    resetClientErrorRateLimit()
    const h = buildHarness()
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const res = await h.app.handle(
      new Request(`${BASE}${TELEMETRY}`, telemetryInit({ route: '/x' }, { cookie: mhs, ip: '10.7.7.7' })),
    )
    expect(res.status).toBe(422)
    const body = (await res.json()) as { error?: { code?: string }; request_id?: unknown }
    expectErrorEnvelope(body, 'VALIDATION_ERROR')
    expect(typeof body.request_id).toBe('string')
    expect(body.request_id).toMatch(/^req_/)
  })

  test.skipIf(skipTelemetryDb)('laporan ke-11 dari IP yang sama -> 429 + request_id + retry-after', async () => {
    resetClientErrorRateLimit()
    const h = buildHarness()
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const post = () =>
      h.app.handle(
        new Request(
          `${BASE}${TELEMETRY}`,
          telemetryInit({ message: 'spam' }, { cookie: mhs, ip: '10.7.7.8' }),
        ),
      )
    for (let i = 0; i < 10; i++) {
      expect((await post()).status).toBe(202)
    }
    const limited = await post()
    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toBe('60')
    const body = (await limited.json()) as { error?: { code?: string }; request_id?: unknown }
    expectErrorEnvelope(body, 'RATE_LIMITED')
    expect(typeof body.request_id).toBe('string')
  })
})

describe('telemetry — metrik + status Response mentah (temuan N3, B2(a))', () => {
  test.skipIf(skipTelemetryDb)(
    'requestContext: handler Response mentah 429 tercatat 429 di metrik (bukan 200)',
    async () => {
      const h = buildHarness()
      const res = await h.app.handle(new Request(`${BASE}/raw-429`))
      expect(res.status).toBe(429)
      expect(h.store.getStatusCounts()['429']).toBe(1)
      expect(h.store.getStatusCounts()['200']).toBeUndefined()
    },
  )

  test.skipIf(skipTelemetryApp)(
    '401 pra-cek tercatat di metrics (status_counts 401 bertambah tepat 1)',
    async () => {
      // Reset store singleton yang dipakai app nyata, lalu SATU request
      // tanpa auth ke route terjaga. 401 pra-cek dicatat INLINE di onRequest
      // app.ts (sinkron), jadi hitungan sudah ada begitu handle() resolve.
      metricsStore.reset()
      const { app } = (await import('../app')) as { app: { handle: (req: Request) => Promise<Response> } }
      const res = await app.handle(new Request(`${BASE}/api/v1/beasiswa`))
      expect(res.status).toBe(401)
      expect(metricsStore.getStatusCounts()['401']).toBe(1)
    },
  )
})

describe('telemetry + surat — OpenAPI (temuan N4, #12)', () => {
  test.skipIf(skipTelemetryApp)('spec memuat POST telemetry dengan summary + requestBody', async () => {
    const { app } = (await import('../app')) as { app: { handle: (req: Request) => Promise<Response> } }
    const res = await app.handle(new Request(`${BASE}/openapi/json`))
    expect(res.status).toBe(200)
    const spec = (await res.json()) as {
      paths?: Record<string, Record<string, { summary?: string; requestBody?: unknown; responses?: unknown }>>
    }
    const op = spec.paths?.['/api/v1/telemetry/client-error']?.post
    expect(op).toBeDefined()
    expect(typeof op?.summary).toBe('string')
    expect((op?.summary as string).length).toBeGreaterThan(0)
    expect(op?.requestBody).toBeDefined()
    expect(op?.responses).toBeDefined()
  })

  test.skipIf(skipTelemetryApp)('spec memuat responses untuk GET /surat/{id}/unduh (PDF)', async () => {
    const { app } = (await import('../app')) as { app: { handle: (req: Request) => Promise<Response> } }
    const res = await app.handle(new Request(`${BASE}/openapi/json`))
    expect(res.status).toBe(200)
    const spec = (await res.json()) as {
      paths?: Record<string, Record<string, { responses?: Record<string, { content?: Record<string, unknown> }> }>>
    }
    const op = spec.paths?.['/api/v1/surat/{id}/unduh']?.get
    expect(op?.responses?.['200']).toBeDefined()
    expect(op?.responses?.['200']?.content?.['application/pdf']).toBeDefined()
    expect(op?.responses?.['404']).toBeDefined()
  })
})
