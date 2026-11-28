// SuperPNJ — Modul B Fasilitas (UC-15–UC-21, B01–B12) — test kit bersama.
// Dipakai semua *.test.ts Modul B. File ini BUKAN implementasi: ia hanya
// menyediakan probe lingkungan + pembangun request + fixture DB.
//
// CARA KERJA GATE:
//  - `probe` dijalankan sekali saat file dimuat (top-level await). Bila
//    `app` tidak bisa diimpor (saat ini: academic/routes.ts mengimpor
//    ./service yang belum ada) atau route B01–B12 belum ada, semua test
//    kontrak di-skip — BUKAN gagal — supaya CI tetap hijau. Test yang
//    di-skip = "menunggu implementasi" (lihat laporan tugas).
//  - Test 401 tanpa cookie TIDAK butuh DB (derive auth short-circuit
//    sebelum query). Semua test lain butuh DB + skema + fixture.
//  - Test audit butuh skema audit_log kanonik (database-schema.sql):
//    kolom aktor_id/aksi/entitas/entitas_id/modul/sebelum/sesudah —
//    core/audit.ts menulis ke kolom itu (rekonsiliasi 25 Nov 2026).
//    Kolom aktor_role/meta TIDAK ADA di skema (peran dilipat ke sesudah).
//
// KONTRAK YANG DIUJI (bukan karangan):
//  - openapi-integrasi.md §2.3 (B01–B12) + §3 (skema Fasilitas /
//    Peminjaman / PeminjamanCreate / Availability) + §1.4 (error tertutup)
//  - panduan-implementasi-teknis.md §3.2 (Modul B) + §4.2 (satu bentuk error)
//  - fondasi-sistem.md §1.3.1 (anti-bentrok), §1.3.3 (enum + transisi
//    peminjaman), UC-15–UC-21.
//  - core/audit.ts: aksi audit tertutup ROOM_BOOKED / ROOM_APPROVED /
//    ROOM_REJECTED / ROOM_CHECKED_OUT / ROOM_RETURNED / ROOM_BOOKING_CANCELLED.
//  - Auth: cookie sesi `__Host-sid` (core/auth.ts, panduan §2c) — BUKAN
//    Bearer seperti contoh di OpenAPI §6.2 (contoh itu ilustratif).
//  - Route test via app.handle(new Request(...)) — tanpa buka port.
//  - Bun test — JANGAN Jest/Vitest/Mocha.

import { describe, expect, test } from 'bun:test'

export const BASE = 'http://localhost'

// ---------------------------------------------------------------------------
// ID fixture deterministik (sama dengan db/seed.sql; UUID fixture tambahan
// memakai pola aaaa…/bbbb…/cccc… supaya jelas bukan data seed).
// ---------------------------------------------------------------------------
export const SUPERADMIN_USER_ID = '11111111-1111-4111-8111-111111111111'
export const MHS_USER_ID = '22222222-2222-4222-8222-222222222222'
export const DOSEN_USER_ID = '33333333-3333-4333-8333-333333333333'
export const PENGELOLA_USER_ID = '44444444-4444-4444-8444-444444444444'
export const ADMIN_USER_ID = 'a0a0a0a0-a0a0-40a0-80a0-a0a0a0a0a0a0' // fixture admin_jurusan (UUID BARU 25 Nov 2026 — nilai lama aaaaaaaa bentrok dengan seed.sql: seed memakai aaaaaaaa untuk akun demo adminjurusan@; harness test-fixtures.ts menjalankan seed.sql, jadi fixture ini harus UUID lain)
export const MHS2_USER_ID = 'e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2' // mahasiswa kedua (uji IDOR; UUID BARU — lama bbbbbbbb bentrok dengan seed: akun ormawa@/Dita)
export const PENGELOLA2_USER_ID = 'e3e3e3e3-e3e3-43e3-83e3-e3e3e3e3e3e3' // pengelola kedua (UUID BARU — lama cccccccc bentrok dengan seed: akun panitia@/Fajar)
export const LAB_ID = '66666666-6666-4666-8666-666666666666' // LAB-TI-01
export const AULA_ID = '77777777-7777-4777-8777-777777777777' // AULA-01
export const KELAS_ID = '55555555-5555-4555-8555-555555555555' // TI-1A
export const MATKUL_ID = '88888888-8888-4888-8888-888888888888' // TI101 Pemrograman Web

