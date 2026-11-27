// SuperPNJ — core/access-log.ts — logging akses API (telemetri request).
// Tujuan: analitik + deteksi penyalahgunaan / API dipakai di luar role.
// Setiap request /api/v1 (termasuk 401/403/404) dicatat: user/role, endpoint
// (POLA route), method, status, IP, user agent, timestamp — dengan penekanan
// pada pemakaian API key (key_id/key_prefix mana, user, role, endpoint, hasil).
//
// ATURAN KERAS (mengikat — jangan dilonggarkan):
//  1. TIDAK PERNAH LOG SECRET. Yang dicatat dari API key HANYA key_prefix
//     (12 karakter, 'spnj_' + 7 acak) + key_id (UUID baris api_keys). Raw key,
//     password, token, cookie session, header Authorization, dan request body
//     TIDAK PERNAH masuk ke tabel ini — kolomnya memang tidak ada. Bila ragu
//     apakah sebuah field aman — JANGAN log.
//  2. ASYNC/BATCHED, JANGAN PERLAMBAT REQUEST. Enqueue ke ring buffer
//     in-memory (sinkron, mikrodetik) lalu flush berkala (tiap 5 detik atau
//     tiap 100 entri, mana dulu) dengan SATU insert batch best-effort. Bila
//     logging gagal (DB down dsb.), error ditangkap dan batch dibuang
//     diam-diam — request TIDAK BOLEH gagal gara-gara logging.
//  3. CAKUPAN: semua request di bawah /api/v1, TERMASUK 401/403/404 (403
//     berulang = sinyal percobaan akses di luar role). KECUALI /health dan
//     /health/ready (noise) + preflight OPTIONS (bukan pemakaian API).
//  4. `path` = POLA route (mis. /api/v1/dokumen/:id), BUKAN URL mentah —
//     query string TIDAK PERNAH disimpan.
//
// CARA KERJA HOOK (Elysia 2 rc.4 — perilaku DIBUKTIKAN di app nyata, boot
// 28 Nov 2026; JANGAN diubah tanpa probe ulang TERHADAP app nyata):
//  - `.onAfterResponse` di app.ts adalah hook utama: ia jalan SETELAH
//    respons terkirim (nol latensi untuk request), dan jalan untuk handler
//    sukses, 401/403 dari derive auth, error dari onError global (404/500),
//    DAN `return new Response(...)` dari `.onRequest` (401 pra-cek auth).
//    Konteksnya membawa `route` (pola route — hanya untuk route DINAMIS;
//    route statis memakai `path`), `set.status` (status akhir), dan
//    `user`/`activeRole` dari derive. `responseValue` membawa nilai respons
//    (bila berupa `Response` — kasus return dari onRequest — status aslinya
//    dibaca dari sana, karena `set.status` di kasus itu tetap 200 default).
//  - KOREKSI ATAS PROBE AWAL: probe /tmp pertama menyimpulkan onAfterResponse
//    TIDAK jalan untuk return dari onRequest — probe itu SALAH karena Bun
//    me-resolve Elysia 1.4.32 dari cache (bukan rc.4 repo). Boot app nyata
//    (rc.4) membuktikan sebaliknya: 401 pra-cek TERCATAT GANDA (sekali 401
//    inline + sekali 200 via onAfterResponse). Karena itu ada DEDUPE:
//    `recordAccessLogDenied` menandai request `_accessLogged`, dan
//    `recordAccessLog` melewati request yang sudah ditandai — tepat SATU
//    baris per request, dengan status yang benar (inline 401).
//  - `.onResponse` TIDAK ADA di Elysia 2 rc.4 (`.onResponse is not a
//    function`) — jangan dipakai.
//  - Hook HARUS didaftarkan SEBELUM semua `.use(childModule)` di app.ts,
//    kalau tidak ia tidak berlaku untuk route modul (aturan kebocoran hook
//    yang sama seperti di komentar urutan .use() app.ts).
//  - onAfterResponse jalan ASINKRON setelah `app.handle()` resolve — test
//    WAJIB menunggu (polling `waitForLogRow` di access-logs.test.ts), bukan
//    flush langsung setelah handle.
//
// RETENSI 90 HARI: `purgeExpiredAccessLogs()` menjalankan
//   DELETE FROM api_access_logs WHERE created_at < now() - interval '90 days'
// dari jalur flush, SEKALI SEHARI, best-effort (JANGAN tiap request). Pada
// server yang idle (tidak ada flush 24 jam) pembersihan tertunda sampai ada
// traffic lagi — itu perilaku yang diterima (best-effort, bukan janji).
//
// CONTOH QUERY DETEKSI — lihat `DETECTION_QUERIES` di bawah (dipakai admin
// via GET /api/v1/admin/access-logs + query SQL langsung ke DB):
//   (a) burst per key_prefix per menit, (b) 403 berulang per user/key
//   (sinyal percobaan di luar role / leaking), (c) endpoint terbanyak per
//   role, (d) key yang dipakai dari banyak IP.

