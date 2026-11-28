// SuperPNJ — Modul C Pengaduan — walkthrough organik 28 Nov 2026 (#3).
// Regresi backend untuk defect detail pengaduan:
//  - 'Pelapor' menampilkan placeholder mentah 'Pelapor (nama disembunyikan
//    bila bukan petugas)' padahal viewer-nya petugas/super_admin —
//    backend tidak pernah mengirim `pelapor_nama`.
//  - 'Penanggung jawab: Petugas belum tercatat' padahal list bilang
//    'Petugas ditugaskan' — backend tidak mengirim `petugas_nama`.
//  - 'Lacak Status' menampilkan 'Diajukan (menunggu)' padahal laporan
//    sudah Diverifikasi — laporan seed 24242424 berstatus diverifikasi
//    tapi riwayatnya TIDAK PUNYA baris 'diajukan'; service kini
//    menyintesis entri awal itu.
//  - Update riwayat menampilkan 'oleh Pengguna' — backend tidak mengirim
//    `penulis_nama`.
// Aturan mask (lihat service.ts PELAPOR_NAMA_SEE_ROLES): nama asli pelapor
// hanya untuk pengelola_fasilitas + super_admin + admin_jurusan + pelapor
// sendiri; dosen + mahasiswa bukan pemilik mendapat null.
// Route test via app.handle — tanpa buka port. Bun test.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { getSql } from '../../core/db'

let appPromise: Promise<any> | null = null
async function getApp() {
  if (!appPromise) appPromise = import('../../app').then((m) => m.app)
  return appPromise
}

const BASE = '/api/v1/laporan'
const LAPORAN = (id: string) => `${BASE}/${id}`
const STATUS = (id: string) => `${BASE}/${id}/status`

// Seed (db/seed.sql, dijalankan harness): 1 laporan contoh AC Lab TI 1,
// status 'diverifikasi', petugas staf 99999999 (Demo Staf Petugas), pelapor
// mahasiswa eeeeeeee (Demo Mahasiswa), SATU update 'diverifikasi' saja.
const SEED_LAPORAN_ID = '24242424-2424-4242-8242-242424242424'
const SEED_PETUGAS_ID = '99999999-9999-4999-8999-999999999999'
const MHS_USER_ID = '22222222-2222-4222-8222-222222222222'
const DOSEN_USER_ID = '33333333-3333-4333-8333-333333333333'
const ADMIN_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SUPERADMIN_USER_ID = '11111111-1111-4111-8111-111111111111'
const PANITIA_USER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

// Mahasiswa fixture KHUSUS file ini (UUID baru, tidak dipakai file lain).
const MHS_WALK_USER_ID = 'f9f9f9f9-f9f9-49f9-89f9-f9f9f9f9f9f9'
const MHS_WALK_NIM = '23019902'

type CallResult = { status: number; body: any; headers: Headers }
async function call(
  method: string,
  path: string,
  opts: { headers?: Record<string, string>; json?: unknown } = {},
): Promise<CallResult> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) }
  let body: BodyInit | undefined
  if (opts.json !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(opts.json)
  }
  const app = await getApp()
  const res = await app.handle(new Request(`http://localhost${path}`, { method, headers, body }))
  const text = await res.text()
  let parsed: any = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = text
  }
  return { status: res.status, body: parsed, headers: res.headers }
}

const sessionTokens: string[] = []
async function sessionCookie(userId: string, role: string): Promise<Record<string, string>> {
  const { sha256 } = await import('../../core/auth')
  const sql = getSql()
  const token = crypto.randomUUID()
  sessionTokens.push(token)
  await sql`
    INSERT INTO sessions (user_id, token_hash, active_role, ip, device, expires_at)
    VALUES (${userId}, ${sha256(token)}, ${role}, NULL, NULL, now() + interval '24 hours')`
  return { Cookie: `__Host-sid=${token}` }
}

const dibuat: string[] = []

beforeAll(async () => {
  const sql = getSql()
  await sql`INSERT INTO users (id, nama, email, password_hash, role_aktif) VALUES
    (${MHS_WALK_USER_ID}, 'Mahasiswa Walkthrough', 'mahasiswa-walkthrough-28nov-complaint@demo.pnj.ac.id', 'TEST-FIXTURE-NO-LOGIN', 'mahasiswa')
    ON CONFLICT (email) DO NOTHING`
  await sql`INSERT INTO pengguna_peran (user_id, role, aktif) VALUES
    (${MHS_WALK_USER_ID}, 'mahasiswa', TRUE)
    ON CONFLICT DO NOTHING`
  await sql`INSERT INTO mahasiswa (user_id, nim, prodi, kelas_id, angkatan) VALUES
    (${MHS_WALK_USER_ID}, ${MHS_WALK_NIM}, 'Teknik Informatika', '55555555-5555-4555-8555-555555555555', 2026)
    ON CONFLICT (nim) DO NOTHING`
})