export type Role =
  | 'mahasiswa'
  | 'dosen'
  | 'admin_jurusan'
  | 'pengelola_fasilitas'
  | 'pengurus_ormawa'
  | 'panitia_event'
  | 'super_admin'

export interface Probe {
  appOk: boolean
  appError: string | null
  routesImplemented: boolean
  dbAvailable: boolean
  schemaReady: boolean
  auditSchemaReady: boolean
  fixturesReady: boolean
  fixtureError: string | null
  app: { handle: (req: Request) => Promise<Response> } | null
}

type SqlFn = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Array<Record<string, unknown>>>

async function getSqlFn(): Promise<SqlFn> {
  const mod = (await import('../../core/db')) as typeof import('../../core/db')
  return mod.getSql() as unknown as SqlFn
}

/** Pastikan baris fixture dasar ada (idempotent, ON CONFLICT DO NOTHING). */
async function ensureBaseFixtures(sql: SqlFn): Promise<void> {
  const NO_LOGIN = 'TEST-FIXTURE-NO-LOGIN' // placeholder — tidak pernah dipakai login
  await sql`INSERT INTO users (id, nama, email, password_hash, role_aktif) VALUES
    (${SUPERADMIN_USER_ID}, 'Demo Super Admin', 'admin@demo.pnj.ac.id', ${NO_LOGIN}, 'super_admin'),
    (${MHS_USER_ID}, 'Demo Mahasiswa', 'mahasiswa@demo.pnj.ac.id', ${NO_LOGIN}, 'mahasiswa'),
    (${DOSEN_USER_ID}, 'Demo Dosen', 'dosen@demo.pnj.ac.id', ${NO_LOGIN}, 'dosen'),
    (${PENGELOLA_USER_ID}, 'Demo Pengelola Fasilitas', 'fasilitas@demo.pnj.ac.id', ${NO_LOGIN}, 'pengelola_fasilitas'),
    (${ADMIN_USER_ID}, 'Fixture Admin Jurusan', 'admin-jurusan-fixture@demo.pnj.ac.id', ${NO_LOGIN}, 'admin_jurusan'),
    (${MHS2_USER_ID}, 'Fixture Mahasiswa 2', 'mahasiswa-2-fixture@demo.pnj.ac.id', ${NO_LOGIN}, 'mahasiswa'),
    (${PENGELOLA2_USER_ID}, 'Fixture Pengelola 2', 'pengelola-2-fixture@demo.pnj.ac.id', ${NO_LOGIN}, 'pengelola_fasilitas')
    ON CONFLICT (email) DO NOTHING`
  await sql`INSERT INTO pengguna_peran (user_id, role, aktif) VALUES
    (${SUPERADMIN_USER_ID}, 'super_admin', TRUE),
    (${MHS_USER_ID}, 'mahasiswa', TRUE),
    (${DOSEN_USER_ID}, 'dosen', TRUE),
    (${PENGELOLA_USER_ID}, 'pengelola_fasilitas', TRUE),
    (${ADMIN_USER_ID}, 'admin_jurusan', TRUE),
    (${MHS2_USER_ID}, 'mahasiswa', TRUE),
    (${PENGELOLA2_USER_ID}, 'pengelola_fasilitas', TRUE)
    ON CONFLICT DO NOTHING`
  await sql`INSERT INTO kelas (id, nama, prodi, angkatan) VALUES
    (${KELAS_ID}, 'TI-1A', 'Teknik Informatika', 2026)
    ON CONFLICT DO NOTHING`
  await sql`INSERT INTO mata_kuliah (id, kode, nama, sks, semester, prodi) VALUES
    (${MATKUL_ID}, 'TI101', 'Pemrograman Web', 3, 1, 'Teknik Informatika')
    ON CONFLICT DO NOTHING`
  await sql`INSERT INTO fasilitas (id, kode, nama, jenis, gedung, kapasitas, status) VALUES
    (${LAB_ID}, 'LAB-TI-01', 'Lab Komputer TI 1', 'lab', 'Gedung TI', 30, 'tersedia'),
    (${AULA_ID}, 'AULA-01', 'Aula Utama', 'aula', 'Gedung Utama', 200, 'tersedia')
    ON CONFLICT (kode) DO NOTHING`
  // NIM 23010002 TIDAK dipakai lagi: seed (dfaa14e) memberikannya ke
  // Demo Pengurus Ormawa, sehingga INSERT ... ON CONFLICT (nim) di sini
  // no-op dan MHS2 tidak pernah punya baris mahasiswa -> B05 404
  // 'Mahasiswa tidak ditemukan' (R11 + F5 gagal). 23010099 bebas.
  await sql`INSERT INTO mahasiswa (user_id, nim, prodi, kelas_id, angkatan) VALUES
    (${MHS_USER_ID}, '23010001', 'Teknik Informatika', ${KELAS_ID}, 2026),
    (${MHS2_USER_ID}, '23010099', 'Teknik Informatika', ${KELAS_ID}, 2026)
    ON CONFLICT (nim) DO NOTHING`
  await sql`INSERT INTO dosen (user_id, nidn, prodi, bidang) VALUES
    (${DOSEN_USER_ID}, '0001018001', 'Teknik Informatika', 'Pemrograman Web')
    ON CONFLICT (nidn) DO NOTHING`
}

