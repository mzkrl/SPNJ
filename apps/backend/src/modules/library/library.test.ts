// SuperPNJ — Modul F Perpustakaan — test (11 endpoint).
// Kontrak: Modul F (buku, peminjaman_buku, usulan_buku).
// Route test via app.handle — tanpa buka port. Bun test.
// Pola helper dipinjam dari facility.helpers.test.ts (probe + session +
// request + cleanup sesi) — TIDAK diduplikasi di sini; probe khusus
// Modul F (tabel buku/peminjaman_buku/usulan_buku) ditulis lokal.
// - Test pinjam memakai MHS2 (fixture mahasiswa 2) — BUKAN demo mahasiswa:
//   demo mahasiswa sudah punya 1 pinjaman aktif dari seed.sql, jadi hitung
//   "maks 3 aktif" akan meleset bila memakai akun itu.
// - Tiap test pinjam membersihkan pinjamannya sendiri (kembalikan via API)
//   supaya hitung pinjaman aktif tidak bocor ke test berikutnya. Sisa baris
//   (buku/usulan/pinjaman yang tidak sempat dikembalikan) dibersihkan
//   afterAll per id.

import { afterAll, describe, expect, test } from 'bun:test'
import {
  ADMIN_USER_ID,
  DOSEN_USER_ID,
  MHS2_USER_ID,
  MHS_USER_ID,
  PENGELOLA_USER_ID,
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

// --- Probe lokal Modul F ---------------------------------------------------

type SqlFn = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Array<Record<string, unknown>>>

async function probeLibrary(): Promise<{ appOk: boolean; routes: boolean; db: boolean; tables: boolean }> {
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
    const res = await app.handle(new Request(`${BASE}/api/v1/perpustakaan/buku`))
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
      AND table_name IN ('buku', 'peminjaman_buku', 'usulan_buku')`
    const have = new Set(tables.map((r) => String(r.table_name)))
    p.tables = have.has('buku') && have.has('peminjaman_buku') && have.has('usulan_buku')
  } catch {
    p.db = false
  }
  return p
}

const probe = await probeLibrary()
const skipLibDb = skipRoutes || skipDb || !probe.appOk || !probe.routes || !probe.db || !probe.tables

// --- State test (cleanup afterAll) -----------------------------------------

const bookIds: string[] = []
const usulanIds: string[] = []
const cookies: string[] = []

async function cookieFor(userId: string, role: 'mahasiswa' | 'dosen' | 'admin_jurusan' | 'super_admin' | 'pengelola_fasilitas'): Promise<string> {
  const c = await sessionCookie(userId, role)
  cookies.push(c)
  return c
}

async function buatBuku(cookie: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const body = {
    judul: `Buku Uji ${uuid().slice(0, 8)}`,
    penulis: 'Penguji',
    kategori: 'umum',
    jumlah_total: 2,
    ...overrides,
  }
  const { status, body: b } = await reqJson('/api/v1/perpustakaan/buku', bodyInit('POST', body, cookie))
  const id = (b as { data?: { id?: string } } | null)?.data?.id
  if (status !== 201 || !id) throw new Error(`setup buatBuku gagal: ${status} ${JSON.stringify(b)}`)
  bookIds.push(id)
  return id
}

async function pinjam(cookie: string, bukuId: string): Promise<ReqResult> {
  return reqJson('/api/v1/perpustakaan/pinjam', bodyInit('POST', { buku_id: bukuId }, cookie))
}

async function kembalikan(cookie: string, loanId: string): Promise<ReqResult> {
  return reqJson(`/api/v1/perpustakaan/pinjaman/${loanId}/kembali`, bodyInit('POST', {}, cookie))
}

async function getBuku(cookie: string, id: string): Promise<{ status: number; body: unknown }> {
  return reqJson(`/api/v1/perpustakaan/buku/${id}`, { headers: { cookie } })
}

function dataOf(body: unknown): Record<string, unknown> {
  return ((body as { data?: Record<string, unknown> } | null)?.data ?? {}) as Record<string, unknown>
}

function listOf(body: unknown): Array<Record<string, unknown>> {
  return ((body as { data?: Array<Record<string, unknown>> } | null)?.data ?? []) as Array<Record<string, unknown>>
}

const wibToday = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(),
  )
const addDays = (s: string, n: number): string => {
  const d = new Date(`${s}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

afterAll(async () => {
  try {
    const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    const sql = getSql() as unknown as SqlFn
    // Urutan hapus mengikuti FK (pinjaman dulu, baru buku).
    for (const id of bookIds) {
      await sql`DELETE FROM peminjaman_buku WHERE buku_id = ${id}`
    }
    for (const id of usulanIds) {
      await sql`DELETE FROM usulan_buku WHERE id = ${id}`
    }
    for (const id of bookIds) {
      await sql`DELETE FROM buku WHERE id = ${id}`
    }
  } catch {
    // best-effort
  }
  await cleanupSessionTokens(cookies)
})

describe('Modul F — probe lingkungan', () => {
  test('probe: app + route + DB + tabel library terdokumentasi', () => {
    console.log(
      `[Modul F] probe appOk=${probe.appOk} routes=${probe.routes} db=${probe.db} tables=${probe.tables} ` +
        `skipRoutes=${skipRoutes} skipDb=${skipDb}`,
    )
    expect(typeof probe.appOk).toBe('boolean')
  })
})

describe('F01/F02 — katalog + detail buku', () => {
  test.skipIf(skipRoutes)('tanpa login -> 401', async () => {
    const { status, body, headers } = await reqJson('/api/v1/perpustakaan/buku')
    expect(status).toBe(401)
    expectUnauthenticated(body)
    expectRequestId(headers)
  })

  test.skipIf(skipLibDb)('200 { data: [...], meta } + cari q + filter kategori/tersedia', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const judulUnik = `Algoritma Lanjut ${uuid().slice(0, 8)}`
    await buatBuku(admin, { judul: judulUnik, kategori: 'teknik_informatika', jumlah_total: 1 })
    await buatBuku(admin, { judul: `Buku Habis ${uuid().slice(0, 8)}`, kategori: 'akuntansi', jumlah_total: 0 })

    const { status, body } = await reqJson('/api/v1/perpustakaan/buku', { headers: { cookie: mhs } })
    expect(status).toBe(200)
    const data = listOf(body)
    expect(Array.isArray(data)).toBe(true)
    const meta = (body as { meta?: { total?: number } }).meta
    expect(typeof meta?.total).toBe('number')

    const cari = await reqJson(`/api/v1/perpustakaan/buku?q=${encodeURIComponent(judulUnik.slice(0, 16))}`, {
      headers: { cookie: mhs },
    })
    expect(cari.status).toBe(200)
    expect(listOf(cari.body).some((b) => b.judul === judulUnik)).toBe(true)

    const kat = await reqJson('/api/v1/perpustakaan/buku?kategori=akuntansi', { headers: { cookie: mhs } })
    expect(kat.status).toBe(200)
    expect(listOf(kat.body).every((b) => b.kategori === 'akuntansi')).toBe(true)

    const ada = await reqJson('/api/v1/perpustakaan/buku?tersedia=true', { headers: { cookie: mhs } })
    expect(ada.status).toBe(200)
    expect(listOf(ada.body).every((b) => (b.jumlah_tersedia as number) > 0)).toBe(true)

    const habis = await reqJson('/api/v1/perpustakaan/buku?tersedia=false', { headers: { cookie: mhs } })
    expect(habis.status).toBe(200)
    expect(listOf(habis.body).every((b) => (b.jumlah_tersedia as number) === 0)).toBe(true)
  })

  test.skipIf(skipLibDb)('detail id tidak ada -> 404', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { status, body } = await reqJson(`/api/v1/perpustakaan/buku/${uuid()}`, { headers: { cookie: mhs } })
    expect(status).toBe(404)
    expectErrorEnvelope(body, 'NOT_FOUND')
  })
})

