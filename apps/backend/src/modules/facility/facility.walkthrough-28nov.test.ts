// SuperPNJ — Modul B Fasilitas — walkthrough organik 28 Nov 2026 (#10/#11/#17).
// Regresi backend untuk defect yang ditemukan 8 role di browser:
//  #1  `peminjam_nama` tidak pernah dikirim API -> 'Nama tidak tersedia'
//      massal (detail peminjaman, riwayat fasilitas, antrean, dashboard).
//  #2  Detail peminjaman tidak mengembalikan `riwayat` -> frontend memakai
//      status mentah 'Diajukan' -> 'Status tidak diketahui' + ISO mentah.
//  #4  Dashboard vs /peminjaman untuk panitia (scope list per peran vs
//      sumber angka dashboard) — kunci konsistensi, bukan pelebaran scope:
//      panitia/ormawa TANPA baris mahasiswa harus kosong di KETIGA sumber
//      (B04, C06 pengajuan_saya, C07 kalender); mahasiswa melihat miliknya
//      di ketiganya dengan jumlah yang sama.
// Scope B04 TIDAK diubah di sini (mahasiswa/ormawa/panitia miliknya;
// dosen/pengelola/admin/super semua — aturan emas API.md §3 butir 2 +
// matriks reservation.read); test di bawah mengunci scope itu.
// Route test via app.handle — tanpa buka port. Bun test.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { getSql } from '../../core/db'
import {
  AULA_ID,
  DOSEN_USER_ID,
  MHS_USER_ID,
  PENGELOLA_USER_ID,
  buatPeminjamanMenunggu,
  cleanupSessionTokens,
  kembalikan,
  putuskan,
  reqJson,
  serahTerima,
  sessionCookie,
  skipDb,
  skipRoutes,
} from './facility.helpers.test'

// Seed (db/seed.sql, dijalankan harness):
//  - 1 peminjaman disetujui: Aula Utama, 2026-11-28 13.00-15.00, peminjam
//    Demo Mahasiswa — TANPA baris audit_log (kasus sintesis riwayat).
//  - Panitia/ormawa demo TIDAK punya baris mahasiswa (kasus scope kosong).
const SEED_PEMINJAMAN_ID = '15151515-1515-4151-8151-151515151515'
const SEED_TANGGAL = '2026-11-28'
const PANITIA_USER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const KNOWN_STATUS = ['menunggu', 'disetujui', 'ditolak', 'dipakai', 'selesai', 'batal']

// Mahasiswa fixture KHUSUS file ini (UUID baru, tidak dipakai file lain):
// dipakai untuk uji konsistensi dashboard-vs-list tanpa gangguan fixture
// bersama (MHS 22222222 dipakai banyak file paralel).
const MHS_WALK_USER_ID = 'f6f6f6f6-f6f6-46f6-86f6-f6f6f6f6f6f6'
const MHS_WALK_NIM = '23019901'

const cookies: string[] = []
async function cookie(userId: string, role: 'mahasiswa' | 'dosen' | 'pengelola_fasilitas' | 'panitia_event'): Promise<string> {
  const c = await sessionCookie(userId, role)
  cookies.push(c)
  return c
}

async function cleanupPeminjaman(ids: string[]): Promise<void> {
  try {
    const sql = getSql()
    for (const id of ids) {
      await sql`DELETE FROM room_reservations WHERE peminjaman_id = ${id}`
      await sql`DELETE FROM peminjaman WHERE id = ${id}`
    }
  } catch {
    // best-effort
  }
}

const dibuat: string[] = []

beforeAll(async () => {
  if (skipDb) return
  const sql = getSql()
  await sql`INSERT INTO users (id, nama, email, password_hash, role_aktif) VALUES
    (${MHS_WALK_USER_ID}, 'Mahasiswa Walkthrough', 'mahasiswa-walkthrough-28nov@demo.pnj.ac.id', 'TEST-FIXTURE-NO-LOGIN', 'mahasiswa')
    ON CONFLICT (email) DO NOTHING`
  await sql`INSERT INTO pengguna_peran (user_id, role, aktif) VALUES
    (${MHS_WALK_USER_ID}, 'mahasiswa', TRUE)
    ON CONFLICT DO NOTHING`
  await sql`INSERT INTO mahasiswa (user_id, nim, prodi, kelas_id, angkatan) VALUES
    (${MHS_WALK_USER_ID}, ${MHS_WALK_NIM}, 'Teknik Informatika', '55555555-5555-4555-8555-555555555555', 2026)
    ON CONFLICT (nim) DO NOTHING`
})

