// SuperPNJ — Modul D Organisasi (UC-27–UC-33, D01–D14) — TEST KONTRAK.
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha.
// Jalankan: `bun test src/modules/organization/` dari apps/backend
// (env dummy diisi script `test`; tanpa DB nyata pun 14 test 401 tetap jalan).
// Route test via app.handle(new Request(...)) — TANPA buka port.
//
// SUMBER KONTRAK (yang menang bila bertentangan):
// - panduan-implementasi-teknis.md §3.6 (Modul D)
// - openapi-integrasi.md §2.5 (D01–D14) + §1.4 (bentuk error tunggal)
// - fondasi-sistem.md §1.3.6 (enum + transisi Modul D), UC-27–UC-33
// - database-schema.sql (nama kolom + CHECK: periode, tanggal, proposal)
// - core/auth.ts (cookie `__Host-sid`, 401 UNAUTHORIZED, 403 FORBIDDEN)
//
// STATUS SAAT DITULIS (25 Nov 2026, Sprint 0 — DIPERBARUI rekonsiliasi):
// Modul D SUDAH diimplementasikan (service + routes D01–D14 terpasang,
// login /auth/login ada, harness test-fixtures.ts menyediakan seed + cookie).
// Suite ini DUA LAPIS:
//  (1) Test 401 tanpa auth — SELALU jalan.
//  (2) Test terautentikasi — SKIP bila harness belum disediakan (lihat
//      HARNESS di bawah). Skip di sini BUKAN lolos: tiap test yang skip
//      adalah test yang masih menunggu implementasi + harness test-DB.
//      Jangan ubah ekspektasi supaya hijau; pasang harness-nya.
//
// HARNESS (disediakan Sprint 1 — JANGAN hardcode secret di file ini):
//  - Postgres test-DB + seed segar per run (pakai seed/reset sebelum run;
//    sebagian test memutasi fixture, jadi re-seed antar run itu wajib).
//  - Cookie sesi `__Host-sid` per persona, diambil dari login ke DB seed:
//      SUPERPNJ_TEST_COOKIE_PENGURUS_A   (pengurus_ormawa, org A = HMJ TIK)
//      SUPERPNJ_TEST_COOKIE_PENGURUS_B   (pengurus_ormawa, org B = BEM PNJ)
//      SUPERPNJ_TEST_COOKIE_ANGGOTA_A    (mahasiswa, anggota org A)
//      SUPERPNJ_TEST_COOKIE_MAHASISWA_LUAR (mahasiswa, bukan anggota org mana pun)
//      SUPERPNJ_TEST_COOKIE_PEMBIMBING   (dosen, pembimbing_id proker fixture)
//      SUPERPNJ_TEST_COOKIE_DOSEN_LAIN   (dosen, BUKAN pembimbing proker fixture)
//      SUPERPNJ_TEST_COOKIE_ADMIN_JURUSAN (admin_jurusan)
//      SUPERPNJ_TEST_COOKIE_PENGELOLA (pengelola_fasilitas — putaran
//        perbaikan 2: akses detail organisasi diputuskan DITOLAK, pesan jelas)
//  - ID fixture dari seed (UUID):
//      SUPERPNJ_TEST_ORG_A_ID, SUPERPNJ_TEST_ORG_B_ID (B = tingkat politeknik)
//      SUPERPNJ_TEST_PROKER_DRAFT_ID, _MENUNGGU_PEMBIMBING_ID,
//      _MENUNGGU_JURUSAN_ID (org A), _MENUNGGU_JURUSAN_POLITEKNIK_ID (org B),
//      _DISETUJUI_ID, _SELESAI_ID, _TANPA_TUGAS_ID
//      SUPERPNJ_TEST_TUGAS_SELESAI_ID (status selesai, terminal)
//      SUPERPNJ_TEST_ANGGOTA_A_ID, _MAHASISWA_ANGGOTA_ID (sudah anggota aktif
//        org A, periode seed), _MAHASISWA_BARU_ID (belum anggota — TAPI D04
//        menambahkannya sebagai anggota org A, jadi setelah D04 ia anggota
//        aktif; test "bukan anggota" memakai _MAHASISWA_LUAR_ID),
//      _PEMBIMBING_ID (dosen pembimbing proker fixture)
//  - Test audit butuh DB terjangkau (pingDb); bila DB tidak terjangkau,
//    test audit ikut skip.
//
// PEMETAAN KODE STATUS (interpretasi kontrak — konfirmasi ke Lead bila ragu):
//  - 401 UNAUTHORIZED: tanpa cookie / sesi tidak valid (auth.ts).
//  - 403 FORBIDDEN: peran salah SAMA SEKALI (mis. mahasiswa biasa memanggil
//    endpoint pengurus) ATAU bukan penanggung tahap itu padahal masih satu
//    lingkup org yang sama (mis. pengurus mengubah tugas yang PJ-nya orang
//    lain — UC-31 "ditolak").
//  - 404 NOT_FOUND (IDOR): resource MILIK ORGANISASI LAIN — keberadaannya
//    disembunyikan, bukan 403 (pola yang sama dipakai seed-reset SEC-09).
//    Juga untuk id yang memang tidak ada.
//  - 400 VALIDATION_ERROR: body/query tidak valid. (DITUTUP rekonsiliasi
//    25 Nov 2026: dulu 422 — kanonik OpenAPI §1.4 + panduan §4.2 menetapkan
//    VALIDATION_ERROR = 400, INVALID_TRANSITION = 422. Jangan kembalikan ke 422.)
//  - 422 INVALID_TRANSITION: lompat tahap / transisi status terlarang
//    (panduan §3.6 + §4.2: `draft`→`disetujui` langsung harus 422
//    INVALID_TRANSITION). BUKAN 400, BUKAN 409.
//  - 409 DUPLICATE: tambah anggota yang sudah aktif di periode itu (UC-28).
//  - Create (D04/D07/D10/D14): kontrak TIDAK menetapkan 200 vs 201 —
//    test menerima keduanya (lihat expectCreated).
//
// ASUMSI YANG BELUM DITETAPKAN KONTRAK (bila implementasi memilih lain,
// ubah SATU tempat yang ditandai, bukan tiap test):
//  - ASUMSI-1 (D13): body keputusan = { keputusan: 'setuju' | 'tolak',
//    catatan?: string }. Tolak WAJIB pakai catatan (CHECK proker:
//    proposal_status='ditolak' → proposal_catatan NOT NULL).
//  - ASUMSI-2: filter query bernilai enum di luar enum (mis. jenis=X)
//    → 400 VALIDATION_ERROR (kanonik OpenAPI §1.4; dulu 422 — diubah
//    rekonsiliasi 25 Nov 2026, lihat pemetaan kode di atas).
//  - ASUMSI-3 (audit): baris audit_log dikunci entitas_id = id entitas
//    yang dimutasi; kolom ikut DDL database-schema.sql (aktor_id, aksi,
//    entitas, entitas_id, sebelum, sesudah). (DITUTUP rekonsiliasi 25 Nov
//    2026: core/audit.ts kini INSERT ke kolom kanonik persis — catatan lama
//    soal kolom Inggris sudah tidak berlaku.)
//  - K-07: label "menunggu Wakil Direktur III" adalah tanggung jawab UI
//    (fondasi K-07) — API TIDAK punya field label. Yang diuji di sini
//    adalah invarian API-nya: tahap tetap `menunggu_jurusan`, TIDAK ADA
//    nilai enum `menunggu_wadirt` di payload mana pun, untuk HMJ maupun
//    BEM/UKM (tingkat politeknik).
//
// YANG SENGAJA TIDAK DIUJI DI SINI:
//  - Upload file biner D14 (MinIO proxy) — D14 diuji sebagai metadata
//    (judul, berkas_url, jenis) sesuai openapi §2.5; upload biner ikut
//    pola proxy V-03 (lihat panduan §5 langkah 16).
//  - Notifikasi (UC-30/UC-32) — tidak ada endpoint baca notifikasi di
//    kontrak D; verifikasi notifikasi adalah DoD Core, bukan Modul D.
import { describe, expect, test } from 'bun:test'
import { app } from '../../app'
import { getSql, pingDb } from '../../core/db'

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

const envStr = (name: string) => {
  const v = Bun.env[name]
  return v && v.trim() !== '' ? v : undefined
}

type Persona =
  | 'PENGURUS_A'
  | 'PENGURUS_B'
  | 'ANGGOTA_A'
  | 'MAHASISWA_LUAR'
  | 'PEMBIMBING'
  | 'DOSEN_LAIN'
  | 'ADMIN_JURUSAN'
  | 'PENGELOLA'

const COOKIE_ENV: Record<Persona, string> = {
  PENGURUS_A: 'SUPERPNJ_TEST_COOKIE_PENGURUS_A',
  PENGURUS_B: 'SUPERPNJ_TEST_COOKIE_PENGURUS_B',
  ANGGOTA_A: 'SUPERPNJ_TEST_COOKIE_ANGGOTA_A',
  MAHASISWA_LUAR: 'SUPERPNJ_TEST_COOKIE_MAHASISWA_LUAR',
  PEMBIMBING: 'SUPERPNJ_TEST_COOKIE_PEMBIMBING',
  DOSEN_LAIN: 'SUPERPNJ_TEST_COOKIE_DOSEN_LAIN',
  ADMIN_JURUSAN: 'SUPERPNJ_TEST_COOKIE_ADMIN_JURUSAN',
  PENGELOLA: 'SUPERPNJ_TEST_COOKIE_PENGELOLA',
}

