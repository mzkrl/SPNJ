// SuperPNJ — routes/event/qr-live-sertifikat-panitia.test.tsx — regresi
// putaran perbaikan 2 (walkthrough 28 Nov 2026).
//
// 1. QR check-in: /attend?event=… dulu SELALU "Belum ada kode QR" karena
//    tidak ada layar yang mengambil token — endpoint baru getQrTokenLive
//    (+ create/rotate untuk dashboard panitia) harus memanggil URL yang
//    benar.
// 2. Sertifikat panitia: /event/sertifikat dulu 403 untuk panitia karena
//    hanya memanggil /sertifikat/me — peran panitia kini memakai
//    /sertifikat/panitia, peran lain yang tidak berhak mendapat pesan peran
//    yang jelas tanpa memanggil API.
//
// BATASAN LINGKUNGAN (seperti PinjamanSaya.test.tsx): repo ini TIDAK punya
// jsdom / testing-library, jadi useEffect tidak jalan di renderToString —
// yang diuji: URL + payload lapis api (mock fetch), helper peran murni, dan
// render SSR per peran (judul + pesan blokir). Klik + fetch ulang di browser
// nyata tetap perlu verifikasi manual/e2e.
import { afterEach, describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { createElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { ApiError } from '@/api/client'
import { AuthContext, type Me } from '@/lib/auth'
import type { Role } from '@superpnj/shared'
import { eventApi } from './api'
import MyCertificates, { sertifikatViewForRole } from './MyCertificates'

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

function fakeMe(role: Role): Me {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    nama: 'Penguji',
    email: 'penguji@demo.pnj.ac.id',
    role_aktif: role,
  } as unknown as Me
}

function renderCertificatesForRole(role: Role): string {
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
      createElement(AuthContext.Provider, { value: ctx }, createElement(MyCertificates)),
    ),
  )
}

describe('event api — qr-token-live / buat / rotate (putaran perbaikan 2)', () => {
  test('getQrTokenLive: GET /events/:id/qr-token-live, kembalikan token', async () => {
    const calls = mockFetchQueue([
      jsonResponse({ data: { token: 'K7M4P9', berlaku_sampai: '2026-11-29T04:30:00.000Z' } }),
    ])
    const res = await eventApi.getQrTokenLive('ev-1')
    expect(res.token).toBe('K7M4P9')
    expect(calls).toHaveLength(1)
    expect(String(calls[0]?.url)).toContain('/api/v1/events/ev-1/qr-token-live')
    expect(calls[0]?.init?.method ?? 'GET').toBe('GET')
  })

  test('getQrTokenLive: acara belum berlangsung (404) -> ApiError 404, bukan crash', async () => {
    mockFetchQueue([jsonResponse({ error: { code: 'NOT_FOUND', message: 'Token QR' }, request_id: 'req_x' }, 404)])
    try {
      await eventApi.getQrTokenLive('ev-1')
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError)
      expect((e as ApiError).status).toBe(404)
      expect((e as ApiError).code).toBe('NOT_FOUND')
    }
  })

  test('getQrTokenLive: gagal jaringan -> UPSTREAM_UNAVAILABLE berbahasa Indonesia', async () => {
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    try {
      await eventApi.getQrTokenLive('ev-1')
      expect.unreachable()
    } catch (e) {
      expect((e as ApiError).code).toBe('UPSTREAM_UNAVAILABLE')
    }
  })

  test('createQrToken: POST /events/:id/qr-token', async () => {
    const calls = mockFetchQueue([jsonResponse({ data: { token: 'ABCDEF' } })])
    const res = await eventApi.createQrToken('ev-1')
    expect(res.token).toBe('ABCDEF')
    expect(calls).toHaveLength(1)
    expect(String(calls[0]?.url)).toContain('/api/v1/events/ev-1/qr-token')
    expect(calls[0]?.init?.method).toBe('POST')
  })

  test('rotateQrToken: POST /events/:id/qr-token/rotate', async () => {
    const calls = mockFetchQueue([jsonResponse({ data: { token: 'GHJKLM' } })])
    const res = await eventApi.rotateQrToken('ev-1')
    expect(res.token).toBe('GHJKLM')
    expect(calls).toHaveLength(1)
    expect(String(calls[0]?.url)).toContain('/api/v1/events/ev-1/qr-token/rotate')
    expect(calls[0]?.init?.method).toBe('POST')
  })
})

describe('event api — myOrganizerCertificates (putaran perbaikan 2)', () => {
  test('GET /sertifikat/panitia, kembalikan array sertifikat', async () => {
    const calls = mockFetchQueue([
      jsonResponse({ data: [{ id: 'c1', kode_verifikasi: 'SUPERPNJ-AAAA-BBBB', nama_peserta: 'Demo Mahasiswa' }], meta: { page: 1, per_page: 20, total: 1, total_pages: 1 } }),
    ])
    const res = await eventApi.myOrganizerCertificates()
    expect(res).toHaveLength(1)
    expect(res[0]?.kode_verifikasi).toBe('SUPERPNJ-AAAA-BBBB')
    expect(calls).toHaveLength(1)
    expect(String(calls[0]?.url)).toContain('/api/v1/sertifikat/panitia')
  })
})

describe('sertifikatViewForRole — keputusan tampilan per peran', () => {
  test('mahasiswa -> milik-saya; panitia + Super Admin -> panitia', () => {
    expect(sertifikatViewForRole('mahasiswa')).toBe('milik-saya')
    expect(sertifikatViewForRole('panitia_event')).toBe('panitia')
    expect(sertifikatViewForRole('super_admin')).toBe('panitia')
  })

  test('dosen / admin_jurusan / pengelola_fasilitas / pengurus_ormawa -> diblokir-peran', () => {
    for (const r of ['dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa'] as Role[]) {
      expect(sertifikatViewForRole(r)).toBe('diblokir-peran')
    }
  })

  test('belum login (role undefined) -> belum-login, bukan diblokir', () => {
    expect(sertifikatViewForRole(undefined)).toBe('belum-login')
  })
})

describe('MyCertificates — render SSR per peran', () => {
  test('panitia: judul "Sertifikat event saya", tanpa pesan blokir', () => {
    const html = renderCertificatesForRole('panitia_event')
    expect(html).toContain('Sertifikat event saya')
    expect(html).not.toContain('tidak memiliki sertifikat')
    expect(html).not.toContain('Tidak punya izin')
  })

  test('mahasiswa: judul "Sertifikat saya"', () => {
    const html = renderCertificatesForRole('mahasiswa')
    expect(html).toContain('Sertifikat saya')
    expect(html).not.toContain('tidak memiliki sertifikat')
  })

  test('dosen: pesan peran yang jelas, tanpa error merah mentah "Tidak punya izin"', () => {
    const html = renderCertificatesForRole('dosen')
    expect(html).toContain('tidak memiliki sertifikat')
    expect(html).toContain('Dosen')
    expect(html).not.toContain('Tidak punya izin')
  })
})
