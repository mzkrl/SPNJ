// SuperPNJ — src/core/request-id.ts — correlation-id (observabilitas §2.3).
// SATU ID per request, mengalir frontend -> Elysia 2 -> Postgres/MinIO.
// - Frontend mengirim `X-Request-Id` -> backend MEMAKAINYA (bukan membuat baru).
// - Bila tidak ada -> backend membuat `req_` + 12 karakter heksadesimal acak
//   (cukup unik untuk demo, cukup pendek untuk dibaca pengguna di halaman error:
//   "Kode: req_9f3c2a…" — sebutkan kode ini bila melapor).
// - ID SELALU dikembalikan di respons (header X-Request-Id) dan ditulis di
//   SEMUA baris log request itu.
// - OpenTelemetry DITOLAK untuk MVP (panduan §2k butir 3 / D-10): monolith satu
//   proses tidak butuh distributed tracing; correlation-id sudah cukup.
// - TIDAK ADA data sensitif di sini: ID acak, bukan NIM/email/user.
//
// Penyimpanan per-request: WeakMap keyed by objek Request (identitas yang sama
// dipakai onRequest -> onAfterHandle/onError di Elysia) — tanpa mengubah
// Request dan tanpa bocor memori (entri hilang saat request di-GC).

export const REQUEST_ID_HEADER = 'X-Request-Id'

const ID_PATTERN = /^req_[A-Za-z0-9_-]{1,64}$/

/** Buat ID baru: `req_` + 12 karakter heksadesimal dari crypto.randomUUID(). */
export function generateRequestId(): string {
  const hex = crypto.randomUUID().replaceAll('-', '')
  return `req_${hex.slice(0, 12)}`
}

/** Apakah nilai ini ID yang valid (bentuk `req_…`, tanpa karakter aneh). */
export function isValidRequestId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value)
}

/**
 * Bersihkan ID kiriman klien: hanya [A-Za-z0-9_-], maks. 64 karakter.
 * Mengembalikan null bila setelah dibersihkan tidak ada yang tersisa.
 */
export function sanitizeRequestId(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const clean = value
    .trim()
    .replace(/^req_/, '')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 64)
  if (!clean) return null
  return `req_${clean}`
}

/**
 * Tentukan ID untuk satu request: pakai header X-Request-Id bila valid,
 * bila tidak ada / tidak valid -> buat baru. TIDAK PERNAH mengembalikan null.
 */
export function resolveRequestId(request: Request): string {
  const incoming = request.headers.get(REQUEST_ID_HEADER)
  if (incoming && isValidRequestId(incoming)) return incoming
  return generateRequestId()
}

// --- Penyimpanan per-request (WeakMap, tanpa mutasi objek Request) ---

const idsByRequest = new WeakMap<Request, string>()
const startedAtByRequest = new WeakMap<Request, number>()

export function setRequestId(request: Request, requestId: string): void {
  idsByRequest.set(request, requestId)
}

export function getRequestId(request: Request): string | undefined {
  return idsByRequest.get(request)
}

export function setRequestStartedAt(request: Request, startedAtMs: number): void {
  startedAtByRequest.set(request, startedAtMs)
}

export function getRequestStartedAt(request: Request): number | undefined {
  return startedAtByRequest.get(request)
}

/**
 * Teruskan ID ke Postgres sebagai komentar query (observabilitas §2.3.1
 * butir 4): `/* req_xxxx *\/ SELECT ...` — komentar diabaikan Postgres
 * (biaya nol), tetapi slow query log bisa dihubungkan ke request pemicunya.
 * ID sudah disanitasi, jadi aman disisipkan ke komentar.
 */
export function requestIdSqlComment(requestId: string): string {
  const safe = sanitizeRequestId(requestId) ?? 'req_unknown'
  return `/* ${safe} */`
}

/** Nilai metadata MinIO untuk objek upload (observabilitas §2.3.1 butir 5). */
export function requestIdMinioMetadata(requestId: string): Record<string, string> {
  return { 'x-request-id': sanitizeRequestId(requestId) ?? 'req_unknown' }
}
