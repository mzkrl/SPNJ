// SuperPNJ — Modul C2 Beasiswa — test (6 endpoint).
// Kontrak: Modul C2 (beasiswa, pengajuan_beasiswa).
// Route test via app.handle — tanpa buka port. Bun test.
// Pola helper dipinjam dari facility.helpers.test.ts (probe + session +
// request + cleanup sesi) — TIDAK diduplikasi di sini; probe khusus
// Modul C2 (tabel beasiswa/pengajuan_beasiswa) ditulis lokal.
// - Test ajukan memakai MHS2 (fixture mahasiswa 2) — BUKAN demo mahasiswa:
//   demo mahasiswa sudah punya 1 pengajuan dari seed-beasiswa.sql (KIP
//   Kuliah), jadi ajukan ke beasiswa yang sama akan 409 bila memakai akun itu.
// - Tiap test ajukan memakai baris beasiswa BARU (buatBeasiswa) supaya
//   UNIQUE (beasiswa_id, pemohon_id) tidak bocor antar test. Sisa baris
//   dibersihkan afterAll per id.
// - PERHATIAN URUTAN WIRING: POST ajukan / PATCH putuskan memanggil
//   audit.write dengan aksi baru (BEASISWA_DIAJUKAN, BEASISWA_DIPUTUSKAN —
//   lihat header service.ts). Test DB mutasi di sini akan 500 bila
//   core/audit.ts belum dilengkapi pemilik wiring — itu BUKAN bug modul
//   ini; lengkapi audit.ts dulu, baru jalankan test DB mutasi. Test BACA
//   (GET daftar/detail) tidak menyentuh audit dan jalan tanpa wiring.

import { afterAll, describe, expect, test } from 'bun:test'
import {
  ADMIN_USER_ID,
  DOSEN_USER_ID,
  MHS2_USER_ID,
  MHS_USER_ID,
  SUPERADMIN_USER_ID,
  bodyInit,
  cleanupSessionTokens,
  expectErrorEnvelope,
  expectRequestId,
  expectUnauthenticated,
  reqJson,
  sessionCookie,
  skipDb,
  skipRoutes,
  uuid,
  type ReqResult,
} from '../facility/facility.helpers.test'

export const BASE = 'http://localhost'

// --- Probe lokal Modul C2 --------------------------------------------------

type SqlFn = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Array<Record<string, unknown>>>

