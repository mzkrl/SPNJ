// SuperPNJ — api/client.ts — SATU wrapper untuk semua panggilan API.
// Pola panduan §4.3: wrapper mengekspos api.get/post/patch/... yang bentuknya
// SAMA baik diisi Eden Treaty (utama, BILA lolos spike E-07) maupun fetch biasa
// (cadangan — DEFAULT YANG JALAN saat ini). Bila Eden lolos spike, aktifkan
// lewat VITE_USE_EDEN=1 (lihat api/eden.ts) — TIDAK ADA file layar yang berubah.
// - Satu origin: VITE_API_URL (build-time, dari env Cloudflare Pages).
//   Nilai demo: https://api.<domain-demo> — PLACEHOLDER, JANGAN hardcode domain asli.
//   Dev lokal: http://localhost:3000.
// - Cookie session __Host-sid: credentials: 'include' SELALU (SameSite=Lax,
//   same-site app./api.). JANGAN PERNAH simpan token di localStorage.
// - 401 sesi mati (Fase 4): request() merevalidasi sesi SEKALI via
//   GET /api/v1/auth/me mentah; bila sesi hidup, request diulang sekali.
//   Bila sesi mati, AuthProvider diberitahu (onSessionExpired) supaya me=null
//   dan RequireAuth mengarahkan ke /login (dengan state.from) — halaman tidak
//   lagi menampilkan "Sesi tidak valid" + tombol "Coba lagi" yang mustahil
//   berhasil. 401 dari /auth/me, /auth/login, /auth/logout TIDAK memicu ini
//   (keadaan normal: belum login / password salah / logout sesi mati).
// - Error: SATU bentuk { error: { code, message, details?, alternatives? } }
//   (OpenAPI §1.4). request_id tampil di halaman error sebagai "Kode laporan" (tanpa prefiks req_, tanpa error_code mentah).
// - Setiap request mengirim X-Request-Id (korelasi log, observabilitas §2k);
//   server mengembalikan request_id-nya di header x-request-id + body
//   (top-level, saudara `error` — observabilitas §2.3.2).
// - DILARANG: fetch mentah yang tersebar di file layar (panduan §4.3).

import type { ApiErrorBody } from '@superpnj/shared'
import type { DataEnvelope, ListEnvelope } from './types'

export const API_URL =
  (import.meta.env.VITE_API_URL as string | undefined) || 'https://api.<domain-demo>'

// Fail-fast (putaran 14): build production TANPA VITE_API_URL — atau masih
// placeholder https://api.<domain-demo> — harus gagal keras saat boot, bukan
// diam-diam mengarah ke domain mati sehingga SEMUA fitur menampilkan pesan
// jaringan. Dev/test sengaja TIDAK throw (vitest mengimpor modul ini tanpa env).
if (import.meta.env.PROD && (!import.meta.env.VITE_API_URL || API_URL.includes('<domain-demo>'))) {
  throw new Error(
    '[SuperPNJ] VITE_API_URL belum diisi atau masih placeholder — isi env build dengan URL API asli (mis. https://api.ajsb.tech).',
  )
}

if (!import.meta.env.VITE_API_URL && import.meta.env.DEV) {
  console.warn(
    '[SuperPNJ] VITE_API_URL belum diisi — memakai placeholder https://api.<domain-demo>. ' +
      'Isi di .env (dev: http://localhost:3000) / Pages env vars.',
  )
}

export interface ErrorDetail {
  field?: string
  issue?: string
  [key: string]: unknown
}

export interface ConflictAlternative {
  tanggal?: string
  jam_mulai?: string
  jam_selesai?: string
  [key: string]: unknown
}

