// SuperPNJ — src/core/logger.ts — log JSON terstruktur + middleware global
// observabilitas (panduan §2k butir 1-3, observabilitas §2.1 + §2.3).
//
// - SATU baris = SATU event, JSON valid (JSON Lines) ke stdout container,
//   dibaca dengan `docker logs`. Bukan file log di container, bukan console.log
//   bebas, bukan log ke Postgres (bila DB down, log ikut hilang).
// - SATU middleware global (`observabilityPlugin`): onRequest mencatat waktu
//   mulai + request_id; onAfterHandle/onError mencatat status + durasi.
//   JANGAN menulis access log dari tiap handler satu-satu (pasti ada yang lupa).
// - Field wajib (§2.1.2): ts (UTC ISO 8601, milidetik), level, msg (Bahasa
//   Indonesia, tanpa data sensitif), request_id, method, route (TEMPLATED,
//   bukan path mentah — /api/v1/peminjaman/{id}/keputusan), status,
//   duration_ms, user_id (UUID internal, BUKAN NIM/email), role_aktif, module,
//   error_code, error_name, stack (error saja, maks. 20 baris).
// - Level production: debug MATI (LOG_LEVEL=info via env, bukan ubah kode).
// - TIDAK PERNAH log body request, header Authorization/cookie/X-Api-Key,
//   password/token, NIM/email, isi laporan, kode verifikasi/QR, isi file (§6.1).
//   Pelanggaran = bug keamanan, bukan "nanti saja".
// - Sentry TIDAK DIPASANG (D-10). Fallback yang dipakai: log ini + ring buffer
//   50 error terakhir (metrics.ts) + alert Discord (discord.ts).
//
// DIGABUNG 25 Nov 2026 (rekonsiliasi pasca-paralel, keputusan 2): file ini
// adalah SATU-SATUNYA logger — implementasi lengkap dari lib/logger.ts
// dipindah ke sini (core/ kanonik) + API scaffold lama dipertahankan di
// bawah (log(), lastErrors, recordError — dipakai app.ts, health.ts,
// core/auth/index.ts, academic/service.ts). lib/logger.ts DIHAPUS; jangan
// ada dua logger aktif bersamaan.
// - Wiring: `app.use(observabilityPlugin)` PALING AWAL (sebelum modul lain),
//   supaya onRequest jalan pertama dan onError mengamati semua route.
//   TER-WIRE sejak Fase 2 putaran 2 (app.ts: `.use(observabilityPlugin(...))`
//   baris pertama rantai — SEBELUM `.onRequest`/`.onError` app sendiri,
//   karena onError pertama yang mengembalikan respons menghentikan rantai:
//   plugin HARUS lebih dulu supaya onError-nya sempat mencatat metrik error
//   sebelum onError global membentuk respons). app.ts memakai request-id
//   yang sama (getRequestId/setRequestId dari ./request-id) supaya SATU ID
//   mengalir ke log plugin, header respons, dan request_id di body error.
// - GET /api/v1/admin/metrics membaca `getMetricsSnapshot()` dari
//   ./metrics — endpoint itu BELUM ADA (Sprint 1), BUKAN bagian file ini.

import { Elysia, ElysiaStatus } from 'elysia'
import { AppError } from '../errors'
import type { auth as authPluginType } from './auth'
import { ClientErrorAccepted, ClientErrorBody, ErrorResponse } from '../lib/response-schemas'
import {
  REQUEST_ID_HEADER,
  generateRequestId,
  getRequestId,
  getRequestStartedAt,
  isValidRequestId,
  resolveRequestId,
  setRequestId,
  setRequestStartedAt,
} from './request-id'
import { metrics, type MetricsStore } from './metrics'
import { discord, type DiscordNotifier } from './discord'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }
const MAX_STACK_LINES = 20

export interface LogFields {
  request_id?: string
  method?: string
  route?: string
  status?: number
  duration_ms?: number
  user_id?: string
  role_aktif?: string
  module?: string
  error_code?: string
  error_name?: string
  stack?: string
  [key: string]: unknown
}

// --- Level: LOG_LEVEL via env; debug MATI di production ---

function readEnv(name: string): string | undefined {
  try {
    const bunEnv = (globalThis as unknown as { Bun?: { env?: Record<string, string | undefined> } }).Bun?.env
    if (bunEnv?.[name]) return bunEnv[name]
  } catch {
    // abaikan
  }
  return process.env[name]
}

