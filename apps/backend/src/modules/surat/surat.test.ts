// SuperPNJ — Modul B7 Surat Keterangan — test (6 endpoint).
// Kontrak: Modul B7 (surat_keterangan) — pengajuan + putusan + unduh PDF.
// Route test via app.handle — tanpa buka port. Bun test.
// Pola helper dipinjam dari facility.helpers.test.ts (probe + session +
// request + cleanup sesi) — TIDAK diduplikasi di sini; probe khusus
// Modul B7 (tabel surat_keterangan + aksi audit) ditulis lokal.
// - Test memakai MHS2 (fixture mahasiswa 2) — BUKAN demo mahasiswa: demo
//   mahasiswa sudah punya 3 surat dari db/seed-surat.sql, jadi hitung
//   daftar akan meleset bila memakai akun itu.
// - Tiap test membersihkan barisnya sendiri (afterAll per id) supaya run
//   kedua tidak bentrok.
// - PERHATIAN URUTAN WIRING: POST /surat dan PATCH /surat/:id/putuskan
//   memanggil audit.write dengan aksi baru (SURAT_DIAJUKAN,
//   SURAT_DIPUTUSKAN — lihat header service.ts). Test DB di sini di-SKIP
//   bila core/audit.ts belum dilengkapi pemilik wiring — itu BUKAN bug
//   modul ini; lengkapi audit.ts dulu, baru jalankan test DB. Test
//   route-level (401 tanpa login) tetap jalan tanpa audit.

import { afterAll, describe, expect, test } from 'bun:test'
import {
  ADMIN_USER_ID,
  DOSEN_USER_ID,
  MHS2_USER_ID,
  MHS_USER_ID,
  bodyInit,
  cleanupSessionTokens,
  expectErrorEnvelope,
  expectRequestId,
  expectUnauthenticated,
  req,
  reqJson,
  sessionCookie,
  skipDb,
  skipRoutes,
  uuid,
} from '../facility/facility.helpers.test'

export const BASE = 'http://localhost'

// --- Probe lokal Modul B7 --------------------------------------------------

type SqlFn = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Array<Record<string, unknown>>>

async function probeSurat(): Promise<{
  appOk: boolean
  routes: boolean
  db: boolean
  tables: boolean
  auditReady: boolean
}> {
  const p = { appOk: false, routes: false, db: false, tables: false, auditReady: false }
  let app: { handle: (req: Request) => Promise<Response> } | null = null
  try {
    const mod = (await import('../../app')) as { app: { handle: (req: Request) => Promise<Response> } }
    app = mod.app
    p.appOk = true
  } catch {
    return p
  }
  try {
    const res = await app.handle(new Request(`${BASE}/api/v1/surat/me`))
    p.routes = res.status !== 404
  } catch {
    p.routes = false
  }
  try {
    const { AUDIT_ACTIONS } = (await import('../../core/audit')) as typeof import('../../core/audit')
    p.auditReady =
      (AUDIT_ACTIONS as readonly string[]).includes('SURAT_DIAJUKAN') &&
      (AUDIT_ACTIONS as readonly string[]).includes('SURAT_DIPUTUSKAN')
  } catch {
    p.auditReady = false
  }
  try {
    const { pingDb, getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    p.db = await pingDb()
    if (!p.db) return p
    const sql = getSql() as unknown as SqlFn
    const tables = await sql`SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public'
      AND table_name IN ('surat_keterangan')`
    const have = new Set(tables.map((r) => String(r.table_name)))
    p.tables = have.has('surat_keterangan')
  } catch {
    p.db = false
  }
  return p
}

const probe = await probeSurat()
const skipSuratDb =
  skipRoutes || skipDb || !probe.appOk || !probe.routes || !probe.db || !probe.tables || !probe.auditReady

// --- State test (cleanup afterAll) -----------------------------------------

const suratIds: string[] = []
const cookies: string[] = []

async function cookieFor(userId: string, role: 'mahasiswa' | 'dosen' | 'admin_jurusan' | 'super_admin'): Promise<string> {
  const c = await sessionCookie(userId, role)
  cookies.push(c)
  return c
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
    for (const id of suratIds) {
      await sql`DELETE FROM surat_keterangan WHERE id = ${id}`
    }
  } catch {
    // best-effort
  }
  await cleanupSessionTokens(cookies)
})

describe('Modul B7 — probe lingkungan', () => {
  test('probe: app + route + DB + tabel surat + aksi audit terdokumentasi', () => {
    console.log(
      `[Modul B7] probe appOk=${probe.appOk} routes=${probe.routes} db=${probe.db} tables=${probe.tables} ` +
        `auditReady=${probe.auditReady} skipRoutes=${skipRoutes} skipDb=${skipDb}`,
    )
    expect(typeof probe.appOk).toBe('boolean')
  })
})