const COOKIES = Object.fromEntries(
  (Object.keys(COOKIE_ENV) as Persona[]).map((p) => [p, envStr(COOKIE_ENV[p])]),
) as Record<Persona, string | undefined>

const F = {
  ORG_A_ID: envStr('SUPERPNJ_TEST_ORG_A_ID'),
  ORG_B_ID: envStr('SUPERPNJ_TEST_ORG_B_ID'),
  PROKER_DRAFT_ID: envStr('SUPERPNJ_TEST_PROKER_DRAFT_ID'),
  PROKER_MENUNGGU_PEMBIMBING_ID: envStr('SUPERPNJ_TEST_PROKER_MENUNGGU_PEMBIMBING_ID'),
  PROKER_MENUNGGU_JURUSAN_ID: envStr('SUPERPNJ_TEST_PROKER_MENUNGGU_JURUSAN_ID'),
  PROKER_MENUNGGU_JURUSAN_POLITEKNIK_ID: envStr(
    'SUPERPNJ_TEST_PROKER_MENUNGGU_JURUSAN_POLITEKNIK_ID',
  ),
  PROKER_DISETUJUI_ID: envStr('SUPERPNJ_TEST_PROKER_DISETUJUI_ID'),
  PROKER_SELESAI_ID: envStr('SUPERPNJ_TEST_PROKER_SELESAI_ID'),
  PROKER_TANPA_TUGAS_ID: envStr('SUPERPNJ_TEST_PROKER_TANPA_TUGAS_ID'),
  TUGAS_SELESAI_ID: envStr('SUPERPNJ_TEST_TUGAS_SELESAI_ID'),
  ANGGOTA_A_ID: envStr('SUPERPNJ_TEST_ANGGOTA_A_ID'),
  MAHASISWA_ANGGOTA_ID: envStr('SUPERPNJ_TEST_MAHASISWA_ANGGOTA_ID'),
  MAHASISWA_BARU_ID: envStr('SUPERPNJ_TEST_MAHASISWA_BARU_ID'),
  MAHASISWA_LUAR_ID: envStr('SUPERPNJ_TEST_MAHASISWA_LUAR_ID'),
  PEMBIMBING_ID: envStr('SUPERPNJ_TEST_PEMBIMBING_ID'),
  PERIODE_SEED: envStr('SUPERPNJ_TEST_PERIODE_SEED') ?? '2025/2026',
} as const

const HAS_HARNESS =
  (Object.values(COOKIES).every(Boolean) && Object.values(F).every(Boolean)) as boolean

// Satu ping DB untuk gerbang test audit (gagal cepat bila DB tidak ada).
const DB_REACHABLE = await pingDb()

// ID yang dijamin TIDAK ADA (404 deterministik — UUID v4 acak tetap).
const ID_TIDAK_ADA = '00000000-0000-4000-8000-000000000000'
const ID_TIDAK_ADA_2 = '00000000-0000-4000-8000-000000000001'

// Enum kanonik (fondasi §1.3.6 + database-schema.sql) — K-07: TANPA menunggu_wadirt.
const PROPOSAL_STATUS_ENUM = ['draft', 'menunggu_pembimbing', 'menunggu_jurusan', 'disetujui', 'ditolak'] as const
const PROKER_STATUS_ENUM = ['rencana', 'berjalan', 'selesai', 'dibatalkan'] as const
const TUGAS_STATUS_ENUM = ['belum', 'berjalan', 'selesai'] as const

// ---------------------------------------------------------------------------
// Helper request + asersi
// ---------------------------------------------------------------------------

async function call(
  method: string,
  path: string,
  opts: { persona?: Persona; body?: unknown } = {},
) {
  const headers: Record<string, string> = {}
  if (opts.persona) {
    const cookie = COOKIES[opts.persona]
    if (!cookie) throw new Error(`Harness: cookie ${COOKIE_ENV[opts.persona]} belum diisi`)
    headers['cookie'] = `__Host-sid=${cookie}`
  }
  if (opts.body !== undefined) headers['content-type'] = 'application/json'
  return app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
  )
}

type ErrorBody = { error: { code: string; message: string }; request_id?: string }
type DataBody<T = Record<string, unknown>> = { data: T; meta?: Record<string, unknown> }

async function json<T>(res: Response): Promise<T> {
  return (await res.json()) as T
}

/** Error bentuk tunggal OpenAPI §1.4: { error: { code, message }, request_id } (request_id top-level, observabilitas §2.3.2). */
async function expectError(res: Response, status: number, code: string, withRequestId = false) {
  expect(res.status).toBe(status)
  const body = await json<ErrorBody>(res)
  expect(body.error.code).toBe(code)
  expect(typeof body.error.message).toBe('string')
  expect(body.error.message.length).toBeGreaterThan(0)
  if (withRequestId) expect(body.request_id).toMatch(/^req_/)
}

/** Create: kontrak tidak menetapkan 200 vs 201 — terima keduanya. */
function expectCreated(res: Response) {
  expect([200, 201]).toContain(res.status)
}

async function expectData<T = Record<string, unknown>>(res: Response): Promise<T> {
  expect(res.status).toBe(200)
  const body = await json<DataBody<T>>(res)
  expect(body.data).toBeDefined()
  return body.data
}

/** Buat proker segar via D07 (dipakai alur yang memutasi state — mandiri, tidak merusak fixture). */
async function buatProkerSegar(overrides: Record<string, unknown> = {}) {
  const res = await call('POST', '/api/v1/proker', {
    persona: 'PENGURUS_A',
    body: {
      organisasi_id: F.ORG_A_ID,
      nama: 'Proker Uji Alur',
      deskripsi: 'Dibuat oleh test alur D12/D13',
      tanggal_mulai: '2026-12-01',
      tanggal_selesai: '2026-12-05',
      penanggung_jawab_id: F.MAHASISWA_ANGGOTA_ID,
      ...overrides,
    },
  })
  expectCreated(res)
  const data = await json<DataBody<{ id: string }>>(res)
  return data.data.id
}

// ASUMSI-1: bentuk body keputusan D13 (lihat header).
const keputusan = (k: 'setuju' | 'tolak', catatan?: string) => ({
  keputusan: k,
  ...(catatan !== undefined ? { catatan } : {}),
})

// ---------------------------------------------------------------------------
// (1) SELALU JALAN — tanpa auth, semua endpoint D01–D14 harus 401.
// Hari ini: 404 (route belum ada) = menunggu implementasi.
// ---------------------------------------------------------------------------

describe('Modul D — tanpa login → 401 UNAUTHORIZED (semua endpoint)', () => {
  const tanpaAuth: Array<[string, string, string, unknown?]> = [
    ['D01', 'GET', '/api/v1/organisasi'],
    ['D02', 'GET', `/api/v1/organisasi/${ID_TIDAK_ADA}`],
    ['D03', 'GET', `/api/v1/organisasi/${ID_TIDAK_ADA}/anggota`],
    ['D04', 'POST', `/api/v1/organisasi/${ID_TIDAK_ADA}/anggota`, { mahasiswa_id: ID_TIDAK_ADA_2, jabatan: 'Anggota', periode: '2025/2026' }],
    ['D05', 'PATCH', `/api/v1/organisasi/${ID_TIDAK_ADA}/anggota/${ID_TIDAK_ADA_2}`, { jabatan: 'Sekretaris' }],
    ['D06', 'GET', '/api/v1/proker'],
    ['D07', 'POST', '/api/v1/proker', { organisasi_id: ID_TIDAK_ADA, nama: 'X', tanggal_mulai: '2026-12-01', tanggal_selesai: '2026-12-02', penanggung_jawab_id: ID_TIDAK_ADA_2 }],
    ['D08', 'GET', `/api/v1/proker/${ID_TIDAK_ADA}`],
    ['D09', 'PATCH', `/api/v1/proker/${ID_TIDAK_ADA}`, { status: 'berjalan' }],
    ['D10', 'POST', `/api/v1/proker/${ID_TIDAK_ADA}/tugas`, { judul: 'Tugas', penanggung_jawab_id: ID_TIDAK_ADA_2, deadline: '2026-12-01T00:00:00Z' }],
    ['D11', 'PATCH', `/api/v1/tugas-proker/${ID_TIDAK_ADA}`, { status: 'berjalan' }],
    ['D12', 'POST', `/api/v1/proker/${ID_TIDAK_ADA}/proposal/ajukan`, { pembimbing_id: ID_TIDAK_ADA_2 }],
    ['D13', 'POST', `/api/v1/proker/${ID_TIDAK_ADA}/proposal/keputusan`, { keputusan: 'setuju', catatan: 'OK' }],
    ['D14', 'POST', `/api/v1/proker/${ID_TIDAK_ADA}/dokumentasi`, { judul: 'LPJ', berkas_url: 'https://contoh.invalid/lpj.pdf', jenis: 'dokumen' }],
    ['D15', 'GET', `/api/v1/organisasi/${ID_TIDAK_ADA}/dokumentasi`],
  ]
  for (const [kode, method, path, body] of tanpaAuth) {
    test(`${kode} ${method} ${path} tanpa cookie → 401 UNAUTHORIZED`, async () => {
      const res = await call(method, path, body !== undefined ? { body } : {})
      await expectError(res, 401, 'UNAUTHORIZED')
    })
  }
})

