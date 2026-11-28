// SuperPNJ — Modul G Academia — test walkthrough 28 Nov 2026.
// Defect yang ditutup file ini (organic-walkthrough-28-nov.md):
//   - dosen D6 / admin D3 / petugas D14: "Simpan nilai" + "Lihat rekap"
//     minta UUID mentah padahal form/placeholder memakai NAMA
//     ("Algoritma & Pemrograman") -> error mentah "must match format uuid".
//   - ormawa 9 / fasilitas D4 / panitia D4: /akademia/nilai KOSONG untuk
//     semua role non-mahasiswa.
// Route test via app.handle — tanpa buka port. Bun test.
// Pola helper dipinjam dari facility.helpers.test.ts (probe + session +
// request + cleanup sesi).
//
// ISOLASI DATA (penting — bun test jalan paralel antar file): test tulis di
// sini TIDAK BOLEH menyentuh nilai MHS2 / Demo Mahasiswa — academia.test.ts
// mengunci IPK MHS2 (3.50, 2 baris) dan seed mengunci IPK demo (3.63).
// Karena itu input-nilai sukses memakai MAHASISWA UJI SENDIRI (dibuat di
// beforeAll, dihapus di afterAll); uji 400 (tidak ketemu / ambigu) hanya
// membaca (resolve gagal sebelum ada tulisan).

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  ADMIN_USER_ID,
  DOSEN_USER_ID,
  KELAS_ID,
  MATKUL_ID,
  MHS2_USER_ID,
  MHS_USER_ID,
  SUPERADMIN_USER_ID,
  bodyInit,
  cleanupSessionTokens,
  expectErrorEnvelope,
  reqJson,
  sessionCookie,
  skipDb,
  uuid,
} from '../facility/facility.helpers.test'

export const BASE = 'http://localhost'

// ID user demo dari db/seed.sql (tidak ada di facility.helpers.test.ts).
const ORMAWA_USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' // Demo Pengurus Ormawa
const PANITIA_USER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' // Demo Panitia Event
// TI102 Algoritma & Pemrograman (db/seed.sql).
const ALGORITMA_ID = 'b5010000-0000-4000-8000-000000000001'
// Semester uji — bebas bentrok dengan academia.test.ts (2026/2027-*) + seed.
const SEMESTER_UJI = '2027/2028-ganjil'
// Kelas Demo Mahasiswa (Rani) di TEST-DB: scripts/test-fixtures.ts
// MEMINDAHKANNYA TI-1A -> TI-3A (UPDATE kelas_id, hanya test-DB —
// kontrak test akademik menyebut kelas Rani "TI-3A"). Seed demo (DB
// superpnj / live) tetap TI-1A — jangan samakan keduanya.
const KELAS_TI3A = 'b2b2b2b2-b2b2-42b2-82b2-b2b2b2b2b2b2'

const cookies: string[] = []

