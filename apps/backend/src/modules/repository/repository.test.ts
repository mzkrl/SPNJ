// SuperPNJ — Modul H Repository — test (6 endpoint).
// Kontrak: Modul H (karya_ilmiah).
// Route test via app.handle — tanpa buka port. Bun test.
// Pola helper dipinjam dari facility.helpers.test.ts (probe + session +
// request + cleanup sesi) — TIDAK diduplikasi di sini; probe khusus
// Modul H (tabel karya_ilmiah) ditulis lokal.
// - Test unggah memakai MHS2 (fixture mahasiswa 2) — BUKAN demo mahasiswa:
//   demo mahasiswa sudah punya karya seed (1 diajukan SuperPNJ).
// - Karya uji dibuat lewat SQL langsung (tanpa MinIO) kecuali test unggah
//   yang memang menguji alur multipart + MinIO.
// - Tiap test membersihkan karya yang dibuatnya (afterAll per id + hapus
//   objek MinIO `repository/<id>.pdf` bila ada).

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
  type ReqResult,
} from '../facility/facility.helpers.test'

export const BASE = 'http://localhost'

// --- Probe lokal Modul H ---------------------------------------------------

type SqlFn = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Array<Record<string, unknown>>>

async function probeRepository(): Promise<{ appOk: boolean; routes: boolean; db: boolean; tables: boolean }> {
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
    const res = await app.handle(new Request(`${BASE}/api/v1/repository/karya`))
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
      AND table_name IN ('karya_ilmiah')`
    const have = new Set(tables.map((r) => String(r.table_name)))
    p.tables = have.has('karya_ilmiah')
  } catch {
    p.db = false
  }
  return p
}

const probe = await probeRepository()
const skipRepoDb = skipRoutes || skipDb || !probe.appOk || !probe.routes || !probe.db || !probe.tables

// --- State test (cleanup afterAll) -----------------------------------------

const karyaIds: string[] = []
const cookies: string[] = []

async function cookieFor(userId: string, role: 'mahasiswa' | 'dosen' | 'admin_jurusan' | 'super_admin'): Promise<string> {
  const c = await sessionCookie(userId, role)
  cookies.push(c)
  return c
}

async function getSqlFn(): Promise<SqlFn> {
  const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
  return getSql() as unknown as SqlFn
}

/** Buat karya langsung via SQL (tanpa MinIO) — untuk uji katalog/detail/kurasi/unduh. */
async function buatKaryaSql(overrides: {
  penulisId?: string
  pembimbingId?: string | null
  judul?: string
  prodi?: string
  tahun?: number
  jenis?: string
  status?: string
  fileKey?: string | null
  fileNama?: string | null
} = {}): Promise<string> {
  const sql = await getSqlFn()
  const id = uuid()
  const judul = overrides.judul ?? `Karya Uji ${uuid().slice(0, 8)}`
  await sql`INSERT INTO karya_ilmiah (id, judul, penulis_id, pembimbing_id, prodi, tahun, jenis, abstrak, kata_kunci, file_key, file_nama, status)
    VALUES (${id}, ${judul}, ${overrides.penulisId ?? MHS2_USER_ID}, ${overrides.pembimbingId ?? DOSEN_USER_ID},
            ${overrides.prodi ?? 'Teknik Informatika'}, ${overrides.tahun ?? 2025}, ${overrides.jenis ?? 'tugas_akhir'},
            'Abstrak karya uji.', 'uji, repository', ${overrides.fileKey ?? null}, ${overrides.fileNama ?? null},
            ${overrides.status ?? 'dipublikasikan'})`
  karyaIds.push(id)
  return id
}

const PDF_MINIMAL = new File(['%PDF-1.4\n1 0 obj\n<<>>\nendobj\n'], 'karya.pdf', { type: 'application/pdf' })
const BUKAN_PDF = new File(['halo, ini teks biasa'], 'catatan.txt', { type: 'text/plain' })

async function uploadKaryaForm(
  cookie: string,
  fields: Record<string, string>,
  file?: File,
): Promise<ReqResult> {
  const form = new FormData()
  for (const [k, v] of Object.entries(fields)) form.append(k, v)
  if (file) form.append('file', file)
  const res = await req('/api/v1/repository/karya', { method: 'POST', headers: { cookie }, body: form })
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  return { status: res.status, body, headers: res.headers }
}

function karyaFields(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    judul: `Karya Unggah ${uuid().slice(0, 8)}`,
    prodi: 'Teknik Informatika',
    tahun: '2025',
    jenis: 'tugas_akhir',
    abstrak: 'Abstrak karya yang diunggah lewat form multipart.',
    ...overrides,
  }
}

async function kurasi(cookie: string, id: string, status: string): Promise<ReqResult> {
  return reqJson(
    `/api/v1/repository/karya/${id}/kurasi`,
    bodyInit('PATCH', { status }, cookie),
  )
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
    for (const id of karyaIds) {
      await sql`DELETE FROM karya_ilmiah WHERE id = ${id}`
    }
  } catch {
    // best-effort
  }
  try {
    const { deleteObject, PRIVATE_BUCKET } = (await import('../../core/upload')) as typeof import('../../core/upload')
    for (const id of karyaIds) {
      await deleteObject(PRIVATE_BUCKET, `repository/${id}.pdf`).catch(() => {})
    }
  } catch {
    // best-effort — objek uji di MinIO tidak mengganggu demo
  }
  await cleanupSessionTokens(cookies)
})

describe('Modul H — probe lingkungan', () => {
  test('probe: app + route + DB + tabel repository terdokumentasi', () => {
    console.log(
      `[Modul H] probe appOk=${probe.appOk} routes=${probe.routes} db=${probe.db} tables=${probe.tables} ` +
        `skipRoutes=${skipRoutes} skipDb=${skipDb}`,
    )
    expect(typeof probe.appOk).toBe('boolean')
  })
})

describe('H01 — katalog karya', () => {
  // Gate khusus 401: butuh route repository ter-mount (bukan skipRoutes
  // facility — route fasilitas sudah ada sementara repository belum
  // di-mount; tanpa route, responsnya 404, bukan 401).
  test.skipIf(!probe.routes)('tanpa login -> 401', async () => {
    const { status, body, headers } = await reqJson('/api/v1/repository/karya')
    expect(status).toBe(401)
    expectUnauthenticated(body)
    expectRequestId(headers)
  })

  test.skipIf(skipRepoDb)('katalog publik default hanya dipublikasikan — untuk admin juga (defect #13)', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const judulPub = `Karya Publik ${uuid().slice(0, 8)}`
    const judulDiajukan = `Karya Diajukan ${uuid().slice(0, 8)}`
    const idPub = await buatKaryaSql({ judul: judulPub, status: 'dipublikasikan' })
    const idDiajukan = await buatKaryaSql({ judul: judulDiajukan, status: 'diajukan' })

    const mine = await reqJson('/api/v1/repository/karya', { headers: { cookie: mhs } })
    expect(mine.status).toBe(200)
    const items = listOf(mine.body)
    expect(items.some((k) => k.id === idPub)).toBe(true)
    expect(items.some((k) => k.id === idDiajukan)).toBe(false)
    expect(items.every((k) => k.status === 'dipublikasikan')).toBe(true)

    // Admin TANPA filter eksplisit juga hanya melihat yang dipublikasikan
    // (sebelum fix: admin melihat semua status di katalog publik).
    const all = await reqJson('/api/v1/repository/karya', { headers: { cookie: admin } })
    expect(all.status).toBe(200)
    expect(listOf(all.body).some((k) => k.id === idPub)).toBe(true)
    expect(listOf(all.body).some((k) => k.id === idDiajukan)).toBe(false)
    expect(listOf(all.body).every((k) => k.status === 'dipublikasikan')).toBe(true)

    // Filter status dari mahasiswa diabaikan — tetap hanya dipublikasikan.
    const filtered = await reqJson('/api/v1/repository/karya?status=diajukan', { headers: { cookie: mhs } })
    expect(filtered.status).toBe(200)
    expect(listOf(filtered.body).every((k) => k.status === 'dipublikasikan')).toBe(true)

    // Admin boleh memfilter status secara eksplisit (antrean kurasi).
    const adminFiltered = await reqJson('/api/v1/repository/karya?status=diajukan', { headers: { cookie: admin } })
    expect(adminFiltered.status).toBe(200)
    expect(listOf(adminFiltered.body).every((k) => k.status === 'diajukan')).toBe(true)
    expect(listOf(adminFiltered.body).some((k) => k.id === idDiajukan)).toBe(true)
  })

  test.skipIf(skipRepoDb)('milik_saya=true: hanya karya pemanggil, semua status (setara H02)', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const idSayaDiajukan = await buatKaryaSql({ penulisId: MHS2_USER_ID, status: 'diajukan' })
    const idSayaDitolak = await buatKaryaSql({ penulisId: MHS2_USER_ID, status: 'ditolak' })
    const idOrang = await buatKaryaSql({ penulisId: MHS_USER_ID, status: 'dipublikasikan' })

    const saya = await reqJson('/api/v1/repository/karya?milik_saya=true', { headers: { cookie: mhs2 } })
    expect(saya.status).toBe(200)
    const items = listOf(saya.body)
    expect(items.some((k) => k.id === idSayaDiajukan)).toBe(true)
    expect(items.some((k) => k.id === idSayaDitolak)).toBe(true)
    expect(items.some((k) => k.id === idOrang)).toBe(false)
    expect(items.every((k) => k.penulis_id === MHS2_USER_ID)).toBe(true)

    // ...dan sebaliknya untuk mahasiswa lain.
    const orang = await reqJson('/api/v1/repository/karya?milik_saya=true', { headers: { cookie: mhs } })
    expect(orang.status).toBe(200)
    expect(listOf(orang.body).some((k) => k.id === idSayaDiajukan)).toBe(false)
    expect(listOf(orang.body).some((k) => k.id === idOrang)).toBe(true)

    // milik_saya + filter status eksplisit mempersempit karya sendiri.
    const sayaDiajukan = await reqJson('/api/v1/repository/karya?milik_saya=true&status=diajukan', {
      headers: { cookie: mhs2 },
    })
    expect(sayaDiajukan.status).toBe(200)
    expect(listOf(sayaDiajukan.body).every((k) => k.status === 'diajukan')).toBe(true)
    expect(listOf(sayaDiajukan.body).some((k) => k.id === idSayaDiajukan)).toBe(true)
    expect(listOf(sayaDiajukan.body).some((k) => k.id === idSayaDitolak)).toBe(false)
  })

  test.skipIf(skipRepoDb)('cari q + filter jenis/prodi/tahun', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const judulUnik = `Jaringan Nirkabel Kampus ${uuid().slice(0, 8)}`
    await buatKaryaSql({ judul: judulUnik, jenis: 'jurnal', prodi: 'Teknik Elektro', tahun: 2024 })

    const cari = await reqJson(`/api/v1/repository/karya?q=${encodeURIComponent(judulUnik.slice(0, 18))}`, {
      headers: { cookie: mhs },
    })
    expect(cari.status).toBe(200)
    expect(listOf(cari.body).some((k) => k.judul === judulUnik)).toBe(true)

    const jenis = await reqJson('/api/v1/repository/karya?jenis=jurnal', { headers: { cookie: mhs } })
    expect(jenis.status).toBe(200)
    expect(listOf(jenis.body).every((k) => k.jenis === 'jurnal')).toBe(true)

    const prodi = await reqJson('/api/v1/repository/karya?prodi=Teknik%20Elektro', { headers: { cookie: mhs } })
    expect(prodi.status).toBe(200)
    expect(listOf(prodi.body).every((k) => k.prodi === 'Teknik Elektro')).toBe(true)

    const tahun = await reqJson('/api/v1/repository/karya?tahun=2024', { headers: { cookie: mhs } })
    expect(tahun.status).toBe(200)
    expect(listOf(tahun.body).every((k) => k.tahun === 2024)).toBe(true)
  })
})

describe('H02/H03 — karya saya + detail', () => {
  test.skipIf(skipRepoDb)('karya saya: hanya milik sendiri, semua status', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const idSaya = await buatKaryaSql({ penulisId: MHS2_USER_ID, status: 'diajukan' })
    const idOrang = await buatKaryaSql({ penulisId: MHS_USER_ID, status: 'dipublikasikan' })
    const { status, body } = await reqJson('/api/v1/repository/karya/saya', { headers: { cookie: mhs2 } })
    expect(status).toBe(200)
    const items = listOf(body)
    expect(items.some((k) => k.id === idSaya)).toBe(true)
    expect(items.some((k) => k.id === idOrang)).toBe(false)
    expect(items.every((k) => k.penulis_id === MHS2_USER_ID)).toBe(true)
  })

  test.skipIf(skipRepoDb)('detail diajukan: pemilik + pembimbing + admin boleh, mahasiswa lain -> 404', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const id = await buatKaryaSql({ penulisId: MHS2_USER_ID, pembimbingId: DOSEN_USER_ID, status: 'diajukan' })

    const owner = await reqJson(`/api/v1/repository/karya/${id}`, { headers: { cookie: mhs2 } })
    expect(owner.status).toBe(200)
    expect(dataOf(owner.body).id).toBe(id)

    const advisor = await reqJson(`/api/v1/repository/karya/${id}`, { headers: { cookie: dosen } })
    expect(advisor.status).toBe(200)

    const adminRes = await reqJson(`/api/v1/repository/karya/${id}`, { headers: { cookie: admin } })
    expect(adminRes.status).toBe(200)

    const other = await reqJson(`/api/v1/repository/karya/${id}`, { headers: { cookie: mhs } })
    expect(other.status).toBe(404)
    expectErrorEnvelope(other.body, 'NOT_FOUND')
  })

  test.skipIf(skipRepoDb)('detail id tidak ada -> 404', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { status, body } = await reqJson(`/api/v1/repository/karya/${uuid()}`, { headers: { cookie: mhs } })
    expect(status).toBe(404)
    expectErrorEnvelope(body, 'NOT_FOUND')
  })
})

describe('H04 — unggah karya', () => {
  test.skipIf(skipRepoDb)('unggah PDF sukses: 201, status diajukan, ada_file true', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const { status, body } = await uploadKaryaForm(mhs2, karyaFields(), PDF_MINIMAL)
    expect(status).toBe(201)
    const data = dataOf(body)
    expect(data.status).toBe('diajukan')
    expect(data.ada_file).toBe(true)
    expect(data.file_nama).toBe('karya.pdf')
    expect(data.penulis_id).toBe(MHS2_USER_ID)
    expect(data.unduhan).toBe(0)
    karyaIds.push(String(data.id))
  })

  test.skipIf(skipRepoDb)('unggah tanpa file -> 400', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const { status, body } = await reqJson(
      '/api/v1/repository/karya',
      bodyInit('POST', karyaFields(), mhs2),
    )
    expect(status).toBe(400)
    expectErrorEnvelope(body, 'VALIDATION_ERROR')
  })

  test.skipIf(skipRepoDb)('unggah file bukan PDF -> 415', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const { status, body } = await uploadKaryaForm(mhs2, karyaFields(), BUKAN_PDF)
    expect(status).toBe(415)
    expectErrorEnvelope(body, 'VALIDATION_ERROR')
  })

  test.skipIf(skipRepoDb)('unggah file > 2 MB -> 413', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'besar.pdf', { type: 'application/pdf' })
    const { status, body } = await uploadKaryaForm(mhs2, karyaFields(), big)
    expect(status).toBe(413)
    expectErrorEnvelope(body, 'VALIDATION_ERROR')
  })

  test.skipIf(skipRepoDb)('dosen boleh mengunggah; admin mengunggah -> 403', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const ok = await uploadKaryaForm(dosen, karyaFields({ judul: `Karya Dosen ${uuid().slice(0, 8)}` }), PDF_MINIMAL)
    expect(ok.status).toBe(201)
    karyaIds.push(String(dataOf(ok.body).id))

    const denied = await uploadKaryaForm(admin, karyaFields(), PDF_MINIMAL)
    expect(denied.status).toBe(403)
    expectErrorEnvelope(denied.body, 'FORBIDDEN')
  })

  test.skipIf(skipRepoDb)('pembimbing bukan dosen -> 400', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const { status, body } = await uploadKaryaForm(
      mhs2,
      karyaFields({ pembimbing_id: MHS_USER_ID }),
      PDF_MINIMAL,
    )
    expect(status).toBe(400)
    expectErrorEnvelope(body, 'VALIDATION_ERROR')
  })
})

describe('H05 — unduh karya', () => {
  test.skipIf(skipRepoDb)('unduh sukses: 200 + unduh_url, unduhan naik 0 -> 1', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const id = await buatKaryaSql({
      penulisId: MHS2_USER_ID,
      status: 'dipublikasikan',
      fileKey: 'repository/contoh-unduh.pdf',
      fileNama: 'contoh.pdf',
    })
    const first = await reqJson(`/api/v1/repository/karya/${id}/unduh`, { headers: { cookie: mhs } })
    expect(first.status).toBe(200)
    const data = dataOf(first.body)
    expect(typeof data.unduh_url).toBe('string')
    expect((data.unduh_url as string).includes('repository/contoh-unduh.pdf')).toBe(true)
    expect(data.file_nama).toBe('contoh.pdf')
    expect(data.expires_in).toBe(300)

    const detail = await reqJson(`/api/v1/repository/karya/${id}`, { headers: { cookie: mhs } })
    expect(dataOf(detail.body).unduhan).toBe(1)
  })

  test.skipIf(skipRepoDb)('unduh karya dipublikasikan tanpa file -> 404', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const id = await buatKaryaSql({ penulisId: MHS2_USER_ID, status: 'dipublikasikan', fileKey: null, fileNama: null })
    const { status, body } = await reqJson(`/api/v1/repository/karya/${id}/unduh`, { headers: { cookie: mhs } })
    expect(status).toBe(404)
    expectErrorEnvelope(body, 'NOT_FOUND')
  })

  test.skipIf(skipRepoDb)('unduh karya diajukan oleh mahasiswa lain -> 404', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const id = await buatKaryaSql({
      penulisId: MHS2_USER_ID,
      status: 'diajukan',
      fileKey: 'repository/contoh-unduh.pdf',
      fileNama: 'contoh.pdf',
    })
    const { status, body } = await reqJson(`/api/v1/repository/karya/${id}/unduh`, { headers: { cookie: mhs } })
    expect(status).toBe(404)
    expectErrorEnvelope(body, 'NOT_FOUND')
  })
})

describe('H06 — kurasi karya', () => {
  test.skipIf(skipRepoDb)('alur penuh: diajukan -> disetujui -> dipublikasikan', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const id = await buatKaryaSql({ penulisId: MHS2_USER_ID, status: 'diajukan' })

    const setuju = await kurasi(admin, id, 'disetujui')
    expect(setuju.status).toBe(200)
    expect(dataOf(setuju.body).status).toBe('disetujui')

    const publikasi = await kurasi(admin, id, 'dipublikasikan')
    expect(publikasi.status).toBe(200)
    expect(dataOf(publikasi.body).status).toBe('dipublikasikan')
  })

  test.skipIf(skipRepoDb)('diajukan -> dipublikasikan langsung -> 422; diajukan -> ditolak -> 422 sesudahnya', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const idLangsung = await buatKaryaSql({ penulisId: MHS2_USER_ID, status: 'diajukan' })
    const langsung = await kurasi(admin, idLangsung, 'dipublikasikan')
    expect(langsung.status).toBe(422)
    expectErrorEnvelope(langsung.body, 'INVALID_TRANSITION')

    const idTolak = await buatKaryaSql({ penulisId: MHS2_USER_ID, status: 'diajukan' })
    const tolak = await kurasi(admin, idTolak, 'ditolak')
    expect(tolak.status).toBe(200)
    expect(dataOf(tolak.body).status).toBe('ditolak')
    const lagi = await kurasi(admin, idTolak, 'disetujui')
    expect(lagi.status).toBe(422)
    expectErrorEnvelope(lagi.body, 'INVALID_TRANSITION')
  })

  test.skipIf(skipRepoDb)('putusan kedua -> 422; mahasiswa mengkurasi -> 403', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const id = await buatKaryaSql({ penulisId: MHS2_USER_ID, status: 'diajukan' })
    const first = await kurasi(admin, id, 'disetujui')
    expect(first.status).toBe(200)
    const second = await kurasi(admin, id, 'ditolak')
    expect(second.status).toBe(422)
    expectErrorEnvelope(second.body, 'INVALID_TRANSITION')

    const idBaru = await buatKaryaSql({ penulisId: MHS2_USER_ID, status: 'diajukan' })
    const denied = await kurasi(mhs2, idBaru, 'disetujui')
    expect(denied.status).toBe(403)
    expectErrorEnvelope(denied.body, 'FORBIDDEN')
  })
})