// ---------------------------------------------------------------------------
// (2) TERAUTENTIKASI — skip bila harness belum ada (lihat header).
// ---------------------------------------------------------------------------

describe('D01 — GET /api/v1/organisasi (direktori, UC-27)', () => {
  test.skipIf(!HAS_HARNESS)('daftar mengembalikan data[] + meta paginasi', async () => {
    const res = await call('GET', '/api/v1/organisasi', { persona: 'MAHASISWA_LUAR' })
    expect(res.status).toBe(200)
    const body = await json<DataBody<Array<Record<string, unknown>>>>(res)
    expect(Array.isArray(body.data)).toBe(true)
    expect(body.data.length).toBeGreaterThan(0)
    expect(body.meta).toMatchObject({ page: expect.any(Number), total: expect.any(Number) })
    for (const o of body.data) {
      expect(o.nama).toBeDefined()
      expect(['MPM', 'BEM', 'HMJ', 'UKM', 'KSM', 'BO', 'SMPK']).toContain(o.jenis as string)
    }
  })

  test.skipIf(!HAS_HARNESS)('filter ?jenis=HMJ hanya mengembalikan HMJ', async () => {
    const data = await expectData<Array<Record<string, unknown>>>(
      await call('GET', '/api/v1/organisasi?jenis=HMJ', { persona: 'MAHASISWA_LUAR' }),
    )
    expect(data.length).toBeGreaterThan(0)
    for (const o of data) expect(o.jenis).toBe('HMJ')
  })

  test.skipIf(!HAS_HARNESS)('filter ?jurusan= hanya mengembalikan jurusan itu', async () => {
    const data = await expectData<Array<Record<string, unknown>>>(
      await call('GET', '/api/v1/organisasi?jurusan=Teknik%20Informatika', { persona: 'MAHASISWA_LUAR' }),
    )
    for (const o of data) expect(String(o.jurusan ?? '')).toContain('Teknik Informatika')
  })

  test.skipIf(!HAS_HARNESS)('filter jenis di luar enum → 400 VALIDATION_ERROR (ASUMSI-2)', async () => {
    const res = await call('GET', '/api/v1/organisasi?jenis=BUKAN_JENIS', { persona: 'MAHASISWA_LUAR' })
    await expectError(res, 400, 'VALIDATION_ERROR', true)
  })
})

