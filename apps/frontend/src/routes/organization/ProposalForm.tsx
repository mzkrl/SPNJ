// SuperPNJ — routes/organization/ProposalForm.tsx — D-04 Ajukan Proposal +
// Tracking Persetujuan (design-system §6.5 D-04, alur D-03).
// Alur D-03: pengurus mengajukan (draft → menunggu_pembimbing, D12) →
// pembimbing menyetujui (→ menunggu_jurusan) atau menolak (wajib alasan, D13) →
// admin jurusan menyetujui (→ disetujui) atau menolak (wajib alasan, D13).
// Penolakan tercatat + alasan terlihat; ajukan ulang = draft baru, riwayat lama
// tetap terlihat (D-03 EDGE). Tidak ada jalan pintas draft → disetujui
// (backend menolak 422 INVALID_TRANSITION).
// K-07: tahap `menunggu_jurusan` untuk ormawa tingkat politeknik dijelaskan
// sebagai "menunggu Wakil Direktur III" — tanpa nilai enum baru.

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { ajukanProposal, getProker, putuskanProposal } from './api'
import {
  EmptyState,
  ErrorBox,
  K07Note,
  LoadingSkeleton,
  ProposalStatusBadge,
  ProposalTimeline,
  formatTanggal,
  labelProposalStatus,
  labelTahapJurusan,
} from './helpers'
import type { ProkerDetail } from './types'
import { organisasiProkerDetail } from '@/lib/routes'

