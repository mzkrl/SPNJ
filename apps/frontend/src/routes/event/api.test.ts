// SuperPNJ — routes/event/api.test.ts — test unit kegagalan jaringan
// Modul E (bun test). fetch di-mock per test; tidak ada request HTTP sungguhan.
// Yang diuji: fetch melempar TypeError ("Failed to fetch") di request(),
// requestPublic(), dan unduh sertifikat (E13) → ApiError UPSTREAM_UNAVAILABLE
// berbahasa Indonesia (pola api/client.ts), bukan pesan mentah browser.
import { afterEach, describe, expect, test } from 'bun:test'
import { ApiError } from '@/api/client'
import { eventApi } from './api'
import type { Sertifikat } from './types'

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

describe('event api — gagal jaringan', () => {
  test('list: TypeError "Failed to fetch" → ApiError Indonesia', async () => {
    mockFetchThrows('Failed to fetch')
    try {
      await eventApi.list()
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError)
      const err = e as ApiError
      expect(err.status).toBe(0)
      expect(err.code).toBe('UPSTREAM_UNAVAILABLE')
      expect(err.message).toBe(NETWORK_MESSAGE)
    }
  })

  test('verifyCertificate (jalur publik): TypeError → ApiError Indonesia', async () => {
    mockFetchThrows('NetworkError when attempting to fetch resource.')
    try {
      await eventApi.verifyCertificate('SUPERPNJ-AAAA-BBBB')
      expect.unreachable()
    } catch (e) {
      expect((e as ApiError).code).toBe('UPSTREAM_UNAVAILABLE')
      expect((e as ApiError).message).toBe(NETWORK_MESSAGE)
    }
  })

  test('downloadCertificate (E13): TypeError → ApiError Indonesia', async () => {
    mockFetchThrows('Failed to fetch')
    const cert = { id: 'c1', kode_verifikasi: 'SUPERPNJ-AAAA-BBBB', file_url: '' } as unknown as Sertifikat
    try {
      await eventApi.downloadCertificate(cert)
      expect.unreachable()
    } catch (e) {
      expect((e as ApiError).code).toBe('UPSTREAM_UNAVAILABLE')
      expect((e as ApiError).message).toBe(NETWORK_MESSAGE)
    }
  })
})