import { isIP } from 'node:net'
import { getSql } from './db'
import type { Role } from './auth/types'

// ---------------------------------------------------------------------------
// Tipe + konstanta
// ---------------------------------------------------------------------------

export type AuthMethod = 'cookie' | 'bearer' | 'none'

export interface AccessLogEntry {
  requestId: string
  userId: string | null
  activeRole: Role | null
  authMethod: AuthMethod
  keyId: string | null
  /** HANYA prefix 12 karakter ('spnj_' + 7 acak) — TIDAK PERNAH raw key. */
  keyPrefix: string | null
  method: string
  /** Pola route (mis. /api/v1/dokumen/:id) — TIDAK PERNAH query string. */
  path: string
  status: number
  ip: string | null
  userAgent: string | null
  durationMs: number
}

/** Flush tiap 5 detik (bila ada isi buffer) — lihat `ensureFlusher`. */
export const ACCESS_LOG_FLUSH_INTERVAL_MS = 5_000
/** Flush juga saat buffer mencapai 100 entri — mana dulu dengan timer. */
export const ACCESS_LOG_FLUSH_BATCH_SIZE = 100
/** Ring buffer: bila penuh, entri TERTUA dibuang (telemetri boleh hilang, request tidak boleh melambat). */
export const ACCESS_LOG_MAX_BUFFER = 1_000
/** Retensi: 90 hari (lihat `PURGE_EXPIRED_ACCESS_LOGS_SQL`). */
export const ACCESS_LOG_RETENTION_DAYS = 90
/** Pembersihan retensi dicek paling sering sekali sehari (dari jalur flush). */
const RETENTION_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1_000
/** User-Agent dipotong 1000 karakter (batas pertahanan, bukan batas kolom). */
const MAX_USER_AGENT_LENGTH = 1_000
/** Prefix API key: 'spnj_' (5) + 7 karakter acak = 12 (sama seperti core/api-keys-auth.ts). */
const KEY_PREFIX_LENGTH = 12

// ---------------------------------------------------------------------------
// Ekstraksi dari request — HANYA header + pola route, TIDAK PERNAH body
// ---------------------------------------------------------------------------

/** IP klien: CF-Connecting-IP, lalu entri pertama X-Forwarded-For, lalu
 *  socket (tidak tersedia dari objek Request — null bila tidak ada header).
 *  Hanya IP yang VALID (isIP) yang dikembalikan; header bukan IP -> null
 *  (bukan teks mentah — kolom `ip` adalah INET). Backend ada di belakang
 *  Cloudflare Tunnel, jadi CF-Connecting-IP selalu ada di produksi. */
export function extractClientIp(headers: Headers): string | null {
  const cf = headers.get('cf-connecting-ip')?.trim()
  if (cf && isIP(cf)) return cf
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  if (forwarded && isIP(forwarded)) return forwarded
  return null
}

