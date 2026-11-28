// B-03/B-04 — Peminjaman Saya: daftar peminjaman milik peminjam (UC-16/17/20).
// Filter status; setiap baris menampilkan badge status + detail + riwayat (B-02 langkah 4).

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { FacilityApiError, listPeminjaman } from './api'
import type { Peminjaman } from './types'
import { formatRentangJam, formatTanggal } from './format'
import { formatJumlahOrang } from '@/lib/format'
import { ErrorAlert, PageShell, StatusBadge, toApiError } from './ui'
import { ROUTES, peminjamanDetail } from '@/lib/routes'

const FILTERS = [
  { value: '', label: 'Semua' },
  { value: 'menunggu', label: 'Menunggu' },
  { value: 'disetujui', label: 'Disetujui' },
  { value: 'ditolak', label: 'Ditolak' },
  { value: 'dipakai', label: 'Dipakai' },
  { value: 'selesai', label: 'Selesai' },
  { value: 'batal', label: 'Dibatalkan' },
]

export default function PeminjamanSaya() {
  const [items, setItems] = useState<Peminjaman[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<FacilityApiError | null>(null)
  const [status, setStatus] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      // Server membatasi scope ke milik pemanggil (B04) — tanpa peminjam_id eksplisit.
      setItems(await listPeminjaman({ status: status || undefined }))
    } catch (e) {
      setError(toApiError(e))
    } finally {
      setLoading(false)
    }
  }, [status])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <PageShell
      title="Peminjaman Saya"
      subtitle="Pengajuan, pemakaian, dan riwayat peminjaman fasilitas Anda."
      actions={
        <Link to={ROUTES.fasilitas}>
          <Button>Ajukan peminjaman baru</Button>
        </Link>
      }
    >
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter status">
        {FILTERS.map((f) => (
          <Button key={f.value} variant={status === f.value ? 'default' : 'outline'} size="sm" onClick={() => setStatus(f.value)}>
            {f.label}
          </Button>
        ))}
      </div>

      <div className="mt-6" aria-live="polite">
        {loading ? (
          <p>Memuat peminjaman…</p>
        ) : error ? (
          <ErrorAlert error={error} onRetry={() => void load()} />
        ) : items.length === 0 ? (
          <p className="text-slate-600">Belum ada peminjaman pada filter ini.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {items.map((p) => (
              <li key={p.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <Link to={peminjamanDetail(p.id)} className="text-lg font-semibold text-primary-700 hover:underline">
                      {p.fasilitas_nama ?? 'Fasilitas tidak tersedia'}
                    </Link>
                    <p className="mt-1 text-slate-700">
                      {formatTanggal(p.tanggal)} · {formatRentangJam(p.jam_mulai, p.jam_selesai)} · {formatJumlahOrang(p.jumlah_orang)}
                    </p>
                    <p className="mt-1 text-slate-600">{p.keperluan}</p>
                  </div>
                  <StatusBadge status={p.status} />
                </div>
                <div className="mt-3">
                  <Link to={peminjamanDetail(p.id)}>
                    <Button variant="outline" size="sm">Lihat detail</Button>
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageShell>
  )
}
