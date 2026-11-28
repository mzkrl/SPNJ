// SuperPNJ — routes/facility/api.test.ts — test unit kegagalan jaringan
// Modul B (bun test). fetch di-mock per test; tidak ada request HTTP sungguhan.
// Yang diuji: fetch melempar TypeError ("Failed to fetch" / Firefox
// "NetworkError…") → FacilityApiError UPSTREAM_UNAVAILABLE berbahasa
// Indonesia (pola api/client.ts), dan toApiError tidak pernah membocorkan
// pesan mentah ke user.
import { afterEach, describe, expect, test } from 'bun:test'
import {
  FacilityApiError,
  batalkanPeminjaman,
  decidePeminjaman,
  listFasilitas,
} from './api'
import { toApiError } from './ui'

const originalFetch = globalThis.fetch
const NETWORK_MESSAGE = 'Tidak bisa terhubung. Periksa koneksi internet Anda lalu coba lagi.'

afterEach(() => {
  globalThis.fetch = originalFetch
})

function mockFetchThrows(message: string): void {
  globalThis.fetch = (async () => {
    throw new TypeError(message)
  }) as unknown as typeof fetch
}

describe('facility api — gagal jaringan', () => {
  test('listFasilitas: TypeError "Failed to fetch" (Chrome) → FacilityApiError Indonesia', async () => {
    mockFetchThrows('Failed to fetch')
    try {
      await listFasilitas({})
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(FacilityApiError)
      const err = e as FacilityApiError
      expect(err.status).toBe(0)
      expect(err.code).toBe('UPSTREAM_UNAVAILABLE')
      expect(err.message).toBe(NETWORK_MESSAGE)
    }
  })

  test('listFasilitas: TypeError Firefox → pesan Indonesia yang sama', async () => {
    mockFetchThrows('NetworkError when attempting to fetch resource.')
    try {
      await listFasilitas({})
      expect.unreachable()
    } catch (e) {
      expect((e as FacilityApiError).message).toBe(NETWORK_MESSAGE)
      expect((e as FacilityApiError).code).toBe('UPSTREAM_UNAVAILABLE')
    }
  })
})

describe('toApiError — tidak bocor pesan mentah', () => {
  test('TypeError "Failed to fetch" → pesan Indonesia', () => {
    const err = toApiError(new TypeError('Failed to fetch'))
    expect(err).toBeInstanceOf(FacilityApiError)
    expect(err.code).toBe('UPSTREAM_UNAVAILABLE')
    expect(err.message).toBe(NETWORK_MESSAGE)
  })

  test('FacilityApiError dilewatkan apa adanya (pesan server + request_id utuh)', () => {
    const orig = new FacilityApiError(409, 'CONFLICT_DETECTED', 'req_abc', 'Ruangan sudah dipakai')
    expect(toApiError(orig)).toBe(orig)
  })

  test('Error lain → pesan generik, bukan e.message mentah', () => {
    const err = toApiError(new Error('Something exploded in English'))
    expect(err.message).toBe('Terjadi kesalahan')
    expect(err.message).not.toContain('Something exploded')
  })
})

describe('B07 decidePeminjaman + B10 batalkanPeminjaman — kontrak request', () => {
  test('Setujui: PATCH /api/v1/peminjaman/{id}/keputusan { keputusan: disetujui }', async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = []
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      seen.push({ url, init })
      return new Response(JSON.stringify({ data: { id: 'p1', status: 'disetujui' } }), {
        status: 200,
        headers: { 'x-request-id': 'req_t1' },
      })
    }) as unknown as typeof fetch
    const out = await decidePeminjaman('p1', { keputusan: 'disetujui' })
    expect(out.status).toBe('disetujui')
    expect(seen).toHaveLength(1)
    expect(seen[0]?.url.endsWith('/api/v1/peminjaman/p1/keputusan')).toBe(true)
    expect(seen[0]?.init?.method).toBe('PATCH')
    expect(JSON.parse(String(seen[0]?.init?.body))).toEqual({ keputusan: 'disetujui' })
  })

  test('Tolak: PATCH yang sama dengan catatan_pengelola wajib terisi', async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = []
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      seen.push({ url, init })
      return new Response(JSON.stringify({ data: { id: 'p1', status: 'batal' } }), {
        status: 200,
        headers: { 'x-request-id': 'req_t2' },
      })
    }) as unknown as typeof fetch
    await decidePeminjaman('p1', { keputusan: 'ditolak', catatan_pengelola: 'Aula dipakai ujian' })
    expect(JSON.parse(String(seen[0]?.init?.body))).toEqual({
      keputusan: 'ditolak',
      catatan_pengelola: 'Aula dipakai ujian',
    })
  })

  test('Batal pemilik: PATCH /api/v1/peminjaman/{id}/batal', async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = []
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      seen.push({ url, init })
      return new Response(JSON.stringify({ data: { id: 'p1', status: 'batal' } }), {
        status: 200,
        headers: { 'x-request-id': 'req_t3' },
      })
    }) as unknown as typeof fetch
    await batalkanPeminjaman('p1', 'Jadwal berubah')
    expect(seen[0]?.url.endsWith('/api/v1/peminjaman/p1/batal')).toBe(true)
    expect(seen[0]?.init?.method).toBe('PATCH')
    expect(JSON.parse(String(seen[0]?.init?.body))).toEqual({ alasan: 'Jadwal berubah' })
  })
})