/** User-Agent, dipotong 1000 karakter. TIDAK PERNAH cookie / Authorization. */
export function extractUserAgent(headers: Headers): string | null {
  const ua = headers.get('user-agent')
  if (!ua) return null
  return ua.slice(0, MAX_USER_AGENT_LENGTH)
}

/** Cara request ini terautentikasi — dari header SAJA (derive belum tentu
 *  jalan saat 401 pra-cek). Urutan mengikuti derive core/auth.ts: cookie
 *  didahulukan, Bearer spnj_… hanya bila tidak ada cookie valid. */
export function authMethodFromHeaders(headers: Headers): AuthMethod {
  const cookie = headers.get('cookie') ?? ''
  if (cookie.split(';').some((part) => part.trim().startsWith('__Host-sid='))) return 'cookie'
  if ((headers.get('authorization') ?? '').startsWith('Bearer spnj_')) return 'bearer'
  return 'none'
}

/** Prefix key dari header Authorization — HANYA 12 karakter pertama dari
 *  key yang dipresentasikan. Aman dipakai bahkan bila key-nya TIDAK VALID
 *  (401): prefix saja tidak cukup untuk memakai key. */
export function keyPrefixFromHeaders(headers: Headers): string | null {
  const auth = headers.get('authorization') ?? ''
  if (!auth.startsWith('Bearer spnj_')) return null
  return auth.slice('Bearer '.length).trim().slice(0, KEY_PREFIX_LENGTH) || null
}

/** Apakah (method, pathname) layak dicatat. Kecualikan preflight OPTIONS
 *  (bukan pemakaian API) + /health dan /health/ready (noise monitoring).
 *  Semua yang lain di bawah /api/v1 dicatat — TERMASUK 401/403/404. */
export function shouldLogRequest(method: string, pathname: string): boolean {
  if (method === 'OPTIONS') return false
  if (!pathname.startsWith('/api/v1/') && pathname !== '/api/v1') return false
  const clean = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname
  if (clean === '/api/v1/health' || clean === '/api/v1/health/ready') return false
  return true
}

/**
 * Cocokkan (method, pathname) ke pola route terdaftar (mis. pathname
 * /api/v1/dokumen/<uuid> -> pola /api/v1/dokumen/:id). Pola `:param` cocok
 * dengan segmen apa pun; trailing slash dinormalisasi. Bila tidak ada route
 * yang cocok (404), kembalikan pola generik `/api/v1/:unknown` — BUKAN
 * pathname mentah: segmen terakhir path 404 bisa memuat ID / token /
 * nilai yang diketik user (Fase 2, putaran 1). Pola yang sama dipakai
 * `isKnownRoute` di app.ts.
 */
export function resolveRoutePattern(
  routes: ReadonlyArray<{ method: string; path: string }>,
  method: string,
  pathname: string,
): string {
  const clean = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname
  const parts = clean.split('/').filter(Boolean)
  for (const r of routes) {
    if (r.method !== method) continue
    const rParts = r.path.replace(/\/$/, '').split('/').filter(Boolean)
    if (rParts.length !== parts.length) continue
    if (rParts.every((seg, i) => seg.startsWith(':') || seg === '*' || seg === parts[i])) {
      return r.path
    }
  }
  return '/api/v1/:unknown'
}

// ---------------------------------------------------------------------------
// Pembangun entri — SATU-SATUNYA tempat field log dirakit
// ---------------------------------------------------------------------------

export interface BuildAccessLogInput {
  requestId: string
  method: string
  pathname: string
  /** Pola route dari konteks Elysia (`ctx.route`); bila tidak ada, dicari dari `routes`. */
  routePattern?: string
  routes?: ReadonlyArray<{ method: string; path: string }>
  status: number
  headers: Headers
  userId?: string | null
  activeRole?: Role | null
  /** Dari derive auth (request._apiKey) — null bila auth cookie / tanpa auth. */
  keyId?: string | null
  /** Dari derive auth; fallback ke prefix header (tetap aman bila key tidak valid). */
  keyPrefix?: string | null
  startedAtMs?: number
}

