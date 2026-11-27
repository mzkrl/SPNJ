// SuperPNJ — Modul G Academia — test (14 endpoint).
// Kontrak: Modul G (presensi, nilai, edom, wisuda).
// Route test via app.handle — tanpa buka port. Bun test.
// Pola helper dipinjam dari facility.helpers.test.ts (probe + session +
// request + cleanup sesi) — TIDAK diduplikasi di sini; probe khusus
// Modul G (tabel presensi/nilai/edom/wisuda) ditulis lokal.
// - Test memakai MHS2 (fixture mahasiswa 2) — BUKAN demo mahasiswa: demo
//   mahasiswa sudah punya presensi/nilai/edom/wisuda dari seed-academia.sql,
//   jadi hitung ringkasan/IPK akan meleset bila memakai akun itu.
// - Tiap test membersihkan barisnya sendiri (afterAll per id / per kunci
//   unik) supaya run kedua tidak 409 di setup.
// - PERHATIAN URUTAN WIRING: POST presensi / POST nilai / PATCH wisuda
//   memanggil audit.write dengan aksi baru (PRESENSI_DICATAT, NILAI_DIINPUT,
//   WISUDA_DIPUTUSKAN — lihat header service.ts). Test DB di sini akan 500
//   bila core/audit.ts belum dilengkapi pemilik wiring — itu BUKAN bug
//   modul ini; lengkapi audit.ts dulu, baru jalankan test DB.

import { afterAll, describe, expect, test } from 'bun:test'
import {
  ADMIN_USER_ID,
  DOSEN_USER_ID,
  MATKUL_ID,
  MHS2_USER_ID,
  MHS_USER_ID,
  bodyInit,
  cleanupSessionTokens,
  ensureClassSession,
  expectErrorEnvelope,
  expectRequestId,
  expectUnauthenticated,
  removeClassSession,
  reqJson,
  sessionCookie,
  skipDb,
  skipRoutes,
  uuid,
} from '../facility/facility.helpers.test'

export const BASE = 'http://localhost'

// Sesi seed yang selalu ada (seed.sql): 2026-11-30, Pemrograman Web.
const SESI_SEED_ID = '13131313-1313-4131-8131-131313131313'
// Semester uji (bebas bentrok dengan seed-academia.sql).
const SEMESTER_A = '2026/2027-ganjil'
const SEMESTER_B = '2026/2027-genap'
const PERIODE_WISUDA_UJI = '2027-ganjil'

// --- Probe lokal Modul G ---------------------------------------------------

type SqlFn = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Array<Record<string, unknown>>>

