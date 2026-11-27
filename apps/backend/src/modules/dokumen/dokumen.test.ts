// SuperPNJ — Modul Dokumen — test (5 endpoint).
// Kontrak: Modul Dokumen (dokumen) — G9/G14/G21/G22.
// Route test via app.handle — tanpa buka port. Bun test.
// Pola helper dipinjam dari facility.helpers.test.ts (probe + session +
// request + cleanup sesi) — TIDAK diduplikasi di sini; probe khusus
// Modul Dokumen (tabel dokumen) ditulis lokal.
// - Dokumen uji dibuat lewat API (POST sebagai admin) atau SQL langsung.
// - Tiap test membersihkan dokumen yang dibuatnya (afterAll per id).
// - CATATAN: POST/PATCH/DELETE menulis audit (DOKUMEN_DIBUAT/DIUBAH/
//   DIHAPUS + entitas 'dokumen') — aksi/entitas itu BELUM ADA di
//   core/audit.ts sampai koordinator menambahkannya (lihat service.ts).
//   Sampai wiring itu mendarat, test tulis (201/200) akan 500 karena
//   audit.write menolak aksi tak dikenal — dan test-test itu SKIP dengan
//   alasan yang tercatat (bukan gagal diam-diam). Test baca (GET) tidak
//   butuh audit dan tetap jalan.

import { afterAll, describe, expect, test } from 'bun:test'
import {
  ADMIN_USER_ID,
  MHS_USER_ID,
  SUPERADMIN_USER_ID,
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
  type ReqResult,
} from '../facility/facility.helpers.test'

export const BASE = 'http://localhost'

// --- Probe lokal Modul Dokumen ----------------------------------------------

type SqlFn = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Array<Record<string, unknown>>>