/** Rakit satu entri log — atau null bila request ini dikecualikan (health / OPTIONS / di luar /api/v1).
 *  TIDAK PERNAH membaca body, cookie mentah, atau header Authorization utuh. */
export function buildAccessLogEntry(input: BuildAccessLogInput): AccessLogEntry | null {
  if (!shouldLogRequest(input.method, input.pathname)) return null
  // Tanpa pola route (404 / konteks tanpa `route`): JANGAN simpan pathname
  // mentah — pakai pola generik yang sama seperti resolveRoutePattern.
  const path =
    input.routePattern ??
    (input.routes ? resolveRoutePattern(input.routes, input.method, input.pathname) : '/api/v1/:unknown')
  return {
    requestId: input.requestId,
    userId: input.userId ?? null,
    activeRole: input.activeRole ?? null,
    // Cara auth EFEKTIF: keyId hanya ada bila derive memakai Bearer
    // (cookie yang menang tidak menyetel _apiKey) — jadi keyId yang ada
    // berarti 'bearer', apa pun isi header-nya. Tanpa keyId, ditebak dari
    // header (cookie didahulukan, mengikuti derive core/auth.ts).
    authMethod: input.keyId ? 'bearer' : authMethodFromHeaders(input.headers),
    keyId: input.keyId ?? null,
    keyPrefix: input.keyPrefix ?? keyPrefixFromHeaders(input.headers),
    method: input.method,
    path,
    status: input.status,
    ip: extractClientIp(input.headers),
    userAgent: extractUserAgent(input.headers),
    durationMs:
      input.startedAtMs !== undefined ? Math.max(0, Date.now() - input.startedAtMs) : 0,
  }
}

/** Bentuk konteks Elysia yang dibaca `recordAccessLog` (struktural longgar
 *  supaya tidak bergantung pada tipe derive tiap plugin). */
export interface AccessLogContextLike {
  request: Request
  set?: { status?: unknown }
  route?: unknown
  /** Nilai respons (bila berupa `Response` — return dari onRequest — status dibaca dari sini). */
  responseValue?: unknown
  user?: { id?: unknown } | null
  activeRole?: unknown
}

/**
 * Dipanggil dari `.onAfterResponse` di app.ts. Membaca request_id + waktu
 * mulai dari properti request (`_reqId`/`_t0`, dipasang onRequest) dan
 * identitas key dari `request._apiKey` (dipasang derive core/auth.ts).
 * Melewati request yang SUDAH dicatat inline (`_accessLogged`, dipasang
 * recordAccessLogDenied) supaya 401 pra-cek tidak tercatat ganda.
 * `routes` (app.routes) dipakai untuk memetakan path statis ke polanya —
 * tanpa itu, route statis yang cocok akan tercatat sebagai /api/v1/:unknown.
 * TIDAK PERNAH melempar — kegagalan di sini tidak boleh menyentuh request.
 */
