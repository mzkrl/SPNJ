// SuperPNJ — Modul A Akademik — TEST KONTRAK route A01–A11 (UC-08–UC-14).
// Bun test SAJA (bun test — JANGAN Jest/Vitest/Mocha). Test colocated.
// Route test via app.handle(new Request(...)) — tanpa buka port.
//
// KONTRAK (bukan implementasi — jangan ubah ekspektasi di sini tanpa mengubah
// dokumen sumbernya):
//   - openapi-integrasi.md §2.2 (A01–A11) + §1.4 (envelope error) + §1.5
//     (pagination: page default 1, per_page default 20, maks 100 dipotong)
//     + §3 (skema TugasCreate / PengumumanCreate / JadwalKuliah / Tugas).
//   - panduan-implementasi-teknis.md §3.4 Modul A (tugas menyebut §3.3, tapi
//     §3.3 sebenarnya Modul E — §3.4 yang Modul A) + §4.2 (error tunggal).
//   - fondasi-sistem.md §1.3.2 (enum + transisi Akademik) + §3 (matriks RBAC)
//     + UC-08–UC-14 (acceptance criteria).
//   - Grounding route: src/modules/academic/routes.ts (TypeBox, guard peran,
//     prefix '/api/v1/academic', kontrak service AcademicService).
//
// STATUS SAAT DITULIS (25 Nov 2026, ~19.30 WIB):
//   - routes.ts ADA (495 baris, prefix '/api/v1/academic' per instruksi
//     koordinator) TETAPI service.ts BELUM ADA — routes.ts mengimpor
//     './service' sehingga `import { app } from '../../app'` GAGAL
//     ("Cannot find module './service'") dan SELURUH file ini belum bisa jalan
//     sama sekali. Begitu service.ts mendarat (mengikuti kontrak
//     AcademicService di header routes.ts), test yang sama harus menghijau
//     tanpa diubah — kecuali yang ditandai DEVIASI / ASUMSI di bawah.
//   - Auth Core (core/auth/index.ts, POST /api/v1/auth/login) BELUM dipasang
//     di app.ts — tidak ada endpoint login. Karena itu sesi diambil dari env
//     (pola yang sama dengan Modul E, event.routes.test.ts): isi dengan token
//     session `__Host-sid` hasil seed/login manual di VPS — JANGAN tulis token
//     asli di file ini:
//       SUPERPNJ_TEST_COOKIE_MAHASISWA   Rani, mahasiswa TI-3A
//       SUPERPNJ_TEST_COOKIE_MAHASISWA_2 mahasiswa KEDUA (uji IDOR A08)
//       SUPERPNJ_TEST_COOKIE_DOSEN       Pak Budi, dosen
//       SUPERPNJ_TEST_COOKIE_DOSEN_2     dosen KEDUA (uji K-02 dosen lain)
//       SUPERPNJ_TEST_COOKIE_ADMIN       Bu Sari, admin_jurusan
//       SUPERPNJ_TEST_COOKIE_PENGELOLA   Andi, pengelola_fasilitas
//       SUPERPNJ_TEST_COOKIE_PENGURUS    Dita, pengurus_ormawa (ketua HMJ)
//       SUPERPNJ_TEST_COOKIE_PANITIA     Fajar, panitia_event
//       SUPERPNJ_TEST_COOKIE_SUPERADMIN  Super Admin (baca audit S02)
//       SUPERPNJ_TEST_KELAS_TI3A_ID      id kelas TI-3A (seed)
//       SUPERPNJ_TEST_KELAS_TI3B_ID      id kelas TI-3B (seed, uji scope)
//     Bila env cookie kosong, request terautentikasi terkirim TANPA cookie ->
//     401 (sinyal "fixture belum diisi", bukan "test salah"). Test yang butuh
//     fixture seed (jadwal/tugas milik dosen) me-resolve id secara dinamis
//     dari A01/A05; bila seed belum ada, test itu gagal dengan pesan
//     "FIXTURE BELUM DIISI" — bukan dengan assertion samar.
//
// CARA JALAN (dari sprint0/apps/backend):
//   DATABASE_URL=postgres://test:test@localhost:5432/test \
//   MINIO_ENDPOINT=http://localhost:9000 MINIO_BUCKET=test \
//   MINIO_ACCESS_KEY=test MINIO_SECRET_KEY=test STATUS_KEY=test-status-key \
//   APP_ORIGIN=http://localhost:3000 NODE_ENV=test \
//   SEED_RESET_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef \
//   bun test src/modules/academic/
//   CATATAN: script `bun run test` di package.json HANYA men-set DATABASE_URL +
//   MINIO_* — env.ts sekarang juga mewajibkan STATUS_KEY, APP_ORIGIN,
//   NODE_ENV, SEED_RESET_KEY, sehingga `bun run test` gagal di import
//   (ENV wajib hilang) bahkan untuk app.test.ts yang sudah ada. Itu blocker
//   repo, bukan blocker file ini — laporkan ke koordinator/Lead.
//   Test terautentikasi (sukses/403/404/422/audit) butuh Postgres + seed
//   (akun demo fondasi §4.4) — di VM ini DB tidak terjangkau, jadi test itu
//   gagal 500 (derive auth tidak bisa query sessions) sampai dijalankan di VPS.
//
// ASUMSI YANG DIPIN TEST INI (bila implementasi memilih lain, ubah test +
// catat di dokumen kontrak — jangan diam-diam):
//   A1. Validasi TypeBox gagal -> 400 VALIDATION_ERROR (OpenAPI §1.4 +
//       panduan §4.2; DITUTUP rekonsiliasi 25 Nov 2026 — app.ts kini
//       memetakan Elysia ValidationError -> 400, bukan 422).
//   A2. 401 memakai kode `UNAUTHORIZED` sesuai tabel OpenAPI §1.4
//       (rekonsiliasi 25 Nov 2026 menutup deviasi D2 — kode lama
//       `UNAUTHENTICATED` sudah dihapus dari seluruh backend).
//   A3. IDOR / di luar lingkup -> 404 NOT_FOUND, tidak dibedakan dari "tidak
//       ada" (OpenAPI §1.4 + panduan §2d). Berlaku A01 (kelas lain), A08
//       (baris mahasiswa lain), A11 (dosen bukan wali). PENGECUALIAN: A03
//       dosen lain -> 403 (instruksi tugas eksplisit, K-02); routes.ts
//       mengizinkan 404 ATAU 403 di titik ini — lihat D3.
//   A4. A07 setelah deadline -> 422 INVALID_TRANSITION (routes.ts: "Hanya
//       sebelum deadline"; fondasi UC-11 membiarkan opsi lain — test ini
//       mengunci opsi pertama).
//   A5. A05 dengan filter kelas_id di luar lingkup mahasiswa -> 404 (aturan
//       §1.4 yang sama). Bila service memilih daftar kosong, ubah test ini.
//   A6. A08 tandai selesai kedua kali -> 200 idempotent ATAU 422
//       INVALID_TRANSITION (routes.ts menyerahkan keputusan ke service).
//
// DEVIASI YANG DICATAT TEST INI (bukan diubah diam-diam):
//   D1. Prefix: routes dipasang di '/api/v1/academic/...' (instruksi
//       koordinator, lihat header routes.ts), sedangkan OpenAPI §2.2 memakai
//       path kanonik '/api/v1/jadwal-kuliah' dst. Describe terakhir file ini
//       menguji path kanonik — test itu GAGAL sampai koordinator memutuskan.
//   D2. (DITUTUP 25 Nov 2026, rekonsiliasi): kode 401 kini UNAUTHORIZED
//       sesuai OpenAPI §1.4 — deviasi lama (`UNAUTHENTICATED`) sudah dihapus.
//   D3. A03 dosen lain: tugas = 403; OpenAPI §1.4 (luar lingkup = 404) dan
//       routes.ts (404 ATAU 403) membiarkan 404 — keputusan ada di koordinator.
//   D4. A04: OpenAPI §2.2 menulis "Semua (login)", tetapi routes.ts membatasi
//       ke mahasiswa/dosen/admin_jurusan/super_admin (matriks fondasi §3).
//       Test mengikuti routes.ts; pengelola/pengurus/panitia -> 403.
//   D5. (DITUTUP 25 Nov 2026, rekonsiliasi): core/audit.ts kini INSERT ke
//       kolom audit_log kanonik persis (aktor_id, aksi, entitas, entitas_id,
//       modul, sebelum, sesudah, ip_address, user_agent); peran + meta
//       dilipat ke `sesudah`. Sisa penyimpangan: aktor_id/entitas_id masih
//       NOT NULL + FK di skema (aktor NULL untuk LOGIN_FAILED/SEED_RESET
//       gagal di DB nyata sampai skema direvisi — lihat header audit.ts).
import { describe, expect, test } from 'bun:test'
import { app } from '../../app'

type Json = Record<string, any>
const BASE = 'http://localhost'
// Origin dikirim agar cocok dengan APP_ORIGIN env test (cek CSRF Core).
const ORIGIN = Bun.env.APP_ORIGIN ?? 'http://localhost:3000'

