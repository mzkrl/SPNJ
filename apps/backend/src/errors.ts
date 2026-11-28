// SuperPNJ — errors.ts — bentuk error TUNGGAL OpenAPI §1.4:
//   { error: { code, message, details?, alternatives? }, request_id }
// request_id adalah SAUDARA `error` (top-level), sesuai observabilitas
// §2.3.2 — BUKAN di dalam `error` (rekonsiliasi 25 Nov 2026).
// Elysia 2 default memakai RFC 9457 `application/problem+json` — JANGAN biarkan
// bentuk itu bocor ke frontend. onError global di app.ts memetakan semua
// error (termasuk ValidationError & NotFound Elysia) ke bentuk ini.
//
// Daftar kode error adalah DAFTAR TERTUTUP OpenAPI §1.4 (11 kode) dan
// diimpor dari @superpnj/shared — file ini TIDAK BOLEH menduplikasi daftar
// itu (rekonsiliasi 25 Nov 2026; duplikasi lama dihapus). Kode lama yang
// sudah dihapus: UNAUTHENTICATED → UNAUTHORIZED, ROLE_NOT_GRANTED →
// FORBIDDEN, ROOM_CONFLICT → CONFLICT_DETECTED, TOO_MANY_ATTEMPTS →
// RATE_LIMITED, INVALID_CREDENTIALS → UNAUTHORIZED, UNSUPPORTED_FILE_TYPE
// → VALIDATION_ERROR.
//
// CATATAN — VALIDATION_ERROR = 400 (OpenAPI §1.4 + panduan §4.2).
// onError di app.ts memetakan ValidationError Elysia ke 400 (rekonsiliasi
// 25 Nov 2026; sebelumnya 422 — lihat riwayat: pemetaan 422 adalah
// penyimpangan build paralel yang diluruskan ke dokumen kanonik).
// INVALID_TRANSITION tetap 422 — jangan samakan keduanya.
//
// CATATAN 415 — penolakan tipe file (magic bytes) memakai status HTTP 415
// (smoke test keamanan mengharapkan 415) dengan kode VALIDATION_ERROR,
// karena daftar tertutup §1.4 tidak punya kode 415. Status 415 + kode
// VALIDATION_ERROR adalah pengecualian yang didokumentasikan terhadap
// ERROR_HTTP_STATUS di @superpnj/shared (VALIDATION_ERROR = 400).
//
// Aturan 5xx (P0-14): pesan ke klien HARUS generik — tanpa stack, tanpa SQL,
// tanpa detail internal. AppError.toBody() mengganti pesan 5xx dengan pesan
// generik bila dipanggil dengan { production: true }. Detail asli hanya
// masuk log server (lihat core/logger.ts), dicari lewat request_id.

import type { ErrorCode } from '@superpnj/shared'

export type { ErrorCode }

export class AppError extends Error {
  public readonly details?: unknown

  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    details?: unknown,
  ) {
    super(message)
    this.name = 'AppError'
    this.details = details
  }

  /**
   * Bentuk respons OpenAPI §1.4 + observabilitas §2.3.2:
   * `{ error: { code, message, details? }, request_id }`.
   * Error 5xx -> pesan generik bila production.
   */
  toBody(requestId: string, opts: { production?: boolean } = {}) {
    const message =
      this.status >= 500 && opts.production ? 'Terjadi kesalahan di server' : this.message
    return {
      error: {
        code: this.code,
        message,
        ...(this.details !== undefined ? { details: this.details } : {}),
      },
      request_id: requestId,
    }
  }
}

export const isAppError = (e: unknown): e is AppError => e instanceof AppError

/** 400 — field wajib hilang / format salah. details[] menyebut field-nya. */
export class ValidationError extends AppError {
  constructor(message = 'Data tidak valid', details?: unknown) {
    super(400, 'VALIDATION_ERROR', message, details)
    this.name = 'ValidationError'
  }
}

/** 401 — token tidak ada / kedaluwarsa / API key salah. */
export class AuthError extends AppError {
  constructor(message = 'Belum login atau sesi tidak valid') {
    super(401, 'UNAUTHORIZED', message)
    this.name = 'AuthError'
  }
}

/** 403 — login sah, tapi peran aktif tidak berhak. */
export class ForbiddenError extends AppError {
  constructor(message = 'Tidak punya izin') {
    super(403, 'FORBIDDEN', message)
    this.name = 'ForbiddenError'
  }
}

/** 404 — resource tidak ada (atau di luar lingkup peran pemanggil — tidak dibedakan). */
export class NotFoundError extends AppError {
  constructor(what = 'Resource') {
    super(404, 'NOT_FOUND', `${what} tidak ditemukan`)
    this.name = 'NotFoundError'
  }
}

/** 409 — bentrok kalender / unik dilanggar. details boleh membawa alternatives[]. */
export class ConflictError extends AppError {
  constructor(message = 'Terjadi bentrok', details?: unknown) {
    super(409, 'CONFLICT_DETECTED', message, details)
    this.name = 'ConflictError'
  }
}