describe('F03 — tambah buku', () => {
  test.skipIf(skipLibDb)('admin 201, jumlah_tersedia awal = jumlah_total', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const { status, body } = await reqJson(
      '/api/v1/perpustakaan/buku',
      bodyInit('POST', { judul: 'Buku Admin', penulis: 'Admin', kategori: 'umum', jumlah_total: 3 }, admin),
    )
    expect(status).toBe(201)
    const data = dataOf(body)
    expect(data.judul).toBe('Buku Admin')
    expect(data.jumlah_total).toBe(3)
    expect(data.jumlah_tersedia).toBe(3)
    bookIds.push(String(data.id))
  })

  test.skipIf(skipLibDb)('mahasiswa -> 403', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { status, body } = await reqJson(
      '/api/v1/perpustakaan/buku',
      bodyInit('POST', { judul: 'Buku Mhs', penulis: 'Mhs', kategori: 'umum', jumlah_total: 1 }, mhs),
    )
    expect(status).toBe(403)
    expectErrorEnvelope(body, 'FORBIDDEN')
  })

  test.skipIf(skipLibDb)('ISBN duplikat -> 409', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const isbn = `978-${uuid().slice(0, 8)}`
    const first = await reqJson(
      '/api/v1/perpustakaan/buku',
      bodyInit('POST', { isbn, judul: 'Buku ISBN 1', penulis: 'A', kategori: 'umum', jumlah_total: 1 }, admin),
    )
    expect(first.status).toBe(201)
    bookIds.push(String(dataOf(first.body).id))
    const second = await reqJson(
      '/api/v1/perpustakaan/buku',
      bodyInit('POST', { isbn, judul: 'Buku ISBN 2', penulis: 'B', kategori: 'umum', jumlah_total: 1 }, admin),
    )
    expect(second.status).toBe(409)
    expectErrorEnvelope(second.body, 'CONFLICT_DETECTED')
  })
})