describe('B7 — tanpa login', () => {
  test.skipIf(!probe.routes)('tanpa login -> 401 (semua endpoint surat)', async () => {
    const { status, body, headers } = await reqJson('/api/v1/surat/me')
    expect(status).toBe(401)
    expectUnauthenticated(body)
    expectRequestId(headers)

    const cases: Array<[string, RequestInit]> = [
      ['/api/v1/surat', bodyInit('POST', { jenis: 'aktif', keperluan: 'Beasiswa' })],
      ['/api/v1/surat', {}],
      [`/api/v1/surat/${uuid()}/putuskan`, bodyInit('PATCH', { status: 'diproses' })],
      [`/api/v1/surat/${uuid()}/unduh`, {}],
    ]
    for (const [path, init] of cases) {
      const { status: s, body: b } = await reqJson(path, init)
      expect(s).toBe(401)
      expectUnauthenticated(b)
    }
  })
})

describe('B7-01/B7-02 — ajukan + surat saya', () => {
  test.skipIf(skipSuratDb)('mahasiswa ajukan surat: 201, lalu muncul di /surat/me', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const created = await reqJson(
      '/api/v1/surat',
      bodyInit('POST', { jenis: 'beasiswa', keperluan: 'Keperluan pengajuan beasiswa semester genap' }, mhs2),
    )
    expect(created.status).toBe(201)
    const row = dataOf(created.body)
    expect(row.status).toBe('diajukan')
    expect(row.jenis).toBe('beasiswa')
    expect(row.pemohon_id).toBe(MHS2_USER_ID)
    suratIds.push(String(row.id))

    const saya = await reqJson('/api/v1/surat/me', { headers: { cookie: mhs2 } })
    expect(saya.status).toBe(200)
    expect(listOf(saya.body).some((s) => s.id === row.id)).toBe(true)
  })

  test.skipIf(skipSuratDb)('dosen mengajukan surat -> 403; admin mengajukan surat -> 403', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    for (const cookie of [dosen, admin]) {
      const res = await reqJson(
        '/api/v1/surat',
        bodyInit('POST', { jenis: 'aktif', keperluan: 'Tes' }, cookie),
      )
      expect(res.status).toBe(403)
      expectErrorEnvelope(res.body, 'FORBIDDEN')
    }
  })
})

describe('B7-03/B7-04 — daftar admin + detail + IDOR', () => {
  test.skipIf(skipSuratDb)('mahasiswa lain tidak bisa lihat surat orang lain (404); mahasiswa tidak boleh buka daftar admin (403)', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')

    const created = await reqJson(
      '/api/v1/surat',
      bodyInit('POST', { jenis: 'aktif', keperluan: 'Surat aktif kuliah' }, mhs2),
    )
    expect(created.status).toBe(201)
    const row = dataOf(created.body)
    suratIds.push(String(row.id))

    // Mahasiswa lain: detail -> 404 (IDOR tidak membocorkan keberadaan).
    const orangLain = await reqJson(`/api/v1/surat/${row.id}`, { headers: { cookie: mhs } })
    expect(orangLain.status).toBe(404)
    expectErrorEnvelope(orangLain.body, 'NOT_FOUND')

    // Mahasiswa lain: unduh -> 404 juga.
    const unduhOrang = await req(`/api/v1/surat/${row.id}/unduh`, { headers: { cookie: mhs } })
    expect(unduhOrang.status).toBe(404)

    // Mahasiswa: daftar admin -> 403.
    const daftar = await reqJson('/api/v1/surat', { headers: { cookie: mhs2 } })
    expect(daftar.status).toBe(403)
    expectErrorEnvelope(daftar.body, 'FORBIDDEN')

    // Admin: detail surat orang lain -> 200.
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const detailAdmin = await reqJson(`/api/v1/surat/${row.id}`, { headers: { cookie: admin } })
    expect(detailAdmin.status).toBe(200)
    expect(dataOf(detailAdmin.body).id).toBe(row.id)
  })
})

