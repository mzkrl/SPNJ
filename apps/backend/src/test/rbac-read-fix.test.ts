// SuperPNJ — src/test/rbac-read-fix.test.ts — RBAC FIX baca (GET) 28 Nov 2026.
//
// Audit peran baseline (read-only, GET-only, live api.ajsb.tech, 8 akun
// demo) menemukan celah allowlist di guard baca. File ini mengunci
// perilaku SETELAH perbaikan, satu test per endpoint yang diperbaiki
// (poin 1–13 penugasan koordinator). Pola: harness cookie
// SUPERPNJ_TEST_COOKIE_* + skipIf(!HAS_HARNESS) seperti
// modules/organization/organization.test.ts; app.handle tanpa port.
//
// Dijalankan: `bun test src/test/rbac-read-fix.test.ts` (butuh test-DB +
// env harness — koordinator menjalankan harness penuh setelah semua fixer
// mendarat; tanpa harness seluruh file ini di-skip, bukan merah).
//
// ID fixture (seed.sql + test-fixtures.ts — stabil antar run):
//   LAPORAN_SEED  24242424… pelapor Rani, fasilitas_id Lab 6666, foto NULL,
//                 petugas 9999… (BUKAN staf pengelola e4e4…)
//   PEMINJAMAN_SEED 15151515… peminjam Rani (mahasiswa eeee…)
//   PINJAMAN_BUKU_SEED b2000000… peminjam Rani (user 2222…)
//   EVENT_SEED 20202020… penyelenggara Fajar (panitia cccc…), publikasi
//   KARYA_PUBLIK a3000000…0001 (dipublikasikan, penulis Rani)
//   KARYA_DIAJUKAN a3000000…0007 (diajukan, penulis Rani)
//   RANI_USER 22222222… (mahasiswa@demo.pnj.ac.id)
//   ORG_A 25252525… HMJ TIK (Dita pengurusnya; Rani BUKAN anggota —
//   harness menghapus baris anggota seed Rani)
import { describe, expect, test } from 'bun:test'
import { app } from '../app'

const envStr = (name: string) => {
  const v = Bun.env[name]
  return v && v.trim() !== '' ? v : undefined
}

type Persona =
  | 'MAHASISWA'
  | 'MAHASISWA_LUAR'
  | 'DOSEN'
  | 'ADMIN_JURUSAN'
  | 'PENGELOLA'
  | 'PENGURUS'
  | 'PANITIA'
  | 'SUPERADMIN'

const COOKIE_ENV: Record<Persona, string> = {
  MAHASISWA: 'SUPERPNJ_TEST_COOKIE_MAHASISWA',
  MAHASISWA_LUAR: 'SUPERPNJ_TEST_COOKIE_MAHASISWA_LUAR',
  DOSEN: 'SUPERPNJ_TEST_COOKIE_DOSEN',
  ADMIN_JURUSAN: 'SUPERPNJ_TEST_COOKIE_ADMIN_JURUSAN',
  PENGELOLA: 'SUPERPNJ_TEST_COOKIE_PENGELOLA',
  PENGURUS: 'SUPERPNJ_TEST_COOKIE_PENGURUS',
  PANITIA: 'SUPERPNJ_TEST_COOKIE_PANITIA',
  SUPERADMIN: 'SUPERPNJ_TEST_COOKIE_SUPERADMIN',
}

const COOKIES = Object.fromEntries(
  (Object.keys(COOKIE_ENV) as Persona[]).map((p) => [p, envStr(COOKIE_ENV[p])]),
) as Record<Persona, string | undefined>

const F = {
  ORG_A_ID: envStr('SUPERPNJ_TEST_ORG_A_ID') ?? '25252525-2525-4252-8252-252525252525',
  KELAS_TI3A_ID: envStr('SUPERPNJ_TEST_KELAS_TI3A_ID') ?? '',
  KELAS_TI3B_ID: envStr('SUPERPNJ_TEST_KELAS_TI3B_ID') ?? '',
  PROKER_DISETUJUI_ID: envStr('SUPERPNJ_TEST_PROKER_DISETUJUI_ID') ?? '',
} as const