/** 429 — melebihi batas. Header Retry-After dipasang oleh middleware rate-limit. */
export class RateLimitError extends AppError {
  public readonly retryAfterSec?: number

  constructor(retryAfterSec?: number, message = 'Terlalu banyak percobaan, coba lagi nanti') {
    super(
      429,
      'RATE_LIMITED',
      message,
      retryAfterSec !== undefined ? { retry_after_sec: retryAfterSec } : undefined,
    )
    this.name = 'RateLimitError'
    this.retryAfterSec = retryAfterSec
  }
}

export const notFound = (what = 'Resource') => new NotFoundError(what)
export const forbidden = (perm?: string) =>
  new ForbiddenError(perm ? `Tidak punya izin: ${perm}` : 'Tidak punya izin')
export const roomConflict = () =>
  new AppError(409, 'CONFLICT_DETECTED', 'Ruangan sudah dipakai pada slot waktu tersebut')

/**
 * Map kode error Postgres -> AppError (bentuk OpenAPI §1.4).
 *
 * - 23P01 exclusion_violation (EXCLUDE USING gist) -> 409 CONFLICT_DETECTED.
 * - 23505 unique_violation -> 409 CONFLICT_DETECTED.
 * - 23502 not_null_violation -> 400 VALIDATION_ERROR.
 * - 23503 foreign_key_violation -> 400 VALIDATION_ERROR (rujukan tidak ada
 *   / baris masih dipakai — penyebab umum di jalur API adalah referensi
 *   yang dikirim klien tidak ada, sama seperti pemetaan spesifik
 *   mapMutationError di modules/academic/service.ts yang didahulukan atas
 *   pemetaan generik ini).
 * - 23514 check_violation -> 400 VALIDATION_ERROR.
 * - 22P02 invalid_text_representation (mis. UUID tidak valid) -> 400.
 * - 40P01 deadlock_detected -> 409 CONFLICT_DETECTED (slot sedang
 *   diperebutkan penulis lain; pemanggil yang butuh retry menanganinya
 *   sendiri sebelum memanggil ini — lihat reservations.ts).
 * - 55P03 lock_not_available -> 503 UPSTREAM_UNAVAILABLE (retryable,
 *   putaran 10 LOW-3): penantian lock menabrak lock_timeout — mis.
 *   registerForEvent menunggu FOR UPDATE, atau klaim Idempotency-Key
 *   yang kalah. BUKAN 500: tidak ada yang rusak, klien boleh mencoba
 *   lagi sebentar. (Sebelumnya jatuh ke fallback 500 generik.)
 * - 42P01 undefined_table / 42703 undefined_column -> 500 INTERNAL_ERROR
 *   GENERIK (bug server / migrasi hilang — pesan mentah Postgres TIDAK
 *   PERNAH diteruskan: bisa memuat nama tabel/kolom internal).
 *
 * Fallback (temuan putaran 3 B1): error APAPUN yang membawa kode SQLSTATE
 * Postgres (5 karakter `[0-9A-Z]{5}`) dan tidak terpetakan di atas -> 500
 * INTERNAL_ERROR generik, BUKAN error aslinya — pesan mentah Postgres
 * (nama constraint, detail kolom, nilai) tidak boleh bocor ke klien/log
 * respons. AppError lolos utuh; error TANPA kode PG (Error biasa,
 * TypeError, dsb.) diteruskan apa adanya (bukan error Postgres).
 */
export function mapPgError(e: unknown): unknown {
  if (e instanceof AppError) return e
  const code = (e as { code?: string })?.code
  if (typeof code !== 'string') return e
  switch (code) {
    case '23P01':
      return roomConflict()
    case '23505':
      return new ConflictError('Data duplikat — sudah ada data dengan nilai yang sama')
    case '23502':
      return new ValidationError('Field wajib tidak boleh kosong')
    case '23503':
      return new ValidationError('Data terkait tidak ditemukan atau masih dipakai')
    case '23514':
      return new ValidationError('Data melanggar aturan yang berlaku')
    case '22P02':
      return new ValidationError('Format tidak valid')
    case '40P01':
      return new ConflictError('Slot sedang diperebutkan — coba lagi')
    case '55P03':
      return new AppError(503, 'UPSTREAM_UNAVAILABLE', 'Slot sedang diperebutkan — coba lagi sebentar')
    case '42P01':
    case '42703':
      return new AppError(500, 'INTERNAL_ERROR', 'Terjadi kesalahan di server')
    default:
      // Kode SQLSTATE lain yang tidak dikenal: tetap jangan bocorkan pesan
      // mentah Postgres — 500 generik.
      return /^[0-9A-Z]{5}$/.test(code)
        ? new AppError(500, 'INTERNAL_ERROR', 'Terjadi kesalahan di server')
        : e
  }
}