describe('B7-05 — putuskan (transisi tertutup)', () => {
  test.skipIf(skipSuratDb)('transisi 422 lalu lolos; terminal tidak bisa diubah lagi', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')

    const created = await reqJson(
      '/api/v1/surat',
      bodyInit('POST', { jenis: 'visa', keperluan: 'Pengajuan visa kunjungan studi' }, mhs2),
    )
    expect(created.status).toBe(201)
    const row = dataOf(created.body)
    suratIds.push(String(row.id))

    // diajukan -> selesai langsung: TIDAK VALID (harus via diproses).
    const lompat = await reqJson(
      `/api/v1/surat/${row.id}/putuskan`,
      bodyInit('PATCH', { status: 'selesai' }, admin),
    )
    expect(lompat.status).toBe(422)
    expectErrorEnvelope(lompat.body, 'INVALID_TRANSITION')

    // Target 'diajukan' bukan putusan yang sah -> 400 validasi body.
    const mundur = await reqJson(
      `/api/v1/surat/${row.id}/putuskan`,
      bodyInit('PATCH', { status: 'diajukan' }, admin),
    )
    expect(mundur.status).toBe(400)
    expectErrorEnvelope(mundur.body, 'VALIDATION_ERROR')

    const proses = await reqJson(
      `/api/v1/surat/${row.id}/putuskan`,
      bodyInit('PATCH', { status: 'diproses', catatan_admin: 'Berkas lengkap, sedang diproses' }, admin),
    )
    expect(proses.status).toBe(200)
    expect(dataOf(proses.body).status).toBe('diproses')
    expect(dataOf(proses.body).diputuskan_oleh).toBe(ADMIN_USER_ID)

    const selesai = await reqJson(
      `/api/v1/surat/${row.id}/putuskan`,
      bodyInit('PATCH', { status: 'selesai' }, admin),
    )
    expect(selesai.status).toBe(200)
    expect(dataOf(selesai.body).status).toBe('selesai')
    // Putusan tanpa catatan_admin TIDAK menimpa catatan lama jadi NULL.
    expect(dataOf(selesai.body).catatan_admin).toBe('Berkas lengkap, sedang diproses')

    // Status terminal: tidak bisa diubah lagi.
    const lagi = await reqJson(
      `/api/v1/surat/${row.id}/putuskan`,
      bodyInit('PATCH', { status: 'ditolak' }, admin),
    )
    expect(lagi.status).toBe(422)
    expectErrorEnvelope(lagi.body, 'INVALID_TRANSITION')

    // Filter admin ?status=selesai memuat baris ini.
    const semua = await reqJson('/api/v1/surat?status=selesai', { headers: { cookie: admin } })
    expect(semua.status).toBe(200)
    expect(listOf(semua.body).some((s) => s.id === row.id)).toBe(true)
  })

  test.skipIf(skipSuratDb)('putuskan oleh dosen/mahasiswa -> 403; surat tidak ada -> 404', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')

    for (const cookie of [mhs2, dosen]) {
      const forbidden = await reqJson(
        `/api/v1/surat/${uuid()}/putuskan`,
        bodyInit('PATCH', { status: 'diproses' }, cookie),
      )
      expect(forbidden.status).toBe(403)
      expectErrorEnvelope(forbidden.body, 'FORBIDDEN')
    }

    const tidakAda = await reqJson(
      `/api/v1/surat/${uuid()}/putuskan`,
      bodyInit('PATCH', { status: 'diproses' }, admin),
    )
    expect(tidakAda.status).toBe(404)
    expectErrorEnvelope(tidakAda.body, 'NOT_FOUND')
  })
})

describe('B7-06 — unduh PDF', () => {
  test.skipIf(skipSuratDb)('unduh surat selesai menghasilkan PDF', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')

    const created = await reqJson(
      '/api/v1/surat',
      bodyInit('POST', { jenis: 'aktif', keperluan: 'Surat aktif kuliah untuk beasiswa' }, mhs2),
    )
    expect(created.status).toBe(201)
    const row = dataOf(created.body)
    suratIds.push(String(row.id))

    const proses = await reqJson(
      `/api/v1/surat/${row.id}/putuskan`,
      bodyInit('PATCH', { status: 'diproses' }, admin),
    )
    expect(proses.status).toBe(200)
    const selesai = await reqJson(
      `/api/v1/surat/${row.id}/putuskan`,
      bodyInit('PATCH', { status: 'selesai' }, admin),
    )
    expect(selesai.status).toBe(200)

    const res = await req(`/api/v1/surat/${row.id}/unduh`, { headers: { cookie: mhs2 } })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type') ?? '').toContain('application/pdf')
    const buf = await res.arrayBuffer()
    const head = new TextDecoder().decode(buf.slice(0, 5))
    expect(head).toBe('%PDF-')
    expect(buf.byteLength).toBeGreaterThan(500)

    // Admin juga bisa mengunduh surat yang sama.
    const resAdmin = await req(`/api/v1/surat/${row.id}/unduh`, { headers: { cookie: admin } })
    expect(resAdmin.status).toBe(200)
    expect(resAdmin.headers.get('content-type') ?? '').toContain('application/pdf')
  })
})