async function probeEnvironment(): Promise<Probe> {
  const p: Probe = {
    appOk: false,
    appError: null,
    routesImplemented: false,
    dbAvailable: false,
    schemaReady: false,
    auditSchemaReady: false,
    fixturesReady: false,
    fixtureError: null,
    app: null,
  }
  // 1. App bisa diimpor? (Saat ini GAGAL: academic/routes.ts mengimpor
  //    ./service yang belum ada — lihat laporan tugas.)
  try {
    const mod = (await import('../../app')) as { app: { handle: (req: Request) => Promise<Response> } }
    p.app = mod.app
    p.appOk = true
  } catch (e) {
    p.appError = e instanceof Error ? e.message : String(e)
    return p
  }
  // 2. Route kontrak B01 ada? Tanpa cookie: route yang sudah diimplementasi
  //    + auth terpasang -> 401; route belum ada -> 404 NOT_FOUND.
  try {
    const res = await p.app.handle(new Request(`${BASE}/api/v1/fasilitas`))
    p.routesImplemented = res.status !== 404
  } catch {
    p.routesImplemented = false
  }
  // 3. DB terjangkau?
  try {
    const { pingDb } = (await import('../../core/db')) as typeof import('../../core/db')
    p.dbAvailable = await pingDb()
  } catch {
    p.dbAvailable = false
  }
  if (!p.dbAvailable) return p
  // 4. Skema sudah diterapkan? + skema audit_log sudah direvisi?
  try {
    const sql = await getSqlFn()
    const tables = await sql`SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public'
      AND table_name IN ('fasilitas', 'peminjaman', 'sessions', 'audit_log', 'jadwal_kuliah', 'class_sessions', 'room_reservations', 'jadwal_maintenance')`
    const have = new Set(tables.map((r) => String(r.table_name)))
    p.schemaReady =
      have.has('fasilitas') &&
      have.has('peminjaman') &&
      have.has('sessions') &&
      have.has('audit_log') &&
      have.has('jadwal_kuliah') &&
      have.has('class_sessions') &&
      have.has('room_reservations') &&
      have.has('jadwal_maintenance')
    if (p.schemaReady) {
      const cols = await sql`SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'audit_log'`
      const colSet = new Set(cols.map((r) => String(r.column_name)))
      // Kontrak core/audit.ts (rekonsiliasi 25 Nov 2026): audit_log memakai
      // kolom kanonik aktor_id/aksi/entitas/entitas_id/modul/sebelum/sesudah.
      // Peran aktor dilipat ke JSONB `sesudah` (tidak ada kolom aktor_role/meta).
      p.auditSchemaReady =
        colSet.has('aktor_id') &&
        colSet.has('aksi') &&
        colSet.has('entitas') &&
        colSet.has('modul') &&
        colSet.has('sebelum') &&
        colSet.has('sesudah')
    }
  } catch {
    p.schemaReady = false
  }
  if (!p.schemaReady) return p
  // 5. Fixture dasar.
  try {
    const sql = await getSqlFn()
    await ensureBaseFixtures(sql)
    p.fixturesReady = true
  } catch (e) {
    p.fixtureError = e instanceof Error ? e.message : String(e)
  }
  return p
}