describe('F04 — pinjam buku', () => {
  test.skipIf(skipLibDb)('pinjam sukses: stok berkurang, jatuh tempo +14 hari', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const bukuId = await buatBuku(admin, { jumlah_total: 2 })
    const { status, body } = await pinjam(mhs2, bukuId)
    expect(status).toBe(201)
    const loan = dataOf(body)
    expect(loan.status).toBe('dipinjam')
    expect(loan.tanggal_pinjam).toBe(wibToday())
    expect(loan.tanggal_jatuh_tempo).toBe(addDays(wibToday(), 14))
    expect(loan.terlambat).toBe(false)
    const after = await getBuku(mhs2, bukuId)
    expect(dataOf(after.body).jumlah_tersedia).toBe(1)
    // Bersihkan pinjaman sendiri supaya hitung aktif tidak bocor.
    const back = await kembalikan(mhs2, String(loan.id))
    expect(back.status).toBe(200)
  })

  test.skipIf(skipLibDb)('pinjam stok habis -> 400', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const bukuId = await buatBuku(admin, { jumlah_total: 0 })
    const { status, body } = await pinjam(mhs2, bukuId)
    expect(status).toBe(400)
    expectErrorEnvelope(body, 'VALIDATION_ERROR')
  })

  test.skipIf(skipLibDb)('pinjam buku sama 2x -> 409', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const bukuId = await buatBuku(admin, { jumlah_total: 2 })
    const first = await pinjam(mhs2, bukuId)
    expect(first.status).toBe(201)
    const second = await pinjam(mhs2, bukuId)
    expect(second.status).toBe(409)
    expectErrorEnvelope(second.body, 'CONFLICT_DETECTED')
    const back = await kembalikan(mhs2, String(dataOf(first.body).id))
    expect(back.status).toBe(200)
  })

  test.skipIf(skipLibDb)('pinjam ke-4 aktif -> 400', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const ids = [await buatBuku(admin, { jumlah_total: 1 }), await buatBuku(admin, { jumlah_total: 1 }), await buatBuku(admin, { jumlah_total: 1 })]
    const loans: string[] = []
    for (const id of ids) {
      const r = await pinjam(mhs2, id)
      expect(r.status).toBe(201)
      loans.push(String(dataOf(r.body).id))
    }
    const fourthBook = await buatBuku(admin, { jumlah_total: 1 })
    const fourth = await pinjam(mhs2, fourthBook)
    expect(fourth.status).toBe(400)
    expectErrorEnvelope(fourth.body, 'VALIDATION_ERROR')
    for (const loanId of loans) {
      const back = await kembalikan(mhs2, loanId)
      expect(back.status).toBe(200)
    }
  })

  test.skipIf(skipLibDb)('dosen boleh pinjam', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const bukuId = await buatBuku(admin, { jumlah_total: 1 })
    const { status, body } = await pinjam(dosen, bukuId)
    expect(status).toBe(201)
    expect(dataOf(body).peminjam_id).toBe(DOSEN_USER_ID)
    const back = await kembalikan(dosen, String(dataOf(body).id))
    expect(back.status).toBe(200)
  })
})

