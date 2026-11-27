// SuperPNJ — Modul C Pengaduan (UC-22–UC-26, C101–C106) — CONTRACT TESTS.
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha. Test colocated.
// Dijalankan: `bun test src/modules/complaint/complaint.test.ts`
//   (env dummy diisi seperti `bun test` di package.json; tanpa DB hidup,
//    test yang butuh auth/DB GAGAL eksplisit sebagai "menunggu implementasi").
// Route test via `app.handle(new Request(...))` — TANPA buka port.
//
// STATUS IMPLEMENTASI saat file ini ditulis (25 Nov 2026):
//   - `modules/complaint/index.ts` masih STUB (`GET /api/v1/complaint/_stub`).
//   - TIDAK ADA route C101–C106, TIDAK ADA route `POST /api/v1/auth/login`
//     (hanya skema + plugin di `core/auth.ts`), TIDAK ADA seed akun demo.
//   - Maka SEMUA test HTTP di bawah ini ditulis terhadap KONTRAK dan saat ini
//     GAGAL — itu yang diharapkan. Test TIDAK memalsukan implementasi: tidak
//     ada mock app, tidak ada route tiruan, tidak ada service palsu.
//   - Yang sudah HIJAU sekarang: unit `sniff()` (core/upload.ts sudah ada).
//
// KONTRAK yang dipakai (sumber kanonik):
//   - openapi-integrasi.md §2.4 (C101–C106) + §1.4 (format `{data,meta}` /
//     `{error:{code,message,details}}`, kode error tertutup) + §1.5 (pagination).
//   - fondasi-sistem.md §1.3.4 (enum + transisi laporan), UC-22–UC-26.
//   - panduan-implementasi-teknis.md §3.5 (urutan + keputusan C) + §2h (upload:
//     allowlist JPEG/PNG/WebP/PDF, maks 2 MB, magic bytes, nama acak UUID).
//   - database-schema.sql: laporan / laporan_update / audit_log.
//   - security: IDOR -> 404 (bukan 403); perubahan status tanpa
//     `laporan_update` DITOLAK; tiap mutasi tulis `audit_log` + notifikasi.
//
// FIXTURE yang dibutuhkan agar test auth HIJAU (setelah C01 + seed jalan):
//   - Env (TANPA nilai rahasia di file ini — hanya nama variabel):
//       TEST_MAHASISWA_EMAIL / _PASSWORD            (pelapor A)
//       TEST_MAHASISWA_2_EMAIL / _PASSWORD          (mahasiswa lain / IDOR)
//       TEST_ADMIN_JURUSAN_EMAIL / _PASSWORD
//       TEST_PENGELOLA_FASILITAS_EMAIL / _PASSWORD  (petugas yang menangani)
//       TEST_DOSEN_EMAIL / _PASSWORD
//       TEST_DEMO_PASSWORD (fallback bila semua akun demo memakai 1 password)
//       TEST_PETUGAS_ID (UUID baris `staf` yang AKUNNYA = TEST_PENGELOLA_*;
//                        wajib berpasangan di seed, kalau tidak test petugas gagal)
//   - Helper `authHeaders()` memakai cookie fixture harness
//     (SUPERPNJ_TEST_COOKIE_*), SAMA seperti test event/organisasi/akademik.
//     JANGAN login sungguhan via POST /api/v1/auth/login di sini: login
//     memakai rotasi atomik A-05 (createSession DELETE semua sesi user itu),
//     sehingga login sebagai mahasiswa/admin_jurusan/dosen/pengelola akan
//     MENCABUT cookie fixture yang dipakai file-file test lain yang jalan
//     paralel — suite penuh merah 401 (54 fail, 26 Nov 2026). Satu-satunya
//     login sungguhan yang aman adalah sebagai akun yang TIDAK punya cookie
//     fixture (security.test.ts skenario 2 — di-skip bila DEMO_PASSWORD
//     tidak diisi, dengan alasan yang sama).
//   - Test alur (flow) membuat datanya SENDIRI via C102 — tidak bergantung
//     pada isi seed, kecuali `TEST_PETUGAS_ID` dan akun-akun di atas.
//
// PENYIMPANGAN / HAL YANG BELUM DIPUTUSKAN (butuh keputusan Lead — lihat
// laporan penyerahan; JANGAN diam-diam mengubah ekspektasi test):
//   D-1 Prefix: stub memakai `/api/v1/complaint`, OpenAPI §2.4 memakai
//       `/api/v1/laporan`. Test memakai `/api/v1/laporan` (kontrak menang).
//   D-2 Kode 401: OpenAPI §1.4 = `UNAUTHORIZED`, tapi `core/auth.ts` +
//       `core/errors.ts` memakai `UNAUTHORIZED`. Satu test khusus di C101
//       menegaskan `UNAUTHORIZED`; test 401 lain hanya menegaskan status +
//       bentuk error (supaya selisih ini terlihat di SATU tempat, bukan 6).
//   D-3 Validasi: OpenAPI §1.4 menulis 400 VALIDATION_ERROR — DITUTUP
//       rekonsiliasi 25 Nov 2026: app.ts kini memetakan ValidationError
//       Elysia -> 400. Test memakai 400.
//   D-4 Peran: OpenAPI C102 = Mahasiswa saja, tapi `PERMS['complaint.create']`
//       di `core/auth.ts` mengizinkan dosen; C104 = Admin Jurusan, tapi UC-25
//       juga mengizinkan Pengelola Fasilitas terkait. Test mengikuti OpenAPI.
//   D-5 Unduh lampiran: TIDAK ADA endpoint unduh di OpenAPI §2.4. Test memakai
//       `GET /api/v1/laporan/{id}/lampiran` (asumsi mengikuti pola streaming
//       backend §2h). Bila implementasi memakai `GET /api/v1/files/{id}`,
//       ubah SATU konstanta `LAMPIRAN` di bawah.
//   D-6 Nama field file multipart (`foto`) + nama kunci riwayat di detail
//       (`laporan_update`/`updates`/`riwayat`) + nama field analitik belum
//       ditetapkan kontrak — test memakai konstanta/helper di bawah supaya
//       perubahan nama hanya menyentuh SATU tempat.
//   D-7 `core/audit.ts` menulis kolom `actor_id/action/entity_type/meta`,
//       tapi `database-schema.sql` `audit_log` memakai
//       `aktor_id/aksi/entitas/sebelum/sesudah`. Test audit memakai SKEMA.
//   D-8 C104 status sama + pesan: panduan §3.5 mengizinkan C104 status-sama
//       sebagai pengganti C105 bila C105 dipotong; "maju saja" (§1.3.4)
//       melarangnya secara ketat. Test menegaskan 200 (ikut §3.5) —
//       butuh konfirmasi Lead bila implementasi memakai forward-only ketat.
//   D-9 C106 adalah P2 (potong pertama bila waktu habis, §3.5) — test tetap
//       ditulis, dan boleh dipotong paling dulu.
import { describe, expect, test } from 'bun:test'
// Service Modul C SUDAH ADA (Sprint 1, service.ts) — semua test HTTP jalan.
// Gate skip `complaintServiceReady` DIHAPUS 26 Nov 2026 bersama stub-nya.
import { sniff } from '../../core/upload'
import { getSql } from '../../core/db'

// `app` diimpor LAZY (dynamic import), bukan static — alasannya:
// saat file ini ditulis, `src/app.ts` TIDAK BISA dimuat karena modul
// sibling yang sedang dikerjakan paralel: `academic/routes.ts` mengimpor
// `academicService` yang tidak diekspor `academic/service.ts`, dan
// `event/service.ts` mengimpor `'../errors'` yang tidak ada (bahkan
// `src/app.test.ts` yang sudah ada pun gagal load dengan error yang sama).
// Import static akan mematikan SELURUH file ini (termasuk unit test sniff
// yang tidak butuh app). Dengan lazy import, test unit tetap jalan, dan
// test HTTP gagal dengan error modul sibling itu — yang menjadi milik
// agen modul tersebut untuk memperbaiki, BUKAN file test ini.
// Bila semua modul sibling sudah mengekspor dengan benar, ganti kembali
// ke `import { app } from '../../app'` bila diinginkan (opsional).
let appPromise: Promise<any> | null = null
async function getApp() {
  if (!appPromise) appPromise = import('../../app').then((m) => m.app)
  return appPromise
}

// ---------------------------------------------------------------------------
// Konstanta kontrak
// ---------------------------------------------------------------------------
const BASE = '/api/v1/laporan'
const ANALITIK = `${BASE}/analitik`
const LAPORAN = (id: string) => `${BASE}/${id}`
const STATUS = (id: string) => `${BASE}/${id}/status`
const UPDATES = (id: string) => `${BASE}/${id}/updates`
/** D-5: path unduh belum ada di OpenAPI §2.4 — ubah di sini bila berbeda. */
const LAMPIRAN = (id: string) => `${BASE}/${id}/lampiran`
const ME = '/api/v1/auth/me'
/** D-6: nama field file multipart — ubah di sini bila implementasi memakai nama lain. */
const FILE_FIELD = 'foto'
const MAX_FILE_BYTES = 2 * 1024 * 1024 // 2 MB — panduan §2h
const VALID_KATEGORI = ['kerusakan_fasilitas', 'kebersihan', 'pelayanan_administrasi', 'lainnya'] as const
const VALID_STATUS = ['diajukan', 'diverifikasi', 'ditindaklanjuti', 'selesai', 'ditolak'] as const
/** Transisi maju yang diizinkan — fondasi §1.3.4. */
const FORWARD: Record<string, string[]> = {
  diajukan: ['diverifikasi', 'ditolak'],
  diverifikasi: ['ditindaklanjuti', 'ditolak'],
  ditindaklanjuti: ['selesai'],
  selesai: [],
  ditolak: [],
}
const randomId = () => crypto.randomUUID()
/** UUID yang (hampir pasti) bukan laporan siapapun — untuk probe 404/IDOR. */
const ID_TIDAK_ADA = '00000000-0000-4000-8000-000000000001'

