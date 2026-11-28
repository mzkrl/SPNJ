// SuperPNJ — routes/library/PinjamanSaya.test.tsx — test scoping /library/loans.
// Defect walkthrough organik 28 Nov 2026 (petugas D12, verifikasi ulang #7):
// halaman "Pinjaman Saya" menampilkan pinjaman user LAIN untuk petugas
// (peran aktif admin_jurusan) — putaran 1 hanya me-relabel judul jadi
// "Semua Pinjaman". Perbaikan putaran 2: dua tampilan dipisah eksplisit —
// tab "Pinjaman Saya" (scope=saya, default SEMUA peran, hanya milik sendiri)
// dan tab staf "Semua Pinjaman" (scope=semua, hanya admin_jurusan/
// super_admin) — scoping ditegakkan backend (F05), bukan sekadar label.
//
// BATASAN LINGKUNGAN (seperti ApiKeys.test.tsx): repo ini TIDAK punya jsdom /
// happy-dom / testing-library, jadi klik tab sungguhan TIDAK bisa dijalankan
// di bun test. Yang diuji:
//  1. listLoans() mengirim scope yang benar ke URL (mock fetch).
//  2. Helper peran: staf perpustakaan, peminjam, pesan empty-state per peran.
//  3. Render SSR (renderToString + AuthContext.Provider palsu + MemoryRouter):
//     mahasiswa/pengelola hanya melihat judul "Pinjaman Saya" tanpa tab
//     "Semua Pinjaman"; admin melihat kedua tab dengan label jujur.
// Klik tab + fetch ulang di browser nyata tetap perlu verifikasi manual/e2e.

import { afterEach, describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { createElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import PinjamanSaya, {
  isPeminjamBuku,
  isStafPerpustakaan,
  pesanPinjamanKosong,
} from './PinjamanSaya'
import { listLoans } from './api'
import { AuthContext, type Me } from '@/lib/auth'
import type { Role } from '@superpnj/shared'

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

const EMPTY_LIST = {
  data: [],
  meta: { page: 1, per_page: 50, total: 0, total_pages: 1 },
}

function fakeMe(role: Role): Me {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    nama: 'Penguji',
    email: 'penguji@demo.pnj.ac.id',
    role_aktif: role,
  } as unknown as Me
}

function renderForRole(role: Role): string {
  const ctx = {
    me: fakeMe(role),
    loading: false,
    refresh: async () => {},
    login: async () => {},
    logout: async () => {},
    switchRole: async () => {},
    hasRole: (r: Role) => r === role,
  }
  return renderToString(
    createElement(
      MemoryRouter,
      null,
      createElement(AuthContext.Provider, { value: ctx }, createElement(PinjamanSaya)),
    ),
  )
}

describe('listLoans — param scope terkirim ke backend', () => {
  test("scope='saya' terkirim di query", async () => {
    const calls = mockFetchQueue([jsonResponse(EMPTY_LIST)])
    const res = await listLoans({ per_page: 50, scope: 'saya' })
    expect(res.items).toEqual([])
    expect(calls).toHaveLength(1)
    expect(String(calls[0]?.url)).toContain('scope=saya')
    expect(String(calls[0]?.url)).not.toContain('scope=semua')
  })

  test("scope='semua' terkirim di query", async () => {
    const calls = mockFetchQueue([jsonResponse(EMPTY_LIST)])
    await listLoans({ per_page: 50, scope: 'semua' })
    expect(calls).toHaveLength(1)
    expect(String(calls[0]?.url)).toContain('scope=semua')
  })
})

describe('helper peran — siapa staf, siapa peminjam', () => {
  test('staf perpustakaan hanya admin_jurusan + super_admin', () => {
    expect(isStafPerpustakaan('admin_jurusan')).toBe(true)
    expect(isStafPerpustakaan('super_admin')).toBe(true)
    for (const r of ['mahasiswa', 'dosen', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event'] as Role[]) {
      expect(isStafPerpustakaan(r)).toBe(false)
    }
    expect(isStafPerpustakaan(undefined)).toBe(false)
  })

  test('peminjam buku hanya mahasiswa + dosen', () => {
    expect(isPeminjamBuku('mahasiswa')).toBe(true)
    expect(isPeminjamBuku('dosen')).toBe(true)
    for (const r of ['admin_jurusan', 'super_admin', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event'] as Role[]) {
      expect(isPeminjamBuku(r)).toBe(false)
    }
  })

  test('pesan kosong: peminjam diajak pinjam; non-peminjam diberi pesan peran yang jelas', () => {
    expect(pesanPinjamanKosong('mahasiswa')).toContain('Belum ada pinjaman')
    expect(pesanPinjamanKosong('dosen')).toContain('Belum ada pinjaman')
    for (const r of ['pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'admin_jurusan', 'super_admin'] as Role[]) {
      expect(pesanPinjamanKosong(r)).toContain('Hanya mahasiswa dan dosen yang bisa meminjam buku')
    }
  })
})

describe('PinjamanSaya — render SSR per peran', () => {
  test('mahasiswa: judul "Pinjaman Saya", TANPA tab "Semua Pinjaman"', () => {
    const html = renderForRole('mahasiswa')
    expect(html).toContain('Pinjaman Saya')
    expect(html).not.toContain('Semua Pinjaman')
  })

  test('pengelola_fasilitas: judul "Pinjaman Saya", TANPA tab "Semua Pinjaman"', () => {
    const html = renderForRole('pengelola_fasilitas')
    expect(html).toContain('Pinjaman Saya')
    expect(html).not.toContain('Semua Pinjaman')
  })

  test('pengurus_ormawa + panitia_event: TANPA tab "Semua Pinjaman"', () => {
    expect(renderForRole('pengurus_ormawa')).not.toContain('Semua Pinjaman')
    expect(renderForRole('panitia_event')).not.toContain('Semua Pinjaman')
  })

  test('admin_jurusan: kedua tab tampil dengan label jujur, default "Pinjaman Saya"', () => {
    const html = renderForRole('admin_jurusan')
    expect(html).toContain('Pinjaman Saya')
    expect(html).toContain('Semua Pinjaman')
    // Judul halaman (h1) adalah "Pinjaman Saya" — tab staf bukan default.
    expect(html).toMatch(/<h1[^>]*>Pinjaman Saya<\/h1>/)
  })

  test('super_admin: kedua tab tampil', () => {
    const html = renderForRole('super_admin')
    expect(html).toContain('Pinjaman Saya')
    expect(html).toContain('Semua Pinjaman')
  })
})