afterAll(async () => {
  try {
    const sql = getSql()
    for (const id of dibuat) {
      await sql`DELETE FROM laporan_update WHERE laporan_id = ${id}`
      await sql`DELETE FROM laporan WHERE id = ${id}`
    }
    const { sha256 } = await import('../../core/auth')
    for (const token of sessionTokens) {
      await sql`DELETE FROM sessions WHERE token_hash = ${sha256(token)}`
    }
  } catch {
    // best-effort
  }
})

describe('Walkthrough 28 Nov #3 — nama pelapor/petugas di detail laporan', () => {
  test('admin_jurusan (petugas) melihat nama asli pelapor + petugas', async () => {
    const h = await sessionCookie(ADMIN_USER_ID, 'admin_jurusan')
    const { status, body } = await call('GET', LAPORAN(SEED_LAPORAN_ID), { headers: h })
    expect(status).toBe(200)
    expect(body.data.pelapor_nama).toBe('Demo Mahasiswa')
    expect(body.data.petugas_nama).toBe('Demo Staf Petugas')
    expect(body.data.petugas_id).toBe(SEED_PETUGAS_ID)
  })

  test('super_admin melihat nama asli pelapor', async () => {
    const h = await sessionCookie(SUPERADMIN_USER_ID, 'super_admin')
    const { status, body } = await call('GET', LAPORAN(SEED_LAPORAN_ID), { headers: h })
    expect(status).toBe(200)
    expect(body.data.pelapor_nama).toBe('Demo Mahasiswa')
  })

  test('pelapor sendiri melihat namanya sendiri', async () => {
    const h = await sessionCookie(MHS_USER_ID, 'mahasiswa')
    const { status, body } = await call('GET', LAPORAN(SEED_LAPORAN_ID), { headers: h })
    expect(status).toBe(200)
    expect(body.data.pelapor_nama).toBe('Demo Mahasiswa')
  })

  test('dosen (boleh baca, bukan petugas) mendapat pelapor_nama null — mask', async () => {
    const h = await sessionCookie(DOSEN_USER_ID, 'dosen')
    const { status, body } = await call('GET', LAPORAN(SEED_LAPORAN_ID), { headers: h })
    expect(status).toBe(200)
    expect(body.data.pelapor_nama).toBeNull()
    // Nama petugas BUKAN data pribadi pelapor — tetap tampil.
    expect(body.data.petugas_nama).toBe('Demo Staf Petugas')
  })
})