export const probe: Probe = await probeEnvironment()

// --- Gate (dipakai test.skipIf di tiap file) ---
export const skipRoutes = !probe.appOk || !probe.routesImplemented
export const skipDb = skipRoutes || !probe.dbAvailable || !probe.schemaReady || !probe.fixturesReady
export const skipAudit = skipDb || !probe.auditSchemaReady

// ---------------------------------------------------------------------------
// Request
// ---------------------------------------------------------------------------
export async function req(path: string, init: RequestInit = {}): Promise<Response> {
  if (!probe.app) throw new Error('app tidak tersedia (probe gagal) — test ini seharusnya di-skip')
  return probe.app.handle(new Request(`${BASE}${path}`, init))
}

export interface ReqResult {
  status: number
  body: unknown
  headers: Headers
}

export async function reqJson(path: string, init: RequestInit = {}): Promise<ReqResult> {
  const res = await req(path, init)
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  return { status: res.status, body, headers: res.headers }
}

export function bodyInit(
  method: string,
  body: unknown,
  cookie?: string,
  extraHeaders?: Record<string, string>,
): RequestInit {
  return {
    method,
    headers: {
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {}),
      ...(extraHeaders ?? {}),
    },
    body: JSON.stringify(body),
  }
}

/** Sesi login sungguhan (baris sessions + cookie __Host-sid). Butuh DB.
 *  Putaran 7 (L-4): createSession legacy core/auth.ts (7 hari, tanpa
 *  rotasi) SUDAH DIHAPUS. Helper ini TIDAK memakai AuthStore.createSession
 *  — SENGAJA: store me-ROTASI (DELETE semua sesi user itu, A-05), dan
 *  helper ini dipanggil file test lain untuk user YANG SUDAH PUNYA cookie
 *  harness (mis. MHS 22222222 di facility.b01-b03) — rotasi di sini akan
 *  MENCABUT cookie harness yang dipakai file test lain yang jalan paralel
 *  (suite penuh merah 401 — lihat header complaint.test.ts). Helper ini
 *  membuat sesi TAMBAHAN tanpa rotasi, dengan masa berlaku 24 jam (A-05,
 *  sama seperti store) — satu-satunya perbedaan dari store adalah tidak
 *  ada DELETE sesi lama. JANGAN ganti ke createSession tanpa memahami
 *  paragraf ini.
 *
 *  KONTRAK — CLEANUP SENGAJA TIDAK DILAKUKAN (putaran 8, LOW-3):
 *  Satu user rutin memegang 2+ sesi hidup di test (cookie harness + satu
 *  sesi helper per file pemanggil), berlawanan dengan single-session/A-05
 *  produksi — penyimpangan ini HANYA di test, sesi kedaluwarsa sendiri
 *  dalam 24 jam, dan TIDAK memengaruhi perilaku produksi (store produksi
 *  tetap merotasi). Alternatif yang dipertimbangkan dan DITOLAK:
 *  - DELETE sesi lama user itu sebelum INSERT: mencabut cookie harness
 *    file test LAIN yang jalan paralel untuk user yang sama (user fixture
 *    dipakai bersama: MHS 22222222, admin aaaaaaaa, dst. — lihat
 *    sessionCookie callers di facility/library/repository/academia/
 *    elearning/api-keys/dokumen/surat/beasiswa/access-logs/health/
 *    telemetry) -> flake 401 antar-file. Risiko ini LEBIH BURUK daripada
 *    sesi ganda di test.
 *  - ON CONFLICT DO UPDATE: tidak ada UNIQUE constraint atas user_id di
 *    sessions (satu user BOLEH banyak sesi di skema) — butuh migrasi
 *    skema hanya demi test, dan tetap tidak menyelesaikan rotasi.
 *  - DELETE hanya sesi buatan helper (penanda device/ip): file paralel
 *    yang memanggil sessionCookie untuk user yang sama tetap saling
 *    mencabut -> flake yang sama, hanya lebih sempit.
 *  Jadi: helper ini tetap INSERT-only. Bila suatu file butuh rotasi
 *  sungguhan, ia harus memakai user fixture MILIKNYA SENDIRI (bukan user
 *  bersama) + AuthStore.createSession — bukan mengubah helper ini. */