afterAll(async () => {
  await cleanupPeminjaman(dibuat)
  await cleanupSessionTokens(cookies)
})

describe('Walkthrough 28 Nov #1 — peminjam_nama ter-resolve di semua tampilan', () => {
  test.skipIf(skipDb)('B05 create -> peminjam_nama = Demo Mahasiswa', async () => {
    const mhs = await cookie(MHS_USER_ID, 'mahasiswa')
    const id = await buatPeminjamanMenunggu(mhs, {
      fasilitas_id: AULA_ID,
      tanggal: '2027-06-15',
      jam_mulai: '10:00',
      jam_selesai: '11:00',
      keperluan: 'Walkthrough #1 — nama peminjam',
      jumlah_orang: 5,
    })
    dibuat.push(id)
    const { status, body } = await reqJson(`/api/v1/peminjaman/${id}`, { headers: { cookie: mhs } })
    expect(status).toBe(200)
    const data = (body as { data: Record<string, unknown> }).data
    expect(data.peminjam_nama).toBe('Demo Mahasiswa')
  })

  test.skipIf(skipDb)('B04 list + B12 riwayat + antrean pengelola membawa peminjam_nama', async () => {
    const mhs = await cookie(MHS_USER_ID, 'mahasiswa')
    const pgl = await cookie(PENGELOLA_USER_ID, 'pengelola_fasilitas')
    const list = await reqJson(
      `/api/v1/peminjaman?fasilitas_id=${AULA_ID}&tanggal=2027-06-15&status=menunggu`,
      { headers: { cookie: mhs } },
    )
    expect(list.status).toBe(200)
    const items = (list.body as { data: Array<Record<string, unknown>> }).data
    expect(items.length).toBeGreaterThanOrEqual(1)
    expect(items.every((p) => p.peminjam_nama === 'Demo Mahasiswa')).toBe(true)
    // Antrean pengelola (B04 status=menunggu) — baris yang sama, nama sama.
    const antrean = await reqJson(
      `/api/v1/peminjaman?fasilitas_id=${AULA_ID}&tanggal=2027-06-15&status=menunggu`,
      { headers: { cookie: pgl } },
    )
    expect(antrean.status).toBe(200)
    const antreanItems = (antrean.body as { data: Array<Record<string, unknown>> }).data
    expect(antreanItems.length).toBeGreaterThanOrEqual(1)
    expect(antreanItems.every((p) => p.peminjam_nama === 'Demo Mahasiswa')).toBe(true)
    // B12 riwayat pemakaian fasilitas — cari baris tadi di antara riwayat.
    const riwayat = await reqJson(`/api/v1/fasilitas/${AULA_ID}/riwayat?status=menunggu&per_page=100`, {
      headers: { cookie: pgl },
    })
    expect(riwayat.status).toBe(200)
    const riwayatItems = (riwayat.body as { data: Array<Record<string, unknown>> }).data
    // jam_mulai dari kolom TIME bisa '10:00:00' — bandingkan 5 karakter pertama.
    const mine = riwayatItems.find(
      (p) => p.tanggal === '2027-06-15' && String(p.jam_mulai).slice(0, 5) === '10:00',
    )
    expect(mine).toBeDefined()
    expect(mine?.peminjam_nama).toBe('Demo Mahasiswa')
  })
})

