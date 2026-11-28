// SuperPNJ — apps/backend/src/graphql/map.ts — pemetaan hasil service
// (snake_case, Date) ke bentuk GraphQL (camelCase, string ISO).
// Service mengembalikan DTO snake_case (atau camelCase di modul Event /
// Academic inti); pemeta ini dalam (deep) sehingga kedua bentuk lolos.
// Nilai Date (timestamptz postgres.js) diubah ke ISO agar skalar String
// GraphQL tidak menolaknya. Record jawaban kuis (map soal->opsi) BUKAN
// DTO — ditangani eksplisit di resolver e-learning (JSON.stringify).

import { notFound } from '../errors'

const snakeToCamel = (key: string): string =>
  key.replace(/_([a-z0-9])/g, (_m, c: string) => c.toUpperCase())

export function toGql(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return value.map(toGql)
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[snakeToCamel(k)] = toGql(v)
    }
    return out
  }
  return value
}

/** Daftar REST `{ data, meta: { page, per_page, total, total_pages } }`. */
export function pagedRest<T>(result: {
  data: T[]
  meta: { page: number; per_page: number; total: number; total_pages: number }
}): { items: unknown; meta: unknown } {
  return {
    items: toGql(result.data),
    meta: {
      page: result.meta.page,
      perPage: result.meta.per_page,
      total: result.meta.total,
      totalPages: result.meta.total_pages,
    },
  }
}

/** Daftar service `{ items, total }` + page/perPage dari argumen GraphQL. */
export function paged<T>(
  result: { items: T[]; total: number },
  page: number,
  perPage: number,
): { items: unknown; meta: unknown } {
  return {
    items: toGql(result.items),
    meta: {
      page,
      perPage,
      total: result.total,
      totalPages: Math.max(1, Math.ceil(result.total / perPage)),
    },
  }
}

/** Daftar yang service-nya kembalikan array penuh (paginasi di-memory). */
export function pagedMemory<T>(
  items: T[],
  page: number,
  perPage: number,
): { items: unknown; meta: unknown } {
  const total = items.length
  const start = (page - 1) * perPage
  return {
    items: toGql(items.slice(start, start + perPage)),
    meta: {
      page,
      perPage,
      total,
      totalPages: Math.max(1, Math.ceil(total / perPage)),
    },
  }
}

/** Single-getter service mengembalikan null bila tidak ada / di luar
 *  lingkup — ubah menjadi 404 AppError (sama seperti routes). */
export function singleOr404<T>(value: T | null | undefined, what = 'Resource'): T {
  if (value === null || value === undefined) throw notFound(what)
  return value
}

/** Normalisasi page/perPage argumen GraphQL (per_page REST dipotong ke 100). */
export function pageArgs(args: { page?: number | null; perPage?: number | null }): {
  page: number
  perPage: number
} {
  const page = Math.max(1, Math.floor(args.page ?? 1) || 1)
  const perPage = Math.min(100, Math.max(1, Math.floor(args.perPage ?? 20) || 20))
  return { page, perPage }
}