async function probeAcademia(): Promise<{ appOk: boolean; routes: boolean; db: boolean; tables: boolean }> {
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
    const res = await app.handle(new Request(`${BASE}/api/v1/akademia/nilai/saya`))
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
      AND table_name IN ('presensi', 'nilai', 'edom', 'wisuda')`
    const have = new Set(tables.map((r) => String(r.table_name)))
    p.tables = have.has('presensi') && have.has('nilai') && have.has('edom') && have.has('wisuda')
  } catch {
    p.db = false
  }
  return p
}

const probe = await probeAcademia()
const skipAcademiaDb = skipRoutes || skipDb || !probe.appOk || !probe.routes || !probe.db || !probe.tables

// --- State test (cleanup afterAll) -----------------------------------------

const presensiIds: string[] = []
const edomIds: string[] = []
const wisudaIds: string[] = []
const nilaiKunci: Array<{ semester: string }> = []
const cookies: string[] = []
let todayJadwalId: string | null = null
let todaySesiId: string | null = null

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

/** Tanggal hari ini (WIB) + nama hari Indonesia — untuk sesi check-in mandiri. */
function todayWib(): { tanggal: string; hari: string } {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000)
  const tanggal = now.toISOString().slice(0, 10)
  const namaHari = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][now.getUTCDay()] ?? 'Senin'
  return { tanggal, hari: namaHari }
}

const { tanggal: TODAY, hari: HARI_INI } = todayWib()
const skipTodaySession = HARI_INI === 'Minggu' // enum hari jadwal hanya Senin–Sabtu

/** Buat satu sesi kuliah HARI INI (untuk uji check-in mandiri mahasiswa). */
async function ensureTodaySession(): Promise<string> {
  if (todaySesiId) return todaySesiId
  todayJadwalId = uuid()
  todaySesiId = uuid()
  // AULA-01, 08.00–10.00 — slot pagi hari ini (bebas dari fixture lain).
  // KECUALI hari Sabtu: academic.contract.test.ts (uji audit A03) membuat
  // jadwal TETAP Sabtu 08.00–10.00 di AULA-01 yang termaterialisasi jadi
  // sesi hari ini juga — bentrok EXCLUDE bila keduanya jalan di hari Sabtu
  // (final 28 Nov 2026 adalah Sabtu; CI 27 Nov/Jumat hijau karena ini).
  // Sabtu memakai 10.00–12.00 (bebas: peminjaman seed 13.00–15.00, event
  // seed 16.00–18.00, jadwal audit hanya 08.00–10.00).
  const isSabtu = HARI_INI === 'Sabtu'
  await ensureClassSession({
    jadwalId: todayJadwalId,
    classSessionId: todaySesiId,
    tanggal: TODAY,
    hari: HARI_INI,
    jamMulai: isSabtu ? '10:00' : '08:00',
    jamSelesai: isSabtu ? '12:00' : '10:00',
    roomId: '77777777-7777-4777-8777-777777777777',
  })
  return todaySesiId
}

afterAll(async () => {
  try {
    const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    const sql = getSql() as unknown as SqlFn
    for (const id of presensiIds) {
      await sql`DELETE FROM presensi WHERE id = ${id}`
    }
    for (const id of edomIds) {
      await sql`DELETE FROM edom WHERE id = ${id}`
    }
    for (const id of wisudaIds) {
      await sql`DELETE FROM wisuda WHERE id = ${id}`
    }
    for (const k of nilaiKunci) {
      await sql`DELETE FROM nilai WHERE mahasiswa_id = ${MHS2_USER_ID} AND mata_kuliah_id = ${MATKUL_ID} AND semester = ${k.semester}`
    }
  } catch {
    // best-effort
  }
  if (todayJadwalId && todaySesiId) {
    await removeClassSession(todayJadwalId, todaySesiId)
  }
  await cleanupSessionTokens(cookies)
})

describe('Modul G — probe lingkungan', () => {
  test('probe: app + route + DB + tabel academia terdokumentasi', () => {
    console.log(
      `[Modul G] probe appOk=${probe.appOk} routes=${probe.routes} db=${probe.db} tables=${probe.tables} ` +
        `skipRoutes=${skipRoutes} skipDb=${skipDb}`,
    )
    expect(typeof probe.appOk).toBe('boolean')
  })
})

describe('G01–G03 — presensi', () => {
  test.skipIf(!probe.routes)('tanpa login -> 401', async () => {
    const { status, body, headers } = await reqJson('/api/v1/akademia/nilai/saya')
    expect(status).toBe(401)
    expectUnauthenticated(body)
    expectRequestId(headers)
  })

  test.skipIf(!probe.routes)('tanpa login: POST presensi / POST nilai / POST edom / POST wisuda -> 401', async () => {
    for (const [path, payload] of [
      ['/api/v1/akademia/presensi', { class_session_id: SESI_SEED_ID, status: 'hadir' }],
      ['/api/v1/akademia/nilai', { mahasiswa_id: MHS2_USER_ID, mata_kuliah_id: MATKUL_ID, semester: SEMESTER_A, nilai_huruf: 'A' }],
      ['/api/v1/akademia/edom', { dosen_id: DOSEN_USER_ID, mata_kuliah_id: MATKUL_ID, semester: SEMESTER_A, skor_1: 5, skor_2: 5, skor_3: 5, skor_4: 5, skor_5: 5 }],
      ['/api/v1/akademia/wisuda/daftar', { periode: PERIODE_WISUDA_UJI }],
    ] as Array<[string, Record<string, unknown>]>) {
      const { status, body } = await reqJson(path, bodyInit('POST', payload))
      expect(status).toBe(401)
      expectUnauthenticated(body)
    }
  })

  test.skipIf(skipAcademiaDb)('dosen catat presensi: 201, lalu duplikat -> 409; rekap sesi memuatnya', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const created = await reqJson(
      '/api/v1/akademia/presensi',
      bodyInit('POST', { class_session_id: SESI_SEED_ID, mahasiswa_id: MHS2_USER_ID, status: 'hadir' }, dosen),
    )
    expect(created.status).toBe(201)
    const row = dataOf(created.body)
    expect(row.status).toBe('hadir')
    expect(row.mahasiswa_id).toBe(MHS2_USER_ID)
    expect(row.tanggal).toBe('2026-11-30')
    presensiIds.push(String(row.id))

    const dup = await reqJson(
      '/api/v1/akademia/presensi',
      bodyInit('POST', { class_session_id: SESI_SEED_ID, mahasiswa_id: MHS2_USER_ID, status: 'izin' }, dosen),
    )
    expect(dup.status).toBe(409)
    expectErrorEnvelope(dup.body, 'CONFLICT_DETECTED')

    const rekap = await reqJson(`/api/v1/akademia/presensi?class_session_id=${SESI_SEED_ID}`, {
      headers: { cookie: dosen },
    })
    expect(rekap.status).toBe(200)
    expect(listOf(rekap.body).some((p) => p.id === row.id)).toBe(true)
  })

  test.skipIf(skipAcademiaDb)('mahasiswa melihat rekap sesi -> 403; mahasiswa mencatat orang lain -> 403', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const rekap = await reqJson(`/api/v1/akademia/presensi?class_session_id=${SESI_SEED_ID}`, {
      headers: { cookie: mhs },
    })
    expect(rekap.status).toBe(403)
    expectErrorEnvelope(rekap.body, 'FORBIDDEN')

    const catatOrang = await reqJson(
      '/api/v1/akademia/presensi',
      bodyInit('POST', { class_session_id: SESI_SEED_ID, mahasiswa_id: MHS2_USER_ID, status: 'hadir' }, mhs),
    )
    expect(catatOrang.status).toBe(403)
    expectErrorEnvelope(catatOrang.body, 'FORBIDDEN')
  })

  test.skipIf(skipAcademiaDb)('mahasiswa check-in sesi bukan hari ini -> 400', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    // Sesi seed 2026-11-30 bukan hari ini (kecuali harness jalan tepat 30 Nov).
    if (TODAY === '2026-11-30') {
      console.log('[Modul G] lewati uji 400: harness jalan tepat 2026-11-30')
      return
    }
    const { status, body } = await reqJson(
      '/api/v1/akademia/presensi',
      bodyInit('POST', { class_session_id: SESI_SEED_ID, status: 'hadir' }, mhs2),
    )
    expect(status).toBe(400)
    expectErrorEnvelope(body, 'VALIDATION_ERROR')
  })

  test.skipIf(skipAcademiaDb || skipTodaySession)(
    'mahasiswa check-in diri sendiri untuk sesi hari ini -> 201 + ringkasan saya',
    async () => {
      const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
      const sesiId = await ensureTodaySession()
      const { status, body } = await reqJson(
        '/api/v1/akademia/presensi',
        bodyInit('POST', { class_session_id: sesiId, status: 'hadir' }, mhs2),
      )
      expect(status).toBe(201)
      presensiIds.push(String(dataOf(body).id))

      const saya = await reqJson('/api/v1/akademia/presensi/saya', { headers: { cookie: mhs2 } })
      expect(saya.status).toBe(200)
      const data = dataOf(saya.body)
      const ringkasan = (data.ringkasan ?? {}) as Record<string, number>
      expect(ringkasan.hadir).toBeGreaterThanOrEqual(1)
      expect(ringkasan.total).toBeGreaterThanOrEqual(1)
      expect(listOf({ data: data.items }).some((p) => p.class_session_id === sesiId)).toBe(true)
    },
  )
})

describe('G04–G07 — nilai + IPK + transkrip', () => {
  test.skipIf(skipAcademiaDb)('dosen input nilai: huruf saja -> angka diturunkan; ubah -> 200; IPK benar', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')

    // B+ tanpa nilai_angka -> 3.50 (201).
    const pertama = await reqJson(
      '/api/v1/akademia/nilai',
      bodyInit('POST', { mahasiswa_id: MHS2_USER_ID, mata_kuliah_id: MATKUL_ID, semester: SEMESTER_A, nilai_huruf: 'B+' }, dosen),
    )
    expect(pertama.status).toBe(201)
    expect(dataOf(pertama.body).nilai_angka).toBe(3.5)
    nilaiKunci.push({ semester: SEMESTER_A })

    // Ubah ke B -> 200, angka 3.00.
    const ubah = await reqJson(
      '/api/v1/akademia/nilai',
      bodyInit('POST', { mahasiswa_id: MHS2_USER_ID, mata_kuliah_id: MATKUL_ID, semester: SEMESTER_A, nilai_huruf: 'B' }, dosen),
    )
    expect(ubah.status).toBe(200)
    expect(dataOf(ubah.body).nilai_angka).toBe(3)

    // Semester kedua: A -> 4.00.
    const kedua = await reqJson(
      '/api/v1/akademia/nilai',
      bodyInit('POST', { mahasiswa_id: MHS2_USER_ID, mata_kuliah_id: MATKUL_ID, semester: SEMESTER_B, nilai_huruf: 'A', nilai_angka: 4 }, dosen),
    )
    expect(kedua.status).toBe(201)
    nilaiKunci.push({ semester: SEMESTER_B })

    // IPK = (3.00*3 + 4.00*3) / 6 = 3.50; total SKS 6.
    const saya = await reqJson('/api/v1/akademia/nilai/saya', { headers: { cookie: mhs2 } })
    expect(saya.status).toBe(200)
    const data = dataOf(saya.body)
    expect(data.ipk).toBe(3.5)
    expect(data.total_sks).toBe(6)
    expect(listOf({ data: data.items }).length).toBe(2)

    // Transkrip: 2 semester, masing-masing IPK = nilainya sendiri; kumulatif 3.50.
    const tr = await reqJson('/api/v1/akademia/transkrip', { headers: { cookie: mhs2 } })
    expect(tr.status).toBe(200)
    const trData = dataOf(tr.body)
    expect(trData.ipk_kumulatif).toBe(3.5)
    expect(trData.total_sks).toBe(6)
    const groups = (trData.semester ?? []) as Array<{ semester: string; ipk: number }>
    expect(groups.length).toBe(2)
    expect(groups.find((g) => g.semester === SEMESTER_A)?.ipk).toBe(3)
    expect(groups.find((g) => g.semester === SEMESTER_B)?.ipk).toBe(4)

    // Rekap kelas: filter semester A hanya memuat nilai B.
    const kelas = await reqJson(
      `/api/v1/akademia/nilai/kelas?mata_kuliah_id=${MATKUL_ID}&semester=${encodeURIComponent(SEMESTER_A)}`,
      { headers: { cookie: dosen } },
    )
    expect(kelas.status).toBe(200)
    expect(listOf(kelas.body).some((n) => n.mahasiswa_id === MHS2_USER_ID && n.nilai_huruf === 'B')).toBe(true)
  })

  test.skipIf(skipAcademiaDb)('mahasiswa input nilai -> 403; matkul tidak ada -> 404', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const forbidden = await reqJson(
      '/api/v1/akademia/nilai',
      bodyInit('POST', { mahasiswa_id: MHS2_USER_ID, mata_kuliah_id: MATKUL_ID, semester: SEMESTER_A, nilai_huruf: 'A' }, mhs2),
    )
    expect(forbidden.status).toBe(403)
    expectErrorEnvelope(forbidden.body, 'FORBIDDEN')

    const tidakAda = await reqJson(
      '/api/v1/akademia/nilai',
      bodyInit('POST', { mahasiswa_id: MHS2_USER_ID, mata_kuliah_id: uuid(), semester: SEMESTER_A, nilai_huruf: 'A' }, dosen),
    )
    expect(tidakAda.status).toBe(404)
    expectErrorEnvelope(tidakAda.body, 'NOT_FOUND')
  })
})

describe('G08–G10 — EDOM', () => {
  test.skipIf(skipAcademiaDb)('isi EDOM: 201, duplikat -> 409; agregat dosen benar; mahasiswa tidak boleh lihat agregat', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')

    const isi = await reqJson(
      '/api/v1/akademia/edom',
      bodyInit(
        'POST',
        {
          dosen_id: DOSEN_USER_ID,
          mata_kuliah_id: MATKUL_ID,
          semester: SEMESTER_A,
          skor_1: 5,
          skor_2: 4,
          skor_3: 5,
          skor_4: 4,
          skor_5: 5,
          komentar: 'Dosen sangat jelas menjelaskan materi.',
        },
        mhs2,
      ),
    )
    expect(isi.status).toBe(201)
    edomIds.push(String(dataOf(isi.body).id))

    const dup = await reqJson(
      '/api/v1/akademia/edom',
      bodyInit(
        'POST',
        {
          dosen_id: DOSEN_USER_ID,
          mata_kuliah_id: MATKUL_ID,
          semester: SEMESTER_A,
          skor_1: 3,
          skor_2: 3,
          skor_3: 3,
          skor_4: 3,
          skor_5: 3,
        },
        mhs2,
      ),
    )
    expect(dup.status).toBe(409)
    expectErrorEnvelope(dup.body, 'CONFLICT_DETECTED')

    const saya = await reqJson('/api/v1/akademia/edom/saya', { headers: { cookie: mhs2 } })
    expect(saya.status).toBe(200)
    expect(listOf(saya.body).some((e) => e.id === dataOf(isi.body).id)).toBe(true)

    // Agregat semester A: tepat 1 responden (MHS2) — rata-rata = skornya.
    const agregat = await reqJson(
      `/api/v1/akademia/edom/dosen/${DOSEN_USER_ID}?semester=${encodeURIComponent(SEMESTER_A)}`,
      { headers: { cookie: dosen } },
    )
    expect(agregat.status).toBe(200)
    const agg = dataOf(agregat.body)
    expect(agg.jumlah_responden).toBe(1)
    const rata = (agg.rata_rata ?? {}) as Record<string, number>
    expect(rata.skor_1).toBe(5)
    expect(rata.skor_2).toBe(4)
    expect(rata.keseluruhan).toBe(4.6)
    // Agregat TIDAK membawa komentar per-mahasiswa.
    expect((agg as Record<string, unknown>).komentar).toBeUndefined()

    // Admin boleh melihat agregat yang sama.
    const agregatAdmin = await reqJson(
      `/api/v1/akademia/edom/dosen/${DOSEN_USER_ID}?semester=${encodeURIComponent(SEMESTER_A)}`,
      { headers: { cookie: admin } },
    )
    expect(agregatAdmin.status).toBe(200)
    expect(dataOf(agregatAdmin.body).jumlah_responden).toBe(1)

    // Mahasiswa tidak boleh melihat agregat.
    const agregatMhs = await reqJson(`/api/v1/akademia/edom/dosen/${DOSEN_USER_ID}`, {
      headers: { cookie: mhs2 },
    })
    expect(agregatMhs.status).toBe(403)
    expectErrorEnvelope(agregatMhs.body, 'FORBIDDEN')
  })
})

describe('G11–G14 — wisuda', () => {
  test.skipIf(skipAcademiaDb)('daftar wisuda: 201, duplikat periode -> 409; transisi 422 lalu lolos', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')

    const daftar = await reqJson(
      '/api/v1/akademia/wisuda/daftar',
      bodyInit('POST', { periode: PERIODE_WISUDA_UJI }, mhs2),
    )
    expect(daftar.status).toBe(201)
    const row = dataOf(daftar.body)
    expect(row.status).toBe('diajukan')
    expect(row.periode).toBe(PERIODE_WISUDA_UJI)
    wisudaIds.push(String(row.id))

    const dup = await reqJson(
      '/api/v1/akademia/wisuda/daftar',
      bodyInit('POST', { periode: PERIODE_WISUDA_UJI }, mhs2),
    )
    expect(dup.status).toBe(409)
    expectErrorEnvelope(dup.body, 'CONFLICT_DETECTED')

    // diajukan -> disetujui langsung: TIDAK VALID (harus via diverifikasi).
    const lompat = await reqJson(
      `/api/v1/akademia/wisuda/${row.id}`,
      bodyInit('PATCH', { status: 'disetujui' }, admin),
    )
    expect(lompat.status).toBe(422)
    expectErrorEnvelope(lompat.body, 'INVALID_TRANSITION')

    const verifikasi = await reqJson(
      `/api/v1/akademia/wisuda/${row.id}`,
      bodyInit('PATCH', { status: 'diverifikasi', catatan: 'Berkas lengkap' }, admin),
    )
    expect(verifikasi.status).toBe(200)
    expect(dataOf(verifikasi.body).status).toBe('diverifikasi')

    const setujui = await reqJson(
      `/api/v1/akademia/wisuda/${row.id}`,
      bodyInit('PATCH', { status: 'disetujui' }, admin),
    )
    expect(setujui.status).toBe(200)
    expect(dataOf(setujui.body).status).toBe('disetujui')

    // Status terminal: tidak bisa diubah lagi.
    const lagi = await reqJson(
      `/api/v1/akademia/wisuda/${row.id}`,
      bodyInit('PATCH', { status: 'ditolak' }, admin),
    )
    expect(lagi.status).toBe(422)
    expectErrorEnvelope(lagi.body, 'INVALID_TRANSITION')

    const saya = await reqJson('/api/v1/akademia/wisuda/saya', { headers: { cookie: mhs2 } })
    expect(saya.status).toBe(200)
    expect(listOf(saya.body).some((w) => w.id === row.id && w.status === 'disetujui')).toBe(true)

    const semua = await reqJson('/api/v1/akademia/wisuda?status=disetujui', { headers: { cookie: admin } })
    expect(semua.status).toBe(200)
    expect(listOf(semua.body).some((w) => w.id === row.id)).toBe(true)
  })

  test.skipIf(skipAcademiaDb)('mahasiswa memutuskan wisuda -> 403; wisuda tidak ada -> 404', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const forbidden = await reqJson(
      `/api/v1/akademia/wisuda/${uuid()}`,
      bodyInit('PATCH', { status: 'diverifikasi' }, mhs2),
    )
    expect(forbidden.status).toBe(403)
    expectErrorEnvelope(forbidden.body, 'FORBIDDEN')

    const tidakAda = await reqJson(
      `/api/v1/akademia/wisuda/${uuid()}`,
      bodyInit('PATCH', { status: 'diverifikasi' }, admin),
    )
    expect(tidakAda.status).toBe(404)
    expectErrorEnvelope(tidakAda.body, 'NOT_FOUND')
  })
})
