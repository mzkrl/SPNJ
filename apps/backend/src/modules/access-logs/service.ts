// SuperPNJ — Modul Access Logs — service.ts.
// Implementasi kontrak `AccessLogsService` di ./routes.ts.
// Satu-satunya pembaca tabel `api_access_logs` dari Modul Access Logs.
// Modul ini TIDAK PERNAH menulis ke tabel itu (penulisnya adalah
// core/access-log.ts — ring buffer + flush batched) dan TIDAK PERNAH
// menulis audit_log (endpoint read-only; pola audit-log S02 juga tidak
// mengaudit pembacaan).
//
// ATURAN YANG DITEGAKKAN FILE INI:
// - Baca saja: super_admin + admin_jurusan (route sudah menjaga, service
//   mengulang cek yang sama — pertahanan berlapis).
// - Filter: user_id / role / key_prefix / endpoint (PREFIX path —
//   '/api/v1/dokumen' cocok dengan '/api/v1/dokumen' DAN '/api/v1/dokumen/:id')
//   / status / from / to (ISO 8601; tidak valid -> 400).
// - Urutan: created_at DESC, id DESC (baris terbaru dulu — sama seperti S02).
// - Respons TIDAK PERNAH memuat secret: tabel ini memang tidak menyimpan
//   secret apa pun (hanya key_prefix + key_id); kolom yang dikembalikan
//   adalah metadata request apa adanya.

import { escapeLikePattern, getSql } from '../../core/db'
import { AppError } from '../../errors'
import type { Role } from '../../core/auth/types'
import type { AccessLogDTO, AccessLogFilters, AccessLogRowDTO, AccessLogsService, ServiceAuth } from './routes'

// ---------------------------------------------------------------------------
// Baris DB -> DTO (created_at Date -> ISO string; sisanya apa adanya)
// ---------------------------------------------------------------------------

interface AccessLogRow {
  id: string
  created_at: Date | string
  request_id: string
  user_id: string | null
  active_role: Role | null
  auth_method: string
  key_id: string | null
  key_prefix: string | null
  method: string
  path: string
  status: number
  ip: string | null
  user_agent: string | null
  duration_ms: number
}

function iso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : String(v)
}

function toAccessLogDTO(r: AccessLogRow): AccessLogRowDTO {
  return {
    id: r.id,
    created_at: iso(r.created_at),
    request_id: r.request_id,
    user_id: r.user_id,
    active_role: r.active_role,
    auth_method: r.auth_method,
    key_id: r.key_id,
    key_prefix: r.key_prefix,
    method: r.method,
    path: r.path,
    status: r.status,
    ip: r.ip,
    user_agent: r.user_agent,
    duration_ms: r.duration_ms,
  }
}

// ---------------------------------------------------------------------------
// Validasi filter tanggal (TypeBox hanya memastikan string; format dicek di sini)
// ---------------------------------------------------------------------------

function parseDateParam(value: string | undefined, field: 'from' | 'to'): string | null {
  if (value === undefined) return null
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) {
    throw new AppError(400, 'VALIDATION_ERROR', `Parameter '${field}' harus tanggal ISO 8601 yang valid`)
  }
  return d.toISOString()
}

export const accessLogsService: AccessLogsService = {
  async listAccessLogs(auth, filters: AccessLogFilters) {
    if (auth.activeRole !== 'super_admin' && auth.activeRole !== 'admin_jurusan') {
      throw new AppError(403, 'FORBIDDEN', 'Hanya Super Admin dan Admin Jurusan yang boleh membaca log akses')
    }
    const from = parseDateParam(filters.from, 'from')
    const to = parseDateParam(filters.to, 'to')
    if (from && to && new Date(from).getTime() > new Date(to).getTime()) {
      throw new AppError(400, 'VALIDATION_ERROR', "Parameter 'from' tidak boleh lebih besar dari 'to'")
    }
    // Filter endpoint = PREFIX path ('/api/v1/dokumen' cocok dengan
    // '/api/v1/dokumen' dan '/api/v1/dokumen/:id'). Prefix dari user
    // di-escape dulu: `%`/`_` di dalamnya harus literal, bukan wildcard
    // (hanya `%` AKHIR yang sengaja jadi wildcard prefix).
    const endpointPattern = filters.endpoint ? `${escapeLikePattern(filters.endpoint)}%` : null
    const sql = getSql()
    // Pola NULL-param (sama seperti audit-log S02): satu WHERE untuk list + count.
    const rows = await sql<Array<AccessLogRow>>`
      SELECT a.id, a.created_at, a.request_id, a.user_id, a.active_role,
             a.auth_method, a.key_id, a.key_prefix, a.method, a.path,
             a.status, a.ip, a.user_agent, a.duration_ms
      FROM api_access_logs a
      WHERE (${filters.userId ?? null}::uuid IS NULL OR a.user_id = ${filters.userId ?? null}::uuid)
        AND (${filters.role ?? null}::text IS NULL OR a.active_role = ${filters.role ?? null}::role_enum)
        AND (${filters.keyPrefix ?? null}::text IS NULL OR a.key_prefix = ${filters.keyPrefix ?? null})
        AND (${endpointPattern ?? null}::text IS NULL OR a.path LIKE ${endpointPattern ?? null})
        AND (${filters.status ?? null}::int IS NULL OR a.status = ${filters.status ?? null})
        AND (${from ?? null}::timestamptz IS NULL OR a.created_at >= ${from ?? null}::timestamptz)
        AND (${to ?? null}::timestamptz IS NULL OR a.created_at <= ${to ?? null}::timestamptz)
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT ${filters.perPage} OFFSET ${(filters.page - 1) * filters.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM api_access_logs a
      WHERE (${filters.userId ?? null}::uuid IS NULL OR a.user_id = ${filters.userId ?? null}::uuid)
        AND (${filters.role ?? null}::text IS NULL OR a.active_role = ${filters.role ?? null}::role_enum)
        AND (${filters.keyPrefix ?? null}::text IS NULL OR a.key_prefix = ${filters.keyPrefix ?? null})
        AND (${endpointPattern ?? null}::text IS NULL OR a.path LIKE ${endpointPattern ?? null})
        AND (${filters.status ?? null}::int IS NULL OR a.status = ${filters.status ?? null})
        AND (${from ?? null}::timestamptz IS NULL OR a.created_at >= ${from ?? null}::timestamptz)
        AND (${to ?? null}::timestamptz IS NULL OR a.created_at <= ${to ?? null}::timestamptz)`
    return { items: rows.map(toAccessLogDTO), total: counted[0]?.n ?? 0 }
  },
}

// Re-export tipe kontrak supaya pemanggil service tidak perlu mengimpor routes.
export type { AccessLogsService, ServiceAuth }
export type { AccessLogDTO, AccessLogFilters, AccessLogRowDTO }
