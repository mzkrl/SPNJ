// SuperPNJ — src/test/security.test.ts — harness keamanan (QA lead, Sprint 0).
// 7 skenario keamanan (security.md §4.1 P0) + EXCLUDE Gate 2 (panduan §5.1).
// Dijalankan: `bun --filter backend test` / `bun test src/test/`
//   (env dummy diisi script `test` di apps/backend/package.json).
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha.
// Route test via app.handle(new Request(...)) — TANPA buka port.
// JANGAN tulis secret di file ini: kredensial demo hanya lewat env
// (DEMO_EMAIL / DEMO_PASSWORD), dan kunci seed-reset TIDAK PERNAH dipakai di sini.
//
// STATUS SAAT DITULIS (25 Nov 2026, Sprint 0 — baca sebelum panik melihat merah):
// - Route POST /api/v1/auth/login BELUM ADA (panduan §5 langkah 8, Sprint 0)
//   -> skenario 2 & 3 (aliran penuh) SKIP sampai route itu + DB ada.
// - DB/MinIO TIDAK TERJANGKAU dari VM ini (port 5432/9000 tertutup)
//   -> semua test berlabel DB SKIP sampai Sprint 0 langkah 4–5 jalan di VPS.
// - 5 stub modul (/_stub) BELUM memakai guard (Sprint 1) -> skenario 1
//   dan default-deny.test.ts MERAH dengan sengaja: itu gerbangnya, bukan
//   bug test. Jangan "memperbaiki" test dengan melonggarkan ekspektasi —
//   pasang guard-nya (panduan §5 langkah 9), test ini hijau sendiri.
// - Tabel `room_reservations` + EXCLUDE USING gist BELUM ADA di
//   database-schema.sql (btree_gist masih dikomentari, EXCLUDE masih
//   dikomentari) -> test EXCLUDE + skenario 6 (aliran penuh) SKIP sampai
//   skema itu diterapkan; pemetaan 23P01 -> 409 sudah teruji tanpa DB.
//
// Aturan bila skill bertentangan dengan panduan: panduan yang menang
// (senior-qa memakai Jest/Playwright — TIDAK dipakai di sini; panduan
// memerintahkan bun test + app.handle).
import { describe, expect, test } from 'bun:test'
import { app } from '../app'
import { pingDb, getSql } from '../core/db'
import { PERMS } from '../core/auth'
import { MAX_FAILED_LOGINS, LOCKOUT_MINUTES } from '../core/auth/service'
import { createReservation } from '../core/reservations'
import { sniff, uploadToMinio } from '../core/upload'
import { AppError, mapPgError } from '../errors'

// ---------- Probe sekali di awal (top-level await) ----------
// Probe ini HANYA membaca keadaan — tidak mengubah data, tidak membuat akun.
const dbAvailable = await pingDb()
const routePaths = new Set(app.routes.map((r) => `${r.method} ${r.path}`))
const loginRouteExists = routePaths.has('POST /api/v1/auth/login')
const metricsRouteExists = routePaths.has('GET /api/v1/admin/metrics')