describe('D02 — GET /api/v1/organisasi/{id} (detail + jumlah anggota aktif, UC-27)', () => {
  test.skipIf(!HAS_HARNESS)('detail memuat profil + jumlah anggota aktif', async () => {
    const data = await expectData<Record<string, unknown>>(
      await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}`, { persona: 'MAHASISWA_LUAR' }),
    )
    expect(data.id).toBe(F.ORG_A_ID)
    expect(data.nama).toBeDefined()
    expect(data.jenis).toBe('HMJ')
    const jumlah = (data.jumlah_anggota_aktif ?? data.jumlah_anggota) as unknown
    expect(typeof jumlah).toBe('number')
  })

  test.skipIf(!HAS_HARNESS)('id tidak ada → 404 NOT_FOUND + request_id', async () => {
    const res = await call('GET', `/api/v1/organisasi/${ID_TIDAK_ADA}`, { persona: 'MAHASISWA_LUAR' })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('id bukan UUID → 404 NOT_FOUND (bukan 500)', async () => {
    const res = await call('GET', '/api/v1/organisasi/bukan-uuid', { persona: 'MAHASISWA_LUAR' })
    await expectError(res, 404, 'NOT_FOUND', true)
  })
})

describe('D03 — GET /api/v1/organisasi/{id}/anggota (UC-27)', () => {
  test.skipIf(!HAS_HARNESS)('pengurus org itu melihat anggota + jabatan + periode', async () => {
    const data = await expectData<Array<Record<string, unknown>>>(
      await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, { persona: 'PENGURUS_A' }),
    )
    expect(data.length).toBeGreaterThan(0)
    for (const a of data) {
      expect(a.jabatan).toBeDefined()
      expect(String(a.periode)).toMatch(/^\d{4}\/\d{4}$/)
    }
  })

  test.skipIf(!HAS_HARNESS)('anggota org itu boleh melihat direktori anggotanya', async () => {
    const res = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, { persona: 'ANGGOTA_A' })
    expect(res.status).toBe(200)
  })

  test.skipIf(!HAS_HARNESS)('mahasiswa luar (bukan anggota, bukan pengurus) → 403 FORBIDDEN', async () => {
    const res = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, { persona: 'MAHASISWA_LUAR' })
    await expectError(res, 403, 'FORBIDDEN')
  })

  test.skipIf(!HAS_HARNESS)('pengurus org LAIN → 404 NOT_FOUND (IDOR: keberadaan disembunyikan)', async () => {
    const res = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, { persona: 'PENGURUS_B' })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('organisasi tidak ada → 404 NOT_FOUND', async () => {
    const res = await call('GET', `/api/v1/organisasi/${ID_TIDAK_ADA}/anggota`, { persona: 'PENGURUS_A' })
    await expectError(res, 404, 'NOT_FOUND', true)
  })
})

describe('D04 — POST /api/v1/organisasi/{id}/anggota (UC-28)', () => {
  test.skipIf(!HAS_HARNESS)('pengurus menambah anggota baru → 200/201 + data anggota', async () => {
    const res = await call('POST', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, {
      persona: 'PENGURUS_A',
      body: { mahasiswa_id: F.MAHASISWA_BARU_ID, jabatan: 'Anggota', periode: F.PERIODE_SEED },
    })
    expectCreated(res)
    const data = await json<DataBody<Record<string, unknown>>>(res)
    expect(data.data.mahasiswa_id).toBe(F.MAHASISWA_BARU_ID)
    expect(data.data.jabatan).toBe('Anggota')
    expect(data.data.status_aktif).not.toBe(false)
  })

  test.skipIf(!HAS_HARNESS)('mahasiswa yang sudah anggota aktif di periode itu → 409 DUPLICATE', async () => {
    const res = await call('POST', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, {
      persona: 'PENGURUS_A',
      body: { mahasiswa_id: F.MAHASISWA_ANGGOTA_ID, jabatan: 'Anggota', periode: F.PERIODE_SEED },
    })
    await expectError(res, 409, 'DUPLICATE', true)
  })

  test.skipIf(!HAS_HARNESS)('pengurus org LAIN menambah ke org ini → 404 NOT_FOUND (IDOR)', async () => {
    const res = await call('POST', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, {
      persona: 'PENGURUS_B',
      body: { mahasiswa_id: F.MAHASISWA_BARU_ID, jabatan: 'Anggota', periode: F.PERIODE_SEED },
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('anggota biasa (bukan pengurus) menambah → 403 FORBIDDEN', async () => {
    const res = await call('POST', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, {
      persona: 'ANGGOTA_A',
      body: { mahasiswa_id: F.MAHASISWA_BARU_ID, jabatan: 'Anggota', periode: F.PERIODE_SEED },
    })
    await expectError(res, 403, 'FORBIDDEN')
  })

  test.skipIf(!HAS_HARNESS)('organisasi tidak ada → 404 NOT_FOUND', async () => {
    const res = await call('POST', `/api/v1/organisasi/${ID_TIDAK_ADA}/anggota`, {
      persona: 'PENGURUS_A',
      body: { mahasiswa_id: F.MAHASISWA_BARU_ID, jabatan: 'Anggota', periode: F.PERIODE_SEED },
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('periode format salah (bukan YYYY/YYYY) → 400 VALIDATION_ERROR', async () => {
    const res = await call('POST', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, {
      persona: 'PENGURUS_A',
      body: { mahasiswa_id: F.MAHASISWA_BARU_ID, jabatan: 'Anggota', periode: '2025' },
    })
    await expectError(res, 400, 'VALIDATION_ERROR', true)
  })

  test.skipIf(!HAS_HARNESS)('jabatan kosong / hilang → 400 VALIDATION_ERROR', async () => {
    const res = await call('POST', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, {
      persona: 'PENGURUS_A',
      body: { mahasiswa_id: F.MAHASISWA_BARU_ID, periode: F.PERIODE_SEED },
    })
    await expectError(res, 400, 'VALIDATION_ERROR', true)
  })
})

describe('D05 — PATCH /api/v1/organisasi/{id}/anggota/{anggotaId} (UC-28)', () => {
  test.skipIf(!HAS_HARNESS)('pengurus mengubah jabatan anggota → 200 + jabatan baru', async () => {
    const res = await call('PATCH', `/api/v1/organisasi/${F.ORG_A_ID}/anggota/${F.ANGGOTA_A_ID}`, {
      persona: 'PENGURUS_A',
      body: { jabatan: 'Koordinator Acara' },
    })
    const data = await expectData<Record<string, unknown>>(res)
    expect(data.jabatan).toBe('Koordinator Acara')
  })

  test.skipIf(!HAS_HARNESS)('pengurus menonaktifkan anggota (bukan hapus) → status_aktif false', async () => {
    const res = await call('PATCH', `/api/v1/organisasi/${F.ORG_A_ID}/anggota/${F.ANGGOTA_A_ID}`, {
      persona: 'PENGURUS_A',
      body: { status_aktif: false },
    })
    const data = await expectData<Record<string, unknown>>(res)
    expect(data.status_aktif).toBe(false)
    // KEMBALIKAN fixture: ANGGOTA_A adalah PJ yang dipakai D07/D09/D10/D11/
    // D12/D13 + test audit (assertActiveMember mensyaratkan anggota AKTIF).
    // Tanpa pengembalian ini, semua test alur setelah D05 gagal 400 — itu
    // yang terjadi sebelum perbaikan ini (kaskade 400 di D07/D09/D10/D11/
    // D12/D13 + audit). Jabatan yang diubah test sebelumnya sengaja dibiarkan.
    const kembali = await call('PATCH', `/api/v1/organisasi/${F.ORG_A_ID}/anggota/${F.ANGGOTA_A_ID}`, {
      persona: 'PENGURUS_A',
      body: { status_aktif: true },
    })
    const dataKembali = await expectData<Record<string, unknown>>(kembali)
    expect(dataKembali.status_aktif).toBe(true)
  })

  test.skipIf(!HAS_HARNESS)('pengurus org LAIN mengubah anggota org ini → 404 NOT_FOUND (IDOR)', async () => {
    const res = await call('PATCH', `/api/v1/organisasi/${F.ORG_A_ID}/anggota/${F.ANGGOTA_A_ID}`, {
      persona: 'PENGURUS_B',
      body: { jabatan: 'Ketua' },
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('anggota biasa mengubah jabatan → 403 FORBIDDEN', async () => {
    const res = await call('PATCH', `/api/v1/organisasi/${F.ORG_A_ID}/anggota/${F.ANGGOTA_A_ID}`, {
      persona: 'ANGGOTA_A',
      body: { jabatan: 'Ketua' },
    })
    await expectError(res, 403, 'FORBIDDEN')
  })

  test.skipIf(!HAS_HARNESS)('anggotaId tidak ada → 404 NOT_FOUND', async () => {
    const res = await call('PATCH', `/api/v1/organisasi/${F.ORG_A_ID}/anggota/${ID_TIDAK_ADA_2}`, {
      persona: 'PENGURUS_A',
      body: { jabatan: 'Sekretaris' },
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('jabatan string kosong → 400 VALIDATION_ERROR', async () => {
    const res = await call('PATCH', `/api/v1/organisasi/${F.ORG_A_ID}/anggota/${F.ANGGOTA_A_ID}`, {
      persona: 'PENGURUS_A',
      body: { jabatan: '' },
    })
    await expectError(res, 400, 'VALIDATION_ERROR', true)
  })
})

describe('D06 — GET /api/v1/proker (daftar + progres dihitung, UC-29/UC-30)', () => {
  test.skipIf(!HAS_HARNESS)('pengurus melihat proker org-nya + tiap item punya progres 0–100', async () => {
    const data = await expectData<Array<Record<string, unknown>>>(
      await call('GET', `/api/v1/proker?organisasi_id=${F.ORG_A_ID}`, { persona: 'PENGURUS_A' }),
    )
    expect(data.length).toBeGreaterThan(0)
    for (const p of data) {
      expect(p.organisasi_id).toBe(F.ORG_A_ID)
      expect(typeof p.progres).toBe('number')
      expect(p.progres as number).toBeGreaterThanOrEqual(0)
      expect(p.progres as number).toBeLessThanOrEqual(100)
      expect(PROPOSAL_STATUS_ENUM).toContain(p.proposal_status as (typeof PROPOSAL_STATUS_ENUM)[number])
    }
  })

  test.skipIf(!HAS_HARNESS)('anggota hanya melihat proker org-nya sendiri', async () => {
    const data = await expectData<Array<Record<string, unknown>>>(
      await call('GET', '/api/v1/proker', { persona: 'ANGGOTA_A' }),
    )
    for (const p of data) expect(p.organisasi_id).toBe(F.ORG_A_ID)
  })

  test.skipIf(!HAS_HARNESS)('filter ?status=berjalan hanya mengembalikan yang berjalan', async () => {
    const data = await expectData<Array<Record<string, unknown>>>(
      await call('GET', `/api/v1/proker?organisasi_id=${F.ORG_A_ID}&status=berjalan`, { persona: 'PENGURUS_A' }),
    )
    for (const p of data) expect(p.status).toBe('berjalan')
  })

  test.skipIf(!HAS_HARNESS)('proker tanpa tugas → progres 0 (bukan error, bukan 100)', async () => {
    const data = await expectData<Record<string, unknown>>(
      await call('GET', `/api/v1/proker/${F.PROKER_TANPA_TUGAS_ID}`, { persona: 'PENGURUS_A' }),
    )
    expect(data.progres).toBe(0)
  })

  test.skipIf(!HAS_HARNESS)('mahasiswa luar (bukan pengurus/anggota org mana pun) → 403 FORBIDDEN', async () => {
    const res = await call('GET', `/api/v1/proker?organisasi_id=${F.ORG_A_ID}`, { persona: 'MAHASISWA_LUAR' })
    await expectError(res, 403, 'FORBIDDEN')
  })

  test.skipIf(!HAS_HARNESS)('filter status di luar enum → 400 VALIDATION_ERROR', async () => {
    const res = await call('GET', `/api/v1/proker?status=bukan_status`, { persona: 'PENGURUS_A' })
    await expectError(res, 400, 'VALIDATION_ERROR', true)
  })
})

describe('D07 — POST /api/v1/proker (UC-29)', () => {
  test.skipIf(!HAS_HARNESS)('pengurus membuat proker → status awal rencana + proposal_status draft', async () => {
    const res = await call('POST', '/api/v1/proker', {
      persona: 'PENGURUS_A',
      body: {
        organisasi_id: F.ORG_A_ID,
        nama: 'Proker Baru Uji',
        deskripsi: 'Deskripsi proker',
        tanggal_mulai: '2026-12-01',
        tanggal_selesai: '2026-12-05',
        penanggung_jawab_id: F.MAHASISWA_ANGGOTA_ID,
      },
    })
    expectCreated(res)
    const data = await json<DataBody<Record<string, unknown>>>(res)
    expect(data.data.status).toBe('rencana')
    expect(data.data.proposal_status).toBe('draft')
    expect(data.data.organisasi_id).toBe(F.ORG_A_ID)
  })

  test.skipIf(!HAS_HARNESS)('pengurus org LAIN membuat proker untuk org ini → 404 NOT_FOUND (IDOR)', async () => {
    const res = await call('POST', '/api/v1/proker', {
      persona: 'PENGURUS_B',
      body: {
        organisasi_id: F.ORG_A_ID,
        nama: 'Proker Siluman',
        tanggal_mulai: '2026-12-01',
        tanggal_selesai: '2026-12-02',
        penanggung_jawab_id: F.MAHASISWA_ANGGOTA_ID,
      },
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('mahasiswa luar membuat proker → 403 FORBIDDEN', async () => {
    const res = await call('POST', '/api/v1/proker', {
      persona: 'MAHASISWA_LUAR',
      body: {
        organisasi_id: F.ORG_A_ID,
        nama: 'Proker Siluman',
        tanggal_mulai: '2026-12-01',
        tanggal_selesai: '2026-12-02',
        penanggung_jawab_id: F.MAHASISWA_ANGGOTA_ID,
      },
    })
    await expectError(res, 403, 'FORBIDDEN')
  })

  test.skipIf(!HAS_HARNESS)('penanggung jawab BUKAN anggota org itu → 400 VALIDATION_ERROR', async () => {
    const res = await call('POST', '/api/v1/proker', {
      persona: 'PENGURUS_A',
      body: {
        organisasi_id: F.ORG_A_ID,
        nama: 'Proker PJ Luar',
        tanggal_mulai: '2026-12-01',
        tanggal_selesai: '2026-12-02',
        penanggung_jawab_id: F.MAHASISWA_LUAR_ID,
      },
    })
    await expectError(res, 400, 'VALIDATION_ERROR', true)
  })

  test.skipIf(!HAS_HARNESS)('tanggal_selesai < tanggal_mulai → 400 VALIDATION_ERROR', async () => {
    const res = await call('POST', '/api/v1/proker', {
      persona: 'PENGURUS_A',
      body: {
        organisasi_id: F.ORG_A_ID,
        nama: 'Proker Tanggal Terbalik',
        tanggal_mulai: '2026-12-05',
        tanggal_selesai: '2026-12-01',
        penanggung_jawab_id: F.MAHASISWA_ANGGOTA_ID,
      },
    })
    await expectError(res, 400, 'VALIDATION_ERROR', true)
  })

  test.skipIf(!HAS_HARNESS)('nama hilang → 400 VALIDATION_ERROR', async () => {
    const res = await call('POST', '/api/v1/proker', {
      persona: 'PENGURUS_A',
      body: {
        organisasi_id: F.ORG_A_ID,
        tanggal_mulai: '2026-12-01',
        tanggal_selesai: '2026-12-02',
        penanggung_jawab_id: F.MAHASISWA_ANGGOTA_ID,
      },
    })
    await expectError(res, 400, 'VALIDATION_ERROR', true)
  })
})

describe('D08 — GET /api/v1/proker/{id} (detail + tugas + dokumentasi, UC-29)', () => {
  test.skipIf(!HAS_HARNESS)('detail memuat tugas + dokumentasi + proposal_status + progres', async () => {
    const data = await expectData<Record<string, unknown>>(
      await call('GET', `/api/v1/proker/${F.PROKER_SELESAI_ID}`, { persona: 'PENGURUS_A' }),
    )
    expect(data.id).toBe(F.PROKER_SELESAI_ID)
    expect(PROKER_STATUS_ENUM).toContain(data.status as (typeof PROKER_STATUS_ENUM)[number])
    expect(PROPOSAL_STATUS_ENUM).toContain(data.proposal_status as (typeof PROPOSAL_STATUS_ENUM)[number])
    expect(typeof data.progres).toBe('number')
    expect(Array.isArray(data.tugas)).toBe(true)
    expect(Array.isArray(data.dokumentasi)).toBe(true)
  })

  test.skipIf(!HAS_HARNESS)('pengurus org LAIN membaca proker org ini → 404 NOT_FOUND (IDOR)', async () => {
    const res = await call('GET', `/api/v1/proker/${F.PROKER_DRAFT_ID}`, { persona: 'PENGURUS_B' })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('mahasiswa luar → 403 FORBIDDEN', async () => {
    const res = await call('GET', `/api/v1/proker/${F.PROKER_DRAFT_ID}`, { persona: 'MAHASISWA_LUAR' })
    await expectError(res, 403, 'FORBIDDEN')
  })

  test.skipIf(!HAS_HARNESS)('proker tidak ada → 404 NOT_FOUND', async () => {
    const res = await call('GET', `/api/v1/proker/${ID_TIDAK_ADA}`, { persona: 'PENGURUS_A' })
    await expectError(res, 404, 'NOT_FOUND', true)
  })
})

describe('D09 — PATCH /api/v1/proker/{id} (ubah status proker, UC-29)', () => {
  test.skipIf(!HAS_HARNESS)('rencana → berjalan → selesai (maju bertahap) pada proker segar', async () => {
    const id = await buatProkerSegar()
    const maju = await call('PATCH', `/api/v1/proker/${id}`, {
      persona: 'PENGURUS_A',
      body: { status: 'berjalan' },
    })
    expect((await json<DataBody<Record<string, unknown>>>(maju)).data.status).toBe('berjalan')
    const selesai = await call('PATCH', `/api/v1/proker/${id}`, {
      persona: 'PENGURUS_A',
      body: { status: 'selesai' },
    })
    expect((await json<DataBody<Record<string, unknown>>>(selesai)).data.status).toBe('selesai')
  })

  test.skipIf(!HAS_HARNESS)('selesai → berjalan (mundur dari terminal) → 422 INVALID_TRANSITION', async () => {
    const res = await call('PATCH', `/api/v1/proker/${F.PROKER_SELESAI_ID}`, {
      persona: 'PENGURUS_A',
      body: { status: 'berjalan' },
    })
    await expectError(res, 422, 'INVALID_TRANSITION', true)
  })

  test.skipIf(!HAS_HARNESS)('pengurus org LAIN mengubah proker org ini → 404 NOT_FOUND (IDOR)', async () => {
    const res = await call('PATCH', `/api/v1/proker/${F.PROKER_DRAFT_ID}`, {
      persona: 'PENGURUS_B',
      body: { status: 'berjalan' },
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('anggota biasa mengubah proker → 403 FORBIDDEN', async () => {
    const res = await call('PATCH', `/api/v1/proker/${F.PROKER_DRAFT_ID}`, {
      persona: 'ANGGOTA_A',
      body: { status: 'berjalan' },
    })
    await expectError(res, 403, 'FORBIDDEN')
  })

  test.skipIf(!HAS_HARNESS)('proker tidak ada → 404 NOT_FOUND', async () => {
    const res = await call('PATCH', `/api/v1/proker/${ID_TIDAK_ADA}`, {
      persona: 'PENGURUS_A',
      body: { status: 'berjalan' },
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('nilai status di luar enum → 400 VALIDATION_ERROR', async () => {
    const res = await call('PATCH', `/api/v1/proker/${F.PROKER_DRAFT_ID}`, {
      persona: 'PENGURUS_A',
      body: { status: 'ngambang' },
    })
    await expectError(res, 400, 'VALIDATION_ERROR', true)
  })
})

describe('D10 — POST /api/v1/proker/{id}/tugas (UC-30)', () => {
  test.skipIf(!HAS_HARNESS)('pengurus menambah tugas ke PJ anggota → 200/201 + status awal belum', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_DRAFT_ID}/tugas`, {
      persona: 'PENGURUS_A',
      body: {
        judul: 'Siapkan rundown',
        penanggung_jawab_id: F.MAHASISWA_ANGGOTA_ID,
        deadline: '2026-12-03T00:00:00Z',
      },
    })
    expectCreated(res)
    const data = await json<DataBody<Record<string, unknown>>>(res)
    expect(data.data.status).toBe('belum')
    expect(data.data.proker_id).toBe(F.PROKER_DRAFT_ID)
  })

  test.skipIf(!HAS_HARNESS)('anggota biasa menambah tugas → 403 FORBIDDEN', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_DRAFT_ID}/tugas`, {
      persona: 'ANGGOTA_A',
      body: {
        judul: 'Tugas Siluman',
        penanggung_jawab_id: F.MAHASISWA_ANGGOTA_ID,
        deadline: '2026-12-03T00:00:00Z',
      },
    })
    await expectError(res, 403, 'FORBIDDEN')
  })

  test.skipIf(!HAS_HARNESS)('pengurus org LAIN menambah tugas ke proker org ini → 404 NOT_FOUND (IDOR)', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_DRAFT_ID}/tugas`, {
      persona: 'PENGURUS_B',
      body: {
        judul: 'Tugas Siluman',
        penanggung_jawab_id: F.MAHASISWA_ANGGOTA_ID,
        deadline: '2026-12-03T00:00:00Z',
      },
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('PJ tugas BUKAN anggota org itu → 400 VALIDATION_ERROR', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_DRAFT_ID}/tugas`, {
      persona: 'PENGURUS_A',
      body: {
        judul: 'Tugas PJ Luar',
        penanggung_jawab_id: F.MAHASISWA_LUAR_ID,
        deadline: '2026-12-03T00:00:00Z',
      },
    })
    await expectError(res, 400, 'VALIDATION_ERROR', true)
  })

  test.skipIf(!HAS_HARNESS)('proker tidak ada → 404 NOT_FOUND', async () => {
    const res = await call('POST', `/api/v1/proker/${ID_TIDAK_ADA}/tugas`, {
      persona: 'PENGURUS_A',
      body: {
        judul: 'Tugas',
        penanggung_jawab_id: F.MAHASISWA_ANGGOTA_ID,
        deadline: '2026-12-03T00:00:00Z',
      },
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('judul / deadline hilang → 400 VALIDATION_ERROR', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_DRAFT_ID}/tugas`, {
      persona: 'PENGURUS_A',
      body: { penanggung_jawab_id: F.MAHASISWA_ANGGOTA_ID },
    })
    await expectError(res, 400, 'VALIDATION_ERROR', true)
  })
})