async function cookieFor(
  userId: string,
  role: 'mahasiswa' | 'dosen' | 'admin_jurusan' | 'pengelola_fasilitas' | 'pengurus_ormawa' | 'panitia_event' | 'super_admin',
): Promise<string> {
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

function metaOf(body: unknown): Record<string, unknown> {
  return ((body as { meta?: Record<string, unknown> } | null)?.meta ?? {}) as Record<string, unknown>
}

function errMessage(body: unknown): string {
  // Envelope error OpenAPI §1.4: { error: { code, message }, request_id }.
  return String((body as { error?: { message?: string } } | null)?.error?.message ?? '')
}

// --- Mahasiswa uji sendiri (nama TIDAK mengandung kata 'Mahasiswa' supaya
// uji ambigu 'Mahasiswa' tetap hanya Demo + Fixture 2) -----------------------
const UJI_USER_ID = uuid()
const UJI_NAMA = 'Zz Walkthrough Dua Delapan'

type SqlFn = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Array<Record<string, unknown>>>

async function getSqlFn(): Promise<SqlFn> {
  const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
  return getSql() as unknown as SqlFn
}

beforeAll(async () => {
  if (skipDb) return
  const sql = await getSqlFn()
  await sql`INSERT INTO users (id, nama, email, password_hash, role_aktif)
    VALUES (${UJI_USER_ID}, ${UJI_NAMA}, ${`walkthrough28-${UJI_USER_ID}@demo.pnj.ac.id`}, 'TEST-FIXTURE-NO-LOGIN', 'mahasiswa')
    ON CONFLICT (email) DO NOTHING`
  await sql`INSERT INTO pengguna_peran (user_id, role, aktif)
    VALUES (${UJI_USER_ID}, 'mahasiswa', TRUE) ON CONFLICT DO NOTHING`
  await sql`INSERT INTO mahasiswa (user_id, nim, prodi, kelas_id, angkatan)
    VALUES (${UJI_USER_ID}, '23990001', 'Teknik Informatika', '55555555-5555-4555-8555-555555555555', 2026)
    ON CONFLICT (nim) DO NOTHING`
})

afterAll(async () => {
  try {
    const sql = await getSqlFn()
    await sql`DELETE FROM nilai WHERE mahasiswa_id = ${UJI_USER_ID} AND semester = ${SEMESTER_UJI}`
    await sql`DELETE FROM mahasiswa WHERE user_id = ${UJI_USER_ID}`
    await sql`DELETE FROM pengguna_peran WHERE user_id = ${UJI_USER_ID}`
    await sql`DELETE FROM users WHERE id = ${UJI_USER_ID}`
  } catch {
    // best-effort
  }
  await cleanupSessionTokens(cookies)
})

describe('Walkthrough 28 Nov — simpan nilai terima NAMA, bukan hanya UUID', () => {
  test.skipIf(skipDb)('nama mahasiswa + nama matkul persis -> 201, id ter-resolve', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const { status, body } = await reqJson(
      '/api/v1/akademia/nilai',
      bodyInit(
        'POST',
        {
          mahasiswa_id: UJI_NAMA,
          mata_kuliah_id: 'Algoritma & Pemrograman',
          semester: SEMESTER_UJI,
          nilai_huruf: 'A',
        },
        dosen,
      ),
    )
    expect(status).toBe(201)
    expect(dataOf(body).mahasiswa_id).toBe(UJI_USER_ID)
    expect(dataOf(body).mata_kuliah_id).toBe(ALGORITMA_ID)
    expect(dataOf(body).nilai_angka).toBe(4)
  })

  test.skipIf(skipDb)('nama sebagian yang unik ("Algoritma") -> upsert 200; UUID mentah tetap jalan', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const partial = await reqJson(
      '/api/v1/akademia/nilai',
      bodyInit(
        'POST',
        { mahasiswa_id: 'Walkthrough Dua', mata_kuliah_id: 'Algoritma', semester: SEMESTER_UJI, nilai_huruf: 'B+' },
        dosen,
      ),
    )
    expect(partial.status).toBe(200) // baris sudah ada dari test sebelumnya (UPSERT)
    expect(dataOf(partial.body).mahasiswa_id).toBe(UJI_USER_ID)
    expect(dataOf(partial.body).nilai_huruf).toBe('B+')

    const rawUuid = await reqJson(
      '/api/v1/akademia/nilai',
      bodyInit(
        'POST',
        { mahasiswa_id: UJI_USER_ID, mata_kuliah_id: ALGORITMA_ID, semester: SEMESTER_UJI, nilai_huruf: 'A' },
        dosen,
      ),
    )
    expect(rawUuid.status).toBe(200)
    expect(dataOf(rawUuid.body).nilai_angka).toBe(4)
  })

  test.skipIf(skipDb)('nama mahasiswa tidak ketemu -> 400 pesan membantu, tanpa kata "uuid"', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const { status, body } = await reqJson(
      '/api/v1/akademia/nilai',
      bodyInit(
        'POST',
        { mahasiswa_id: 'Tidak Ada Orang Ini', mata_kuliah_id: 'Pemrograman Web', semester: SEMESTER_UJI, nilai_huruf: 'A' },
        dosen,
      ),
    )
    expect(status).toBe(400)
    expectErrorEnvelope(body, 'VALIDATION_ERROR')
    expect(errMessage(body)).toMatch(/tidak ditemukan/)
    expect(errMessage(body)).not.toMatch(/uuid/i)
  })

  test.skipIf(skipDb)('nama mahasiswa ambigu ("Mahasiswa") -> 400 + daftar kandidat', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const { status, body } = await reqJson(
      '/api/v1/akademia/nilai',
      bodyInit(
        'POST',
        { mahasiswa_id: 'Mahasiswa', mata_kuliah_id: 'Pemrograman Web', semester: SEMESTER_UJI, nilai_huruf: 'A' },
        dosen,
      ),
    )
    expect(status).toBe(400)
    expectErrorEnvelope(body, 'VALIDATION_ERROR')
    expect(errMessage(body)).toMatch(/cocok dengan/)
    // Kandidat terurut nama ASC, 5 pertama ditampilkan — 'Demo Mahasiswa'
    // selalu pertama. (JANGAN kunci nama kandidat lain: seed DB test
    // memuat 'Mahasiswa Baru/Dua/Luar' + baris dari file test lain, dan
    // 'Fixture Mahasiswa 2' TIDAK punya baris mahasiswa — NIM 23010002
    // dipakai Demo Pengurus Ormawa di seed, jadi fixture-nya di-skip.)
    expect(errMessage(body)).toContain('Demo Mahasiswa')
    expect(errMessage(body)).not.toMatch(/uuid/i)
  })

  test.skipIf(skipDb)('nama matkul tidak ketemu / ambigu -> 400 pesan membantu', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const tidakAda = await reqJson(
      '/api/v1/akademia/nilai',
      bodyInit(
        'POST',
        { mahasiswa_id: UJI_NAMA, mata_kuliah_id: 'Matkul Khayalan XYZ', semester: SEMESTER_UJI, nilai_huruf: 'A' },
        dosen,
      ),
    )
    expect(tidakAda.status).toBe(400)
    expect(errMessage(tidakAda.body)).toMatch(/tidak ditemukan/)
    expect(errMessage(tidakAda.body)).not.toMatch(/uuid/i)

    const ambigu = await reqJson(
      '/api/v1/akademia/nilai',
      bodyInit(
        'POST',
        { mahasiswa_id: UJI_NAMA, mata_kuliah_id: 'Pemrograman', semester: SEMESTER_UJI, nilai_huruf: 'A' },
        dosen,
      ),
    )
    expect(ambigu.status).toBe(400)
    expect(errMessage(ambigu.body)).toMatch(/cocok dengan/)
    expect(errMessage(ambigu.body)).toContain('Pemrograman Web')
    expect(errMessage(ambigu.body)).toContain('Algoritma & Pemrograman')
  })
})

