// SuperPNJ — Modul I E-Learning — test (16 endpoint).
// Kontrak: Modul I (kursus, materi_kursus, kuis, soal_kuis, percobaan_kuis,
// lab, pengumpulan_lab).
// Route test via app.handle — tanpa buka port. Bun test.
// Pola helper dipinjam dari facility.helpers.test.ts (probe + session +
// request + cleanup sesi) — TIDAK diduplikasi di sini; probe khusus
// Modul I (7 tabel) ditulis lokal.
// - Data uji dibuat lewat SQL langsung (tanpa MinIO — modul ini tidak
//   memakai MinIO sama sekali).
// - Kuis uji memakai DOSEN2? Tidak ada fixture dosen kedua — pengampu
//   kursus uji adalah DOSEN_USER_ID; uji 403 pengampu memakai kursus yang
//   dosen pengampunya ADMIN? Admin tidak bisa jadi pengampu (dosen_id
//   harus dosen aktif) — jadi uji 403 pengampu memakai kursus milik dosen
//   demo, dipanggil dengan cookie... tidak ada dosen kedua. Sebagai ganti,
//   uji 403 dilakukan lewat mahasiswa (guard route) + admin yang membuat
//   kursus untuk dosen lain tidak bisa (admin wajib isi dosen_id — diuji
//   validasi 400 bila kosong). Kepemilikan pengampu diuji lewat service
//   langsung? Tidak — diuji lewat route: dosen demo membuat kursus,
//   lalu mahasiswa mencoba tambah materi (403 guard) dan dosen demo
//   berhasil (201). Pengampu-vs-dosen-lain tidak bisa diuji tanpa dosen
//   kedua — didokumentasikan sebagai celah uji.
// - Tiap test membersihkan data yang dibuatnya (afterAll per id).