describe('F05/F06 — daftar + detail pinjaman', () => {
  test.skipIf(skipLibDb)('mahasiswa hanya melihat miliknya; admin melihat semua', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const bukuId = await buatBuku(admin, { jumlah_total: 1 })
    const borrowed = await pinjam(mhs2, bukuId)
    expect(borrowed.status).toBe(201)
    const loanId = String(dataOf(borrowed.body).id)

    const mine = await reqJson('/api/v1/perpustakaan/pinjaman', { headers: { cookie: mhs2 } })
    expect(mine.status).toBe(200)
    expect(listOf(mine.body).every((l) => l.peminjam_id === MHS2_USER_ID)).toBe(true)
    expect(listOf(mine.body).some((l) => l.id === loanId)).toBe(true)

    const all = await reqJson('/api/v1/perpustakaan/pinjaman', { headers: { cookie: admin } })
    expect(all.status).toBe(200)
    expect(listOf(all.body).some((l) => l.id === loanId)).toBe(true)

    const detail = await reqJson(`/api/v1/perpustakaan/pinjaman/${loanId}`, { headers: { cookie: mhs2 } })
    expect(detail.status).toBe(200)
    expect(dataOf(detail.body).buku_judul).toBeDefined()

    const back = await kembalikan(mhs2, loanId)
    expect(back.status).toBe(200)
  })

  test.skipIf(skipLibDb)('staf (admin_jurusan) melihat semua pinjaman; peran non-staf hanya miliknya (keputusan defect #18)', async () => {
    // KEPUTUSAN SCOPING (walkthrough 28 Nov 2026, petugas D12): staf
    // perpustakaan (admin_jurusan/super_admin — termasuk akun petugas
    // yang peran aktifnya admin_jurusan) TETAP melihat semua pinjaman
    // supaya bisa memproses pengembalian/hilang. Frontend wave 2
    // mengganti judul halaman untuk staf menjadi "Semua Pinjaman".
    // Sebaliknya pengelola_fasilitas (bukan staf perpustakaan) hanya
    // melihat miliknya sendiri.
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const pengelola = await cookieFor(PENGELOLA_USER_ID, 'pengelola_fasilitas')
    const bukuId = await buatBuku(admin, { jumlah_total: 1 })
    const borrowed = await pinjam(mhs2, bukuId)
    expect(borrowed.status).toBe(201)
    const loanId = String(dataOf(borrowed.body).id)

    // Staf melihat pinjaman MHS2 + pinjaman seed Demo Mahasiswa.
    const staf = await reqJson('/api/v1/perpustakaan/pinjaman', { headers: { cookie: admin } })
    expect(staf.status).toBe(200)
    expect(listOf(staf.body).some((l) => l.id === loanId)).toBe(true)
    expect(listOf(staf.body).some((l) => l.id === 'b2000000-0000-4000-8000-000000000001')).toBe(true)

    // Pengelola tidak melihat satu pun pinjaman orang lain.
    const lain = await reqJson('/api/v1/perpustakaan/pinjaman', { headers: { cookie: pengelola } })
    expect(lain.status).toBe(200)
    expect(listOf(lain.body).some((l) => l.id === loanId)).toBe(false)
    expect(listOf(lain.body).some((l) => l.id === 'b2000000-0000-4000-8000-000000000001')).toBe(false)
    expect(listOf(lain.body).every((l) => l.peminjam_id === PENGELOLA_USER_ID)).toBe(true)

    const back = await kembalikan(mhs2, loanId)
    expect(back.status).toBe(200)
  })
})