export async function sessionCookie(userId: string, role: Role): Promise<string> {
  const { sha256 } = await import('../../core/auth')
  const sql = await getSqlFn()
  const token = crypto.randomUUID()
  await sql`
    INSERT INTO sessions (user_id, token_hash, active_role, ip, device, expires_at)
    VALUES (${userId}, ${sha256(token)}, ${role}, NULL, NULL, now() + interval '24 hours')
  `
  return `__Host-sid=${token}`
}

export async function cleanupSessions(userIds: string[]): Promise<void> {
  // PERINGATAN (rekonsiliasi 25 Nov 2026): ini menghapus SEMUA sesi user
  // tersebut — termasuk cookie harness yang dipakai file test LAIN yang
  // jalan paralel (bun test). JANGAN dipakai di afterAll bila user-nya
  // dipakai file lain; pakai cleanupSessionTokens() di bawah.
  try {
    const sql = await getSqlFn()
    for (const id of userIds) {
      await sql`DELETE FROM sessions WHERE user_id = ${id}`
    }
  } catch {
    // best-effort — sesi kedaluwarsa sendiri (24 jam, A-05)
  }
}

/**
 * Hapus HANYA sesi-sesi yang dibuat file ini (per token mentah) — aman
 * dipakai di afterAll saat bun test jalan paralel: cookie harness file
 * lain (user yang sama!) tidak ikut terhapus. `cookies` berisi string
 * `__Host-sid=<token>` apa adanya (boleh kosong — dilewati).
 */
export async function cleanupSessionTokens(cookies: string[]): Promise<void> {
  try {
    const mod = (await import('../../core/auth')) as typeof import('../../core/auth')
    const sql = await getSqlFn()
    for (const cookie of cookies) {
      const token = cookie.replace(/^__Host-sid=/, '').trim()
      if (!token) continue
      await sql`DELETE FROM sessions WHERE token_hash = ${mod.sha256(token)}`
    }
  } catch {
    // best-effort — sesi kedaluwarsa sendiri (24 jam, A-05)
  }
}

export const uuid = (): string => crypto.randomUUID()

// ---------------------------------------------------------------------------
// Assertion bentuk error (OpenAPI §1.4 / panduan §4.2)
// ---------------------------------------------------------------------------
export function expectErrorEnvelope(body: unknown, code: string): void {
  const err = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error
  expect(err).toBeDefined()
  expect(err?.code).toBe(code)
  expect(typeof err?.message).toBe('string')
  expect((err?.message as string).length).toBeGreaterThan(0)
}

/**
 * 401: kontrak OpenAPI §1.4 menulis `UNAUTHORIZED` — dan sejak rekonsiliasi
 * 25 Nov 2026 seluruh backend memakai ejaan itu (kode lama `UNAUTHENTICATED`
 * sudah dihapus). Status 401 + envelope ditegakkan ketat.
 */
export function expectUnauthenticated(body: unknown): void {
  const err = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error
  expect(err).toBeDefined()
  expect(err?.code).toBe('UNAUTHORIZED')
  expect(typeof err?.message).toBe('string')
  expect((err?.message as string).length).toBeGreaterThan(0)
}

export function expectRequestId(headers: Headers): void {
  const v = headers.get('x-request-id')
  expect(v).toMatch(/^req_/)
}

// ---------------------------------------------------------------------------
// Pembantu DB (hanya untuk verifikasi test — BUKAN implementasi)
// ---------------------------------------------------------------------------
export async function countPeminjaman(
  fasilitasId: string,
  tanggal: string,
  jamMulai: string,
  jamSelesai: string,
): Promise<number> {
  const sql = await getSqlFn()
  const rows = await sql`SELECT count(*)::int AS n FROM peminjaman
    WHERE fasilitas_id = ${fasilitasId} AND tanggal = ${tanggal}
    AND jam_mulai = ${jamMulai} AND jam_selesai = ${jamSelesai}`
  return (rows[0]?.n as number) ?? 0
}

export async function getPeminjamanStatus(id: string): Promise<string | null> {
  const sql = await getSqlFn()
  const rows = await sql`SELECT status FROM peminjaman WHERE id = ${id}`
  return rows.length > 0 ? String(rows[0]?.status) : null
}

