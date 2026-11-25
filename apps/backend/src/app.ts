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
import { bumpMetrics } from './core/health'
import { health } from './core/health'
import { auditLog } from './core/audit'
import { seedAdmin } from './core/seed'
import { academicModule } from './modules/academic'
import { facilityModule } from './modules/facility'
import { complaintModule } from './modules/complaint'
import { organizationModule } from './modules/organization'
import { eventModule } from './modules/event'
import { AppError } from './errors'

export const app = new Elysia()
  // --- onRequest: request-id + CSRF Origin check (D-2) ---
  // JANGAN return error/auth dari onRequest (bug #2037 -> 500). Auth ada di
  // derive / onBeforeHandle / macro. Di sini hanya header/validasi ringan.
  .onRequest(({ request, set }) => {
    const reqId = `req_${crypto.randomUUID().slice(0, 12)}`
    set.headers['x-request-id'] = reqId
    // CSRF: Origin harus ada di allowlist (bila APP_ORIGIN diisi).
    const origin = request.headers.get('origin')
    if (env.appOrigin && origin && origin !== env.appOrigin) {
      // Jangan blokir di sini (bug #2037) — tandai saja, dicek di derive auth.
      set.headers['x-origin-untrusted'] = '1'
    }
    // CORS hand-rolled (S-1, spike E-04: @elysia/cors@rc TIDAK terkonfirmasi
    // ada — Claude; hand-rolled di sini). Hanya origin di allowlist yang
    // mendapat Access-Control-Allow-Origin (echo persis, JANGAN '*' —
    // cookie __Host-sid dipakai). x-api-key SENGAJA tidak ada di
    // Allow-Headers (D-4: seed-reset tidak boleh terekspos CORS).
    // Header ini dipasang untuk SEMUA respons (dibutuhkan juga oleh
    // request credentialed biasa, bukan hanya preflight).
    const allowedOrigins = [env.appOrigin, env.frontendOrigin].filter(Boolean)
    if (origin && allowedOrigins.includes(origin)) {
      set.headers['access-control-allow-origin'] = origin
      set.headers['access-control-allow-credentials'] = 'true'
      set.headers['vary'] = 'Origin'
    }
    ;(request as unknown as { _reqId: string })._reqId = reqId
  })
  // --- Preflight CORS global: OPTIONS apa pun -> 204 ---
  // Didaftarkan SEBELUM modul agar preflight tidak jatuh ke 404 onError.
  // Header Allow-Origin dipasang onRequest di atas (bila Origin di allowlist);
  // tanpa Allow-Origin, browser memblokir sendiri — aman. JANGAN return
  // error/auth dari onRequest (bug #2037); route OPTIONS inilah tempatnya.
  .options('/*', ({ set }) => {
    set.status = 204
    set.headers['access-control-allow-methods'] = 'GET, POST, PATCH, DELETE, OPTIONS'
    set.headers['access-control-allow-headers'] = 'Content-Type, Authorization, X-Request-Id'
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
    set.headers['x-request-id'] = reqId
    set.status = status
    bumpMetrics(status)
    recordError(new URL(request.url).pathname, errCode, message)
    log('error', 'request failed', { request_id: reqId, status, error_code: errCode, route: new URL(request.url).pathname })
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
  .use(openapi({ path: '/openapi' }))
  .use(health)
  .use(auditLog) // S02 — GET /api/v1/audit-log (Super Admin + Admin Jurusan)
  // Seed-reset SENGAJA tidak .use(auth) — lihat core/seed.ts (SEC-09).
  .use(seedAdmin)
  .use(academicModule)
  .use(facilityModule)
  .use(complaintModule)
  .use(organizationModule)
  .use(eventModule)

export type App = typeof app