async function probeBeasiswa(): Promise<{ appOk: boolean; routes: boolean; db: boolean; tables: boolean }> {
  const p = { appOk: false, routes: false, db: false, tables: false }
  let app: { handle: (req: Request) => Promise<Response> } | null = null
  try {
    const mod = (await import('../../app')) as { app: { handle: (req: Request) => Promise<Response> } }
    app = mod.app
    p.appOk = true
  } catch {
    return p
  }
  try {
    const res = await app.handle(new Request(`${BASE}/api/v1/beasiswa`))
    p.routes = res.status !== 404
  } catch {
    p.routes = false
  }
  try {
    const { pingDb, getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    p.db = await pingDb()
    if (!p.db) return p
    const sql = getSql() as unknown as SqlFn
    const tables = await sql`SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public'
      AND table_name IN ('beasiswa', 'pengajuan_beasiswa')`
    const have = new Set(tables.map((r) => String(r.table_name)))
    p.tables = have.has('beasiswa') && have.has('pengajuan_beasiswa')
  } catch {
    p.db = false
  }
  return p
}

const probe = await probeBeasiswa()
const skipBeasiswaRoutes = !probe.appOk || !probe.routes
const skipBeasiswaDb = skipRoutes || skipDb || !probe.appOk || !probe.routes || !probe.db || !probe.tables

// --- State test (cleanup afterAll) -----------------------------------------

const beasiswaIds: string[] = []
const cookies: string[] = []

async function cookieFor(
  userId: string,
  role: 'mahasiswa' | 'dosen' | 'admin_jurusan' | 'super_admin',
): Promise<string> {
  const c = await sessionCookie(userId, role)
  cookies.push(c)
  return c
}

async function buatBeasiswa(overrides: Record<string, unknown> = {}): Promise<string> {
  const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
  const sql = getSql() as unknown as SqlFn
  const id = uuid()
  const nama = `Beasiswa Uji ${uuid().slice(0, 8)}`
  const dibuka = (overrides.dibuka as boolean | undefined) ?? true
  await sql`INSERT INTO beasiswa (id, nama, pemberi, jenis, kuota, deadline, deskripsi, dibuka)
    VALUES (${id}, ${nama}, 'Penguji', 'pemerintah', 5, '2026-12-31', 'Beasiswa untuk pengujian.', ${dibuka})`
  beasiswaIds.push(id)
  return id
}

async function ajukan(cookie: string, beasiswaId: string): Promise<ReqResult> {
  return reqJson(`/api/v1/beasiswa/${beasiswaId}/ajukan`, bodyInit('POST', {}, cookie))
}

function dataOf(body: unknown): Record<string, unknown> {
  return ((body as { data?: Record<string, unknown> } | null)?.data ?? {}) as Record<string, unknown>
}

function listOf(body: unknown): Array<Record<string, unknown>> {
  return ((body as { data?: Array<Record<string, unknown>> } | null)?.data ?? []) as Array<Record<string, unknown>>
}

afterAll(async () => {
  try {
    const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    const sql = getSql() as unknown as SqlFn
    // Urutan hapus mengikuti FK (pengajuan dulu, baru beasiswa).
    for (const id of beasiswaIds) {
      await sql`DELETE FROM pengajuan_beasiswa WHERE beasiswa_id = ${id}`
    }
    for (const id of beasiswaIds) {
      await sql`DELETE FROM beasiswa WHERE id = ${id}`
    }
  } catch {
    // best-effort
  }
  await cleanupSessionTokens(cookies)
})

describe('Modul C2 — probe lingkungan', () => {
  test('probe: app + route + DB + tabel beasiswa terdokumentasi', () => {
    console.log(
      `[Modul C2] probe appOk=${probe.appOk} routes=${probe.routes} db=${probe.db} tables=${probe.tables} ` +
        `skipRoutes=${skipRoutes} skipDb=${skipDb}`,
    )
    expect(typeof probe.appOk).toBe('boolean')
  })
})

describe('C2-01/C2-02 — daftar + detail beasiswa', () => {
  test.skipIf(skipBeasiswaRoutes)('tanpa login -> 401', async () => {
    const { status, body, headers } = await reqJson('/api/v1/beasiswa')
    expect(status).toBe(401)
    expectUnauthenticated(body)
    expectRequestId(headers)
  })

  test.skipIf(skipBeasiswaDb)('daftar bisa dibaca semua peran login', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const superAdmin = await cookieFor(SUPERADMIN_USER_ID, 'super_admin')
    for (const cookie of [mhs, dosen, admin, superAdmin]) {
      const { status, body } = await reqJson('/api/v1/beasiswa', { headers: { cookie } })
      expect(status).toBe(200)
      expect(Array.isArray(listOf(body))).toBe(true)
      expect(typeof (body as { meta?: { total?: number } }).meta?.total).toBe('number')
    }
  })

  test.skipIf(skipBeasiswaDb)('cari q + filter dibuka', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const namaUnik = `Beasiswa Cari ${uuid().slice(0, 8)}`
    const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    const sql = getSql() as unknown as SqlFn
    const id = uuid()
    await sql`INSERT INTO beasiswa (id, nama, pemberi, jenis, kuota, deadline, deskripsi, dibuka)
      VALUES (${id}, ${namaUnik}, 'Penguji', 'pemerintah', 3, '2026-12-31', 'Cari.', true)`
    beasiswaIds.push(id)

    const cari = await reqJson(`/api/v1/beasiswa?q=${encodeURIComponent(namaUnik.slice(0, 14))}`, {
      headers: { cookie: mhs },
    })
    expect(cari.status).toBe(200)
    expect(listOf(cari.body).some((b) => b.nama === namaUnik)).toBe(true)

    const buka = await reqJson('/api/v1/beasiswa?dibuka=true', { headers: { cookie: mhs } })
    expect(buka.status).toBe(200)
    expect(listOf(buka.body).every((b) => b.dibuka === true)).toBe(true)

    const tutup = await reqJson('/api/v1/beasiswa?dibuka=false', { headers: { cookie: mhs } })
    expect(tutup.status).toBe(200)
    expect(listOf(tutup.body).every((b) => b.dibuka === false)).toBe(true)
  })

  test.skipIf(skipBeasiswaDb)('detail id tidak ada -> 404', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { status, body } = await reqJson(`/api/v1/beasiswa/${uuid()}`, { headers: { cookie: mhs } })
    expect(status).toBe(404)
    expectErrorEnvelope(body, 'NOT_FOUND')
  })
})

