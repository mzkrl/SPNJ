// SuperPNJ — routes/repository/api.test.ts — test unit "Karya saya"
// (bun test). fetch di-mock per test; tidak ada request HTTP sungguhan.
// Yang diuji (walkthrough 28 Nov 2026, mahasiswa D16 — "Karya saya (14)"
// berisi karya penulis lain): listKaryaSaya HARUS memanggil list publik
// dengan `?milik_saya=true` (param wave-1 backend), bukan endpoint lain,
// dan listKarya meneruskan param itu apa adanya.
import { afterEach, describe, expect, test } from 'bun:test'
import { listKarya, listKaryaSaya } from './api'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

function mockFetchOk(capture: { url: string }): void {
  globalThis.fetch = (async (input: string | URL | Request) => {
    capture.url = String(input)
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () =>
        JSON.stringify({
          data: [
            {
              id: 'karya-1',
              judul: 'Karya saya',
              prodi: 'Teknik Informatika',
              tahun: 2026,
              jenis: 'tugas_akhir',
              status: 'diajukan',
              ada_file: true,
              unduhan: 0,
            },
          ],
          meta: { total: 1 },
        }),
    }
  }) as unknown as typeof fetch
}

describe('repository api — Karya saya memakai ?milik_saya=true', () => {
  test('listKaryaSaya memanggil /karya?milik_saya=true (bukan /karya/saya)', async () => {
    const capture = { url: '' }
    mockFetchOk(capture)
    const { items, total } = await listKaryaSaya({ per_page: 50 })
    expect(capture.url).toContain('/api/v1/repository/karya?milik_saya=true')
    expect(capture.url).not.toContain('/karya/saya')
    expect(total).toBe(1)
    expect(items).toHaveLength(1)
    expect(items[0]?.judul).toBe('Karya saya')
  })

  test('listKarya({ milik_saya: true }) meneruskan param + per_page', async () => {
    const capture = { url: '' }
    mockFetchOk(capture)
    await listKarya({ milik_saya: true, per_page: 10 })
    expect(capture.url).toContain('milik_saya=true')
    expect(capture.url).toContain('per_page=10')
  })

  test('listKarya() tanpa milik_saya TIDAK mengirim param itu', async () => {
    const capture = { url: '' }
    mockFetchOk(capture)
    await listKarya({ per_page: 10 })
    expect(capture.url).not.toContain('milik_saya')
  })
})