// ---------------------------------------------------------------------------
// Helper HTTP — selalu lewat app asli, tanpa port
// ---------------------------------------------------------------------------
type CallResult = { status: number; body: any; headers: Headers }
async function call(
  method: string,
  path: string,
  opts: { headers?: Record<string, string>; json?: unknown; form?: FormData } = {},
): Promise<CallResult> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) }
  let body: BodyInit | undefined
  if (opts.json !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(opts.json)
  } else if (opts.form !== undefined) {
    body = opts.form // biarkan fetch mengisi boundary multipart
  }
  const app = await getApp()
  const res = await app.handle(new Request(`http://localhost${path}`, { method, headers, body }))
  const text = await res.text()
  let parsed: any = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = text
  }
  return { status: res.status, body: parsed, headers: res.headers }
}

function expectErrorShape(body: any, code?: string) {
  expect(body).not.toBeNull()
  expect(typeof body).toBe('object')
  expect(body.error).toBeDefined()
  expect(typeof body.error.code).toBe('string')
  expect(typeof body.error.message).toBe('string')
  expect(body.error.message.length).toBeGreaterThan(0)
  if (code) expect(body.error.code).toBe(code)
}

// ---------------------------------------------------------------------------
// Auth — cookie fixture harness (SUPERPNJ_TEST_COOKIE_*); gagal = test gagal
// eksplisit (pending). JANGAN login sungguhan di sini — lihat komentar di
// atas (rotasi A-05 mencabut cookie fixture file test lain).
// ---------------------------------------------------------------------------
type Role = 'mahasiswa' | 'mahasiswa_2' | 'admin_jurusan' | 'pengelola_fasilitas' | 'dosen' | 'super_admin'
const ROLE_COOKIE: Record<Role, string> = {
  mahasiswa: 'SUPERPNJ_TEST_COOKIE_MAHASISWA',
  mahasiswa_2: 'SUPERPNJ_TEST_COOKIE_MAHASISWA_2',
  admin_jurusan: 'SUPERPNJ_TEST_COOKIE_ADMIN_JURUSAN',
  pengelola_fasilitas: 'SUPERPNJ_TEST_COOKIE_PENGELOLA',
  dosen: 'SUPERPNJ_TEST_COOKIE_DOSEN',
  super_admin: 'SUPERPNJ_TEST_COOKIE_SUPERADMIN',
}
const sessionCache = new Map<Role, Record<string, string>>()
const loginFailed = new Set<Role>()
const pendingAuth = (role: Role, detail: string) =>
  `MENUNGGU IMPLEMENTASI/FIXTURE [auth:${role}] — ${detail} ` +
  `(butuh: akun demo di-seed + env ${ROLE_COOKIE[role]} dari harness)`

async function authHeaders(role: Role): Promise<Record<string, string>> {
  if (sessionCache.has(role)) return sessionCache.get(role)!
  if (loginFailed.has(role)) throw new Error(pendingAuth(role, 'cookie fixture sudah dicoba dan kosong sebelumnya'))
  const token = Bun.env[ROLE_COOKIE[role]]
  if (!token) {
    loginFailed.add(role)
    throw new Error(pendingAuth(role, `env ${ROLE_COOKIE[role]} belum diisi`))
  }
  const h = { Cookie: `__Host-sid=${token}` }
  sessionCache.set(role, h)
  return h
}

/** ID user sendiri (untuk menegaskan scope "hanya miliknya" di C101). */
async function myId(headers: Record<string, string>): Promise<string> {
  const { status, body } = await call('GET', ME, { headers })
  expect(status).toBe(200)
  // /auth/me mengembalikan `{ user: { id }, role_aktif, roles }` TANPA
  // amplop { data } (beda dengan endpoint lain — auth.test.ts menegaskan
  // bentuk mentah itu; JANGAN "memperbaiki" /me dari sini). Terima ketiga
  // bentuk supaya helper ini tetap jalan bila /me kelak diamplopi.
  const id = (body as any)?.data?.id ?? (body as any)?.data?.user?.id ?? (body as any)?.user?.id
  expect(typeof id).toBe('string')
  return id as string
}

/** UUID staf petugas — fixture env; wajib berpasangan dengan akun pengelola. */
function requirePetugasId(): string {
  const id = Bun.env.TEST_PETUGAS_ID
  if (!id) throw new Error('MENUNGGU FIXTURE [petugas] — env TEST_PETUGAS_ID belum diisi (UUID baris staf yang akunnya = TEST_PENGELOLA_FASILITAS_EMAIL)')
  return id
}

// ---------------------------------------------------------------------------
// Helper domain Modul C (membuat data sendiri via API)
// ---------------------------------------------------------------------------
const laporanBaru = (overrides: Record<string, unknown> = {}) => ({
  kategori: 'kerusakan_fasilitas',
  lokasi: 'Gedung A, Lantai 2, Ruang Lab 3',
  deskripsi: 'AC ruangan mati total sejak pagi, ruangan panas.',
  ...overrides,
})

async function createLaporan(headers: Record<string, string>, overrides: Record<string, unknown> = {}) {
  const { status, body } = await call('POST', BASE, { headers, json: laporanBaru(overrides) })
  expect([200, 201]).toContain(status)
  expect(body?.data?.id).toBeDefined()
  expect(body?.data?.status).toBe('diajukan')
  return { id: body.data.id as string, body }
}

async function patchStatus(headers: Record<string, string>, id: string, payload: Record<string, unknown>) {
  return call('PATCH', STATUS(id), { headers, json: payload })
}

async function getDetail(headers: Record<string, string>, id: string) {
  return call('GET', LAPORAN(id), { headers })
}

/** D-6: kunci riwayat belum ditetapkan kontrak — cari di semua nama yang mungkin. */
function updatesOf(detailBody: any): any[] {
  const d = detailBody?.data ?? {}
  for (const key of ['laporan_update', 'updates', 'riwayat', 'history']) {
    if (Array.isArray(d[key])) return d[key]
  }
  return []
}

// ---------------------------------------------------------------------------
// Helper file lampiran (magic bytes asli — bukan sekadar ekstensi)
// ---------------------------------------------------------------------------
const pngBytes = (size = 64) => {
  const b = new Uint8Array(size)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52])
  return b
}
const jpegBytes = (size = 64) => {
  const b = new Uint8Array(size)
  b.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])
  return b
}
const webpBytes = (size = 64) => {
  const b = new Uint8Array(size)
  b.set([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50])
  return b
}
const pdfBytes = (size = 64) => {
  const b = new Uint8Array(size)
  b.set([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a])
  return b
}
/** .exe asli (header MZ) — dipakai untuk uji "dinamai .png/.jpg". */
const exeBytes = (size = 64) => {
  const b = new Uint8Array(size)
  b.set([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00])
  return b
}
const htmlBytes = (size = 64) => {
  const b = new Uint8Array(size)
  b.set([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e])
  return b
}
const fileOf = (name: string, bytes: Uint8Array, type: string) => new File([bytes as BlobPart], name, { type })

function formLaporan(file?: File, overrides: Record<string, unknown> = {}) {
  const fd = new FormData()
  const data = laporanBaru(overrides)
  for (const [k, v] of Object.entries(data)) fd.append(k, String(v))
  if (file) fd.append(FILE_FIELD, file)
  return fd
}

// ---------------------------------------------------------------------------
// Helper audit (DB) — memakai kolom SKEMA database-schema.sql (D-7)
// ---------------------------------------------------------------------------
let dbProbe: boolean | null = null
async function requireDb(): Promise<void> {
  if (dbProbe === true) return
  if (dbProbe === false) throw new Error('MENUNGGU FIXTURE [db] — DATABASE_URL test tidak menjangkau Postgres (audit hanya bisa diverifikasi via DB)')
  try {
    const probe = getSql()`SELECT 1 AS ok`
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout 2 detik')), 2000))
    await Promise.race([probe, timeout])
    dbProbe = true
  } catch {
    dbProbe = false
    throw new Error('MENUNGGU FIXTURE [db] — DATABASE_URL test tidak menjangkau Postgres (audit hanya bisa diverifikasi via DB)')
  }
}
async function auditRows(entitasId: string) {
  await requireDb()
  return (await getSql()`SELECT id, aksi, entitas, entitas_id, sebelum, sesudah, created_at
    FROM audit_log WHERE entitas = 'laporan' AND entitas_id = ${entitasId}
    ORDER BY created_at ASC`) as Array<Record<string, unknown>>
}

// ===========================================================================
// Prasyarat — app dapat dimuat (BLOKER saat ini: modul sibling, lihat atas)
// ===========================================================================
describe('prasyarat — app dapat dimuat', () => {
  test('import app berhasil (semua modul sibling mengekspor dengan benar)', async () => {
    const app = await getApp()
    expect(app).toBeDefined()
    expect(typeof app.handle).toBe('function')
  })
})