describe('Walkthrough 28 Nov — rekap nilai terima NAMA matkul', () => {
  test.skipIf(skipDb)('rekap "Pemrograman Web" -> 200, memuat nilai yang baru diinput', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    // Buat dulu barisnya (DB test TIDAK memuat nilai seed TI101/Demo
    // Mahasiswa — seed-academia.sql tidak dijalankan harness).
    const simpan = await reqJson(
      '/api/v1/akademia/nilai',
      bodyInit(
        'POST',
        { mahasiswa_id: UJI_NAMA, mata_kuliah_id: 'Pemrograman Web', semester: SEMESTER_UJI, nilai_huruf: 'A' },
        dosen,
      ),
    )
    expect([200, 201]).toContain(simpan.status)
    const { status, body } = await reqJson(
      '/api/v1/akademia/nilai/kelas?mata_kuliah_id=Pemrograman%20Web',
      { headers: { cookie: dosen } },
    )
    expect(status).toBe(200)
    expect(listOf(body).some((n) => n.mahasiswa_id === UJI_USER_ID && n.mata_kuliah_id === MATKUL_ID)).toBe(true)
    expect(listOf(body).every((n) => n.mata_kuliah_id === MATKUL_ID)).toBe(true)
  })

  test.skipIf(skipDb)('rekap nama ambigu / tidak ketemu -> 400, bukan error uuid mentah', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const ambigu = await reqJson('/api/v1/akademia/nilai/kelas?mata_kuliah_id=Pemrograman', {
      headers: { cookie: dosen },
    })
    expect(ambigu.status).toBe(400)
    expect(errMessage(ambigu.body)).toMatch(/cocok dengan/)
    const tidakAda = await reqJson('/api/v1/akademia/nilai/kelas?mata_kuliah_id=Matkul%20Khayalan', {
      headers: { cookie: dosen },
    })
    expect(tidakAda.status).toBe(400)
    expect(errMessage(tidakAda.body)).toMatch(/tidak ditemukan/)
  })
})