const HAS_HARNESS =
  Object.values(COOKIES).every(Boolean) &&
  Boolean(F.KELAS_TI3A_ID) &&
  Boolean(F.KELAS_TI3B_ID) &&
  Boolean(F.PROKER_DISETUJUI_ID)

const LAPORAN_SEED = '24242424-2424-4242-8242-242424242424'
const PEMINJAMAN_SEED = '15151515-1515-4151-8151-151515151515'
const PINJAMAN_BUKU_SEED = 'b2000000-0000-4000-8000-000000000001'
const EVENT_SEED = '20202020-2020-4202-8202-020202020202'
const KARYA_PUBLIK = 'a3000000-0000-4000-8000-000000000001'
const KARYA_DIAJUKAN = 'a3000000-0000-4000-8000-000000000007'
const RANI_USER = '22222222-2222-4222-8222-222222222222'

const ORIGIN = Bun.env.APP_ORIGIN ?? 'http://localhost:3000'

async function call(method: string, path: string, persona?: Persona) {
  const headers: Record<string, string> = { origin: ORIGIN }
  if (persona) {
    const cookie = COOKIES[persona]
    if (!cookie) throw new Error(`Harness: cookie ${COOKIE_ENV[persona]} belum diisi`)
    headers['cookie'] = `__Host-sid=${cookie}`
  }
  const res = await app.handle(new Request(`http://localhost${path}`, { method, headers }))
  const text = await res.text()
  let body: any = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { status: res.status, body }
}

async function callJson(method: string, path: string, persona: Persona, json: unknown, idempotencyKey?: string) {
  const headers: Record<string, string> = { origin: ORIGIN, 'content-type': 'application/json' }
  const cookie = COOKIES[persona]
  if (!cookie) throw new Error(`Harness: cookie ${COOKIE_ENV[persona]} belum diisi`)
  headers['cookie'] = `__Host-sid=${cookie}`
  if (idempotencyKey) headers['idempotency-key'] = idempotencyKey
  const res = await app.handle(
    new Request(`http://localhost${path}`, { method, headers, body: JSON.stringify(json) }),
  )
  const text = await res.text()
  let body: any = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { status: res.status, body }
}

function expectList(body: any): any[] {
  expect(Array.isArray(body?.data)).toBe(true)
  return body.data as any[]
}

// ===========================================================================
// Poin 1 — super_admin membaca Laporan (sebelumnya 403 di keempat rute)
// ===========================================================================
describe('RBAC-FIX P1 — super_admin membaca Laporan', () => {
  test.skipIf(!HAS_HARNESS)('SA GET /laporan/ -> 200', async () => {
    const { status } = await call('GET', '/api/v1/laporan/', 'SUPERADMIN')
    expect(status).toBe(200)
  })
  test.skipIf(!HAS_HARNESS)('SA GET /laporan/:id -> 200', async () => {
    const { status, body } = await call('GET', `/api/v1/laporan/${LAPORAN_SEED}`, 'SUPERADMIN')
    expect(status).toBe(200)
    expect(body?.data?.id).toBe(LAPORAN_SEED)
  })
  test.skipIf(!HAS_HARNESS)('SA GET /laporan/:id/lampiran (tanpa foto) -> 404 Lampiran, bukan 403', async () => {
    const { status, body } = await call('GET', `/api/v1/laporan/${LAPORAN_SEED}/lampiran`, 'SUPERADMIN')
    expect(status).toBe(404)
    expect(body?.error?.message).toMatch(/Lampiran tidak ditemukan/)
  })
  test.skipIf(!HAS_HARNESS)('SA GET /laporan/analitik -> 200', async () => {
    const { status } = await call('GET', '/api/v1/laporan/analitik', 'SUPERADMIN')
    expect(status).toBe(200)
  })
  test.skipIf(!HAS_HARNESS)('panitia tetap 403 di /laporan/ (matriks: tanpa R)', async () => {
    const { status } = await call('GET', '/api/v1/laporan/', 'PANITIA')
    expect(status).toBe(403)
  })
})