describe('F05 — scope=saya/semua (putaran perbaikan 2, walkthrough #7)', () => {
  test.skipIf(skipLibDb)('scope=saya memaksa staf (admin_jurusan/super_admin) ke miliknya sendiri', async () => {
    // REGRESI defect petugas D12: akun petugas login dengan peran aktif
    // admin_jurusan — tanpa scope eksplisit ia masuk cabang admin dan
    // melihat semua pinjaman. Tab "Pinjaman Saya" memakai scope=saya dan
    // HARUS mengembalikan hanya milik pemanggil, juga untuk staf.
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const superAdmin = await cookieFor(SUPERADMIN_USER_ID, 'super_admin')
    const bukuId = await buatBuku(admin, { jumlah_total: 1 })
    const borrowed = await pinjam(mhs2, bukuId)
    expect(borrowed.status).toBe(201)
    const loanId = String(dataOf(borrowed.body).id)

    for (const [cookie, ownId] of [
      [admin, ADMIN_USER_ID],
      [superAdmin, SUPERADMIN_USER_ID],
    ] as const) {
      const res = await reqJson('/api/v1/perpustakaan/pinjaman?scope=saya', { headers: { cookie } })
      expect(res.status).toBe(200)
      const items = listOf(res.body)
      expect(items.every((l) => l.peminjam_id === ownId)).toBe(true)
      expect(items.some((l) => l.id === loanId)).toBe(false)
      expect(items.some((l) => l.id === 'b2000000-0000-4000-8000-000000000001')).toBe(false)
    }

    const back = await kembalikan(mhs2, loanId)
    expect(back.status).toBe(200)
  })

  test.skipIf(skipLibDb)('scope=semua: staf melihat semua pinjaman; non-staf -> 403', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const pengelola = await cookieFor(PENGELOLA_USER_ID, 'pengelola_fasilitas')
    const bukuId = await buatBuku(admin, { jumlah_total: 1 })
    const borrowed = await pinjam(mhs2, bukuId)
    expect(borrowed.status).toBe(201)
    const loanId = String(dataOf(borrowed.body).id)

    const staf = await reqJson('/api/v1/perpustakaan/pinjaman?scope=semua', { headers: { cookie: admin } })
    expect(staf.status).toBe(200)
    expect(listOf(staf.body).some((l) => l.id === loanId)).toBe(true)
    expect(listOf(staf.body).some((l) => l.id === 'b2000000-0000-4000-8000-000000000001')).toBe(true)

    for (const cookie of [mhs2, dosen, pengelola]) {
      const res = await reqJson('/api/v1/perpustakaan/pinjaman?scope=semua', { headers: { cookie } })
      expect(res.status).toBe(403)
      expectErrorEnvelope(res.body, 'FORBIDDEN')
    }

    const back = await kembalikan(mhs2, loanId)
    expect(back.status).toBe(200)
  })

  test.skipIf(skipLibDb)('scope=saya untuk tiap peran hanya milik sendiri', async () => {
    // Mahasiswa, dosen (peminjam), dan pengelola (peran non-peminjam —
    // wakil ormawa/panitia yang tidak punya helper user sendiri di file
    // ini; ketiganya menempuh cabang non-admin yang sama di service).
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const pengelola = await cookieFor(PENGELOLA_USER_ID, 'pengelola_fasilitas')
    const bukuMhs = await buatBuku(admin, { jumlah_total: 1 })
    const bukuDosen = await buatBuku(admin, { jumlah_total: 1 })
    const pinjamMhs = await pinjam(mhs2, bukuMhs)
    expect(pinjamMhs.status).toBe(201)
    const loanMhs = String(dataOf(pinjamMhs.body).id)
    const pinjamDosen = await pinjam(dosen, bukuDosen)
    expect(pinjamDosen.status).toBe(201)
    const loanDosen = String(dataOf(pinjamDosen.body).id)

    const mine = await reqJson('/api/v1/perpustakaan/pinjaman?scope=saya', { headers: { cookie: mhs2 } })
    expect(mine.status).toBe(200)
    expect(listOf(mine.body).every((l) => l.peminjam_id === MHS2_USER_ID)).toBe(true)
    expect(listOf(mine.body).some((l) => l.id === loanMhs)).toBe(true)
    expect(listOf(mine.body).some((l) => l.id === loanDosen)).toBe(false)

    const milikDosen = await reqJson('/api/v1/perpustakaan/pinjaman?scope=saya', { headers: { cookie: dosen } })
    expect(milikDosen.status).toBe(200)
    expect(listOf(milikDosen.body).every((l) => l.peminjam_id === DOSEN_USER_ID)).toBe(true)
    expect(listOf(milikDosen.body).some((l) => l.id === loanDosen)).toBe(true)
    expect(listOf(milikDosen.body).some((l) => l.id === loanMhs)).toBe(false)

    const milikPengelola = await reqJson('/api/v1/perpustakaan/pinjaman?scope=saya', {
      headers: { cookie: pengelola },
    })
    expect(milikPengelola.status).toBe(200)
    expect(listOf(milikPengelola.body).every((l) => l.peminjam_id === PENGELOLA_USER_ID)).toBe(true)
    expect(listOf(milikPengelola.body).some((l) => l.id === loanMhs)).toBe(false)
    expect(listOf(milikPengelola.body).some((l) => l.id === loanDosen)).toBe(false)

    const backMhs = await kembalikan(mhs2, loanMhs)
    expect(backMhs.status).toBe(200)
    const backDosen = await kembalikan(dosen, loanDosen)
    expect(backDosen.status).toBe(200)
  })
})

