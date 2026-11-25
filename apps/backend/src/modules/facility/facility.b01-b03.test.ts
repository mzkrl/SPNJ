// SuperPNJ — Modul B Fasilitas — B01/B02/B03 (UC-15).
// Katalog + detail fasilitas + kalender ketersediaan per jam.
// Kontrak: openapi-integrasi.md §2.3 (B01–B03) + §3 (skema Fasilitas /
// Availability) · panduan §3.2 · fondasi §1.3.1 + UC-15.
// Route test via app.handle — tanpa buka port. Bun test.
// CATATAN BLOKIR (lihat laporan tugas): route B01–B12 belum ada (modul
// facility hanya stub `/_stub`) dan `app` saat ini tidak bisa diimpor
// (academic/routes.ts -> ./service hilang) — semua test di bawah ini
// di-skip sampai blokir itu selesai, BUKAN gagal.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  AULA_ID,
  LAB_ID,
  MHS_USER_ID,
  PENGELOLA_USER_ID,
  buatMaintenance,
  buatPeminjamanMenunggu,
  cleanupB03Fixtures,
  ensureClassSession,
  expectErrorEnvelope,
  expectRequestId,
  expectUnauthenticated,
  putuskan,
  removeClassSession,
  reqJson,
  sessionCookie,
  cleanupSessionTokens,
  skipDb,
  skipRoutes,
  uuid,
} from './facility.helpers.test'

// Fixture file ini (tanggal + jam dipisah dari file test lain supaya tidak
// bentrok di EXCLUDE room_reservations):
//  - Kuliah Pemrograman Web: Senin 2027-05-17, 10:00–12:00, LAB-TI-01.
//  - Peminjaman disetujui: 2027-05-17, 13:00–15:00, LAB-TI-01.
//  - Maintenance: 2027-05-17, 08:00–09:00, LAB-TI-01.
const TANGGAL = '2027-05-17'
const JADWAL_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const CLASS_SESSION_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddde'

let mhsCookie = ''
let pengelolaCookie = ''

afterAll(async () => {
  await cleanupB03Fixtures(LAB_ID, TANGGAL)
  await removeClassSession(JADWAL_ID, CLASS_SESSION_ID)
  // HANYA sesi yang dibuat file ini (per token) — cleanupSessions() per
  // user menghapus juga cookie harness file test lain yang jalan paralel
  // (mahasiswa Rani dipakai Modul E) sehingga test mereka 401 (rekonsiliasi
  // 25 Nov 2026: full suite 48x 401).
  await cleanupSessionTokens([mhsCookie, pengelolaCookie])
})

// Bersihkan sisa run sebelumnya SEBELUM setup B03 (tanggal tetap —
// peminjaman/maintenance run lalu masih menempati slot yang sama).
beforeAll(async () => {
  await cleanupB03Fixtures(LAB_ID, TANGGAL)
})

describe('B01 — GET /api/v1/fasilitas (katalog)', () => {
  test.skipIf(skipRoutes)('tanpa login -> 401', async () => {
    const { status, body, headers } = await reqJson('/api/v1/fasilitas')
    expect(status).toBe(401)
    expectUnauthenticated(body)
    expectRequestId(headers)
  })

  test.skipIf(skipDb)('200 { data: [...], meta } + berisi fasilitas seed', async () => {
    mhsCookie = await sessionCookie(MHS_USER_ID, 'mahasiswa')
    const { status, body } = await reqJson('/api/v1/fasilitas', { headers: { cookie: mhsCookie } })
    expect(status).toBe(200)
    const data = (body as { data?: unknown[]; meta?: Record<string, unknown> }).data
    const meta = (body as { meta?: { total?: number } }).meta
    expect(Array.isArray(data)).toBe(true)
    expect(data!.length).toBeGreaterThanOrEqual(2)
    expect(meta).toBeDefined()
    expect(typeof meta?.total).toBe('number')
    const lab = (data as Array<Record<string, unknown>>).find((f) => f.kode === 'LAB-TI-01')
    expect(lab).toBeDefined()
    expect(lab?.nama).toBe('Lab Komputer TI 1')
    expect(lab?.jenis).toBe('lab')
    expect(lab?.kapasitas).toBe(30)
    expect(lab?.status).toBe('tersedia')
  })

  test.skipIf(skipDb)('filter ?jenis=lab hanya mengembalikan lab', async () => {
    const cookie = mhsCookie || (await sessionCookie(MHS_USER_ID, 'mahasiswa'))
    const { status, body } = await reqJson('/api/v1/fasilitas?jenis=lab', {
      headers: { cookie },
    })
    expect(status).toBe(200)
    const data = (body as { data?: Array<{ jenis?: string }> }).data ?? []
    expect(data.length).toBeGreaterThan(0)
    for (const f of data) expect(f.jenis).toBe('lab')
  })

  test.skipIf(skipDb)('filter ?gedung=Gedung TI + ?status=tersedia konsisten', async () => {
    const cookie = mhsCookie || (await sessionCookie(MHS_USER_ID, 'mahasiswa'))
    const { status, body } = await reqJson('/api/v1/fasilitas?gedung=Gedung%20TI&status=tersedia', {
      headers: { cookie },
    })
    expect(status).toBe(200)
    const data = (body as { data?: Array<{ gedung?: string; status?: string }> }).data ?? []
    expect(data.length).toBeGreaterThan(0)
    for (const f of data) {
      expect(f.gedung).toBe('Gedung TI')
      expect(f.status).toBe('tersedia')
    }
  })
})