// ===========================================================================
// Poin 2 — dosen membaca peminjaman / laporan / proker (sebelumnya 403)
// ===========================================================================
describe('RBAC-FIX P2 — dosen membaca peminjaman/laporan/proker', () => {
  test.skipIf(!HAS_HARNESS)('dosen GET /peminjaman -> 200', async () => {
    const { status } = await call('GET', '/api/v1/peminjaman', 'DOSEN')
    expect(status).toBe(200)
  })
  test.skipIf(!HAS_HARNESS)('dosen GET /peminjaman/:id -> 200', async () => {
    const { status, body } = await call('GET', `/api/v1/peminjaman/${PEMINJAMAN_SEED}`, 'DOSEN')
    expect(status).toBe(200)
    expect(body?.data?.id).toBe(PEMINJAMAN_SEED)
  })
  test.skipIf(!HAS_HARNESS)('dosen GET /laporan/ + /laporan/:id -> 200', async () => {
    expect((await call('GET', '/api/v1/laporan/', 'DOSEN')).status).toBe(200)
    const { status, body } = await call('GET', `/api/v1/laporan/${LAPORAN_SEED}`, 'DOSEN')
    expect(status).toBe(200)
    expect(body?.data?.id).toBe(LAPORAN_SEED)
  })
  test.skipIf(!HAS_HARNESS)('dosen GET /laporan/:id/lampiran (tanpa foto) -> 404 Lampiran, bukan 403', async () => {
    const { status, body } = await call('GET', `/api/v1/laporan/${LAPORAN_SEED}/lampiran`, 'DOSEN')
    expect(status).toBe(404)
    expect(body?.error?.message).toMatch(/Lampiran tidak ditemukan/)
  })
  test.skipIf(!HAS_HARNESS)('dosen GET /proker + /proker/:id -> 200', async () => {
    expect((await call('GET', '/api/v1/proker', 'DOSEN')).status).toBe(200)
    const { status, body } = await call('GET', `/api/v1/proker/${F.PROKER_DISETUJUI_ID}`, 'DOSEN')
    expect(status).toBe(200)
    expect(body?.data?.id).toBe(F.PROKER_DISETUJUI_ID)
  })
})

// ===========================================================================
// Poin 3 — admin_jurusan membaca registrasi/rekap/qr-token event (dulu 403)
// ===========================================================================
describe('RBAC-FIX P3 — admin_jurusan membaca registrasi/rekap/qr-token', () => {
  test.skipIf(!HAS_HARNESS)('AJ GET /events/:id/registrasi -> 200', async () => {
    const { status } = await call('GET', `/api/v1/events/${EVENT_SEED}/registrasi`, 'ADMIN_JURUSAN')
    expect(status).toBe(200)
  })
  test.skipIf(!HAS_HARNESS)('AJ GET /events/:id/rekap -> 200', async () => {
    const { status } = await call('GET', `/api/v1/events/${EVENT_SEED}/rekap`, 'ADMIN_JURUSAN')
    expect(status).toBe(200)
  })
  test.skipIf(!HAS_HARNESS)('AJ GET /events/:id/qr-token -> 200 (token dibuat dulu via POST panitia — GET kini read-only, putaran 11)', async () => {
    // EVENT_SEED dibuat seed tanpa token: POST dulu sebagai penyelenggara,
    // baru AJ boleh membaca token yang sama lewat GET.
    const created = await call('POST', `/api/v1/events/${EVENT_SEED}/qr-token`, 'PANITIA')
    // Putaran 12 (RENDAH-7): 200 bila token aktif sudah ada (seed sudah
    // punya token untuk EVENT_SEED), 201 bila baru dibuat.
    expect([200, 201]).toContain(created.status)
    const { status, body } = await call('GET', `/api/v1/events/${EVENT_SEED}/qr-token`, 'ADMIN_JURUSAN')
    expect(status).toBe(200)
    expect(body?.data?.token).toBe(created.body?.data?.token)
  })
  test.skipIf(!HAS_HARNESS)('dosen tetap 403 di /events/:id/registrasi', async () => {
    const { status } = await call('GET', `/api/v1/events/${EVENT_SEED}/registrasi`, 'DOSEN')
    expect(status).toBe(403)
  })
  test.skipIf(!HAS_HARNESS)('AJ tetap 403 di tulis event (POST publish — baca saja yang dibuka)', async () => {
    const { status } = await call('POST', `/api/v1/events/${EVENT_SEED}/publish`, 'ADMIN_JURUSAN')
    expect(status).toBe(403)
  })
})

