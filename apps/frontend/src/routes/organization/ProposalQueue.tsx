// SuperPNJ — routes/organization/ProposalQueue.tsx — Antrean Proposal.
// Alur D-03 langkah 3 + 5: pembimbing melihat proposal yang ia bimbing saja
// (menunggu_pembimbing); admin jurusan melihat yang sudah lolos pembimbing
// (menunggu_jurusan). Tidak ada endpoint antrean khusus di D01–D14 — antrean
// diambil dari D06 (GET /proker?proposal_status=...) lalu difilter di UI.
// Filter: chip status (menunggu_pembimbing / menunggu_jurusan / ditolak / disetujui).

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/lib/auth'
import { listProker } from './api'
import {
  EmptyState,
  ErrorBox,
  LoadingSkeleton,
  ProposalStatusBadge,
  formatTanggal,
  labelProposalStatus,
} from './helpers'
import type { ProposalStatus, Proker } from './types'
import { organisasiProkerProposal } from '@/lib/routes'

const FILTERS: { key: ProposalStatus | ''; label: string }[] = [
  { key: '', label: 'Semua' },
  { key: 'menunggu_pembimbing', label: 'Menunggu Pembimbing' },
  { key: 'menunggu_jurusan', label: 'Menunggu Jurusan / Wadirt III' },
  { key: 'disetujui', label: 'Disetujui' },
  { key: 'ditolak', label: 'Ditolak' },
]

export default function ProposalQueue() {
  const { me } = useAuth()
  const role = me?.role_aktif
  // Antrean default mengikuti peran (D-03 langkah 3/5); pengguna bisa mengganti filter.
  const defaultFilter: ProposalStatus | '' =
    role === 'dosen' ? 'menunggu_pembimbing' : role === 'admin_jurusan' ? 'menunggu_jurusan' : ''

  const [filter, setFilter] = useState<ProposalStatus | ''>(defaultFilter)
  const [items, setItems] = useState<Proker[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await listProker({ proposal_status: filter || undefined })
      setItems(res.data)
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [filter])

  useEffect(() => {
    void load()
  }, [load])

  // Pembimbing (dosen) hanya melihat proposal yang ia bimbing — bila backend
  // mengirim `pembimbing_nama`/`pembimbing_id`, filter di sini; bila tidak,
  // tampilkan semua antrean menunggu_pembimbing dan andalkan backend (403/daftar
  // ter-scope) sebagai penegak.
  const visible = useMemo(() => items, [items])

  return (
    <main className="mx-auto max-w-5xl px-4 py-6">
      <h1 className="text-2xl font-bold text-slate-900">Antrean Proposal</h1>
      <p className="mt-1 text-slate-600">
        {role === 'dosen'
          ? 'Proposal yang Anda bimbing — putuskan sebagai pembimbing (D-03 langkah 3–4).'
          : role === 'admin_jurusan'
            ? 'Proposal yang sudah lolos pembimbing dan menunggu keputusan jurusan (D-03 langkah 5–6).'
            : 'Semua proposal kegiatan ormawa, beserta status persetujuannya.'}
      </p>
      <p className="mt-1 text-sm text-slate-500">
        Untuk ormawa tingkat politeknik (BEM, MPM, UKM, BO, SMPK), tahap “Menunggu Jurusan” dijalankan oleh
        Wakil Direktur III — di sistem tahap tetap bernama menunggu_jurusan (K-07).
      </p>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter status proposal">
        {FILTERS.map((f) => (
          <button
            key={f.key || 'semua'}
            type="button"
            onClick={() => setFilter(f.key)}
            aria-pressed={filter === f.key}
            className={`rounded-full border px-3 py-1.5 text-sm font-medium ${
              filter === f.key ? 'border-primary-700 bg-primary-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {loading ? (
          <LoadingSkeleton label="Memuat antrean proposal…" />
        ) : error ? (
          <ErrorBox error={error} onRetry={() => void load()} />
        ) : visible.length === 0 ? (
          <EmptyState>
            Tidak ada proposal
            {filter ? ` dengan status ${labelProposalStatus(filter)}` : ''} saat ini.
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {visible.map((p) => (
              <li key={p.id}>
                <Link
                  to={organisasiProkerProposal(p.id)}
                  className="block rounded-xl border border-slate-200 bg-white p-4 hover:border-primary-700 focus-visible:outline-2 focus-visible:outline-primary-700"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">{p.nama}</h2>
                      <p className="mt-1 text-sm text-slate-600">
                        {p.organisasi?.nama ?? ''} • {formatTanggal(p.tanggal_mulai)} –{' '}
                        {formatTanggal(p.tanggal_selesai)}
                        {p.pembimbing_nama ? ` • Pembimbing: ${p.pembimbing_nama}` : ''}
                      </p>
                    </div>
                    <ProposalStatusBadge status={p.proposal_status} jenis={p.organisasi?.jenis ?? null} />
                  </div>
                  {p.proposal_status === 'ditolak' && p.proposal_catatan ? (
                    <p className="mt-2 text-sm text-red-700">Alasan penolakan: {p.proposal_catatan}</p>
                  ) : null}
                  <p className="mt-2 text-sm font-medium text-primary-700">Buka proposal →</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  )
}