// ===========================================================================
// C101 — GET /api/v1/laporan (UC-23)
// ===========================================================================
describe('C101 GET /api/v1/laporan — daftar laporan', () => {
  test('tanpa login -> 401 + bentuk error OpenAPI §1.4 + header x-request-id', async () => {
    const { status, body, headers } = await call('GET', BASE)
    expect(status).toBe(401)
    expectErrorShape(body)
    expect(headers.get('x-request-id')).toBeTruthy()
  })

  test('401 memakai kode OpenAPI §1.4 UNAUTHORIZED', async () => {
    const { body } = await call('GET', BASE)
    expect(body?.error?.code).toBe('UNAUTHORIZED')
  })

  test('mahasiswa login -> 200 { data: [], meta: { page, per_page, total, total_pages } }', async () => {
    const h = await authHeaders('mahasiswa')
    const { status, body } = await call('GET', BASE, { headers: h })
    expect(status).toBe(200)
    expect(Array.isArray(body?.data)).toBe(true)
    expect(body?.meta?.page).toBeDefined()
    expect(body?.meta?.per_page).toBeDefined()
    expect(body?.meta?.total).toBeDefined()
    expect(body?.meta?.total_pages).toBeDefined()
  })

  test('mahasiswa HANYA melihat laporan miliknya (buat 1 sebagai A; daftar A berisi, daftar B tidak berisi)', async () => {
    const a = await authHeaders('mahasiswa')
    const b = await authHeaders('mahasiswa_2')
    const { id } = await createLaporan(a, { deskripsi: 'Laporan scope A — hanya A yang boleh melihat.' })
    const listA = await call('GET', BASE, { headers: a })
    expect(listA.status).toBe(200)
    expect((listA.body?.data as any[]).some((r) => r.id === id)).toBe(true)
    const listB = await call('GET', BASE, { headers: b })
    expect(listB.status).toBe(200)
    expect((listB.body?.data as any[]).some((r) => r.id === id)).toBe(false)
    // Bila daftar menyertakan pelapor_id, semuanya harus milik B sendiri.
    const idB = await myId(b)
    for (const r of listB.body?.data as any[]) {
      if (r.pelapor_id !== undefined) expect(r.pelapor_id).toBe(idB)
    }
  })

  test('admin_jurusan login -> 200 (antrean jurusannya)', async () => {
    const h = await authHeaders('admin_jurusan')
    const { status, body } = await call('GET', BASE, { headers: h })
    expect(status).toBe(200)
    expect(Array.isArray(body?.data)).toBe(true)
  })

  // RBAC FIX 28 Nov 2026: dosen kini R (matriks §3 `complaint.read`).
  test('dosen -> 200 (RBAC fix: C101 dibaca dosen, matriks complaint.read)', async () => {
    const h = await authHeaders('dosen')
    const { status, body } = await call('GET', BASE, { headers: h })
    expect(status).toBe(200)
    expect(Array.isArray(body?.data)).toBe(true)
  })

  // RBAC FIX 28 Nov 2026: pengelola kini R — TAPI ter-scope: hanya laporan
  // terkait fasilitas (fasilitas_id NOT NULL), bukan semua laporan.
  test('pengelola_fasilitas -> 200 + HANYA laporan terkait fasilitas (fasilitas_id terisi)', async () => {
    const h = await authHeaders('pengelola_fasilitas')
    const { status, body } = await call('GET', BASE, { headers: h })
    expect(status).toBe(200)
    expect(Array.isArray(body?.data)).toBe(true)
    for (const r of body?.data as any[]) expect(r.fasilitas_id).not.toBeNull()
  })

  test('filter ?status=diajukan hanya mengembalikan laporan diajukan', async () => {
    const h = await authHeaders('mahasiswa')
    const { id } = await createLaporan(h, { deskripsi: 'Filter status — laporan diajukan.' })
    const { status, body } = await call('GET', `${BASE}?status=diajukan`, { headers: h })
    expect(status).toBe(200)
    expect((body?.data as any[]).some((r) => r.id === id)).toBe(true)
    for (const r of body?.data as any[]) expect(r.status).toBe('diajukan')
  })

  test('filter ?kategori=kebersihan hanya mengembalikan kategori itu', async () => {
    const h = await authHeaders('mahasiswa')
    const bersih = await createLaporan(h, { kategori: 'kebersihan', deskripsi: 'Filter kategori — kebersihan.' })
    await createLaporan(h, { kategori: 'kerusakan_fasilitas', deskripsi: 'Filter kategori — bukan kebersihan.' })
    const { status, body } = await call('GET', `${BASE}?kategori=kebersihan`, { headers: h })
    expect(status).toBe(200)
    expect((body?.data as any[]).some((r) => r.id === bersih.id)).toBe(true)
    for (const r of body?.data as any[]) expect(r.kategori).toBe('kebersihan')
  })

  test('sort=-created_at mengembalikan yang terbaru dulu', async () => {
    const h = await authHeaders('mahasiswa')
    const pertama = await createLaporan(h, { deskripsi: 'Sort — laporan pertama (lebih lama).' })
    const kedua = await createLaporan(h, { deskripsi: 'Sort — laporan kedua (lebih baru).' })
    const { status, body } = await call('GET', `${BASE}?sort=-created_at`, { headers: h })
    expect(status).toBe(200)
    const rows = body?.data as any[]
    const i1 = rows.findIndex((r) => r.id === pertama.id)
    const i2 = rows.findIndex((r) => r.id === kedua.id)
    expect(i1).toBeGreaterThanOrEqual(0)
    expect(i2).toBeGreaterThanOrEqual(0)
    expect(i2).toBeLessThan(i1) // yang baru dibuat muncul lebih dulu
  })

  test('filter ?status=tidak_valid -> 400 VALIDATION_ERROR', async () => {
    const h = await authHeaders('mahasiswa')
    const { status, body } = await call('GET', `${BASE}?status=tidak_valid`, { headers: h })
    expect(status).toBe(400)
    expectErrorShape(body, 'VALIDATION_ERROR')
  })
})

// ===========================================================================
// C102 — POST /api/v1/laporan (UC-22)
// ===========================================================================
describe('C102 POST /api/v1/laporan — buat laporan', () => {
  test('tanpa login -> 401', async () => {
    const { status, body } = await call('POST', BASE, { json: laporanBaru() })
    expect(status).toBe(401)
    expectErrorShape(body)
  })

  test('mahasiswa sukses (JSON, tanpa foto — foto OPSIONAL §3.5) -> status awal diajukan', async () => {
    const h = await authHeaders('mahasiswa')
    const { status, body } = await call('POST', BASE, { headers: h, json: laporanBaru() })
    expect([200, 201]).toContain(status)
    expect(body?.data?.id).toBeDefined()
    expect(body?.data?.status).toBe('diajukan')
    expect(body?.data?.kategori).toBe('kerusakan_fasilitas')
    expect(body?.data?.lokasi).toBe('Gedung A, Lantai 2, Ruang Lab 3')
    expect(body?.data?.deskripsi).toContain('AC ruangan mati')
    expect(body?.data?.created_at).toBeDefined()
  })

  test('multipart + foto PNG valid (magic bytes PNG) -> sukses + foto tercatat', async () => {
    const h = await authHeaders('mahasiswa')
    const fd = formLaporan(fileOf('foto.png', pngBytes(), 'image/png'))
    const { status, body } = await call('POST', BASE, { headers: h, form: fd })
    expect([200, 201]).toContain(status)
    expect(body?.data?.status).toBe('diajukan')
    const foto = body?.data?.foto_url ?? body?.data?.foto ?? body?.data?.lampiran_url ?? body?.data?.file_url
    expect(typeof foto).toBe('string')
    expect(foto.length).toBeGreaterThan(0)
  })

  test('multipart + foto JPEG valid -> sukses', async () => {
    const h = await authHeaders('mahasiswa')
    const fd = formLaporan(fileOf('foto.jpg', jpegBytes(), 'image/jpeg'))
    const { status, body } = await call('POST', BASE, { headers: h, form: fd })
    expect([200, 201]).toContain(status)
    expect(body?.data?.status).toBe('diajukan')
  })

  test('multipart + foto WebP valid -> sukses', async () => {
    const h = await authHeaders('mahasiswa')
    const fd = formLaporan(fileOf('foto.webp', webpBytes(), 'image/webp'))
    const { status, body } = await call('POST', BASE, { headers: h, form: fd })
    expect([200, 201]).toContain(status)
    expect(body?.data?.status).toBe('diajukan')
  })

  test('multipart + dokumen PDF valid (allowlist §2h) -> sukses', async () => {
    const h = await authHeaders('mahasiswa')
    const fd = formLaporan(fileOf('dokumen.pdf', pdfBytes(), 'application/pdf'))
    const { status, body } = await call('POST', BASE, { headers: h, form: fd })
    expect([200, 201]).toContain(status)
    expect(body?.data?.status).toBe('diajukan')
  })

  test('file TEPAT 2 MB (batas inklusif §2h) -> sukses', async () => {
    const h = await authHeaders('mahasiswa')
    const fd = formLaporan(fileOf('foto.png', pngBytes(MAX_FILE_BYTES), 'image/png'))
    const { status, body } = await call('POST', BASE, { headers: h, form: fd })
    expect([200, 201]).toContain(status)
    expect(body?.data?.status).toBe('diajukan')
  })

  test('kategori kosong -> 400 + details menyebut kategori', async () => {
    const h = await authHeaders('mahasiswa')
    const { status, body } = await call('POST', BASE, { headers: h, json: laporanBaru({ kategori: '' }) })
    expect(status).toBe(400)
    expectErrorShape(body, 'VALIDATION_ERROR')
    if (Array.isArray(body?.error?.details)) {
      expect(body.error.details.some((d: any) => d.field === 'kategori')).toBe(true)
    }
  })

  test('deskripsi kosong -> 400', async () => {
    const h = await authHeaders('mahasiswa')
    const { status, body } = await call('POST', BASE, { headers: h, json: laporanBaru({ deskripsi: '' }) })
    expect(status).toBe(400)
    expectErrorShape(body, 'VALIDATION_ERROR')
  })

  test('lokasi kosong -> 400', async () => {
    const h = await authHeaders('mahasiswa')
    const { status, body } = await call('POST', BASE, { headers: h, json: laporanBaru({ lokasi: '' }) })
    expect(status).toBe(400)
    expectErrorShape(body, 'VALIDATION_ERROR')
  })

  test('kategori di luar enum -> 400', async () => {
    const h = await authHeaders('mahasiswa')
    const { status, body } = await call('POST', BASE, { headers: h, json: laporanBaru({ kategori: 'kerusakan_parah' }) })
    expect(status).toBe(400)
    expectErrorShape(body, 'VALIDATION_ERROR')
  })

  test('admin_jurusan membuat laporan -> 403 (C102 hanya Mahasiswa)', async () => {
    const h = await authHeaders('admin_jurusan')
    const { status, body } = await call('POST', BASE, { headers: h, json: laporanBaru() })
    expect(status).toBe(403)
    expectErrorShape(body, 'FORBIDDEN')
  })

  test('dosen membuat laporan -> 403 (C102 hanya Mahasiswa; D-4: PERMS auth.ts mengizinkan dosen — kontrak yang dipakai)', async () => {
    const h = await authHeaders('dosen')
    const { status, body } = await call('POST', BASE, { headers: h, json: laporanBaru() })
    expect(status).toBe(403)
    expectErrorShape(body, 'FORBIDDEN')
  })

  test('.exe yang dinamai .png (header MZ, content-type image/png) -> 415 VALIDATION_ERROR', async () => {
    const h = await authHeaders('mahasiswa')
    const fd = formLaporan(fileOf('foto.png', exeBytes(), 'image/png'))
    const { status, body } = await call('POST', BASE, { headers: h, form: fd })
    expect(status).toBe(415)
    expectErrorShape(body, 'VALIDATION_ERROR')
  })

  test('.exe yang dinamai .jpg (header MZ, content-type image/jpeg) -> 415 (jangan percaya ekstensi/Content-Type)', async () => {
    const h = await authHeaders('mahasiswa')
    const fd = formLaporan(fileOf('foto.jpg', exeBytes(), 'image/jpeg'))
    const { status, body } = await call('POST', BASE, { headers: h, form: fd })
    expect(status).toBe(415)
    expectErrorShape(body, 'VALIDATION_ERROR')
  })

  test('HTML yang dinamai .png -> 415', async () => {
    const h = await authHeaders('mahasiswa')
    const fd = formLaporan(fileOf('foto.png', htmlBytes(), 'image/png'))
    const { status, body } = await call('POST', BASE, { headers: h, form: fd })
    expect(status).toBe(415)
    expectErrorShape(body, 'VALIDATION_ERROR')
  })

  test('file > 2 MB (2 MB + 1 byte) -> DITOLAK (bukan 201)', async () => {
    const h = await authHeaders('mahasiswa')
    const fd = formLaporan(fileOf('foto.png', pngBytes(MAX_FILE_BYTES + 1), 'image/png'))
    const { status, body } = await call('POST', BASE, { headers: h, form: fd })
    expect([400, 413]).toContain(status)
    expect(status).not.toBe(201)
    expectErrorShape(body)
  })

  test('fasilitas_id yang tidak ada -> 404 atau 400 (bukan 201, bukan error mentah DB)', async () => {
    const h = await authHeaders('mahasiswa')
    const { status, body } = await call('POST', BASE, {
      headers: h,
      json: laporanBaru({ fasilitas_id: ID_TIDAK_ADA }),
    })
    expect([404, 400]).toContain(status)
    expectErrorShape(body)
  })

  test('kirim dua kali (anti-duplikasi UC-22) -> hanya satu laporan: 409 DUPLICATE atau id yang sama', async () => {
    const h = await authHeaders('mahasiswa')
    const payload = laporanBaru({ deskripsi: 'Anti-duplikasi — kirim ganda, satu laporan.' })
    const r1 = await call('POST', BASE, { headers: h, json: payload })
    expect([200, 201]).toContain(r1.status)
    const r2 = await call('POST', BASE, { headers: h, json: payload })
    const sameId = r2.body?.data?.id === r1.body?.data?.id
    expect(r2.status === 409 || sameId).toBe(true)
    if (r2.status === 409) expectErrorShape(r2.body, 'DUPLICATE')
  })
})