// ===========================================================================
// Poin 4 — pengelola fasilitas: laporan ter-scope + audit-log ter-scope +
// jadwal 200 [] (bukan 404)
// ===========================================================================
describe('RBAC-FIX P4 — pengelola fasilitas', () => {
  test.skipIf(!HAS_HARNESS)('PF GET /laporan/ -> 200 + HANYA laporan terkait fasilitas', async () => {
    const { status, body } = await call('GET', '/api/v1/laporan/', 'PENGELOLA')
    expect(status).toBe(200)
    for (const r of expectList(body)) expect(r.fasilitas_id).not.toBeNull()
  })
  test.skipIf(!HAS_HARNESS)('PF GET /laporan/:id (terkait fasilitas) -> 200', async () => {
    const { status } = await call('GET', `/api/v1/laporan/${LAPORAN_SEED}`, 'PENGELOLA')
    expect(status).toBe(200)
  })
  test.skipIf(!HAS_HARNESS)('PF GET /audit-log -> 200 + HANYA modul facility', async () => {
    // Buat 1 baris audit modul facility via B05 (mahasiswa meminjam Aula di
    // tanggal jauh yang pasti kosong — Sabtu, tanpa kuliah) supaya test ini
    // bermakna walau audit_log masih kosong di DB fresh (harness me-reset
    // sebelum run). Kunci idempotensi tetap -> run ulang tanpa reset aman.
    const created = await callJson(
      'POST',
      '/api/v1/peminjaman',
      'MAHASISWA',
      {
        fasilitas_id: '77777777-7777-4777-8777-777777777777',
        tanggal: '2027-01-09',
        jam_mulai: '13:00',
        jam_selesai: '15:00',
        keperluan: 'Uji RBAC audit-log',
        jumlah_orang: 5,
      },
      '11111111-1111-4111-8111-111111111111',
    )
    // 201 = dibuat sekarang; 409 = slot sudah terisi run sebelumnya (baris
    // audit facility-nya tetap ada dari run itu).
    expect([201, 409]).toContain(created.status)
    const { status, body } = await call('GET', '/api/v1/audit-log', 'PENGELOLA')
    expect(status).toBe(200)
    expect(body?.meta?.total).toBeGreaterThan(0)
    for (const r of expectList(body)) expect(r.modul).toBe('facility')
  })
  test.skipIf(!HAS_HARNESS)('PF GET /audit-log?modul=academic -> 200 + tetap HANYA facility (filter dipaksa)', async () => {
    const { status, body } = await call('GET', '/api/v1/audit-log?modul=academic', 'PENGELOLA')
    expect(status).toBe(200)
    for (const r of expectList(body)) expect(r.modul).toBe('facility')
  })
  test.skipIf(!HAS_HARNESS)("PF GET /audit-log?modul=fasilitas (alias) -> 200 + HANYA facility", async () => {
    const { status, body } = await call('GET', '/api/v1/audit-log?modul=fasilitas', 'PENGELOLA')
    expect(status).toBe(200)
    for (const r of expectList(body)) expect(r.modul).toBe('facility')
  })
  test.skipIf(!HAS_HARNESS)('dosen tetap 403 di /audit-log', async () => {
    const { status } = await call('GET', '/api/v1/audit-log', 'DOSEN')
    expect(status).toBe(403)
  })
  // Walkthrough 28 Nov: staf tanpa filter kelas kini melihat SEMUA jadwal
  // (bukan []) — perilaku disengaja, lihat academic.contract.test.ts.
  test.skipIf(!HAS_HARNESS)('PF GET /academic/jadwal-kuliah -> 200 + data jadwal (bukan 404)', async () => {
    const { status, body } = await call('GET', '/api/v1/academic/jadwal-kuliah', 'PENGELOLA')
    expect(status).toBe(200)
    expect(expectList(body).length).toBeGreaterThan(0)
  })
  test.skipIf(!HAS_HARNESS)('PF GET /jadwal-kuliah (prefix legacy) -> 200 + data jadwal', async () => {
    const { status, body } = await call('GET', '/api/v1/jadwal-kuliah', 'PENGELOLA')
    expect(status).toBe(200)
    expect(expectList(body).length).toBeGreaterThan(0)
  })
})