export function recordAccessLog(
  ctx: AccessLogContextLike,
  routes?: ReadonlyArray<{ method: string; path: string }>,
): void {
  try {
    const req = ctx.request
    const extra = req as unknown as {
      _reqId?: unknown
      _t0?: unknown
      _apiKey?: { keyId?: unknown; keyPrefix?: unknown }
      _accessLogged?: unknown
    }
    // Dedupe: 401 pra-cek sudah dicatat inline oleh recordAccessLogDenied.
    if (extra._accessLogged === true) return
    // Status akhir: bila responseValue berupa Response mentah (return dari
    // onRequest), status aslinya ada di sana — `set.status` di kasus itu
    // tetap 200 default dan SALAH bila dipakai.
    const status =
      ctx.responseValue instanceof Response
        ? ctx.responseValue.status
        : typeof ctx.set?.status === 'number'
          ? ctx.set.status
          : 200
    // Cara auth EFEKTIF: _apiKey hanya diset derive bila Bearer yang
    // dipakai (cookie yang menang tidak menyetelnya) — keyId diteruskan ke
    // buildAccessLogEntry yang memakainya untuk authMethod.
    const keyId = typeof extra._apiKey?.keyId === 'string' ? extra._apiKey.keyId : null
    const entry = buildAccessLogEntry({
      requestId: typeof extra._reqId === 'string' ? extra._reqId : 'req_unknown',
      method: req.method,
      pathname: new URL(req.url).pathname,
      routePattern: typeof ctx.route === 'string' ? ctx.route : undefined,
      routes,
      status,
      headers: req.headers,
      userId: typeof ctx.user?.id === 'string' ? ctx.user.id : null,
      activeRole: typeof ctx.activeRole === 'string' ? (ctx.activeRole as Role) : null,
      keyId,
      keyPrefix:
        typeof extra._apiKey?.keyPrefix === 'string' ? extra._apiKey.keyPrefix : null,
      startedAtMs: typeof extra._t0 === 'number' ? extra._t0 : undefined,
    })
    if (entry) enqueueAccessLog(entry)
  } catch {
    // Ditelan sengaja: logging tidak boleh memengaruhi request.
  }
}

/**
 * Dipanggil INLINE dari `.onRequest` di app.ts saat pra-cek auth
 * mengembalikan 401 langsung (tanpa cookie/Bearer pada route yang dikenal).
 * Menandai request `_accessLogged` supaya onAfterResponse (yang di rc.4
 * TERNYATA juga jalan untuk return dari onRequest — lihat header) tidak
 * mencatatnya untuk kedua kalinya. `routePattern` boleh dikosongkan —
 * pemanggil meneruskan hasil resolveRoutePattern(app.routes, ...) bila punya.
 */
export function recordAccessLogDenied(
  request: Request,
  status: number,
  routePattern?: string,
  routes?: ReadonlyArray<{ method: string; path: string }>,
): void {
  try {
    const extra = request as unknown as { _reqId?: unknown; _t0?: unknown; _accessLogged?: boolean }
    const entry = buildAccessLogEntry({
      requestId: typeof extra._reqId === 'string' ? extra._reqId : 'req_unknown',
      method: request.method,
      pathname: new URL(request.url).pathname,
      routePattern,
      routes,
      status,
      headers: request.headers,
      startedAtMs: typeof extra._t0 === 'number' ? extra._t0 : undefined,
    })
    if (entry) {
      enqueueAccessLog(entry)
      // Dedupe untuk onAfterResponse (lihat recordAccessLog).
      extra._accessLogged = true
    }
  } catch {
    // Ditelan sengaja.
  }
}

// ---------------------------------------------------------------------------
// Ring buffer + flush batched (best-effort)
// ---------------------------------------------------------------------------

const buffer: AccessLogEntry[] = []
let flushTimer: ReturnType<typeof setInterval> | null = null
let flushing = false
let lastRetentionCleanupAt = 0
let beforeExitRegistered = false

/** Jumlah entri yang masih antre di buffer (dipakai test + observabilitas). */
export function pendingAccessLogCount(): number {
  return buffer.length
}

/** Masukkan satu entri ke buffer. Sinkron + murah (inilah yang jalan di
 *  jalur request). Bila buffer penuh, entri TERTUA dibuang. Bila buffer
 *  mencapai 100 entri, flush dipicu tanpa menunggu timer. */