// ===========================================================================
// C103 — GET /api/v1/laporan/{id} (UC-23 — tracking)
// ===========================================================================
describe('C103 GET /api/v1/laporan/{id} — detail + riwayat tracking', () => {
  test('tanpa login -> 401', async () => {
    const { status, body } = await call('GET', LAPORAN(ID_TIDAK_ADA))
    expect(status).toBe(401)
    expectErrorShape(body)
  })

  test('pelapor membaca laporan miliknya -> 200 + riwayat laporan_update berisi baris awal diajukan', async () => {
    const h = await authHeaders('mahasiswa')
    const { id } = await createLaporan(h, { deskripsi: 'Detail milik sendiri — tracking.' })
    const { status, body } = await getDetail(h, id)
    expect(status).toBe(200)
    expect(body?.data?.id).toBe(id)
    expect(body?.data?.status).toBe('diajukan')
    const rows = updatesOf(body)
    expect(rows.length).toBeGreaterThanOrEqual(1)
    expect(rows[0].status_baru).toBe('diajukan')
    expect(typeof rows[0].pesan).toBe('string')
    expect(rows[0].created_at).toBeDefined()
  })

  test('mahasiswa LAIN membaca laporan orang -> 404 IDOR (bukan 403, demi privasi — §2d)', async () => {
    const a = await authHeaders('mahasiswa')
    const b = await authHeaders('mahasiswa_2')
    const { id } = await createLaporan(a, { deskripsi: 'IDOR detail — milik A, dibaca B.' })
    const { status, body } = await getDetail(b, id)
    expect(status).toBe(404)
    expectErrorShape(body, 'NOT_FOUND')
  })

  test('id UUID yang tidak ada -> 404', async () => {
    const h = await authHeaders('mahasiswa')
    const { status, body } = await getDetail(h, ID_TIDAK_ADA)
    expect(status).toBe(404)
    expectErrorShape(body, 'NOT_FOUND')
  })

  test('id bukan UUID -> 404 atau 400 (bukan 500)', async () => {
    const h = await authHeaders('mahasiswa')
    const { status, body } = await getDetail(h, 'bukan-uuid')
    expect([404, 400]).toContain(status)
    expectErrorShape(body)
  })

  test('admin_jurusan membaca laporan antreannya -> 200', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'Detail dibaca admin jurusan.' })
    const { status, body } = await getDetail(a, id)
    expect(status).toBe(200)
    expect(body?.data?.id).toBe(id)
  })

  test('petugas yang DITUGASKAN membaca laporan itu -> 200', async () => {
    const petugasId = requirePetugasId()
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const p = await authHeaders('pengelola_fasilitas')
    const { id } = await createLaporan(m, { deskripsi: 'Detail dibaca petugas yang ditugaskan.' })
    const v = await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Diverifikasi, akan ditugaskan.' })
    expect(v.status).toBe(200)
    const t = await patchStatus(a, id, { status: 'ditindaklanjuti', pesan: 'Ditugaskan ke petugas.', petugas_id: petugasId })
    expect(t.status).toBe(200)
    const { status, body } = await getDetail(p, id)
    expect(status).toBe(200)
    expect(body?.data?.id).toBe(id)
    expect(body?.data?.petugas_id).toBe(petugasId)
  })

  test('pengelola fasilitas yang BUKAN penanggung jawab -> 404 (di luar lingkup)', async () => {
    const m = await authHeaders('mahasiswa')
    const p = await authHeaders('pengelola_fasilitas')
    const { id } = await createLaporan(m, { deskripsi: 'Detail dibaca pengelola lain.' })
    const { status, body } = await getDetail(p, id)
    expect(status).toBe(404)
    expectErrorShape(body, 'NOT_FOUND')
  })

  // RBAC FIX 28 Nov 2026: dosen kini R (matriks §3 `complaint.read`) —
  // detail laporan apa pun bisa dibaca dosen.
  test('dosen membaca detail laporan -> 200 (RBAC fix: dosen pembaca C103)', async () => {
    const m = await authHeaders('mahasiswa')
    const d = await authHeaders('dosen')
    const { id } = await createLaporan(m, { deskripsi: 'Detail dibaca dosen.' })
    const { status, body } = await getDetail(d, id)
    expect(status).toBe(200)
    expect(body?.data?.id).toBe(id)
  })
})