/** Error API yang sudah dinormalisasi — SATU bentuk untuk semua kegagalan HTTP. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly requestId: string,
    message: string,
    public readonly details?: ErrorDetail[],
    public readonly alternatives?: ConflictAlternative[],
    public readonly retryAfter?: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

function newRequestId(): string {
  try {
    return `req_${crypto.randomUUID().slice(0, 12)}`
  } catch {
    return `req_${Math.random().toString(36).slice(2, 10)}`
  }
}

/** Petakan body problem+json (RFC 9457, format default Elysia) ke kode kontrak. */
function fromProblemJson(body: Record<string, unknown>, status: number): { code: string; message: string } {
  const detail = typeof body.detail === 'string' ? body.detail : undefined
  const title = typeof body.title === 'string' ? body.title : undefined
  if (status === 404) return { code: 'NOT_FOUND', message: detail ?? title ?? 'Tidak ditemukan' }
  if (status === 422 || status === 400)
    return { code: 'VALIDATION_ERROR', message: detail ?? title ?? 'Data tidak valid' }
  if (status === 401) return { code: 'UNAUTHORIZED', message: detail ?? title ?? 'Belum login' }
  if (status === 403) return { code: 'FORBIDDEN', message: detail ?? title ?? 'Tidak punya izin' }
  return { code: 'INTERNAL_ERROR', message: detail ?? title ?? 'Terjadi kesalahan. Coba lagi nanti.' }
}

function parseErrorBody(body: unknown, status: number): {
  code: string
  message: string
  details?: ErrorDetail[]
  alternatives?: ConflictAlternative[]
} {
  if (body && typeof body === 'object') {
    const err = (body as ApiErrorBody).error
    if (err && typeof err.code === 'string') {
      return {
        code: err.code,
        message: err.message || 'Terjadi kesalahan',
        details: (err as { details?: ErrorDetail[] }).details,
        alternatives: (err as { alternatives?: ConflictAlternative[] }).alternatives,
      }
    }
    // Toleransi: format RFC 9457 application/problem+json (bila onError
    // backend belum memetakan — frontend tetap mem-parse SATU bentuk).
    if ('title' in body || 'detail' in body) {
      return fromProblemJson(body as Record<string, unknown>, status)
    }
  }
  return { code: 'INTERNAL_ERROR', message: 'Terjadi kesalahan. Coba lagi nanti.' }
}

/**
 * Pemberitahuan "sesi mati" untuk AuthProvider (Fase 4, perbaikan jalan buntu
 * "Sesi tidak valid" di /library). client.ts TIDAK mengimpor auth.tsx (akan
 * jadi impor sirkular) — AuthProvider yang berlangganan ke sini.
 */
export type SessionExpiredListener = () => void
const sessionExpiredListeners = new Set<SessionExpiredListener>()

export function onSessionExpired(listener: SessionExpiredListener): () => void {
  sessionExpiredListeners.add(listener)
  return () => {
    sessionExpiredListeners.delete(listener)
  }
}

function notifySessionExpired(): void {
  for (const listener of [...sessionExpiredListeners]) {
    try {
      listener()
    } catch {
      // Listener yang gagal tidak boleh memecahkan request yang sedang jalan.
    }
  }
}

/** Endpoint auth yang 401-nya TIDAK memicu revalidasi/notifikasi (keadaan normal). */
function isAuthEndpoint(path: string): boolean {
  return (
    path === '/api/v1/auth/me' || path === '/api/v1/auth/login' || path === '/api/v1/auth/logout'
  )
}

type RevalidationResult = 'alive' | 'dead' | 'unknown'
let sessionRevalidation: Promise<RevalidationResult> | null = null

/**
 * Revalidasi sesi SEKALI via GET /api/v1/auth/me mentah (bukan request() —
 * menghindari rekursi). 'alive' = sesi masih hidup; 'dead' = 401 (sesi
 * dicabut/kedaluwarsa, mis. login lain sebagai user yang sama — rotasi
 * single-session backend, by design); 'unknown' = jaringan mati / status
 * lain (keadaan sesi tak diketahui — jangan beri tahu). Panggilan bersamaan
 * berbagi satu promise revalidasi.
 */
async function revalidateSession(): Promise<RevalidationResult> {
  if (sessionRevalidation) return sessionRevalidation
  sessionRevalidation = (async (): Promise<RevalidationResult> => {
    try {
      const res = await fetch(`${API_URL}/api/v1/auth/me`, { credentials: 'include' })
      if (res.ok) return 'alive'
      if (res.status === 401) return 'dead'
      return 'unknown'
    } catch {
      return 'unknown'
    }
  })()
  const result = await sessionRevalidation
  sessionRevalidation = null
  return result
}