export function enqueueAccessLog(entry: AccessLogEntry): void {
  try {
    if (buffer.length >= ACCESS_LOG_MAX_BUFFER) buffer.shift()
    buffer.push(entry)
    ensureFlusher()
    if (buffer.length >= ACCESS_LOG_FLUSH_BATCH_SIZE) void flushAccessLogs()
  } catch {
    // Ditelan sengaja.
  }
}

function ensureFlusher(): void {
  if (flushTimer) return
  const t = setInterval(() => {
    void flushAccessLogs()
  }, ACCESS_LOG_FLUSH_INTERVAL_MS)
  // Jangan menahan proses tetap hidup gara-gara timer (test / shutdown).
  ;(t as unknown as { unref?: () => void }).unref?.()
  flushTimer = t
  if (!beforeExitRegistered) {
    beforeExitRegistered = true
    // Best-effort: siram sisa buffer saat event loop mengosong (shutdown normal).
    process.once('beforeExit', () => {
      void flushAccessLogs()
    })
  }
}

/** Hentikan timer flush berkala (dipakai test; server produksi membiarkannya jalan). */
export function stopAccessLogFlusher(): void {
  if (flushTimer) {
    clearInterval(flushTimer)
    flushTimer = null
  }
}

// ---------------------------------------------------------------------------
// Writer (dapat di-stub test) + flush
// ---------------------------------------------------------------------------

export type AccessLogWriter = (entries: AccessLogEntry[]) => Promise<void>

/** Writer default: SATU insert batch via postgres.js (`sql(rows)` — array
 *  objek, kunci = nama kolom). Dipanggil lazy (getSql() baru dibuat di sini),
 *  bukan saat import. */
async function defaultWriter(entries: AccessLogEntry[]): Promise<void> {
  const sql = getSql()
  const rows = entries.map((e) => ({
    request_id: e.requestId,
    user_id: e.userId,
    active_role: e.activeRole,
    auth_method: e.authMethod,
    key_id: e.keyId,
    key_prefix: e.keyPrefix,
    method: e.method,
    path: e.path,
    status: e.status,
    ip: e.ip,
    user_agent: e.userAgent,
    duration_ms: e.durationMs,
  }))
  await sql`INSERT INTO api_access_logs ${sql(rows)}`
}

let writer: AccessLogWriter = defaultWriter

/** Ganti writer (dipakai test: stub yang melempar untuk membuktikan request
 *  tetap jalan saat logging gagal). `null` = kembali ke writer default. */
export function setAccessLogWriter(w: AccessLogWriter | null): void {
  writer = w ?? defaultWriter
}

export function resetAccessLogWriter(): void {
  writer = defaultWriter
}

/**
 * Siram SELURUH isi buffer sekarang (satu batch). TIDAK PERNAH melempar:
 *  - buffer kosong / flush sedang jalan -> `{ flushed: 0, dropped: 0 }`.
 *  - writer gagal (DB down dsb.) -> batch DIBUANG diam-diam, kembalikan
 *    `{ flushed: 0, dropped: <jumlah> }`. Membuang lebih aman daripada
 *    mengantre ulang tanpa batas (buffer bisa tumbuh tanpa henti saat DB
 *    mati lama); log yang hilang adalah telemetri, bukan data bisnis.
 *  - sukses -> jalankan pembersihan retensi bila sudah >24 jam sejak terakhir.
 */
export async function flushAccessLogs(): Promise<{ flushed: number; dropped: number }> {
  if (flushing || buffer.length === 0) return { flushed: 0, dropped: 0 }
  flushing = true
  try {
    const batch = buffer.splice(0, buffer.length)
    try {
      await writer(batch)
      await maybePurgeExpired()
      return { flushed: batch.length, dropped: 0 }
    } catch {
      return { flushed: 0, dropped: batch.length }
    }
  } finally {
    flushing = false
  }
}

// ---------------------------------------------------------------------------
// Retensi 90 hari
// ---------------------------------------------------------------------------