// Baris fasilitas + tabel room_reservations + 1 baris audit (untuk test DB).
let roomId: string | null = null
let roomResTableExists = false
let auditRowId: string | null = null
let eventFixtureId: string | null = null
if (dbAvailable) {
  try {
    const sql = getSql()
    const [t] = await sql`SELECT to_regclass('room_reservations') AS t`
    roomResTableExists = (t as { t: string | null }).t !== null
    const [room] = await sql`SELECT id FROM fasilitas LIMIT 1`
    roomId = (room as { id: string } | undefined)?.id ?? null
    const [a] = await sql`SELECT id FROM audit_log LIMIT 1`
    auditRowId = (a as { id: string } | undefined)?.id ?? null
    // Fixture MILIK test ini (idempotent, ON CONFLICT DO NOTHING) supaya
    // test EXCLUDE + skenario 6 mandiri — TIDAK bergantung pada fixture
    // file test lain (bun test menjalankan file paralel; urutan tidak
    // dijamin) dan TIDAK memakai seed (DB test harus tetap schema-only).
    // room_reservations mensyaratkan TEPAT SATU FK terisi (CHECK
    // num_nonnulls=1, 23514) — event adalah rantai FK terpendek
    // (users -> event); class_session butuh rantai jadwal_kuliah penuh.
    const FIXTURE_USER_ID = '88888888-8888-4888-8888-888888888888'
    const FIXTURE_EVENT_ID = '99999999-9999-4999-8999-999999999999'
    await sql`
      INSERT INTO users (id, nama, email, password_hash, role_aktif)
      VALUES (${FIXTURE_USER_ID}, 'Uji Keamanan', 'security-fixture@demo.pnj.ac.id',
              '$2b$10$lz7XNIb5iQVoGC/uhBRuDua.K/N2vWaiafDzrlHTH7FNi1pfe5Aie', 'panitia_event')
      ON CONFLICT DO NOTHING`
    await sql`
      INSERT INTO event (id, judul, penyelenggara_id, tanggal, jam_mulai, jam_selesai, kuota, status)
      VALUES (${FIXTURE_EVENT_ID}, 'Event Uji Keamanan', ${FIXTURE_USER_ID},
              '2026-11-28', '08:00:00', '12:00:00', 10, 'publikasi')
      ON CONFLICT DO NOTHING`
    eventFixtureId = FIXTURE_EVENT_ID
    // Putaran 7 (L-1): baris audit PROBE milik test ini — INSERT satu baris
    // via sink (INSERT diizinkan peran app) bila audit_log masih kosong,
    // supaya test UPDATE P0-09 tidak skip di harness normal (pasca-reset
    // audit_log kosong; sejak migrasi 016 audit_log tidak lagi di-TRUNCATE
    // harness, tapi setup ini TIDAK mengandalkan akumulasi antar-run).
    // INSERT langsung di sini (bukan writeAudit): writeAudit menuntut tx
    // + aksi dari daftar tertutup; probe ini hanya butuh satu baris yang
    // bisa di-UPDATE, dan INSERT adalah satu-satunya hak tulis peran app
    // di audit_log. Baris probe dibiarkan (append-only).
    if (!auditRowId) {
      const [probe] = await sql`
        INSERT INTO audit_log (aktor_id, aksi, entitas, entitas_id, modul, sesudah)
        VALUES (${FIXTURE_USER_ID}, 'LOGIN_SUCCESS', 'auth', ${FIXTURE_USER_ID}, 'auth', '{}'::jsonb)
        RETURNING id`
      auditRowId = (probe as { id: string } | undefined)?.id ?? null
    }
    if (!roomId) {
      await sql`
        INSERT INTO fasilitas (id, kode, nama, jenis, kapasitas, status)
        VALUES ('12121212-1212-4121-8121-121212121212', 'SEC-TEST', 'Ruang Uji Keamanan', 'ruang_kelas', 30, 'tersedia')
        ON CONFLICT DO NOTHING`
      const [room2] = await sql`SELECT id FROM fasilitas WHERE kode = 'SEC-TEST'`
      roomId = (room2 as { id: string } | undefined)?.id ?? null
    }
  } catch {
    // DB menjawab ping tapi query gagal (mis. skema belum diterapkan) —
    // test DB tetap SKIP; alasannya dicatat di bawah lewat flag.
    roomId = null
    roomResTableExists = false
    auditRowId = null
    eventFixtureId = null
  }
}
if (!dbAvailable) console.log('[security.test] DB tidak terjangkau — test berlabel DB di-SKIP (menunggu Sprint 0 langkah 4–5).')
if (dbAvailable && !roomResTableExists) console.log('[security.test] Tabel room_reservations belum ada — test EXCLUDE di-SKIP (menunggu skema + EXCLUDE USING gist).')
if (!loginRouteExists) console.log('[security.test] POST /api/v1/auth/login belum ada — skenario 2 & 3 (aliran penuh) di-SKIP (menunggu panduan §5 langkah 8).')

