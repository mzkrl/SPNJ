// SuperPNJ — src/core/auth/index.ts — plugin route auth (C01, C02, C04, C05).
// Elysia 2 SAJA: on* hooks, derive, 'plugin', urutan (path, hook, handler).
// OpenAPI C03 (refresh) SENGAJA TIDAK ADA — D-9: session stateful cookie
// tidak butuh refresh token; rotasi token_hash saja.
//
// ✅ DITUTUP rekonsiliasi 25 Nov 2026: writeAudit() di core/audit.ts kini
//    INSERT ke kolom audit_log kanonik persis (aktor_id, aksi, entitas,
//    entitas_id, modul, sebelum, sesudah, ip_address, user_agent). Audit di
//    bawah ini TETAP best-effort (try/catch + log warn) dan TIDAK di dalam
//    transaksi yang sama dengan mutasi login — alasannya: audit yang gagal
//    tidak boleh membatalkan login itu sendiri (login adalah gerbang masuk;
//    audit login yang hilang lebih baik daripada login yang gagal).
//    LOGIN_SUCCESS / LOGIN_FAILED / ROLE_SWITCHED tetap dipanggil lewat
//    interface core/audit.ts (panduan §2e).
// ✅ DITUTUP putaran 5 Fase 2 (migrasi 014): aktor_id/entitas_id kini
//    NULLABLE + tanpa FK, jadi LOGIN_FAILED email-tak-dikenal (aktor NULL)
//    bisa ditulis. Sebelumnya keduanya NOT NULL + FK (D5) dan sink audit
//    ini memanggil writeAudit dengan pool (bukan transaksi) — dua hal itu
//    bersama-sama membuat event auth tidak pernah sampai ke audit_log.
//
// Cookie: __Host-sid — HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=86400,
// host-only di api.<domain> (JANGAN set atribut Domain — prefix __Host-
// melarangnya). Secure SELALU true: TLS diterminasi Caddy di depan backend;
// bila TLS belum jalan, jangan bagikan link demo publik (P0-13).
// CSRF: SameSite=Lax saja tidak cukup — POST di plugin ini dicek Origin vs
// allowlist APP_ORIGIN di onBeforeHandle (D-2). Bila APP_ORIGIN kosong,
// cek dilewati (mode dev).
//
// Derive session: SCOPE `plugin` di dalam grup terlindung (bukan `global`):
// derive global akan menjalankan query session di SEMUA route aplikasi
// (termasuk /health dan seed-reset) dan berisiko short-circuit 401 di route
// publik. Di dalam plugin ini derive berlaku untuk semua route terlindung.
// (rc.4: `.derive({ as: 'scoped' })` deprecated — scope dilewat sebagai
// argumen pertama, dan 'scoped' kini bernama 'plugin'.)

import { Elysia } from 'elysia'
import { env } from '../../env'
import { AppError } from '../../errors'
import { log } from '../logger'
import { metrics } from '../metrics'
import { getSql } from '../db'
import { writeAudit } from '../audit'
import { LoginBody, SwitchRoleBody } from '../auth'
import { pgStore } from './session'
import { SESSION_MAX_AGE_SECONDS, login, logout, me, resolveSession, switchRole } from './service'
import { createLoginIpLimiter } from '../../lib/rate-limit'
import { rateLimitedResponseBody } from '../../lib/error-responses'
import { takeWriteSlot } from '../../lib/write-throttle'
import type { AuditSink, AuthStore, Role } from './types'
import {
  ErrorResponse,
  LoginResponse,
  LogoutResponse,
  MeResponse,
  SwitchRoleResponse,
} from '../../lib/response-schemas'

/** Sink audit produksi — lewat core/audit.ts (satu-satunya penulis audit_log).
 *  Best-effort: kegagalan dicatat ke log, tidak dilempar ke pemanggil.
 *  Putaran 5 — sink ini DULU memanggil writeAudit(getSql(), …) dengan pool,
 *  sehingga assertTransaction di core/audit.ts SELALU melempar dan event
 *  LOGIN_SUCCESS / LOGIN_FAILED / ROLE_SWITCHED tidak pernah sampai ke
 *  audit_log (hanya jadi log warn "audit write failed (auth)"). Kini sink
 *  membuka transaksinya SENDIRI (sql.begin) — audit login tetap best-effort
 *  (gagal audit tidak membatalkan login), tapi sukses audit kini sungguhan
 *  tertulis. Bukan di transaksi yang sama dengan mutasi login: login adalah
 *  gerbang masuk; audit login yang hilang lebih baik daripada login gagal. */