// ===========================================================================
// Poin 5 — ormawa & panitia: peminjaman + laporan + jadwal 200 []
// ===========================================================================
describe('RBAC-FIX P5 — ormawa & panitia', () => {
  test.skipIf(!HAS_HARNESS)('ormawa GET /peminjaman -> 200 (miliknya saja)', async () => {
    const { status, body } = await call('GET', '/api/v1/peminjaman', 'PENGURUS')
    expect(status).toBe(200)
    expect(expectList(body).some((r) => r.id === PEMINJAMAN_SEED)).toBe(false)
  })
  test.skipIf(!HAS_HARNESS)('panitia GET /peminjaman -> 200 (miliknya saja)', async () => {
    const { status, body } = await call('GET', '/api/v1/peminjaman', 'PANITIA')
    expect(status).toBe(200)
    expect(expectList(body).some((r) => r.id === PEMINJAMAN_SEED)).toBe(false)
  })
  test.skipIf(!HAS_HARNESS)("ormawa GET /peminjaman/:id milik orang lain -> 404 (bukan 403)", async () => {
    const { status } = await call('GET', `/api/v1/peminjaman/${PEMINJAMAN_SEED}`, 'PENGURUS')
    expect(status).toBe(404)
  })
  test.skipIf(!HAS_HARNESS)('panitia GET /peminjaman/:id milik orang lain -> 404', async () => {
    const { status } = await call('GET', `/api/v1/peminjaman/${PEMINJAMAN_SEED}`, 'PANITIA')
    expect(status).toBe(404)
  })
  test.skipIf(!HAS_HARNESS)('ormawa GET /laporan/ -> 200 (miliknya saja)', async () => {
    const { status } = await call('GET', '/api/v1/laporan/', 'PENGURUS')
    expect(status).toBe(200)
  })
  test.skipIf(!HAS_HARNESS)('ormawa GET /laporan/:id milik orang lain -> 404', async () => {
    const { status } = await call('GET', `/api/v1/laporan/${LAPORAN_SEED}`, 'PENGURUS')
    expect(status).toBe(404)
  })
  // Walkthrough 28 Nov: staf tanpa filter kelas kini melihat SEMUA jadwal
  // (bukan []) — perilaku disengaja, lihat academic.contract.test.ts.
  test.skipIf(!HAS_HARNESS)('ormawa & panitia GET /academic/jadwal-kuliah -> 200 + data jadwal', async () => {
    for (const p of ['PENGURUS', 'PANITIA'] as const) {
      const { status, body } = await call('GET', '/api/v1/academic/jadwal-kuliah', p)
      expect(status).toBe(200)
      expect(expectList(body).length).toBeGreaterThan(0)
    }
  })
})

