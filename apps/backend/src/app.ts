// SuperPNJ — apps/backend/src/app.ts — definisi aplikasi Elysia (TANPA .listen).
// Dipisah dari index.ts supaya test bisa memakai `app.handle()` tanpa membuka
// port (bun test). index.ts hanya: import app -> .listen(PORT).
// Urutan registrasi PENTING (Gemini): hanya onRequest yang tidak tergantung
// urutan — hook lain (onBeforeHandle, onError) HARUS didaftarkan SEBELUM
// .use(childModule), atau pakai scope { as: 'scoped' | 'global' }.
// Error: Elysia 2 default RFC 9457 `application/problem+json` — onError global
// di sini memetakan SEMUA error ke bentuk tunggal OpenAPI §1.4:
//   { error: { code, message, details? }, request_id }  (+ request_id di header).
// request_id adalah SAUDARA `error` (observabilitas §2.3.2), BUKAN di dalam
// `error` (rekonsiliasi 25 Nov 2026).

import { Elysia } from 'elysia'
import { openapi } from '@elysia/openapi'
import { env } from './env'
import { log, recordError } from './core/logger'
import {
  isMetricsRecorded,
  logger,
  markMetricsRecorded,
  metricsStore,
  normalizeRoutePattern,
  observabilityPlugin,
  telemetryPlugin,
  templatePath,
} from './core/logger'
import { REQUEST_ID_HEADER, generateRequestId, getRequestId, setRequestId } from './core/request-id'
import { bumpMetrics } from './core/health'
import { health } from './core/health'
import { auditLog } from './core/audit'
import { recordAccessLog, recordAccessLogDenied, resolveRoutePattern } from './core/access-log'
import { accessLogsModule } from './modules/access-logs'
import { graphqlModule } from './graphql'
import { seedAdmin } from './core/seed'
import { auth } from './core/auth'
import { authRoutes } from './core/auth/index'
import { notificationsPlugin } from './core/notifications'
import { calendarViewPlugin } from './core/calendar-view'
import { academicModule } from './modules/academic'
import { facilityModule } from './modules/facility'
import { complaintModule } from './modules/complaint'
import { organizationModule } from './modules/organization'
import { eventModule } from './modules/event'
import { libraryModule } from './modules/library'
import { academiaModule } from './modules/academia'
import { repositoryModule } from './modules/repository'
import { elearningModule } from './modules/elearning'
import { apiKeysModule } from './modules/api-keys'
import { suratModule } from './modules/surat'
import { beasiswaModule } from './modules/beasiswa'
import { dokumenModule } from './modules/dokumen'
import { AppError } from './errors'

/**
 * Header keamanan (temuan putaran 4, Fase 2): dipasang di SEMUA respons API
 * via `set.headers` di onRequest (+ eksplisit di respons 401 pra-cek dan
 * onError global, yang membangun Response-nya sendiri). Hanya header —
 * tidak mengubah body apa pun, dan tidak merusak unduhan file (nosniff
 * sudah dipakai di sana). CSP sengaja minimal (`frame-ancestors 'none'`,
 * setara X-Frame-Options: DENY): API ini JSON, bukan halaman HTML.
 */
const SECURITY_HEADERS: Record<string, string> = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "frame-ancestors 'none'",
}

/** Header CORS untuk satu Origin (bila di allowlist) — dipakai onRequest dan onParse. */
function corsHeaders(origin: string | null): Record<string, string> {
  const allowed = [env.appOrigin, env.frontendOrigin].filter(Boolean)
  if (!origin || !allowed.includes(origin)) return {}
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-credentials': 'true',
    // Putaran 16 (hunter CORS): tanpa Expose-Headers, browser TIDAK BISA
    // membaca header respons di luar daftar safelist CORS — `Retry-After`
    // (hitung mundur rate-limit Login.tsx) dan `X-Request-Id` (Kode
    // laporan) selalu null di `res.headers.get()`. Diekspos di sini supaya
    // berlaku untuk SEMUA respons (onRequest + 401 pra-cek + onError via
    // set.headers).
    'access-control-expose-headers': 'X-Request-Id, Retry-After',
    vary: 'Origin',
  }
}

