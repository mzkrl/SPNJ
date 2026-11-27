// SuperPNJ — routes/facility/api.test.ts — test unit kegagalan jaringan
// Modul B (bun test). fetch di-mock per test; tidak ada request HTTP sungguhan.
// Yang diuji: fetch melempar TypeError ("Failed to fetch" / Firefox
// "NetworkError…") → FacilityApiError UPSTREAM_UNAVAILABLE berbahasa
// Indonesia (pola api/client.ts), dan toApiError tidak pernah membocorkan
// pesan mentah ke user.
import { afterEach, describe, expect, test } from 'bun:test'
import { FacilityApiError, listFasilitas } from './api'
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