// ===========================================================================
// C104 — PATCH /api/v1/laporan/{id}/status (UC-24, UC-25)
// ===========================================================================
describe('C104 PATCH /api/v1/laporan/{id}/status — ubah status', () => {
  test('tanpa login -> 401', async () => {
    const { status, body } = await patchStatus({}, ID_TIDAK_ADA, { status: 'diverifikasi', pesan: 'x' })
    expect(status).toBe(401)
    expectErrorShape(body)
  })

  test('pelapor (mahasiswa) mengubah status -> 403 (perubahan status oleh pelapor dilarang §1.3.4)', async () => {
    const h = await authHeaders('mahasiswa')
    const { id } = await createLaporan(h, { deskripsi: 'C104 oleh pelapor — harus ditolak.' })
    const { status, body } = await patchStatus(h, id, { status: 'diverifikasi', pesan: 'Saya verifikasi sendiri.' })
    expect(status).toBe(403)
    expectErrorShape(body, 'FORBIDDEN')
  })

  test('admin: diajukan -> diverifikasi + pesan -> 200 + status berubah (terlihat di detail)', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C104 verifikasi happy path.' })
    const { status, body } = await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Laporan valid, diteruskan.' })
    expect(status).toBe(200)
    expect(body?.data?.status).toBe('diverifikasi')
    const detail = await getDetail(a, id)
    expect(detail.body?.data?.status).toBe('diverifikasi')
    expect(updatesOf(detail.body).some((u) => u.status_baru === 'diverifikasi')).toBe(true)
  })

  test('perubahan status TANPA pesan (tanpa laporan_update) -> 400 DITOLAK', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C104 tanpa pesan — harus ditolak.' })
    const { status, body } = await patchStatus(a, id, { status: 'diverifikasi' })
    expect(status).toBe(400)
    expectErrorShape(body, 'VALIDATION_ERROR')
  })

  test('perubahan status dengan pesan KOSONG / spasi saja -> 400', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C104 pesan kosong — harus ditolak.' })
    const { status, body } = await patchStatus(a, id, { status: 'diverifikasi', pesan: '   ' })
    expect(status).toBe(400)
    expectErrorShape(body, 'VALIDATION_ERROR')
  })

  test('lompat tahap diajukan -> ditindaklanjuti -> 422 INVALID_TRANSITION', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C104 lompat tahap — harus ditolak.' })
    const { status, body } = await patchStatus(a, id, { status: 'ditindaklanjuti', pesan: 'Langsung ditindaklanjuti.', petugas_id: requirePetugasId() })
    expect(status).toBe(422)
    expectErrorShape(body, 'INVALID_TRANSITION')
  })

  test('lompat tahap diajukan -> selesai -> 422 INVALID_TRANSITION', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C104 lompat ke selesai — harus ditolak.' })
    const { status, body } = await patchStatus(a, id, { status: 'selesai', pesan: 'Langsung selesai.' })
    expect(status).toBe(422)
    expectErrorShape(body, 'INVALID_TRANSITION')
  })

  test('bergerak MUNDUR ditindaklanjuti -> diverifikasi -> 422 INVALID_TRANSITION', async () => {
    const petugasId = requirePetugasId()
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C104 mundur — harus ditolak.' })
    expect((await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Verifikasi.' })).status).toBe(200)
    expect((await patchStatus(a, id, { status: 'ditindaklanjuti', pesan: 'Ditugaskan.', petugas_id: petugasId })).status).toBe(200)
    const { status, body } = await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Kembali ke verifikasi.' })
    expect(status).toBe(422)
    expectErrorShape(body, 'INVALID_TRANSITION')
  })

  test('dari terminal selesai -> diverifikasi -> 422 INVALID_TRANSITION', async () => {
    const petugasId = requirePetugasId()
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C104 dari terminal — harus ditolak.' })
    expect((await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Verifikasi.' })).status).toBe(200)
    expect((await patchStatus(a, id, { status: 'ditindaklanjuti', pesan: 'Ditugaskan.', petugas_id: petugasId })).status).toBe(200)
    expect((await patchStatus(a, id, { status: 'selesai', pesan: 'Selesai diperbaiki.' })).status).toBe(200)
    const { status, body } = await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Dibuka lagi.' })
    expect(status).toBe(422)
    expectErrorShape(body, 'INVALID_TRANSITION')
  })

  test('ditolak TANPA alasan_penolakan -> 400 (CHECK skema: ditolak wajib beralasan)', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C104 tolak tanpa alasan — harus ditolak.' })
    const { status, body } = await patchStatus(a, id, { status: 'ditolak', pesan: 'Ditolak.' })
    expect(status).toBe(400)
    expectErrorShape(body, 'VALIDATION_ERROR')
  })

  test('ditolak + alasan_penolakan -> 200; lalu ditolak -> diverifikasi -> 422 (terminal)', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C104 tolak beralasan.' })
    const r1 = await patchStatus(a, id, { status: 'ditolak', pesan: 'Duplikat laporan lain.', alasan_penolakan: 'Duplikat laporan #123.' })
    expect(r1.status).toBe(200)
    expect(r1.body?.data?.status).toBe('ditolak')
    const r2 = await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Dihidupkan lagi.' })
    expect(r2.status).toBe(422)
    expectErrorShape(r2.body, 'INVALID_TRANSITION')
  })

  test('ditindaklanjuti TANPA petugas_id -> 400 (CHECK skema: ditindaklanjuti/selesai wajib petugas)', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C104 tugaskan tanpa petugas — harus ditolak.' })
    expect((await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Verifikasi.' })).status).toBe(200)
    const { status, body } = await patchStatus(a, id, { status: 'ditindaklanjuti', pesan: 'Ditugaskan.' })
    expect(status).toBe(400)
    expectErrorShape(body, 'VALIDATION_ERROR')
  })

  test('ditindaklanjuti + petugas_id BOGUS -> 404 atau 422', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C104 petugas bogus.' })
    expect((await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Verifikasi.' })).status).toBe(200)
    const { status, body } = await patchStatus(a, id, { status: 'ditindaklanjuti', pesan: 'Ditugaskan.', petugas_id: ID_TIDAK_ADA })
    expect([404, 400]).toContain(status)
    expectErrorShape(body)
  })

  test('ditindaklanjuti + petugas_id valid + eta -> 200 + petugas_id dan eta tercatat', async () => {
    const petugasId = requirePetugasId()
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C104 tugaskan happy path.' })
    expect((await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Verifikasi.' })).status).toBe(200)
    const { status, body } = await patchStatus(a, id, {
      status: 'ditindaklanjuti',
      pesan: 'Ditugaskan ke petugas.',
      petugas_id: petugasId,
      eta: '2026-11-27T10:00:00+07:00',
    })
    expect(status).toBe(200)
    expect(body?.data?.status).toBe('ditindaklanjuti')
    expect(body?.data?.petugas_id).toBe(petugasId)
    if (body?.data?.eta !== undefined) expect(String(body.data.eta)).toContain('2026-11-27')
  })

  test('status tidak dikenal (mis. "diproses" — bukan enum §1.3.4) -> 400', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C104 status tak dikenal.' })
    const { status, body } = await patchStatus(a, id, { status: 'diproses', pesan: 'Diproses.' })
    expect(status).toBe(400)
    expectErrorShape(body, 'VALIDATION_ERROR')
  })

  test('id tidak ada (admin) -> 404', async () => {
    const a = await authHeaders('admin_jurusan')
    const { status, body } = await patchStatus(a, ID_TIDAK_ADA, { status: 'diverifikasi', pesan: 'x' })
    expect(status).toBe(404)
    expectErrorShape(body, 'NOT_FOUND')
  })

  test('transisi GAGAL (422) TIDAK mengubah status — detail tetap diajukan', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C104 gagal harus atomik.' })
    const r = await patchStatus(a, id, { status: 'selesai', pesan: 'Lompat — harus gagal.' })
    expect(r.status).toBe(422)
    const detail = await getDetail(a, id)
    expect(detail.body?.data?.status).toBe('diajukan')
    expect(updatesOf(detail.body).filter((u) => u.status_baru === 'selesai')).toHaveLength(0)
  })

  test('status SAMA + pesan -> 200 (D-8: pengganti C105 bila C105 dipotong, §3.5)', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C104 status sama + pesan.' })
    const { status, body } = await patchStatus(a, id, { status: 'diajukan', pesan: 'Catatan tambahan tanpa pindah status.' })
    expect(status).toBe(200)
    expect(body?.data?.status).toBe('diajukan')
    const detail = await getDetail(a, id)
    expect(updatesOf(detail.body).some((u) => u.pesan === 'Catatan tambahan tanpa pindah status.')).toBe(true)
  })

  test('pengelola fasilitas mengubah laporan TANPA fasilitas terkait -> 403 atau 404 (di luar kelolaannya, UC-25)', async () => {
    const m = await authHeaders('mahasiswa')
    const p = await authHeaders('pengelola_fasilitas')
    const { id } = await createLaporan(m, { deskripsi: 'C104 pengelola di luar lingkup.' })
    const { status, body } = await patchStatus(p, id, { status: 'diverifikasi', pesan: 'Verifikasi oleh pengelola.' })
    expect([403, 404]).toContain(status)
    expectErrorShape(body)
  })
})

// ===========================================================================
// C105 — POST /api/v1/laporan/{id}/updates (UC-25)
// ===========================================================================
describe('C105 POST /api/v1/laporan/{id}/updates — tambah update tanpa ubah status', () => {
  test('tanpa login -> 401', async () => {
    const { status, body } = await call('POST', UPDATES(ID_TIDAK_ADA), { json: { pesan: 'x' } })
    expect(status).toBe(401)
    expectErrorShape(body)
  })

  test('admin tambah update -> 200/201, status laporan TETAP, riwayat bertambah', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C105 admin update.' })
    const before = updatesOf((await getDetail(a, id)).body).length
    const { status, body } = await call('POST', UPDATES(id), { headers: a, json: { pesan: 'Teknisi sudah dihubungi, estimasi besok.' } })
    expect([200, 201]).toContain(status)
    const detail = await getDetail(a, id)
    expect(detail.body?.data?.status).toBe('diajukan')
    const rows = updatesOf(detail.body)
    expect(rows.length).toBe(before + 1)
    expect(rows.some((u) => u.pesan === 'Teknisi sudah dihubungi, estimasi besok.')).toBe(true)
  })

  test('petugas yang DITUGASKAN tambah update -> 200/201', async () => {
    const petugasId = requirePetugasId()
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const p = await authHeaders('pengelola_fasilitas')
    const { id } = await createLaporan(m, { deskripsi: 'C105 petugas update.' })
    expect((await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Verifikasi.' })).status).toBe(200)
    expect((await patchStatus(a, id, { status: 'ditindaklanjuti', pesan: 'Ditugaskan.', petugas_id: petugasId })).status).toBe(200)
    const { status } = await call('POST', UPDATES(id), { headers: p, json: { pesan: 'Spare part sudah datang, perbaikan dimulai.' } })
    expect([200, 201]).toContain(status)
  })

  test('pelapor tambah update -> 403 (C105 hanya admin/petugas)', async () => {
    const h = await authHeaders('mahasiswa')
    const { id } = await createLaporan(h, { deskripsi: 'C105 oleh pelapor — harus ditolak.' })
    const { status, body } = await call('POST', UPDATES(id), { headers: h, json: { pesan: 'Update dari pelapor.' } })
    expect(status).toBe(403)
    expectErrorShape(body, 'FORBIDDEN')
  })

  test('mahasiswa LAIN tambah update -> 404 IDOR', async () => {
    const a = await authHeaders('mahasiswa')
    const b = await authHeaders('mahasiswa_2')
    const { id } = await createLaporan(a, { deskripsi: 'C105 IDOR.' })
    const { status, body } = await call('POST', UPDATES(id), { headers: b, json: { pesan: 'Update orang lain.' } })
    expect(status).toBe(404)
    expectErrorShape(body, 'NOT_FOUND')
  })

  test('pesan kosong -> 400', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C105 pesan kosong.' })
    const { status, body } = await call('POST', UPDATES(id), { headers: a, json: { pesan: '' } })
    expect(status).toBe(400)
    expectErrorShape(body, 'VALIDATION_ERROR')
  })

  test('id tidak ada -> 404', async () => {
    const a = await authHeaders('admin_jurusan')
    const { status, body } = await call('POST', UPDATES(ID_TIDAK_ADA), { headers: a, json: { pesan: 'x' } })
    expect(status).toBe(404)
    expectErrorShape(body, 'NOT_FOUND')
  })

  test('update + foto progres PNG valid -> 200/201 + lampiran tercatat', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C105 foto progres.' })
    const fd = new FormData()
    fd.append('pesan', 'AC baru sudah terpasang, foto terlampir.')
    fd.append(FILE_FIELD, fileOf('progres.png', pngBytes(), 'image/png'))
    const { status, body } = await call('POST', UPDATES(id), { headers: a, form: fd })
    expect([200, 201]).toContain(status)
    const lampiran = body?.data?.lampiran_url ?? body?.data?.foto_url ?? body?.data?.lampiran ?? body?.data?.foto
    if (lampiran !== undefined) expect(String(lampiran).length).toBeGreaterThan(0)
    const detail = await getDetail(a, id)
    expect(updatesOf(detail.body).some((u) => u.pesan === 'AC baru sudah terpasang, foto terlampir.')).toBe(true)
  })

  test('update + .exe dinamai .png -> 415', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'C105 exe.' })
    const fd = new FormData()
    fd.append('pesan', 'Foto progres.')
    fd.append(FILE_FIELD, fileOf('progres.png', exeBytes(), 'image/png'))
    const { status, body } = await call('POST', UPDATES(id), { headers: a, form: fd })
    expect(status).toBe(415)
    expectErrorShape(body, 'VALIDATION_ERROR')
  })
})