/**
 * Route publik yang BOLEH diakses tanpa cookie session (default-deny P0-02).
 * HARUS sama dengan WHITELIST di src/test/default-deny.test.ts (4 eksak +
 * prefix /api/v1/verify/*) + dokumentasi publik + route yang SENGAJA 404
 * tanpa key (SEC-09 seed-reset, /status). Bila menambah route publik, ubah
 * KEDUA tempat dan jalankan default-deny.test.ts.
 */
const PUBLIC_ROUTES = new Set([
  'GET /api/v1/health',
  'GET /api/v1/health/ready',
  'POST /api/v1/auth/login',
  'GET /api/v1/status/summary',
  // Daftar event publik (landing page, tanpa login — lihat publicEventRoutes
  // di modules/event; default-deny.test.ts WHITELIST ikut diubah).
  'GET /api/v1/public/events',
])
const PUBLIC_PREFIXES = ['GET /api/v1/verify/', 'GET /openapi', 'GET /openapi/json']
const INTENTIONAL_404 = new Set(['POST /api/v1/admin/seed/reset', 'GET /api/v1/status'])

/**
 * Apakah (method, pathname) cocok dengan salah satu route yang terdaftar di
 * `app.routes`? Dipakai pra-cek auth di onRequest: route yang TIDAK DIKENAL
 * harus tetap 404 (bukan 401) — kalau tidak, app.test.ts "route tidak
 * dikenal -> 404" merah. Pola `:param` cocok dengan segmen apa pun;
 * trailing slash dinormalisasi (Elysia memperlakukan `/events` dan
 * `/events/` sama). Dipanggil saat request masuk (app sudah jadi), jadi
 * `app.routes` sudah lengkap.
 */
function isKnownRoute(method: string, pathname: string): boolean {
  const clean = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname
  const parts = clean.split('/').filter(Boolean)
  return app.routes.some((r) => {
    if (r.method !== method) return false
    const rParts = r.path.replace(/\/$/, '').split('/').filter(Boolean)
    if (rParts.length !== parts.length) return false
    return rParts.every((seg, i) => seg.startsWith(':') || seg === '*' || seg === parts[i])
  })
}

/** Status akhir respons di onAfterResponse. URUTAN: (1) `_finalStatus` yang
 *  dipasang inline di onRequest (satu-satunya return dari onRequest adalah
 *  401 pra-cek — probe JIT membuktikan `responseValue` DAN `set.status`
 *  keduanya kosong untuk return itu di rc.4, jadi status TIDAK BISA dibaca
 *  di sini); (2) Response mentah di responseValue; (3) set.status; (4) 200.
 *  Sama seperti recordAccessLog (core/access-log.ts) untuk (2)–(4). */
function finalResponseStatus(ctx: {
  request?: Request
  set?: { status?: unknown }
  responseValue?: unknown
}): number {
  const final = (ctx.request as unknown as { _finalStatus?: unknown } | undefined)?._finalStatus
  if (typeof final === 'number') return final
  if (ctx.responseValue instanceof Response) return ctx.responseValue.status
  return typeof ctx.set?.status === 'number' ? ctx.set.status : 200
}

/**
 * Catat request ke MetricsStore yang TIDAK sempat dicatat observabilityPlugin
 * (temuan putaran 2 #1): `return new Response(...)` dari onRequest (401
 * pra-cek auth) tidak melewati onAfterHandle/onError plugin, jadi tanpa ini
 * 401 itu hilang dari /admin/metrics. Request yang SUDAH dicatat plugin
 * (bertanda `_metricsRecorded`) dilewati — tepat satu catatan per request.
 * TIDAK PERNAH melempar — metrik tidak boleh memengaruhi request.
 * Catatan: onAfterResponse jalan asinkron setelah app.handle() resolve,
 * jadi catatan dari jalur ini bisa mendarat sepersekian detik setelah
 * respons — untuk asersi instan di test, pakai request lewat handler
 * (dicatat sinkron oleh plugin).
 */