async function probeDokumen(): Promise<{ appOk: boolean; routes: boolean; db: boolean; tables: boolean; audit: boolean }> {
  const p = { appOk: false, routes: false, db: false, tables: false, audit: false }
  let app: { handle: (req: Request) => Promise<Response> } | null = null
  try {
    const mod = (await import('../../app')) as { app: { handle: (req: Request) => Promise<Response> } }
    app = mod.app
    p.appOk = true
  } catch {
    return p
  }
  try {
    const res = await app.handle(new Request(`${BASE}/api/v1/dokumen`))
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
      AND table_name IN ('dokumen')`
    const have = new Set(tables.map((r) => String(r.table_name)))
    p.tables = have.has('dokumen')
    // Apakah aksi audit modul ini sudah terdaftar di core/audit.ts?
    const audit = (await import('../../core/audit')) as { AUDIT_ACTIONS: readonly string[]; AUDIT_ENTITIES: readonly string[] }
    p.audit =
      audit.AUDIT_ACTIONS.includes('DOKUMEN_DIBUAT') &&
      audit.AUDIT_ACTIONS.includes('DOKUMEN_DIUBAH') &&
      audit.AUDIT_ACTIONS.includes('DOKUMEN_DIHAPUS') &&
      audit.AUDIT_ENTITIES.includes('dokumen')
  } catch {
    p.db = false
  }
  return p
}

const probe = await probeDokumen()
const skipDokDb = skipRoutes || skipDb || !probe.appOk || !probe.routes || !probe.db || !probe.tables
// Test tulis butuh wiring audit koordinator (lihat catatan header).
const skipDokWrite = skipDokDb || !probe.audit

// --- State test (cleanup afterAll) -----------------------------------------

const dokumenIds: string[] = []
const cookies: string[] = []

async function cookieFor(userId: string, role: 'mahasiswa' | 'admin_jurusan' | 'super_admin'): Promise<string> {
  const c = await sessionCookie(userId, role)
  cookies.push(c)
  return c
}

async function getSqlFn(): Promise<SqlFn> {
  const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
  return getSql() as unknown as SqlFn
}

/** Buat dokumen langsung via SQL — untuk uji baca (tidak butuh audit). */
async function buatDokumenSql(overrides: {
  judul?: string
  kategori?: string
  unit?: string
  deskripsi?: string
  tautan?: string | null
  nomorDokumen?: string | null
  tahun?: number | null
} = {}): Promise<string> {
  const sql = await getSqlFn()
  const id = uuid()
  const judul = overrides.judul ?? `Dokumen Uji ${uuid().slice(0, 8)}`
  await sql`INSERT INTO dokumen (id, judul, kategori, unit, deskripsi, tautan, nomor_dokumen, tahun)
    VALUES (${id}, ${judul}, ${overrides.kategori ?? 'peraturan'}, ${overrides.unit ?? 'SPM'},
            ${overrides.deskripsi ?? 'Deskripsi dokumen uji.'}, ${overrides.tautan ?? null},
            ${overrides.nomorDokumen ?? null}, ${overrides.tahun ?? 2025})`
  dokumenIds.push(id)
  return id
}

function dokumenFields(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    judul: `Dokumen Baru ${uuid().slice(0, 8)}`,
    kategori: 'sop_mutu',
    unit: 'SPM',
    deskripsi: 'Deskripsi dokumen yang dibuat lewat API.',
    tautan: null,
    nomor_dokumen: 'SOP-TEST-001',
    tahun: 2026,
    ...overrides,
  }
}

function dataOf(body: unknown): Record<string, unknown> {
  return ((body as { data?: Record<string, unknown> } | null)?.data ?? {}) as Record<string, unknown>
}

function listOf(body: unknown): Array<Record<string, unknown>> {
  return ((body as { data?: Array<Record<string, unknown>> } | null)?.data ?? []) as Array<Record<string, unknown>>
}

afterAll(async () => {
  try {
    const sql = await getSqlFn()
    for (const id of dokumenIds) {
      await sql`DELETE FROM dokumen WHERE id = ${id}`
    }
  } catch {
    // best-effort
  }
  await cleanupSessionTokens(cookies)
})

describe('Modul Dokumen — probe lingkungan', () => {
  test('probe: app + route + DB + tabel dokumen + wiring audit terdokumentasi', () => {
    console.log(
      `[Modul Dokumen] probe appOk=${probe.appOk} routes=${probe.routes} db=${probe.db} tables=${probe.tables} ` +
        `audit=${probe.audit} skipRoutes=${skipRoutes} skipDb=${skipDb}`,
    )
    expect(typeof probe.appOk).toBe('boolean')
  })
})

describe('D01 — katalog dokumen', () => {
  test.skipIf(!probe.routes)('tanpa login -> 401', async () => {
    const { status, body, headers } = await reqJson('/api/v1/dokumen')
    expect(status).toBe(401)
    expectUnauthenticated(body)
    expectRequestId(headers)
  })

  test.skipIf(skipDokDb)('daftar + filter kategori + cari judul', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const judulUnik = `Peraturan Akademik Uji ${uuid().slice(0, 8)}`
    const idPeraturan = await buatDokumenSql({ judul: judulUnik, kategori: 'peraturan', unit: 'Rektorat', tahun: 2024 })
    const idSop = await buatDokumenSql({ judul: `SOP Uji ${uuid().slice(0, 8)}`, kategori: 'sop_mutu', unit: 'SPM', tahun: 2025 })

    const semua = await reqJson('/api/v1/dokumen', { headers: { cookie: mhs } })
    expect(semua.status).toBe(200)
    expect(listOf(semua.body).some((d) => d.id === idPeraturan)).toBe(true)
    expect(listOf(semua.body).some((d) => d.id === idSop)).toBe(true)

    const cari = await reqJson(`/api/v1/dokumen?q=${encodeURIComponent(judulUnik.slice(0, 20))}`, {
      headers: { cookie: mhs },
    })
    expect(cari.status).toBe(200)
    expect(listOf(cari.body).some((d) => d.id === idPeraturan)).toBe(true)
    expect(listOf(cari.body).some((d) => d.id === idSop)).toBe(false)

    const kategori = await reqJson('/api/v1/dokumen?kategori=sop_mutu', { headers: { cookie: mhs } })
    expect(kategori.status).toBe(200)
    expect(listOf(kategori.body).every((d) => d.kategori === 'sop_mutu')).toBe(true)
    expect(listOf(kategori.body).some((d) => d.id === idSop)).toBe(true)

    const unit = await reqJson('/api/v1/dokumen?unit=Rektorat', { headers: { cookie: mhs } })
    expect(unit.status).toBe(200)
    expect(listOf(unit.body).every((d) => d.unit === 'Rektorat')).toBe(true)
    expect(listOf(unit.body).some((d) => d.id === idPeraturan)).toBe(true)
  })
})

describe('D02 — detail dokumen', () => {
  test.skipIf(skipDokDb)('detail ada -> 200, tautan NULL dikembalikan jujur (bukan dikarang)', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const id = await buatDokumenSql({
      judul: `Arsip Statuta Uji ${uuid().slice(0, 8)}`,
      kategori: 'arsip',
      unit: 'UPATIK',
      tautan: null,
      nomorDokumen: 'STATUTA-001',
      tahun: 2020,
    })
    const { status, body } = await reqJson(`/api/v1/dokumen/${id}`, { headers: { cookie: mhs } })
    expect(status).toBe(200)
    const data = dataOf(body)
    expect(data.id).toBe(id)
    expect(data.kategori).toBe('arsip')
    expect(data.unit).toBe('UPATIK')
    expect(data.tautan).toBeNull()
    expect(data.nomor_dokumen).toBe('STATUTA-001')
    expect(data.tahun).toBe(2020)
  })

  test.skipIf(skipDokDb)('detail id tidak ada -> 404', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { status, body } = await reqJson(`/api/v1/dokumen/${uuid()}`, { headers: { cookie: mhs } })
    expect(status).toBe(404)
    expectErrorEnvelope(body, 'NOT_FOUND')
  })
})

describe('D03 — tambah dokumen', () => {
  test.skipIf(skipDokWrite)('buat sebagai mahasiswa -> 403', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { status, body } = await reqJson(
      '/api/v1/dokumen',
      bodyInit('POST', dokumenFields(), mhs),
    )
    expect(status).toBe(403)
    expectErrorEnvelope(body, 'FORBIDDEN')
  })

  test.skipIf(skipDokWrite)('buat sebagai admin -> 201, tautan NULL tersimpan NULL', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const fields = dokumenFields()
    const { status, body } = await reqJson(
      '/api/v1/dokumen',
      bodyInit('POST', fields, admin),
    )
    expect(status).toBe(201)
    const data = dataOf(body)
    expect(data.judul).toBe(fields.judul)
    expect(data.kategori).toBe('sop_mutu')
    expect(data.unit).toBe('SPM')
    expect(data.tautan).toBeNull()
    expect(data.nomor_dokumen).toBe('SOP-TEST-001')
    expect(data.tahun).toBe(2026)
    dokumenIds.push(String(data.id))
  })

  test.skipIf(skipDokWrite)('buat dengan tautan bukan URL -> 400', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const { status, body } = await reqJson(
      '/api/v1/dokumen',
      bodyInit('POST', dokumenFields({ tautan: 'bukan-url' }), admin),
    )
    expect(status).toBe(400)
    expectErrorEnvelope(body, 'VALIDATION_ERROR')
  })

  test.skipIf(skipDokWrite)('buat dengan kategori di luar enum -> 400', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const { status, body } = await reqJson(
      '/api/v1/dokumen',
      bodyInit('POST', dokumenFields({ kategori: 'surat_cinta' }), admin),
    )
    expect(status).toBe(400)
    expectErrorEnvelope(body, 'VALIDATION_ERROR')
  })
})

describe('D04 — ubah dokumen', () => {
  test.skipIf(skipDokWrite)('ubah sebagai admin -> 200; mahasiswa -> 403', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const created = await reqJson(
      '/api/v1/dokumen',
      bodyInit('POST', dokumenFields({ judul: `Dokumen Ubah ${uuid().slice(0, 8)}` }), admin),
    )
    expect(created.status).toBe(201)
    const id = String(dataOf(created.body).id)
    dokumenIds.push(id)

    const denied = await reqJson(
      `/api/v1/dokumen/${id}`,
      bodyInit('PATCH', { judul: 'Tidak boleh' }, mhs),
    )
    expect(denied.status).toBe(403)
    expectErrorEnvelope(denied.body, 'FORBIDDEN')

    const ok = await reqJson(
      `/api/v1/dokumen/${id}`,
      bodyInit('PATCH', { judul: 'Judul Sudah Diubah', tahun: 2024 }, admin),
    )
    expect(ok.status).toBe(200)
    expect(dataOf(ok.body).judul).toBe('Judul Sudah Diubah')
    expect(dataOf(ok.body).tahun).toBe(2024)
    // Field yang tidak dikirim dipertahankan.
    expect(dataOf(ok.body).unit).toBe('SPM')
  })

  test.skipIf(skipDokWrite)('ubah id tidak ada -> 404', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const { status, body } = await reqJson(
      `/api/v1/dokumen/${uuid()}`,
      bodyInit('PATCH', { judul: 'Tidak ada' }, admin),
    )
    expect(status).toBe(404)
    expectErrorEnvelope(body, 'NOT_FOUND')
  })
})

describe('D05 — hapus dokumen', () => {
  test.skipIf(skipDokWrite)('hapus sebagai admin_jurusan -> 403; sebagai super_admin -> 200', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const superAdmin = await cookieFor(SUPERADMIN_USER_ID, 'super_admin')
    const created = await reqJson(
      '/api/v1/dokumen',
      bodyInit('POST', dokumenFields({ judul: `Dokumen Hapus ${uuid().slice(0, 8)}` }), superAdmin),
    )
    expect(created.status).toBe(201)
    const id = String(dataOf(created.body).id)
    dokumenIds.push(id)

    const denied = await req(`/api/v1/dokumen/${id}`, { method: 'DELETE', headers: { cookie: admin } })
    expect(denied.status).toBe(403)
    const deniedBody: unknown = await denied.json().catch(() => null)
    expectErrorEnvelope(deniedBody, 'FORBIDDEN')

    const ok = await req(`/api/v1/dokumen/${id}`, { method: 'DELETE', headers: { cookie: superAdmin } })
    expect(ok.status).toBe(200)
    const okBody: unknown = await ok.json().catch(() => null)
    expect(dataOf(okBody).id).toBe(id)

    // Sudah terhapus: detail -> 404.
    const gone = await reqJson(`/api/v1/dokumen/${id}`, { headers: { cookie: superAdmin } })
    expect(gone.status).toBe(404)
  })
})