// ===========================================================================
// Poin 6 — mahasiswa membaca detail kelasnya SENDIRI (dulu 403)
// ===========================================================================
describe('RBAC-FIX P6 — mahasiswa membaca detail kelasnya sendiri', () => {
  test.skipIf(!HAS_HARNESS)('mahasiswa GET /academic/kelas/:id (kelasnya) -> 200', async () => {
    const { status, body } = await call('GET', `/api/v1/academic/kelas/${F.KELAS_TI3A_ID}`, 'MAHASISWA')
    expect(status).toBe(200)
    expect(body?.data?.id).toBe(F.KELAS_TI3A_ID)
  })
  test.skipIf(!HAS_HARNESS)('mahasiswa GET /kelas/:id (prefix legacy, kelasnya) -> 200', async () => {
    const { status } = await call('GET', `/api/v1/kelas/${F.KELAS_TI3A_ID}`, 'MAHASISWA')
    expect(status).toBe(200)
  })
  test.skipIf(!HAS_HARNESS)('mahasiswa GET /academic/kelas/:id (kelas lain) -> 404', async () => {
    const { status } = await call('GET', `/api/v1/academic/kelas/${F.KELAS_TI3B_ID}`, 'MAHASISWA')
    expect(status).toBe(404)
  })
  test.skipIf(!HAS_HARNESS)('pengelola/ormawa/panitia GET /academic/kelas/:id -> 403 (tetap)', async () => {
    for (const p of ['PENGELOLA', 'PENGURUS', 'PANITIA'] as const) {
      const { status } = await call('GET', `/api/v1/academic/kelas/${F.KELAS_TI3A_ID}`, p)
      expect(status).toBe(403)
    }
  })
})

// ===========================================================================
// Poin 7 — pinjaman perpustakaan orang lain: hanya pemilik + AJ + SA
// ===========================================================================
describe('RBAC-FIX P7 — pinjaman perpustakaan orang lain -> 404', () => {
  test.skipIf(!HAS_HARNESS)('ormawa/panitia/pengelola GET /perpustakaan/pinjaman/:id (milik Rani) -> 404', async () => {
    for (const p of ['PENGURUS', 'PANITIA', 'PENGELOLA'] as const) {
      const { status } = await call('GET', `/api/v1/perpustakaan/pinjaman/${PINJAMAN_BUKU_SEED}`, p)
      expect(status).toBe(404)
    }
  })
  test.skipIf(!HAS_HARNESS)('dosen GET /perpustakaan/pinjaman/:id (milik Rani) -> 404 (scoped deny-by-404, sudah benar)', async () => {
    const { status } = await call('GET', `/api/v1/perpustakaan/pinjaman/${PINJAMAN_BUKU_SEED}`, 'DOSEN')
    expect(status).toBe(404)
  })
  test.skipIf(!HAS_HARNESS)('pemilik (Rani) GET /perpustakaan/pinjaman/:id -> 200', async () => {
    const { status, body } = await call('GET', `/api/v1/perpustakaan/pinjaman/${PINJAMAN_BUKU_SEED}`, 'MAHASISWA')
    expect(status).toBe(200)
    expect(body?.data?.id).toBe(PINJAMAN_BUKU_SEED)
  })
  test.skipIf(!HAS_HARNESS)('admin_jurusan + super_admin GET /perpustakaan/pinjaman/:id -> 200', async () => {
    for (const p of ['ADMIN_JURUSAN', 'SUPERADMIN'] as const) {
      const { status } = await call('GET', `/api/v1/perpustakaan/pinjaman/${PINJAMAN_BUKU_SEED}`, p)
      expect(status).toBe(200)
    }
  })
  test.skipIf(!HAS_HARNESS)('ormawa GET /perpustakaan/pinjaman (daftar) -> 200 + TIDAK memuat pinjaman Rani', async () => {
    const { status, body } = await call('GET', '/api/v1/perpustakaan/pinjaman', 'PENGURUS')
    expect(status).toBe(200)
    expect(expectList(body).some((r) => r.id === PINJAMAN_BUKU_SEED)).toBe(false)
  })
  test.skipIf(!HAS_HARNESS)('pemilik GET /perpustakaan/pinjaman (daftar) -> 200 + memuat pinjamannya', async () => {
    const { status, body } = await call('GET', '/api/v1/perpustakaan/pinjaman', 'MAHASISWA')
    expect(status).toBe(200)
    expect(expectList(body).some((r) => r.id === PINJAMAN_BUKU_SEED)).toBe(true)
  })
})