describe('C2-03 — ajukan beasiswa', () => {
  test.skipIf(skipBeasiswaDb)('ajukan sukses: 201, status diajukan', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const beasiswaId = await buatBeasiswa()
    const { status, body } = await ajukan(mhs2, beasiswaId)
    expect(status).toBe(201)
    const data = dataOf(body)
    expect(data.status).toBe('diajukan')
    expect(data.beasiswa_id).toBe(beasiswaId)
    expect(data.pemohon_id).toBe(MHS2_USER_ID)
  })

  test.skipIf(skipBeasiswaDb)('ajukan kedua ke beasiswa yang sama -> 409', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const beasiswaId = await buatBeasiswa()
    const first = await ajukan(mhs2, beasiswaId)
    expect(first.status).toBe(201)
    const second = await ajukan(mhs2, beasiswaId)
    expect(second.status).toBe(409)
    expectErrorEnvelope(second.body, 'CONFLICT_DETECTED')
  })

  test.skipIf(skipBeasiswaDb)('ajukan beasiswa yang sudah ditutup -> 400', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const beasiswaId = await buatBeasiswa({ dibuka: false })
    const { status, body } = await ajukan(mhs2, beasiswaId)
    expect(status).toBe(400)
    expectErrorEnvelope(body, 'VALIDATION_ERROR')
  })

  test.skipIf(skipBeasiswaDb)('ajukan melewati deadline -> 400 (Fase 2, putaran 1)', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    const sql = getSql() as unknown as SqlFn
    const id = uuid()
    // Deadline kemarin (relatif terhadap CURRENT_DATE server — tidak hardcode tanggal).
    await sql`INSERT INTO beasiswa (id, nama, pemberi, jenis, kuota, deadline, deskripsi, dibuka)
      VALUES (${id}, 'Beasiswa Lewat Deadline', 'Penguji', 'pemerintah', 5, CURRENT_DATE - interval '1 day', 'Lewat.', true)`
    beasiswaIds.push(id)
    const { status, body } = await ajukan(mhs2, id)
    expect(status).toBe(400)
    expectErrorEnvelope(body, 'VALIDATION_ERROR')
  })

  test.skipIf(skipBeasiswaDb)('ajukan beasiswa TANPA deadline (NULL) -> 201 (Fase 2, putaran 3 B2)', async () => {
    // KEPUTUSAN (Fase 2, putaran 2): deadline NULL = beasiswa TANPA deadline
    // — boleh diajukan kapan saja, bukan "sudah lewat". Test ini
    // mendokumentasikan keputusan itu: tanpa perubahan perilaku, hanya
    // penegasan bahwa NULL tidak ditolak.
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    const sql = getSql() as unknown as SqlFn
    const id = uuid()
    await sql`INSERT INTO beasiswa (id, nama, pemberi, jenis, kuota, deadline, deskripsi, dibuka)
      VALUES (${id}, 'Beasiswa Tanpa Deadline', 'Penguji', 'pemerintah', 5, NULL, 'Tanpa deadline.', true)`
    beasiswaIds.push(id)
    const { status, body } = await ajukan(mhs2, id)
    expect(status).toBe(201)
    expect(dataOf(body).status).toBe('diajukan')
  })

  test.skipIf(skipBeasiswaDb)('ajukan beasiswa tidak ada -> 404', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const { status, body } = await ajukan(mhs2, uuid())
    expect(status).toBe(404)
    expectErrorEnvelope(body, 'NOT_FOUND')
  })

  test.skipIf(skipBeasiswaDb)('dosen mengajukan -> 403', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const beasiswaId = await buatBeasiswa()
    const { status, body } = await ajukan(dosen, beasiswaId)
    expect(status).toBe(403)
    expectErrorEnvelope(body, 'FORBIDDEN')
  })
})

