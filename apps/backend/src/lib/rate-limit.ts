// SuperPNJ — lib/rate-limit.ts — rate limiting login + lockout (panduan §2f,
// security.md A-03/A-04 + B-14). MEKANISME YANG DIPAKAI — DUA LAPIS:
//   (1) elysia-rate-limit@^5.1.2 (TERPASANG, spike S-4 — lihat test di
//       rate-limit.test.ts: plugin jalan di Elysia 2.0.0-rc.4, Bun 1.4.4):
//       limiter per-IP per-jendela untuk endpoint login — in-memory
//       (@alloc/quick-lru, tanpa Redis). Dipakai HANYA sebagai penahan
//       banjir per-IP; BUKAN sumber kebenaran lockout. TER-WIRE sejak
//       putaran 4 Fase 2: dipasang di dalam `.guard()` grup login SAJA
//       (core/auth/index.ts) dengan `scoping: 'plugin'` — 'global' DILARANG
//       di sini: ia bocor ke semua modul (insiden putaran 1: 51 test gagal
//       429 karena semua request CI berbagi IP 'unknown').
//   (2) Tabel Postgres `login_throttle` (migrasi 003) — SUMBER KEBENARAN
//       lockout login per-akun (5 gagal -> 15 menit). Selamat dari restart
//       proses, konsisten antar percobaan paralel (advisory lock, lihat bawah).
//   B-14 (presensi 30/menit, registrasi event 10/menit, verifikasi
//   sertifikat 60/menit/IP, buat laporan 20/menit): DITEGAKKAN oleh
//   `takeFromWindow` in-memory di modul event (E09 + guard publik) —
//   BUKAN oleh checkWindowLimit/checkSensitiveLimit di file ini. Kedua
//   fungsi itu adalah utilitas DB-backed yang TERUJI (rate-limit.test.ts)
//   tapi SENGAJA TIDAK di-wire ke route H-1: rutenya sudah tertahan
//   in-memory, dan satu upsert DB per request di jalur publik/panas
//   menambah mode gagal (DB down -> 500) tanpa menambah perlindungan.
//   Bila suatu saat di-wire, hapus paragraf ini + catat rutenya.
//   Fallback manual onBeforeHandle + tabel Postgres (±40 baris) TIDAK
//   diperlukan — 5.1.2 lolos spike. Bila 5.1.2 bermasalah di VPS, hapus
//   pemakaian createLoginIpLimiter() dan pakai checkWindowLimit() di
//   onBeforeHandle route yang sama (satu-satunya perubahan).
//
// ATURAN (A-03/A-04):
// - 5 gagal berturut-turut -> kunci 15 menit (per 'acct:<email>', BUKAN per
//   baris users — email yang tidak ada pun ikut terkunci, tidak membocorkan
//   apakah akun terdaftar). Hitungan reset ke 0 saat login berhasil.
// - Maks. 10 percobaan login per IP per menit (A-04; P1: 5/menit).
// - Terkunci -> 429 + header Retry-After. Pesan login gagal TETAP generik
//   401 ("Email atau password salah") — tanpa membedakan email ada/tidak.
// - Dummy hash untuk email yang tidak ada (samakan waktu respons).
//
// ADVISORY LOCK — BACA INI SEBELUM MENGUBAH:
// - Pola: `const conn = await sql.reserve(); try { ... } finally { unlock;
//   conn.release() }`. JANGAN advisory lock di dalam `sql.begin()` (pooled
//   connection — panduan §2b/§2f; koreksi Claude 25 Nov 2026).
// - Fungsi kunci yang dipakai adalah `pg_advisory_lock` (SESSION-level),
//   BUKAN `pg_advisory_xact_lock`. Alasan: di koneksi reserve() yang masih
//   autocommit, tiap statement adalah transaksinya sendiri — xact lock yang
//   diambil lewat satu SELECT langsung dilepas begitu statement itu selesai,
//   jadi TIDAK melindungi statement-statement berikutnya (cek lock ->
//   verifikasi password -> catat gagal). Session lock + `pg_advisory_unlock`
//   eksplisit di `finally` adalah yang benar-benar menahan selama seluruh
//   critical section. Satu kunci per verifyLogin -> tidak ada deadlock.
// - Semua query di dalam verifyLogin memakai `conn` yang di-reserve (bukan
//   getSql() baru) — kalau tidak, lock-nya tidak berlaku untuk query itu.