const canRunRoleFlow = loginRouteExists && metricsRouteExists && dbAvailable
const canRunLockoutFlow = loginRouteExists && dbAvailable
const canRunAuditTest = dbAvailable && auditRowId !== null
const canRunBookingTest = dbAvailable && roomResTableExists && roomId !== null && eventFixtureId !== null

const req = (path: string, init?: RequestInit) => app.handle(new Request(`http://localhost${path}`, init))
async function loginJson(email: string, password: string) {
  return req('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
}

// ---------- 1. Tanpa token -> 401 (P0-02; panduan §5 langkah 9) ----------
// DULU: 5 route stub modul (/_stub) diasert 401 di sini ("MERAH dengan
// sengaja" — stub belum memakai guard). Stub itu SUDAH DIGANTI modul asli
// di Sprint 0, jadi route /_stub TIDAK ADA lagi (404, bukan 401) dan
// skenario ini DIHAPUS (rekonsiliasi 25 Nov 2026). Cakupan P0-02 pindah ke
// src/test/default-deny.test.ts (loop SEMUA route non-whitelist -> 401,
// saat ini HIJAU). Yang tersisa di sini hanya kontrol whitelist.
describe('1 — tanpa token -> 401 (P0-02)', () => {
  test('kontrol: GET /api/v1/health tanpa token tetap 200 (whitelist)', async () => {
    const res = await req('/api/v1/health')
    expect(res.status).toBe(200)
  })
})

// ---------- 2. Role salah -> 403 (P0-02) ----------
describe('2 — role salah -> 403 (P0-02)', () => {
  test.skipIf(!canRunRoleFlow)(
    'mahasiswa login lalu GET /api/v1/admin/metrics -> 403',
    async () => {
      // User SEMENTARA milik test ini (bukan akun demo): login memutar sesi
      // (single-session by design — DELETE FROM sessions WHERE user_id) —
      // login sebagai mahasiswa@demo.pnj.ac.id akan MENCABUT sesi harness
      // SUPERPNJ_TEST_COOKIE_MAHASISWA yang dipakai academic.contract.test
      // (bun test jalan paralel) sehingga 31 test academic 401. Password
      // di-hash di sini (Bun.password, cost 10) — TIDAK ADA secret di file.
      const email = 'security-metrics@demo.pnj.ac.id'
      const password = 'Security-Metrics-1'
      const userId = '12121212-1212-4121-8121-121212121212'
      const sql = getSql()
      const hash = await Bun.password.hash(password, { algorithm: 'bcrypt', cost: 10 })
      try {
        await sql`
          INSERT INTO users (id, nama, email, password_hash, role_aktif)
          VALUES (${userId}, 'Uji Metrik Keamanan', ${email}, ${hash}, 'mahasiswa')
          ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash`
        await sql`
          INSERT INTO pengguna_peran (user_id, role, aktif)
          VALUES (${userId}, 'mahasiswa', true)
          ON CONFLICT DO NOTHING`
        const login = await loginJson(email, password)
        expect(login.status).toBe(200)
        const cookie = login.headers.get('set-cookie') ?? ''
        expect(cookie).toContain('__Host-sid')
        const res = await req('/api/v1/admin/metrics', { headers: { cookie } })
        expect(res.status).toBe(403)
        const body = (await res.json()) as { error: { code: string } }
        expect(body.error.code).toBe('FORBIDDEN')
      } finally {
        // Bersihkan user sementara + sesinya (jangan bocor ke run berikut).
        await sql`DELETE FROM sessions WHERE user_id = ${userId}`
        await sql`DELETE FROM pengguna_peran WHERE user_id = ${userId}`
        await sql`DELETE FROM users WHERE id = ${userId}`
      }
    },
  )

  test('matriks PERMS: audit.read HANYA super_admin (pengaman statis, tanpa DB)', () => {
    expect([...PERMS['audit.read']]).toEqual(['super_admin'])
    expect(PERMS['audit.read']).not.toContain('mahasiswa')
    expect(PERMS['audit.read']).not.toContain('dosen')
    // room.book tidak mencakup super_admin — peran admin tidak otomatis
    // mendapat semua izin (least privilege, security.md §2b).
    expect(PERMS['room.book']).not.toContain('super_admin')
  })
})

// ---------- 3. 5x login salah -> 429 (P1-01; panduan §2f) ----------
describe('3 — 5x login salah -> 429 (P1-01)', () => {
  test.skipIf(!canRunLockoutFlow)(
    'login ke-6 setelah 5x salah -> 429 + pesan generik',
    async () => {
      const email = 'lock-test@demo.pnj.ac.id'
      try {
        for (let i = 0; i < 5; i++) {
          const r = await loginJson(email, 'salah')
          expect([401, 429]).toContain(r.status)
        }
        const locked = await loginJson(email, 'salah')
        expect(locked.status).toBe(429)
        const body = (await locked.json()) as { error: { code: string; message: string } }
        expect(body.error.code).toBe('RATE_LIMITED')
        // Pesan generik — tidak membocorkan apakah email terdaftar (panduan §2f).
        expect(body.error.message).not.toMatch(/tidak terdaftar|tidak ditemukan/i)
      } finally {
        // Bersihkan agar identifier uji tidak terkunci 15 menit untuk run berikut.
        // (Putaran 5: core/rate-limit.ts dihapus — hapus langsung dari
        // tabel login_attempts, sumber kebenaran lockout per identifier.)
        const sql = getSql()
        await sql`DELETE FROM login_attempts WHERE identifier = ${email}`
      }
    },
  )

  test('kontrak lockout: MAX_FAILED_LOGINS 5, LOCKOUT_MINUTES 15 (tanpa DB)', () => {
    expect(MAX_FAILED_LOGINS).toBe(5)
    expect(LOCKOUT_MINUTES).toBe(15)
  })
})

// ---------- 4. UPDATE audit_log sebagai superpnj_app -> error (P0-09) ----------
describe('4 — UPDATE audit_log -> ditolak (P0-09)', () => {
  test.skipIf(!canRunAuditTest)(
    'UPDATE satu baris audit_log -> error (trigger BEFORE UPDATE)',
    async () => {
      const sql = getSql()
      // Transaksi + ROLLBACK eksplisit: trigger melempar SEBELUM ada perubahan,
      // tapi jangan pernah biarkan UPDATE audit lolos tanpa pengaman.
      let threw: unknown = null
      try {
        await sql.begin(async (tx) => {
          await tx`UPDATE audit_log SET created_at = created_at WHERE id = ${auditRowId}`
        })
      } catch (e) {
        threw = e
      }
      expect(threw).not.toBeNull()
      expect(String((threw as Error)?.message ?? threw)).toMatch(/tidak boleh diubah|immutable|permission denied/i)
    },
  )

  test.skipIf(!dbAvailable)(
    'TRUNCATE audit_log sebagai peran aplikasi -> error (trigger BEFORE TRUNCATE + REVOKE, migrasi 015)',
    async () => {
      const sql = getSql()
      // Transaksi + ROLLBACK eksplisit: bila TRUNCATE LOLOS (migrasi 015
      // belum diterapkan), rollback mencegah audit_log benar-benar terhapus
      // — dan `__rollback__` tidak cocok dengan regex di bawah sehingga
      // test tetap MERAH (bukan hijau palsu).
      let threw: unknown = null
      try {
        await sql.begin(async (tx) => {
          await tx`TRUNCATE audit_log`
          throw new Error('__rollback__')
        })
      } catch (e) {
        threw = e
      }
      expect(threw).not.toBeNull()
      expect(String((threw as Error)?.message ?? threw)).toMatch(/tidak boleh diubah|immutable|permission denied/i)
    },
  )
})

// ---------- 5. Seed reset tanpa key -> 404 (SEC-09; security.md §2a) ----------
describe('5 — seed reset tanpa key -> 404 (SEC-09)', () => {
  test('POST /api/v1/admin/seed/reset tanpa key -> 404', async () => {
    const res = await req('/api/v1/admin/seed/reset', { method: 'POST' })
    expect(res.status).toBe(404)
    const body = (await res.json()) as { error: { code: string } }
    expect(body.error.code).toBe('NOT_FOUND')
  })

  test('POST /api/v1/admin/seed/reset key salah -> 404 (bukan 403 — jangan bocorkan route)', async () => {
    const res = await req('/api/v1/admin/seed/reset', {
      method: 'POST',
      headers: { 'x-api-key': 'kunci-salah-bukan-secret' },
    })
    expect(res.status).toBe(404)
  })

  test('kontrol: GET /api/v1/status tanpa key -> 404 (halaman status tersembunyi)', async () => {
    const res = await req('/api/v1/status')
    expect(res.status).toBe(404)
  })
})

// ---------- 6. Booking bentrok -> 409 (P0-04) ----------
describe('6 — booking bentrok -> 409 (P0-04)', () => {
  test.skipIf(!canRunBookingTest)(
    'reservasi tumpang tindih (10:00–11:00 lalu 10:30–11:30) -> 409 CONFLICT_DETECTED',
    async () => {
      const sql = getSql()
      const day = '2026-11-28'
      try {
        await createReservation({
          roomId: roomId as string,
          eventId: eventFixtureId as string,
          startAt: new Date(`${day}T10:00:00+07:00`),
          endAt: new Date(`${day}T11:00:00+07:00`),
        })
        let err: unknown = null
        try {
          await createReservation({
            roomId: roomId as string,
          eventId: eventFixtureId as string,
            startAt: new Date(`${day}T10:30:00+07:00`),
            endAt: new Date(`${day}T11:30:00+07:00`),
          })
        } catch (e) {
          err = e
        }
        expect(err).toBeInstanceOf(AppError)
        expect((err as AppError).status).toBe(409)
        expect((err as AppError).code).toBe('CONFLICT_DETECTED')
      } finally {
        await sql`DELETE FROM room_reservations WHERE room_id = ${roomId} AND start_at >= ${`${day}T00:00:00+07:00`}::timestamptz`
      }
    },
  )

  test('pemetaan 23P01 (exclusion_violation) -> AppError 409 CONFLICT_DETECTED (tanpa DB)', () => {
    const err = mapPgError({ code: '23P01' })
    expect(err).toBeInstanceOf(AppError)
    expect((err as AppError).status).toBe(409)
    expect((err as AppError).code).toBe('CONFLICT_DETECTED')
  })
})

// ---------- 7. .exe dinamai .png -> 415 (P0-10; panduan §2h) ----------
describe('7 — .exe dinamai .png -> 415 (P0-10)', () => {
  // Header MZ = executable Windows; nama file & Content-Type TIDAK dipercaya.
  const exeBytes = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00])

  test('sniff(): header MZ -> null (ditolak sebelum MinIO disentuh)', () => {
    expect(sniff(exeBytes)).toBeNull()
  })

  test('uploadToMinio(): File .exe bernama foto.png -> 415 VALIDATION_ERROR', async () => {
    const file = new File([exeBytes], 'foto.png', { type: 'image/png' })
    let err: unknown = null
    try {
      await uploadToMinio('laporan', file)
    } catch (e) {
      err = e
    }
    expect(err).not.toBeNull()
    expect((err as { status?: number }).status).toBe(415)
    expect((err as { code?: string }).code).toBe('VALIDATION_ERROR')
  })

  test('kontrol: header PNG asli dikenali (bukan semua file ditolak)', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(sniff(png)).toEqual({ mime: 'image/png', ext: 'png' })
  })
})

