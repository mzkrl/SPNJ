// SuperPNJ — packages/shared/src/types.ts
// Tipe respons + pagination — SATU-SATUNYA bentuk yang dipakai dua sisi.
// Sumber kanonik: OpenAPI §1.4 (format respons) + §1.5 / P-API-06 (pagination).
//
// KONFLIK SKILL vs PANDUAN (panduan menang, sesuai instruksi tugas):
// - Skill api-design memakai { items, total, page, page_size, pages }.
//   OpenAPI §1.4 memakai { data: [...], meta: { page, per_page, total, total_pages } }.
//   Yang dipakai di sini: bentuk OpenAPI. Jangan memakai page_size/pages.
// - Skill memakai requestId camelCase di dalam error; kontrak memakai
//   request_id snake_case (lihat error-codes.ts untuk penempatan yang diputuskan).

/** ID korelasi satu request — format `req_<acak>`, mengalir via header X-Request-Id. */
export type RequestId = string

/** Default + batas pagination (OpenAPI P-API-06 / §1.5). */
export const DEFAULT_PER_PAGE = 20
export const MAX_PER_PAGE = 100

/** Meta daftar (OpenAPI §1.4). request_id di meta sukses: observabilitas §2.3.2. */
export interface PageMeta {
  page: number
  per_page: number
  total: number
  total_pages: number
  request_id?: RequestId
}

/** Sukses — satu objek: { data: {...} } (OpenAPI §1.4). */
export interface SingleResponse<T> {
  data: T
  meta?: { request_id?: RequestId }
}

/** Sukses — daftar: { data: [...], meta: { page, per_page, total, total_pages } }. */
export interface ListResponse<T> {
  data: T[]
  meta: PageMeta
}

/** Query pagination + sort yang diterima semua endpoint list (OpenAPI §1.5).
 *  per_page > 100 DIPOTONG jadi 100, bukan error. Filter tak dikenal diabaikan. */
export interface PaginationQuery {
  page?: number
  per_page?: number
  /** Nama field menaik, atau `-field` untuk menurun (mis. `-created_at`). */
  sort?: string
}

/** Potong per_page ke batas kanonik (default 20, maks 100). */
export function clampPerPage(perPage?: number): number {
  if (perPage === undefined || !Number.isFinite(perPage) || perPage < 1) return DEFAULT_PER_PAGE
  return Math.min(Math.floor(perPage), MAX_PER_PAGE)
}

/** Hitung total_pages dari total + per_page (pembulatan ke atas, min 1 bila ada data). */
export function totalPages(total: number, perPage: number): number {
  if (total <= 0) return 0
  return Math.ceil(total / Math.max(1, perPage))
}