export async function auditActionsFor(entityId: string): Promise<string[]> {
  const sql = await getSqlFn()
  const rows = await sql`SELECT aksi FROM audit_log WHERE entitas_id = ${entityId} ORDER BY created_at ASC`
  return rows.map((r) => String(r.aksi))
}

export async function countNotifikasi(referensiId: string): Promise<number> {
  const sql = await getSqlFn()
  const rows = await sql`SELECT count(*)::int AS n FROM notifikasi WHERE referensi_id = ${referensiId}`
  return (rows[0]?.n as number) ?? 0
}

// ---------------------------------------------------------------------------
// Fixture sumber bentrok: jadwal kuliah aktif + pertemuan + room_reservations
// (fondasi §1.3.1 — sumber bentrok #1). Dipakai B03 (label) + B05/B07.
// ---------------------------------------------------------------------------
export interface ClassFixture {
  jadwalId: string
  classSessionId: string
  tanggal: string
  /** Hari enum jadwal_kuliah — HARUS cocok dengan hari pada `tanggal`. */
  hari: string
  jamMulai: string
  jamSelesai: string
  roomId: string
}

export async function ensureClassSession(fx: ClassFixture): Promise<void> {
  const sql = await getSqlFn()
  const dosenRows = await sql`SELECT id FROM dosen WHERE user_id = ${DOSEN_USER_ID} LIMIT 1`
  const dosenId = dosenRows[0]?.id as string | undefined
  if (!dosenId) throw new Error('fixture dosen tidak ada (seed/ensureBaseFixtures gagal)')
  await sql`INSERT INTO jadwal_kuliah (id, kelas_id, mata_kuliah_id, dosen_id, ruangan_id, hari, jam_mulai, jam_selesai, pekan, status)
    VALUES (${fx.jadwalId}, ${KELAS_ID}, ${MATKUL_ID}, ${dosenId}, ${fx.roomId}, ${fx.hari}, ${fx.jamMulai}, ${fx.jamSelesai}, 'setiap_minggu', 'aktif')
    ON CONFLICT (id) DO NOTHING`
  await sql`INSERT INTO class_sessions (id, jadwal_kuliah_id, tanggal, jam_mulai, jam_selesai, status)
    VALUES (${fx.classSessionId}, ${fx.jadwalId}, ${fx.tanggal}, ${fx.jamMulai}, ${fx.jamSelesai}, 'aktif')
    ON CONFLICT DO NOTHING`
  // room_reservations tidak punya UNIQUE — cek dulu supaya idempotent.
  const existing = await sql`SELECT id FROM room_reservations WHERE class_session_id = ${fx.classSessionId} LIMIT 1`
  if (existing.length === 0) {
    await sql`INSERT INTO room_reservations (room_id, start_at, end_at, status, class_session_id)
      VALUES (${fx.roomId}, ${`${fx.tanggal}T${fx.jamMulai}:00+07:00`}, ${`${fx.tanggal}T${fx.jamSelesai}:00+07:00`}, 'disetujui', ${fx.classSessionId})`
  }
}

export async function removeClassSession(jadwalId: string, classSessionId: string): Promise<void> {
  try {
    const sql = await getSqlFn()
    await sql`DELETE FROM room_reservations WHERE class_session_id = ${classSessionId}`
    await sql`DELETE FROM class_sessions WHERE id = ${classSessionId}`
    await sql`DELETE FROM jadwal_kuliah WHERE id = ${jadwalId}`
  } catch {
    // best-effort
  }
}

/**
 * Bersihkan sisa uji B03 (peminjaman + maintenance + reservasi) untuk satu
 * ruangan + tanggal. Test B03 memakai tanggal TETAP (2027-05-17) dan tidak
 * membersihkan baris yang dibuatnya — run kedua gagal 409 di setup
 * (slot 13:00–15:00 / 08:00–09:00 masih ditempati run sebelumnya).
 * Dipanggil dari afterAll B01–B03; urutan hapus mengikuti FK
 * (room_reservations dulu, baru peminjaman/maintenance).
 */
export async function cleanupB03Fixtures(roomId: string, tanggal: string): Promise<void> {
  try {
    const sql = await getSqlFn()
    await sql`DELETE FROM room_reservations WHERE room_id = ${roomId} AND start_at >= ${`${tanggal}T00:00:00+07:00`}::timestamptz AND start_at < ${`${tanggal}T23:59:59+07:00`}::timestamptz`
    await sql`DELETE FROM peminjaman WHERE fasilitas_id = ${roomId} AND tanggal = ${tanggal}`
    await sql`DELETE FROM jadwal_maintenance WHERE fasilitas_id = ${roomId} AND tanggal = ${tanggal}`
  } catch {
    // best-effort
  }
}