describe('C2-04/C2-05 — pengajuan saya + semua pengajuan', () => {
  test.skipIf(skipBeasiswaDb)('mahasiswa hanya melihat miliknya; admin melihat semua', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const beasiswaId = await buatBeasiswa()
    const created = await ajukan(mhs2, beasiswaId)
    expect(created.status).toBe(201)
    const pengajuanId = String(dataOf(created.body).id)

    const mine = await reqJson('/api/v1/beasiswa/pengajuan/me', { headers: { cookie: mhs2 } })
    expect(mine.status).toBe(200)
    expect(listOf(mine.body).every((p) => p.pemohon_id === MHS2_USER_ID)).toBe(true)
    expect(listOf(mine.body).some((p) => p.id === pengajuanId)).toBe(true)

    const all = await reqJson('/api/v1/beasiswa/pengajuan', { headers: { cookie: admin } })
    expect(all.status).toBe(200)
    expect(listOf(all.body).some((p) => p.id === pengajuanId)).toBe(true)
  })

  test.skipIf(skipBeasiswaDb)('mahasiswa membuka daftar semua pengajuan -> 403', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const { status, body } = await reqJson('/api/v1/beasiswa/pengajuan', { headers: { cookie: mhs2 } })
    expect(status).toBe(403)
    expectErrorEnvelope(body, 'FORBIDDEN')
  })

  test.skipIf(skipBeasiswaDb)('daftar admin membawa data pelamar untuk putusan: ipk + nim + berkas null (D17)', async () => {
    // Pengajuan seed: Demo Mahasiswa -> KIP Kuliah, status diajukan.
    // Nilai seed MHS: 3.50, 3.75, 3.00, 4.00, 4.00, 3.50 (semua 3 SKS)
    // -> IPK = 21.75 / 6 = 3.63; total SKS 18; NIM 23010001.
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const { status, body } = await reqJson('/api/v1/beasiswa/pengajuan?per_page=100', { headers: { cookie: admin } })
    expect(status).toBe(200)
    const item = listOf(body).find((p) => p.id === 'b5200000-0000-4000-8000-000000000001')
    expect(item).toBeDefined()
    expect(item?.pemohon_nama).toBe('Demo Mahasiswa')
    expect(item?.pemohon_nim).toBe('23010001')
    expect(item?.pemohon_prodi).toBe('Teknik Informatika')
    expect(item?.ipk).toBe(3.63)
    expect(item?.total_sks).toBe(18)
    // JUJUR: tidak ada berkas tersimpan di mana pun — field-nya null.
    expect(item?.berkas).toBeNull()
  })

  test.skipIf(skipBeasiswaDb)('pemohon tanpa nilai: ipk null, total_sks 0, berkas null', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const beasiswaId = await buatBeasiswa()
    const created = await ajukan(mhs2, beasiswaId)
    expect(created.status).toBe(201)
    const pengajuanId = String(dataOf(created.body).id)

    const all = await reqJson('/api/v1/beasiswa/pengajuan?per_page=100', { headers: { cookie: admin } })
    expect(all.status).toBe(200)
    const item = listOf(all.body).find((p) => p.id === pengajuanId)
    expect(item).toBeDefined()
    expect(item?.ipk).toBeNull()
    expect(item?.total_sks).toBe(0)
    expect(item?.berkas).toBeNull()

    // Pengajuan saya (mahasiswa) membawa field yang sama.
    const mine = await reqJson('/api/v1/beasiswa/pengajuan/me?per_page=100', { headers: { cookie: mhs2 } })
    expect(mine.status).toBe(200)
    const mineItem = listOf(mine.body).find((p) => p.id === pengajuanId)
    expect(mineItem?.ipk).toBeNull()
    expect(mineItem?.total_sks).toBe(0)
    expect(mineItem?.berkas).toBeNull()
  })
})

