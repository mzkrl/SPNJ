// SuperPNJ — routes/settings/ApiKeys.test.ts — test cabut kunci API (bun test).
// Defect walkthrough organik 28 Nov 2026: tombol "Cabut" mati di 5/5 role —
// diklik tanpa dialog, tanpa error, kunci tetap Aktif. Penyebab: window.confirm
// di ApiKeys.tsx (auto-dismiss di browser headless → early return diam).
// Perbaikan: dialog konfirmasi in-app (ConfirmDialog) + orkestrasi cabut di
// cabutKunci() yang diekspor supaya bisa diuji.
//
// BATASAN LINGKUNGAN (jujur dicatat): repo ini TIDAK punya jsdom / happy-dom /
// testing-library (tidak ada di package.json maupun node_modules), dan
// package.json bukan file yang boleh diubah tugas ini — jadi klik DOM sungguhan
// (klik "Cabut" → dialog muncul → klik "Ya, cabut") TIDAK bisa dijalankan di
// bun test. Yang diuji di sini adalah kedua sisi sambungan alur itu:
//  1. ConfirmDialog me-render dialog yang benar (role, nama + prefix kunci,
//     tombol "Ya, cabut" / "Batal") via renderToString — tanpa DOM pun jalan.
//  2. cabutKunci() — satu-satunya pemanggil DELETE, dan HANYA dipanggil dari
//     onKonfirmasi dialog — memanggil DELETE ke URL yang benar lalu me-refresh
//     list; bila DELETE gagal, error dikembalikan dan list TIDAK di-refresh.
//     Jalur "Batal" dijamin oleh konstruksi: onBatal hanya menutup dialog dan
//     tidak pernah memanggil cabutKunci (lihat ApiKeys.tsx: batalCabut).
//  3. Guard regresi: tidak ada lagi window.confirm/alert/prompt di kedua file.
// Klik + Esc + fokus di browser nyata tetap perlu verifikasi manual/e2e
// (Chromium tidak terinstal; pemasangannya dilarang keputusan user 26 Nov 2026).