// ===========================================================================
// C106 — GET /api/v1/laporan/analitik (UC-26, P2 — potong pertama, D-9)
// ===========================================================================
describe('C106 GET /api/v1/laporan/analitik — analitik sederhana', () => {
  test('tanpa login -> 401', async () => {
    const { status, body } = await call('GET', ANALITIK)
    expect(status).toBe(401)
    expectErrorShape(body)
  })

  test('mahasiswa -> 403 (C106 hanya Admin Jurusan + Super Admin)', async () => {
    const h = await authHeaders('mahasiswa')
    const { status, body } = await call('GET', ANALITIK, { headers: h })
    expect(status).toBe(403)
    expectErrorShape(body, 'FORBIDDEN')
    // Pesan harus menyebut KEDUA peran yang boleh (kosmetik, 28 Nov 2026):
    // super_admin juga boleh melihat analitik (200), bukan hanya admin.
    expect(body?.error?.message).toBe('Hanya Admin Jurusan dan Super Admin yang boleh melihat analitik laporan')
  })

  // RBAC FIX 28 Nov 2026: super_admin kini boleh melihat analitik (matriks `*`).
  test('super_admin -> 200 (RBAC fix: analitik dibaca super_admin)', async () => {
    const h = await authHeaders('super_admin')
    const { status, body } = await call('GET', ANALITIK, { headers: h })
    expect(status).toBe(200)
    expect(body?.data).toBeDefined()
  })

  test('admin -> 200, BUKAN 404 (rute /analitik tidak tertukar dengan /{id}), data berisi agregat', async () => {
    const h = await authHeaders('admin_jurusan')
    const { status, body } = await call('GET', ANALITIK, { headers: h })
    expect(status).toBe(200)
    expect(body?.data).toBeDefined()
    expect(typeof body.data).toBe('object')
    // Nama field agregat belum ditetapkan kontrak (D-6) — tegaskan setidaknya
    // ada agregat per kategori ATAU total; bila implementasi menamai berbeda,
    // test ini yang menunjukkan selisih penamaannya.
    const keys = Object.keys(body.data)
    expect(keys.some((k) => /kategori/i.test(k)) || keys.some((k) => /total/i.test(k))).toBe(true)
  })

  test('admin: angka konsisten dengan laporan yang dibuat (total/per-kategori ikut bertambah)', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    await createLaporan(m, { kategori: 'kebersihan', deskripsi: 'Analitik — kebersihan 1.' })
    await createLaporan(m, { kategori: 'kebersihan', deskripsi: 'Analitik — kebersihan 2.' })
    const { status, body } = await call('GET', ANALITIK, { headers: a })
    expect(status).toBe(200)
    const data = body?.data ?? {}
    const perKategori = data.per_kategori ?? data.kategori ?? data.perKategori ?? null
    if (perKategori && typeof perKategori === 'object') {
      const nilai = Array.isArray(perKategori)
        ? (perKategori.find((x: any) => x.kategori === 'kebersihan')?.jumlah ?? perKategori.find((x: any) => x.kategori === 'kebersihan')?.total)
        : (perKategori.kebersihan ?? perKategori['kebersihan']?.jumlah)
      if (nilai !== undefined) expect(Number(nilai)).toBeGreaterThanOrEqual(2)
    }
    if (typeof data.total === 'number') expect(data.total).toBeGreaterThanOrEqual(2)
  })
})

// ===========================================================================
// Tracking — riwayat laporan_update LENGKAP end-to-end (UC-23, inti Modul C)
// ===========================================================================
describe('Tracking — riwayat laporan_update lengkap', () => {
  test('alur penuh: diajukan -> diverifikasi -> update -> ditindaklanjuti -> selesai; detail menampilkan SEMUA baris berurutan', async () => {
    const petugasId = requirePetugasId()
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'Tracking penuh — AC Lab 3.' })
    expect((await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Laporan valid.' })).status).toBe(200)
    const up = await call('POST', UPDATES(id), { headers: a, json: { pesan: 'Teknisi dijadwalkan besok pagi.' } })
    expect([200, 201]).toContain(up.status)
    expect((await patchStatus(a, id, { status: 'ditindaklanjuti', pesan: 'Teknisi berangkat.', petugas_id: petugasId, eta: '2026-11-27T09:00:00+07:00' })).status).toBe(200)
    expect((await patchStatus(a, id, { status: 'selesai', pesan: 'AC sudah dingin kembali.' })).status).toBe(200)

    const { status, body } = await getDetail(m, id)
    expect(status).toBe(200)
    expect(body?.data?.status).toBe('selesai')
    expect(body?.data?.petugas_id).toBe(petugasId)
    const rows = updatesOf(body)
    expect(rows.length).toBeGreaterThanOrEqual(4)
    const urutan = rows.map((u) => u.status_baru)
    for (const s of ['diajukan', 'diverifikasi', 'ditindaklanjuti', 'selesai']) {
      expect(urutan).toContain(s)
    }
    // Urutan kronologis: tiap status muncul setelah pendahulunya.
    expect(urutan.indexOf('diajukan')).toBeLessThan(urutan.indexOf('diverifikasi'))
    expect(urutan.indexOf('diverifikasi')).toBeLessThan(urutan.indexOf('ditindaklanjuti'))
    expect(urutan.indexOf('ditindaklanjuti')).toBeLessThan(urutan.indexOf('selesai'))
    // Tiap baris punya pesan + created_at + penulis (id/peran).
    for (const u of rows) {
      expect(typeof u.pesan).toBe('string')
      expect(u.pesan.length).toBeGreaterThan(0)
      expect(u.created_at).toBeDefined()
      expect(u.penulis_id ?? u.penulis ?? u.penulis_peran ?? u.actor_id).toBeDefined()
    }
    // created_at tidak mundur.
    const times = rows.map((u) => new Date(u.created_at).getTime())
    for (let i = 1; i < times.length; i++) expect(times[i]).toBeGreaterThanOrEqual(times[i - 1])
  })
})