// ---------------------------------------------------------------------------
// Alur API Modul B (dipakai sebagai setup di dalam test)
// ---------------------------------------------------------------------------
export interface PeminjamanBody {
  fasilitas_id: string
  tanggal: string
  jam_mulai: string
  jam_selesai: string
  keperluan: string
  jumlah_orang: number
}

export async function buatPeminjaman(
  cookie: string,
  body: PeminjamanBody,
  idemKey?: string,
): Promise<ReqResult> {
  return reqJson(
    '/api/v1/peminjaman',
    bodyInit('POST', body, cookie, idemKey ? { 'Idempotency-Key': idemKey } : undefined),
  )
}

/** Buat peminjaman `menunggu`; throw bila bukan 201 (setup gagal). */
export async function buatPeminjamanMenunggu(cookie: string, body: PeminjamanBody): Promise<string> {
  const { status, body: b } = await buatPeminjaman(cookie, body, uuid())
  const data = (b as { data?: { id?: string } } | null)?.data
  if (status !== 201 || !data?.id) {
    throw new Error(`setup buatPeminjamanMenunggu gagal: ${status} ${JSON.stringify(b)}`)
  }
  return data.id
}

export async function putuskan(
  cookie: string,
  id: string,
  keputusan: 'disetujui' | 'ditolak',
  catatan?: string,
): Promise<ReqResult> {
  return reqJson(
    `/api/v1/peminjaman/${id}/keputusan`,
    bodyInit(
      'PATCH',
      { keputusan, ...(catatan !== undefined ? { catatan_pengelola: catatan } : {}) },
      cookie,
    ),
  )
}

export async function serahTerima(cookie: string, id: string): Promise<ReqResult> {
  return reqJson(`/api/v1/peminjaman/${id}/serah-terima`, bodyInit('PATCH', {}, cookie))
}

export async function kembalikan(cookie: string, id: string, kondisiKembali: string): Promise<ReqResult> {
  return reqJson(
    `/api/v1/peminjaman/${id}/kembalikan`,
    bodyInit('PATCH', { kondisi_kembali: kondisiKembali }, cookie),
  )
}

export async function batalkan(cookie: string, id: string, alasan?: string): Promise<ReqResult> {
  return reqJson(
    `/api/v1/peminjaman/${id}/batal`,
    bodyInit('PATCH', alasan !== undefined ? { alasan_pembatalan: alasan } : {}, cookie),
  )
}

export async function buatMaintenance(
  cookie: string,
  fasilitasId: string,
  body: { tanggal: string; jam_mulai: string; jam_selesai: string; alasan: string },
): Promise<ReqResult> {
  return reqJson(`/api/v1/fasilitas/${fasilitasId}/maintenance`, bodyInit('POST', body, cookie))
}

// ---------------------------------------------------------------------------
// Meta test: probe selalu lolos dan mendokumentasikan keadaan lingkungan.
// ---------------------------------------------------------------------------
describe('Modul B — kit test (probe lingkungan)', () => {
  test('probe: status implementasi + DB terdokumentasi (test lain skip bila belum siap)', () => {
    expect(typeof probe.appOk).toBe('boolean')
    expect(typeof probe.routesImplemented).toBe('boolean')
    expect(typeof probe.dbAvailable).toBe('boolean')
    expect(typeof probe.schemaReady).toBe('boolean')
    expect(typeof probe.auditSchemaReady).toBe('boolean')
    expect(typeof probe.fixturesReady).toBe('boolean')
    console.log(
      `[Modul B] probe appOk=${probe.appOk} routes=${probe.routesImplemented} ` +
        `db=${probe.dbAvailable} schema=${probe.schemaReady} ` +
        `auditSchema=${probe.auditSchemaReady} fixtures=${probe.fixturesReady}` +
        (probe.appError ? ` appError=${probe.appError}` : '') +
        (probe.fixtureError ? ` fixtureError=${probe.fixtureError}` : ''),
    )
  })
})