import { rateLimit } from 'elysia-rate-limit'

export const MAX_LOGIN_ATTEMPTS = 5
export const LOCK_MINUTES = 15
/** A-04: maks. percobaan login per IP per menit (plugin elysia-rate-limit). */
export const LOGIN_IP_MAX_PER_MINUTE = 10
export const LOGIN_IP_WINDOW_MS = 60_000

/** Rate limit endpoint sensitif B-14 — semuanya memakai tabel yang sama. */
export const SENSITIVE_LIMITS = {
  /** Presensi: 30/menit per panitia per event. */
  attendance: { max: 30, windowSec: 60 },
  /** Registrasi event: 10/menit per user. */
  eventRegister: { max: 10, windowSec: 60 },
  /** Verifikasi sertifikat publik: 60/menit per IP. */
  certificateVerify: { max: 60, windowSec: 60 },
  /** Pembuatan laporan / peminjaman: 20/menit per user. */
  reportCreate: { max: 20, windowSec: 60 },
} as const
export type SensitiveLimitKind = keyof typeof SENSITIVE_LIMITS

// ---------------------------------------------------------------------------
// Identifier — satu namespace kunci untuk semua pemakaian tabel.
// ---------------------------------------------------------------------------

/** 'acct:<email-lowercase>' — lockout per akun. Email di-lowercase + trim. */
export const loginIdentifier = (email: string): string =>
  `acct:${email.trim().toLowerCase()}`

/** 'ip:<ip>' — rate limit per IP (A-04, verifikasi sertifikat). */
export const ipIdentifier = (ip: string): string => `ip:${ip.trim()}`

/** 'rl:<jenis>:<bagian-...>' — rate limit B-14. Bagian digabung ':'. */
export const windowIdentifier = (kind: SensitiveLimitKind, ...parts: string[]): string =>
  `rl:${kind}:${parts.map((p) => p.trim()).join(':')}`

/**
 * IP klien di balik reverse proxy (Caddy) + Cloudflare.
 * Urutan: CF-Connecting-IP (diisi Cloudflare edge — paling tepercaya) ->
 * X-Real-IP (diisi Caddy) -> X-Forwarded-For (entri pertama) -> 'unknown'.
 * JANGAN pakai server.requestIP() di sini: di balik Caddy ia mengembalikan
 * IP reverse-proxy, sehingga semua user berbagi satu limit (panduan §2f
 * butir 5). Header-header ini hanya tepercaya karena satu-satunya ingress
 * adalah Cloudflare -> Caddy -> backend; jangan percaya header ini bila
 * backend diekspos langsung ke internet.
 */
export function getClientIp(request: Request): string {
  const h = request.headers
  const cf = h.get('cf-connecting-ip')?.trim()
  if (cf) return cf
  const real = h.get('x-real-ip')?.trim()
  if (real) return real
  const forwarded = h.get('x-forwarded-for')?.split(',')[0]?.trim()
  if (forwarded) return forwarded
  return 'unknown'
}

// ---------------------------------------------------------------------------
// Klien SQL — bentuk minimal postgres.js yang dipakai file ini.
// `sql` diinjeksikan di test (mock); default-nya getSql() dari core/db.
// Top-level TIDAK mengimpor core/db — env.ts melempar bila DATABASE_URL
// hilang, dan file ini harus tetap bisa diimpor di test tanpa DB.
// ---------------------------------------------------------------------------

export interface SqlClient {
  (strings: TemplateStringsArray, ...values: unknown[]): Promise<Array<Record<string, unknown>>>
  reserve(): Promise<ReservedSqlClient>
}
export interface ReservedSqlClient extends SqlClient {
  release(): void
}

async function defaultSql(): Promise<SqlClient> {
  const { getSql } = await import('../core/db')
  return getSql() as unknown as SqlClient
}

async function resolveSql(sql?: SqlClient): Promise<SqlClient> {
  return sql ?? (await defaultSql())
}

// ---------------------------------------------------------------------------
// Respons 429 + 401 generik (bentuk OpenAPI §1.4).
// ---------------------------------------------------------------------------

