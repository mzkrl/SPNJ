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
import { MAX_ATTEMPTS, LOCK_MINUTES, clearLoginFailures } from '../core/rate-limit'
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
if (dbAvailable) {
  try {
    const sql = getSql()
    const [t] = await sql`SELECT to_regclass('room_reservations') AS t`
    roomResTableExists = (t as { t: string | null }).t !== null
    const [room] = await sql`SELECT id FROM fasilitas LIMIT 1`
    roomId = (room as { id: string } | undefined)?.id ?? null
    const [a] = await sql`SELECT id FROM audit_log LIMIT 1`
    auditRowId = (a as { id: string } | undefined)?.id ?? null
  } catch {
    // DB menjawab ping tapi query gagal (mis. skema belum diterapkan) —
    // test DB tetap SKIP; alasannya dicatat di bawah lewat flag.
    roomId = null
    roomResTableExists = false
    auditRowId = null
  }
}
if (!dbAvailable) console.log('[security.test] DB tidak terjangkau — test berlabel DB di-SKIP (menunggu Sprint 0 langkah 4–5).')
if (dbAvailable && !roomResTableExists) console.log('[security.test] Tabel room_reservations belum ada — test EXCLUDE di-SKIP (menunggu skema + EXCLUDE USING gist).')
if (!loginRouteExists) console.log('[security.test] POST /api/v1/auth/login belum ada — skenario 2 & 3 (aliran penuh) di-SKIP (menunggu panduan §5 langkah 8).')

const canRunRoleFlow = loginRouteExists && metricsRouteExists && dbAvailable && Boolean(Bun.env.DEMO_PASSWORD)
const canRunLockoutFlow = loginRouteExists && dbAvailable
const canRunAuditTest = dbAvailable && auditRowId !== null
const canRunBookingTest = dbAvailable && roomResTableExists && roomId !== null

const req = (path: string, init?: RequestInit) => app.handle(new Request(`http://localhost${path}`, init))
async function loginJson(email: string, password: string) {
  return req('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
}

// ---------- 1. Tanpa token -> 401 (P0-02; panduan §5 langkah 9) ----------
// MERAH saat ini dengan sengaja: 5 stub modul belum memakai guard (Sprint 1).
describe('1 — tanpa token -> 401 (P0-02)', () => {
  const guardedStubs = [
    '/api/v1/academic/_stub',
    '/api/v1/facility/_stub',
    '/api/v1/complaint/_stub',
    '/api/v1/organization/_stub',
    '/api/v1/event/_stub',
  ]
  for (const path of guardedStubs) {
    test(`GET ${path} tanpa token -> 401`, async () => {
      const res = await req(path)
      expect(res.status).toBe(401)
    })
  }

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
      const login = await loginJson(
        Bun.env.DEMO_EMAIL ?? 'mahasiswa@demo.pnj.ac.id',
        Bun.env.DEMO_PASSWORD ?? '',
      )
      expect(login.status).toBe(200)
      const cookie = login.headers.get('set-cookie') ?? ''
      expect(cookie).toContain('__Host-sid')
      const res = await req('/api/v1/admin/metrics', { headers: { cookie } })
      expect(res.status).toBe(403)
      const body = (await res.json()) as { error: { code: string } }
      expect(body.error.code).toBe('FORBIDDEN')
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
        await clearLoginFailures(email)
      }
    },
  )

  test('kontrak lockout: MAX_ATTEMPTS 5, LOCK_MINUTES 15 (tanpa DB)', () => {
    expect(MAX_ATTEMPTS).toBe(5)
    expect(LOCK_MINUTES).toBe(15)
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
          startAt: new Date(`${day}T10:00:00+07:00`),
          endAt: new Date(`${day}T11:00:00+07:00`),
        })
        let err: unknown = null
        try {
          await createReservation({
            roomId: roomId as string,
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
          createReservation({ roomId: roomId as string, ...slot }),
          createReservation({ roomId: roomId as string, ...slot }),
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
          startAt: new Date(`${day}T10:00:00+07:00`),
          endAt: new Date(`${day}T11:00:00+07:00`),
        })
        const b = await createReservation({
          roomId: roomId as string,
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