describe('F07 — kembalikan buku', () => {
  test.skipIf(skipLibDb)('kembali sukses: stok pulih, tanggal_kembali terisi', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const bukuId = await buatBuku(admin, { jumlah_total: 1 })
    const borrowed = await pinjam(mhs2, bukuId)
    expect(borrowed.status).toBe(201)
    const loanId = String(dataOf(borrowed.body).id)
    const { status, body } = await kembalikan(mhs2, loanId)
    expect(status).toBe(200)
    const loan = dataOf(body)
    expect(loan.status).toBe('dikembalikan')
    expect(loan.tanggal_kembali).toBe(wibToday())
    const after = await getBuku(mhs2, bukuId)
    expect(dataOf(after.body).jumlah_tersedia).toBe(1)
  })

  test.skipIf(skipLibDb)('kembali pinjaman orang lain -> 404', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const bukuId = await buatBuku(admin, { jumlah_total: 1 })
    const borrowed = await pinjam(mhs2, bukuId)
    expect(borrowed.status).toBe(201)
    const loanId = String(dataOf(borrowed.body).id)
    const { status, body } = await kembalikan(mhs, loanId)
    expect(status).toBe(404)
    expectErrorEnvelope(body, 'NOT_FOUND')
    const back = await kembalikan(mhs2, loanId)
    expect(back.status).toBe(200)
  })

  test.skipIf(skipLibDb)('kembali 2x -> 422', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const bukuId = await buatBuku(admin, { jumlah_total: 1 })
    const borrowed = await pinjam(mhs2, bukuId)
    expect(borrowed.status).toBe(201)
    const loanId = String(dataOf(borrowed.body).id)
    const first = await kembalikan(mhs2, loanId)
    expect(first.status).toBe(200)
    const second = await kembalikan(mhs2, loanId)
    expect(second.status).toBe(422)
    expectErrorEnvelope(second.body, 'INVALID_TRANSITION')
  })
})

describe('F08 — tandai hilang', () => {
  test.skipIf(skipLibDb)('admin: hilang, jumlah_total berkurang, jumlah_tersedia tetap', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const bukuId = await buatBuku(admin, { jumlah_total: 2 })
    const borrowed = await pinjam(mhs2, bukuId)
    expect(borrowed.status).toBe(201)
    const loanId = String(dataOf(borrowed.body).id)
    const { status, body } = await reqJson(
      `/api/v1/perpustakaan/pinjaman/${loanId}/hilang`,
      bodyInit('POST', {}, admin),
    )
    expect(status).toBe(200)
    expect(dataOf(body).status).toBe('hilang')
    const after = await getBuku(admin, bukuId)
    expect(dataOf(after.body).jumlah_total).toBe(1)
    expect(dataOf(after.body).jumlah_tersedia).toBe(1)
  })

  test.skipIf(skipLibDb)('mahasiswa menandai hilang -> 403', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const bukuId = await buatBuku(admin, { jumlah_total: 1 })
    const borrowed = await pinjam(mhs2, bukuId)
    expect(borrowed.status).toBe(201)
    const loanId = String(dataOf(borrowed.body).id)
    const { status, body } = await reqJson(
      `/api/v1/perpustakaan/pinjaman/${loanId}/hilang`,
      bodyInit('POST', {}, mhs2),
    )
    expect(status).toBe(403)
    expectErrorEnvelope(body, 'FORBIDDEN')
    const back = await kembalikan(mhs2, loanId)
    expect(back.status).toBe(200)
  })
})