describe('Walkthrough 28 Nov — GET /api/v1/akademia/nilai per peran', () => {
  test.skipIf(skipDb)('mahasiswa: hanya nilainya sendiri + lingkup milik-sendiri', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const { status, body } = await reqJson('/api/v1/akademia/nilai', {
      headers: { cookie: mhs2 },
    })
    expect(status).toBe(200)
    expect(metaOf(body).lingkup).toBe('milik-sendiri')
    expect(listOf(body).every((n) => n.mahasiswa_id === MHS2_USER_ID)).toBe(true)
  })

  test.skipIf(skipDb)('dosen: hanya nilai matkul yang ia ampu + lingkup kelas-diampu', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const sql = await getSqlFn()
    const taught = await sql`SELECT DISTINCT mata_kuliah_id FROM jadwal_kuliah
      WHERE dosen_id = (SELECT id FROM dosen WHERE user_id = ${DOSEN_USER_ID} LIMIT 1)
        AND deleted_at IS NULL`
    const taughtIds = new Set(taught.map((r) => String(r.mata_kuliah_id)))
    expect(taughtIds.has(MATKUL_ID)).toBe(true)

    // Buat dulu satu nilai TI101 (DB test tidak memuat nilai seed TI101).
    const simpan = await reqJson(
      '/api/v1/akademia/nilai',
      bodyInit(
        'POST',
        { mahasiswa_id: UJI_NAMA, mata_kuliah_id: 'Pemrograman Web', semester: SEMESTER_UJI, nilai_huruf: 'A' },
        dosen,
      ),
    )
    expect([200, 201]).toContain(simpan.status)

    const { status, body } = await reqJson('/api/v1/akademia/nilai', {
      headers: { cookie: dosen },
    })
    expect(status).toBe(200)
    expect(metaOf(body).lingkup).toBe('kelas-diampu')
    const rows = listOf(body)
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((n) => taughtIds.has(String(n.mata_kuliah_id)))).toBe(true)
    expect(rows.some((n) => n.mata_kuliah_id === MATKUL_ID && n.mahasiswa_id === UJI_USER_ID)).toBe(true)
  })

  test.skipIf(skipDb)('admin jurusan: semua nilai + lingkup jurusan', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const { status, body } = await reqJson('/api/v1/akademia/nilai', {
      headers: { cookie: admin },
    })
    expect(status).toBe(200)
    expect(metaOf(body).lingkup).toBe('jurusan')
    expect(Number(metaOf(body).total)).toBeGreaterThanOrEqual(6) // 6 nilai seed demo
    expect(listOf(body).some((n) => n.mahasiswa_id === MHS_USER_ID)).toBe(true)
  })

  test.skipIf(skipDb)('ormawa + panitia: 200 + list kosong + lingkup tanpa-lingkup-nilai (bukan 403/500)', async () => {
    for (const [userId, role] of [
      [ORMAWA_USER_ID, 'pengurus_ormawa'],
      [PANITIA_USER_ID, 'panitia_event'],
    ] as const) {
      const cookie = await cookieFor(userId, role)
      const { status, body } = await reqJson('/api/v1/akademia/nilai', {
        headers: { cookie },
      })
      expect(status).toBe(200)
      expect(listOf(body)).toEqual([])
      expect(metaOf(body).total).toBe(0)
      expect(metaOf(body).lingkup).toBe('tanpa-lingkup-nilai')
    }
  })

  test.skipIf(skipDb)('tanpa login -> 401', async () => {
    const { status } = await reqJson('/api/v1/akademia/nilai')
    expect(status).toBe(401)
  })
})