describe('B02 — GET /api/v1/fasilitas/{id} (detail)', () => {
  test.skipIf(skipRoutes)('tanpa login -> 401', async () => {
    const { status, body } = await reqJson(`/api/v1/fasilitas/${LAB_ID}`)
    expect(status).toBe(401)
    expectUnauthenticated(body)
  })

  test.skipIf(skipDb)('200 detail LAB-TI-01', async () => {
    const cookie = mhsCookie || (await sessionCookie(MHS_USER_ID, 'mahasiswa'))
    const { status, body } = await reqJson(`/api/v1/fasilitas/${LAB_ID}`, {
      headers: { cookie },
    })
    expect(status).toBe(200)
    const data = (body as { data?: Record<string, unknown> }).data
    expect(data?.id).toBe(LAB_ID)
    expect(data?.kode).toBe('LAB-TI-01')
    expect(data?.kapasitas).toBe(30)
    expect(data?.status).toBe('tersedia')
  })

  test.skipIf(skipDb)('id tidak ada -> 404 NOT_FOUND (bentuk §1.4)', async () => {
    const cookie = mhsCookie || (await sessionCookie(MHS_USER_ID, 'mahasiswa'))
    const { status, body } = await reqJson(`/api/v1/fasilitas/${uuid()}`, {
      headers: { cookie },
    })
    expect(status).toBe(404)
    expectErrorEnvelope(body, 'NOT_FOUND')
  })
})