export function resolveLogLevel(env: Record<string, string | undefined> = {}): LogLevel {
  const raw = (env.LOG_LEVEL ?? readEnv('LOG_LEVEL') ?? 'info').toLowerCase()
  const level: LogLevel =
    raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error' ? raw : 'info'
  const nodeEnv = env.NODE_ENV ?? readEnv('NODE_ENV') ?? 'development'
  // debug MATI di production — walau LOG_LEVEL=debug tertulis di env.
  if (nodeEnv === 'production' && level === 'debug') return 'info'
  return level
}

// --- Scrub: buang / redact data sensitif (§6.1) sebelum ditulis ---

const SENSITIVE_KEY =
  /password|passwd|pwd|token|secret|authorization|cookie|set-cookie|x-api-key|api[-_]?key|nim|email|kode_verifikasi|qr_token|session/i

/** Pola nilai secret di DALAM string bebas (bukan nama field): kunci API
 *  SuperPNJ `spnj_` + >= 20 karakter base64url. Field bernama `key` lolos
 *  SENSITIVE_KEY di atas, dan `msg` tidak pernah di-scrub — pola inilah
 *  yang menutup kedua celah itu (Fase 2, putaran 1). */
const SECRET_VALUE_RE = /spnj_[A-Za-z0-9_-]{20,}/g

/** Redact kemunculan pola secret di dalam satu string (nilai log apa pun).
 *  TANPA `.test()` dulu: regex global itu stateful (lastIndex) sehingga
 *  `.test()` berulang bisa melewatkan kecocokan; `.replace()` selalu
 *  mulai dari awal string. */
export function scrubString(value: string): string {
  return value.replace(SECRET_VALUE_RE, '[REDACTED]')
}

export function scrubValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubString(value)
  if (value === null || typeof value !== 'object') return value
  if (depth > 3) return '[REDACTED]'
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEY.test(k) ? '[REDACTED]' : scrubValue(v, depth + 1)
  }
  return out
}

function scrubFields(fields: LogFields): LogFields {
  const out: LogFields = {}
  for (const [k, v] of Object.entries(fields)) {
    if (k === 'stack') {
      // Cast: TS menyempitkan k ke 'stack' sehingga out[k]: string | undefined.
      // Stack juga di-scrub pola secret (bisa memuat nilai key dari pesan error).
      out[k] = typeof v === 'string' ? scrubString(v) : (v as string | undefined)
      continue
    }
    out[k] = SENSITIVE_KEY.test(k) ? '[REDACTED]' : scrubValue(v)
  }
  return out
}

// --- Format: satu baris JSON ---

export function truncateStack(stack: string | undefined): string | undefined {
  if (!stack) return undefined
  return stack.split('\n').slice(0, MAX_STACK_LINES).join('\n')
}

export function formatLogLine(level: LogLevel, msg: string, fields: LogFields = {}): string {
  // `msg` juga di-scrub pola secret (bukan hanya field) — pesan error bisa
  // memuat nilai key yang diteruskan pemanggil.
  const clean: Record<string, unknown> = { ts: new Date().toISOString(), level, msg: scrubString(msg) }
  const scrubbed = scrubFields(fields)
  const order: Array<keyof LogFields> = [
    'request_id', 'method', 'route', 'status', 'duration_ms',
    'user_id', 'role_aktif', 'module', 'error_code', 'error_name', 'stack',
  ]
  for (const key of order) {
    const value = key === 'stack' ? truncateStack(scrubbed.stack as string | undefined) : scrubbed[key]
    if (value !== undefined && value !== null) clean[key] = value
  }
  for (const [k, v] of Object.entries(scrubbed)) {
    if (!order.includes(k as keyof LogFields) && v !== undefined && v !== null) clean[k] = v
  }
  return JSON.stringify(clean)
}

export interface LoggerOptions {
  level?: LogLevel
  /** Tujuan tulis — default stdout (process.stdout.write). Diisi di test. */
  write?: (line: string) => void
}

export class Logger {
  readonly level: LogLevel
  private readonly write: (line: string) => void