const COOKIE = {
  mahasiswa: Bun.env.SUPERPNJ_TEST_COOKIE_MAHASISWA ?? '',
  mahasiswa2: Bun.env.SUPERPNJ_TEST_COOKIE_MAHASISWA_2 ?? '',
  dosen: Bun.env.SUPERPNJ_TEST_COOKIE_DOSEN ?? '',
  dosen2: Bun.env.SUPERPNJ_TEST_COOKIE_DOSEN_2 ?? '',
  admin: Bun.env.SUPERPNJ_TEST_COOKIE_ADMIN ?? '',
  pengelola: Bun.env.SUPERPNJ_TEST_COOKIE_PENGELOLA ?? '',
  pengurus: Bun.env.SUPERPNJ_TEST_COOKIE_PENGURUS ?? '',
  panitia: Bun.env.SUPERPNJ_TEST_COOKIE_PANITIA ?? '',
  superadmin: Bun.env.SUPERPNJ_TEST_COOKIE_SUPERADMIN ?? '',
} as const
type RoleKey = keyof typeof COOKIE

const KELAS_TI3A = Bun.env.SUPERPNJ_TEST_KELAS_TI3A_ID ?? ''
const KELAS_TI3B = Bun.env.SUPERPNJ_TEST_KELAS_TI3B_ID ?? ''
// Aula seed (7777...) — ruangan fixture A03/S02. Lab (6666) DIPAKAI test
// Modul E di slot +7/+8/+9 hari; memakai Lab di sini menimbulkan bentrok
// antar-file saat bun test jalan paralel (rekonsiliasi 25 Nov 2026).
const RUANGAN_AULA = Bun.env.SUPERPNJ_TEST_FASILITAS_AULA_ID ?? '77777777-7777-4777-8777-777777777777'
const NIL_UUID = '00000000-0000-0000-0000-000000000000'

const uid = () => crypto.randomUUID().slice(0, 8)

/** Tanggal WIB (Asia/Jakarta) — API memakai tanggal YYYY-MM-DD + jam HH:mm. */
function wib(offsetMs = 0): { tanggal: string; jam: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(Date.now() + offsetMs))
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return { tanggal: `${g('year')}-${g('month')}-${g('day')}`, jam: `${g('hour')}:${g('minute')}` }
}

