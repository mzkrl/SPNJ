// SuperPNJ — routes/Status.tsx — halaman /status (observabilitas §7).
// Membaca GET /api/v1/health (liveness) + GET /api/v1/health/ready
// (readiness: komponen yang gagal ditunjukkan). Halaman ini PUBLIK (read-only)
// — detail sensitif (metrik admin) TIDAK ditampilkan di sini.
// Error menampilkan "Kode laporan: …" tanpa prefiks req_ (tampilKodeLaporan, panduan §4.2).

import { useEffect, useState } from 'react'
import { ApiError, api } from '@/api/client'
import { formatDurasi } from '@/lib/format'
import { ErrorBlock } from './ErrorPages'

interface HealthBody {
  ok?: boolean
  uptimeSec?: number
  version?: string
  db?: string
  minio?: string
}

function statusLabel(value: string): string {
  const v = value.toLowerCase()
  if (v === 'ok' || v === 'healthy' || v === 'up' || v === 'ready' || v === 'berjalan') return 'Berjalan'
  if (v === 'down' || v === 'offline' || v === 'error' || v === 'failed' || v === 'bermasalah') return 'Bermasalah'
  if (v === 'tidak diketahui') return 'tidak diketahui'
  return 'Status tidak diketahui'
}

function StatusRow({ name, value }: { name: string; value: string }) {
  const display = statusLabel(value)
  const ok = display === 'Berjalan'
  return (
    <li className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3">
      <span className="font-medium">{name}</span>
      <span
        className={`rounded-full px-3 py-1 text-sm font-medium ${
          ok ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'
        }`}
      >
        {display}
      </span>
    </li>
  )
}

function InfoRow({ name, value }: { name: string; value: string }) {
  return (
    <li className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3">
      <span className="font-medium">{name}</span>
      <span className="text-sm text-slate-700">{value}</span>
    </li>
  )
}

export default function Status() {
  const [health, setHealth] = useState<HealthBody | null>(null)
  const [ready, setReady] = useState<HealthBody | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      api.get<HealthBody>('/api/v1/health').catch(() => null),
      api.get<HealthBody>('/api/v1/health/ready').catch(() => null),
    ])
      .then(([h, r]) => {
        if (cancelled) return
        if (!h && !r) {
          setError(
            new ApiError(0, 'UPSTREAM_UNAVAILABLE', 'req_unknown', 'Tidak bisa terhubung. Periksa koneksi internet Anda lalu coba lagi.'),
          )
        } else {
          setHealth(h)
          setReady(r)
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const components: Array<{ name: string; value: string }> = []
  if (ready?.db !== undefined) components.push({ name: 'Basis data', value: ready.db === 'ok' ? 'Berjalan' : ready.db === 'down' ? 'Bermasalah' : 'tidak diketahui' })
  if (ready?.minio !== undefined) components.push({ name: 'Penyimpanan berkas', value: ready.minio === 'ok' ? 'Berjalan' : ready.minio === 'down' ? 'Bermasalah' : 'tidak diketahui' })

  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <h1 className="text-2xl font-bold">Status Layanan</h1>
      <p className="mt-1 text-slate-600">Kondisi layanan SuperPNJ.</p>

      {loading ? (
        <div className="mt-6 h-32 animate-pulse rounded-xl bg-slate-100" aria-busy="true" aria-label="Memeriksa status" />
      ) : error ? (
        <div className="mt-6">
          <ErrorBlock error={error} onRetry={() => window.location.reload()} />
        </div>
      ) : (
        <ul className="mt-6 space-y-2">
          <StatusRow name="Layanan utama" value={health ? (health.ok ? 'Berjalan' : 'Bermasalah') : 'tidak diketahui'} />
          <StatusRow name="Kesiapan" value={ready ? (ready.ok ? 'Berjalan' : 'Bermasalah') : 'tidak diketahui'} />
          {components.map((c) => (
            <StatusRow key={c.name} name={c.name} value={c.value} />
          ))}
          {health?.uptimeSec !== undefined ? (
            <InfoRow name="Waktu aktif" value={formatDurasi(health.uptimeSec)} />
          ) : null}
          {health?.version ? <InfoRow name="Versi" value={String(health.version)} /> : null}
        </ul>
      )}
    </main>
  )
}
