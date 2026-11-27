// SuperPNJ — routes/surat/api.test.ts — test unit kegagalan jaringan
// unduh surat (bun test). fetch di-mock per test; tidak ada request HTTP
// sungguhan. Yang diuji: fetch melempar TypeError ("Failed to fetch") →
// ApiError UPSTREAM_UNAVAILABLE berbahasa Indonesia (pola api/client.ts).
import { afterEach, describe, expect, test } from 'bun:test'
import { ApiError } from '@/api/client'
import { unduhSurat } from './api'
import type { Surat } from './types'

const originalFetch = globalThis.fetch
const NETWORK_MESSAGE = 'Tidak bisa terhubung. Periksa koneksi internet Anda lalu coba lagi.'

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('surat api — gagal jaringan saat unduh', () => {
  test('unduhSurat: TypeError "Failed to fetch" → ApiError Indonesia', async () => {
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    const surat = { id: 's1', jenis: 'aktif-kuliah' } as unknown as Surat
    try {
      await unduhSurat(surat)
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError)
      const err = e as ApiError
      expect(err.status).toBe(0)
      expect(err.code).toBe('UPSTREAM_UNAVAILABLE')
      expect(err.message).toBe(NETWORK_MESSAGE)
    }
  })
})
