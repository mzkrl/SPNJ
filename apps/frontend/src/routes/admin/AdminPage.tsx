// Halaman Admin (read-only) — Super Admin saja.
// Metrik in-memory + access log terbaru dari endpoint yang sudah ada.
// TIDAK ada aksi tulis di halaman ini (tanpa tombol destruktif apa pun).

import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '@/api/client'
import { useAuth } from '@/lib/auth'
import { formatUptime, getAdminMetrics, listAccessLogs } from './api'
import type { AccessLogRow, AdminMetrics } from './api'
import { formatTanggalWaktu } from '@/lib/format'

function errMessage(e: unknown): string {
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Semua status' },
  { value: '200', label: '200 OK' },
  { value: '401', label: '401 Belum login' },
  { value: '403', label: '403 Tidak punya izin' },
  { value: '404', label: '404 Tidak ditemukan' },
  { value: '429', label: '429 Terlalu banyak' },
  { value: '500', label: '500 Server error' },
]

function formatWaktu(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  // Tanpa detik (lib/format.ts): "28 Nov 2026, 08.51 WIB".
  return formatTanggalWaktu(iso)
}

export default function AdminPage() {
  const { me } = useAuth()
  const isSuperAdmin = me?.role_aktif === 'super_admin'

  const [metrics, setMetrics] = useState<AdminMetrics | null>(null)
  const [metricsLoading, setMetricsLoading] = useState(true)
  const [metricsError, setMetricsError] = useState('')

  const [logs, setLogs] = useState<AccessLogRow[]>([])
  const [logsTotal, setLogsTotal] = useState(0)
  const [logsLoading, setLogsLoading] = useState(true)
  const [logsError, setLogsError] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [logsPage, setLogsPage] = useState(1)

  const loadMetrics = useCallback(async () => {
    setMetricsLoading(true)
    setMetricsError('')
    try {
      setMetrics(await getAdminMetrics())
    } catch (e) {
      setMetricsError(errMessage(e))
    } finally {
      setMetricsLoading(false)
    }
  }, [])

  const loadLogs = useCallback(async () => {
    setLogsLoading(true)
    setLogsError('')
    try {
      const r = await listAccessLogs({
        status: statusFilter === '' ? undefined : Number(statusFilter),
        page: logsPage,
        per_page: 20,
      })
      setLogs(r.items)
      setLogsTotal(r.total)
    } catch (e) {
      setLogsError(errMessage(e))
    } finally {
      setLogsLoading(false)
    }
  }, [statusFilter, logsPage])

  useEffect(() => {
    if (isSuperAdmin) {
      void loadMetrics()
      void loadLogs()
    }
  }, [isSuperAdmin, loadMetrics, loadLogs])

  if (!me) {
    return (
      <div className="mx-auto max-w-6xl p-6">
        <p>Memuat…</p>
      </div>
    )
  }

  if (!isSuperAdmin) {
    return (
      <div className="mx-auto max-w-6xl p-6">
        <h1 className="text-2xl font-bold">Admin</h1>
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-800">
          Halaman ini hanya untuk Super Admin.
        </p>
      </div>
    )
  }

  const statusEntries = metrics
    ? Object.entries(metrics.status_counts).sort((a, b) => Number(a[0]) - Number(b[0]))
    : []

  return (
    <div className="mx-auto max-w-6xl p-6">
      <h1 className="text-2xl font-bold">Admin</h1>
      <p className="mt-1 text-slate-600">
        Metrik layanan + log akses API. Halaman read-only — tidak ada aksi tulis di sini.
      </p>

      {/* --- Metrik --- */}
      <section className="mt-6" aria-live="polite">
        <h2 className="text-lg font-semibold">Metrik layanan</h2>
        {metricsLoading ? (
          <p className="mt-2">Memuat metrik…</p>
        ) : metricsError ? (
          <p className="mt-2 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
            {metricsError}{' '}
            <button type="button" className="underline" onClick={() => void loadMetrics()}>
              Coba lagi
            </button>
          </p>
        ) : metrics ? (
          <>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-blue-100 p-4 text-blue-900">
                <p className="text-sm font-medium">Uptime</p>
                <p className="mt-1 text-2xl font-bold">{formatUptime(metrics.uptime_s)}</p>
                <p className="mt-1 text-xs">Restart: {metrics.restart_count}×</p>
              </div>
              <div className="rounded-xl bg-slate-100 p-4 text-slate-800">
                <p className="text-sm font-medium">Permintaan (5 mnt)</p>
                <p className="mt-1 text-2xl font-bold">{metrics.requests_5m}</p>
                <p className="mt-1 text-xs">Error: {metrics.errors_5m}</p>
              </div>
              <div className="rounded-xl bg-slate-100 p-4 text-slate-800">
                <p className="text-sm font-medium">Tingkat error (5 mnt)</p>
                <p className="mt-1 text-2xl font-bold">{metrics.error_rate_5m_pct.toFixed(1)}%</p>
                <p className="mt-1 text-xs">RSS {metrics.rss_mb} / {metrics.rss_limit_mb} MB</p>
              </div>
              <div className="rounded-xl bg-slate-100 p-4 text-slate-800">
                <p className="text-sm font-medium">Koneksi DB</p>
                <p className="mt-1 text-2xl font-bold">
                  {metrics.db_pool.total} / {metrics.db_pool.max}
                </p>
                <p className="mt-1 text-xs">
                  Idle {metrics.db_pool.idle} · Menunggu {metrics.db_pool.waiting}
                </p>
              </div>
              <div className="rounded-xl bg-slate-100 p-4 text-slate-800">
                <p className="text-sm font-medium">Disk kosong</p>
                <p className="mt-1 text-2xl font-bold">
                  {metrics.disk_free_pct === null ? '—' : `${metrics.disk_free_pct.toFixed(0)}%`}
                </p>
                <p className="mt-1 text-xs">Gagal tulis audit: {metrics.audit_write_failed}</p>
              </div>
              <div className="rounded-xl bg-slate-100 p-4 text-slate-800">
                <p className="text-sm font-medium">Gagal simpan idempotency</p>
                <p className="mt-1 text-2xl font-bold">{metrics.idempotency_put_failed}</p>
                <p className="mt-1 text-xs">Kumulatif sejak proses start</p>
              </div>
            </div>

            {statusEntries.length > 0 ? (
              <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <h3 className="font-semibold">Hitungan status (kumulatif)</h3>
                <p className="mt-2 text-sm">
                  {statusEntries.map(([code, n]) => `${code}: ${n}`).join(' · ')}
                </p>
              </div>
            ) : null}

            <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="font-semibold">Route paling lambat (p95, 5 mnt)</h3>
              {metrics.slowest_routes_p95_ms.length === 0 ? (
                <p className="mt-2 text-sm text-slate-600">Belum ada data route.</p>
              ) : (
                <table className="mt-2 w-full text-left text-sm">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-4 py-2">Route</th>
                      <th className="px-4 py-2">p50</th>
                      <th className="px-4 py-2">p95</th>
                      <th className="px-4 py-2">Jumlah</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metrics.slowest_routes_p95_ms.map((r) => (
                      <tr key={r.route} className="border-t border-slate-200">
                        <td className="px-4 py-2 font-mono text-xs">{r.route}</td>
                        <td className="px-4 py-2">{r.p50_ms.toFixed(0)} ms</td>
                        <td className="px-4 py-2">{r.p95_ms.toFixed(0)} ms</td>
                        <td className="px-4 py-2">{r.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="font-semibold">Error terakhir</h3>
              {metrics.recent_errors.length === 0 ? (
                <p className="mt-2 text-sm text-slate-600">Tidak ada error tercatat.</p>
              ) : (
                <ul className="mt-2 space-y-2 text-sm">
                  {metrics.recent_errors.slice(-10).reverse().map((e) => (
                    <li key={`${e.ts}-${e.request_id}`} className="border-t border-slate-200 pt-2">
                      <span className="font-semibold">{e.status} {e.method} {e.route}</span>
                      <span className="text-slate-600"> — {e.msg} ({formatWaktu(e.ts)})</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        ) : null}
      </section>

      {/* --- Access log --- */}
      <section className="mt-8" aria-live="polite">
        <h2 className="text-lg font-semibold">Log akses API</h2>
        <p className="mt-1 text-sm text-slate-600">
          Baris terbaru dulu ({logsTotal} tercatat). Hanya metadata — tidak ada secret
          di sini, kunci API hanya tampil sebagai prefix.
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Filter status
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setLogsPage(1)
              }}
              className="h-11 rounded-lg border border-slate-300 bg-white px-3"
            >
              {STATUS_FILTERS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-4 text-base font-medium text-slate-900 hover:bg-slate-50"
          >
            Muat ulang
          </button>
        </div>
        {logsLoading ? (
          <p className="mt-4">Memuat log…</p>
        ) : logsError ? (
          <p className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
            {logsError}{' '}
            <button type="button" className="underline" onClick={() => void loadLogs()}>
              Coba lagi
            </button>
          </p>
        ) : logs.length === 0 ? (
          <p className="mt-4 text-slate-600">Belum ada log akses untuk filter ini.</p>
        ) : (
          <>
            <table className="mt-4 w-full overflow-hidden rounded-xl border border-slate-200 bg-white text-left text-sm shadow-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-3">Waktu</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Path</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Peran</th>
                  <th className="px-4 py-3">Durasi</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id} className="border-t border-slate-200">
                    <td className="px-4 py-3 whitespace-nowrap">{formatWaktu(l.created_at)}</td>
                    <td className="px-4 py-3">{l.method}</td>
                    <td className="px-4 py-3 font-mono text-xs">{l.path}</td>
                    <td className="px-4 py-3 font-semibold">{l.status}</td>
                    <td className="px-4 py-3">{l.active_role ?? '—'}</td>
                    <td className="px-4 py-3">{l.duration_ms} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                disabled={logsPage <= 1}
                onClick={() => setLogsPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-4 text-base font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50"
              >
                Sebelumnya
              </button>
              <span className="text-sm text-slate-600">Halaman {logsPage}</span>
              <button
                type="button"
                disabled={logs.length < 20}
                onClick={() => setLogsPage((p) => p + 1)}
                className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-4 text-base font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50"
              >
                Berikutnya
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