describe('D11 — PATCH /api/v1/tugas-proker/{id} (UC-31)', () => {
  test.skipIf(!HAS_HARNESS)('PJ: belum → berjalan → selesai (bertahap) pada tugas segar', async () => {
    const buat = await call('POST', `/api/v1/proker/${F.PROKER_DRAFT_ID}/tugas`, {
      persona: 'PENGURUS_A',
      body: {
        judul: 'Tugas Alur D11',
        penanggung_jawab_id: F.MAHASISWA_ANGGOTA_ID,
        deadline: '2026-12-03T00:00:00Z',
      },
    })
    expectCreated(buat)
    const tugasId = (await json<DataBody<{ id: string }>>(buat)).data.id
    const berjalan = await call('PATCH', `/api/v1/tugas-proker/${tugasId}`, {
      persona: 'ANGGOTA_A',
      body: { status: 'berjalan' },
    })
    expect((await json<DataBody<Record<string, unknown>>>(berjalan)).data.status).toBe('berjalan')
    const selesai = await call('PATCH', `/api/v1/tugas-proker/${tugasId}`, {
      persona: 'ANGGOTA_A',
      body: { status: 'selesai' },
    })
    expect((await json<DataBody<Record<string, unknown>>>(selesai)).data.status).toBe('selesai')
  })

  test.skipIf(!HAS_HARNESS)('selesai → berjalan (mundur dari terminal) → 422 INVALID_TRANSITION', async () => {
    const res = await call('PATCH', `/api/v1/tugas-proker/${F.TUGAS_SELESAI_ID}`, {
      persona: 'ANGGOTA_A',
      body: { status: 'berjalan' },
    })
    await expectError(res, 422, 'INVALID_TRANSITION', true)
  })

  test.skipIf(!HAS_HARNESS)('bukan PJ (pengurus org yang sama, bukan yang ditugasi) → 403 FORBIDDEN', async () => {
    const buat = await call('POST', `/api/v1/proker/${F.PROKER_DRAFT_ID}/tugas`, {
      persona: 'PENGURUS_A',
      body: {
        judul: 'Tugas Uji 403 D11',
        penanggung_jawab_id: F.MAHASISWA_ANGGOTA_ID,
        deadline: '2026-12-03T00:00:00Z',
      },
    })
    expectCreated(buat)
    const tugasId = (await json<DataBody<{ id: string }>>(buat)).data.id
    const res = await call('PATCH', `/api/v1/tugas-proker/${tugasId}`, {
      persona: 'PENGURUS_A',
      body: { status: 'berjalan' },
    })
    await expectError(res, 403, 'FORBIDDEN')
  })

  test.skipIf(!HAS_HARNESS)('pengurus org LAIN mengubah tugas org ini → 404 NOT_FOUND (IDOR)', async () => {
    const buat = await call('POST', `/api/v1/proker/${F.PROKER_DRAFT_ID}/tugas`, {
      persona: 'PENGURUS_A',
      body: {
        judul: 'Tugas Uji IDOR D11',
        penanggung_jawab_id: F.MAHASISWA_ANGGOTA_ID,
        deadline: '2026-12-03T00:00:00Z',
      },
    })
    expectCreated(buat)
    const tugasId = (await json<DataBody<{ id: string }>>(buat)).data.id
    const res = await call('PATCH', `/api/v1/tugas-proker/${tugasId}`, {
      persona: 'PENGURUS_B',
      body: { status: 'berjalan' },
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('tugas tidak ada → 404 NOT_FOUND', async () => {
    const res = await call('PATCH', `/api/v1/tugas-proker/${ID_TIDAK_ADA}`, {
      persona: 'ANGGOTA_A',
      body: { status: 'berjalan' },
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('lompat belum → selesai langsung → 422 INVALID_TRANSITION', async () => {
    const buat = await call('POST', `/api/v1/proker/${F.PROKER_DRAFT_ID}/tugas`, {
      persona: 'PENGURUS_A',
      body: {
        judul: 'Tugas Uji Lompat D11',
        penanggung_jawab_id: F.MAHASISWA_ANGGOTA_ID,
        deadline: '2026-12-03T00:00:00Z',
      },
    })
    expectCreated(buat)
    const tugasId = (await json<DataBody<{ id: string }>>(buat)).data.id
    const res = await call('PATCH', `/api/v1/tugas-proker/${tugasId}`, {
      persona: 'ANGGOTA_A',
      body: { status: 'selesai' },
    })
    await expectError(res, 422, 'INVALID_TRANSITION', true)
  })
})

describe('D12 — POST /api/v1/proker/{id}/proposal/ajukan (UC-32)', () => {
  test.skipIf(!HAS_HARNESS)('pengurus mengajukan draft → menunggu_pembimbing (+ pembimbing_id terisi)', async () => {
    const id = await buatProkerSegar()
    const res = await call('POST', `/api/v1/proker/${id}/proposal/ajukan`, {
      persona: 'PENGURUS_A',
      body: { pembimbing_id: F.PEMBIMBING_ID },
    })
    const data = await expectData<Record<string, unknown>>(res)
    expect(data.proposal_status).toBe('menunggu_pembimbing')
    expect(data.pembimbing_id).toBe(F.PEMBIMBING_ID)
  })

  test.skipIf(!HAS_HARNESS)('ajukan proker yang sudah menunggu_pembimbing → 422 INVALID_TRANSITION', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_MENUNGGU_PEMBIMBING_ID}/proposal/ajukan`, {
      persona: 'PENGURUS_A',
      body: { pembimbing_id: F.PEMBIMBING_ID },
    })
    await expectError(res, 422, 'INVALID_TRANSITION', true)
  })

  test.skipIf(!HAS_HARNESS)('ajukan tanpa pembimbing_id (proker segar tanpa pembimbing) → 400 VALIDATION_ERROR', async () => {
    const id = await buatProkerSegar()
    const res = await call('POST', `/api/v1/proker/${id}/proposal/ajukan`, {
      persona: 'PENGURUS_A',
      body: {},
    })
    await expectError(res, 400, 'VALIDATION_ERROR', true)
  })

  test.skipIf(!HAS_HARNESS)('pengurus org LAIN mengajukan proker org ini → 404 NOT_FOUND (IDOR)', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_DRAFT_ID}/proposal/ajukan`, {
      persona: 'PENGURUS_B',
      body: { pembimbing_id: F.PEMBIMBING_ID },
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('anggota biasa mengajukan → 403 FORBIDDEN', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_DRAFT_ID}/proposal/ajukan`, {
      persona: 'ANGGOTA_A',
      body: { pembimbing_id: F.PEMBIMBING_ID },
    })
    await expectError(res, 403, 'FORBIDDEN')
  })

  test.skipIf(!HAS_HARNESS)('proker tidak ada → 404 NOT_FOUND', async () => {
    const res = await call('POST', `/api/v1/proker/${ID_TIDAK_ADA}/proposal/ajukan`, {
      persona: 'PENGURUS_A',
      body: { pembimbing_id: F.PEMBIMBING_ID },
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })
})

describe('D13 — POST /api/v1/proker/{id}/proposal/keputusan (UC-32, rantai 3 tingkat)', () => {
  test.skipIf(!HAS_HARNESS)('alur penuh: draft → menunggu_pembimbing → menunggu_jurusan → disetujui', async () => {
    const id = await buatProkerSegar()
    const ajukan = await call('POST', `/api/v1/proker/${id}/proposal/ajukan`, {
      persona: 'PENGURUS_A',
      body: { pembimbing_id: F.PEMBIMBING_ID },
    })
    expect((await json<DataBody<Record<string, unknown>>>(ajukan)).data.proposal_status).toBe(
      'menunggu_pembimbing',
    )
    const olehPembimbing = await call('POST', `/api/v1/proker/${id}/proposal/keputusan`, {
      persona: 'PEMBIMBING',
      body: keputusan('setuju', 'Disetujui pembimbing'),
    })
    expect((await json<DataBody<Record<string, unknown>>>(olehPembimbing)).data.proposal_status).toBe(
      'menunggu_jurusan',
    )
    const olehAdmin = await call('POST', `/api/v1/proker/${id}/proposal/keputusan`, {
      persona: 'ADMIN_JURUSAN',
      body: keputusan('setuju', 'Disetujui jurusan'),
    })
    expect((await json<DataBody<Record<string, unknown>>>(olehAdmin)).data.proposal_status).toBe('disetujui')
  })

  test.skipIf(!HAS_HARNESS)('pembimbing menolak (+ catatan) → ditolak; tolak tanpa catatan → 400', async () => {
    const idTolak = await buatProkerSegar()
    await call('POST', `/api/v1/proker/${idTolak}/proposal/ajukan`, {
      persona: 'PENGURUS_A',
      body: { pembimbing_id: F.PEMBIMBING_ID },
    })
    const tanpaCatatan = await call('POST', `/api/v1/proker/${idTolak}/proposal/keputusan`, {
      persona: 'PEMBIMBING',
      body: keputusan('tolak'),
    })
    await expectError(tanpaCatatan, 400, 'VALIDATION_ERROR', true)
    const ditolak = await call('POST', `/api/v1/proker/${idTolak}/proposal/keputusan`, {
      persona: 'PEMBIMBING',
      body: keputusan('tolak', 'Anggaran belum rinci'),
    })
    expect((await json<DataBody<Record<string, unknown>>>(ditolak)).data.proposal_status).toBe('ditolak')
  })

  test.skipIf(!HAS_HARNESS)('admin jurusan menolak di tahap jurusan (+ catatan) → ditolak', async () => {
    const id = await buatProkerSegar()
    await call('POST', `/api/v1/proker/${id}/proposal/ajukan`, {
      persona: 'PENGURUS_A',
      body: { pembimbing_id: F.PEMBIMBING_ID },
    })
    await call('POST', `/api/v1/proker/${id}/proposal/keputusan`, {
      persona: 'PEMBIMBING',
      body: keputusan('setuju', 'OK'),
    })
    const ditolak = await call('POST', `/api/v1/proker/${id}/proposal/keputusan`, {
      persona: 'ADMIN_JURUSAN',
      body: keputusan('tolak', 'Bentrok dengan kalender jurusan'),
    })
    expect((await json<DataBody<Record<string, unknown>>>(ditolak)).data.proposal_status).toBe('ditolak')
  })

  test.skipIf(!HAS_HARNESS)('LOMPAT TAHAP: admin memutuskan saat masih menunggu_pembimbing → 422 INVALID_TRANSITION', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_MENUNGGU_PEMBIMBING_ID}/proposal/keputusan`, {
      persona: 'ADMIN_JURUSAN',
      body: keputusan('setuju', 'Langsung setuju'),
    })
    await expectError(res, 422, 'INVALID_TRANSITION', true)
  })

  test.skipIf(!HAS_HARNESS)('LOMPAT TAHAP: keputusan pada proker draft (belum diajukan) → 422 INVALID_TRANSITION', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_DRAFT_ID}/proposal/keputusan`, {
      persona: 'PEMBIMBING',
      body: keputusan('setuju', 'Setuju'),
    })
    await expectError(res, 422, 'INVALID_TRANSITION', true)
  })

  test.skipIf(!HAS_HARNESS)('PENANGGUNG TAHAP LAIN: pembimbing memutuskan saat tahap jurusan → 403 FORBIDDEN', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_MENUNGGU_JURUSAN_ID}/proposal/keputusan`, {
      persona: 'PEMBIMBING',
      body: keputusan('setuju', 'Setuju lagi'),
    })
    await expectError(res, 403, 'FORBIDDEN')
  })

  test.skipIf(!HAS_HARNESS)('PENANGGUNG TAHAP LAIN: dosen yang BUKAN pembimbing proker itu → 403 FORBIDDEN', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_MENUNGGU_PEMBIMBING_ID}/proposal/keputusan`, {
      persona: 'DOSEN_LAIN',
      body: keputusan('setuju', 'Setuju'),
    })
    await expectError(res, 403, 'FORBIDDEN')
  })

  test.skipIf(!HAS_HARNESS)('pengurus (bukan penentu tahap) memutuskan → 403 FORBIDDEN', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_MENUNGGU_PEMBIMBING_ID}/proposal/keputusan`, {
      persona: 'PENGURUS_A',
      body: keputusan('setuju', 'Setuju sendiri'),
    })
    await expectError(res, 403, 'FORBIDDEN')
  })

  test.skipIf(!HAS_HARNESS)('proker tidak ada → 404 NOT_FOUND', async () => {
    const res = await call('POST', `/api/v1/proker/${ID_TIDAK_ADA}/proposal/keputusan`, {
      persona: 'PEMBIMBING',
      body: keputusan('setuju', 'Setuju'),
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('keputusan di luar {setuju,tolak} → 400 VALIDATION_ERROR', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_MENUNGGU_PEMBIMBING_ID}/proposal/keputusan`, {
      persona: 'PEMBIMBING',
      body: { keputusan: 'mungkin', catatan: 'Ragu' },
    })
    await expectError(res, 400, 'VALIDATION_ERROR', true)
  })
})

describe('D14 — POST /api/v1/proker/{id}/dokumentasi (UC-33, P2)', () => {
  test.skipIf(!HAS_HARNESS)('pengurus mengunggah arsip dokumentasi/LPJ → 200/201 + data tersimpan', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_SELESAI_ID}/dokumentasi`, {
      persona: 'PENGURUS_A',
      body: { judul: 'LPJ Kegiatan', berkas_url: 'https://contoh.invalid/lpj.pdf', jenis: 'dokumen' },
    })
    expectCreated(res)
    const data = await json<DataBody<Record<string, unknown>>>(res)
    expect(data.data.judul).toBe('LPJ Kegiatan')
    expect(data.data.jenis).toBe('dokumen')
    expect(data.data.proker_id).toBe(F.PROKER_SELESAI_ID)
  })

  test.skipIf(!HAS_HARNESS)('pengurus org LAIN mengunggah ke proker org ini → 404 NOT_FOUND (IDOR)', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_SELESAI_ID}/dokumentasi`, {
      persona: 'PENGURUS_B',
      body: { judul: 'LPJ Siluman', berkas_url: 'https://contoh.invalid/x.pdf', jenis: 'dokumen' },
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('anggota biasa mengunggah → 403 FORBIDDEN', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_SELESAI_ID}/dokumentasi`, {
      persona: 'ANGGOTA_A',
      body: { judul: 'LPJ', berkas_url: 'https://contoh.invalid/x.pdf', jenis: 'dokumen' },
    })
    await expectError(res, 403, 'FORBIDDEN')
  })

  test.skipIf(!HAS_HARNESS)('proker tidak ada → 404 NOT_FOUND', async () => {
    const res = await call('POST', `/api/v1/proker/${ID_TIDAK_ADA}/dokumentasi`, {
      persona: 'PENGURUS_A',
      body: { judul: 'LPJ', berkas_url: 'https://contoh.invalid/x.pdf', jenis: 'dokumen' },
    })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('jenis di luar {foto, dokumen, lainnya} → 400 VALIDATION_ERROR', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_SELESAI_ID}/dokumentasi`, {
      persona: 'PENGURUS_A',
      body: { judul: 'LPJ', berkas_url: 'https://contoh.invalid/x.mp4', jenis: 'video' },
    })
    await expectError(res, 400, 'VALIDATION_ERROR', true)
  })

  test.skipIf(!HAS_HARNESS)('judul / berkas_url hilang → 400 VALIDATION_ERROR', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_SELESAI_ID}/dokumentasi`, {
      persona: 'PENGURUS_A',
      body: { jenis: 'dokumen' },
    })
    await expectError(res, 400, 'VALIDATION_ERROR', true)
  })
})