/** Query retensi (terdokumentasi di migrasi 013 juga — jalankan manual bila
 *  perlu membersihkan di luar jalur flush):
 *    DELETE FROM api_access_logs WHERE created_at < now() - interval '90 days'; */
export const PURGE_EXPIRED_ACCESS_LOGS_SQL =
  "DELETE FROM api_access_logs WHERE created_at < now() - interval '90 days'"

/** Hapus baris lebih tua dari 90 hari. Best-effort: kembalikan jumlah baris
 *  terhapus (0 bila gagal / tidak ada). TIDAK PERNAH melempar. */
export async function purgeExpiredAccessLogs(): Promise<number> {
  try {
    const sql = getSql()
    const rows = await sql.unsafe(PURGE_EXPIRED_ACCESS_LOGS_SQL)
    return (rows as unknown as { count?: number }).count ?? 0
  } catch {
    return 0
  }
}

async function maybePurgeExpired(): Promise<void> {
  const now = Date.now()
  if (now - lastRetentionCleanupAt < RETENTION_CLEANUP_INTERVAL_MS) return
  lastRetentionCleanupAt = now
  await purgeExpiredAccessLogs()
}

// ---------------------------------------------------------------------------
// Query deteksi (dipakai admin — via endpoint + SQL langsung ke DB).
// Semua query di bawah HANYA membaca kolom metadata (tidak ada secret di
// tabel ini). Ambang (`> 60`, `>= 5`, `> 3`) adalah titik awal operasional,
// bukan batas keamanan — sesuaikan setelah melihat traffic demo.
// ---------------------------------------------------------------------------

export const DETECTION_QUERIES = {
  /** (a) Burst: satu key memanggil API jauh di atas wajar dalam 1 menit.
   *  Jalankan tiap jam untuk 1 jam terakhir; selidiki bila n > 60/menit. */
  burstPerKeyPerMinute: `
SELECT key_prefix, date_trunc('minute', created_at) AS menit, count(*) AS n
FROM api_access_logs
WHERE auth_method = 'bearer' AND key_prefix IS NOT NULL
  AND created_at >= now() - interval '1 hour'
GROUP BY 1, 2 HAVING count(*) > 60
ORDER BY n DESC LIMIT 20;`.trim(),

  /** (b) 403 berulang: sinyal percobaan akses di luar role / leaking.
   *  User/key yang sama 403 >= 5x dalam 1 hari = periksa key itu + beri tahu pemiliknya. */
  repeated403: `
SELECT COALESCE(user_id::text, 'anon') AS aktor, key_prefix,
       count(*) AS n_403, min(created_at) AS pertama, max(created_at) AS terakhir
FROM api_access_logs
WHERE status = 403 AND created_at >= now() - interval '1 day'
GROUP BY 1, 2 HAVING count(*) >= 5
ORDER BY n_403 DESC LIMIT 20;`.trim(),

  /** (c) Endpoint terbanyak per role: API dipakai di luar role-nya terlihat
   *  dari pola ini (mis. role mahasiswa tiba-tiba memanggil endpoint admin). */
  topEndpointsPerRole: `
SELECT active_role, path, count(*) AS n
FROM api_access_logs
WHERE active_role IS NOT NULL AND created_at >= now() - interval '1 day'
GROUP BY 1, 2 ORDER BY active_role, n DESC;`.trim(),

  /** (d) Satu key dipakai dari banyak IP dalam 1 hari — kemungkinan key bocor
   *  / dipakai bersama. Cabut + terbitkan ulang bila n_ip > 3. */
  keyFromManyIps: `
SELECT key_prefix, count(DISTINCT ip) AS n_ip, count(*) AS n
FROM api_access_logs
WHERE auth_method = 'bearer' AND key_prefix IS NOT NULL
  AND created_at >= now() - interval '1 day'
GROUP BY 1 HAVING count(DISTINCT ip) > 3
ORDER BY n_ip DESC LIMIT 20;`.trim(),
} as const
