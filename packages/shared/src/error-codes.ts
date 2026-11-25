// SuperPNJ — packages/shared/src/error-codes.ts
// Kode error TERTUTUP OpenAPI §1.4 (tabel kode, 11 kode) — tidak ada kode bebas.
// Panduan §4.2 mengulang daftar yang sama. Bila backend butuh kode baru,
// itu perubahan kontrak OpenAPI dulu, baru ditambah di sini.
//
// KONFLIK YANG DIPERBAIKI di file ini (jangan dikembalikan tanpa keputusan Lead):
// - 'UNAUTHENTICATED' → 'UNAUTHORIZED' (401, OpenAPI §1.4; skill generik juga
//   memakai Unauthorized). 'UNAUTHENTICATED' tidak ada di dokumen mana pun.
// - DIHAPUS karena tidak ada di daftar tertutup §1.4: 'ROLE_NOT_GRANTED',
//   'ROOM_CONFLICT', 'TOO_MANY_ATTEMPTS', 'INVALID_CREDENTIALS',
//   'UNSUPPORTED_FILE_TYPE'. Pemetaan yang benar:
//     ROLE_NOT_GRANTED  → FORBIDDEN (403; peran aktif tidak berhak)
//     ROOM_CONFLICT     → CONFLICT_DETECTED (409 + alternatives[])
//     TOO_MANY_ATTEMPTS → RATE_LIMITED (429 + header Retry-After)
//     INVALID_CREDENTIALS → UNAUTHORIZED (401; kredensial salah = token/API key salah)
//     UNSUPPORTED_FILE_TYPE → VALIDATION_ERROR (details[] menyebut field-nya;
//       status HTTP tetap 415 untuk tipe file yang ditolak — smoke test
//       keamanan mengharapkan 415; daftar §1.4 tidak punya kode 415)
// - DITAMBAH (ada di §1.4, belum ada di file lama): 'QUOTA_FULL' (409),
//   'DUPLICATE' (409), 'INVALID_TRANSITION' (422), 'RATE_LIMITED' (429),
//   'UPSTREAM_UNAVAILABLE' (503).
// - apps/backend/src/errors.ts masih menduplikasi daftar LAMA (di luar scope
//   packages/shared) — backend WAJIB mengimpor ErrorCode dari sini agar tidak drift.
//   Lihat laporan ke koordinator.
//
// BENTUK RESPONS (OpenAPI §1.4 + observabilitas §2.3.2):
//   Sukses: { data, meta? }            — meta.request_id (opsional, lihat types.ts)
//   Error:  { error: { code, message, details?, alternatives? }, request_id }
//   request_id: observabilitas §2.3.2 menaruhnya SEBAGAI SAUDARA error (top-level),
//   BUKAN di dalam error. Rekonsiliasi 25 Nov 2026 menyeragamkan penempatan
//   ini di backend (app.ts onError + errors.ts toBody) dan frontend
//   (api/client.ts) — penempatan lama (request_id di dalam `error`) sudah
//   dihapus dari semua sisi. Frasa "{error_code, message, request_id}" di
//   brief tugas dibaca sebagai singkatan bentuk di atas, bukan bentuk flat
//   literal.

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT_DETECTED',
  'QUOTA_FULL',
  'DUPLICATE',
  'INVALID_TRANSITION',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'UPSTREAM_UNAVAILABLE',
] as const
export type ErrorCode = (typeof ERROR_CODES)[number]

/** HTTP status kanonik per kode (OpenAPI §1.4). Satu kode = satu status. */
export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT_DETECTED: 409,
  QUOTA_FULL: 409,
  DUPLICATE: 409,
  INVALID_TRANSITION: 422,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  UPSTREAM_UNAVAILABLE: 503,
}

/** Satu butir details[] (OpenAPI §1.4, contoh CONFLICT_DETECTED). */
export interface ErrorDetail {
  field: string
  issue: string
  conflicting_with?: { type: string; id: string; label: string }
}

/** Satu slot alternatif kosong (OpenAPI §1.4 — wajib diisi bila ada, untuk 409 bentrok). */
export interface ConflictAlternative {
  tanggal: string
  jam_mulai: string
  jam_selesai: string
}

export interface ApiErrorBody {
  error: {
    code: ErrorCode
    message: string
    /** Field yang salah — wajib diisi untuk VALIDATION_ERROR / INVALID_TRANSITION. */
    details?: ErrorDetail[]
    /** Slot kosong terdekat — untuk CONFLICT_DETECTED bila ada. */
    alternatives?: ConflictAlternative[]
  }
  /** Kanonik observabilitas §2.3.2 — saudara error, bukan isi error. WAJIB. */
  request_id: string
}

export function isApiErrorBody(x: unknown): x is ApiErrorBody {
  return (
    typeof x === 'object' &&
    x !== null &&
    'error' in x &&
    typeof (x as { error: unknown }).error === 'object' &&
    (x as { error: unknown }).error !== null &&
    typeof (x as { error: { code?: unknown } }).error.code === 'string' &&
    typeof (x as { error: { message?: unknown } }).error.message === 'string'
  )
}