describe('B03 — GET /api/v1/fasilitas/{id}/availability (per jam)', () => {
  test.skipIf(skipRoutes)('tanpa login -> 401', async () => {
    const { status, body } = await reqJson(`/api/v1/fasilitas/${LAB_ID}/availability?tanggal=${TANGGAL}`)
    expect(status).toBe(401)
    expectUnauthenticated(body)
  })

  test.skipIf(skipDb)('tanpa ?tanggal -> 400 VALIDATION_ERROR (parameter wajib)', async () => {
    // BLOKIR-CORE: app.ts memetakan ValidationError Elysia -> 422, sedangkan
    // OpenAPI §1.4 / panduan §4.2 menetapkan VALIDATION_ERROR = 400.
    // Test ini menegaskan kontrak; pelurusan ada di Core (lihat laporan).
    const cookie = mhsCookie || (await sessionCookie(MHS_USER_ID, 'mahasiswa'))
    const { status, body } = await reqJson(`/api/v1/fasilitas/${LAB_ID}/availability`, {
      headers: { cookie },
    })
    expect(status).toBe(400)
    expectErrorEnvelope(body, 'VALIDATION_ERROR')
  })

  test.skipIf(skipDb)('fasilitas tidak ada -> 404 NOT_FOUND', async () => {
    const cookie = mhsCookie || (await sessionCookie(MHS_USER_ID, 'mahasiswa'))
    const { status, body } = await reqJson(
      `/api/v1/fasilitas/${uuid()}/availability?tanggal=${TANGGAL}`,
      { headers: { cookie } },
    )
    expect(status).toBe(404)
    expectErrorEnvelope(body, 'NOT_FOUND')
  })

  test.skipIf(skipDb)('200 bentuk Availability: slot terurut, tidak tumpang tindih, penyebab null <=> kosong', async () => {
    const cookie = mhsCookie || (await sessionCookie(MHS_USER_ID, 'mahasiswa'))
    const { status, body } = await reqJson(
      `/api/v1/fasilitas/${LAB_ID}/availability?tanggal=${TANGGAL}`,
      { headers: { cookie } },
    )
    expect(status).toBe(200)
    const data = (body as { data?: { fasilitas_id?: string; tanggal?: string; slot?: Array<{ jam_mulai: string; jam_selesai: string; status: string; penyebab: string | null }> } }).data
    expect(data?.fasilitas_id).toBe(LAB_ID)
    expect(data?.tanggal).toBe(TANGGAL)
    expect(Array.isArray(data?.slot)).toBe(true)
    expect(data!.slot!.length).toBeGreaterThan(0)
    let prevEnd = ''
    for (const s of data!.slot!) {
      expect(s.jam_mulai).toMatch(/^([01][0-9]|2[0-3]):[0-5][0-9]$/)
      expect(s.jam_selesai).toMatch(/^([01][0-9]|2[0-3]):[0-5][0-9]$/)
      expect(s.jam_mulai < s.jam_selesai).toBe(true)
      expect(['kosong', 'terisi']).toContain(s.status)
      // Kontrak §3: penyebab null bila kosong, berisi label bila terisi.
      if (s.status === 'kosong') expect(s.penyebab).toBeNull()
      else expect(typeof s.penyebab).toBe('string')
      if (prevEnd) expect(s.jam_mulai >= prevEnd).toBe(true)
      prevEnd = s.jam_selesai
    }
  })

  test.skipIf(skipDb)('label penyebab benar: slot kuliah 10.00–12.00 terisi "Pemrograman Web"', async () => {
    await ensureClassSession({
      jadwalId: JADWAL_ID,
      classSessionId: CLASS_SESSION_ID,
      tanggal: TANGGAL,
      hari: 'Senin', // 2027-05-17 = Senin
      jamMulai: '10:00',
      jamSelesai: '12:00',
      roomId: LAB_ID,
    })
    const cookie = mhsCookie || (await sessionCookie(MHS_USER_ID, 'mahasiswa'))
    const { status, body } = await reqJson(
      `/api/v1/fasilitas/${LAB_ID}/availability?tanggal=${TANGGAL}`,
      { headers: { cookie } },
    )
    expect(status).toBe(200)
    const slots = (body as { data?: { slot?: Array<{ jam_mulai: string; jam_selesai: string; status: string; penyebab: string | null }> } }).data?.slot ?? []
    const menabrak = slots.filter((s) => s.jam_mulai < '12:00' && s.jam_selesai > '10:00')
    expect(menabrak.length).toBeGreaterThan(0)
    for (const s of menabrak) {
      expect(s.status).toBe('terisi')
      expect(s.penyebab).toMatch(/Pemrograman Web/)
    }
    // Slot yang bersentuhan tepat di batas [jam_mulai, jam_selesai) TIDAK bentrok
    // (fondasi §1.3.1): slot 08:00–10:00 harus tetap kosong.
    const sebelum = slots.find((s) => s.jam_mulai === '08:00' && s.jam_selesai === '10:00')
    if (sebelum) {
      expect(sebelum.status).toBe('kosong')
      expect(sebelum.penyebab).toBeNull()
    }
  })

  test.skipIf(skipDb)('label penyebab benar: peminjaman disetujui 13.00–15.00 terisi + menyebut keperluan', async () => {
    const mhs = mhsCookie || (await sessionCookie(MHS_USER_ID, 'mahasiswa'))
    const pengelola = pengelolaCookie || (await sessionCookie(PENGELOLA_USER_ID, 'pengelola_fasilitas'))
    const keperluan = `Latihan QA B03 ${uuid().slice(0, 8)}`
    const id = await buatPeminjamanMenunggu(mhs, {
      fasilitas_id: LAB_ID,
      tanggal: TANGGAL,
      jam_mulai: '13:00',
      jam_selesai: '15:00',
      keperluan,
      jumlah_orang: 5,
    })
    const ok = await putuskan(pengelola, id, 'disetujui', 'Disetujui untuk uji B03.')
    expect(ok.status).toBe(200)
    const { status, body } = await reqJson(
      `/api/v1/fasilitas/${LAB_ID}/availability?tanggal=${TANGGAL}`,
      { headers: { cookie: mhs } },
    )
    expect(status).toBe(200)
    const slots = (body as { data?: { slot?: Array<{ jam_mulai: string; jam_selesai: string; status: string; penyebab: string | null }> } }).data?.slot ?? []
    const menabrak = slots.filter((s) => s.jam_mulai < '15:00' && s.jam_selesai > '13:00')
    expect(menabrak.length).toBeGreaterThan(0)
    for (const s of menabrak) {
      expect(s.status).toBe('terisi')
      // Label harus mengidentifikasi penyebabnya (keperluan peminjaman).
      expect(s.penyebab ?? '').toContain(keperluan)
    }
  })

  test.skipIf(skipDb)('label penyebab benar: maintenance 08.00–09.00 terisi + menyebut alasan', async () => {
    const pengelola = pengelolaCookie || (await sessionCookie(PENGELOLA_USER_ID, 'pengelola_fasilitas'))
    const mhs = mhsCookie || (await sessionCookie(MHS_USER_ID, 'mahasiswa'))
    const alasan = `Perawatan AC QA B03 ${uuid().slice(0, 8)}`
    const created = await buatMaintenance(pengelola, LAB_ID, {
      tanggal: TANGGAL,
      jam_mulai: '08:00',
      jam_selesai: '09:00',
      alasan,
    })
    expect(created.status).toBe(201)
    const { status, body } = await reqJson(
      `/api/v1/fasilitas/${LAB_ID}/availability?tanggal=${TANGGAL}`,
      { headers: { cookie: mhs } },
    )
    expect(status).toBe(200)
    const slots = (body as { data?: { slot?: Array<{ jam_mulai: string; jam_selesai: string; status: string; penyebab: string | null }> } }).data?.slot ?? []
    const menabrak = slots.filter((s) => s.jam_mulai < '09:00' && s.jam_selesai > '08:00')
    expect(menabrak.length).toBeGreaterThan(0)
    for (const s of menabrak) {
      expect(s.status).toBe('terisi')
      expect(s.penyebab ?? '').toContain(alasan)
    }
  })

  test.skipIf(skipDb)('filter ?dari=&sampai= membatasi slot pada rentang itu', async () => {
    const cookie = mhsCookie || (await sessionCookie(MHS_USER_ID, 'mahasiswa'))
    const { status, body } = await reqJson(
      `/api/v1/fasilitas/${AULA_ID}/availability?tanggal=${TANGGAL}&dari=08:00&sampai=12:00`,
      { headers: { cookie } },
    )
    expect(status).toBe(200)
    const slots = (body as { data?: { slot?: Array<{ jam_mulai: string; jam_selesai: string }> } }).data?.slot ?? []
    expect(slots.length).toBeGreaterThan(0)
    for (const s of slots) {
      expect(s.jam_mulai >= '08:00').toBe(true)
      expect(s.jam_selesai <= '12:00').toBe(true)
    }
  })

  test.skipIf(skipDb)('fasilitas maintenance (status) memblokir semua slot — perangkat PROJ-02 analog', async () => {
    // UC-15: fasilitas berstatus `maintenance` tampil berpenanda dan tidak
    // bisa dipilih untuk pengajuan baru; B03 harus menandai slotnya terisi.
    // Fasilitas seed tidak ada yang berstatus maintenance, jadi uji ini
    // memakai AULA yang diubah statusnya via SQL langsung di test — HANYA
    // bila implementasi B03 membaca fasilitas.status (fondasi §1.3.1 butir 6).
    // Bila implementasi belum mendukung, test ini gagal dengan pesan jelas.
    const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    const sql = getSql()
    await sql`UPDATE fasilitas SET status = 'maintenance' WHERE id = ${AULA_ID}`
    try {
      const cookie = mhsCookie || (await sessionCookie(MHS_USER_ID, 'mahasiswa'))
      const { status, body } = await reqJson(
        `/api/v1/fasilitas/${AULA_ID}/availability?tanggal=${TANGGAL}`,
        { headers: { cookie } },
      )
      expect(status).toBe(200)
      const slots = (body as { data?: { slot?: Array<{ status: string; penyebab: string | null }> } }).data?.slot ?? []
      expect(slots.length).toBeGreaterThan(0)
      for (const s of slots) expect(s.status).toBe('terisi')
    } finally {
      await sql`UPDATE fasilitas SET status = 'tersedia' WHERE id = ${AULA_ID}`
    }
  })

})