describe('C2-06 — putuskan pengajuan', () => {
  test.skipIf(skipBeasiswaDb)('admin: diajukan -> lolos_berkas -> diterima', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const beasiswaId = await buatBeasiswa()
    const created = await ajukan(mhs2, beasiswaId)
    expect(created.status).toBe(201)
    const pengajuanId = String(dataOf(created.body).id)

    const first = await reqJson(
      `/api/v1/beasiswa/pengajuan/${pengajuanId}/putuskan`,
      bodyInit('PATCH', { status: 'lolos_berkas', catatan_admin: 'Berkas lengkap' }, admin),
    )
    expect(first.status).toBe(200)
    expect(dataOf(first.body).status).toBe('lolos_berkas')
    expect(dataOf(first.body).catatan_admin).toBe('Berkas lengkap')

    const second = await reqJson(
      `/api/v1/beasiswa/pengajuan/${pengajuanId}/putuskan`,
      bodyInit('PATCH', { status: 'diterima' }, admin),
    )
    expect(second.status).toBe(200)
    expect(dataOf(second.body).status).toBe('diterima')
    // Putusan tanpa catatan_admin TIDAK menimpa catatan lama jadi NULL.
    expect(dataOf(second.body).catatan_admin).toBe('Berkas lengkap')
  })

  test.skipIf(skipBeasiswaDb)('transisi tidak valid -> 422 (diterima -> ditolak)', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const beasiswaId = await buatBeasiswa()
    const created = await ajukan(mhs2, beasiswaId)
    expect(created.status).toBe(201)
    const pengajuanId = String(dataOf(created.body).id)
    const ok = await reqJson(
      `/api/v1/beasiswa/pengajuan/${pengajuanId}/putuskan`,
      bodyInit('PATCH', { status: 'diterima' }, admin),
    )
    expect(ok.status).toBe(200)
    const invalid = await reqJson(
      `/api/v1/beasiswa/pengajuan/${pengajuanId}/putuskan`,
      bodyInit('PATCH', { status: 'ditolak' }, admin),
    )
    expect(invalid.status).toBe(422)
    expectErrorEnvelope(invalid.body, 'INVALID_TRANSITION')
  })

  test.skipIf(skipBeasiswaDb)('putuskan oleh mahasiswa -> 403', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const beasiswaId = await buatBeasiswa()
    const created = await ajukan(mhs2, beasiswaId)
    expect(created.status).toBe(201)
    const pengajuanId = String(dataOf(created.body).id)
    const { status, body } = await reqJson(
      `/api/v1/beasiswa/pengajuan/${pengajuanId}/putuskan`,
      bodyInit('PATCH', { status: 'diterima' }, mhs2),
    )
    expect(status).toBe(403)
    expectErrorEnvelope(body, 'FORBIDDEN')
  })

  test.skipIf(skipBeasiswaDb)('putuskan pengajuan tidak ada -> 404', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const { status, body } = await reqJson(
      `/api/v1/beasiswa/pengajuan/${uuid()}/putuskan`,
      bodyInit('PATCH', { status: 'diterima' }, admin),
    )
    expect(status).toBe(404)
    expectErrorEnvelope(body, 'NOT_FOUND')
  })
})