// ===========================================================================
// Poin 8 — anggota organisasi: dosen + admin_jurusan diizinkan (dulu 403)
// ===========================================================================
describe('RBAC-FIX P8 — anggota organisasi', () => {
  test.skipIf(!HAS_HARNESS)('dosen GET /organisasi/:id/anggota -> 200', async () => {
    const { status } = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, 'DOSEN')
    expect(status).toBe(200)
  })
  test.skipIf(!HAS_HARNESS)('admin_jurusan GET /organisasi/:id/anggota -> 200', async () => {
    const { status } = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, 'ADMIN_JURUSAN')
    expect(status).toBe(200)
  })
  test.skipIf(!HAS_HARNESS)('pengurus org itu GET /organisasi/:id/anggota -> 200', async () => {
    const { status } = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, 'PENGURUS')
    expect(status).toBe(200)
  })
  test.skipIf(!HAS_HARNESS)('mahasiswa luar (bukan anggota) GET /organisasi/:id/anggota -> 403 (tetap)', async () => {
    const { status } = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, 'MAHASISWA_LUAR')
    expect(status).toBe(403)
  })
  test.skipIf(!HAS_HARNESS)('pengelola fasilitas GET /organisasi/:id/anggota -> 403 (tetap)', async () => {
    const { status } = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, 'PENGELOLA')
    expect(status).toBe(403)
  })
})

// ===========================================================================
// Poin 9 — Repository: katalog publik untuk semua peran terautentikasi
// ===========================================================================
describe('RBAC-FIX P9 — Repository dibaca semua peran', () => {
  test.skipIf(!HAS_HARNESS)('pengelola/ormawa/panitia GET /repository/karya -> 200', async () => {
    for (const p of ['PENGELOLA', 'PENGURUS', 'PANITIA'] as const) {
      const { status } = await call('GET', '/api/v1/repository/karya', p)
      expect(status).toBe(200)
    }
  })
  test.skipIf(!HAS_HARNESS)('pengelola GET /repository/karya/saya + /karya/:id (dipublikasikan) -> 200', async () => {
    expect((await call('GET', '/api/v1/repository/karya/saya', 'PENGELOLA')).status).toBe(200)
    const { status } = await call('GET', `/api/v1/repository/karya/${KARYA_PUBLIK}`, 'PENGELOLA')
    expect(status).toBe(200)
  })
  test.skipIf(!HAS_HARNESS)('pengelola GET /repository/karya/:id (diajukan, bukan miliknya) -> 404 (scope service tetap)', async () => {
    const { status } = await call('GET', `/api/v1/repository/karya/${KARYA_DIAJUKAN}`, 'PENGELOLA')
    expect(status).toBe(404)
  })
  // Walkthrough 28 Nov (migrasi 019): karya seed kini PUNYA berkas, jadi unduh
  // KARYA_PUBLIK -> 200 + unduh_url. Jalur "tanpa file -> 404" tetap terkunci
  // di modules/repository/repository.test.ts ('unduh karya dipublikasikan
  // tanpa file -> 404', karya file-less dibuat sendiri di sana).
  test.skipIf(!HAS_HARNESS)('pengelola GET /repository/karya/:id/unduh (karya seed kini berberkas) -> 200 + unduh_url', async () => {
    const { status, body } = await call('GET', `/api/v1/repository/karya/${KARYA_PUBLIK}/unduh`, 'PENGELOLA')
    expect(status).toBe(200)
    expect(body?.data?.unduh_url).toBeTruthy()
  })
})

