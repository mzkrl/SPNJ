// Halaman Admin (read-only) — Super Admin saja.
// Walkthrough 28 Nov 2026 (super admin 19): tidak ada halaman admin di
// aplikasi; metrik + access log hanya endpoint API di Scalar.
// Kontrak backend (sudah ada, TIDAK diubah):
// - GET /api/v1/admin/metrics — cookie sesi, super_admin saja. Respons =
//   snapshot langsung (TANPA amplop { data }) — lihat health.test.ts.
// - GET /api/v1/admin/access-logs — cookie sesi, super_admin +
//   admin_jurusan. Respons = amplop { data, meta }.
// Keduanya TIDAK butuh X-Status-Key (kunci itu hanya untuk /status publik).

import { api } from '@/api/client'

/** Snapshot GET /api/v1/admin/metrics (core/health.ts + MetricsResponse). */
export interface AdminMetrics {
  uptime_s: number
  restart_count: number
  rss_mb: number
  rss_limit_mb: number
  disk_free_pct: number | null
  db_pool: { total: number; idle: number; waiting: number; max: number }
  error_rate_5m_pct: number
  errors_5m: number
  requests_5m: number
  slowest_routes_p95_ms: Array<{ route: string; p50_ms: number; p95_ms: number; count: number }>
  status_counts: Record<string, number>
  recent_errors: Array<{
    ts: string
    request_id: string
    method: string
    route: string
    status: number
    error_code: string
    error_name: string
    msg: string
  }>
  audit_write_failed: number
  idempotency_put_failed: number
}

/** Satu baris GET /api/v1/admin/access-logs (AccessLogRowDTO). */
export interface AccessLogRow {
  id: string
  created_at: string
  request_id: string
  user_id: string | null
  active_role: string | null
  auth_method: string
  key_id: string | null
  /** HANYA prefix kunci — tidak pernah raw key. */
  key_prefix: string | null
  method: string
  path: string
  status: number
  ip: string | null
  user_agent: string | null
  duration_ms: number
}

export async function getAdminMetrics(): Promise<AdminMetrics> {
  // Snapshot mentah, tanpa amplop { data }.
  return api.get<AdminMetrics>('/api/v1/admin/metrics')
}

export async function listAccessLogs(params: {
  status?: number
  page?: number
  per_page?: number
} = {}): Promise<{ items: AccessLogRow[]; total: number }> {
  const qs = new URLSearchParams()
  if (params.status !== undefined) qs.set('status', String(params.status))
  if (params.page !== undefined) qs.set('page', String(params.page))
  if (params.per_page !== undefined) qs.set('per_page', String(params.per_page))
  const s = qs.toString()
  const { items, meta } = await api.getList<AccessLogRow>(
    `/api/v1/admin/access-logs${s ? `?${s}` : ''}`,
  )
  return { items, total: meta?.total ?? items.length }
}

/** Detik uptime -> "3 hari 2 jam" / "2 jam 5 mnt" / "45 dtk". */
export function formatUptime(uptimeS: number): string {
  if (!Number.isFinite(uptimeS) || uptimeS < 0) return '—'
  const hari = Math.floor(uptimeS / 86400)
  const jam = Math.floor((uptimeS % 86400) / 3600)
  const menit = Math.floor((uptimeS % 3600) / 60)
  const detik = Math.floor(uptimeS % 60)
  if (hari > 0) return `${hari} hari ${jam} jam`
  if (jam > 0) return `${jam} jam ${menit} mnt`
  if (menit > 0) return `${menit} mnt ${detik} dtk`
  return `${detik} dtk`
}