describe('Walkthrough 28 Nov #3 — Lacak Status: entri awal diajukan tidak hilang', () => {
  test('seed diverifikasi: riwayat memuat diajukan (sintesis) + diverifikasi', async () => {
    const h = await sessionCookie(ADMIN_USER_ID, 'admin_jurusan')
    const { status, body } = await call('GET', LAPORAN(SEED_LAPORAN_ID), { headers: h })
    expect(status).toBe(200)
    const riwayat = body.data.riwayat as Array<{ status_baru: string; penulis_nama?: string | null }>
    expect(riwayat.map((u) => u.status_baru)).toEqual(['diajukan', 'diverifikasi'])
    // Entri diverifikasi ditulis admin jurusan seed — namanya ter-resolve.
    expect(riwayat[1]?.penulis_nama).toBe('Demo Admin Jurusan')
    // Entri sintetis diajukan ditulis atas nama pelapor.
    expect(riwayat[0]?.penulis_nama).toBe('Demo Mahasiswa')
  })

  test('laporan baru: riwayat lengkap + nama penulis di tiap entri', async () => {
    const mhs = await sessionCookie(MHS_WALK_USER_ID, 'mahasiswa')
    const admin = await sessionCookie(ADMIN_USER_ID, 'admin_jurusan')
    const created = await call('POST', BASE, {
      headers: mhs,
      json: {
        kategori: 'kerusakan_fasilitas',
        lokasi: 'Lab Komputer TI 1',
        deskripsi: 'Walkthrough #3 — AC mati, riwayat dan nama.',
      },
    })
    expect([200, 201]).toContain(created.status)
    const id = created.body.data.id as string
    dibuat.push(id)
    expect(created.body.data.pelapor_nama).toBe('Mahasiswa Walkthrough')
    const patched = await call('PATCH', STATUS(id), {
      headers: admin,
      json: { status: 'diverifikasi', pesan: 'Diterima, teknisi dijadwalkan.', petugas_id: SEED_PETUGAS_ID },
    })
    expect(patched.status).toBe(200)
    expect(patched.body.data.petugas_nama).toBe('Demo Staf Petugas')
    expect(patched.body.data.pelapor_nama).toBe('Mahasiswa Walkthrough')
    const { status, body } = await call('GET', LAPORAN(id), { headers: admin })
    expect(status).toBe(200)
    const riwayat = body.data.riwayat as Array<{ status_baru: string; penulis_nama?: string | null }>
    expect(riwayat.map((u) => u.status_baru)).toEqual(['diajukan', 'diverifikasi'])
    expect(riwayat[0]?.penulis_nama).toBe('Mahasiswa Walkthrough')
    expect(riwayat[1]?.penulis_nama).toBe('Demo Admin Jurusan')
  })

  test('daftar (C101) sebagai admin membawa nama pelapor + petugas', async () => {
    // Laporan baru dibuat di sini lalu dicari di daftar — jangan andalkan
    // laporan seed 24242424 ada di halaman 1: pada full run paralel total
    // laporan bisa >100 dan laporan seed (created_at lama, sort DESC)
    // terdorong ke halaman berikutnya. Laporan yang baru dibuat selalu
    // berada di puncak daftar DESC sehingga pasti ada di halaman 1.
    const mhs = await sessionCookie(MHS_WALK_USER_ID, 'mahasiswa')
    const admin = await sessionCookie(ADMIN_USER_ID, 'admin_jurusan')
    const created = await call('POST', BASE, {
      headers: mhs,
      json: {
        kategori: 'kerusakan_fasilitas',
        lokasi: 'Lab Komputer TI 1',
        deskripsi: 'Walkthrough #3 — daftar membawa nama pelapor.',
      },
    })
    expect([200, 201]).toContain(created.status)
    const id = created.body.data.id as string
    dibuat.push(id)
    const { status, body } = await call('GET', `${BASE}?status=diajukan&per_page=100`, { headers: admin })
    expect(status).toBe(200)
    const item = (body.data as Array<Record<string, unknown>>).find((l) => l.id === id)
    expect(item).toBeDefined()
    expect(item?.pelapor_nama).toBe('Mahasiswa Walkthrough')
    // Tugaskan petugas, lalu daftar harus ikut me-resolve namanya.
    const patched = await call('PATCH', STATUS(id), {
      headers: admin,
      json: { status: 'diverifikasi', pesan: 'Diterima.', petugas_id: SEED_PETUGAS_ID },
    })
    expect(patched.status).toBe(200)
    const after = await call('GET', `${BASE}?status=diverifikasi&per_page=100`, { headers: admin })
    expect(after.status).toBe(200)
    const item2 = (after.body.data as Array<Record<string, unknown>>).find((l) => l.id === id)
    expect(item2).toBeDefined()
    expect(item2?.pelapor_nama).toBe('Mahasiswa Walkthrough')
    expect(item2?.petugas_nama).toBe('Demo Staf Petugas')
  })
})