function recordMetricsFallback(
  ctx: {
    request: Request
    set?: { status?: unknown }
    responseValue?: unknown
    route?: unknown
  },
  status: number,
): void {
  try {
    const req = ctx.request
    if (isMetricsRecorded(req)) return
    const extra = req as unknown as { _reqId?: unknown; _t0?: unknown }
    const pathname = new URL(req.url).pathname
    const route =
      typeof ctx.route === 'string' && ctx.route
        ? normalizeRoutePattern(ctx.route)
        : normalizeRoutePattern(resolveRoutePattern(app.routes, req.method, pathname))
    const startedAt = typeof extra._t0 === 'number' ? extra._t0 : Date.now()
    metricsStore.record({
      status,
      route,
      method: req.method,
      durationMs: Math.max(0, Date.now() - startedAt),
      requestId: typeof extra._reqId === 'string' ? extra._reqId : 'req_unknown',
    })
  } catch {
    // Ditelan sengaja: metrik tidak boleh memengaruhi request.
  }
}

export const app = new Elysia()
  // --- observabilityPlugin PALING AWAL (temuan putaran 2 #1) ---
  // HARUS sebelum .onRequest/.onError app sendiri: onError pertama yang
  // mengembalikan respons menghentikan rantai — plugin harus lebih dulu
  // supaya onError-nya sempat mencatat metrik error sebelum onError global
  // membentuk respons. Hook plugin berlaku untuk semua route modul yang
  // didaftarkan sesudah .use() ini (aturan kebocoran hook Elysia rc.4).
  // Plugin ini HANYA middleware (onRequest/onAfterHandle/onError) — route
  // POST /api/v1/telemetry/client-error TIDAK lagi di sini: route yang
  // hidup di plugin ini (`.use()` PALING AWAL, SEBELUM `.onError` global)
  // tidak mendapat onError global, sehingga error derive (Bearer palsu)
  // dan ValidationError skema body jatuh ke handler error DEFAULT Elysia
  // (teks polos / RFC 9457, tanpa envelope §1.4) — dibuktikan probe
  // putaran 3. Route itu hidup di telemetryPlugin (di-.use() SETELAH
  // `.onError` global, di bawah). Pra-cek onRequest di bawah tetap
  // mengembalikan 401 tanpa cookie/Bearer (konsisten dengan default-deny).
  .use(observabilityPlugin({ log: logger, metricsStore }))
  // --- onRequest: request-id + pra-cek auth ---
  // JANGAN return error/auth dari onRequest (bug #2037 -> 500) — yang
  // dilarang adalah `status()`/throw; mengembalikan `new Response(...)`
  // polos TERBUKTI jalan di rc.4 (probe 25 Nov 2026: 401 bersih, route lain
  // tetap 200). Pra-cek ini WAJIB di onRequest: Elysia memvalidasi skema
  // body/params SEBELUM derive/onBeforeHandle, sehingga POST/PATCH tanpa
  // token yang bodinya kosong/invalid mendapat 400, bukan 401 — dan onParse
  // TIDAK BISA mengembalikan respons (return-nya selalu jadi `c.body`,
  // dibuktikan dari jit.mjs rc.4 + probe valid-body -> 400). Di sini kami
  // hanya memeriksa KEBERADAAN cookie (tanpa query DB): bila tidak ada
  // cookie session pada route non-publik, kembalikan 401 langsung. Bila
  // cookie ADA, biarkan derive auth memvalidasinya (sesi tidak valid ->
  // 401 dari derive; sesi tidak valid + body invalid -> 400 — batasan yang
  // didokumentasi, bukan bug: session check penuh butuh DB dan tidak boleh
  // diduplikasi di dua tempat).
  .onRequest(({ request, set }) => {
    // SATU request-id untuk semua: pakai ID yang sudah dipasang
    // observabilityPlugin (onRequest-nya jalan lebih dulu) atau header
    // X-Request-Id kiriman klien — JANGAN buat ID kedua, kalau tidak log
    // plugin, header respons, dan request_id body error jadi berbeda.
    const reqId = getRequestId(request) ?? generateRequestId()
    setRequestId(request, reqId)
    // Kunci header SAMA dengan yang dipakai plugin (REQUEST_ID_HEADER) —
    // `set.headers` adalah objek polos: 'X-Request-Id' + 'x-request-id'
    // menjadi DUA entri dan klien membaca "req_x, req_x".
    set.headers[REQUEST_ID_HEADER] = reqId
    // CSRF: Origin dicatat, BUKAN ditegakkan di sini. Flag x-origin-untrusted
    // di bawah ini TIDAK PERNAH dibaca kode mana pun (audit 27 Nov 2026) —
    // satu-satunya cek Origin yang benar-benar jalan ada di plugin auth
    // (core/auth/index.ts, hanya POST /api/v1/auth/*). Endpoint lain
    // mengandalkan cookie SameSite=Lax + CORS allowlist. Cek Origin global
    // untuk semua non-GET ber-cookie masuk Phase 2.
    const origin = request.headers.get('origin')
    if (env.appOrigin && origin && origin !== env.appOrigin) {
      set.headers['x-origin-untrusted'] = '1'
    }
    // CORS hand-rolled (S-1, spike E-04: @elysia/cors@rc TIDAK terkonfirmasi
    // ada — Claude; hand-rolled di sini). Hanya origin di allowlist yang
    // mendapat Access-Control-Allow-Origin (echo persis, JANGAN '*' —
    // cookie __Host-sid dipakai). x-api-key SENGAJA tidak ada di
    // Allow-Headers (D-4: seed-reset tidak boleh terekspos CORS).
    // Header ini dipasang untuk SEMUA respons (dibutuhkan juga oleh
    // request credentialed biasa, bukan hanya preflight).
    Object.assign(set.headers, corsHeaders(origin))
    // Header keamanan (temuan putaran 4) — semua respons API.
    Object.assign(set.headers, SECURITY_HEADERS)
    ;(request as unknown as { _reqId: string })._reqId = reqId
    // Waktu mulai request — dipakai logger akses (duration_ms). Dipasang di
    // sini (bukan di derive) supaya 401 pra-cek di bawah juga punya durasi.
    ;(request as unknown as { _t0: number })._t0 = Date.now()
    // Pra-cek auth (default-deny P0-02) — lihat komentar blok di atas.
    // Hanya untuk route yang DIKENAL: route tak dikenal tetap 404.
    if (request.method !== 'OPTIONS') {
      const pathname = new URL(request.url).pathname
      const key = `${request.method} ${pathname}`
      const isPublic =
        PUBLIC_ROUTES.has(key) ||
        PUBLIC_PREFIXES.some((p) => key.startsWith(p)) ||
        INTENTIONAL_404.has(key) // SEC-09: handler-nya yang 404
      if (!isPublic && isKnownRoute(request.method, pathname)) {
        const cookieHeader = request.headers.get('cookie') ?? ''
        const hasSessionCookie = cookieHeader
          .split(';')
          .some((part) => part.trim().startsWith('__Host-sid='))
        // Wiring Fase 1 (API key): Bearer spnj_… juga lolos pra-cek — derive
        // core/auth.ts yang memverifikasi key-nya (cookie tetap didahulukan
        // bila keduanya ada; seed-reset tetap 404 tanpa key-nya sendiri).
        const hasApiKeyBearer = (request.headers.get('authorization') ?? '').startsWith('Bearer spnj_')
        if (!hasSessionCookie && !hasApiKeyBearer) {
          // Logging akses API (core/access-log.ts): 401 pra-cek ini dicatat
          // INLINE di sini (enqueue sinkron ke ring buffer — mikrodetik,
          // tanpa DB — jadi pra-cek ini tidak melambat) dan request ditandai
          // `_accessLogged` supaya onAfterResponse di bawah tidak mencatatnya
          // untuk kedua kalinya (di Elysia 2 rc.4, onAfterResponse TERNYATA
          // juga jalan untuk return dari onRequest — boot 28 Nov 2026
          // membuktikan 401 tercatat ganda sebelum dedupe ini ada).
          const pattern = resolveRoutePattern(app.routes, request.method, pathname)
          recordAccessLogDenied(request, 401, pattern)
          // Metrik INLINE (temuan putaran 2 #1/#2): return dari onRequest
          // TIDAK melewati onAfterHandle/onError plugin, DAN probe JIT
          // membuktikan onAfterResponse menerima `responseValue` +
          // `set.status` yang keduanya kosong untuk return itu — jadi
          // status 401 TIDAK BISA dibaca di onAfterResponse (tercatat 200
          // bila dipaksa dari sana). Catat 401 di sini (sinkron, murah)
          // + tandai `_metricsRecorded` (jaring pengaman onAfterResponse
          // melewatinya) + simpan `_finalStatus` supaya bumpMetrics di
          // onAfterResponse menghitung status yang benar.
          metricsStore.record({
            status: 401,
            route: normalizeRoutePattern(pattern),
            method: request.method,
            durationMs: Math.max(0, Date.now() - ((request as unknown as { _t0?: unknown })._t0 as number ?? Date.now())),
            requestId: reqId,
          })
          markMetricsRecorded(request)
          ;(request as unknown as { _finalStatus?: number })._finalStatus = 401
          return new Response(
            JSON.stringify({
              error: { code: 'UNAUTHORIZED', message: 'Belum login' },
              request_id: reqId,
            }),
            {
              status: 401,
              headers: {
                'content-type': 'application/json',
                'x-request-id': reqId,
                ...corsHeaders(origin),
                ...SECURITY_HEADERS,
              },
            },
          )
        }
      }
    }
  })
  // --- onAfterResponse: logging akses API (core/access-log.ts) ---
  // Jalan SETELAH respons terkirim (nol latensi untuk request) dan TERBUKTI
  // (boot app nyata, 28 Nov 2026) jalan untuk handler sukses, 401/403
  // dari derive auth, error dari onError global (404/500), DAN `return
  // new Response(...)` dari onRequest (401 pra-cek). Konteksnya membawa
  // `route` (pola route), `set.status` (status akhir), `responseValue`,
  // dan `user`/`activeRole` dari derive. Dedupe: request yang sudah dicatat
  // inline oleh recordAccessLogDenied (401 pra-cek) dilewati di
  // recordAccessLog — tepat satu baris per request. Hook didaftarkan DI SINI
  // (sebelum semua .use() modul) supaya berlaku untuk SEMUA route modul —
  // aturan yang sama seperti komentar urutan .use() di bawah. Enqueue-nya
  // sinkron ke ring buffer; tulis DB-nya batched + best-effort di
  // core/access-log.ts. `.onResponse` TIDAK ADA di rc.4 — jangan dipakai.
  .onAfterResponse((ctx) => {
    recordAccessLog(ctx as unknown as Parameters<typeof recordAccessLog>[0], app.routes)
    // Temuan putaran 2 #2: requestsTotal menghitung SEMUA respons (bukan
    // hanya error) — bump di sini, tepat sekali per respons, termasuk 401
    // pra-cek dan error dari onError global; onError TIDAK lagi memanggil
    // bumpMetrics (kalau tidak, error terhitung dua kali).
    const status = finalResponseStatus(
      ctx as { request?: Request; set?: { status?: unknown }; responseValue?: unknown },
    )
    bumpMetrics(status)
    // Temuan putaran 2 #1: request yang lolos dari plugin (return dari
    // onRequest — 401 pra-cek sudah dicatat INLINE di onRequest, jadi
    // jalur ini hanya jaring pengaman) dicatat ke MetricsStore di sini.
    recordMetricsFallback(
      ctx as {
        request: Request
        set?: { status?: unknown }
        responseValue?: unknown
        route?: unknown
      },
      status,
    )
  })
  // --- Preflight CORS global: OPTIONS apa pun -> 204 ---
  // Didaftarkan SEBELUM modul agar preflight tidak jatuh ke 404 onError.
  // Header Allow-Origin dipasang onRequest di atas (bila Origin di allowlist);
  // tanpa Allow-Origin, browser memblokir sendiri — aman. JANGAN return
  // error/auth dari onRequest (bug #2037); route OPTIONS inilah tempatnya.
  .options('/*', ({ set }) => {
    set.status = 204
    // Putaran 16 (hunter CORS): PUT ditambahkan — `api.put` terdefinisi di
    // frontend (client.ts) walau saat ini zero caller; tanpa PUT di sini,
    // pemakaian pertamanya akan gagal preflight di browser persis seperti
    // bug B05 (Idempotency-Key) kemarin.
    set.headers['access-control-allow-methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS'
    set.headers['access-control-allow-headers'] = 'Content-Type, Authorization, X-Request-Id, Idempotency-Key'
    set.headers['access-control-max-age'] = '86400'
    return ''
  })
  // --- onError GLOBAL: satu bentuk error untuk semua ---
  .onError(({ error, request, set }) => {
    const reqId = (request as unknown as { _reqId?: string })._reqId ?? 'req_unknown'
    // Elysia 2 rc.4: `code` TIDAK ADA di konteks onError (typecheck TS2339 bila
    // dipakai) — dan untuk route tak dikenal, error-nya `NotFound` dengan
    // properti .status = 404. Baca .status dari error HTTP Elysia dulu.
    const httpStatus = (error as { status?: unknown })?.status
    const errName = (error as Error)?.name
    // VALIDATION_ERROR = 400 (OpenAPI §1.4 + panduan §4.2 — rekonsiliasi
    // 25 Nov 2026; sebelumnya 422). Elysia ValidationError MEMBAWA
    // .status = 422|500 sendiri, jadi nama/type HARUS dicek SEBELUM
    // .status — kalau tidak, cabang ini tidak pernah tercapai.
    // Pengecualian: validasi RESPONSE (type 'response') adalah bug server
    // -> tetap 500, bukan 400.
    const errType = (error as { type?: unknown })?.type
    const isRequestValidation =
      errName === 'ValidationError' && errType !== 'response'
    const status =
      error instanceof AppError
        ? error.status
        : isRequestValidation
          ? 400
          : typeof httpStatus === 'number'
            ? httpStatus
            : 500
    const errCode =
      error instanceof AppError
        ? error.code
        : status === 404
          ? 'NOT_FOUND'
          : status === 400
            ? 'VALIDATION_ERROR'
            : 'INTERNAL_ERROR'
    // Pesan 5xx DISEMBUNYIKAN di production (jangan bocorkan stack ke client).
    const message =
      status >= 500 && env.nodeEnv === 'production'
        ? 'Terjadi kesalahan di server'
        : error instanceof Error
          ? error.message
          : 'Terjadi kesalahan'
    set.headers[REQUEST_ID_HEADER] = reqId
    Object.assign(set.headers, SECURITY_HEADERS)
    set.status = status
    // (bumpMetrics TIDAK di sini lagi — temuan putaran 2 #2: pindah ke
    // onAfterResponse supaya semua respons terhitung, tepat sekali.)
    // Path di-log dalam bentuk TEMPLATE (temuan putaran 3 #13): path mentah
    // bisa memuat PII (ID / token / nilai yang diketik user) — templatePath
    // mengubah segmen ID menjadi {id}. Berlaku untuk ring buffer lastErrors
    // (/status) maupun baris log di bawah.
    const templatedPath = templatePath(new URL(request.url).pathname)
    recordError(templatedPath, errCode, message)
    // Dedupe baris log error (temuan putaran 3 N7): onError plugin
    // observabilitas SUDAH menulis 'Permintaan gagal' (dengan stack +
    // error_name) untuk error ini dan menandai request `_errorLogged` —
    // baris 'request failed' di sini dilewati bila penanda itu ada (tepat
    // satu baris error per request gagal). Bila plugin tidak sempat jalan,
    // baris ini tetap ditulis (fail-safe).
    if ((request as unknown as { _errorLogged?: boolean })._errorLogged !== true) {
      log('error', 'request failed', { request_id: reqId, status, error_code: errCode, route: templatedPath })
    }
    // Bentuk error TUNGGAL OpenAPI §1.4 + observabilitas §2.3.2:
    // request_id adalah SAUDARA `error` (top-level), BUKAN di dalam `error`.
    // `details` DAN `alternatives` (bila AppError membawanya — 409
    // CONFLICT_DETECTED wajib menyertakan alternatives[]) diteruskan ke
    // dalam `error` (rekonsiliasi 25 Nov 2026).
    const details = error instanceof AppError ? error.details : undefined
    const alternatives =
      error instanceof AppError
        ? (error as AppError & { alternatives?: unknown }).alternatives
        : undefined
    return {
      error: {
        code: errCode,
        message,
        ...(details !== undefined ? { details } : {}),
        ...(alternatives !== undefined ? { alternatives } : {}),
      },
      request_id: reqId,
    }
  })
  // --- OpenAPI (Scalar UI /openapi, spec /openapi/json) — debug/docs ---
  // securitySchemes (wiring Fase 1, menutup temuan audit #17): cookie sesi
  // + Bearer spnj_… — dipakai `security:` di detail tiap route modul baru.
  // security GLOBAL (Fase 2, putaran 1): semua operasi butuh cookieAuth
  // ATAU bearerAuth, KECUALI route publik yang mendeklarasikan
  // `security: []` di detail-nya (health/ready/status/summary, login,
  // public events, verifikasi sertifikat, seed-reset, /status).
  .use(
    openapi({
      path: '/openapi',
      // Scalar (temuan walkthrough 28 Nov 2026 #19 — panel Authentication
      // menampilkan nilai cookie sesi plain text): server TIDAK PERNAH
      // menyuntikkan nilai kredensial — halaman /openapi hanya berisi
      // url/version/cdn/_integration, securitySchemes di spec tanpa
      // example/default, dan cookie __Host-sid HttpOnly sehingga JS tidak
      // bisa membacanya. Nilai yang tampil berasal dari Scalar sendiri:
      // kredensial yang pernah diketik di panel Try-it/Auth disimpan
      // Scalar ke localStorage browser pengunjung (kunci
      // `scalar-reference-auth`) dan dimuat lagi di kunjungan berikutnya
      // (bundle @scalar/api-reference: persistAuth default TRUE bila tidak
      // diset — `persistAuth ?? true` — dan load dijaga `if (persistAuth)`).
      // `persistAuth: false` mematikan simpan + muat itu: panel auth selalu
      // kosong saat halaman dibuka; Try-it yang sah tetap jalan (cookie sesi
      // + Bearer tetap dikirim per-request, auth tidak dilemahkan).
      // `version` di-pin (bukan `latest`) supaya CDN jsDelivr menyajikan
      // bundle yang sama dengan cache immutable — tanpa redirect `latest`
      // dan tanpa variansi versi antar-muat (blank putih sebelum render
      // didominasi unduh + parse bundle JS ±4,6 MB dari CDN; pin ini
      // mengurangi, bukan menghilangkan, blank itu — tidak ada opsi
      // konfigurasi plugin untuk loading state / self-host bundle).
      // `embedSpec: true` menyematkan spec JSON di HTML /openapi sehingga
      // Scalar tidak perlu satu fetch /openapi/json lagi sebelum render.
      scalar: {
        persistAuth: false,
        version: '1.85.0',
      },
      embedSpec: true,
      documentation: {
        info: {
          title: 'SuperPNJ API',
          version: '1.0.0',
          description: 'Satu Portal untuk Semua Urusan Kampus — API backend SuperPNJ (ElysiaJS 2).',
        },
        servers: [{ url: 'https://api.ajsb.tech' }],
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        components: {
          securitySchemes: {
            cookieAuth: { type: 'apiKey', in: 'cookie', name: '__Host-sid' },
            bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'spnj' },
          },
        },
      },
    }),
  )
  .use(health)
  // POST /api/v1/telemetry/client-error — pengumpul error frontend
  // (§2.1.5). DIPASANG DI SINI (SETELAH `.onError` global) dengan sengaja,
  // bukan di observabilityPlugin di atas (lihat komentar di sana): hanya
  // route yang didaftarkan setelah `.onError` yang mendapat envelope
  // §1.4 untuk error derive/validasi. Route BUKAN publik: derive `auth`
  // (cookie sesi / Bearer spnj_… divalidasi ke DB — token palsu -> 401,
  // temuan putaran 3 #1) + pra-cek onRequest (tanpa header -> 401).
  .use(telemetryPlugin({ log: logger, auth }))
  // URUTAN .use() DI SINI MENGIKAT — JANGAN diacak tanpa menjalankan
  // app.test.ts + default-deny.test.ts. Aturan kebocoran hook Elysia rc.4
  // (dibuktikan empiris 25 Nov 2026): hook plugin yang .use() LANGSUNG di
  // app (bukan di dalam modul) bergabung ke rantai hook parent dan berlaku
  // untuk route parent yang didaftarkan SETELAH .use() itu. Dua kebocoran
  // nyata: (a) derive auth auditLog bocor ke route seedAdmin -> seed-reset
  // 401 padahal harus 404 (SEC-09) — diatasi dengan bypass path di derive
  // core/auth.ts, BUKAN dengan memindah urutan; (b) MEMINDAH seedAdmin
  // SEBELUM auditLog membuat onBeforeHandle seed (404 tanpa key) bocor ke
  // route audit-log -> audit-log 404 padahal harus 401. Jadi urutan ini
  // dipertahankan, dan seed-reset dilindungi di derive. Modul (academic/
  // facility/complaint/organization/event) TIDAK terpengaruh kebocoran ini
  // karena route mereka hidup di dalam instance plugin sendiri.
  .use(auditLog) // S02 — GET /api/v1/audit-log (Super Admin + Admin Jurusan)
  // Seed-reset SENGAJA tidak .use(auth) — lihat core/seed.ts (SEC-09).
  .use(seedAdmin)
  .use(academicModule)
  .use(facilityModule)
  .use(complaintModule)
  .use(organizationModule)
  .use(eventModule)
  .use(libraryModule)
  .use(academiaModule)
  .use(repositoryModule)
  .use(elearningModule)
  // Wiring Fase 1 — modul baru (urut: apiKeys, surat, beasiswa, dokumen).
  .use(apiKeysModule)
  .use(suratModule)
  .use(beasiswaModule)
  .use(dokumenModule)
  // Auth routes (login/logout/me/switch-role) — DITEMUKAN HILANG saat
  // rekonsiliasi 25 Nov 2026: `authRoutes` tidak pernah .use() di app.ts
  // (komentar di core/auth/index.ts bilang "Dipasang di app.ts" — tidak
  // pernah terjadi), sehingga POST /api/v1/auth/login TIDAK ADA dan tidak
  // ada yang bisa login lewat API. Diletakkan PALING AKHIR: derive auth
  // dari plugin ini akan bocor ke route parent yang didaftarkan sesudahnya
  // (lihat komentar urutan .use() di atas) — di akhir tidak ada lagi route
  // parent sesudahnya, jadi tidak ada kebocoran. Login sendiri publik
  // (PUBLIC_ROUTES di atas) sehingga pra-cek onRequest melewatinya.
  .use(authRoutes)
  // Notifikasi (C09–C11: daftar / unread-count / read-all) — DITEMUKAN
  // HILANG 26 Nov 2026 (Sprint 1): baris `notifikasi` ditulis Core
  // (dispatchDomainEvent) tapi TIDAK ADA endpoint HTTP yang membacanya,
  // sehingga lonceng frontend tidak bisa memuat apa pun. Dipasang PALING
  // AKHIR dengan alasan yang sama seperti authRoutes (tanpa route parent
  // sesudahnya, derive auth plugin ini tidak bisa bocor ke mana-mana).
  .use(notificationsPlugin)
  // Kalender/dashboard/pencarian (C06–C08 + C12) — DITEMUKAN HILANG
  // 26 Nov 2026 (audit OpenAPI, Tugas B): `calendarViewPlugin` sudah
  // diimplementasi + dites mandiri (core/calendar-view.test.ts) tapi TIDAK
  // PERNAH .use() di sini — GET /api/v1/dashboard, /api/v1/calendar,
  // /api/v1/calendar/conflicts, /api/v1/search semuanya 404 padahal
  // Dashboard.tsx + academic/api.ts + facility/api.ts memanggilnya.
  // Dipasang PALING AKHIR dengan alasan yang sama seperti authRoutes /
  // notificationsPlugin (tanpa route parent sesudahnya, derive `auth`
  // plugin ini tidak bisa bocor ke mana-mana).
  .use(calendarViewPlugin)
  // Log akses API (AL01: GET /api/v1/admin/access-logs, read-only,
  // super_admin + admin_jurusan) — DITEMPATKAN PALING AKHIR dengan alasan
  // yang sama seperti authRoutes / notificationsPlugin / calendarViewPlugin
  // (tanpa route parent sesudahnya, derive auth plugin ini tidak bisa bocor
  // ke mana-mana). Hook logging onAfterResponse di atas (didaftarkan sebelum
  // semua .use()) tetap mencakup route modul ini.
  .use(accessLogsModule)
  // GraphQL v2 (Fase 3, 28 Nov 2026): POST /api/v2/graphql — auth cookie +
  // Bearer spnj_… yang sama seperti REST, RBAC yang sama per field, REST v1
  // tetap hidup berdampingan. Dipasang PALING AKHIR dengan alasan yang sama
  // seperti authRoutes / notificationsPlugin / calendarViewPlugin /
  // accessLogsModule (tanpa route parent sesudahnya, derive `auth` plugin
  // ini tidak bisa bocor ke mana-mana).
  .use(graphqlModule)

export type App = typeof app