// ===========================================================================
// Poin 10 — E-Learning TETAP terbatas (by-design, guard tidak diubah)
// ===========================================================================
describe('RBAC-FIX P10 — E-Learning tetap terbatas (by-design)', () => {
  test.skipIf(!HAS_HARNESS)('pengelola/ormawa/panitia GET /elearning/kursus -> 403 (tetap)', async () => {
    for (const p of ['PENGELOLA', 'PENGURUS', 'PANITIA'] as const) {
      const { status } = await call('GET', '/api/v1/elearning/kursus', p)
      expect(status).toBe(403)
    }
  })
})

// ===========================================================================
// Poin 11 — mata kuliah dibaca pengelola/ormawa/panitia (dulu 403)
// ===========================================================================
describe('RBAC-FIX P11 — mata kuliah dibaca semua peran', () => {
  test.skipIf(!HAS_HARNESS)('pengelola/ormawa/panitia GET /academic/mata-kuliah -> 200', async () => {
    for (const p of ['PENGELOLA', 'PENGURUS', 'PANITIA'] as const) {
      const { status } = await call('GET', '/api/v1/academic/mata-kuliah', p)
      expect(status).toBe(200)
    }
  })
  test.skipIf(!HAS_HARNESS)('panitia GET /mata-kuliah (prefix legacy) -> 200', async () => {
    const { status } = await call('GET', '/api/v1/mata-kuliah', 'PANITIA')
    expect(status).toBe(200)
  })
})

// ===========================================================================
// Poin 12 — /status SENGAJA 404 tanpa X-Status-Key (hidden endpoint)
// ===========================================================================
describe('RBAC-FIX P12 — /status hidden endpoint (by-design)', () => {
  test.skipIf(!HAS_HARNESS)('GET /api/v1/status tanpa key -> 404 (bukan 401/403 — jangan bocorkan keberadaan)', async () => {
    const { status, body } = await call('GET', '/api/v1/status')
    expect(status).toBe(404)
    expect(body?.error?.code).toBe('NOT_FOUND')
  })
  test.skipIf(!HAS_HARNESS)('GET /api/v1/status dengan login SA tapi tanpa key -> tetap 404', async () => {
    const { status } = await call('GET', '/api/v1/status', 'SUPERADMIN')
    expect(status).toBe(404)
  })
})

// ===========================================================================
// Poin 13(b) — karya/saya (semua status milik sendiri) vs katalog (hanya
// dipublikasikan): selisih jumlah BUKAN bug. Mekanisme diuji di sini.
// ===========================================================================
describe('RBAC-FIX P13b — karya/saya vs katalog (bukan bug)', () => {
  test.skipIf(!HAS_HARNESS)('karya/saya milik Rani memuat status diajukan + ditolak (semua status)', async () => {
    const { status, body } = await call('GET', '/api/v1/repository/karya/saya?per_page=100', 'MAHASISWA')
    expect(status).toBe(200)
    const items = expectList(body)
    expect(items.length).toBeGreaterThan(0)
    for (const k of items) expect(k.penulis_id).toBe(RANI_USER)
    const statuses = new Set(items.map((k) => k.status))
    expect(statuses.has('diajukan')).toBe(true)
    expect(statuses.has('ditolak')).toBe(true)
  })
  test.skipIf(!HAS_HARNESS)('katalog untuk mahasiswa HANYA berisi yang dipublikasikan', async () => {
    const { status, body } = await call('GET', '/api/v1/repository/karya?per_page=100', 'MAHASISWA')
    expect(status).toBe(200)
    const items = expectList(body)
    expect(items.length).toBeGreaterThan(0)
    for (const k of items) expect(k.status).toBe('dipublikasikan')
  })
})
