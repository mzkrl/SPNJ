// SuperPNJ — routes/Status.tsx — halaman /status (observabilitas §7).
// Membaca GET /api/v1/health (liveness) + GET /api/v1/health/ready
// (readiness: komponen yang gagal ditunjukkan). Halaman ini PUBLIK (read-only)
// — detail sensitif (metrik admin) TIDAK ditampilkan di sini.
// Error menampilkan "Kode: req_…" (panduan §4.2).

import { useEffect, useState } from 'react'
import { ApiError, api } from '@/api/client'
import { ErrorBlock } from './ErrorPages'

interface HealthBody {
  status?: string
  ok?: boolean
  uptime_s?: number
  version?: string
  components?: Record<string, string>
  checks?: Record<string, string>
  [key: string]: unknown
}

const COMPONENT_LABELS: Record<string, string> = {
  db: 'Basis data',
  minio: 'Penyimpanan berkas',
}

function componentLabel(name: string): string {
  return COMPONENT_LABELS[name] ?? name.charAt(0).toUpperCase() + name.slice(1)
}

function StatusRow({ name, value }: { name: string; value: string }) {
  const ok = /ok|healthy|up|ready|berjalan normal/i.test(value)
  const display = value.toLowerCase() === 'ok' ? 'Berjalan normal' : value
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

  const components: Record<string, string> = {
    ...(health?.components ?? {}),
    ...(ready?.components ?? {}),
    ...(ready?.checks ?? {}),
  }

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
          <StatusRow name="Layanan utama" value={health?.status ?? (health?.ok ? 'ok' : 'tidak diketahui')} />
          <StatusRow name="Kesiapan" value={ready?.status ?? (ready?.ok ? 'ok' : 'tidak diketahui')} />
          {Object.entries(components).map(([name, value]) => (
            <StatusRow key={name} name={componentLabel(name)} value={String(value)} />
          ))}
          {health?.uptime_s !== undefined ? (
            <StatusRow name="Waktu aktif" value={`${Math.round(health.uptime_s)} detik`} />
          ) : null}
          {health?.version ? <StatusRow name="Versi" value={String(health.version)} /> : null}
        </ul>
      )}
    </main>
  )
}
