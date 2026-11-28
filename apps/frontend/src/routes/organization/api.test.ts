// SuperPNJ — routes/organization/api.test.ts — test unit API Modul D
// (bun test). fetch di-mock per test; tidak ada request HTTP sungguhan.
// Yang diuji (putaran perbaikan 2, 28 Nov 2026):
//  - listDokumentasiOrganisasi memanggil endpoint tab Dokumentasi dengan
//    path + query yang benar dan mengembalikan data amplop { data, meta }.
//  - 403 dari server diteruskan sebagai ApiError FORBIDDEN dengan pesan
//    server yang jelas (bukan diganti pesan generik) — pesan inilah yang
//    dipakai halaman detail untuk seksi terbatas.
//  - isAksesTerbatasError hanya benar untuk 403 FORBIDDEN (bukan 401/404/
//    error lain) — penentu tampil-tidaknya pemberitahuan akses-terbatas
//    di halaman detail organisasi (temuan walkthrough #11).
import { afterEach, describe, expect, test } from 'bun:test'
import { ApiError } from '@/api/client'
import { isAksesTerbatasError, listDokumentasiOrganisasi } from './api'

const originalFetch = globalThis.fetch
const ORG_ID = '25252525-2525-4525-8525-252525252525'

afterEach(() => {
  globalThis.fetch = originalFetch
})

function mockFetchJson(status: number, body: unknown): void {
  globalThis.fetch = (async () => {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  }) as unknown as typeof fetch
}

describe('listDokumentasiOrganisasi — tab Dokumentasi detail organisasi', () => {
  test('GET /api/v1/organisasi/{id}/dokumentasi + mengembalikan data', async () => {
    const seen: string[] = []
    globalThis.fetch = (async (url: string) => {
      seen.push(url)
      return new Response(
        JSON.stringify({
          data: [
            {
              id: 'd1',
              proker_id: 'p1',
              judul: 'LPJ Draf',
              berkas_url: 'https://contoh.invalid/lpj.pdf',
              jenis: 'dokumen',
              created_at: '2026-11-28T00:00:00.000Z',
            },
          ],
          meta: { page: 1, per_page: 20, total: 1, total_pages: 1 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }) as unknown as typeof fetch
    const res = await listDokumentasiOrganisasi(ORG_ID)
    expect(seen).toHaveLength(1)
    expect(seen[0]).toContain(`/api/v1/organisasi/${ORG_ID}/dokumentasi`)
    expect(res.data).toHaveLength(1)
    expect(res.data[0]?.judul).toBe('LPJ Draf')
    expect(res.data[0]?.proker_id).toBe('p1')
  })

  test('page diteruskan sebagai query ?page=', async () => {
    const seen: string[] = []
    globalThis.fetch = (async (url: string) => {
      seen.push(url)
      return new Response(JSON.stringify({ data: [], meta: { page: 2, per_page: 20, total: 0, total_pages: 1 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as unknown as typeof fetch
    await listDokumentasiOrganisasi(ORG_ID, 2)
    expect(seen[0]).toContain('page=2')
  })

  test('403 server → ApiError FORBIDDEN, pesan jelas server dipertahankan', async () => {
    mockFetchJson(403, {
      error: {
        code: 'FORBIDDEN',
        message:
          'Tidak punya izin: Hanya pengurus/anggota organisasi itu, dosen, atau admin jurusan yang boleh melihat anggota, proker, dan dokumentasi organisasi ini',
      },
      request_id: 'req_test123',
    })
    try {
      await listDokumentasiOrganisasi(ORG_ID)
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError)
      const err = e as ApiError
      expect(err.status).toBe(403)
      expect(err.code).toBe('FORBIDDEN')
      expect(err.message).toContain('pengurus/anggota')
      expect(err.message).toContain('dokumentasi')
    }
  })
})

describe('isAksesTerbatasError — penentu pemberitahuan akses-terbatas', () => {
  test('ApiError 403 FORBIDDEN → true', () => {
    expect(isAksesTerbatasError(new ApiError(403, 'FORBIDDEN', 'req_x', 'Tidak punya izin: Hanya pengurus/anggota organisasi itu'))).toBe(true)
  })

  test('ApiError 401 / 404 / 500 → false', () => {
    expect(isAksesTerbatasError(new ApiError(401, 'UNAUTHORIZED', 'req_x', 'Belum login'))).toBe(false)
    expect(isAksesTerbatasError(new ApiError(404, 'NOT_FOUND', 'req_x', 'Organisasi tidak ditemukan'))).toBe(false)
    expect(isAksesTerbatasError(new ApiError(500, 'INTERNAL_ERROR', 'req_x', 'Terjadi kesalahan'))).toBe(false)
  })

  test('Error biasa / null / undefined → false', () => {
    expect(isAksesTerbatasError(new Error('Tidak punya izin'))).toBe(false)
    expect(isAksesTerbatasError(null)).toBe(false)
    expect(isAksesTerbatasError(undefined)).toBe(false)
  })
})