export const pgAuditSink: AuditSink = {
  async write(action, entry) {
    try {
      await getSql().begin(async (tx) => {
        await writeAudit(tx as never, {
          actorId: entry.actorId,
          actorName: entry.actorName,
          actorRole: entry.actorRole,
          action,
          entityType: 'auth',
          entityId: entry.entityId,
          ip: entry.ip,
        })
      })
    } catch (err) {
      // Putaran 7 (LOW #3): warn membawa actorId (bila diketahui) + counter
      // audit_write_failed naik — sink inilah yang melihat kegagalan di
      // jalur produksi (ia menelan error, jadi pemanggil seperti
      // service.logout tidak melihatnya dan tidak double-count). Discord
      // hanya alert >=500: kegagalan audit dicek via metric/log ini.
      metrics.recordAuditWriteFailed()
      log('warn', 'audit write failed (auth)', {
        module: 'auth',
        route: 'audit',
        error_code: 'AUDIT_WRITE_FAILED',
        action,
        user_id: entry.actorId ?? undefined,
        message: err instanceof Error ? err.message : String(err),
      })
    }
  },
}

export interface AuthPluginOptions {
  store?: AuthStore
  audit?: AuditSink
  /** Allowlist Origin CSRF. Default: env.appOrigin. Kosong = cek dimatikan. */
  appOrigin?: string
}

/** IP klien di belakang Caddy: CF-Connecting-IP > X-Real-IP > X-Forwarded-For.
 *  Header dipercaya KARENA Cloudflare Tunnel satu-satunya ingress
 *  (verifikasi putaran 5, lihat lib/rate-limit.ts getClientIp: cloudflared
 *  me-route api.ajsb.tech -> localhost:3000; :3000 tidak terjangkau langsung
 *  dari internet). Jangan percaya header ini bila backend diekspos langsung. */
function clientIp(request: Request): string | null {
  const h = request.headers
  return (
    h.get('cf-connecting-ip') ??
    h.get('x-real-ip') ??
    h.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    null
  )
}

/** Device: User-Agent, dipotong 255 karakter (batas kolom sessions.device). */
function clientDevice(request: Request): string | null {
  const ua = request.headers.get('user-agent')
  return ua ? ua.slice(0, 255) : null
}

const SESSION_COOKIE = '__Host-sid'