export interface RateLimitResult {
  /** true bila request ini DITOLAK (terkunci / melewati batas). */
  blocked: boolean
  /** Detik sampai boleh mencoba lagi (hanya bila blocked). */
  retryAfterSec?: number
  /** Hitungan saat ini (gagal login / hit dalam jendela). */
  attempts: number
}

/**
 * Body error 429 bentuk OpenAPI §1.4 + header Retry-After.
 *
 * CATATAN (temuan putaran 3 N3/N6): helper ini TIDAK PUNYA caller produksi
 * saat ini — respons 429 lockout login dibangun langsung di
 * core/auth/index.ts via `status()`. Helper ini DIPERTAHANKAN (bukan
 * dihapus) sebagai pembangun 429 bersama untuk respons rate-limit
 * berikutnya + dicakup test (lib/rate-limit.test.ts 'terkunci -> 429').
 * Bila suatu route memakainya, ingat: handler yang mengembalikan Response
 * mentah tetap tercatat status aslinya di metrik/log karena requestContext
 * (core/logger.ts) membaca `responseValue` dulu — jangan mengandalkan
 * `set.status` untuk jalur ini.
 * (Putaran 4) `requestId` opsional — bila diisi, `request_id` disertakan
 * top-level (observabilitas §2.3.2), bukan di dalam `error`.
 */
export function rateLimitedResponse(retryAfterSec: number, requestId?: string): Response {
  const body = JSON.stringify({
    error: {
      code: 'RATE_LIMITED',
      message: 'Terlalu banyak percobaan. Coba lagi sebentar lagi.',
    },
    ...(requestId ? { request_id: requestId } : {}),
  })
  return new Response(body, {
    status: 429,
    headers: {
      'content-type': 'application/json',
      'retry-after': String(Math.max(1, Math.ceil(retryAfterSec))),
    },
  })
}

/** Body 401 login gagal — GENERIK, sama untuk email ada/tidak (A-03). */
export function genericLoginFailure(): { error: { code: string; message: string } } {
  return { error: { code: 'UNAUTHORIZED', message: 'Email atau password salah' } }
}

// ---------------------------------------------------------------------------
// Lockout login — tabel login_throttle.
// ---------------------------------------------------------------------------

export interface LoginCheck {
  locked: boolean
  retryAfterSec?: number
}

/** Cek apakah identifier sedang terkunci (tanpa mengubah hitungan). */
export async function checkLoginLock(sql: SqlClient, identifier: string): Promise<LoginCheck> {
  const rows = (await sql`
    SELECT ceil(extract(epoch FROM locked_until - now()))::int AS retry_after
    FROM login_throttle WHERE identifier = ${identifier} AND locked_until > now()`) as Array<{
    retry_after: number
  }>
  const row = rows[0]
  if (row) return { locked: true, retryAfterSec: row.retry_after }
  return { locked: false }
}

export interface FailureResult {
  /** true bila percobaan ini (atau sebelumnya) membuat identifier terkunci. */
  locked: boolean
  attempts: number
  retryAfterSec?: number
}

/**
 * Catat SATU kegagalan login. Satu upsert atomik:
 * - sedang terkunci -> hitungan + kunci TIDAK berubah (tidak memperpanjang
 *   kunci — penyerang tidak bisa mengunci akun orang lain selamanya dengan
 *   mengirim gagal terus-menerus);
 * - kunci sudah kedaluwarsa -> hitungan mulai lagi dari 1, kunci dibersihkan;
 * - mencapai MAX_LOGIN_ATTEMPTS -> locked_until = now() + 15 menit.
 */
export async function recordLoginFailure(
  sql: SqlClient,
  identifier: string,
): Promise<FailureResult> {
  const lockInterval = `${LOCK_MINUTES} minutes`
  const rows = (await sql`
    INSERT INTO login_throttle (identifier, attempts, locked_until, updated_at)
    VALUES (${identifier}, 1, NULL, now())
    ON CONFLICT (identifier) DO UPDATE SET
      attempts = CASE
        WHEN login_throttle.locked_until > now() THEN login_throttle.attempts
        WHEN login_throttle.locked_until IS NOT NULL THEN 1
        ELSE login_throttle.attempts + 1 END,
      locked_until = CASE
        WHEN login_throttle.locked_until > now() THEN login_throttle.locked_until
        WHEN login_throttle.locked_until IS NOT NULL THEN NULL
        WHEN login_throttle.attempts + 1 >= ${MAX_LOGIN_ATTEMPTS} THEN now() + ${lockInterval}::interval
        ELSE NULL END,
      updated_at = now()
    RETURNING attempts, locked_until,
      ceil(extract(epoch FROM locked_until - now()))::int AS retry_after`) as Array<{
    attempts: number
    locked_until: Date | null
    retry_after: number | null
  }>
  const row = rows[0]
  if (!row) return { locked: false, attempts: 0 }
  return {
    locked: row.locked_until != null,
    attempts: row.attempts,
    retryAfterSec: row.retry_after ?? undefined,
  }
}