import { afterEach, describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { createElement } from 'react'
import ApiKeys, { bannerKunciMasihBerlaku, cabutKunci } from './ApiKeys'
import ConfirmDialog from './ConfirmDialog'
import { api } from '@/api/client'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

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

const KUNCI_LIST = {
  data: [
    {
      id: 'k1',
      nama: 'Asisten AI di laptop',
      key_prefix: 'spnj_abc1234',
      expires_at: null,
      last_used_at: null,
      revoked_at: '2026-11-28T12:00:00.000Z',
      created_at: '2026-11-28T10:00:00.000Z',
    },
  ],
  meta: { page: 1, per_page: 20, total: 1, total_pages: 1 },
}

describe('ConfirmDialog — render (SSR)', () => {
  test('dialog aksesibel: role=dialog, aria-modal, menampilkan nama + prefix kunci, tombol Ya/Batal', () => {
    const html = renderToString(
      createElement(ConfirmDialog, {
        judul: 'Cabut kunci API?',
        deskripsi: 'Cabut kunci "Asisten AI di laptop" (spnj_abc1234…)? Program yang memakai kunci ini langsung tidak bisa masuk lagi.',
        labelKonfirmasi: 'Ya, cabut',
        onKonfirmasi: () => {},
        onBatal: () => {},
      }),
    )
    expect(html).toContain('role="dialog"')
    expect(html).toContain('aria-modal="true"')
    expect(html).toContain('Asisten AI di laptop')
    expect(html).toContain('spnj_abc1234')
    expect(html).toContain('Ya, cabut')
    expect(html).toContain('Batal')
  })

  test('saat sibuk: tombol konfirmasi terkunci dan berlabel Memproses…', () => {
    const html = renderToString(
      createElement(ConfirmDialog, {
        judul: 'Cabut kunci API?',
        deskripsi: 'Cabut kunci "X" (spnj_zzz…)?',
        labelKonfirmasi: 'Ya, cabut',
        sibuk: true,
        onKonfirmasi: () => {},
        onBatal: () => {},
      }),
    )
    expect(html).toContain('Memproses…')
    expect(html).toContain('disabled')
  })
})

describe('cabutKunci — alur konfirmasi → DELETE → refresh', () => {
  test('sukses: DELETE ke /api/v1/api-keys/:id, lalu list di-refresh, kembali null', async () => {
    const calls = mockFetchQueue([new Response(null, { status: 204 }), jsonResponse(KUNCI_LIST)])
    let muatCalls = 0
    const muatUlang = async () => {
      muatCalls += 1
      await api.getList<{ id: string }>('/api/v1/api-keys')
    }
    const hasil = await cabutKunci('k1', (path) => api.del(path), muatUlang)
    expect(hasil).toBeNull()
    expect(calls).toHaveLength(2)
    expect(calls[0]?.init?.method).toBe('DELETE')
    expect(calls[0]?.url).toContain('/api/v1/api-keys/k1')
    expect(calls[1]?.url).toContain('/api/v1/api-keys')
    // GET tidak menyetel init.method (fetch default GET) — yang dicek URL-nya.
    expect(calls[1]?.init?.method ?? 'GET').toBe('GET')
    expect(muatCalls).toBe(1)
  })

  test('gagal DELETE: pesan error dikembalikan, list TIDAK di-refresh', async () => {
    const calls = mockFetchQueue([
      jsonResponse(
        { error: { code: 'INTERNAL_ERROR', message: 'Gagal mencabut kunci' }, request_id: 'req_cabut1' },
        500,
      ),
    ])
    let muatCalls = 0
    const hasil = await cabutKunci('k1', (path) => api.del(path), async () => {
      muatCalls += 1
    })
    expect(hasil).toBe('Gagal mencabut kunci')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.init?.method).toBe('DELETE')
    expect(muatCalls).toBe(0)
  })

  test('gagal jaringan: pesan fallback, list TIDAK di-refresh', async () => {
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    let muatCalls = 0
    const hasil = await cabutKunci('k1', (path) => api.del(path), async () => {
      muatCalls += 1
    })
    // Pesan ApiError dari client untuk jaringan mati (client.ts:198).
    expect(hasil).toBe('Tidak bisa terhubung. Periksa koneksi internet Anda lalu coba lagi.')
    expect(muatCalls).toBe(0)
  })
})

describe('bannerKunciMasihBerlaku — banner hilang setelah kunci dicabut (verifikasi ulang walkthrough 28 Nov 2026 #12)', () => {
  const metaAktif = {
    id: 'k-baru',
    nama: 'Kunci uji banner',
    key_prefix: 'spnj_test123',
    expires_at: null,
    last_used_at: null,
    revoked_at: null,
    created_at: '2026-11-28T21:00:00.000Z',
  }
  const dibuat = { ...metaAktif, key: 'spnj_test123-SECRET-RAHASIA' }
  const aktif = metaAktif
  const dicabut = { ...metaAktif, revoked_at: '2026-11-28T21:05:00.000Z' }
  const lainAktif = {
    id: 'k-lain',
    nama: 'Kunci lain',
    key_prefix: 'spnj_lain456',
    expires_at: null,
    last_used_at: null,
    revoked_at: null,
    created_at: '2026-11-28T20:00:00.000Z',
  }

  test('kunci masih aktif -> banner tampil (secret dikembalikan)', () => {
    expect(bannerKunciMasihBerlaku(dibuat, [aktif])).toBe(dibuat)
  })

  test('kunci belum ada di daftar (baru dibuat, daftar belum refresh) -> banner tampil', () => {
    expect(bannerKunciMasihBerlaku(dibuat, [lainAktif])).toBe(dibuat)
    expect(bannerKunciMasihBerlaku(dibuat, [])).toBe(dibuat)
  })

  test('kunci TERCATAT dicabut di daftar -> banner HILANG (null), secret tidak boleh tampil lagi', () => {
    expect(bannerKunciMasihBerlaku(dibuat, [dicabut])).toBeNull()
    expect(bannerKunciMasihBerlaku(dibuat, [lainAktif, dicabut])).toBeNull()
  })

  test('kunci lain dicabut tidak menyembunyikan banner kunci ini', () => {
    expect(bannerKunciMasihBerlaku(dibuat, [{ ...lainAktif, revoked_at: '2026-11-28T21:05:00.000Z' }])).toBe(
      dibuat,
    )
  })

  test('tanpa kunci baru -> null', () => {
    expect(bannerKunciMasihBerlaku(null, [aktif])).toBeNull()
  })
})