  constructor(opts: LoggerOptions = {}) {
    this.level = opts.level ?? resolveLogLevel()
    this.write = opts.write ?? ((line: string) => process.stdout.write(`${line}\n`))
  }

  enabled(level: LogLevel): boolean {
    return LEVEL_ORDER[level] >= LEVEL_ORDER[this.level]
  }

  log(level: LogLevel, msg: string, fields: LogFields = {}): void {
    if (!this.enabled(level)) return
    this.write(formatLogLine(level, msg, fields))
  }

  debug(msg: string, fields: LogFields = {}): void {
    this.log('debug', msg, fields)
  }

  info(msg: string, fields: LogFields = {}): void {
    this.log('info', msg, fields)
  }

  warn(msg: string, fields: LogFields = {}): void {
    this.log('warn', msg, fields)
  }

  error(msg: string, fields: LogFields = {}): void {
    this.log('error', msg, fields)
  }

  /** Log dari objek Error: isi error_name + stack (dipotong 20 baris). */
  errorFrom(err: unknown, msg: string, fields: LogFields = {}): void {
    if (err instanceof Error) {
      this.error(msg, { ...fields, error_name: err.name, stack: err.stack })
    } else {
      this.error(msg, { ...fields, error_name: 'Error' })
    }
  }
}

/** Logger default proses (level dari LOG_LEVEL). */
export const logger = new Logger()

// --- Route templated + modul pemilik route ---

/** Segmen path yang merupakan ID (bukan nama route statis) -> `{id}`. */
export function templatePath(path: string): string {
  const segments = path.split('/').filter((s) => s !== '')
  let n = 0
  const out = segments.map((seg) => {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)
    const isNumeric = /^\d+$/.test(seg)
    const isPrefixedId = /^[a-z]{2,4}_[A-Za-z0-9_-]+$/i.test(seg)
    const isLongToken = /^[A-Za-z0-9]{12,}$/.test(seg) // nanoid / hex tanpa dash
    if (isUuid || isNumeric || isPrefixedId || isLongToken) {
      n += 1
      return n === 1 ? '{id}' : `{id${n}}`
    }
    return seg
  })
  return `/${out.join('/')}`
}

/**
 * Normalisasi pola route Elysia (`:id`) ke gaya OpenAPI (`{id}`) — log dan
 * metrik memakai SATU gaya: `/api/v1/peminjaman/{id}/keputusan` (§2.1.1).
 */
export function normalizeRoutePattern(route: string): string {
  return route.replace(/:([A-Za-z0-9_]+)/g, '{$1}')
}

const MODULE_PREFIXES: Array<[string, string]> = [
  ['/api/v1/peminjaman', 'facility'],
  ['/api/v1/ruangan', 'facility'],
  ['/api/v1/fasilitas', 'facility'],
  ['/api/v1/jadwal', 'academic'],
  ['/api/v1/akademik', 'academic'],
  ['/api/v1/kalender', 'academic'],
  ['/api/v1/pengaduan', 'complaint'],
  ['/api/v1/laporan', 'complaint'],
  ['/api/v1/organisasi', 'organization'],
  ['/api/v1/ukm', 'organization'],
  ['/api/v1/event', 'event'],
  ['/api/v1/kegiatan', 'event'],
  ['/api/v1/sertifikat', 'event'],
  ['/api/v1/presensi', 'event'],
]

/** Modul pemilik route — core bila tidak cocok (auth/health/admin/telemetry). */
export function moduleForRoute(route: string): string {
  for (const [prefix, module] of MODULE_PREFIXES) {
    if (route === prefix || route.startsWith(`${prefix}/`)) return module
  }
  return 'core'
}

// --- Middleware global: SATU plugin observabilitas ---

export interface ObservabilityPluginOptions {
  log?: Logger
  metricsStore?: MetricsStore
  notifier?: DiscordNotifier
}

interface CtxLike {
  request: Request
  set: { status?: number | string; headers: Record<string, string> }
  route?: string
  path?: string
  /** Nilai respons handler (Response mentah bila handler mengembalikannya). */
  responseValue?: unknown
  user?: { id?: string; user_id?: string }
  roleAktif?: string
  role_aktif?: string
  session?: { userId?: string; user_id?: string }
}