/** Reset hitungan ke 0 saat login berhasil (A-03) + bersihkan kunci. */
export async function clearLoginFailures(sql: SqlClient, identifier: string): Promise<void> {
  await sql`
    UPDATE login_throttle
    SET attempts = 0, locked_until = NULL, updated_at = now()
    WHERE identifier = ${identifier}`
}

// Dummy hash (bcrypt cost 10) — satu kali verifikasi untuk email yang tidak
// ada, supaya waktu respons login gagal sama (A-03; panduan §2c butir 5).
let dummyHash: string | null = null
export async function getDummyHash(): Promise<string> {
  if (!dummyHash) {
    dummyHash = await Bun.password.hash('dummy-panjang-acak', { algorithm: 'bcrypt', cost: 10 })
  }
  return dummyHash
}

export interface VerifyLoginOptions {
  sql?: SqlClient
  identifier: string
  password: string
  /** Hash bcrypt dari DB; null bila email tidak ditemukan (pakai dummy hash). */
  storedHash: string | null
}

export interface VerifyLoginResult {
  ok: boolean
  locked: boolean
  retryAfterSec?: number
}

/**
 * Verifikasi login dengan advisory lock per identifier — seluruh urutan
 * cek-kunci -> verifikasi password -> catat gagal / reset berjalan serial
 * untuk identifier yang sama, jadi dua percobaan paralel tidak balapan.
 * Pola BENAR: sql.reserve() + pg_advisory_lock (session) + unlock di
 * finally + conn.release() — lihat catatan di kepala file.
 */
export async function verifyLogin(opts: VerifyLoginOptions): Promise<VerifyLoginResult> {
  const db = await resolveSql(opts.sql)
  const conn = await db.reserve()
  try {
    await conn`SELECT pg_advisory_lock(hashtext(${opts.identifier}))`
    try {
      const lock = await checkLoginLock(conn, opts.identifier)
      if (lock.locked) return { ok: false, locked: true, retryAfterSec: lock.retryAfterSec }
      const ok = await Bun.password.verify(
        opts.password,
        opts.storedHash ?? (await getDummyHash()),
      )
      if (!ok) {
        const res = await recordLoginFailure(conn, opts.identifier)
        return { ok: false, locked: res.locked, retryAfterSec: res.retryAfterSec }
      }
      await clearLoginFailures(conn, opts.identifier)
      return { ok: true, locked: false }
    } finally {
      // Lepas session lock SEBELUM conn kembali ke pool — kalau tidak,
      // koneksi pool berikutnya yang memakai sesi ini ikut terkunci.
      try {
        await conn`SELECT pg_advisory_unlock(hashtext(${opts.identifier}))`
      } catch {
        // Unlock gagal (mis. koneksi putus): lepas koneksi saja; sesi
        // yang putus ikut melepas lock-nya.
      }
    }
  } finally {
    conn.release()
  }
}

// ---------------------------------------------------------------------------
// Rate limit jendela B-14 — mekanisme tabel yang sama.
// Satu hit = satu upsert atomik. updated_at adalah jangkar jendela: bila
// jendela lama sudah lewat, hitungan mulai lagi dari 1; bila melewati batas,
// locked_until = akhir jendela (bukan "sekarang + jendela penuh").
// ---------------------------------------------------------------------------