describe('Putaran perbaikan 2 — lookup picker + IPK per peran', () => {
  test.skipIf(skipDb)('GET /akademia/mahasiswa?kelas_id= (dosen) -> Demo Mahasiswa, id = users.id', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    // Demo Mahasiswa (Rani) di TEST-DB ada di TI-3A (harness memindahkannya
    // dari TI-1A — lihat KELAS_TI3A di atas), bukan TI-1A.
    const { status, body } = await reqJson(
      `/api/v1/akademia/mahasiswa?kelas_id=${KELAS_TI3A}&per_page=100`,
      { headers: { cookie: dosen } },
    )
    expect(status).toBe(200)
    const rows = listOf(body)
    const demo = rows.find((r) => r.nim === '23010001')
    expect(demo).toBeDefined()
    // id HARUS users.id (2222...) — bukan mahasiswa.id (eeee...): nilai /
    // presensi memakai users.id sebagai mahasiswa_id (A11 mengembalikan
    // m.id, jadi tidak bisa dipakai ulang sebagai picker).
    expect(demo?.id).toBe(MHS_USER_ID)
    expect(demo?.nama).toBe('Demo Mahasiswa')
    expect(rows.every((r) => r.kelas_id === KELAS_TI3A)).toBe(true)

    // Filter kelas jalan: di TI-1A demo TIDAK ada, tapi Fixture Mahasiswa 2 ada.
    const ti1a = await reqJson(
      `/api/v1/akademia/mahasiswa?kelas_id=${KELAS_ID}&per_page=100`,
      { headers: { cookie: dosen } },
    )
    expect(ti1a.status).toBe(200)
    const rows1a = listOf(ti1a.body)
    expect(rows1a.some((r) => r.nim === '23010001')).toBe(false)
    expect(rows1a.some((r) => r.nim === '23010099')).toBe(true)
  })

  test.skipIf(skipDb)('GET /akademia/mahasiswa sebagai mahasiswa -> 403', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { status, body } = await reqJson('/api/v1/akademia/mahasiswa', {
      headers: { cookie: mhs },
    })
    expect(status).toBe(403)
    expectErrorEnvelope(body, 'FORBIDDEN')
  })

  test.skipIf(skipDb)('GET /akademia/dosen (mahasiswa) -> Demo Dosen, id = users.id', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { status, body } = await reqJson('/api/v1/akademia/dosen?per_page=100', {
      headers: { cookie: mhs },
    })
    expect(status).toBe(200)
    const demo = listOf(body).find((r) => r.nidn === '0001018001')
    expect(demo).toBeDefined()
    expect(demo?.id).toBe(DOSEN_USER_ID)
    expect(demo?.nama).toBe('Demo Dosen')
  })

  test.skipIf(skipDb)('GET /akademia/sesi?kelas_id= (dosen) -> sesi berlabel matkul+tanggal+jam', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const sql = await getSqlFn()
    // Jadwal + sesi UJI SENDIRI (bukan seed): event.routes.test.ts
    // menggeser jadwal seed 12121212 ke 13.00–14.40 saat jalan paralel,
    // jadi jam/tanggal sesi seed TIDAK stabil antar run — asersi field
    // harus memakai baris yang dibuat test ini sendiri.
    const JADWAL_UJI = uuid()
    const SESI_UJI = uuid()
    const DOSEN_ROW_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff' // dosen.id seed (bukan users.id)
    const LAB_ID = '66666666-6666-4666-8666-666666666666'
    try {
      await sql`INSERT INTO jadwal_kuliah (id, kelas_id, mata_kuliah_id, dosen_id, ruangan_id, hari, jam_mulai, jam_selesai, pekan, status)
        VALUES (${JADWAL_UJI}, ${KELAS_ID}, ${MATKUL_ID}, ${DOSEN_ROW_ID}, ${LAB_ID}, 'Senin', '09:00', '10:00', 'setiap_minggu', 'aktif')`
      await sql`INSERT INTO class_sessions (id, jadwal_kuliah_id, tanggal, jam_mulai, jam_selesai, status)
        VALUES (${SESI_UJI}, ${JADWAL_UJI}, '2027-03-01', '09:00', '10:00', 'aktif')`
      const { status, body } = await reqJson(
        `/api/v1/akademia/sesi?kelas_id=${KELAS_ID}&per_page=100`,
        { headers: { cookie: dosen } },
      )
      expect(status).toBe(200)
      const rows = listOf(body)
      expect(rows.length).toBeGreaterThanOrEqual(1)
      expect(rows.every((r) => r.kelas_id === KELAS_ID)).toBe(true)
      const sesi = rows.find((r) => r.id === SESI_UJI)
      expect(sesi).toBeDefined()
      expect(sesi?.tanggal).toBe('2027-03-01')
      expect(sesi?.mata_kuliah_nama).toBe('Pemrograman Web')
      expect(sesi?.jam_mulai).toBe('09:00')
      expect(sesi?.jam_selesai).toBe('10:00')
      expect(sesi?.kelas_nama).toBe('TI-1A')
      expect(rows.every((r) => typeof r.id === 'string' && typeof r.tanggal === 'string')).toBe(true)
    } finally {
      await sql`DELETE FROM class_sessions WHERE id = ${SESI_UJI}`
      await sql`DELETE FROM jadwal_kuliah WHERE id = ${JADWAL_UJI}`
    }
  })

  test.skipIf(skipDb)('GET /akademia/sesi (mahasiswa) -> hanya sesi kelasnya sendiri', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { status, body } = await reqJson('/api/v1/akademia/sesi?per_page=100', {
      headers: { cookie: mhs },
    })
    expect(status).toBe(200)
    const rows = listOf(body)
    expect(rows.length).toBeGreaterThan(0)
    // Kelas Demo Mahasiswa di TEST-DB adalah TI-3A (harness memindahkannya
    // dari TI-1A — lihat KELAS_TI3A di atas): semua sesi harus TI-3A dan
    // tidak satu pun sesi TI-1A boleh bocor. (Tanggal saja bukan penanda
    // bocor — TI-3A juga punya pertemuan di tanggal yang sama.)
    expect(rows.every((r) => r.kelas_id === KELAS_TI3A)).toBe(true)
    expect(rows.some((r) => r.kelas_id === KELAS_ID)).toBe(false)
  })

  test.skipIf(skipDb)('GET /akademia/semester (dosen) -> semester seed, unik, terbaru dulu', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const { status, body } = await reqJson('/api/v1/akademia/semester', {
      headers: { cookie: dosen },
    })
    expect(status).toBe(200)
    const semesters = listOf(body) as unknown as string[]
    expect(semesters).toContain('2025/2026-genap')
    expect(new Set(semesters).size).toBe(semesters.length)
    expect([...semesters].sort().reverse()).toEqual(semesters)
  })

  test.skipIf(skipDb)('GET /akademia/nilai (super_admin) -> meta.ipk TERHITUNG, bukan null', async () => {
    const sa = await cookieFor(SUPERADMIN_USER_ID, 'super_admin')
    const { status, body } = await reqJson('/api/v1/akademia/nilai?per_page=100', {
      headers: { cookie: sa },
    })
    expect(status).toBe(200)
    expect(metaOf(body).lingkup).toBe('jurusan')
    const ipk = metaOf(body).ipk
    expect(typeof ipk).toBe('number')
    expect(ipk).not.toBeNull()
    expect(Number(ipk)).toBeGreaterThanOrEqual(0)
    expect(Number(ipk)).toBeLessThanOrEqual(4)
    expect(Number(metaOf(body).total_sks)).toBeGreaterThanOrEqual(18) // 6 nilai seed x 3 SKS
    const rows = listOf(body)
    expect(rows.some((n) => n.mahasiswa_id === MHS_USER_ID)).toBe(true)
    // Bila satu halaman memuat semua baris, IPK meta harus sama dengan
    // hitung ulang rumus yang sama (berbobot SKS) dari baris yang kembali.
    if (Number(metaOf(body).total) === rows.length && rows.length > 0) {
      let sks = 0
      let bobot = 0
      for (const n of rows) {
        const s = Number(n.sks)
        sks += s
        bobot += Number(n.nilai_angka) * s
      }
      expect(Math.round((bobot / sks + Number.EPSILON) * 100) / 100).toBe(Number(ipk))
      expect(sks).toBe(Number(metaOf(body).total_sks))
    }
  })

  test.skipIf(skipDb)('POST presensi memakai id dari lookup (sesi seed + mahasiswa uji) -> 201', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const sql = await getSqlFn()
    // Sesi seed 2026-11-30 — mahasiswa uji (UJI_USER_ID) belum punya
    // presensi di sesi ini (tidak seperti demo mahasiswa yang sudah 5/5).
    const SESI_ID = '13131313-1313-4131-8131-131313131313'
    try {
      const { status, body } = await reqJson(
        '/api/v1/akademia/presensi',
        bodyInit('POST', { class_session_id: SESI_ID, mahasiswa_id: UJI_USER_ID, status: 'hadir' }, dosen),
      )
      expect(status).toBe(201)
      expect(dataOf(body).mahasiswa_id).toBe(UJI_USER_ID)
      expect(dataOf(body).class_session_id).toBe(SESI_ID)
    } finally {
      await sql`DELETE FROM presensi WHERE class_session_id = ${SESI_ID} AND mahasiswa_id = ${UJI_USER_ID}`
    }
  })
})