function requestContext(ctx: CtxLike): {
  requestId: string
  method: string
  route: string
  status: number
  durationMs: number
  userId?: string
  roleAktif?: string
} {
  const request = ctx.request
  const requestId = getRequestId(request) ?? 'req_unknown'
  const startedAt = getRequestStartedAt(request) ?? Date.now()
  const method = request.method
  const pathname = new URL(request.url).pathname
  const route =
    typeof ctx.route === 'string' && ctx.route
      ? normalizeRoutePattern(ctx.route)
      : templatePath(pathname)
  // Status: Response mentah DULU (temuan putaran 3 N3) — handler yang
  // mengembalikan `new Response(..., { status: 429 })` (mis. rateLimitedResponse)
  // membiarkan `set.status` tetap undefined/200, jadi tanpa ini metrik + log
  // akses mencatat 200 padahal respons sebenarnya 429. LALU kotak status
  // Elysia (temuan putaran 14, RENDAH-2): handler / beforeHandle yang
  // mengembalikan `status(404, ...)` / `status(403, ...)` menyimpan kodenya
  // di instance `ElysiaStatus` (.status numerik + .response) — responseValue
  // BUKAN Response dan `set.status` tetap undefined di onAfterHandle, jadi
  // tanpa cabang ini metrik + log mencatat 200 padahal responsnya 404/403.
  // (Elysia sendiri mendeteksi kotak ini dengan `instanceof ElysiaStatus` —
  // adapter/utils.ts — jadi instanceof di sini mengikuti semantik runtime
  // yang sama; literal polos `{ status, response }` BUKAN kotak status
  // di runtime dan sengaja tidak ikut.) `set.status` hanya fallback untuk
  // handler yang mengembalikan objek polos (Elysia mengisinya dari sana) —
  // dan 200 bila keduanya kosong.
  const rawResponse = ctx.responseValue
  const status =
    rawResponse instanceof Response
      ? rawResponse.status
      : rawResponse instanceof ElysiaStatus
        ? rawResponse.status
        : typeof ctx.set.status === 'number'
          ? ctx.set.status
          : 200
  const userId = ctx.user?.id ?? ctx.user?.user_id ?? ctx.session?.userId ?? ctx.session?.user_id
  const roleAktif = ctx.roleAktif ?? ctx.role_aktif
  return { requestId, method, route, status, durationMs: Math.max(0, Date.now() - startedAt), userId, roleAktif }
}

// --- POST /api/v1/telemetry/client-error: rate limit 10/menit/IP ---

export const CLIENT_ERROR_LIMIT_PER_MIN = 10
const CLIENT_ERROR_WINDOW_MS = 60_000
const MAX_TRACKED_IPS = 1000

const clientErrorHits = new Map<string, number[]>()

export function clientIpOf(request: Request): string {
  const headers = request.headers
  const cf = headers.get('cf-connecting-ip')
  if (cf) return cf.trim()
  const real = headers.get('x-real-ip')
  if (real) return real.trim()
  const forwarded = headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0]!.trim()
  return 'unknown'
}

/** true bila IP ini masih boleh lapor (<= 10/menit); false bila kena rate limit. */
export function checkClientErrorRateLimit(ip: string, nowMs: number = Date.now()): boolean {
  const cutoff = nowMs - CLIENT_ERROR_WINDOW_MS
  const hits = (clientErrorHits.get(ip) ?? []).filter((t) => t >= cutoff)
  if (hits.length >= CLIENT_ERROR_LIMIT_PER_MIN) {
    clientErrorHits.set(ip, hits)
    return false
  }
  hits.push(nowMs)
  if (clientErrorHits.size >= MAX_TRACKED_IPS && !clientErrorHits.has(ip)) {
    // Putaran 13 (item 11): evict HANYA entri yang sudah kedaluwarsa
    // (hit terakhir < cutoff — semua hit-nya di luar jendela) — pola
    // rate-window.ts (putaran 11, SEDANG-3). Evict-oldest lama menghapus
    // counter IP yang sedang di-limit, sehingga penyerang bisa lolos dari
    // limiter hanya dengan membanjiri IP-IP baru. Bila TIDAK ADA entri
    // kedaluwarsa dan Map sudah penuh, TOLAK (false) daripada menghapus
    // counter aktif — laporan client-error baru ditolak sampai ada slot.
    for (const [k, v] of clientErrorHits) {
      if (v.length === 0 || v[v.length - 1]! < cutoff) clientErrorHits.delete(k)
    }
  }
  if (clientErrorHits.size >= MAX_TRACKED_IPS && !clientErrorHits.has(ip)) {
    return false
  }
  clientErrorHits.set(ip, hits)
  return true
}