export async function checkWindowLimit(
  sql: SqlClient,
  identifier: string,
  max: number,
  windowSec: number,
): Promise<RateLimitResult> {
  const windowInterval = `${windowSec} seconds`
  const rows = (await sql`
    INSERT INTO login_throttle (identifier, attempts, locked_until, updated_at)
    VALUES (${identifier}, 1, NULL, now())
    ON CONFLICT (identifier) DO UPDATE SET
      attempts = CASE
        WHEN login_throttle.updated_at < now() - ${windowInterval}::interval THEN 1
        ELSE login_throttle.attempts + 1 END,
      locked_until = CASE
        WHEN login_throttle.updated_at < now() - ${windowInterval}::interval THEN NULL
        WHEN login_throttle.attempts + 1 > ${max} THEN login_throttle.updated_at + ${windowInterval}::interval
        ELSE login_throttle.locked_until END,
      updated_at = CASE
        WHEN login_throttle.updated_at < now() - ${windowInterval}::interval THEN now()
        ELSE login_throttle.updated_at END
    RETURNING attempts, locked_until,
      ceil(extract(epoch FROM locked_until - now()))::int AS retry_after`) as Array<{
    attempts: number
    locked_until: Date | null
    retry_after: number | null
  }>
  const row = rows[0]
  if (!row) return { blocked: false, attempts: 0 }
  const blocked = row.locked_until != null
  return {
    blocked,
    attempts: row.attempts,
    retryAfterSec: blocked ? (row.retry_after ?? windowSec) : undefined,
  }
}

/** Pembungkus B-14: ambil batas dari SENSITIVE_LIMITS berdasarkan jenis. */
export async function checkSensitiveLimit(
  sql: SqlClient,
  kind: SensitiveLimitKind,
  ...parts: string[]
): Promise<RateLimitResult> {
  const { max, windowSec } = SENSITIVE_LIMITS[kind]
  return checkWindowLimit(sql, windowIdentifier(kind, ...parts), max, windowSec)
}

// ---------------------------------------------------------------------------
// Plugin elysia-rate-limit@^5.1.2 — penahan banjir per-IP (lapis 1).
// Dipakai KHUSUS di grup login (core/auth/index.ts), BUKAN global —
// dipasang DI DALAM `.guard()` grup login: `.guard({ schema: 'merge' },
// (app) => app.use(createLoginIpLimiter()).post('/login', ...))`.
// JANGAN `.use()` di level app/plugin auth: hook-nya bocor ke route lain.
// Catatan perilaku 5.1.2 (dicek dari dist/index.mjs):
// - generator DEFAULT memakai server.requestIP() -> IP Caddy (semua user
//   berbagi satu limit). Generator custom di bawah membaca CF-Connecting-IP
//   / X-Real-IP dulu (lihat getClientIp) — WAJIB, jangan pakai default.
// - errorResponse berupa Response -> di-clone + ditambah header
//   RateLimit-* dan Retry-After oleh plugin (headers: true).
// - countFailedRequest: true -> login gagal (401) TETAP dihitung menuju
//   batas per-IP. Default false akan mengembalikan hitungan saat handler
//   error — untuk login itu salah: banjir password salah tidak akan
//   pernah mencapai batas.
// - Store in-memory (@alloc/quick-lru): hilang saat restart. Itu sebabnya
//   lockout akun (5 gagal -> 15 menit) TIDAK boleh bergantung pada plugin
//   ini — sumber kebenarannya tabel login_throttle di atas.
// ---------------------------------------------------------------------------

export function createLoginIpLimiter(opts?: { max?: number; durationMs?: number }) {
  const max = opts?.max ?? LOGIN_IP_MAX_PER_MINUTE
  const duration = opts?.durationMs ?? LOGIN_IP_WINDOW_MS
  return rateLimit({
    max,
    duration,
    // scoping 'plugin' — WAJIB, bukan 'global': 'global' mendaftarkan hook
    // limiter ke SELURUH aplikasi (insiden putaran 1: semua modul ikut 429).
    // 'plugin' membatasi hook ke instance tempat plugin ini dipasang — yaitu
    // guard grup login di core/auth/index.ts — jadi route lain tidak kena.
    scoping: 'plugin',
    countFailedRequest: true,
    headers: true,
    generator: (request) => getClientIp(request as unknown as Request),
    errorResponse: new Response(
      JSON.stringify({
        error: { code: 'RATE_LIMITED', message: 'Terlalu banyak percobaan login. Coba lagi sebentar lagi.' },
      }),
      { status: 429, headers: { 'content-type': 'application/json' } },
    ),
  })
}