// ===========================================================================
// Unduh lampiran — hanya pelapor + petugas yang menangani (D-5)
// ===========================================================================
describe('Unduh lampiran — GET /api/v1/laporan/{id}/lampiran', () => {
  async function download(headers: Record<string, string> | undefined, id: string) {
    const app = await getApp()
    const res = await app.handle(
      new Request(`http://localhost${LAMPIRAN(id)}`, { headers: headers ?? {} }),
    )
    return res
  }

  test('tanpa login -> 401', async () => {
    const res = await download(undefined, ID_TIDAK_ADA)
    expect(res.status).toBe(401)
    const body = (await res.json()) as any
    expectErrorShape(body)
  })

  test('pelapor mengunduh lampiran laporan miliknya -> 200 + content-type image/png', async () => {
    const h = await authHeaders('mahasiswa')
    const fd = formLaporan(fileOf('foto.png', pngBytes(), 'image/png'), { deskripsi: 'Unduh oleh pelapor.' })
    const created = await call('POST', BASE, { headers: h, form: fd })
    expect([200, 201]).toContain(created.status)
    const res = await download(h, created.body.data.id as string)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('image/png')
    const buf = await res.arrayBuffer()
    expect(buf.byteLength).toBeGreaterThan(0)
  })

  test('petugas yang MENANGANI mengunduh lampiran -> 200', async () => {
    const petugasId = requirePetugasId()
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const p = await authHeaders('pengelola_fasilitas')
    const fd = formLaporan(fileOf('foto.png', pngBytes(), 'image/png'), { deskripsi: 'Unduh oleh petugas.' })
    const created = await call('POST', BASE, { headers: m, form: fd })
    expect([200, 201]).toContain(created.status)
    const id = created.body.data.id as string
    expect((await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Verifikasi.' })).status).toBe(200)
    expect((await patchStatus(a, id, { status: 'ditindaklanjuti', pesan: 'Ditugaskan.', petugas_id: petugasId })).status).toBe(200)
    const res = await download(p, id)
    expect(res.status).toBe(200)
  })

  test('mahasiswa LAIN mengunduh lampiran orang -> 404 (bukan 403, demi privasi)', async () => {
    const a = await authHeaders('mahasiswa')
    const b = await authHeaders('mahasiswa_2')
    const fd = formLaporan(fileOf('foto.png', pngBytes(), 'image/png'), { deskripsi: 'Unduh IDOR.' })
    const created = await call('POST', BASE, { headers: a, form: fd })
    expect([200, 201]).toContain(created.status)
    const res = await download(b, created.body.data.id as string)
    expect(res.status).toBe(404)
  })

  // RBAC FIX 28 Nov 2026: D-5 dicabut untuk baca — keterbacaan lampiran
  // mengikuti keterbacaan detail (admin jurusan boleh baca detail C103,
  // maka boleh mengunduh lampirannya bila ada).
  test('admin_jurusan mengunduh lampiran -> 200 (RBAC fix: D-5 dicabut untuk baca)', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const fd = formLaporan(fileOf('foto.png', pngBytes(), 'image/png'), { deskripsi: 'Unduh oleh admin.' })
    const created = await call('POST', BASE, { headers: m, form: fd })
    expect([200, 201]).toContain(created.status)
    const res = await download(a, created.body.data.id as string)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('image/png')
  })

  // 13(a): laporan ADA tapi lampiran TIDAK ADA -> 404 'Lampiran tidak
  // ditemukan' untuk SEMUA peran (pesan yang sama — sebelumnya admin
  // mendapat 'Laporan tidak ditemukan' di kondisi yang sama).
  test('laporan tanpa lampiran -> 404 Lampiran (pesan sama untuk mahasiswa & admin_jurusan)', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'Tanpa lampiran — 13(a).' })
    const resM = await download(m, id)
    expect(resM.status).toBe(404)
    expect(((await resM.json()) as any)?.error?.message).toMatch(/Lampiran tidak ditemukan/)
    const resA = await download(a, id)
    expect(resA.status).toBe(404)
    expect(((await resA.json()) as any)?.error?.message).toMatch(/Lampiran tidak ditemukan/)
  })

  test('id tidak ada -> 404', async () => {
    const h = await authHeaders('mahasiswa')
    const res = await download(h, ID_TIDAK_ADA)
    expect(res.status).toBe(404)
  })
})

// ===========================================================================
// audit_log — tertulis di tiap mutasi (verifikasi via DB; D-7)
// Fondasi §1.3.7: audit_log.sebelum/sesudah WAJIB diisi untuk perubahan status.
// ===========================================================================
describe('audit_log — tertulis di tiap mutasi (cek via DB)', () => {
  test('C102 membuat laporan -> ada baris audit_log (entitas=laporan)', async () => {
    const h = await authHeaders('mahasiswa')
    const { id } = await createLaporan(h, { deskripsi: 'Audit — laporan dibuat.' })
    const rows = await auditRows(id)
    expect(rows.length).toBeGreaterThanOrEqual(1)
    expect(rows[0].entitas).toBe('laporan')
    expect(String(rows[0].entitas_id)).toBe(id)
    expect(typeof rows[0].aksi).toBe('string')
  })

  test('C104 ubah status -> ada baris audit dengan sebelum/sesudah status', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'Audit — status berubah.' })
    expect((await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Verifikasi.' })).status).toBe(200)
    const rows = await auditRows(id)
    const perubahan = rows.filter((r) => {
      const sesudah = JSON.stringify(r.sesudah ?? '')
      const sebelum = JSON.stringify(r.sebelum ?? '')
      return sesudah.includes('diverifikasi') || sebelum.includes('diajukan')
    })
    expect(perubahan.length).toBeGreaterThanOrEqual(1)
    const row = perubahan[perubahan.length - 1]
    expect(row.sebelum).not.toBeNull()
    expect(row.sesudah).not.toBeNull()
  })

  test('C105 tambah update -> ada baris audit_log', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'Audit — update ditambah.' })
    const before = (await auditRows(id)).length
    const up = await call('POST', UPDATES(id), { headers: a, json: { pesan: 'Update untuk audit.' } })
    expect([200, 201]).toContain(up.status)
    const after = await auditRows(id)
    expect(after.length).toBeGreaterThan(before)
  })

  test('laporan_update IMMUTABLE di DB (trigger §5 skema) — UPDATE langsung ditolak', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'Audit — riwayat tidak boleh diubah.' })
    await requireDb()
    const rows = (await getSql()`SELECT id FROM laporan_update WHERE laporan_id = ${id} LIMIT 1`) as Array<{ id: string }>
    expect(rows.length).toBeGreaterThanOrEqual(1)
    let ditolak = false
    try {
      await getSql()`UPDATE laporan_update SET pesan = 'diubah' WHERE id = ${rows[0].id}`
    } catch {
      ditolak = true
    }
    expect(ditolak).toBe(true)
  })

  test('audit_log APPEND-ONLY di DB (trigger + REVOKE §2e panduan) — UPDATE langsung ditolak', async () => {
    const h = await authHeaders('mahasiswa')
    const { id } = await createLaporan(h, { deskripsi: 'Audit — audit tidak boleh diubah.' })
    await requireDb()
    const rows = await auditRows(id)
    expect(rows.length).toBeGreaterThanOrEqual(1)
    let ditolak = false
    try {
      await getSql()`UPDATE audit_log SET aksi = 'diubah' WHERE id = ${rows[0].id as string}`
    } catch {
      ditolak = true
    }
    expect(ditolak).toBe(true)
  })
})

// ===========================================================================
// Unit — sniff() magic bytes untuk lampiran Modul C (core/upload.ts, D-7)
// Sudah HIJAU sekarang (upload.ts ada); duplikasi dengan core/upload.test.ts
// disengaja: ini regresi di level kontrak Modul C.
// ===========================================================================
describe('sniff() — magic bytes lampiran Modul C (unit, tanpa MinIO/DB)', () => {
  const bytes = (...xs: number[]) => new Uint8Array(xs)
  test('JPEG dikenali', () => {
    expect(sniff(bytes(0xff, 0xd8, 0xff, 0xe0)))?.toEqual({ mime: 'image/jpeg', ext: 'jpg' })
  })
  test('PNG dikenali', () => {
    expect(sniff(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)))?.toEqual({ mime: 'image/png', ext: 'png' })
  })
  test('WebP dikenali (RIFF....WEBP)', () => {
    expect(sniff(bytes(...[0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])))?.toEqual({ mime: 'image/webp', ext: 'webp' })
  })
  test('PDF dikenali (%PDF-)', () => {
    expect(sniff(bytes(0x25, 0x50, 0x44, 0x46, 0x2d)))?.toEqual({ mime: 'application/pdf', ext: 'pdf' })
  })
  test('.exe yang diganti nama .png DITOLAK (MZ header)', () => {
    expect(sniff(bytes(0x4d, 0x5a, 0x90, 0x00))).toBeNull()
  })
  test('SVG/HTML ditolak (bukan allowlist)', () => {
    expect(sniff(bytes(0x3c, 0x73, 0x76, 0x67))).toBeNull() // '<svg'
    expect(sniff(bytes(0x3c, 0x68, 0x74, 0x6d, 0x6c))).toBeNull() // '<html'
  })
})