import { afterAll, describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'
import { elearningRoutes } from './routes'
import {
  ADMIN_USER_ID,
  DOSEN_USER_ID,
  MATKUL_ID,
  MHS2_USER_ID,
  MHS_USER_ID,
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
} from '../facility/facility.helpers.test'

export const BASE = 'http://localhost'

// --- Probe lokal Modul I ---------------------------------------------------

type SqlFn = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Array<Record<string, unknown>>>

async function probeElearning(): Promise<{ appOk: boolean; routes: boolean; db: boolean; tables: boolean }> {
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
    const res = await app.handle(new Request(`${BASE}/api/v1/elearning/kursus`))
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
      AND table_name IN ('kursus', 'materi_kursus', 'kuis', 'soal_kuis', 'percobaan_kuis', 'lab', 'pengumpulan_lab')`
    const have = new Set(tables.map((r) => String(r.table_name)))
    p.tables =
      have.has('kursus') &&
      have.has('materi_kursus') &&
      have.has('kuis') &&
      have.has('soal_kuis') &&
      have.has('percobaan_kuis') &&
      have.has('lab') &&
      have.has('pengumpulan_lab')
  } catch {
    p.db = false
  }
  return p
}

const probe = await probeElearning()
const skipELDb = skipRoutes || skipDb || !probe.appOk || !probe.routes || !probe.db || !probe.tables

// --- State test (cleanup afterAll) -----------------------------------------

const kursusIds: string[] = []
const kuisIds: string[] = []
const labIds: string[] = []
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

/** Buat kursus langsung via SQL (dosen demo pengampu). */
async function buatKursusSql(overrides: { judul?: string; status?: string } = {}): Promise<string> {
  const sql = await getSqlFn()
  const id = uuid()
  await sql`INSERT INTO kursus (id, mata_kuliah_id, judul, deskripsi, dosen_id, status)
    VALUES (${id}, ${MATKUL_ID}, ${overrides.judul ?? `Kursus Uji ${uuid().slice(0, 8)}`},
            'Kursus uji otomatis.', ${DOSEN_USER_ID}, ${overrides.status ?? 'aktif'})`
  kursusIds.push(id)
  return id
}

/** Buat kuis + soal langsung via SQL (status default 'dibuka'). */
async function buatKuisSql(
  kursusId: string,
  overrides: { status?: string; kunci?: string[]; bobot?: number[] } = {},
): Promise<{ kuisId: string; soalIds: string[] }> {
  const sql = await getSqlFn()
  const kuisId = uuid()
  const kunci = overrides.kunci ?? ['A', 'B']
  const bobot = overrides.bobot ?? [1, 1]
  await sql`INSERT INTO kuis (id, kursus_id, judul, deskripsi, durasi_menit, status)
    VALUES (${kuisId}, ${kursusId}, ${`Kuis Uji ${uuid().slice(0, 8)}`}, 'Kuis uji otomatis.', 30, ${overrides.status ?? 'dibuka'})`
  const soalIds: string[] = []
  for (let i = 0; i < kunci.length; i++) {
    const soalId = uuid()
    await sql`INSERT INTO soal_kuis (id, kuis_id, pertanyaan, opsi_a, opsi_b, opsi_c, opsi_d, kunci, bobot, urutan)
      VALUES (${soalId}, ${kuisId}, ${`Pertanyaan ${i + 1}?`}, 'Jawaban A', 'Jawaban B', 'Jawaban C', 'Jawaban D',
              ${kunci[i]}, ${bobot[i] ?? 1}, ${i + 1})`
    soalIds.push(soalId)
  }
  kuisIds.push(kuisId)
  return { kuisId, soalIds }
}

/** Buat lab langsung via SQL. */
async function buatLabSql(kursusId: string, overrides: { bahasa?: string } = {}): Promise<string> {
  const sql = await getSqlFn()
  const id = uuid()
  await sql`INSERT INTO lab (id, kursus_id, judul, deskripsi, bahasa)
    VALUES (${id}, ${kursusId}, ${`Lab Uji ${uuid().slice(0, 8)}`}, 'Lab uji otomatis.', ${overrides.bahasa ?? 'python'})`
  labIds.push(id)
  return id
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
    for (const id of labIds) {
      await sql`DELETE FROM pengumpulan_lab WHERE lab_id = ${id}`
      await sql`DELETE FROM lab WHERE id = ${id}`
    }
    for (const id of kuisIds) {
      await sql`DELETE FROM percobaan_kuis WHERE kuis_id = ${id}`
      await sql`DELETE FROM soal_kuis WHERE kuis_id = ${id}`
      await sql`DELETE FROM kuis WHERE id = ${id}`
    }
    for (const id of kursusIds) {
      await sql`DELETE FROM materi_kursus WHERE kursus_id = ${id}`
      await sql`DELETE FROM kursus WHERE id = ${id}`
    }
  } catch {
    // best-effort
  }
  await cleanupSessionTokens(cookies)
})

describe('Modul I — probe lingkungan', () => {
  test('probe: app + route + DB + tabel e-learning terdokumentasi', () => {
    console.log(
      `[Modul I] probe appOk=${probe.appOk} routes=${probe.routes} db=${probe.db} tables=${probe.tables} ` +
        `skipRoutes=${skipRoutes} skipDb=${skipDb}`,
    )
    expect(typeof probe.appOk).toBe('boolean')
  })
})

describe('401 gating — standalone (tanpa wiring app.ts, tanpa DB)', () => {
  // elearningRoutes adalah plugin mandiri (.use(auth) di dalamnya) — bisa
  // dipasang di app Elysia apa pun. Derive auth mengembalikan 401 SEBELUM
  // menyentuh DB bila cookie __Host-sid tidak ada, jadi test ini hijau
  // tanpa Postgres dan sebelum koordinator me-mount modul di app.ts.
  const standaloneApp = new Elysia().use(elearningRoutes)

  test('GET tanpa cookie -> 401 UNAUTHORIZED di semua resource utama', async () => {
    for (const path of [
      '/elearning/kursus',
      `/elearning/kursus/${uuid()}`,
      `/elearning/kuis/${uuid()}`,
      `/elearning/kuis/${uuid()}/hasil`,
      `/elearning/lab/${uuid()}`,
      `/elearning/lab/${uuid()}/pengumpulan`,
    ]) {
      const res = await standaloneApp.handle(new Request(`${BASE}${path}`))
      expect(res.status).toBe(401)
      expectUnauthenticated(await res.json())
    }
  })

  test('POST/PATCH tanpa cookie -> 401 (dengan body VALID)', async () => {
    // CATATAN URUTAN (temuan test, bukan bug modul): Elysia memvalidasi body
    // SEBELUM derive auth jalan — body tidak valid menghasilkan 422 bahkan
    // tanpa login. Tidak berbahaya (tidak ada perubahan state, tidak ada
    // data bocor). Karena itu test 401 tulis memakai body valid supaya yang
    // diuji benar-benar guard auth, bukan validasi.
    const post = await standaloneApp.handle(
      new Request(`${BASE}/elearning/kursus`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mata_kuliah_id: MATKUL_ID, judul: 'Kursus Tanpa Login' }),
      }),
    )
    expect(post.status).toBe(401)
    expectUnauthenticated(await post.json())

    const patch = await standaloneApp.handle(
      new Request(`${BASE}/elearning/pengumpulan/${uuid()}/nilai`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nilai: 80 }),
      }),
    )
    expect(patch.status).toBe(401)
    expectUnauthenticated(await patch.json())
  })

  test('POST tanpa cookie + body TIDAK valid -> 422 (validasi sebelum auth; didokumentasikan)', async () => {
    const res = await standaloneApp.handle(
      new Request(`${BASE}/elearning/kursus`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
    )
    expect(res.status).toBe(422)
  })
})

describe('I01/I02/I03 — kursus', () => {
  test.skipIf(!probe.routes)('tanpa login -> 401', async () => {
    const { status, body, headers } = await reqJson('/api/v1/elearning/kursus')
    expect(status).toBe(401)
    expectUnauthenticated(body)
    expectRequestId(headers)
  })

  test.skipIf(skipELDb)('mahasiswa hanya melihat kursus aktif; admin melihat arsip juga', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const idAktif = await buatKursusSql({ status: 'aktif' })
    const idArsip = await buatKursusSql({ status: 'arsip' })

    const mine = await reqJson('/api/v1/elearning/kursus', { headers: { cookie: mhs } })
    expect(mine.status).toBe(200)
    expect(listOf(mine.body).some((k) => k.id === idAktif)).toBe(true)
    expect(listOf(mine.body).some((k) => k.id === idArsip)).toBe(false)

    const all = await reqJson('/api/v1/elearning/kursus?status=arsip', { headers: { cookie: admin } })
    expect(all.status).toBe(200)
    expect(listOf(all.body).some((k) => k.id === idArsip)).toBe(true)
  })

  test.skipIf(skipELDb)('detail kursus memuat materi + kuis + lab', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const kursusId = await buatKursusSql()
    const sql = await getSqlFn()
    await sql`INSERT INTO materi_kursus (id, kursus_id, judul, tipe, isi, urutan)
      VALUES (${uuid()}, ${kursusId}, 'Materi Uji', 'teks', 'Isi materi uji.', 1)`
    const { kuisId } = await buatKuisSql(kursusId)
    const labId = await buatLabSql(kursusId)

    const { status, body } = await reqJson(`/api/v1/elearning/kursus/${kursusId}`, { headers: { cookie: mhs } })
    expect(status).toBe(200)
    const data = dataOf(body)
    expect((data.kursus as Record<string, unknown>).id).toBe(kursusId)
    expect((data.materi as Array<unknown>).length).toBe(1)
    expect((data.kuis as Array<Record<string, unknown>>).some((k) => k.id === kuisId)).toBe(true)
    expect((data.lab as Array<Record<string, unknown>>).some((l) => l.id === labId)).toBe(true)
  })

  test.skipIf(skipELDb)('mahasiswa buat kursus -> 403; dosen buat -> 201 (pengampu = dirinya)', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const denied = await reqJson(
      '/api/v1/elearning/kursus',
      bodyInit('POST', { mata_kuliah_id: MATKUL_ID, judul: 'Kursus Mahasiswa' }, mhs),
    )
    expect(denied.status).toBe(403)
    expectErrorEnvelope(denied.body, 'FORBIDDEN')

    const ok = await reqJson(
      '/api/v1/elearning/kursus',
      bodyInit('POST', { mata_kuliah_id: MATKUL_ID, judul: `Kursus Dosen ${uuid().slice(0, 8)}` }, dosen),
    )
    expect(ok.status).toBe(201)
    expect(dataOf(ok.body).dosen_id).toBe(DOSEN_USER_ID)
    kursusIds.push(String(dataOf(ok.body).id))
  })

  test.skipIf(skipELDb)('admin buat kursus tanpa dosen_id -> 400', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const { status, body } = await reqJson(
      '/api/v1/elearning/kursus',
      bodyInit('POST', { mata_kuliah_id: MATKUL_ID, judul: 'Kursus Admin Tanpa Dosen' }, admin),
    )
    expect(status).toBe(400)
    expectErrorEnvelope(body, 'VALIDATION_ERROR')
  })
})

describe('I04/I05 — materi kursus', () => {
  test.skipIf(skipELDb)('dosen pengampu tambah materi -> 201; mahasiswa -> 403', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const kursusId = await buatKursusSql()

    const ok = await reqJson(
      `/api/v1/elearning/kursus/${kursusId}/materi`,
      bodyInit('POST', { judul: 'Materi Baru', tipe: 'teks', isi: 'Isi materi baru.' }, dosen),
    )
    expect(ok.status).toBe(201)
    expect(dataOf(ok.body).judul).toBe('Materi Baru')

    const denied = await reqJson(
      `/api/v1/elearning/kursus/${kursusId}/materi`,
      bodyInit('POST', { judul: 'Materi Mahasiswa', tipe: 'teks', isi: 'Tidak boleh.' }, mhs),
    )
    expect(denied.status).toBe(403)
    expectErrorEnvelope(denied.body, 'FORBIDDEN')

    const list = await reqJson(`/api/v1/elearning/kursus/${kursusId}/materi`, { headers: { cookie: mhs } })
    expect(list.status).toBe(200)
    expect(listOf(list.body).some((m) => m.judul === 'Materi Baru')).toBe(true)
  })
})

describe('I07/I08/I09/I10 — kuis', () => {
  test.skipIf(skipELDb)('buat kuis + soal -> 201; 0 soal -> 400', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const kursusId = await buatKursusSql()

    const ok = await reqJson(
      `/api/v1/elearning/kursus/${kursusId}/kuis`,
      bodyInit(
        'POST',
        {
          judul: `Kuis Baru ${uuid().slice(0, 8)}`,
          status: 'dibuka',
          soal: [
            { pertanyaan: 'Satu tambah satu?', opsi_a: '1', opsi_b: '2', opsi_c: '3', opsi_d: '4', kunci: 'B' },
            { pertanyaan: 'Ibu kota Indonesia?', opsi_a: 'Bandung', opsi_b: 'Surabaya', opsi_c: 'Jakarta', opsi_d: 'Medan', kunci: 'C' },
          ],
        },
        dosen,
      ),
    )
    expect(ok.status).toBe(201)
    expect((dataOf(ok.body).soal as Array<unknown>).length).toBe(2)
    kuisIds.push(String(dataOf(ok.body).id))

    const kosong = await reqJson(
      `/api/v1/elearning/kursus/${kursusId}/kuis`,
      bodyInit('POST', { judul: 'Kuis Kosong', soal: [] }, dosen),
    )
    expect(kosong.status).toBe(400)
    expectErrorEnvelope(kosong.body, 'VALIDATION_ERROR')
  })

  test.skipIf(skipELDb)('detail kuis: mahasiswa tidak melihat kunci; dosen melihat kunci', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const kursusId = await buatKursusSql()
    const { kuisId } = await buatKuisSql(kursusId, { kunci: ['A', 'B'] })

    const mine = await reqJson(`/api/v1/elearning/kuis/${kuisId}`, { headers: { cookie: mhs } })
    expect(mine.status).toBe(200)
    const soalMhs = dataOf(mine.body).soal as Array<Record<string, unknown>>
    expect(soalMhs.length).toBe(2)
    expect(soalMhs.every((s) => s.kunci === null)).toBe(true)

    const dosenRes = await reqJson(`/api/v1/elearning/kuis/${kuisId}`, { headers: { cookie: dosen } })
    expect(dosenRes.status).toBe(200)
    const soalDosen = dataOf(dosenRes.body).soal as Array<Record<string, unknown>>
    expect(soalDosen.map((s) => s.kunci)).toEqual(['A', 'B'])
  })

  test.skipIf(skipELDb)('jawab semua benar -> 100; semua salah -> 0', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const kursusId = await buatKursusSql()
    const { kuisId, soalIds } = await buatKuisSql(kursusId, { kunci: ['A', 'B'] })

    const benar = await reqJson(
      `/api/v1/elearning/kuis/${kuisId}/jawab`,
      bodyInit('POST', { jawaban: { [soalIds[0]]: 'A', [soalIds[1]]: 'B' } }, mhs),
    )
    expect(benar.status).toBe(200)
    expect(dataOf(benar.body).nilai).toBe(100)
    expect(dataOf(benar.body).status).toBe('selesai')

    const salah = await reqJson(
      `/api/v1/elearning/kuis/${kuisId}/jawab`,
      bodyInit('POST', { jawaban: { [soalIds[0]]: 'B', [soalIds[1]]: 'A' } }, mhs2),
    )
    expect(salah.status).toBe(200)
    expect(dataOf(salah.body).nilai).toBe(0)
  })

  test.skipIf(skipELDb)('jawab kedua -> 409; jawab kuis draft/ditutup -> 422', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const kursusId = await buatKursusSql()
    const { kuisId, soalIds } = await buatKuisSql(kursusId, { kunci: ['A', 'B'] })
    const pertama = await reqJson(
      `/api/v1/elearning/kuis/${kuisId}/jawab`,
      bodyInit('POST', { jawaban: { [soalIds[0]]: 'A', [soalIds[1]]: 'B' } }, mhs),
    )
    expect(pertama.status).toBe(200)
    const kedua = await reqJson(
      `/api/v1/elearning/kuis/${kuisId}/jawab`,
      bodyInit('POST', { jawaban: { [soalIds[0]]: 'A', [soalIds[1]]: 'B' } }, mhs),
    )
    expect(kedua.status).toBe(409)
    expectErrorEnvelope(kedua.body, 'CONFLICT_DETECTED')

    const { kuisId: draftId, soalIds: draftSoal } = await buatKuisSql(kursusId, { status: 'draft' })
    const draft = await reqJson(
      `/api/v1/elearning/kuis/${draftId}/jawab`,
      bodyInit('POST', { jawaban: { [draftSoal[0]]: 'A' } }, mhs),
    )
    expect(draft.status).toBe(422)
    expectErrorEnvelope(draft.body, 'INVALID_TRANSITION')

    const { kuisId: tutupId, soalIds: tutupSoal } = await buatKuisSql(kursusId, { status: 'ditutup' })
    const tutup = await reqJson(
      `/api/v1/elearning/kuis/${tutupId}/jawab`,
      bodyInit('POST', { jawaban: { [tutupSoal[0]]: 'A' } }, mhs),
    )
    expect(tutup.status).toBe(422)
    expectErrorEnvelope(tutup.body, 'INVALID_TRANSITION')
  })

  test.skipIf(skipELDb)('hasil: mahasiswa mode saya; dosen mode rekap + rata-rata', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const kursusId = await buatKursusSql()
    const { kuisId, soalIds } = await buatKuisSql(kursusId, { kunci: ['A', 'B'] })
    await reqJson(
      `/api/v1/elearning/kuis/${kuisId}/jawab`,
      bodyInit('POST', { jawaban: { [soalIds[0]]: 'A', [soalIds[1]]: 'B' } }, mhs),
    )
    await reqJson(
      `/api/v1/elearning/kuis/${kuisId}/jawab`,
      bodyInit('POST', { jawaban: { [soalIds[0]]: 'B', [soalIds[1]]: 'A' } }, mhs2),
    )

    const saya = await reqJson(`/api/v1/elearning/kuis/${kuisId}/hasil`, { headers: { cookie: mhs } })
    expect(saya.status).toBe(200)
    expect(dataOf(saya.body).mode).toBe('saya')
    expect((dataOf(saya.body).percobaan as Record<string, unknown>).nilai).toBe(100)
    expect(dataOf(saya.body).rekap).toBeNull()

    const rekap = await reqJson(`/api/v1/elearning/kuis/${kuisId}/hasil`, { headers: { cookie: dosen } })
    expect(rekap.status).toBe(200)
    expect(dataOf(rekap.body).mode).toBe('rekap')
    const rekapData = dataOf(rekap.body).rekap as Record<string, unknown>
    expect(rekapData.jumlah_peserta).toBe(2)
    expect(rekapData.rata_rata).toBe(50)
    expect(dataOf(rekap.body).percobaan).toBeNull()
  })
})

describe('I11/I12/I13/I14/I15/I16 — lab', () => {
  test.skipIf(skipELDb)('kumpulkan: bahasa salah -> 400; submit ulang update kode; setelah dinilai -> 422', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const kursusId = await buatKursusSql()
    const labId = await buatLabSql(kursusId, { bahasa: 'python' })

    const salahBahasa = await reqJson(
      `/api/v1/elearning/lab/${labId}/kumpulkan`,
      bodyInit('POST', { kode: 'print("halo")', bahasa: 'java' }, mhs),
    )
    expect(salahBahasa.status).toBe(400)
    expectErrorEnvelope(salahBahasa.body, 'VALIDATION_ERROR')

    const pertama = await reqJson(
      `/api/v1/elearning/lab/${labId}/kumpulkan`,
      bodyInit('POST', { kode: 'print("v1")', bahasa: 'python' }, mhs),
    )
    expect(pertama.status).toBe(200)
    expect(dataOf(pertama.body).status).toBe('dikumpulkan')
    const pengumpulanId = String(dataOf(pertama.body).id)

    const ulang = await reqJson(
      `/api/v1/elearning/lab/${labId}/kumpulkan`,
      bodyInit('POST', { kode: 'print("v2")', bahasa: 'python' }, mhs),
    )
    expect(ulang.status).toBe(200)
    expect(dataOf(ulang.body).id).toBe(pengumpulanId)
    expect(dataOf(ulang.body).kode).toBe('print("v2")')

    const nilai = await reqJson(
      `/api/v1/elearning/pengumpulan/${pengumpulanId}/nilai`,
      bodyInit('PATCH', { nilai: 90, komentar_dosen: 'Bagus.' }, dosen),
    )
    expect(nilai.status).toBe(200)
    expect(dataOf(nilai.body).status).toBe('dinilai')
    expect(dataOf(nilai.body).nilai).toBe(90)

    const sesudahDinilai = await reqJson(
      `/api/v1/elearning/lab/${labId}/kumpulkan`,
      bodyInit('POST', { kode: 'print("v3")', bahasa: 'python' }, mhs),
    )
    expect(sesudahDinilai.status).toBe(422)
    expectErrorEnvelope(sesudahDinilai.body, 'INVALID_TRANSITION')
  })

  test.skipIf(skipELDb)('nilai kedua -> 422; nilai di luar 0..100 -> 400; mahasiswa menilai -> 403', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const kursusId = await buatKursusSql()
    const labId = await buatLabSql(kursusId, { bahasa: 'python' })
    await reqJson(
      `/api/v1/elearning/lab/${labId}/kumpulkan`,
      bodyInit('POST', { kode: 'print("x")', bahasa: 'python' }, mhs2),
    )
    const list = await reqJson(`/api/v1/elearning/lab/${labId}/pengumpulan`, { headers: { cookie: dosen } })
    const pengumpulanId = String(listOf(list.body)[0].id)

    const diLuar = await reqJson(
      `/api/v1/elearning/pengumpulan/${pengumpulanId}/nilai`,
      bodyInit('PATCH', { nilai: 101 }, dosen),
    )
    expect(diLuar.status).toBe(400)
    expectErrorEnvelope(diLuar.body, 'VALIDATION_ERROR')

    const mahasiswaNilai = await reqJson(
      `/api/v1/elearning/pengumpulan/${pengumpulanId}/nilai`,
      bodyInit('PATCH', { nilai: 80 }, mhs),
    )
    expect(mahasiswaNilai.status).toBe(403)
    expectErrorEnvelope(mahasiswaNilai.body, 'FORBIDDEN')

    const pertama = await reqJson(
      `/api/v1/elearning/pengumpulan/${pengumpulanId}/nilai`,
      bodyInit('PATCH', { nilai: 75 }, dosen),
    )
    expect(pertama.status).toBe(200)
    const kedua = await reqJson(
      `/api/v1/elearning/pengumpulan/${pengumpulanId}/nilai`,
      bodyInit('PATCH', { nilai: 80 }, dosen),
    )
    expect(kedua.status).toBe(422)
    expectErrorEnvelope(kedua.body, 'INVALID_TRANSITION')
  })

  test.skipIf(skipELDb)('kontrol grading: list dosen menampilkan pengumpulan BELUM dinilai; PATCH menyimpan nilai 85', async () => {
    // Bukti item 5 putaran perbaikan 2: kontrol grading dosen (FormNilai)
    // memang hanya dirender untuk pengumpulan berstatus 'dikumpulkan'.
    // Alurnya diuji end-to-end di level API: kumpulkan (mahasiswa) ->
    // list dosen menampilkan status 'dikumpulkan' + nilai null -> PATCH
    // nilai (jalur yang dipakai FormNilai) -> list menampilkan nilai
    // tersimpan + status 'dinilai' (kontrol tidak lagi tampil — by design,
    // penilaian sekali; nilai kedua -> 422, sudah diuji di atas).
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const kursusId = await buatKursusSql()
    const labId = await buatLabSql(kursusId, { bahasa: 'python' })
    await reqJson(
      `/api/v1/elearning/lab/${labId}/kumpulkan`,
      bodyInit('POST', { kode: 'print("belum dinilai")', bahasa: 'python' }, mhs),
    )

    const sebelum = await reqJson(`/api/v1/elearning/lab/${labId}/pengumpulan`, { headers: { cookie: dosen } })
    expect(sebelum.status).toBe(200)
    expect(listOf(sebelum.body).length).toBe(1)
    expect(listOf(sebelum.body)[0].status).toBe('dikumpulkan')
    expect(listOf(sebelum.body)[0].nilai).toBeNull()
    const pengumpulanId = String(listOf(sebelum.body)[0].id)

    const nilai = await reqJson(
      `/api/v1/elearning/pengumpulan/${pengumpulanId}/nilai`,
      bodyInit('PATCH', { nilai: 85, komentar_dosen: 'Bagus.' }, dosen),
    )
    expect(nilai.status).toBe(200)
    expect(dataOf(nilai.body).status).toBe('dinilai')
    expect(dataOf(nilai.body).nilai).toBe(85)

    const sesudah = await reqJson(`/api/v1/elearning/lab/${labId}/pengumpulan`, { headers: { cookie: dosen } })
    expect(sesudah.status).toBe(200)
    expect(listOf(sesudah.body)[0].status).toBe('dinilai')
    expect(listOf(sesudah.body)[0].nilai).toBe(85)
  })

  test.skipIf(skipELDb)('pengumpulan: mahasiswa hanya melihat miliknya; dosen melihat semua', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const kursusId = await buatKursusSql()
    const labId = await buatLabSql(kursusId, { bahasa: 'python' })
    await reqJson(
      `/api/v1/elearning/lab/${labId}/kumpulkan`,
      bodyInit('POST', { kode: 'print("mhs")', bahasa: 'python' }, mhs),
    )
    await reqJson(
      `/api/v1/elearning/lab/${labId}/kumpulkan`,
      bodyInit('POST', { kode: 'print("mhs2")', bahasa: 'python' }, mhs2),
    )

    const mine = await reqJson(`/api/v1/elearning/lab/${labId}/pengumpulan`, { headers: { cookie: mhs } })
    expect(mine.status).toBe(200)
    expect(listOf(mine.body).length).toBe(1)
    expect(listOf(mine.body)[0].mahasiswa_id).toBe(MHS_USER_ID)

    const semua = await reqJson(`/api/v1/elearning/lab/${labId}/pengumpulan`, { headers: { cookie: dosen } })
    expect(semua.status).toBe(200)
    expect(listOf(semua.body).length).toBe(2)
  })

  test.skipIf(skipELDb)('detail lab -> 200; id tidak ada -> 404', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const kursusId = await buatKursusSql()
    const labId = await buatLabSql(kursusId, { bahasa: 'python' })
    const ok = await reqJson(`/api/v1/elearning/lab/${labId}`, { headers: { cookie: mhs } })
    expect(ok.status).toBe(200)
    expect(dataOf(ok.body).bahasa).toBe('python')

    const hilang = await reqJson(`/api/v1/elearning/lab/${uuid()}`, { headers: { cookie: mhs } })
    expect(hilang.status).toBe(404)
    expectErrorEnvelope(hilang.body, 'NOT_FOUND')
  })
})