describe('F09/F10/F11 — usulan buku', () => {
  test.skipIf(skipLibDb)('usulkan + putuskan disetujui + putuskan 2x -> 422', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const created = await reqJson(
      '/api/v1/perpustakaan/usulan',
      bodyInit('POST', { judul: 'Buku Usulan', penulis: 'Pengusul', alasan: 'Butuh untuk praktikum' }, mhs2),
    )
    expect(created.status).toBe(201)
    const usulan = dataOf(created.body)
    expect(usulan.status).toBe('diajukan')
    usulanIds.push(String(usulan.id))

    const decided = await reqJson(
      `/api/v1/perpustakaan/usulan/${usulan.id}`,
      bodyInit('PATCH', { status: 'disetujui', catatan_admin: 'Dibeli semester depan' }, admin),
    )
    expect(decided.status).toBe(200)
    expect(dataOf(decided.body).status).toBe('disetujui')
    expect(dataOf(decided.body).diputuskan_oleh).toBe(ADMIN_USER_ID)

    const again = await reqJson(
      `/api/v1/perpustakaan/usulan/${usulan.id}`,
      bodyInit('PATCH', { status: 'ditolak' }, admin),
    )
    expect(again.status).toBe(422)
    expectErrorEnvelope(again.body, 'INVALID_TRANSITION')
  })

  test.skipIf(skipLibDb)('daftar usulan: mahasiswa hanya miliknya; admin melihat semua', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const created = await reqJson(
      '/api/v1/perpustakaan/usulan',
      bodyInit('POST', { judul: 'Buku Usulan 2', penulis: 'Pengusul 2' }, mhs2),
    )
    expect(created.status).toBe(201)
    const usulanId = String(dataOf(created.body).id)
    usulanIds.push(usulanId)

    const mine = await reqJson('/api/v1/perpustakaan/usulan', { headers: { cookie: mhs2 } })
    expect(mine.status).toBe(200)
    expect(listOf(mine.body).every((u) => u.pengusul_id === MHS2_USER_ID)).toBe(true)
    expect(listOf(mine.body).some((u) => u.id === usulanId)).toBe(true)

    const all = await reqJson('/api/v1/perpustakaan/usulan', { headers: { cookie: admin } })
    expect(all.status).toBe(200)
    expect(listOf(all.body).some((u) => u.id === usulanId)).toBe(true)
  })

  test.skipIf(skipLibDb)('daftar usulan: peran non-peminjam hanya miliknya — tidak melihat usulan orang lain (defect #18)', async () => {
    // Seed punya 2 usulan milik Demo Mahasiswa (b300... + c090...).
    // Sebelum fix, pengelola/ormawa/panitia (bukan mahasiswa/dosen)
    // mendapat SEMUA usulan — halaman "Usulan buku saya" menampilkan
    // usulan Demo Mahasiswa untuk semua role.
    const pengelola = await cookieFor(PENGELOLA_USER_ID, 'pengelola_fasilitas')
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const seedIds = ['b3000000-0000-4000-8000-000000000001', 'c090542b-2d62-4d2f-90e0-bbc32a3a00f3']

    const milikPengelola = await reqJson('/api/v1/perpustakaan/usulan', { headers: { cookie: pengelola } })
    expect(milikPengelola.status).toBe(200)
    expect(listOf(milikPengelola.body).length).toBe(0)
    expect(seedIds.every((id) => !listOf(milikPengelola.body).some((u) => u.id === id))).toBe(true)

    const milikMhs = await reqJson('/api/v1/perpustakaan/usulan', { headers: { cookie: mhs } })
    expect(milikMhs.status).toBe(200)
    expect(listOf(milikMhs.body).every((u) => u.pengusul_id === MHS_USER_ID)).toBe(true)
    expect(seedIds.every((id) => listOf(milikMhs.body).some((u) => u.id === id))).toBe(true)
  })

  test.skipIf(skipLibDb)('mahasiswa memutuskan usulan -> 403', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const created = await reqJson(
      '/api/v1/perpustakaan/usulan',
      bodyInit('POST', { judul: 'Buku Usulan 3', penulis: 'Pengusul 3' }, mhs2),
    )
    expect(created.status).toBe(201)
    usulanIds.push(String(dataOf(created.body).id))
    const { status, body } = await reqJson(
      `/api/v1/perpustakaan/usulan/${dataOf(created.body).id}`,
      bodyInit('PATCH', { status: 'disetujui' }, mhs2),
    )
    expect(status).toBe(403)
    expectErrorEnvelope(body, 'FORBIDDEN')
  })
})