// ---------------------------------------------------------------------------
// D15 — GET /api/v1/organisasi/{id}/dokumentasi (putaran perbaikan 2,
// 28 Nov 2026): arsip semua proker organisasi itu, untuk tab Dokumentasi
// di halaman detail organisasi. Di luar D01–D14 OpenAPI §2.5; scope sama
// dengan D06 (pengurus/anggota org itu, dosen, admin jurusan, super_admin).
// ---------------------------------------------------------------------------

describe('D15 — GET /api/v1/organisasi/{id}/dokumentasi (dokumentasi organisasi)', () => {
  test.skipIf(!HAS_HARNESS)('pengurus org itu melihat arsip fixture (LPJ Draf di proker Disetujui)', async () => {
    const res = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/dokumentasi`, { persona: 'PENGURUS_A' })
    const data = await expectData<Array<Record<string, unknown>>>(res)
    expect(data.length).toBeGreaterThan(0)
    const lpj = data.find((d) => d.judul === 'LPJ Draf')
    expect(lpj).toBeDefined()
    expect(lpj?.proker_id).toBe(F.PROKER_DISETUJUI_ID)
    expect(lpj?.jenis).toBe('dokumen')
    expect(typeof lpj?.berkas_url).toBe('string')
  })

  test.skipIf(!HAS_HARNESS)('anggota org itu boleh melihat dokumentasi organisasinya', async () => {
    const res = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/dokumentasi`, { persona: 'ANGGOTA_A' })
    expect(res.status).toBe(200)
  })

  test.skipIf(!HAS_HARNESS)('dosen + admin jurusan boleh melihat dokumentasi organisasi', async () => {
    for (const persona of ['PEMBIMBING', 'ADMIN_JURUSAN'] as const) {
      const res = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/dokumentasi`, { persona })
      expect(res.status).toBe(200)
    }
  })

  test.skipIf(!HAS_HARNESS)('org tanpa dokumentasi (BEM) → 200 + data kosong', async () => {
    const res = await call('GET', `/api/v1/organisasi/${F.ORG_B_ID}/dokumentasi`, { persona: 'PENGURUS_B' })
    const data = await expectData<Array<Record<string, unknown>>>(res)
    expect(data).toEqual([])
  })

  test.skipIf(!HAS_HARNESS)('mahasiswa luar (bukan anggota) → 403 FORBIDDEN + pesan jelas', async () => {
    const res = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/dokumentasi`, { persona: 'MAHASISWA_LUAR' })
    expect(res.status).toBe(403)
    const body = await json<ErrorBody>(res)
    expect(body.error.code).toBe('FORBIDDEN')
    expect(body.error.message).toContain('pengurus/anggota')
  })

  test.skipIf(!HAS_HARNESS)('pengurus org LAIN → 404 NOT_FOUND (IDOR: keberadaan disembunyikan)', async () => {
    const res = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/dokumentasi`, { persona: 'PENGURUS_B' })
    await expectError(res, 404, 'NOT_FOUND', true)
  })

  test.skipIf(!HAS_HARNESS)('organisasi tidak ada → 404 NOT_FOUND', async () => {
    const res = await call('GET', `/api/v1/organisasi/${ID_TIDAK_ADA}/dokumentasi`, { persona: 'PENGURUS_A' })
    await expectError(res, 404, 'NOT_FOUND', true)
  })
})

// ---------------------------------------------------------------------------
// Putaran perbaikan 2 — akses pengelola fasilitas ke detail organisasi
// (temuan walkthrough #11, 28 Nov 2026).
//
// KEPUTUSAN: penolakan itu RBAC YANG BENAR — JANGAN dilonggarkan.
//   - D02 GET /organisasi/{id} memang terbuka untuk semua peran login
//     (service getOrganization tidak memeriksa aktor).
//   - D03/D06/dokumentasi dikunci guard MEMBER_ROLES (routes.ts) +
//     requireCanView* (service.ts) hanya untuk pengurus/anggota org itu,
//     dosen, admin jurusan, super_admin — pengelola fasilitas & panitia
//     memang tidak termasuk (matriks: proker R tanpa mereka), dan fasilitas
//     bukan anggota/pengurus HMTI (satu-satunya organisasi).
//   - Yang diperbaiki di sini: pesan penolakannya harus JELAS (menyebut
//     siapa yang boleh melihat), bukan "Tidak punya izin" mentah — dan
//     halaman detail tidak boleh mati total karena satu seksi 403.
// ---------------------------------------------------------------------------

describe('Putaran 2 — pengelola fasilitas di detail organisasi (RBAC diputuskan: DITOLAK, pesan jelas)', () => {
  test.skipIf(!HAS_HARNESS)('D02 detail organisasi TERBUKA untuk fasilitas (200)', async () => {
    const res = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}`, { persona: 'PENGELOLA' })
    const data = await expectData<Record<string, unknown>>(res)
    expect(data.nama).toBeDefined()
  })

  test.skipIf(!HAS_HARNESS)('D03 anggota → 403 FORBIDDEN + pesan menyebut pengurus/anggota', async () => {
    const res = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/anggota`, { persona: 'PENGELOLA' })
    expect(res.status).toBe(403)
    const body = await json<ErrorBody>(res)
    expect(body.error.code).toBe('FORBIDDEN')
    expect(body.error.message).toContain('Hanya pengurus/anggota organisasi itu')
    expect(body.error.message).not.toBe('Tidak punya izin')
  })

  test.skipIf(!HAS_HARNESS)('D06 proker org itu → 403 FORBIDDEN + pesan menyebut pengurus/anggota', async () => {
    const res = await call('GET', `/api/v1/proker?organisasi_id=${F.ORG_A_ID}`, { persona: 'PENGELOLA' })
    expect(res.status).toBe(403)
    const body = await json<ErrorBody>(res)
    expect(body.error.code).toBe('FORBIDDEN')
    expect(body.error.message).toContain('Hanya pengurus/anggota organisasi itu')
  })

  test.skipIf(!HAS_HARNESS)('dokumentasi organisasi → 403 FORBIDDEN + pesan menyebut dokumentasi', async () => {
    const res = await call('GET', `/api/v1/organisasi/${F.ORG_A_ID}/dokumentasi`, { persona: 'PENGELOLA' })
    expect(res.status).toBe(403)
    const body = await json<ErrorBody>(res)
    expect(body.error.code).toBe('FORBIDDEN')
    expect(body.error.message).toContain('dokumentasi')
    expect(body.error.message).toContain('pengurus/anggota')
  })
})

// ---------------------------------------------------------------------------
// K-07 — tahap politeknik tetap `menunggu_jurusan`, TANPA enum baru.
// Label "menunggu Wakil Direktur III" adalah tanggung jawab UI (fondasi K-07);
// API diuji pada invariannya: enum tidak pernah berisi `menunggu_wadirt`.
// ---------------------------------------------------------------------------

describe('K-07 — proposal ormawa tingkat politeknik (fondasi K-07)', () => {
  test.skipIf(!HAS_HARNESS)('proker BEM (politeknik) di tahap jurusan: proposal_status tetap menunggu_jurusan', async () => {
    const data = await expectData<Record<string, unknown>>(
      await call('GET', `/api/v1/proker/${F.PROKER_MENUNGGU_JURUSAN_POLITEKNIK_ID}`, { persona: 'PENGURUS_B' }),
    )
    expect(data.proposal_status).toBe('menunggu_jurusan')
  })

  test.skipIf(!HAS_HARNESS)('TIDAK ADA nilai menunggu_wadirt di payload D08/D06/D13 untuk org politeknik', async () => {
    const detail = await call('GET', `/api/v1/proker/${F.PROKER_MENUNGGU_JURUSAN_POLITEKNIK_ID}`, {
      persona: 'PENGURUS_B',
    })
    expect(await detail.text()).not.toContain('menunggu_wadirt')
    const list = await call('GET', `/api/v1/proker?organisasi_id=${F.ORG_B_ID}`, { persona: 'PENGURUS_B' })
    const listText = await list.text()
    expect(listText).not.toContain('menunggu_wadirt')
    const parsed = JSON.parse(listText) as DataBody<Array<Record<string, unknown>>>
    for (const p of parsed.data) expect(PROPOSAL_STATUS_ENUM).toContain(p.proposal_status as (typeof PROPOSAL_STATUS_ENUM)[number])
  })

  test.skipIf(!HAS_HARNESS)('HMJ dan BEM berbagi nilai tahap yang sama (menunggu_jurusan) — bedanya hanya label UI', async () => {
    const hmj = await expectData<Record<string, unknown>>(
      await call('GET', `/api/v1/proker/${F.PROKER_MENUNGGU_JURUSAN_ID}`, { persona: 'PENGURUS_A' }),
    )
    const bem = await expectData<Record<string, unknown>>(
      await call('GET', `/api/v1/proker/${F.PROKER_MENUNGGU_JURUSAN_POLITEKNIK_ID}`, { persona: 'PENGURUS_B' }),
    )
    expect(hmj.proposal_status).toBe('menunggu_jurusan')
    expect(bem.proposal_status).toBe('menunggu_jurusan')
    expect(hmj.proposal_status).toBe(bem.proposal_status)
  })
})

// ---------------------------------------------------------------------------
// AUDIT — fondasi §1.3.6 butir 4 + UC-32: setiap mutasi menulis audit_log,
// perubahan status WAJIB mengisi sebelum/sesudah. Kolom ikut DDL
// database-schema.sql (aktor_id, aksi, entitas, entitas_id, sebelum, sesudah).
// Butuh DB terjangkau + harness (skip bila tidak ada).
// ---------------------------------------------------------------------------

async function auditRowsFor(entityId: string) {
  const sql = getSql()
  const rows = (await sql`
    SELECT id, aktor_id, aksi, entitas, entitas_id, sebelum, sesudah, created_at
    FROM audit_log WHERE entitas_id = ${entityId} ORDER BY created_at DESC
  `) as Array<Record<string, unknown>>
  return rows
}

function asObject(v: unknown): Record<string, unknown> | null {
  if (v && typeof v === 'object') return v as Record<string, unknown>
  if (typeof v === 'string') {
    try {
      return JSON.parse(v) as Record<string, unknown>
    } catch {
      return null
    }
  }
  return null
}

describe('Audit — tiap mutasi Modul D menulis audit_log', () => {
  const gate = !HAS_HARNESS || !DB_REACHABLE

  test.skipIf(gate)('D07 buat proker → ada baris audit untuk proker itu', async () => {
    const id = await buatProkerSegar({ nama: 'Proker Uji Audit D07' })
    const rows = await auditRowsFor(id)
    expect(rows.length).toBeGreaterThan(0)
    expect(rows[0].aksi).toBeTruthy()
    expect(typeof rows[0].aktor_id).toBe('string')
  })

  test.skipIf(gate)('D09 ubah status proker → audit sebelum/sesudah memuat perubahan status', async () => {
    const id = await buatProkerSegar({ nama: 'Proker Uji Audit D09' })
    await call('PATCH', `/api/v1/proker/${id}`, { persona: 'PENGURUS_A', body: { status: 'berjalan' } })
    const rows = await auditRowsFor(id)
    const perubahan = rows.find((r) => asObject(r.sesudah)?.status === 'berjalan')
    expect(perubahan).toBeDefined()
    expect(asObject(perubahan?.sebelum)?.status).toBe('rencana')
  })

  test.skipIf(gate)('D12 ajukan proposal → audit sebelum/sesudah proposal_status draft → menunggu_pembimbing', async () => {
    const id = await buatProkerSegar({ nama: 'Proker Uji Audit D12' })
    await call('POST', `/api/v1/proker/${id}/proposal/ajukan`, {
      persona: 'PENGURUS_A',
      body: { pembimbing_id: F.PEMBIMBING_ID },
    })
    const rows = await auditRowsFor(id)
    const perubahan = rows.find((r) => asObject(r.sesudah)?.proposal_status === 'menunggu_pembimbing')
    expect(perubahan).toBeDefined()
    expect(asObject(perubahan?.sebelum)?.proposal_status).toBe('draft')
  })

  test.skipIf(gate)('D13 keputusan pembimbing → audit sebelum/sesudah proposal_status ke menunggu_jurusan', async () => {
    const id = await buatProkerSegar({ nama: 'Proker Uji Audit D13' })
    await call('POST', `/api/v1/proker/${id}/proposal/ajukan`, {
      persona: 'PENGURUS_A',
      body: { pembimbing_id: F.PEMBIMBING_ID },
    })
    await call('POST', `/api/v1/proker/${id}/proposal/keputusan`, {
      persona: 'PEMBIMBING',
      body: keputusan('setuju', 'OK'),
    })
    const rows = await auditRowsFor(id)
    const perubahan = rows.find((r) => asObject(r.sesudah)?.proposal_status === 'menunggu_jurusan')
    expect(perubahan).toBeDefined()
    expect(asObject(perubahan?.sebelum)?.proposal_status).toBe('menunggu_pembimbing')
  })

  test.skipIf(gate)('D05 nonaktifkan anggota → ada baris audit untuk anggota itu', async () => {
    const res = await call('PATCH', `/api/v1/organisasi/${F.ORG_A_ID}/anggota/${F.ANGGOTA_A_ID}`, {
      persona: 'PENGURUS_A',
      body: { status_aktif: false },
    })
    expect(res.status).toBe(200)
    const rows = await auditRowsFor(F.ANGGOTA_A_ID!)
    expect(rows.length).toBeGreaterThan(0)
  })

  test.skipIf(gate)('D14 unggah dokumentasi → ada baris audit untuk dokumentasi itu', async () => {
    const res = await call('POST', `/api/v1/proker/${F.PROKER_SELESAI_ID}/dokumentasi`, {
      persona: 'PENGURUS_A',
      body: { judul: 'LPJ Uji Audit', berkas_url: 'https://contoh.invalid/lpj-audit.pdf', jenis: 'dokumen' },
    })
    expectCreated(res)
    const dokId = (await json<DataBody<{ id: string }>>(res)).data.id
    const rows = await auditRowsFor(dokId)
    expect(rows.length).toBeGreaterThan(0)
  })
})
