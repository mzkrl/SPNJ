// SuperPNJ — lib/error-responses.ts — pembangun respons error 403/404/409
// bentuk OpenAPI §1.4 + observabilitas §2.3.2.
//
// `request_id` adalah SAUDARA `error` (top-level), BUKAN di dalam `error` —
// Elysia men-strip field yang tidak dikenal di dalam `error`, jadi
// `request_id` yang ditaruh di dalam `error` hilang dari respons (temuan
// putaran 4). Semua helper di sini SELALU menyertakan `request_id`
// top-level dari request yang sama yang dipakai onRequest global di app.ts
// (`request._reqId`, dipasang observabilityPlugin + app.ts).
//
// Dipakai guard `onBeforeHandle` (403) dan handler `status(404/409)` yang
// mengembalikan error LANGSUNG via `status()` (tidak lewat throw/onError
// global — jadi mereka harus membangun envelope sendiri).

/** request_id yang sudah dipasang onRequest global di app.ts. */
export function requestIdOf(request: Request): string {
  return (request as unknown as { _reqId?: string })._reqId ?? 'req_unknown'
}

/** 403 FORBIDDEN — peran aktif tidak berhak (guard RBAC / guard peran modul). */
export function forbiddenResponse(request: Request, message: string) {
  return {
    error: { code: 'FORBIDDEN', message },
    request_id: requestIdOf(request),
  }
}

/** 404 NOT_FOUND — resource tidak ada (atau di luar lingkup — tidak dibedakan). */
export function notFoundResponse(request: Request, message: string) {
  return {
    error: { code: 'NOT_FOUND', message },
    request_id: requestIdOf(request),
  }
}

/** 409 CONFLICT_DETECTED — bentrok / operasi sedang berjalan. */
export function conflictResponse(request: Request, message: string) {
  return {
    error: { code: 'CONFLICT_DETECTED', message },
    request_id: requestIdOf(request),
  }
}

/** 429 RATE_LIMITED — melebihi batas (dipakai beforeHandle rate-limit). */
export function rateLimitedResponseBody(request: Request, message: string) {
  return {
    error: { code: 'RATE_LIMITED', message },
    request_id: requestIdOf(request),
  }
}