export function createAuthPlugin(opts: AuthPluginOptions = {}) {
  const store = opts.store ?? pgStore
  const audit = opts.audit ?? pgAuditSink
  const appOrigin = opts.appOrigin ?? env.appOrigin

  return new Elysia({ name: 'auth-routes', prefix: '/api/v1/auth' })
    // Error mapping LOKAL (hanya untuk route plugin ini): Elysia default
    // memetakan ValidationError request -> 422, sedangkan kanonik SuperPNJ
    // (OpenAPI §1.4 + panduan §4.2) adalah VALIDATION_ERROR = 400. onError
    // global app.ts sudah memetakan ini, TAPI plugin ini juga dipakai
    // standalone di test (core/auth/auth.test.ts) tanpa onError global —
    // tanpa mapping lokal, login body tidak lengkap 422 di test standalone.
    // Error lain dikembalikan ke handler berikutnya (return undefined =
    // lanjut ke onError global bila dipasang di app).
    .onError(({ error, request, set }) => {
      const errName = (error as Error)?.name
      const errType = (error as { type?: unknown })?.type
      if (errName === 'ValidationError' && errType !== 'response') {
        const reqId = (request as unknown as { _reqId?: string })._reqId ?? 'req_unknown'
        set.status = 400
        set.headers['x-request-id'] = reqId
        return {
          error: {
            code: 'VALIDATION_ERROR',
            message: error instanceof Error ? error.message : 'Data tidak valid',
          },
          request_id: reqId,
        }
      }
      return undefined
    })
    // CSRF (D-2): tolak POST yang Origin-nya tidak ada di allowlist.
    .onBeforeHandle(({ request, status }) => {
      if (request.method !== 'POST' || !appOrigin) return
      const origin = request.headers.get('origin')
      if (origin && origin !== appOrigin) {
        const reqId = (request as unknown as { _reqId?: string })._reqId ?? 'req_unknown'
        return status(403, {
          error: { code: 'FORBIDDEN', message: 'Origin tidak diizinkan' },
          request_id: reqId,
        })
      }
    })
    // C01 — login (publik). Rotasi session + cookie __Host-sid.
    // Rate limit per-IP (A-04, 10/menit): limiter dipasang DI DALAM guard
    // grup login ini SAJA dengan scoping 'plugin' (lib/rate-limit.ts) —
    // `.use()` di level plugin/app membuat hook-nya bocor ke semua route
    // (insiden putaran 1). Lockout per-akun DB (5 gagal -> 15 menit) tetap
    // jalan di service login; limiter ini menahan credential-stuffing
    // lintas banyak akun dari satu IP.
    .guard({ schema: 'merge' }, (app) =>
      app.use(createLoginIpLimiter()).post(
        '/login',
        {
          detail: { tags: ['Autentikasi'], summary: 'Login (publik, cookie sesi)', security: [] },
          body: LoginBody,
          response: { 200: LoginResponse },
        },
        async ({ body, cookie, request, set }) => {
          try {
            const result = await login(store, audit, {
              email: body.email,
              password: body.password,
              ip: clientIp(request),
              device: clientDevice(request),
            })
            cookie[SESSION_COOKIE].set({
              value: result.token,
              httpOnly: true,
              secure: true,
              sameSite: 'lax',
              path: '/',
              maxAge: SESSION_MAX_AGE_SECONDS,
            })
            // Token TIDAK PERNAH dikembalikan di body (HttpOnly — D-2).
            return {
              user: result.user,
              role_aktif: result.activeRole,
              roles: result.roles,
            }
          } catch (err) {
            if (err instanceof AppError && err.status === 429) {
              set.headers['retry-after'] = '900' // lockout 15 menit (A-03)
            }
            throw err
          }
        },
      ),
    )
    // C02 — logout (A-06): cabut session di DB + bersihkan cookie.
    // Throttle (putaran 13): logout TIDAK punya user ter-resolve di titik
    // ini (token cookie belum di-resolve — resolve terjadi di dalam
    // service.logout), jadi kunci per-IP 100/menit (bukan per-user) —
    // pilihan yang didokumentasi: IP di sini tepercaya karena ingress
    // tunggal Cloudflare Tunnel (lihat clientIp di atas). Banjir logout
    // dari satu IP tetap mahal (revoke + audit best-effort per request).
    .post(
      '/logout',
      {
        detail: { tags: ['Autentikasi'], summary: 'Logout (cabut sesi)' },
        response: { 429: ErrorResponse, 200: LogoutResponse },
      },
      async ({ cookie, request, set, status }) => {
      const throttle = takeWriteSlot(clientIp(request) ?? 'unknown', 'auth-logout')
      if (!throttle.allowed) {
        set.headers['retry-after'] = String(throttle.retryAfterSec)
        return status(429, rateLimitedResponseBody(request, 'Terlalu banyak logout, coba lagi sebentar.'))
      }
      const token = cookie[SESSION_COOKIE]?.value as string | undefined
      await logout(store, audit, token, clientIp(request))
      cookie[SESSION_COOKIE].set({
        value: '',
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 0,
      })
      return { ok: true }
    })
    // --- Route terlindung: derive session dari cookie (scoped). ---
    // CATATAN (temuan putaran 3, observasi keamanan — KEPUTUSAN: biarkan
    // apa adanya): derive di grup ini HANYA membaca cookie sesi
    // `__Host-sid` (resolveSession) — Bearer spnj_… TIDAK BISA memanggil
    // GET /api/v1/auth/me (401) maupun POST /auth/switch-role. Itu
    // SENGAJA: /me + switch-role adalah introspeksi/manajemen SESI WEB
    // (sesi yang bisa diganti perannya), sementara API key sengaja TIDAK
    // bisa ganti peran (core/api-keys-auth.ts: peran key = users.role_aktif
    // saat ini, dan key tidak berlaku untuk switch-role). JANGAN ubah
    // permukaan auth ini H-1 — Bearer tetap berlaku di semua endpoint
    // bisnis lain lewat derive core/auth.ts.
    .group('', (app) =>
      app
        .derive('plugin', async ({ cookie }) => {
          const token = cookie[SESSION_COOKIE]?.value as string | undefined
          return { session: await resolveSession(store, token) }
        })
        // C04 — profil + peran aktif + daftar peran yang dimiliki.
        .get(
          '/me',
          {
            detail: {
              tags: ['Autentikasi'],
              summary: 'Profil saya + peran aktif',
              // Cookie-only SENGAJA (temuan putaran 4): /me + switch-role
              // adalah introspeksi/manajemen SESI WEB — Bearer spnj_… tidak
              // berlaku di sini (lihat catatan di atas grup ini).
              security: [{ cookieAuth: [] }],
            },
            response: { 200: MeResponse },
          },
          ({ session }) => me(session),
        )
        // C05 — ganti peran aktif (hanya ke peran yang dimiliki).
        .post(
          '/switch-role',
          {
            detail: {
              tags: ['Autentikasi'],
              summary: 'Ganti peran aktif',
              // Cookie-only SENGAJA — sama seperti /me di atas.
              security: [{ cookieAuth: [] }],
            },
            body: SwitchRoleBody,
            response: { 429: ErrorResponse, 200: SwitchRoleResponse },
          },
          async ({ body, request, session, set, status }) => {
            // Throttle tulis per-user (putaran 13): switch-role punya session
            // ter-resolve -> kunci per-user 100/menit (bukan per-IP seperti
            // logout — lihat catatan logout di atas).
            const throttle = takeWriteSlot(session.userId, 'auth-switch-role')
            if (!throttle.allowed) {
              set.headers['retry-after'] = String(throttle.retryAfterSec)
              return status(429, rateLimitedResponseBody(request, 'Terlalu banyak ganti peran, coba lagi sebentar.'))
            }
            const res = await switchRole(store, audit, session, body.role as Role, clientIp(request))
            return { role_aktif: res.activeRole, roles: res.roles }
          },
        ),
    )
    .as('plugin')
}

/** Instance default (store Postgres + audit core/audit.ts).
 *  Dipasang di app.ts: `.use(authRoutes)` — SETELAH onError global. */
export const authRoutes = createAuthPlugin()