// ===========================================================================
// Tambahan Sprint 1 — idempotency-key, notifikasi, paginasi, analitik selesai
// (perilaku beneran, bukan test angka: setiap test menguji satu perilaku
// kontrak yang belum tercakup 75 test di atas).
// ===========================================================================
describe('Tambahan Sprint 1 — idempotency, notifikasi, paginasi, analitik', () => {
  test('C102 + Idempotency-Key sama -> replay hasil pertama (id sama, tanpa laporan kedua)', async () => {
    const h = await authHeaders('mahasiswa')
    const key = `uji-${crypto.randomUUID()}`
    const payload = laporanBaru({ deskripsi: 'Idempotency — kunci sama, satu laporan.' })
    const r1 = await call('POST', BASE, { headers: { ...h, 'idempotency-key': key }, json: payload })
    expect([200, 201]).toContain(r1.status)
    const id1 = r1.body?.data?.id as string
    expect(typeof id1).toBe('string')
    const r2 = await call('POST', BASE, { headers: { ...h, 'idempotency-key': key }, json: payload })
    expect([200, 201]).toContain(r2.status)
    expect(r2.body?.data?.id).toBe(id1)
  })

  test('C102 + Idempotency-Key BERBEDA + isi sama persis dalam 60 detik -> 409 DUPLICATE (sidik-jari isi)', async () => {
    const h = await authHeaders('mahasiswa')
    const payload = laporanBaru({ deskripsi: 'Idempotency — kunci beda, isi sama.' })
    const r1 = await call('POST', BASE, {
      headers: { ...h, 'idempotency-key': `uji-${crypto.randomUUID()}` },
      json: payload,
    })
    expect([200, 201]).toContain(r1.status)
    const r2 = await call('POST', BASE, {
      headers: { ...h, 'idempotency-key': `uji-${crypto.randomUUID()}` },
      json: payload,
    })
    expect(r2.status).toBe(409)
    expectErrorShape(r2.body, 'DUPLICATE')
  })

  test('C102 + Idempotency-Key sama, dua request PARALEL -> keduanya 201, id sama, satu baris (putaran 8, C102)', async () => {
    // Balapan check-then-act: tanpa klaim dalam tx, keduanya bisa lolos
    // idempotencyGet (miss) lalu sama-sama INSERT -> 2 baris laporan.
    // Kini klaim INSERT ... ON CONFLICT DO NOTHING di tx yang sama dengan
    // INSERT laporan (service.ts) — yang kalah mem-poll hasil pemenang dan
    // mengembalikan 201 + id pertama. Jendela balapan bergantung timing —
    // test ini memin kontrak (dua 201 + satu baris), bukan memaksa
    // interleaving tertentu (pola yang sama dipakai E06 putaran 6).
    const h = await authHeaders('mahasiswa')
    const key = `uji-${crypto.randomUUID()}`
    const deskripsi = `Idempotency paralel — kunci sama, satu laporan (${key}).`
    const payload = laporanBaru({ deskripsi })
    const [r1, r2] = await Promise.all([
      call('POST', BASE, { headers: { ...h, 'idempotency-key': key }, json: payload }),
      call('POST', BASE, { headers: { ...h, 'idempotency-key': key }, json: payload }),
    ])
    expect(r1.status).toBe(201)
    expect(r2.status).toBe(201)
    const id1 = r1.body?.data?.id as string
    expect(typeof id1).toBe('string')
    expect(r2.body?.data?.id).toBe(id1)
    const sql = getSql()
    const rows = (await sql`SELECT count(*)::int AS n FROM laporan WHERE deskripsi = ${deskripsi}`) as Array<{
      n: number
    }>
    expect(rows[0]?.n).toBe(1)
  })

  test('C102 + kalah klaim 3x (pemenang stall, klaim tak kunjung commit) -> 503 UPSTREAM_UNAVAILABLE, bukan 409 menyesatkan (putaran 9, LOW-3)', async () => {
    // Simulasi: pemenang fiktif mengklaim kunci dalam tx yang TIDAK commit
    // (stall 12 detik) — pecundang 3x menabrak klaim itu (lock_timeout 2 dtk
    // per percobaan + poll kosong) lalu kehabisan percobaan. Sebelum putaran
    // 9 ini melempar 409 DUPLICATE "Laporan yang sama sedang diproses"
    // padahal BELUM ADA laporan yang tercipta — menyesatkan dan membuat
    // klien mengira duplikatnya ditolak. Kini JUJUR 503 retryable
    // (UPSTREAM_UNAVAILABLE, kode tertutup §1.4 — tanpa kode baru), dan
    // retry SETELAH pemenang rollback tetap berhasil (201, 1 baris).
    const h = await authHeaders('mahasiswa')
    const pelaporUserId = await myId(h)
    const key = `uji-${crypto.randomUUID()}`
    const deskripsi = `Kalah klaim 3x — pemenang stall (${key}).`
    const payload = laporanBaru({ deskripsi })
    const sql = getSql()
    // Pemenang fiktif: klaim kunci dalam tx yang TIDAK commit (stall 12 dtk)
    // lalu rollback (throw di dalam begin). `sql.begin` di-background (tidak
    // di-await): tx memegang SATU koneksi pool selama stall, sementara
    // request HTTP memakai koneksi pool lain (maks. 5).
    const winner = sql
      .begin(async (tx) => {
        await tx`INSERT INTO idempotency_keys (scope, user_id, resource_id, idempotency_key, status, body, expires_at)
          VALUES ('laporan', ${pelaporUserId}, 'create', ${key}, 201, ${'{}'}::jsonb, now() + interval '24 hours')`
        await Bun.sleep(12_000)
        throw new Error('stall-abort (rollback pemenang fiktif)')
      })
      .catch(() => {})
    try {
      const r = await call('POST', BASE, { headers: { ...h, 'idempotency-key': key }, json: payload })
      expect(r.status).toBe(503)
      expectErrorShape(r.body, 'UPSTREAM_UNAVAILABLE')
      expect(String(r.body?.error?.message ?? '')).toMatch(/coba lagi/i)
      // Tidak ada laporan yang tercipta di balik 503 itu.
      const rows = (await sql`SELECT count(*)::int AS n FROM laporan WHERE deskripsi = ${deskripsi}`) as Array<{
        n: number
      }>
      expect(rows[0]?.n).toBe(0)
    } finally {
      // Tunggu pemenang fiktif selesai (rollback), lalu kunci bebas lagi.
      await winner
      await sql`DELETE FROM idempotency_keys WHERE scope = 'laporan' AND idempotency_key = ${key}`.catch(() => {})
    }
    // Retry setelah pemenang rollback: klaim ulang berhasil -> 201, 1 baris.
    const retry = await call('POST', BASE, { headers: { ...h, 'idempotency-key': key }, json: payload })
    expect([200, 201]).toContain(retry.status)
    expect(typeof retry.body?.data?.id).toBe('string')
    const rows2 = (await sql`SELECT count(*)::int AS n FROM laporan WHERE deskripsi = ${deskripsi}`) as Array<{
      n: number
    }>
    expect(rows2[0]?.n).toBe(1)
  }, 30_000)

  test('C102 TANPA kunci, isi sama persis PARALEL -> ukur dedupe 60-detik (putaran 8, C102 — batas terukur)', async () => {
    // PENGUKURAN, bukan penegakan: dedupe sidik-jari isi adalah Map
    // in-memory check-then-act (service.ts) — dua request paralel
    // sama-sama lolos dedupeCheck sebelum satu pun dedupeRemember, jadi
    // tanpa Idempotency-Key keduanya BISA membuat laporan (2 baris, 2x
    // 201). Test ini MENDOKUMENTASIKAN perilaku itu (status + jumlah
    // baris) supaya klaim tidak melebihi bukti; penegakan butuh kunci
    // (klaim dalam tx, C102 (a)) atau UNIQUE sidik-jari (C102 (b)).
    // Hasil terukur 28 Nov 2026 (putaran 8): status=201/201, baris=2 —
    // dedupe 60-detik TIDAK menahan balapan paralel tanpa kunci. Ini
    // BATAS yang didokumentasikan, bukan bug yang diperbaiki putaran ini.
    const h = await authHeaders('mahasiswa')
    const deskripsi = `Dedupe paralel tanpa kunci — ukur (${crypto.randomUUID()}).`
    const payload = laporanBaru({ deskripsi })
    const [r1, r2] = await Promise.all([
      call('POST', BASE, { headers: h, json: payload }),
      call('POST', BASE, { headers: h, json: payload }),
    ])
    expect([201, 409]).toContain(r1.status)
    expect([201, 409]).toContain(r2.status)
    const sql = getSql()
    const rows = (await sql`SELECT count(*)::int AS n FROM laporan WHERE deskripsi = ${deskripsi}`) as Array<{
      n: number
    }>
    const n = rows[0]?.n ?? -1
    console.log(`[C102-ukur] tanpa kunci paralel: status=${r1.status}/${r2.status} baris=${n}`)
    expect(n).toBeGreaterThanOrEqual(1)
  })

  test('C104 -> notifikasi ke pelapor (GET /api/v1/notifications berisi referensi laporan)', async () => {
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'Notifikasi — status berubah.' })
    expect((await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Verifikasi.' })).status).toBe(200)
    const { status, body } = await call('GET', '/api/v1/notifications', { headers: m })
    expect(status).toBe(200)
    const items = (body?.data ?? []) as Array<Record<string, unknown>>
    expect(items.some((n) => n.referensi_id === id)).toBe(true)
  })

  test('C101 per_page > 100 dipotong jadi 100 (OpenAPI §1.5) + page=2 mengembalikan halaman kedua', async () => {
    const h = await authHeaders('mahasiswa')
    await createLaporan(h, { deskripsi: 'Paginasi — laporan 1.' })
    await createLaporan(h, { deskripsi: 'Paginasi — laporan 2.' })
    const clamp = await call('GET', `${BASE}?per_page=500`, { headers: h })
    expect(clamp.status).toBe(200)
    expect(clamp.body?.meta?.per_page).toBe(100)
    const page2 = await call('GET', `${BASE}?page=2&per_page=1`, { headers: h })
    expect(page2.status).toBe(200)
    expect(page2.body?.meta?.page).toBe(2)
    expect((page2.body?.data as any[]).length).toBe(1)
    expect(typeof (page2.body?.data as any[])[0]?.id).toBe('string')
  })

  test('C106 rata-rata penyelesaian terisi (number >= 0) setelah ada laporan selesai', async () => {
    const petugasId = requirePetugasId()
    const m = await authHeaders('mahasiswa')
    const a = await authHeaders('admin_jurusan')
    const { id } = await createLaporan(m, { deskripsi: 'Analitik selesai — alur penuh.' })
    expect((await patchStatus(a, id, { status: 'diverifikasi', pesan: 'Verifikasi.' })).status).toBe(200)
    expect((await patchStatus(a, id, { status: 'ditindaklanjuti', pesan: 'Ditugaskan.', petugas_id: petugasId })).status).toBe(200)
    expect((await patchStatus(a, id, { status: 'selesai', pesan: 'Selesai diperbaiki.' })).status).toBe(200)
    const { status, body } = await call('GET', ANALITIK, { headers: a })
    expect(status).toBe(200)
    expect(typeof body?.data?.rata_rata_waktu_penyelesaian_jam).toBe('number')
    expect(body.data.rata_rata_waktu_penyelesaian_jam).toBeGreaterThanOrEqual(0)
    const selesai = (body?.data?.per_status as any[]).find((x) => x.status === 'selesai')
    expect(selesai?.jumlah).toBeGreaterThanOrEqual(1)
  })

  test('C103 detail menyertakan foto_url + eta null di awal + updated_at', async () => {
    const h = await authHeaders('mahasiswa')
    const fd = formLaporan(fileOf('foto.png', pngBytes(), 'image/png'), { deskripsi: 'Detail lengkap — foto + eta.' })
    const created = await call('POST', BASE, { headers: h, form: fd })
    expect([200, 201]).toContain(created.status)
    const id = created.body.data.id as string
    const { status, body } = await getDetail(h, id)
    expect(status).toBe(200)
    expect(typeof body?.data?.foto_url).toBe('string')
    expect(body?.data?.eta).toBeNull()
    expect(typeof body?.data?.updated_at).toBe('string')
    expect(body?.data?.petugas_id).toBeNull()
  })
})