describe('Walkthrough 28 Nov #2 — riwayat status bernilai enum kanonik', () => {
  test.skipIf(skipDb)('seed disetujui tanpa audit -> riwayat [menunggu, disetujui]', async () => {
    const pgl = await cookie(PENGELOLA_USER_ID, 'pengelola_fasilitas')
    const { status, body } = await reqJson(`/api/v1/peminjaman/${SEED_PEMINJAMAN_ID}`, {
      headers: { cookie: pgl },
    })
    expect(status).toBe(200)
    const data = (body as { data: Record<string, unknown> }).data
    expect(data.peminjam_nama).toBe('Demo Mahasiswa')
    const riwayat = data.riwayat as Array<{ status: string; at: string }>
    expect(Array.isArray(riwayat)).toBe(true)
    expect(riwayat.map((r) => r.status)).toEqual(['menunggu', 'disetujui'])
    for (const r of riwayat) {
      expect(KNOWN_STATUS).toContain(r.status)
      expect(Number.isNaN(Date.parse(r.at))).toBe(false)
    }
  })

  test.skipIf(skipDb)('alur penuh: menunggu -> disetujui -> dipakai -> selesai', async () => {
    const mhs = await cookie(MHS_USER_ID, 'mahasiswa')
    const pgl = await cookie(PENGELOLA_USER_ID, 'pengelola_fasilitas')
    const id = await buatPeminjamanMenunggu(mhs, {
      fasilitas_id: AULA_ID,
      tanggal: '2027-06-16',
      jam_mulai: '10:00',
      jam_selesai: '11:00',
      keperluan: 'Walkthrough #2 — riwayat penuh',
      jumlah_orang: 5,
    })
    dibuat.push(id)
    const statuses = async () => {
      const { body } = await reqJson(`/api/v1/peminjaman/${id}`, { headers: { cookie: mhs } })
      const r = ((body as { data: Record<string, unknown> }).data.riwayat ?? []) as Array<{
        status: string
      }>
      return r.map((x) => x.status)
    }
    expect(await statuses()).toEqual(['menunggu'])
    const putusan = await putuskan(pgl, id, 'disetujui', 'Silakan dipakai.')
    expect(putusan.status).toBe(200)
    const putusanRiwayat = ((putusan.body as { data: Record<string, unknown> }).data.riwayat ?? []) as Array<{
      status: string
    }>
    expect(putusanRiwayat.map((x) => x.status)).toEqual(['menunggu', 'disetujui'])
    expect(putusanRiwayat.every((x) => KNOWN_STATUS.includes(x.status))).toBe(true)
    const pakai = await serahTerima(pgl, id)
    expect(pakai.status).toBe(200)
    expect(await statuses()).toEqual(['menunggu', 'disetujui', 'dipakai'])
    const kembali = await kembalikan(pgl, id, 'Baik.')
    expect(kembali.status).toBe(200)
    expect(await statuses()).toEqual(['menunggu', 'disetujui', 'dipakai', 'selesai'])
  })
})

describe('Walkthrough 28 Nov #13 — "Disetujui oleh" menampilkan NAMA approver, bukan UUID', () => {
  test.skipIf(skipDb)('seed disetujui -> disetujui_oleh_nama = Demo Pengelola Fasilitas', async () => {
    const pgl = await cookie(PENGELOLA_USER_ID, 'pengelola_fasilitas')
    const { status, body } = await reqJson(`/api/v1/peminjaman/${SEED_PEMINJAMAN_ID}`, {
      headers: { cookie: pgl },
    })
    expect(status).toBe(200)
    const data = (body as { data: Record<string, unknown> }).data
    // ID mentah tetap ada di payload (audit/kompatibilitas) — tapi nama
    // yang harus ditampilkan frontend sudah ter-resolve.
    expect(data.disetujui_oleh).toBe(PENGELOLA_USER_ID)
    expect(data.disetujui_oleh_nama).toBe('Demo Pengelola Fasilitas')
  })

  test.skipIf(skipDb)('B07 putuskan -> respons + GET detail membawa nama approver', async () => {
    const mhs = await cookie(MHS_USER_ID, 'mahasiswa')
    const pgl = await cookie(PENGELOLA_USER_ID, 'pengelola_fasilitas')
    const id = await buatPeminjamanMenunggu(mhs, {
      fasilitas_id: AULA_ID,
      tanggal: '2027-06-18',
      jam_mulai: '10:00',
      jam_selesai: '11:00',
      keperluan: 'Walkthrough #13 — nama approver',
      jumlah_orang: 3,
    })
    dibuat.push(id)
    const putusan = await putuskan(pgl, id, 'disetujui', 'Silakan dipakai.')
    expect(putusan.status).toBe(200)
    const putusanData = (putusan.body as { data: Record<string, unknown> }).data
    expect(putusanData.disetujui_oleh_nama).toBe('Demo Pengelola Fasilitas')
    expect(putusanData.disetujui_oleh_nama).not.toBe(PENGELOLA_USER_ID)
    const { status, body } = await reqJson(`/api/v1/peminjaman/${id}`, { headers: { cookie: pgl } })
    expect(status).toBe(200)
    const data = (body as { data: Record<string, unknown> }).data
    expect(data.disetujui_oleh_nama).toBe('Demo Pengelola Fasilitas')
    // Daftar (B04) juga membawa nama — bukan hanya detail.
    const list = await reqJson(
      `/api/v1/peminjaman?fasilitas_id=${AULA_ID}&tanggal=2027-06-18&status=disetujui`,
      { headers: { cookie: pgl } },
    )
    expect(list.status).toBe(200)
    const items = (list.body as { data: Array<Record<string, unknown>> }).data
    const mine = items.find((p) => p.id === id)
    expect(mine?.disetujui_oleh_nama).toBe('Demo Pengelola Fasilitas')
  })
})

