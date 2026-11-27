// SuperPNJ — Modul Access Logs — ROUTES ONLY.
// Kontrak: Modul Access Logs — 1 endpoint read-only,
// GET /api/v1/admin/access-logs (dipasang index.ts; app.ts me-mount
// accessLogsModule — wiring koordinator).
//
// BATAS FILE INI (routes + validasi + RBAC saja):
// - TIDAK ADA query SQL / Drizzle di sini (L1) — semua logika baca,
//   filter, dan paginasi ada di service.ts.
// - TIDAK ADA penulisan langsung ke audit_log / notifikasi (L4) —
//   endpoint ini read-only dan TIDAK diaudit (pola audit-log S02).
// - TIDAK ADA penulisan ke api_access_logs dari modul ini — penulisnya
//   adalah core/access-log.ts (ring buffer + flush batched).
//
// SERVICE YANG DIASUMSIKAN (service.ts): mengekspor
//   export const accessLogsService: AccessLogsService
// dengan interface persis seperti di bawah (tipe-tipe DTO juga di bawah).
//
// CARA MEMANFAATKAN (analitik + deteksi — lihat juga DETECTION_QUERIES di
// core/access-log.ts):
// - Endpoint admin ini untuk melihat baris log terbaru + filter cepat.
// - Deteksi pola (burst per key, 403 berulang, key dari banyak IP) memakai
//   query SQL di DETECTION_QUERIES — langsung ke DB, bukan endpoint ini.

import { Elysia, t } from 'elysia'
import { auth, type Role } from '../../core/auth'
import { forbidden } from '../../errors'
import { accessLogsService } from './service'
import { PagedEnvelope, RoleEnum } from '../../lib/response-schemas'

// ---------------------------------------------------------------------------
// DTO + kontrak service
// ---------------------------------------------------------------------------

export type AccessLogAuthMethod = 'cookie' | 'bearer' | 'none'

export interface AccessLogRowDTO {
  id: string
  created_at: string // ISO 8601 UTC
  request_id: string
  user_id: string | null
  active_role: Role | null
  auth_method: string
  key_id: string | null
  /** HANYA prefix 12 karakter — TIDAK PERNAH raw key. */
  key_prefix: string | null
  method: string
  /** Pola route (mis. /api/v1/dokumen/:id) — TIDAK PERNAH query string. */
  path: string
  status: number
  ip: string | null
  user_agent: string | null
  duration_ms: number
}

/** Alias nama DTO (konsistensi dengan modul lain yang memakai <Nama>DTO). */
export type AccessLogDTO = AccessLogRowDTO

/** Konteks auth minimal yang diteruskan ke service (service yang resolve scope). */
export interface ServiceAuth {
  userId: string
  activeRole: Role
}

export interface AccessLogFilters {
  userId?: string
  role?: Role
  keyPrefix?: string
  /** Prefix path — '/api/v1/dokumen' cocok dengan '/api/v1/dokumen' dan '/api/v1/dokumen/:id'. */
  endpoint?: string
  status?: number
  /** ISO 8601 (divalidasi service -> 400 bila tidak valid). */
  from?: string
  to?: string
  page: number
  perPage: number
}

export interface AccessLogsService {
  listAccessLogs(
    auth: ServiceAuth,
    filters: AccessLogFilters,
  ): Promise<{ items: AccessLogRowDTO[]; total: number }>
}

// ---------------------------------------------------------------------------
// TypeBox — query + respons (validasi respons Elysia AKTIF: skema WAJIB
// memuat SEMUA field yang handler kembalikan, kalau tidak field itu DIHAPUS
// dari respons HTTP). Diimpor RoleEnum + PagedEnvelope dari lib bersama
// (pola audit-log S02); AccessLogRow didefinisikan lokal modul ini.
// ---------------------------------------------------------------------------

const NullableString = t.Union([t.String(), t.Null()])
const NullableRole = t.Union([RoleEnum, t.Null()])

export const AccessLogRow = t.Object({
  id: t.String(),
  created_at: t.String(),
  request_id: t.String(),
  user_id: NullableString,
  active_role: NullableRole,
  auth_method: t.String(),
  key_id: NullableString,
  key_prefix: NullableString,
  method: t.String(),
  path: t.String(),
  status: t.Integer(),
  ip: NullableString,
  user_agent: NullableString,
  duration_ms: t.Integer(),
})

// ---------------------------------------------------------------------------
// Helper — pagination (pola facility/routes.ts + audit-log S02)
// ---------------------------------------------------------------------------

function pagination(query: { page?: number; per_page?: number }): { page: number; perPage: number } {
  const page = Math.max(1, query.page ?? 1)
  const perPage = Math.min(Math.max(1, query.per_page ?? 20), 100)
  return { page, perPage }
}

function pageMeta(page: number, perPage: number, total: number) {
  return { page, per_page: perPage, total, total_pages: Math.max(1, Math.ceil(total / perPage)) }
}

/** Peran yang boleh membaca log akses: super_admin + admin_jurusan saja. */
const PEMBACA: readonly Role[] = ['super_admin', 'admin_jurusan']

export const accessLogsRoutes = new Elysia({ name: 'access-logs-routes' })
  .use(auth)
  // Guard grouping (tanpa onBeforeHandle — peran dicek di handler): pola
  // yang sama dipakai audit-log S02; derive `user`/`activeRole` dari
  // .use(auth) hanya ter-typecheck penuh lewat callback guard di rc.4.
  .guard({ schema: 'merge' }, (app) =>
    app.get(
      '/admin/access-logs',
      {
        detail: {
          tags: ['Admin'],
          summary: 'AL01 — Log akses API (read-only, analitik + deteksi penyalahgunaan)',
          description:
            'Baris log akses API terbaru dulu. Filter: user_id, role, key_prefix, endpoint (prefix path), status, from/to (ISO 8601). Respons metadata saja — tabel ini tidak menyimpan secret apa pun (hanya key_prefix + key_id). Untuk deteksi pola (burst per key, 403 berulang, key dari banyak IP), pakai query SQL DETECTION_QUERIES di core/access-log.ts.',
        },
        query: t.Object({
          user_id: t.Optional(t.String({ format: 'uuid' })),
          role: t.Optional(RoleEnum),
          key_prefix: t.Optional(t.String({ minLength: 1, maxLength: 20 })),
          endpoint: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
          status: t.Optional(t.Integer({ minimum: 100, maximum: 599 })),
          from: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
          to: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
          page: t.Optional(t.Numeric({ minimum: 1 })),
          per_page: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })),
        }),
        response: { 200: PagedEnvelope(AccessLogRow) },
      },
      async ({ user, activeRole, query }) => {
        if (!PEMBACA.includes(activeRole)) {
          throw forbidden('Hanya Super Admin dan Admin Jurusan yang boleh membaca log akses')
        }
        const { page, perPage } = pagination(query)
        const { items, total } = await accessLogsService.listAccessLogs(
          { userId: user.id, activeRole },
          {
            userId: query.user_id,
            role: query.role as Role | undefined,
            keyPrefix: query.key_prefix,
            endpoint: query.endpoint,
            status: query.status,
            from: query.from,
            to: query.to,
            page,
            perPage,
          },
        )
        return { data: items, meta: pageMeta(page, perPage, total) }
      },
    ),
  )
  .as('plugin')