describe('guard regresi — banner kunci dicabut (verifikasi ulang walkthrough 28 Nov 2026 #12)', () => {
  test('JSX banner memakai kunciBaru (hasil guard), BUKAN createdKey mentah', async () => {
    const isi = await Bun.file(`${import.meta.dir}/ApiKeys.tsx`).text()
    expect(isi).toContain('const kunciBaru = bannerKunciMasihBerlaku(createdKey, keys)')
    expect(isi).toContain('{kunciBaru ? (')
    expect(isi).toContain('{kunciBaru.key}')
    expect(isi).not.toContain('{createdKey ? (')
    expect(isi).not.toContain('{createdKey.key}')
  })

  test('cabut + muat ulang daftar membersihkan createdKey bila kuncinya dicabut', async () => {
    const isi = await Bun.file(`${import.meta.dir}/ApiKeys.tsx`).text()
    expect(isi).toContain('setCreatedKey((prev) => (prev?.id === key.id ? null : prev))')
    expect(isi).toContain('setCreatedKey((prev) => bannerKunciMasihBerlaku(prev, items))')
  })

  test('secret TIDAK PERNAH disimpan ke localStorage/sessionStorage (hanya state memori)', async () => {
    const mentah = await Bun.file(`${import.meta.dir}/ApiKeys.tsx`).text()
    // Komentar boleh menyebut nama API-nya; yang dilarang adalah pemakaian.
    const isi = mentah
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, '$1')
    expect(isi).not.toContain('localStorage')
    expect(isi).not.toContain('sessionStorage')
  })
})

describe('guard regresi — tanpa dialog native', () => {
  test('ApiKeys.tsx + ConfirmDialog.tsx tidak memakai window.confirm/alert/prompt', async () => {
    for (const file of ['ApiKeys.tsx', 'ConfirmDialog.tsx']) {
      const mentah = await Bun.file(`${import.meta.dir}/${file}`).text()
      // Komentar boleh menyebut nama API-nya; yang dilarang adalah pemakaian.
      const isi = mentah
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '$1')
      expect(isi).not.toContain('window.confirm')
      expect(isi).not.toContain('window.alert')
      expect(isi).not.toContain('window.prompt')
    }
  })

  test('tombol Cabut membuka dialog, bukan memanggil API langsung', async () => {
    // Satu-satunya pemanggil cabutKunci (DELETE) adalah onKonfirmasi dialog;
    // onClick tombol Cabut hanya setPendingKey. Diperiksa di level sumber
    // karena klik DOM tidak bisa dijalankan tanpa jsdom (lihat header file).
    const isi = await Bun.file(`${import.meta.dir}/ApiKeys.tsx`).text()
    expect(isi).toContain('onClick={() => setPendingKey(k)}')
    expect(isi).toContain('onKonfirmasi={() => void cabut()}')
    expect(isi).toContain('onBatal={batalCabut}')
    expect(isi).not.toContain('void cabut(k)')
  })
})

// Impor dipakai supaya tree-shake / dead-code tidak menyembunyikan regresi
// impor komponen: ApiKeys harus tetap bisa diimpor tanpa error modul.
test('ApiKeys tetap bisa diimpor sebagai komponen', () => {
  expect(typeof ApiKeys).toBe('function')
})