describe('Walkthrough 28 Nov #4 — dashboard vs /peminjaman: scope sama per peran', () => {
  test.skipIf(skipDb)('panitia (tanpa baris mahasiswa): B04 + dashboard + kalender SEMUA kosong', async () => {
    const panitia = await cookie(PANITIA_USER_ID, 'panitia_event')
    // B04 — daftar kosong di semua filter (seed punya 1 peminjaman
    // disetujui 28 Nov — panitia tidak boleh melihatnya).
    const list = await reqJson('/api/v1/peminjaman', { headers: { cookie: panitia } })
    expect(list.status).toBe(200)
    expect((list.body as { meta: { total: number } }).meta.total).toBe(0)
    expect((list.body as { data: unknown[] }).data).toEqual([])
    // C06 dashboard — pengajuan_saya kosong (cabang peran lain).
    const dash = await reqJson('/api/v1/dashboard', { headers: { cookie: panitia } })
    expect(dash.status).toBe(200)
    expect(((dash.body as { data: { pengajuan_saya: unknown[] } }).data).pengajuan_saya).toEqual([])
    // C07 kalender 28 Nov — tidak ada item peminjaman (scope own-or-prodi
    // panitia kosong; item event/jadwal lain tidak dihitung).
    const cal = await reqJson(`/api/v1/calendar?dari=${SEED_TANGGAL}&sampai=${SEED_TANGGAL}`, {
      headers: { cookie: panitia },
    })
    expect(cal.status).toBe(200)
    const items = (cal.body as { data: Array<{ sumber: string }> }).data
    expect(items.filter((i) => i.sumber === 'peminjaman')).toEqual([])
  })

  test.skipIf(skipDb)('mahasiswa: B04 dan pengajuan_saya dashboard berisi baris yang SAMA', async () => {
    const mhs = await cookie(MHS_WALK_USER_ID, 'mahasiswa')
    const id = await buatPeminjamanMenunggu(mhs, {
      fasilitas_id: AULA_ID,
      tanggal: '2027-06-17',
      jam_mulai: '10:00',
      jam_selesai: '11:00',
      keperluan: 'Walkthrough #4 — konsistensi dashboard',
      jumlah_orang: 3,
    })
    dibuat.push(id)
    const list = await reqJson('/api/v1/peminjaman', { headers: { cookie: mhs } })
    expect(list.status).toBe(200)
    expect((list.body as { meta: { total: number } }).meta.total).toBe(1)
    const dash = await reqJson('/api/v1/dashboard', { headers: { cookie: mhs } })
    expect(dash.status).toBe(200)
    const pengajuan = (dash.body as { data: { pengajuan_saya: Array<{ id: string }> } }).data.pengajuan_saya
    expect(pengajuan.map((p) => p.id)).toEqual([id])
  })

  test.skipIf(skipDb)('dosen (staff): B04 melihat SEMUA pinjaman, termasuk milik mahasiswa lain', async () => {
    const dosen = await cookie(DOSEN_USER_ID, 'dosen')
    const list = await reqJson(
      `/api/v1/peminjaman?fasilitas_id=${AULA_ID}&tanggal=2027-06-17`,
      { headers: { cookie: dosen } },
    )
    expect(list.status).toBe(200)
    const items = (list.body as { data: Array<Record<string, unknown>> }).data
    expect(items.some((p) => p.peminjam_nama === 'Mahasiswa Walkthrough')).toBe(true)
  })
})