/** Hanya untuk test: kosongkan hitungan rate limit client-error. */
export function resetClientErrorRateLimit(): void {
  clientErrorHits.clear()
}

export interface ClientErrorPayload {
  requestId?: string
  route?: string
  message: string
  stack?: string
  userAgent?: string
  url?: string
}

/**
 * Validasi payload client-error (§2.1.5): hanya field yang diizinkan
 * (request_id, route, message, stack, user_agent, url) yang dipakai —
 * TIDAK menerima isi form (field lain dibuang, bukan disimpan).
 * Pesan/stack dipotong; pola secret (`spnj_…`) di-redact dan query string
 * di URL dibuang — URL yang di-log TIDAK PERNAH membawa query (bisa memuat
 * token / nilai sensitif lain). TIDAK ADA data sensitif yang diteruskan ke log.
 */
export function parseClientErrorPayload(body: unknown): ClientErrorPayload | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null
  const b = body as Record<string, unknown>
  const message = typeof b.message === 'string' && b.message.trim() ? scrubString(b.message.trim().slice(0, 500)) : null
  if (!message) return null
  const out: ClientErrorPayload = { message }
  if (typeof b.request_id === 'string' && isValidRequestId(b.request_id)) out.requestId = b.request_id
  if (typeof b.route === 'string') out.route = scrubString(b.route.slice(0, 200))
  if (typeof b.stack === 'string') out.stack = scrubString(truncateStack(b.stack.slice(0, 4000)) ?? '')
  if (typeof b.user_agent === 'string') out.userAgent = b.user_agent.slice(0, 300)
  // URL: buang query string + fragment — hanya skema/host/path yang di-log.
  if (typeof b.url === 'string') out.url = scrubString(b.url.split(/[?#]/)[0] ?? '').slice(0, 500)
  return out
}

/** Tandai request sudah tercatat di MetricsStore (dipakai app.ts
 *  onAfterResponse: request yang lolos dari plugin — return dari onRequest,
 *  mis. 401 pra-cek — dicatat di sana; yang sudah bertanda JANGAN dicatat
 *  dua kali). Pola properti-di-request yang sama seperti `_reqId`/`_t0`/
 *  `_accessLogged` di app.ts + core/access-log.ts. */
export function markMetricsRecorded(request: Request): void {
  ;(request as unknown as { _metricsRecorded?: boolean })._metricsRecorded = true
}

export function isMetricsRecorded(request: Request): boolean {
  return (request as unknown as { _metricsRecorded?: boolean })._metricsRecorded === true
}

/** Opsi route POST /api/v1/telemetry/client-error (dipakai dua cabang di
 *  telemetryPlugin: dengan derive auth bila plugin auth diinjeksikan,
 *  tanpa derive bila tidak). `body` memakai skema (maxLength ditegakkan
 *  Elysia -> 400); `message` sengaja opsional di skema supaya validasi
 *  "message wajib" tetap di handler -> 422 (lihat ClientErrorBody). */
const clientErrorRoute = {
  detail: {
    tags: ['Telemetri'],
    summary: 'Laporkan error dari frontend (butuh login)',
    description:
      'Pengumpul error frontend (§2.1.5). BUTUH login: cookie sesi __Host-sid ATAU Bearer spnj_… ' +
      '(derive auth — tanpa auth valid -> 401; cookie/Bearer palsu -> 401, bukan 202). ' +
      'Rate limit 10/menit/IP — IP dibaca dari cf-connecting-ip dulu (backend ada di belakang ' +
      'Cloudflare Tunnel; x-real-ip lalu x-forwarded-for sebagai fallback — header ini hanya ' +
      'tepercaya karena satu-satunya ingress adalah Cloudflare -> Caddy -> backend). ' +
      'Laporan HANYA di-log (warn, modul frontend) — tidak disimpan ke DB. `message` wajib diisi ' +
      '(kosong/absen -> 422). Field di luar skema dibuang; pola secret (`spnj_…`, token, cookie) ' +
      'di-redact; query string di `url` dibuang sebelum di-log.',
  },
  body: ClientErrorBody,
  response: {
    202: ClientErrorAccepted,
    401: ErrorResponse,
    422: ErrorResponse,
    429: ErrorResponse,
  },
}

export interface TelemetryPluginOptions {
  log?: Logger
  /**
   * Plugin auth (core/auth.ts) — bila diberikan, POST /telemetry/client-error
   * dipasangi derive `auth` (cookie sesi __Host-sid ATAU Bearer spnj_…,
   * divalidasi ke DB — cookie/Bearer palsu -> 401). app.ts WAJIB
   * meneruskannya. Sengaja diinjeksikan lewat opsi (bukan import statis):
   * logger.ts dipakai test unit tanpa env (env.ts fail-fast bila
   * DATABASE_URL hilang) — import statis core/auth.ts akan menarik
   * core/db -> env dan merusak test itu. Type-only import di atas menjaga
   * typecheck tanpa dependensi runtime.
   * Tanpa `auth` (hanya harness test standalone observability.test.ts):
   * route terdaftar tanpa derive — JANGAN pakai jalur ini di app nyata.
   */
  auth?: typeof authPluginType
}

/**
 * Plugin route POST /api/v1/telemetry/client-error (§2.1.5) — pengumpul
 * error frontend. DIPISAH dari observabilityPlugin (temuan putaran 3 #1,
 * lanjutan): route yang hidup di observabilityPlugin (`.use()` PALING
 * AWAL di app.ts, SEBELUM `.onError` global) TIDAK mendapat onError
 * global — error yang dilempar derive (Bearer palsu -> AppError 401)
 * maupun ValidationError skema body (400) jatuh ke handler error
 * DEFAULT Elysia (teks polos / RFC 9457 + echo body, tanpa envelope
 * §1.4 dan tanpa request_id) — dibuktikan probe putaran 3 (P1/P3 vs
 * P2/P4). Plugin ini HARUS `.use()` di app.ts SETELAH `.onError`
 * global (seperti semua modul) supaya rantai onError plugin (metrik +
 * log) lalu onError global (envelope §1.4) keduanya jalan.
 */
export function telemetryPlugin(opts: TelemetryPluginOptions = {}) {
  const log = opts.log ?? logger
  const authPlugin = opts.auth

  /**
   * Handler POST /api/v1/telemetry/client-error — dipakai DUA cabang di
   * bawah (dengan / tanpa derive auth). Tipe konteks sengaja longgar
   * (index signature): handler ini harus bisa dipasang pada instance
   * dengan derive auth (ctx membawa `user`) maupun tanpa derive — tipe
   * longgar adalah supertype kedua konteks itu, jadi typecheck lolos di
   * kedua cabang tanpa cast.
   */
  const handleClientError = async (ctx: {
    request: Request
    set: { status?: number | string; headers: Record<string, string | number | string[]> }
    body: unknown
    user?: { id?: string }
    [key: string]: unknown
  }) => {
    const { request, set, body } = ctx
    const requestId = getRequestId(request) ?? 'req_unknown'
    const ip = clientIpOf(request)
    if (!checkClientErrorRateLimit(ip)) {
      set.status = 429
      set.headers['retry-after'] = '60'
      // 422/429 membawa request_id top-level seperti envelope lain (§2.3.2).
      return {
        error: { code: 'RATE_LIMITED', message: 'Terlalu banyak laporan, coba lagi nanti' },
        request_id: requestId,
      }
    }
    // Elysia sudah mem-parse body sesuai content-type (body di konteks);
    // request.json() hanya fallback bila body belum ter-parse — JANGAN
    // membaca body dua kali tanpa fallback (stream hanya bisa dibaca sekali).
    const rawBody: unknown = body !== undefined ? body : await request.json().catch(() => null)
    const parsed = parseClientErrorPayload(rawBody)
    if (!parsed) {
      set.status = 422
      return {
        error: { code: 'VALIDATION_ERROR', message: 'Laporan error tidak valid' },
        request_id: requestId,
      }
    }
    const finalRequestId = parsed.requestId ?? requestId
    // Isi laporan DICATAT (temuan putaran 3 #2 — sebelumnya DIBUANG: baris
    // log hanya memakai parsed.requestId sehingga endpoint tidak berfungsi
    // sebagai alat diagnostik). Semua nilai sudah di-scrub + dipotong di
    // parseClientErrorPayload (pola secret di-redact, URL tanpa query).
    // Field `client_*` supaya tidak bentrok dengan field log standar
    // (`route` = pola route API ini, `stack` = stack server).
    log.warn('Error dari frontend', {
      request_id: finalRequestId,
      method: 'POST',
      route: '/api/v1/telemetry/client-error',
      status: 202,
      duration_ms: 0,
      module: 'frontend',
      error_name: 'ClientError',
      user_id: ctx.user?.id,
      client_message: parsed.message,
      client_stack: parsed.stack,
      client_route: parsed.route,
      client_url: parsed.url,
    })
    set.status = 202
    return { ok: true as const, request_id: finalRequestId }
  }

  // POST /api/v1/telemetry/client-error (§2.1.5) — pengumpul error frontend.
  // Rate limit ketat 10/menit/IP; tidak menerima isi form; tidak memblokir
  // bila gagal (frontend diam saja — ini pengamat, bukan fitur).
  // AUTH (temuan putaran 3 #1, prioritas utama): route ini BUKAN publik —
  // derive `auth` dipasang di grup ini (scoped ke grup, pola yang sama
  // seperti /api/v1/admin/metrics di core/health.ts) sehingga cookie sesi
  // / Bearer spnj_… PALSU -> 401 dari derive (sebelumnya pra-cek onRequest
  // app.ts hanya memeriksa KEBERADAAN header, jadi token palsu lolos 202).
  // Rate limit tetap di handler (bukan di derive) supaya banjir laporan
  // dari satu IP tetap ditahan walau auth-nya sah.
  if (authPlugin) {
    return new Elysia({ name: 'telemetry' })
      .group('/api/v1/telemetry', (group) =>
        group.use(authPlugin).post('/client-error', clientErrorRoute, handleClientError),
      )
      .as('plugin')
  }
  // Tanpa plugin auth — HANYA harness test standalone (observability.test.ts
  // menguji handler + rate limit tanpa DB). JANGAN pakai jalur ini di app
  // nyata: app.ts WAJIB meneruskan `auth` (test app-level di
  // core/telemetry.test.ts menegaskan cookie/Bearer palsu -> 401).
  return new Elysia({ name: 'telemetry' })
    .post('/api/v1/telemetry/client-error', clientErrorRoute, handleClientError)
    .as('plugin')
}

export function observabilityPlugin(opts: ObservabilityPluginOptions = {}) {
  const log = opts.log ?? logger
  const store: MetricsStore = opts.metricsStore ?? metrics
  const notifier: DiscordNotifier = opts.notifier ?? discord

  const base = new Elysia({ name: 'observability' })
    // onRequest: request_id + waktu mulai. JANGAN return error/auth dari sini
    // (bug Elysia #2037 — onRequest hanya untuk header/penanda ringan).
    // ID yang SUDAH dipasang pemanggil (app.ts onRequest memakai modul yang
    // sama) dipakai ulang — JANGAN buat ID kedua, kalau tidak log plugin
    // dan request_id di respons error jadi dua ID berbeda.
    .onRequest(({ request, set }) => {
      const requestId = getRequestId(request) ?? resolveRequestId(request)
      setRequestId(request, requestId)
      setRequestStartedAt(request, Date.now())
      set.headers[REQUEST_ID_HEADER] = requestId
    })
    // onAfterHandle: access log 1 baris/request (sukses) + catat metrik.
    .onAfterHandle((ctx) => {
      const c = ctx as unknown as CtxLike
      const { requestId, method, route, status, durationMs, userId, roleAktif } = requestContext(c)
      const module = moduleForRoute(route)
      store.record({ status, route, method, durationMs, requestId })
      markMetricsRecorded(c.request)
      log.info(`${method} ${route} ${status} ${durationMs}ms`, {
        request_id: requestId,
        method,
        route,
        status,
        duration_ms: durationMs,
        user_id: userId,
        role_aktif: roleAktif,
        module,
      })
    })
    // onError: log error + metrik + ring buffer + Discord (status >= 500 saja).
    // TIDAK mengembalikan respons — onError global app.ts yang membentuk
    // respons OpenAPI §1.4 (return undefined = teruskan ke handler berikutnya).
    .onError((ctx) => {
      const c = ctx as unknown as CtxLike & { error: unknown }
      const { requestId, method, route, durationMs, userId, roleAktif } = requestContext(c)
      const err = c.error
      const httpStatus = (err as { status?: unknown })?.status
      const errName = err instanceof Error ? err.name : 'Error'
      // Status HARUS sama dengan yang dikembalikan onError global app.ts
      // (kalau tidak, status_counts metrik mencatat 422 padahal respons
      // sebenarnya 400): AppError -> status-nya; ValidationError request
      // -> 400 (bukan .status 422 bawaan Elysia); sisanya .status / 500.
      const errType = (err as { type?: unknown })?.type
      const isRequestValidation = errName === 'ValidationError' && errType !== 'response'
      const status =
        err instanceof AppError
          ? err.status
          : isRequestValidation
            ? 400
            : typeof httpStatus === 'number'
              ? httpStatus
              : 500
      const errorCode =
        err instanceof AppError
          ? err.code
          : status === 404
            ? 'NOT_FOUND'
            : status === 400
              ? 'VALIDATION_ERROR'
              : 'INTERNAL_ERROR'
      const module = moduleForRoute(route)
      store.record({
        status, route, method, durationMs, requestId,
        errorCode, errorName: errName, msg: 'Permintaan gagal',
      })
      markMetricsRecorded(c.request)
      // Pesan 5xx ke log tetap generik + kode — stack hanya di log server,
      // TIDAK PERNAH di respons ke klien (P0-14).
      log.error('Permintaan gagal', {
        request_id: requestId,
        method,
        route,
        status,
        duration_ms: durationMs,
        user_id: userId,
        role_aktif: roleAktif,
        module,
        error_code: errorCode,
        error_name: errName,
        stack: err instanceof Error ? err.stack : undefined,
      })
      // Dedupe baris log error (temuan putaran 3 N7): onError global app.ts
      // JUGA menulis satu baris 'request failed' untuk error yang sama —
      // app.ts melewati barisnya bila penanda ini ada (dan tetap menulis
      // bila plugin ini entah bagaimana tidak jalan — fail-safe).
      ;(c.request as unknown as { _errorLogged?: boolean })._errorLogged = true
      if (status >= 500) {
        // Fire-and-forget: JANGAN await di jalur error (Discord lambat/mati
        // tidak boleh menahan respons). Dedup di dalam notifier.
        void notifier.notifyServerError({
          route, method, status, errorName: errName, errorCode, requestId,
        }).catch(() => {})
        if (store.shouldAlertErrorRate()) {
          const { ratePct, errors5m, requests5m } = store.errorRate5m()
          void notifier.notifyErrorRate({
            errorRatePct: ratePct, errors5m, requests5m,
            topRoute: `${method} ${route}`, lastRequestId: requestId,
          }).catch(() => {})
        }
      }
      return undefined
    })
    .as('plugin')

  return base
}

// Re-export agar pemakai plugin tidak perlu impor tiga file sekaligus.
export { generateRequestId, resolveRequestId, REQUEST_ID_HEADER }
export { metrics as metricsStore, getMetricsSnapshot } from './metrics'
export { discord as discordNotifier } from './discord'

// --- API scaffold lama (dipertahankan — dipakai app.ts, health.ts,
// core/auth/index.ts, academic/service.ts) ---------------------------------
// `log()` mendelegasikan ke logger default di atas (level gating + scrub
// berlaku; semua level ditulis ke stdout sebagai JSON Lines — beda dengan
// scaffold lama yang menulis error ke stderr via console.error).

/** Fungsi log satu baris (scaffold API): log(level, msg, meta). */
export function log(level: LogLevel, msg: string, meta: LogFields = {}): void {
  logger.log(level, msg, meta)
}

/** Ring buffer 50 error terakhir (observabilitas — tanpa Sentry).
 * Diisi oleh app.ts onError via recordError(); dibaca /status (health.ts).
 * Terpisah dari metrik in-memory (metrics.ts) yang dipakai /admin/metrics. */
export const lastErrors: Array<{ ts: string; path: string; code: string; message: string }> = []

export function recordError(path: string, code: string, message: string): void {
  lastErrors.push({ ts: new Date().toISOString(), path, code, message: message.slice(0, 200) })
  if (lastErrors.length > 50) lastErrors.shift()
}