async function request<T>(path: string, init: RequestInit = {}, retried = false): Promise<T> {
  const clientRequestId = newRequestId()
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      // credentials 'include' SELALU — cookie __Host-sid harus terkirim.
      credentials: 'include',
      headers: {
        'X-Request-Id': clientRequestId,
        ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(init.headers ?? {}),
      },
    })
  } catch {
    // Gagal jaringan (backend mati / CORS / offline) — bukan respons HTTP.
    throw new ApiError(0, 'UPSTREAM_UNAVAILABLE', clientRequestId, 'Tidak bisa terhubung. Periksa koneksi internet Anda lalu coba lagi.')
  }

  const requestId =
    res.headers.get('x-request-id') ?? res.headers.get('X-Request-Id') ?? clientRequestId
  const retryAfterHeader = res.headers.get('retry-after')
  const retryAfter = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : undefined

  // 204 No Content — tidak ada body untuk di-parse.
  if (res.status === 204) return null as unknown as T

  const text = await res.text()
  const body: unknown = text ? tryParseJson(text) : null

  if (!res.ok) {
    const parsed = parseErrorBody(body, res.status)
    // request_id: utamakan dari body error (server, top-level — observabilitas
    // §2.3.2), lalu header, lalu milik client.
    const bodyRequestId =
      body && typeof body === 'object' && 'request_id' in body
        ? (body as ApiErrorBody).request_id
        : undefined
    const apiError = new ApiError(
      res.status,
      parsed.code,
      bodyRequestId ?? requestId,
      parsed.message,
      parsed.details,
      parsed.alternatives,
      Number.isNaN(retryAfter) ? undefined : retryAfter,
    )
    // 401 sesi mati (Fase 4): jangan langsung lempar — sesi mungkin hanya
    // sesaat (revalidasi hidup → ulangi request sekali), atau memang mati
    // (revalidasi 401 → beri tahu AuthProvider supaya me=null dan RequireAuth
    // mengarahkan ke /login, bukan halaman menampilkan "Sesi tidak valid" +
    // tombol "Coba lagi" yang mustahil berhasil karena cookie-nya sama).
    // 'unknown' (jaringan mati/status lain): jangan beri tahu — biarkan
    // halaman menampilkan error + retry seperti biasa.
    if (res.status === 401 && !retried && !isAuthEndpoint(path)) {
      const state = await revalidateSession()
      if (state === 'alive') return request<T>(path, init, true)
      if (state === 'dead') notifySessionExpired()
    }
    throw apiError
  }
  return body as T
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Buka amplop { data } — toleran bila backend mengembalikan resource langsung. */
export function unwrapData<T>(body: DataEnvelope<T> | T): T {
  if (body && typeof body === 'object' && 'data' in body) {
    return (body as DataEnvelope<T>).data
  }
  return body as T
}

/**
 * SATU-SATUNYA cara layar memanggil API. Semua method memakai cookie
 * (credentials: 'include') dan normalisasi error di atas.
 */
export const api = {
  get: <T>(path: string) => request<T>(path),
  /** GET + buka amplop { data } (dipakai untuk resource tunggal, mis. /auth/me). */
  getData: async <T>(path: string): Promise<T> => unwrapData<T>(await request<DataEnvelope<T> | T>(path)),
  /** GET daftar + buka amplop { data: [], meta } (dipakai untuk list terpaginasi). */
  getList: async <T>(path: string): Promise<{ items: T[]; meta?: ListEnvelope<T>['meta'] }> => {
    const body = await request<ListEnvelope<T> | T[]>(path)
    if (Array.isArray(body)) return { items: body }
    return { items: body.data, meta: body.meta }
  },
  post: <T>(path: string, data?: unknown) =>
    request<T>(path, { method: 'POST', body: data === undefined ? undefined : JSON.stringify(data) }),
  put: <T>(path: string, data: unknown) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(data) }),
  patch: <T>(path: string, data: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(data) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  /** Upload multipart (foto/bukti) — TANPA header Content-Type JSON (browser yang mengisi boundary). */
  upload: <T>(path: string, form: FormData) =>
    request<T>(path, { method: 'POST', body: form }),
}