// ---------- EXCLUDE — Gate 2 panduan §5.1 (DB; mock = kontrak '[)' di bawah) ----------
// Aliran penuh menunggu DB + tabel room_reservations + EXCLUDE USING gist.
// Yang jalan TANPA DB: pemetaan 23P01 -> 409 (skenario 6) + semantik '[)'
// di bawah — itu SPESIFIKASI, bukan pengganti uji DB. Bila DB tersedia tapi
// test ini gagal, berarti EXCLUDE belum terpasang / btree_gist belum aktif.
describe('EXCLUDE — Gate 2 panduan §5.1 (paralel + bersebelahan)', () => {
  const day = '2026-11-28'

  test.skipIf(!canRunBookingTest)(
    '2 booking tumpang tindih paralel (Promise.all) -> tepat 1 sukses + 1x 409',
    async () => {
      const sql = getSql()
      const slot = { startAt: new Date(`${day}T08:00:00+07:00`), endAt: new Date(`${day}T10:00:00+07:00`) }
      try {
        const results = await Promise.allSettled([
          createReservation({ roomId: roomId as string, eventId: eventFixtureId as string, ...slot }),
          createReservation({ roomId: roomId as string, eventId: eventFixtureId as string, ...slot }),
        ])
        const ok = results.filter((r) => r.status === 'fulfilled').length
        const conflicts = results.filter(
          (r) => r.status === 'rejected' && (r.reason as AppError)?.status === 409,
        ).length
        expect(ok).toBe(1)
        expect(conflicts).toBe(1)
      } finally {
        await sql`DELETE FROM room_reservations WHERE room_id = ${roomId} AND start_at >= ${`${day}T00:00:00+07:00`}::timestamptz`
      }
    },
  )

  test.skipIf(!canRunBookingTest)(
    'booking bersebelahan 10:00–11:00 & 11:00–12:00 keduanya sukses (range [))',
    async () => {
      const sql = getSql()
      try {
        const a = await createReservation({
          roomId: roomId as string,
          eventId: eventFixtureId as string,
          startAt: new Date(`${day}T10:00:00+07:00`),
          endAt: new Date(`${day}T11:00:00+07:00`),
        })
        const b = await createReservation({
          roomId: roomId as string,
          eventId: eventFixtureId as string,
          startAt: new Date(`${day}T11:00:00+07:00`),
          endAt: new Date(`${day}T12:00:00+07:00`),
        })
        expect(typeof a).toBe('string')
        expect(typeof b).toBe('string')
      } finally {
        await sql`DELETE FROM room_reservations WHERE room_id = ${roomId} AND start_at >= ${`${day}T00:00:00+07:00`}::timestamptz`
      }
    },
  )

  test("semantik '[)': tumpang tindih = bentrok, bersebelahan = bukan (spesifikasi, tanpa DB)", () => {
    // tstzrange '[)' — ujung akhir EKSKLUSIF: [10:00,11:00) & [11:00,12:00)
    // tidak bersinggungan. Predikat yang dipakai EXCLUDE: a.start < b.end && b.start < a.end.
    const overlaps = (a: [number, number], b: [number, number]) => a[0] < b[1] && b[0] < a[1]
    expect(overlaps([10, 11], [10.5, 11.5])).toBe(true) // skenario 6
    expect(overlaps([8, 10], [8, 10])).toBe(true) // paralel, slot sama persis
    expect(overlaps([10, 11], [11, 12])).toBe(false) // bersebelahan — HARUS lolos
    expect(overlaps([9, 10], [10, 11])).toBe(false) // bersebelahan di sisi lain
  })
})