export default function ProposalForm() {
  const { prokerId = '' } = useParams()
  const { me } = useAuth()
  const role = me?.role_aktif

  const [proker, setProker] = useState<ProkerDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  // Form ajukan (D12) — D-03 langkah 1: tujuan, rundown singkat, kebutuhan.
  const [tujuan, setTujuan] = useState('')
  const [rundown, setRundown] = useState('')
  const [kebutuhan, setKebutuhan] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  // Keputusan (D13) — catatan wajib bila menolak.
  const [catatan, setCatatan] = useState('')
  const [decisionError, setDecisionError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getProker(prokerId)
      setProker(res.data)
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [prokerId])

  useEffect(() => {
    void load()
  }, [load])

  const jenis = proker?.organisasi?.jenis ?? null
  const status = proker?.proposal_status

  // Siapa boleh memutuskan apa — tombol hanya tampil bila peran + status cocok.
  // Penegakan sebenarnya di backend (403 bila peran salah, 422 bila lompat tingkat).
  const canDecideAsPembimbing = role === 'dosen' && status === 'menunggu_pembimbing'
  const canDecideAsJurusan = role === 'admin_jurusan' && status === 'menunggu_jurusan'
  const canDecide = canDecideAsPembimbing || canDecideAsJurusan
  const canAjukan = role === 'pengurus_ormawa' && (status === 'draft' || status === 'ditolak')

  async function handleAjukan(e: FormEvent) {
    e.preventDefault()
    setFieldError(null)
    setActionError(null)
    setNotice(null)
    if (!tujuan.trim() || !rundown.trim() || !kebutuhan.trim()) {
      setFieldError('Lengkapi tujuan, rundown singkat, dan kebutuhan — ketiganya wajib.')
      return
    }
    setBusy(true)
    try {
      const res = await ajukanProposal(prokerId, {
        tujuan: tujuan.trim(),
        rundown: rundown.trim(),
        kebutuhan: kebutuhan.trim(),
      })
      setProker(res.data)
      setNotice(
        `Proposal diajukan ke pembimbing${proker?.pembimbing_nama ? ` (${proker.pembimbing_nama})` : ''}. Status: ${labelProposalStatus(res.data.proposal_status, jenis)}.`,
      )
      setTujuan('')
      setRundown('')
      setKebutuhan('')
    } catch (err) {
      setActionError(err)
    } finally {
      setBusy(false)
    }
  }

  async function handleKeputusan(keputusan: 'setuju' | 'tolak') {
    setDecisionError(null)
    setActionError(null)
    setNotice(null)
    if (keputusan === 'tolak' && !catatan.trim()) {
      setDecisionError('Penolakan wajib disertai alasan — tulis alasan dan saran perbaikan.')
      return
    }
    setBusy(true)
    try {
      const res = await putuskanProposal(prokerId, {
        keputusan,
        catatan: catatan.trim() || undefined,
      })
      setProker(res.data)
      setCatatan('')
      if (keputusan === 'setuju') {
        setNotice(
          canDecideAsPembimbing
            ? `Proposal diteruskan ke ${labelTahapJurusan(jenis)}.`
            : 'Proposal disetujui penuh — proker bisa berjalan.',
        )
      } else {
        setNotice('Proposal ditolak. Alasan tercatat dan terlihat oleh pengurus.')
      }
    } catch (err) {
      setActionError(err)
    } finally {
      setBusy(false)
    }
  }

  const inputCls =
    'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700'

  return (
    <main className="mx-auto max-w-2xl px-4 py-6">
      <Link to={organisasiProkerDetail(prokerId)} className="text-sm font-medium text-primary-700 hover:underline">
        ← Kembali ke proker
      </Link>

      {loading ? (
        <div className="mt-4">
          <LoadingSkeleton label="Memuat proposal…" />
        </div>
      ) : error || !proker ? (
        <div className="mt-4">
          <ErrorBox error={error ?? new Error('Proker tidak ditemukan.')} onRetry={() => void load()} />
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">Proposal — {proker.nama}</h1>
              <p className="mt-1 text-slate-600">
                {proker.organisasi?.nama ?? ''} • {formatTanggal(proker.tanggal_mulai)} –{' '}
                {formatTanggal(proker.tanggal_selesai)}
                {proker.pembimbing_nama ? ` • Pembimbing: ${proker.pembimbing_nama}` : ''}
              </p>
            </div>
            <ProposalStatusBadge status={proker.proposal_status} jenis={jenis} />
          </div>
          <K07Note jenis={jenis} />

          {notice ? (
            <p role="status" className="mt-4 rounded-lg bg-green-50 px-4 py-2 text-sm font-medium text-green-800">
              {notice}
            </p>
          ) : null}
          {actionError ? (
            <div className="mt-4">
              <ErrorBox error={actionError} />
            </div>
          ) : null}

          {/* Tracking persetujuan (design-system §3.3) */}
          <section aria-labelledby="tracking" className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
            <h2 id="tracking" className="text-lg font-semibold text-slate-900">
              Status Persetujuan
            </h2>
            <div className="mt-4">
              <ProposalTimeline
                status={proker.proposal_status}
                jenis={jenis}
                catatan={proker.proposal_catatan}
                riwayat={proker.riwayat}
              />
            </div>
            {proker.riwayat && proker.riwayat.length > 0 ? (
              <div className="mt-4 border-t border-slate-200 pt-4">
                <h3 className="font-semibold text-slate-900">Riwayat</h3>
                <ul className="mt-2 space-y-2">
                  {proker.riwayat.map((r, i) => (
                    <li key={i} className="text-sm text-slate-700">
                      <span className="font-medium">{labelProposalStatus(r.status, jenis)}</span>
                      {r.oleh ? ` — oleh ${r.oleh}` : ''}
                      {r.waktu ? ` • ${r.waktu}` : ''}
                      {r.catatan ? <span className="block text-slate-600">“{r.catatan}”</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="mt-4 text-sm text-slate-500">
                Riwayat lengkap (siapa + kapan memutuskan) tampil di sini bila backend mengirimkannya (D08
                `riwayat`); sementara itu timeline di atas diturunkan dari status berjalan.
              </p>
            )}
          </section>

          {/* Form ajukan (D12) */}
          {canAjukan ? (
            <section aria-labelledby="ajukan" className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
              <h2 id="ajukan" className="text-lg font-semibold text-slate-900">
                {status === 'ditolak' ? 'Ajukan ulang proposal' : 'Ajukan proposal'}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {status === 'ditolak'
                  ? 'Proposal sebelumnya ditolak — perbaiki berdasarkan alasan di atas, lalu ajukan ulang sebagai draft baru. Riwayat penolakan tetap tercatat.'
                  : 'Proposal masih draft sampai diajukan. Setelah diajukan, status menjadi Menunggu Pembimbing dan pembimbing mendapat notifikasi.'}
              </p>
              <form onSubmit={handleAjukan} className="mt-4 space-y-4">
                <p className="text-sm text-slate-600">* wajib diisi</p>
                <div>
                  <label htmlFor="proposal-tujuan" className="mb-1 block text-sm font-medium text-slate-900">
                    Tujuan kegiatan *
                  </label>
                  <textarea id="proposal-tujuan" rows={2} value={tujuan} onChange={(e) => setTujuan(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label htmlFor="proposal-rundown" className="mb-1 block text-sm font-medium text-slate-900">
                    Rundown singkat *
                  </label>
                  <textarea id="proposal-rundown" rows={3} value={rundown} onChange={(e) => setRundown(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label htmlFor="proposal-kebutuhan" className="mb-1 block text-sm font-medium text-slate-900">
                    Kebutuhan (dana, ruangan, peralatan) *
                  </label>
                  <textarea id="proposal-kebutuhan" rows={2} value={kebutuhan} onChange={(e) => setKebutuhan(e.target.value)} className={inputCls} />
                </div>
                {fieldError ? <p className="text-sm font-medium text-red-700">⚠ {fieldError}</p> : null}
                <Button type="submit" disabled={busy}>
                  {busy ? 'Mengajukan…' : 'Ajukan ke pembimbing'}
                </Button>
              </form>
            </section>
          ) : null}

          {/* Keputusan (D13) */}
          {canDecide ? (
            <section aria-labelledby="keputusan" className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
              <h2 id="keputusan" className="text-lg font-semibold text-slate-900">
                Keputusan — {canDecideAsPembimbing ? 'Pembimbing' : labelTahapJurusan(jenis)}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {canDecideAsPembimbing
                  ? `Menyetujui berarti meneruskan proposal ke ${labelTahapJurusan(jenis)} — bukan persetujuan penuh.`
                  : 'Menyetujui berarti persetujuan penuh — proker bisa berjalan.'}
              </p>
              <div className="mt-4">
                <label htmlFor="keputusan-catatan" className="mb-1 block text-sm font-medium text-slate-900">
                  Catatan / alasan {`(wajib bila menolak)`}
                </label>
                <textarea
                  id="keputusan-catatan"
                  rows={3}
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  placeholder="mis. Anggaran belum rinci — lengkapi rincian konsumsi"
                  className={inputCls}
                />
                {decisionError ? <p className="mt-1 text-sm font-medium text-red-700">⚠ {decisionError}</p> : null}
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button type="button" disabled={busy} onClick={() => void handleKeputusan('setuju')}>
                  {canDecideAsPembimbing ? 'Setujui (teruskan)' : 'Setujui'}
                </Button>
                <Button type="button" variant="outline" disabled={busy} onClick={() => void handleKeputusan('tolak')}>
                  Tolak
                </Button>
              </div>
            </section>
          ) : null}

          {!canAjukan && !canDecide && status !== 'disetujui' && status !== 'ditolak' ? (
            <div className="mt-6">
              <EmptyState>
                Proposal ini sedang <strong>{labelProposalStatus(status ?? 'draft', jenis)}</strong>. Keputusan
                berikutnya ada di {status === 'menunggu_pembimbing' ? 'pembimbing' : labelTahapJurusan(jenis)} —
                Anda membaca sebagai {role ?? 'tamu'}.
              </EmptyState>
            </div>
          ) : null}

          {status === 'disetujui' ? (
            <div className="mt-6">
              <EmptyState>Proposal disetujui penuh — proker bisa berjalan. Selamat!</EmptyState>
            </div>
          ) : null}
        </>
      )}
    </main>
  )
}