describe('Walkthrough 28 Nov putaran 2 #3 — aksi admin super_admin di detail pengaduan', () => {
  // Anti-duplikasi isi C102 (60 detik, in-memory): tiap laporan baru WAJIB
  // deskripsi unik, kalau tidak create ke-2+ dalam 60 detik kena 409 DUPLICATE.
  let nomorLaporan = 0
  async function laporanDiajukanBaru(): Promise<string> {
    nomorLaporan += 1
    const mhs = await sessionCookie(MHS_WALK_USER_ID, 'mahasiswa')
    const created = await call('POST', BASE, {
      headers: mhs,
      json: {
        kategori: 'kebersihan',
        lokasi: 'Kantin Pusat',
        deskripsi: `Putaran 2 #3 — laporan untuk aksi super_admin (#${nomorLaporan}).`,
      },
    })
    expect([200, 201]).toContain(created.status)
    const id = created.body.data.id as string
    dibuat.push(id)
    return id
  }

  test('super_admin PATCH diajukan -> diverifikasi (C104) -> 200', async () => {
    const id = await laporanDiajukanBaru()
    const sa = await sessionCookie(SUPERADMIN_USER_ID, 'super_admin')
    const { status, body } = await call('PATCH', STATUS(id), {
      headers: sa,
      json: { status: 'diverifikasi', pesan: 'Diterima super admin, diverifikasi.' },
    })
    expect(status).toBe(200)
    expect(body.data.status).toBe('diverifikasi')
    expect(body.data.pelapor_nama).toBe('Mahasiswa Walkthrough')
  })

  test('super_admin rantai penuh: verifikasi -> tugaskan (assign) -> selesai', async () => {
    const id = await laporanDiajukanBaru()
    const sa = await sessionCookie(SUPERADMIN_USER_ID, 'super_admin')
    const r1 = await call('PATCH', STATUS(id), {
      headers: sa,
      json: { status: 'diverifikasi', pesan: 'Verifikasi super admin.' },
    })
    expect(r1.status).toBe(200)
    const r2 = await call('PATCH', STATUS(id), {
      headers: sa,
      json: { status: 'ditindaklanjuti', pesan: 'Ditugaskan ke petugas.', petugas_id: SEED_PETUGAS_ID },
    })
    expect(r2.status).toBe(200)
    expect(r2.body.data.status).toBe('ditindaklanjuti')
    expect(r2.body.data.petugas_id).toBe(SEED_PETUGAS_ID)
    expect(r2.body.data.petugas_nama).toBe('Demo Staf Petugas')
    const r3 = await call('PATCH', STATUS(id), {
      headers: sa,
      json: { status: 'selesai', pesan: 'Selesai diperbaiki.' },
    })
    expect(r3.status).toBe(200)
    expect(r3.body.data.status).toBe('selesai')
    const detail = await call('GET', LAPORAN(id), { headers: sa })
    expect(detail.status).toBe(200)
    expect((detail.body.data.riwayat as Array<{ status_baru: string }>).map((u) => u.status_baru)).toEqual([
      'diajukan',
      'diverifikasi',
      'ditindaklanjuti',
      'selesai',
    ])
  })

  test('super_admin POST update tanpa ubah status (C105) -> 201', async () => {
    const id = await laporanDiajukanBaru()
    const sa = await sessionCookie(SUPERADMIN_USER_ID, 'super_admin')
    const { status, body } = await call('POST', `${BASE}/${id}/updates`, {
      headers: sa,
      json: { pesan: 'Kabar terbaru dari super admin.' },
    })
    expect(status).toBe(201)
    expect(body.data.pesan).toBe('Kabar terbaru dari super admin.')
    expect(body.data.status_baru).toBe('diajukan')
  })

  test('super_admin PATCH tolak beralasan -> 200 (terminal)', async () => {
    const id = await laporanDiajukanBaru()
    const sa = await sessionCookie(SUPERADMIN_USER_ID, 'super_admin')
    const { status, body } = await call('PATCH', STATUS(id), {
      headers: sa,
      json: { status: 'ditolak', pesan: 'Ditolak super admin.', alasan_penolakan: 'Di luar kewenangan kampus.' },
    })
    expect(status).toBe(200)
    expect(body.data.status).toBe('ditolak')
  })
})

describe('Walkthrough 28 Nov putaran 2 #15 — panitia tidak boleh melihat daftar/detail laporan', () => {
  test('panitia GET daftar (C101) -> 403', async () => {
    const h = await sessionCookie(PANITIA_USER_ID, 'panitia_event')
    const { status, body } = await call('GET', BASE, { headers: h })
    expect(status).toBe(403)
    expect(body?.error?.code).toBe('FORBIDDEN')
  })

  test('panitia GET detail (C103) -> 403', async () => {
    const h = await sessionCookie(PANITIA_USER_ID, 'panitia_event')
    const { status, body } = await call('GET', LAPORAN(SEED_LAPORAN_ID), { headers: h })
    expect(status).toBe(403)
    expect(body?.error?.code).toBe('FORBIDDEN')
  })

  test('panitia POST laporan (C102) -> 403 (tidak bisa membuat)', async () => {
    const h = await sessionCookie(PANITIA_USER_ID, 'panitia_event')
    const { status, body } = await call('POST', BASE, {
      headers: h,
      json: { kategori: 'lainnya', lokasi: 'Gedung A', deskripsi: 'Panitia mencoba membuat laporan.' },
    })
    expect(status).toBe(403)
    expect(body?.error?.code).toBe('FORBIDDEN')
  })
})

describe('Walkthrough 28 Nov putaran 2 #3 — GET /petugas (picker assign C104)', () => {
  test('super_admin -> 200, memuat Demo Staf Petugas seed', async () => {
    const h = await sessionCookie(SUPERADMIN_USER_ID, 'super_admin')
    const { status, body } = await call('GET', `${BASE}/petugas`, { headers: h })
    expect(status).toBe(200)
    const item = (body.data as Array<Record<string, unknown>>).find((p) => p.id === SEED_PETUGAS_ID)
    expect(item).toBeDefined()
    expect(item?.nama).toBe('Demo Staf Petugas')
  })

  test('admin_jurusan -> 200', async () => {
    const h = await sessionCookie(ADMIN_USER_ID, 'admin_jurusan')
    const { status } = await call('GET', `${BASE}/petugas`, { headers: h })
    expect(status).toBe(200)
  })

  test('mahasiswa -> 403; panitia -> 403 (bukan direktori umum)', async () => {
    const mhs = await sessionCookie(MHS_WALK_USER_ID, 'mahasiswa')
    expect((await call('GET', `${BASE}/petugas`, { headers: mhs })).status).toBe(403)
    const pan = await sessionCookie(PANITIA_USER_ID, 'panitia_event')
    expect((await call('GET', `${BASE}/petugas`, { headers: pan })).status).toBe(403)
  })
})