async function call(
  method: string,
  path: string,
  opts: { role?: RoleKey; body?: unknown; headers?: Record<string, string> } = {},
) {
  const headers: Record<string, string> = { Origin: ORIGIN, ...opts.headers }
  if (opts.role && COOKIE[opts.role]) headers.Cookie = `__Host-sid=${COOKIE[opts.role]}`
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await app.handle(
    new Request(`${BASE}${path}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
  )
  let json: Json | null = null
  try {
    json = (await res.json()) as Json
  } catch {
    json = null
  }
  return { status: res.status, json, headers: res.headers }
}

/** Bentuk error tunggal OpenAPI §1.4 (+ request_id, observabilitas §2.3.2). */
function expectError(json: Json | null, code: string) {
  expect(json).not.toBeNull()
  expect(json?.error?.code).toBe(code)
  expect(typeof json?.error?.message).toBe('string')
  expect(json?.error?.message.length).toBeGreaterThan(0)
  expect(typeof json?.request_id).toBe('string')
  expect(json?.request_id).toMatch(/^req_/)
}

/** Daftar: { data: [...], meta: { page, per_page, total, total_pages } }. */
function expectList(json: Json | null) {
  expect(json).not.toBeNull()
  expect(Array.isArray(json?.data)).toBe(true)
  expect(json?.meta?.page).toBe(1)
  expect(typeof json?.meta?.per_page).toBe('number')
  expect(typeof json?.meta?.total).toBe('number')
  expect(typeof json?.meta?.total_pages).toBe('number')
  return json!.data as any[]
}

/**
 * Guard anti-lolos-palsu: Elysia mengembalikan 404 route-tidak-ada dengan
 * message default "Not Found" (dist/error.js: NotFound default "Not Found"),
 * sedangkan 404 service memakai errors.ts notFound() -> "... tidak ditemukan".
 * Bila test yang mengharapkan 404 mendapat message "Not Found", itu artinya
 * ROUTE-nya belum dipasang — bukan IDOR — jadi test harus gagal eksplisit.
 */
function assertRouteExists(json: Json | null, endpoint: string) {
  if (json?.error?.code === 'NOT_FOUND' && json?.error?.message === 'Not Found') {
    throw new Error(`MENUNGGU IMPLEMENTASI: ${endpoint} belum ada (route belum dipasang)`)
  }
}

// ---------------------------------------------------------------------------
// Fixture dinamis dari seed (fondasi §4.4: 12 jadwal/minggu, 8 tugas, 3 dosen).
// Bila seed belum dimuat, helper melempar "FIXTURE BELUM DIISI" — sinyal
// seed/implementasi, bukan assertion samar.
// ---------------------------------------------------------------------------

async function dosenJadwal(): Promise<any> {
  const r = await call('GET', '/api/v1/academic/jadwal-kuliah?per_page=100', { role: 'dosen' })
  assertRouteExists(r.json, 'A01 (dosen)')
  if (r.status !== 200) throw new Error(`FIXTURE BELUM DIISI: A01 sebagai dosen -> ${r.status} (seed/login belum ada)`)
  const items = r.json!.data as any[]
  if (items.length === 0) throw new Error('FIXTURE BELUM DIISI: dosen tidak punya jadwal (seed 12 jadwal belum dimuat)')
  return items[0]
}

async function adminJadwalLainDari(dosenItem: any): Promise<any> {
  const r = await call('GET', '/api/v1/academic/jadwal-kuliah?per_page=100', { role: 'admin' })
  assertRouteExists(r.json, 'A01 (admin)')
  if (r.status !== 200) throw new Error(`FIXTURE BELUM DIISI: A01 sebagai admin -> ${r.status}`)
  const other = (r.json!.data as any[]).find((j) => j.id !== dosenItem.id)
  if (!other) throw new Error('FIXTURE BELUM DIISI: hanya ada 1 jadwal (seed butuh >= 2 jadwal dari dosen berbeda untuk uji K-02 dosen lain)')
  return other
}

/**
 * T1 (28 Nov 2026): kelas_id yang punya jadwal, di-resolve dinamis dari
 * A01 admin — untuk uji jalur TERFILTER: PF/PO/PE meminta kelas_id
 * eksplisit dan harus mendapat jadwal kelas itu (200), bukan 404.
 */
async function kelasIdDenganJadwal(): Promise<string> {
  const r = await call('GET', '/api/v1/academic/jadwal-kuliah?per_page=100', { role: 'admin' })
  assertRouteExists(r.json, 'A01 (admin)')
  if (r.status !== 200) throw new Error(`FIXTURE BELUM DIISI: A01 sebagai admin -> ${r.status}`)
  const items = (r.json!.data as any[]) ?? []
  if (items.length === 0) throw new Error('FIXTURE BELUM DIISI: tidak ada jadwal (seed 12 jadwal belum dimuat)')
  return items[0].kelas_id as string
}

async function dosenTugas(): Promise<any> {
  const r = await call('GET', '/api/v1/academic/tugas?per_page=100', { role: 'dosen' })
  assertRouteExists(r.json, 'A05 (dosen)')
  if (r.status !== 200) throw new Error(`FIXTURE BELUM DIISI: A05 sebagai dosen -> ${r.status}`)
  const items = r.json!.data as any[]
  if (items.length === 0) throw new Error('FIXTURE BELUM DIISI: dosen tidak punya tugas (seed 8 tugas belum dimuat)')
  return items[0]
}

/** Tugas dosen yang deadline-nya MASIH di depan (untuk uji ubah A07).
 *  dosenTugas() mengembalikan items[0] terurut deadline ASC — itu tugas
 *  OVERDUE seed (a3030303, -2 hari), sehingga PATCH judul selalu 409/422.
 *  Helper ini memilih yang pertama dengan deadline di masa depan. */
async function dosenTugasAktif(): Promise<any> {
  const r = await call('GET', '/api/v1/academic/tugas?per_page=100', { role: 'dosen' })
  assertRouteExists(r.json, 'A05 (dosen)')
  if (r.status !== 200) throw new Error(`FIXTURE BELUM DIISI: A05 sebagai dosen -> ${r.status}`)
  const items = (r.json!.data as any[]).filter((t) => new Date(t.deadline).getTime() > Date.now())
  if (items.length === 0) throw new Error('FIXTURE BELUM DIISI: dosen tidak punya tugas dengan deadline di masa depan (seed butuh >= 1 tugas aktif)')
  return items[0]
}

async function tugasLambat(): Promise<any | null> {
  const r = await call('GET', '/api/v1/academic/tugas?per_page=100', { role: 'mahasiswa' })
  if (r.status !== 200) return null
  const now = new Date()
  return ((r.json!.data as any[]) ?? []).find((t) => new Date(t.deadline) < now) ?? null
}

// ===========================================================================
// A01 — GET /jadwal-kuliah (UC-08)
// ===========================================================================
describe('A01 GET /api/v1/academic/jadwal-kuliah', () => {
  test('mahasiswa melihat jadwal kelasnya: 200 { data, meta } + field lengkap', async () => {
    const r = await call('GET', '/api/v1/academic/jadwal-kuliah', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(200)
    const items = expectList(r.json)
    if (items.length > 0) {
      const j = items[0]
      for (const f of ['id', 'mata_kuliah_id', 'kelas_id', 'dosen_id', 'ruangan_id', 'hari', 'jam_mulai', 'jam_selesai', 'status']) {
        expect(j, `field jadwal.${f} hilang`).toHaveProperty(f)
      }
      expect(['aktif', 'diganti', 'diliburkan']).toContain(j.status)
      expect(['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']).toContain(j.hari)
    }
  })

  test('dosen melihat jadwal yang ia ampu: 200', async () => {
    const r = await call('GET', '/api/v1/academic/jadwal-kuliah', { role: 'dosen' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(200)
    expectList(r.json)
  })

  test('admin jurusan melihat semua jadwal jurusannya: 200', async () => {
    const r = await call('GET', '/api/v1/academic/jadwal-kuliah', { role: 'admin' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(200)
    expectList(r.json)
  })

  // Walkthrough 28 Nov 2026 (fasilitas D8, panitia D5): peran TANPA kelas
  // (pengelola/ormawa/panitia) TANPA filter kini melihat SEMUA jadwal —
  // sebelumnya 200 + daftar KOSONG (RBAC FIX 28 Nov 2026) padahal jadwal
  // ada (kalender menampilkannya). Jadwal kuliah adalah informasi publik
  // kampus (T1); staf hanya BACA (tulis tetap guard A02/A03), dan scope
  // mahasiswa (kelasnya) / dosen (yang ia ampu) TIDAK berubah.
  test('pengelola fasilitas (tanpa kelas) -> 200 + semua jadwal (bukan [] / 404)', async () => {
    const r = await call('GET', '/api/v1/academic/jadwal-kuliah', { role: 'pengelola' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(200)
    const items = expectList(r.json)
    expect(items.length).toBeGreaterThan(0)
    expect(items.some((j) => j.mata_kuliah_nama === 'Pemrograman Web')).toBe(true)
  })

  test('pengurus ormawa (tanpa kelas) -> 200 + semua jadwal (bukan [] / 404)', async () => {
    const r = await call('GET', '/api/v1/academic/jadwal-kuliah', { role: 'pengurus' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(200)
    const items = expectList(r.json)
    expect(items.length).toBeGreaterThan(0)
    expect(items.some((j) => j.mata_kuliah_nama === 'Pemrograman Web')).toBe(true)
  })

  test('panitia event (tanpa kelas) -> 200 + semua jadwal (bukan [] / 404)', async () => {
    const r = await call('GET', '/api/v1/academic/jadwal-kuliah', { role: 'panitia' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(200)
    const items = expectList(r.json)
    expect(items.length).toBeGreaterThan(0)
    expect(items.some((j) => j.mata_kuliah_nama === 'Pemrograman Web')).toBe(true)
  })

  // T1 (28 Nov 2026): jalur TERFILTER (kelas_id diberikan) = baca publik —
  // jadwal kuliah per kelas adalah informasi publik kampus (dipajang; tanpa
  // nama mahasiswa). PF/PO/PE mendapat jadwal kelas itu (200), bukan 404
  // 'Kelas tidak ditemukan'. Tanpa filter mereka kini mendapat SEMUA jadwal
  // (tiga test di atas — walkthrough 28 Nov 2026); mahasiswa kelas lain
  // tetap 404 (test di bawah).
  test('pengelola fasilitas meminta jadwal TERFILTER kelas_id -> 200 + jadwal kelas itu', async () => {
    const kelasId = await kelasIdDenganJadwal()
    const r = await call('GET', `/api/v1/academic/jadwal-kuliah?kelas_id=${kelasId}`, { role: 'pengelola' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(200)
    const items = expectList(r.json)
    expect(items.length).toBeGreaterThan(0)
    for (const j of items) expect(j.kelas_id).toBe(kelasId)
  })

  test('pengurus ormawa meminta jadwal TERFILTER kelas_id -> 200 + jadwal kelas itu', async () => {
    const kelasId = await kelasIdDenganJadwal()
    const r = await call('GET', `/api/v1/academic/jadwal-kuliah?kelas_id=${kelasId}`, { role: 'pengurus' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(200)
    const items = expectList(r.json)
    expect(items.length).toBeGreaterThan(0)
    for (const j of items) expect(j.kelas_id).toBe(kelasId)
  })

  test('panitia event meminta jadwal TERFILTER kelas_id -> 200 + jadwal kelas itu', async () => {
    const kelasId = await kelasIdDenganJadwal()
    const r = await call('GET', `/api/v1/academic/jadwal-kuliah?kelas_id=${kelasId}`, { role: 'panitia' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(200)
    const items = expectList(r.json)
    expect(items.length).toBeGreaterThan(0)
    for (const j of items) expect(j.kelas_id).toBe(kelasId)
  })

  test('pengelola fasilitas meminta jadwal TERFILTER via path kanonik -> 200', async () => {
    const kelasId = await kelasIdDenganJadwal()
    const r = await call('GET', `/api/v1/jadwal-kuliah?kelas_id=${kelasId}`, { role: 'pengelola' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(200)
    const items = expectList(r.json)
    expect(items.length).toBeGreaterThan(0)
    for (const j of items) expect(j.kelas_id).toBe(kelasId)
  })

  test('pengelola fasilitas meminta kelas_id yang tidak ada -> 404 (kelas memang tidak ada)', async () => {
    const r = await call('GET', `/api/v1/academic/jadwal-kuliah?kelas_id=${NIL_UUID}`, { role: 'pengelola' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(404)
    expectError(r.json, 'NOT_FOUND')
  })

  test('tanpa token + kelas_id terfilter -> 401 UNAUTHORIZED', async () => {
    const kelasId = await kelasIdDenganJadwal()
    const r = await call('GET', `/api/v1/academic/jadwal-kuliah?kelas_id=${kelasId}`)
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(401)
    expectError(r.json, 'UNAUTHORIZED')
  })

  test('tanpa token -> 401 UNAUTHORIZED', async () => {
    const r = await call('GET', '/api/v1/academic/jadwal-kuliah')
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(401)
    expectError(r.json, 'UNAUTHORIZED')
  })

  test('filter hari valid (Senin) -> 200; hanya hari itu yang kembali', async () => {
    const r = await call('GET', '/api/v1/academic/jadwal-kuliah?hari=Senin', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(200)
    for (const j of expectList(r.json)) expect(j.hari).toBe('Senin')
  })

  test('mahasiswa meminta kelas lain -> 404 (UC-08: ditolak, bukan ditampilkan)', async () => {
    const kelasLain = KELAS_TI3B || NIL_UUID
    const r = await call('GET', `/api/v1/academic/jadwal-kuliah?kelas_id=${kelasLain}`, { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(404)
    expectError(r.json, 'NOT_FOUND')
  })

  test('validasi query: hari=Minggu -> 400 (enum hari Senin–Sabtu)', async () => {
    const r = await call('GET', '/api/v1/academic/jadwal-kuliah?hari=Minggu', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('validasi query: dari=26-11-2026 (bukan YYYY-MM-DD) -> 400', async () => {
    const r = await call('GET', '/api/v1/academic/jadwal-kuliah?dari=26-11-2026', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('per_page=200 dipotong jadi 100, bukan error (OpenAPI §1.5)', async () => {
    const r = await call('GET', '/api/v1/academic/jadwal-kuliah?per_page=200', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A01')
    expect(r.status).toBe(200)
    expect(r.json!.meta.per_page).toBe(100)
  })
})

// ===========================================================================
// A02 — POST /jadwal-kuliah (UC-09, buat baru — Admin Jurusan saja)
// ===========================================================================
describe('A02 POST /api/v1/academic/jadwal-kuliah', () => {
  const payload = (over: Record<string, unknown> = {}) => ({
    kelas_id: KELAS_TI3A || NIL_UUID,
    mata_kuliah_id: 'mk-dummy',
    dosen_id: 'dsn-dummy',
    ruangan_id: 'fas-dummy',
    hari: 'Senin',
    jam_mulai: '07:00',
    jam_selesai: '08:40',
    ...over,
  })

  test('admin membuat jadwal: 201 { data } + status default aktif', async () => {
    // Pakai FK nyata dari seed (bukan dummy) + hari lain agar tidak bentrok.
    const j = await dosenJadwal()
    const hariLain = (['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const).find((h) => h !== j.hari)!
    const r = await call('POST', '/api/v1/academic/jadwal-kuliah', {
      role: 'admin',
      body: payload({ kelas_id: j.kelas_id, mata_kuliah_id: j.mata_kuliah_id, dosen_id: j.dosen_id, ruangan_id: j.ruangan_id, hari: hariLain, jam_mulai: '17:00', jam_selesai: '18:40' }),
    })
    assertRouteExists(r.json, 'A02')
    expect(r.status).toBe(201)
    expect(r.json!.data.status).toBe('aktif')
    expect(r.json!.data.hari).toBe(hariLain)
  })

  test('tanpa token -> 401 UNAUTHORIZED', async () => {
    const r = await call('POST', '/api/v1/academic/jadwal-kuliah', { body: payload() })
    assertRouteExists(r.json, 'A02')
    expect(r.status).toBe(401)
    expectError(r.json, 'UNAUTHORIZED')
  })

  test('dosen membuat jadwal baru -> 403 (K-02: dosen hanya UBAH, bukan buat)', async () => {
    const r = await call('POST', '/api/v1/academic/jadwal-kuliah', { role: 'dosen', body: payload() })
    assertRouteExists(r.json, 'A02')
    expect(r.status).toBe(403)
    expectError(r.json, 'FORBIDDEN')
  })

  test('mahasiswa membuat jadwal -> 403', async () => {
    const r = await call('POST', '/api/v1/academic/jadwal-kuliah', { role: 'mahasiswa', body: payload() })
    assertRouteExists(r.json, 'A02')
    expect(r.status).toBe(403)
    expectError(r.json, 'FORBIDDEN')
  })

  test('validasi: body kosong -> 400', async () => {
    const r = await call('POST', '/api/v1/academic/jadwal-kuliah', { role: 'admin', body: {} })
    assertRouteExists(r.json, 'A02')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('validasi: hari=Minggu -> 400', async () => {
    const r = await call('POST', '/api/v1/academic/jadwal-kuliah', { role: 'admin', body: payload({ hari: 'Minggu' }) })
    assertRouteExists(r.json, 'A02')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('validasi: jam_mulai=25:00 -> 400', async () => {
    const r = await call('POST', '/api/v1/academic/jadwal-kuliah', { role: 'admin', body: payload({ jam_mulai: '25:00' }) })
    assertRouteExists(r.json, 'A02')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('validasi: jam_selesai <= jam_mulai -> 400 (CHECK DB jam_selesai > jam_mulai)', async () => {
    const r = await call('POST', '/api/v1/academic/jadwal-kuliah', { role: 'admin', body: payload({ jam_mulai: '10:00', jam_selesai: '10:00' }) })
    assertRouteExists(r.json, 'A02')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('bentrok dengan jadwal aktif yang sama ruangan+hari+jam -> 409 CONFLICT_DETECTED + alternatives[]', async () => {
    const j = await dosenJadwal()
    const r = await call('POST', '/api/v1/academic/jadwal-kuliah', {
      role: 'admin',
      body: payload({ kelas_id: j.kelas_id, mata_kuliah_id: j.mata_kuliah_id, dosen_id: j.dosen_id, ruangan_id: j.ruangan_id, hari: j.hari, jam_mulai: j.jam_mulai, jam_selesai: j.jam_selesai }),
    })
    assertRouteExists(r.json, 'A02')
    expect(r.status).toBe(409)
    expectError(r.json, 'CONFLICT_DETECTED')
    expect(Array.isArray(r.json!.error.alternatives)).toBe(true)
  })
})

// ===========================================================================
// A03 — PATCH /jadwal-kuliah/:id (UC-09, K-02)
// ===========================================================================
describe('A03 PATCH /api/v1/academic/jadwal-kuliah/:id (K-02)', () => {
  test('dosen pengampu mengubah jam jadwalnya: 200 + status diganti + alasan', async () => {
    const j = await dosenJadwal()
    const r = await call('PATCH', `/api/v1/academic/jadwal-kuliah/${j.id}`, {
      role: 'dosen',
      body: { jam_mulai: '13:00', jam_selesai: '14:40', status: 'diganti', alasan: `Uji K-02 ${uid()}` },
    })
    assertRouteExists(r.json, 'A03')
    expect(r.status).toBe(200)
    expect(r.json!.data.status).toBe('diganti')
    expect(r.json!.data.jam_mulai).toBe('13:00')
  })

  test('dosen pengampu menandai diliburkan: 200', async () => {
    const j = await dosenJadwal()
    const r = await call('PATCH', `/api/v1/academic/jadwal-kuliah/${j.id}`, {
      role: 'dosen',
      body: { status: 'diliburkan', alasan: `Uji K-02 libur ${uid()}` },
    })
    assertRouteExists(r.json, 'A03')
    expect(r.status).toBe(200)
    expect(r.json!.data.status).toBe('diliburkan')
  })

  test('admin jurusan mengubah jadwal apa pun di jurusannya: 200', async () => {
    const j = await dosenJadwal()
    const r = await call('PATCH', `/api/v1/academic/jadwal-kuliah/${j.id}`, {
      role: 'admin',
      body: { ruangan_id: j.ruangan_id, alasan: `Uji admin ${uid()}` },
    })
    assertRouteExists(r.json, 'A03')
    expect(r.status).toBe(200)
  })

  test('tanpa token -> 401 UNAUTHORIZED', async () => {
    const r = await call('PATCH', `/api/v1/academic/jadwal-kuliah/${NIL_UUID}`, { body: { status: 'diliburkan', alasan: 'x' } })
    assertRouteExists(r.json, 'A03')
    expect(r.status).toBe(401)
    expectError(r.json, 'UNAUTHORIZED')
  })

  test('mahasiswa mengubah jadwal -> 403 (bukan peran A03)', async () => {
    const j = await dosenJadwal()
    const r = await call('PATCH', `/api/v1/academic/jadwal-kuliah/${j.id}`, { role: 'mahasiswa', body: { status: 'diliburkan', alasan: 'x' } })
    assertRouteExists(r.json, 'A03')
    expect(r.status).toBe(403)
    expectError(r.json, 'FORBIDDEN')
  })

  test('dosen LAIN (bukan pengampu) mengubah jadwal -> 403 (K-02, instruksi tugas; lihat D3)', async () => {
    const j = await dosenJadwal()
    const r = await call('PATCH', `/api/v1/academic/jadwal-kuliah/${j.id}`, {
      role: 'dosen2',
      body: { status: 'diliburkan', alasan: 'dosen lain' },
    })
    assertRouteExists(r.json, 'A03')
    expect(r.status).toBe(403)
    expectError(r.json, 'FORBIDDEN')
  })

  test('id tidak ada -> 404 NOT_FOUND (bukan "Not Found" route)', async () => {
    const r = await call('PATCH', `/api/v1/academic/jadwal-kuliah/${NIL_UUID}`, { role: 'admin', body: { status: 'diliburkan', alasan: 'x' } })
    assertRouteExists(r.json, 'A03')
    expect(r.status).toBe(404)
    expectError(r.json, 'NOT_FOUND')
  })

  test('validasi: body kosong {} -> 400 (minProperties 1)', async () => {
    const j = await dosenJadwal()
    const r = await call('PATCH', `/api/v1/academic/jadwal-kuliah/${j.id}`, { role: 'admin', body: {} })
    assertRouteExists(r.json, 'A03')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('validasi: status=batal (di luar enum aktif/diganti/diliburkan) -> 400', async () => {
    const j = await dosenJadwal()
    const r = await call('PATCH', `/api/v1/academic/jadwal-kuliah/${j.id}`, { role: 'admin', body: { status: 'batal' } })
    assertRouteExists(r.json, 'A03')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('validasi: jam_mulai=9 pagi (bukan HH:mm) -> 400', async () => {
    const j = await dosenJadwal()
    const r = await call('PATCH', `/api/v1/academic/jadwal-kuliah/${j.id}`, { role: 'admin', body: { jam_mulai: '9 pagi' } })
    assertRouteExists(r.json, 'A03')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  // Pasangan jadwal segar untuk uji bentrok (rekonsiliasi 25 Nov 2026):
  // test lama memakai 2 jadwal SEED (dosenJadwal + adminJadwalLainDari),
  // tapi test A03 sebelumnya di file yang sama SUDAH memutasinya (jam diganti,
  // status diliburkan -> reservasinya 'batal'), sehingga slot "bentrok" itu
  // sebenarnya sudah bebas dan PATCH lolos 200. Pasangan segar di hari tanpa
  // jadwal seed (Kamis/Jumat) membuat uji ini independen terhadap urutan.
  async function jadwalBentrokPair(hari: string) {
    const j = await dosenJadwal()
    const mk = async (jam_mulai: string, jam_selesai: string) => {
      const r = await call('POST', '/api/v1/academic/jadwal-kuliah', {
        role: 'admin',
        body: {
          kelas_id: j.kelas_id, mata_kuliah_id: j.mata_kuliah_id, dosen_id: j.dosen_id,
          ruangan_id: RUANGAN_AULA, hari, jam_mulai, jam_selesai,
        },
      })
      if (r.status !== 201) throw new Error(`FIXTURE BENTROK: buat jadwal ${hari} ${jam_mulai} -> ${r.status} ${JSON.stringify(r.json)}`)
      return r.json!.data as any
    }
    const a = await mk('08:00', '10:00')
    const b = await mk('10:00', '12:00')
    return { a, b }
  }

  test('geser ke slot yang bentrok peminjaman disetujui/event -> 409 CONFLICT_DETECTED + alternatives[]', async () => {
    // Slot bentrok: ruangan+hari+jam jadwal LAIN yang masih aktif (pasangan segar).
    const { a, b } = await jadwalBentrokPair('Kamis')
    const r = await call('PATCH', `/api/v1/academic/jadwal-kuliah/${a.id}`, {
      role: 'admin',
      body: { ruangan_id: b.ruangan_id, hari: b.hari, jam_mulai: b.jam_mulai, jam_selesai: b.jam_selesai, alasan: `Uji bentrok ${uid()}` },
    })
    assertRouteExists(r.json, 'A03')
    expect(r.status).toBe(409)
    expectError(r.json, 'CONFLICT_DETECTED')
    expect(Array.isArray(r.json!.error.alternatives)).toBe(true)
    expect(r.json!.error.alternatives.length).toBeGreaterThan(0)
  })

  test('geser dengan konfirmasi_bentrok=true oleh Admin Jurusan -> 200 (panduan §3.4: konfirmasi eksplisit)', async () => {
    const { a, b } = await jadwalBentrokPair('Jumat')
    const r = await call('PATCH', `/api/v1/academic/jadwal-kuliah/${a.id}`, {
      role: 'admin',
      body: { ruangan_id: b.ruangan_id, hari: b.hari, jam_mulai: b.jam_mulai, jam_selesai: b.jam_selesai, alasan: `Uji konfirmasi ${uid()}`, konfirmasi_bentrok: true },
    })
    assertRouteExists(r.json, 'A03')
    expect(r.status).toBe(200)
  })
})

// ===========================================================================
// A04 — GET /mata-kuliah (UC-08)
// ===========================================================================
describe('A04 GET /api/v1/academic/mata-kuliah', () => {
  test('mahasiswa melihat daftar mata kuliah: 200 + field kode/nama/sks/semester/prodi', async () => {
    const r = await call('GET', '/api/v1/academic/mata-kuliah', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A04')
    expect(r.status).toBe(200)
    const items = expectList(r.json)
    if (items.length > 0) {
      for (const f of ['id', 'kode', 'nama', 'sks', 'semester', 'prodi']) {
        expect(items[0], `field mata_kuliah.${f} hilang`).toHaveProperty(f)
      }
    }
  })

  test('dosen dan admin juga boleh baca: 200', async () => {
    for (const role of ['dosen', 'admin'] as const) {
      const r = await call('GET', '/api/v1/academic/mata-kuliah', { role })
      assertRouteExists(r.json, 'A04')
      expect(r.status).toBe(200)
    }
  })

  test('tanpa token -> 401 UNAUTHORIZED', async () => {
    const r = await call('GET', '/api/v1/academic/mata-kuliah')
    assertRouteExists(r.json, 'A04')
    expect(r.status).toBe(401)
    expectError(r.json, 'UNAUTHORIZED')
  })

  // RBAC FIX 28 Nov 2026: pengelola/ormawa/panitia kini boleh membaca
  // mata kuliah (katalog penunjang jadwal) — sebelumnya 403.
  test('pengelola fasilitas / ormawa / panitia -> 200 (RBAC fix: A04 dibuka untuk semua peran login)', async () => {
    for (const role of ['pengelola', 'pengurus', 'panitia'] as const) {
      const r = await call('GET', '/api/v1/academic/mata-kuliah', { role })
      assertRouteExists(r.json, 'A04')
      expect(r.status).toBe(200)
      expectList(r.json)
    }
  })

  test('filter semester=3 hanya mengembalikan semester 3', async () => {
    const r = await call('GET', '/api/v1/academic/mata-kuliah?semester=3', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A04')
    expect(r.status).toBe(200)
    for (const m of expectList(r.json)) expect(m.semester).toBe(3)
  })

  test('validasi: semester=0 -> 400 (minimum 1)', async () => {
    const r = await call('GET', '/api/v1/academic/mata-kuliah?semester=0', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A04')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })
})

// ===========================================================================
// A05 — GET /tugas (UC-10)
// ===========================================================================
describe('A05 GET /api/v1/academic/tugas', () => {
  test('mahasiswa melihat tugas terurut deadline terdekat: 200, urutan menaik', async () => {
    const r = await call('GET', '/api/v1/academic/tugas', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A05')
    expect(r.status).toBe(200)
    const items = expectList(r.json)
    const deadlines = items.map((t) => new Date(t.deadline).getTime())
    expect(deadlines).toEqual([...deadlines].sort((a, b) => a - b))
    for (const t of items) {
      for (const f of ['id', 'mata_kuliah_id', 'kelas_id', 'judul', 'deadline']) {
        expect(t, `field tugas.${f} hilang`).toHaveProperty(f)
      }
      expect(['belum', 'selesai', 'terlambat']).toContain(t.status)
    }
  })

  test('tugas yang deadline-nya lewat dan masih belum TIDAK tampil sebagai "belum" — harus "terlambat" (dihitung sistem, fondasi §1.3.2)', async () => {
    const r = await call('GET', '/api/v1/academic/tugas?per_page=100', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A05')
    expect(r.status).toBe(200)
    const now = Date.now()
    for (const t of r.json!.data as any[]) {
      if (new Date(t.deadline).getTime() < now) {
        expect(t.status, `tugas ${t.id} deadline lewat tapi status=${t.status}`).not.toBe('belum')
      }
    }
  })

  test('filter status=belum hanya mengembalikan belum/terlambat? — pin: hanya status yang diminta', async () => {
    const r = await call('GET', '/api/v1/academic/tugas?status=belum', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A05')
    expect(r.status).toBe(200)
    for (const t of expectList(r.json)) expect(t.status).toBe('belum')
  })

  test('filter mendesak=true hanya tugas deadline < 48 jam dan belum selesai', async () => {
    const r = await call('GET', '/api/v1/academic/tugas?mendesak=true', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A05')
    expect(r.status).toBe(200)
    const limit = Date.now() + 48 * 3600 * 1000
    for (const t of expectList(r.json)) {
      expect(new Date(t.deadline).getTime()).toBeLessThanOrEqual(limit)
      expect(t.status).not.toBe('selesai')
    }
  })

  test('dosen melihat tugas yang dibuatnya: 200', async () => {
    const r = await call('GET', '/api/v1/academic/tugas', { role: 'dosen' })
    assertRouteExists(r.json, 'A05')
    expect(r.status).toBe(200)
    expectList(r.json)
  })

  test('tanpa token -> 401 UNAUTHORIZED', async () => {
    const r = await call('GET', '/api/v1/academic/tugas')
    assertRouteExists(r.json, 'A05')
    expect(r.status).toBe(401)
    expectError(r.json, 'UNAUTHORIZED')
  })

  test('pengelola fasilitas -> 403 (matriks fondasi §3: tidak ada R pada tugas)', async () => {
    const r = await call('GET', '/api/v1/academic/tugas', { role: 'pengelola' })
    assertRouteExists(r.json, 'A05')
    expect(r.status).toBe(403)
    expectError(r.json, 'FORBIDDEN')
  })

  test('mahasiswa meminta kelas_id kelas lain -> 404 (A5: scope query; lihat asumsi)', async () => {
    const kelasLain = KELAS_TI3B || NIL_UUID
    const r = await call('GET', `/api/v1/academic/tugas?kelas_id=${kelasLain}`, { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A05')
    expect(r.status).toBe(404)
    expectError(r.json, 'NOT_FOUND')
  })

  test('validasi: status=hilang (di luar enum) -> 400', async () => {
    const r = await call('GET', '/api/v1/academic/tugas?status=hilang', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A05')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('validasi: sort=acak -> 400', async () => {
    const r = await call('GET', '/api/v1/academic/tugas?sort=acak', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A05')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })
})

// ===========================================================================
// A06 — POST /tugas (UC-11, Dosen saja)
// ===========================================================================
describe('A06 POST /api/v1/academic/tugas', () => {
  const payload = (over: Record<string, unknown> = {}) => ({
    mata_kuliah_id: 'mk-dummy',
    kelas_id: KELAS_TI3A || NIL_UUID,
    judul: `Tugas Uji ${uid()}`,
    deskripsi: 'Tugas untuk test kontrak A06',
    deadline: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
    ...over,
  })

  test('dosen membuat tugas: 201 { data } + muncul di daftar tugas mahasiswa kelas itu', async () => {
    // Pakai matkul + kelas nyata yang diampu dosen (dari tugas seed miliknya).
    const mine = await dosenTugas()
    const body = payload({ mata_kuliah_id: mine.mata_kuliah_id, kelas_id: mine.kelas_id })
    const r = await call('POST', '/api/v1/academic/tugas', { role: 'dosen', body })
    assertRouteExists(r.json, 'A06')
    expect(r.status).toBe(201)
    expect(r.json!.data.judul).toBe(body.judul)
    expect(r.json!.data.kelas_id).toBe(body.kelas_id)
    // Baris tugas_status=belum dibuat untuk mahasiswa sasaran (UC-11):
    // tugas baru harus terlihat di A05 mahasiswa.
    const list = await call('GET', '/api/v1/academic/tugas?per_page=100', { role: 'mahasiswa' })
    expect(list.status).toBe(200)
    expect((list.json!.data as any[]).some((t) => t.id === r.json!.data.id)).toBe(true)
  })

  test('tanpa token -> 401 UNAUTHORIZED', async () => {
    const r = await call('POST', '/api/v1/academic/tugas', { body: payload() })
    assertRouteExists(r.json, 'A06')
    expect(r.status).toBe(401)
    expectError(r.json, 'UNAUTHORIZED')
  })

  test('mahasiswa membuat tugas -> 403', async () => {
    const r = await call('POST', '/api/v1/academic/tugas', { role: 'mahasiswa', body: payload() })
    assertRouteExists(r.json, 'A06')
    expect(r.status).toBe(403)
    expectError(r.json, 'FORBIDDEN')
  })

  test('admin jurusan membuat tugas -> 403 (A06 hanya Dosen; guard DOSEN_SA)', async () => {
    const r = await call('POST', '/api/v1/academic/tugas', { role: 'admin', body: payload() })
    assertRouteExists(r.json, 'A06')
    expect(r.status).toBe(403)
    expectError(r.json, 'FORBIDDEN')
  })

  test('validasi: tanpa judul -> 400', async () => {
    const { judul: _j, ...noJudul } = payload()
    const r = await call('POST', '/api/v1/academic/tugas', { role: 'dosen', body: noJudul })
    assertRouteExists(r.json, 'A06')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('validasi: deadline bukan date-time -> 400', async () => {
    const r = await call('POST', '/api/v1/academic/tugas', { role: 'dosen', body: payload({ deadline: 'besok sore' }) })
    assertRouteExists(r.json, 'A06')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('validasi: deadline di masa lalu -> 400 (UC-11: ditolak dengan pesan)', async () => {
    const r = await call('POST', '/api/v1/academic/tugas', {
      role: 'dosen',
      body: payload({ deadline: new Date(Date.now() - 3600 * 1000).toISOString() }),
    })
    assertRouteExists(r.json, 'A06')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('validasi: tautan_kumpul bukan URI -> 400', async () => {
    const r = await call('POST', '/api/v1/academic/tugas', { role: 'dosen', body: payload({ tautan_kumpul: 'bukan-url' }) })
    assertRouteExists(r.json, 'A06')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('dosen membuat tugas untuk kelas yang BUKAN ampuannya -> 403/404 (service scope, UC-11)', async () => {
    if (!KELAS_TI3B) throw new Error('FIXTURE BELUM DIISI: SUPERPNJ_TEST_KELAS_TI3B_ID belum diisi (butuh kelas di luar ampuan dosen@demo)')
    const mine = await dosenTugas()
    const r = await call('POST', '/api/v1/academic/tugas', { role: 'dosen', body: payload({ mata_kuliah_id: mine.mata_kuliah_id, kelas_id: KELAS_TI3B }) })
    assertRouteExists(r.json, 'A06')
    expect([403, 404]).toContain(r.status)
    expectError(r.json, r.status === 403 ? 'FORBIDDEN' : 'NOT_FOUND')
  })
})

// ===========================================================================
// A07 — PATCH /tugas/:id (UC-11, Dosen pembuat, sebelum deadline)
// ===========================================================================
describe('A07 PATCH /api/v1/academic/tugas/:id', () => {
  test('dosen pembuat mengubah judul tugasnya: 200', async () => {
    const t = await dosenTugasAktif()
    const r = await call('PATCH', `/api/v1/academic/tugas/${t.id}`, { role: 'dosen', body: { judul: `Tugas Diubah ${uid()}` } })
    assertRouteExists(r.json, 'A07')
    expect(r.status).toBe(200)
    expect(r.json!.data.judul).toContain('Tugas Diubah')
  })

  test('tanpa token -> 401 UNAUTHORIZED', async () => {
    const r = await call('PATCH', `/api/v1/academic/tugas/${NIL_UUID}`, { body: { judul: 'x' } })
    assertRouteExists(r.json, 'A07')
    expect(r.status).toBe(401)
    expectError(r.json, 'UNAUTHORIZED')
  })

  test('mahasiswa mengubah tugas -> 403', async () => {
    const t = await dosenTugas()
    const r = await call('PATCH', `/api/v1/academic/tugas/${t.id}`, { role: 'mahasiswa', body: { judul: 'x' } })
    assertRouteExists(r.json, 'A07')
    expect(r.status).toBe(403)
    expectError(r.json, 'FORBIDDEN')
  })

  test('dosen LAIN (bukan pembuat) mengubah tugas -> 403', async () => {
    const t = await dosenTugas()
    const r = await call('PATCH', `/api/v1/academic/tugas/${t.id}`, { role: 'dosen2', body: { judul: 'x' } })
    assertRouteExists(r.json, 'A07')
    expect(r.status).toBe(403)
    expectError(r.json, 'FORBIDDEN')
  })

  test('id tidak ada -> 404 NOT_FOUND', async () => {
    const r = await call('PATCH', `/api/v1/academic/tugas/${NIL_UUID}`, { role: 'dosen', body: { judul: 'x' } })
    assertRouteExists(r.json, 'A07')
    expect(r.status).toBe(404)
    expectError(r.json, 'NOT_FOUND')
  })

  test('validasi: body kosong {} -> 400 (minProperties 1)', async () => {
    const t = await dosenTugas()
    const r = await call('PATCH', `/api/v1/academic/tugas/${t.id}`, { role: 'dosen', body: {} })
    assertRouteExists(r.json, 'A07')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('validasi: deadline bukan date-time -> 400', async () => {
    const t = await dosenTugas()
    const r = await call('PATCH', `/api/v1/academic/tugas/${t.id}`, { role: 'dosen', body: { deadline: 'kemarin' } })
    assertRouteExists(r.json, 'A07')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('mengubah tugas yang deadline-nya sudah lewat -> 422 INVALID_TRANSITION (A4: hanya sebelum deadline)', async () => {
    const t = await tugasLambat()
    if (!t) throw new Error('FIXTURE BELUM DIISI: tidak ada tugas seed yang deadline-nya sudah lewat (butuh 1 tugas overdue untuk uji A07)')
    const r = await call('PATCH', `/api/v1/academic/tugas/${t.id}`, { role: 'dosen', body: { judul: `Terlambat ${uid()}` } })
    assertRouteExists(r.json, 'A07')
    expect(r.status).toBe(422)
    expectError(r.json, 'INVALID_TRANSITION')
  })
})

// ===========================================================================
// A08 — PATCH /tugas/:id/status (UC-12, Mahasiswa pemilik baris)
// ===========================================================================
describe('A08 PATCH /api/v1/academic/tugas/:id/status', () => {
  test('mahasiswa menandai tugasnya selesai: 200 + status selesai', async () => {
    const r0 = await call('GET', '/api/v1/academic/tugas?status=belum&per_page=100', { role: 'mahasiswa' })
    assertRouteExists(r0.json, 'A05')
    if (r0.status !== 200) throw new Error(`FIXTURE BELUM DIISI: A05 mahasiswa -> ${r0.status}`)
    const open = (r0.json!.data as any[])[0]
    if (!open) throw new Error('FIXTURE BELUM DIISI: mahasiswa tidak punya tugas berstatus belum')
    const r = await call('PATCH', `/api/v1/academic/tugas/${open.id}/status`, { role: 'mahasiswa', body: { status: 'selesai' } })
    assertRouteExists(r.json, 'A08')
    expect(r.status).toBe(200)
    expect(r.json!.data.status).toBe('selesai')
    // Tugas selesai hilang dari filter Mendesak (UC-12 post-condition).
    const m = await call('GET', '/api/v1/academic/tugas?mendesak=true&per_page=100', { role: 'mahasiswa' })
    expect((m.json!.data as any[]).some((t) => t.id === open.id)).toBe(false)
  })

  test('tanpa token -> 401 UNAUTHORIZED', async () => {
    const r = await call('PATCH', `/api/v1/academic/tugas/${NIL_UUID}/status`, { body: { status: 'selesai' } })
    assertRouteExists(r.json, 'A08')
    expect(r.status).toBe(401)
    expectError(r.json, 'UNAUTHORIZED')
  })

  test('dosen mengubah tugas_status mahasiswa -> 403 (fondasi §1.3.2: dosen tidak boleh)', async () => {
    const t = await dosenTugas()
    const r = await call('PATCH', `/api/v1/academic/tugas/${t.id}/status`, { role: 'dosen', body: { status: 'selesai' } })
    assertRouteExists(r.json, 'A08')
    expect(r.status).toBe(403)
    expectError(r.json, 'FORBIDDEN')
  })

  test('mahasiswa menandai tugas kelas lain (bukan KRS-nya) -> 404 IDOR', async () => {
    if (!KELAS_TI3B) throw new Error('FIXTURE BELUM DIISI: SUPERPNJ_TEST_KELAS_TI3B_ID belum diisi')
    const r0 = await call('GET', `/api/v1/academic/tugas?kelas_id=${KELAS_TI3B}&per_page=100`, { role: 'admin' })
    if (r0.status !== 200) throw new Error(`FIXTURE BELUM DIISI: A05 admin kelas TI-3B -> ${r0.status}`)
    const other = (r0.json!.data as any[])[0]
    if (!other) throw new Error('FIXTURE BELUM DIISI: tidak ada tugas seed untuk kelas TI-3B')
    const r = await call('PATCH', `/api/v1/academic/tugas/${other.id}/status`, { role: 'mahasiswa', body: { status: 'selesai' } })
    assertRouteExists(r.json, 'A08')
    expect(r.status).toBe(404)
    expectError(r.json, 'NOT_FOUND')
  })

  test('id tugas tidak ada -> 404 NOT_FOUND', async () => {
    const r = await call('PATCH', `/api/v1/academic/tugas/${NIL_UUID}/status`, { role: 'mahasiswa', body: { status: 'selesai' } })
    assertRouteExists(r.json, 'A08')
    expect(r.status).toBe(404)
    expectError(r.json, 'NOT_FOUND')
  })

  test('validasi: status=terlambat dipilih manual -> 400 (terlambat dihitung sistem)', async () => {
    const t = await dosenTugas()
    const r = await call('PATCH', `/api/v1/academic/tugas/${t.id}/status`, { role: 'mahasiswa', body: { status: 'terlambat' } })
    assertRouteExists(r.json, 'A08')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('validasi: status=belum (mundur dari selesai) -> 400', async () => {
    const t = await dosenTugas()
    const r = await call('PATCH', `/api/v1/academic/tugas/${t.id}/status`, { role: 'mahasiswa', body: { status: 'belum' } })
    assertRouteExists(r.json, 'A08')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('tandai selesai dua kali -> 200 idempotent ATAU 422 INVALID_TRANSITION (A6: keputusan service)', async () => {
    const r0 = await call('GET', '/api/v1/academic/tugas?status=belum&per_page=100', { role: 'mahasiswa' })
    if (r0.status !== 200) throw new Error(`FIXTURE BELUM DIISI: A05 mahasiswa -> ${r0.status}`)
    const open = (r0.json!.data as any[])[0]
    if (!open) throw new Error('FIXTURE BELUM DIISI: mahasiswa tidak punya tugas berstatus belum')
    const first = await call('PATCH', `/api/v1/academic/tugas/${open.id}/status`, { role: 'mahasiswa', body: { status: 'selesai' } })
    expect(first.status).toBe(200)
    const second = await call('PATCH', `/api/v1/academic/tugas/${open.id}/status`, { role: 'mahasiswa', body: { status: 'selesai' } })
    assertRouteExists(second.json, 'A08')
    expect([200, 422]).toContain(second.status)
    if (second.status === 200) expect(second.json!.data.status).toBe('selesai')
    else expectError(second.json, 'INVALID_TRANSITION')
  })
})

// ===========================================================================
// A09 — GET /pengumuman (UC-14)
// ===========================================================================
describe('A09 GET /api/v1/academic/pengumuman', () => {
  test('mahasiswa melihat pengumuman sesuai sasarannya: 200 + field lengkap', async () => {
    const r = await call('GET', '/api/v1/academic/pengumuman', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A09')
    expect(r.status).toBe(200)
    const items = expectList(r.json)
    for (const p of items) {
      for (const f of ['id', 'judul', 'isi', 'sasaran_type', 'prioritas']) {
        expect(p, `field pengumuman.${f} hilang`).toHaveProperty(f)
      }
      expect(['kampus', 'jurusan', 'kelas', 'organisasi', 'fasilitas', 'event']).toContain(p.sasaran_type)
      expect(['biasa', 'penting']).toContain(p.prioritas)
    }
  })

  test('semua peran login boleh baca pengumuman: 200', async () => {
    for (const role of ['dosen', 'admin', 'pengelola', 'pengurus', 'panitia'] as const) {
      const r = await call('GET', '/api/v1/academic/pengumuman', { role })
      assertRouteExists(r.json, 'A09')
      expect(r.status).toBe(200)
    }
  })

  test('tanpa token -> 401 UNAUTHORIZED', async () => {
    const r = await call('GET', '/api/v1/academic/pengumuman')
    assertRouteExists(r.json, 'A09')
    expect(r.status).toBe(401)
    expectError(r.json, 'UNAUTHORIZED')
  })

  test('pengumuman untuk kelas TI-3B TIDAK muncul di daftar mahasiswa TI-3A (UC-14)', async () => {
    if (!KELAS_TI3B) throw new Error('FIXTURE BELUM DIISI: SUPERPNJ_TEST_KELAS_TI3B_ID belum diisi (butuh id kelas lain untuk uji scope A09)')
    const r = await call('GET', '/api/v1/academic/pengumuman?per_page=100', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A09')
    expect(r.status).toBe(200)
    const leak = (r.json!.data as any[]).filter((p) => p.sasaran_type === 'kelas' && p.sasaran_id === KELAS_TI3B)
    expect(leak).toEqual([])
  })

  test('filter prioritas=penting hanya mengembalikan yang penting', async () => {
    const r = await call('GET', '/api/v1/academic/pengumuman?prioritas=penting', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A09')
    expect(r.status).toBe(200)
    for (const p of expectList(r.json)) expect(p.prioritas).toBe('penting')
  })

  test('validasi: sasaran_type=desa (di luar enum) -> 400', async () => {
    const r = await call('GET', '/api/v1/academic/pengumuman?sasaran_type=desa', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A09')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('validasi: prioritas=darurat -> 400', async () => {
    const r = await call('GET', '/api/v1/academic/pengumuman?prioritas=darurat', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A09')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })
})

// ===========================================================================
// A10 — POST /pengumuman (UC-13)
// ===========================================================================
describe('A10 POST /api/v1/academic/pengumuman', () => {
  const payload = (over: Record<string, unknown> = {}) => ({
    judul: `Pengumuman Uji ${uid()}`,
    isi: 'Isi pengumuman untuk test kontrak A10.',
    sasaran_type: 'kampus',
    prioritas: 'biasa',
    ...over,
  })

  test('admin membuat pengumuman kampus prioritas penting: 201', async () => {
    const r = await call('POST', '/api/v1/academic/pengumuman', { role: 'admin', body: payload({ prioritas: 'penting' }) })
    assertRouteExists(r.json, 'A10')
    expect(r.status).toBe(201)
    expect(r.json!.data.sasaran_type).toBe('kampus')
    expect(r.json!.data.prioritas).toBe('penting')
  })

  test('dosen membuat pengumuman untuk kelas yang ia ampu: 201', async () => {
    const j = await dosenJadwal()
    const r = await call('POST', '/api/v1/academic/pengumuman', {
      role: 'dosen',
      body: payload({ sasaran_type: 'kelas', sasaran_id: j.kelas_id }),
    })
    assertRouteExists(r.json, 'A10')
    expect(r.status).toBe(201)
    expect(r.json!.data.sasaran_type).toBe('kelas')
  })

  test('pengurus membuat pengumuman untuk organisasinya: 201 (sasaran organisasi HMJ)', async () => {
    // sasaran_id organisasi HMJ tidak dipin di seed doc — ambil dari daftar
    // pengumuman yang sudah ada (sasaran organisasi) bila ada.
    const list = await call('GET', '/api/v1/academic/pengumuman?sasaran_type=organisasi&per_page=100', { role: 'pengurus' })
    if (list.status !== 200) throw new Error(`FIXTURE BELUM DIISI: A09 pengurus -> ${list.status}`)
    const org = (list.json!.data as any[])[0]
    if (!org?.sasaran_id) throw new Error('FIXTURE BELUM DIISI: tidak ada pengumuman seed sasaran organisasi (seed §4.4: 1 sasaran organisasi HMJ)')
    const r = await call('POST', '/api/v1/academic/pengumuman', {
      role: 'pengurus',
      body: payload({ sasaran_type: 'organisasi', sasaran_id: org.sasaran_id }),
    })
    assertRouteExists(r.json, 'A10')
    expect(r.status).toBe(201)
  })

  test('tanpa token -> 401 UNAUTHORIZED', async () => {
    const r = await call('POST', '/api/v1/academic/pengumuman', { body: payload() })
    assertRouteExists(r.json, 'A10')
    expect(r.status).toBe(401)
    expectError(r.json, 'UNAUTHORIZED')
  })

  test('mahasiswa membuat pengumuman -> 403 (UC-13: mahasiswa tidak membuat)', async () => {
    const r = await call('POST', '/api/v1/academic/pengumuman', { role: 'mahasiswa', body: payload() })
    assertRouteExists(r.json, 'A10')
    expect(r.status).toBe(403)
    expectError(r.json, 'FORBIDDEN')
  })

  test('validasi: tanpa judul -> 400', async () => {
    const { judul: _j, ...noJudul } = payload()
    const r = await call('POST', '/api/v1/academic/pengumuman', { role: 'admin', body: noJudul })
    assertRouteExists(r.json, 'A10')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('validasi: sasaran_type=desa -> 400', async () => {
    const r = await call('POST', '/api/v1/academic/pengumuman', { role: 'admin', body: payload({ sasaran_type: 'desa' }) })
    assertRouteExists(r.json, 'A10')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('validasi: prioritas=darurat -> 400', async () => {
    const r = await call('POST', '/api/v1/academic/pengumuman', { role: 'admin', body: payload({ prioritas: 'darurat' }) })
    assertRouteExists(r.json, 'A10')
    expect(r.status).toBe(400)
    expectError(r.json, 'VALIDATION_ERROR')
  })

  test('dosen membuat pengumuman untuk kelas yang BUKAN ampuannya -> 403/404 (service scope, UC-13)', async () => {
    if (!KELAS_TI3B) throw new Error('FIXTURE BELUM DIISI: SUPERPNJ_TEST_KELAS_TI3B_ID belum diisi')
    const r = await call('POST', '/api/v1/academic/pengumuman', {
      role: 'dosen',
      body: payload({ sasaran_type: 'kelas', sasaran_id: KELAS_TI3B }),
    })
    assertRouteExists(r.json, 'A10')
    expect([403, 404]).toContain(r.status)
    expectError(r.json, r.status === 403 ? 'FORBIDDEN' : 'NOT_FOUND')
  })
})

// ===========================================================================
// A11 — GET /kelas/:kelasId (UC-08)
// ===========================================================================
describe('A11 GET /api/v1/academic/kelas/:kelasId', () => {
  test('admin melihat detail kelas: 200 + wali kelas + jumlah mahasiswa', async () => {
    if (!KELAS_TI3A) throw new Error('FIXTURE BELUM DIISI: SUPERPNJ_TEST_KELAS_TI3A_ID belum diisi')
    const r = await call('GET', `/api/v1/academic/kelas/${KELAS_TI3A}`, { role: 'admin' })
    assertRouteExists(r.json, 'A11')
    expect(r.status).toBe(200)
    for (const f of ['id', 'nama', 'prodi', 'angkatan', 'wali_kelas_id', 'jumlah_mahasiswa']) {
      expect(r.json!.data, `field kelas.${f} hilang`).toHaveProperty(f)
    }
    expect(typeof r.json!.data.jumlah_mahasiswa).toBe('number')
  })

  test('tanpa token -> 401 UNAUTHORIZED', async () => {
    const r = await call('GET', `/api/v1/academic/kelas/${KELAS_TI3A || NIL_UUID}`)
    assertRouteExists(r.json, 'A11')
    expect(r.status).toBe(401)
    expectError(r.json, 'UNAUTHORIZED')
  })

  // RBAC FIX 28 Nov 2026: mahasiswa kini boleh membaca detail kelasnya
  // SENDIRI (scope: kelas_id == kelas miliknya); kelas lain tetap 404.
  test('mahasiswa melihat detail kelasnya SENDIRI -> 200', async () => {
    if (!KELAS_TI3A) throw new Error('FIXTURE BELUM DIISI: SUPERPNJ_TEST_KELAS_TI3A_ID belum diisi')
    const r = await call('GET', `/api/v1/academic/kelas/${KELAS_TI3A}`, { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A11')
    expect(r.status).toBe(200)
    expect(r.json!.data.id).toBe(KELAS_TI3A)
  })

  test('mahasiswa melihat detail kelas LAIN -> 404 IDOR (bukan 403)', async () => {
    if (!KELAS_TI3B) throw new Error('FIXTURE BELUM DIISI: SUPERPNJ_TEST_KELAS_TI3B_ID belum diisi')
    const r = await call('GET', `/api/v1/academic/kelas/${KELAS_TI3B}`, { role: 'mahasiswa' })
    assertRouteExists(r.json, 'A11')
    expect(r.status).toBe(404)
    expectError(r.json, 'NOT_FOUND')
  })

  test('pengelola fasilitas melihat detail kelas -> 403 (tetap, bukan pembaca A11)', async () => {
    if (!KELAS_TI3A) throw new Error('FIXTURE BELUM DIISI: SUPERPNJ_TEST_KELAS_TI3A_ID belum diisi')
    const r = await call('GET', `/api/v1/academic/kelas/${KELAS_TI3A}`, { role: 'pengelola' })
    assertRouteExists(r.json, 'A11')
    expect(r.status).toBe(403)
    expectError(r.json, 'FORBIDDEN')
  })

  test('dosen BUKAN wali kelas itu -> 404 IDOR (service: hanya wali)', async () => {
    if (!KELAS_TI3B) throw new Error('FIXTURE BELUM DIISI: SUPERPNJ_TEST_KELAS_TI3B_ID belum diisi (butuh kelas yang dosen@demo bukan walinya)')
    const r = await call('GET', `/api/v1/academic/kelas/${KELAS_TI3B}`, { role: 'dosen' })
    assertRouteExists(r.json, 'A11')
    expect(r.status).toBe(404)
    expectError(r.json, 'NOT_FOUND')
  })

  test('kelas tidak ada -> 404 NOT_FOUND', async () => {
    const r = await call('GET', `/api/v1/academic/kelas/${NIL_UUID}`, { role: 'admin' })
    assertRouteExists(r.json, 'A11')
    expect(r.status).toBe(404)
    expectError(r.json, 'NOT_FOUND')
  })
})

// ===========================================================================
// Audit — tiap mutasi menulis audit_log (fondasi §1.3.7 butir 4).
// Verifikasi lewat S02 GET /api/v1/audit-log (OpenAPI §2.7) — endpoint itu
// MENDARAT rekonsiliasi 25 Nov 2026 (plugin `auditLog` di core/audit.ts,
// dipasang di app.ts). Lihat juga D5 di header file.
// ===========================================================================
describe('Audit S02 — mutasi Modul A tercatat di audit_log', () => {
  test('A03 ubah jadwal -> ada baris audit (entitas=jadwal_kuliah) untuk super_admin', async () => {
    // Jadwal SEGAR (rekonsiliasi 25 Nov 2026): test lama memakai jadwal seed,
    // tapi test A03 sebelumnya sudah memutasinya (ada yang 'diliburkan') —
    // transisi diliburkan -> diganti tidak diizinkan sehingga PATCH 409.
    // Jadwal segar di Sabtu (tanpa jadwal seed) selalu 'aktif' -> 'diganti' 200.
    const seed = await dosenJadwal()
    const created = await call('POST', '/api/v1/academic/jadwal-kuliah', {
      role: 'admin',
      body: {
        kelas_id: seed.kelas_id, mata_kuliah_id: seed.mata_kuliah_id, dosen_id: seed.dosen_id,
        ruangan_id: RUANGAN_AULA, hari: 'Sabtu', jam_mulai: '08:00', jam_selesai: '10:00',
      },
    })
    if (created.status !== 201) throw new Error(`FIXTURE AUDIT: buat jadwal Sabtu -> ${created.status} ${JSON.stringify(created.json)}`)
    const j = created.json!.data as any
    const mut = await call('PATCH', `/api/v1/academic/jadwal-kuliah/${j.id}`, {
      role: 'dosen',
      body: { status: 'diganti', alasan: `Uji audit ${uid()}` },
    })
    expect(mut.status).toBe(200)
    const r = await call('GET', `/api/v1/audit-log?entitas=jadwal_kuliah&entitas_id=${j.id}&per_page=5`, { role: 'superadmin' })
    assertRouteExists(r.json, 'S02 audit-log')
    expect(r.status).toBe(200)
    const rows = r.json!.data as any[]
    expect(rows.length).toBeGreaterThan(0)
    expect(rows[0].entitas).toBe('jadwal_kuliah')
    expect(rows[0].sebelum).toBeDefined()
    expect(rows[0].sesudah).toBeDefined()
  })

  test('A06 buat tugas -> ada baris audit (entitas=tugas)', async () => {
    const mine = await dosenTugas()
    const created = await call('POST', '/api/v1/academic/tugas', {
      role: 'dosen',
      body: {
        mata_kuliah_id: mine.mata_kuliah_id,
        kelas_id: mine.kelas_id,
        judul: `Tugas Audit ${uid()}`,
        deadline: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      },
    })
    expect(created.status).toBe(201)
    const r = await call('GET', `/api/v1/audit-log?entitas=tugas&entitas_id=${created.json!.data.id}&per_page=5`, { role: 'superadmin' })
    assertRouteExists(r.json, 'S02 audit-log')
    expect(r.status).toBe(200)
    expect((r.json!.data as any[]).length).toBeGreaterThan(0)
  })

  test('A10 buat pengumuman -> ada baris audit (entitas=pengumuman)', async () => {
    const created = await call('POST', '/api/v1/academic/pengumuman', {
      role: 'admin',
      body: { judul: `Pengumuman Audit ${uid()}`, isi: 'x', sasaran_type: 'kampus' },
    })
    expect(created.status).toBe(201)
    const r = await call('GET', `/api/v1/audit-log?entitas=pengumuman&entitas_id=${created.json!.data.id}&per_page=5`, { role: 'superadmin' })
    assertRouteExists(r.json, 'S02 audit-log')
    expect(r.status).toBe(200)
    expect((r.json!.data as any[]).length).toBeGreaterThan(0)
  })

  test('mahasiswa membaca audit_log -> 403 (S02: Admin Jurusan / Super Admin saja)', async () => {
    const r = await call('GET', '/api/v1/audit-log?per_page=5', { role: 'mahasiswa' })
    assertRouteExists(r.json, 'S02 audit-log')
    expect(r.status).toBe(403)
    expectError(r.json, 'FORBIDDEN')
  })
})

// ===========================================================================
// DEVIASI D1 — path kanonik OpenAPI §2.2 (tanpa prefix /academic).
// Routes saat ini dipasang di '/api/v1/academic/...' per instruksi koordinator.
// Test di describe ini GAGAL (404 route) sampai koordinator memutuskan path
// kanonik dipakai (yang diubah hanya prefix di routes.ts, satu baris).
// ===========================================================================
describe('DEVIASI D1 — path kanonik OpenAPI §2.2 (tanpa /academic)', () => {
  test('GET /api/v1/jadwal-kuliah (kanonik) berperilaku sama dengan path terpasang', async () => {
    const r = await call('GET', '/api/v1/jadwal-kuliah', { role: 'mahasiswa' })
    expect(r.status).toBe(200)
    expectList(r.json)
  })

  test('GET /api/v1/tugas (kanonik) berperilaku sama dengan path terpasang', async () => {
    const r = await call('GET', '/api/v1/tugas', { role: 'mahasiswa' })
    expect(r.status).toBe(200)
    expectList(r.json)
  })

  test('GET /api/v1/pengumuman (kanonik) berperilaku sama dengan path terpasang', async () => {
    const r = await call('GET', '/api/v1/pengumuman', { role: 'mahasiswa' })
    expect(r.status).toBe(200)
    expectList(r.json)
  })
})
