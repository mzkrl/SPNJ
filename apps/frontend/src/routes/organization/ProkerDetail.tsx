// SuperPNJ — routes/organization/ProkerDetail.tsx — D-03 Detail Proker.
// Alur D-02 (tugas + progres dihitung), D-05 (anggota mengerjakan tugasnya),
// D-04 (arsip dokumentasi/LPJ), D-07 (pembimbing memantau, baca saja).
// Endpoint: D08 detail, D09 ubah status proker, D10 tambah tugas,
// D11 ubah status tugas, D14 tambah dokumentasi.
// Pola detail design-system §3.2: kembali, judul + lencana, tab
// (Tugas | Dokumentasi), aksi di bawah info utama sesuai peran + status.

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import {
  getProker,
  listAnggota,
  tambahDokumentasi,
  tambahTugas,
  ubahProker,
  ubahTugas,
  unwrapAnggota,
} from './api'
import {
  EmptyState,
  ErrorBox,
  K07Note,
  LoadingSkeleton,
  ProgressBar,
  ProkerStatusBadge,
  ProposalStatusBadge,
  ProposalTimeline,
  formatTanggal,
  formatTanggalWaktu,
  hitungProgres,
  labelTahapJurusan,
  labelTugasStatus,
} from './helpers'
import type { AnggotaOrganisasi, ProkerDetail as ProkerDetailType, TugasProkerStatus } from './types'
import { ROUTES, organisasiDetail, organisasiProkerProposal } from '@/lib/routes'

type Tab = 'tugas' | 'dokumentasi'

/** Label jenis dokumentasi — sama dengan opsi select form tambah dokumentasi. */
const LABEL_JENIS_DOKUMENTASI: Record<string, string> = {
  foto: 'Foto',
  dokumen: 'Dokumen',
  lainnya: 'Lainnya',
}

export default function ProkerDetail() {
  const { prokerId = '' } = useParams()
  const { me } = useAuth()
  const role = me?.role_aktif
  const isPengurus = role === 'pengurus_ormawa'
  const isPembimbing = role === 'dosen'

  const [proker, setProker] = useState<ProkerDetailType | null>(null)
  const [anggotaAktif, setAnggotaAktif] = useState<AnggotaOrganisasi[]>([])
  const [tab, setTab] = useState<Tab>('tugas')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [actionError, setActionError] = useState<unknown>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Form tambah tugas (D10)
  const [tugasJudul, setTugasJudul] = useState('')
  const [tugasPj, setTugasPj] = useState('')
  const [tugasDeadline, setTugasDeadline] = useState('')
  // Form dokumentasi (D14 — tautan teks, bukan upload; panduan §3.6)
  const [dokJudul, setDokJudul] = useState('')
  const [dokUrl, setDokUrl] = useState('')
  const [dokJenis, setDokJenis] = useState<'foto' | 'dokumen' | 'lainnya'>('dokumen')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getProker(prokerId)
      setProker(res.data)
      if (res.data.organisasi_id) {
        try {
          const a = await listAnggota(res.data.organisasi_id)
          setAnggotaAktif(unwrapAnggota(a).filter((m) => m.status_aktif))
        } catch {
          setAnggotaAktif([])
        }
      }
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [prokerId])

  useEffect(() => {
    void load()
  }, [load])

  async function runAction(fn: () => Promise<unknown>, okMsg: string) {
    setActionError(null)
    setNotice(null)
    setBusy(true)
    try {
      await fn()
      setNotice(okMsg)
      await load()
    } catch (e) {
      setActionError(e)
    } finally {
      setBusy(false)
    }
  }

  function handleTambahTugas(e: FormEvent) {
    e.preventDefault()
    if (!tugasJudul.trim() || !tugasPj || !tugasDeadline) {
      setActionError(new Error('Lengkapi judul tugas, penanggung jawab, dan batas waktu.'))
      return
    }
    void runAction(
      () => tambahTugas(prokerId, { judul: tugasJudul.trim(), penanggung_jawab_id: tugasPj, deadline: tugasDeadline }),
      'Tugas ditambahkan.',
    ).then(() => {
      setTugasJudul('')
      setTugasPj('')
      setTugasDeadline('')
    })
  }

  function handleTambahDokumentasi(e: FormEvent) {
    e.preventDefault()
    if (!dokJudul.trim() || !dokUrl.trim()) {
      setActionError(new Error('Lengkapi judul dan tautan berkas dokumentasi.'))
      return
    }
    void runAction(
      () => tambahDokumentasi(prokerId, { judul: dokJudul.trim(), berkas_url: dokUrl.trim(), jenis: dokJenis }),
      'Dokumentasi diarsipkan.',
    ).then(() => {
      setDokJudul('')
      setDokUrl('')
    })
  }

  const tugas = proker?.tugas ?? []
  const selesai = tugas.filter((t) => t.status === 'selesai').length
  const persen = proker?.progres ?? hitungProgres(tugas)
  const jenis = proker?.organisasi?.jenis ?? null
  // D-05: anggota hanya boleh mengubah tugas yang ditugaskan kepadanya.
  // `me.id` adalah user id; bila backend mengirim penanggung_jawab_nama saja,
  // tombol tetap tampil dan backend menolak bila bukan pemilik tugas (403).
  const canEditTugas = (t: { penanggung_jawab_id: string }) =>
    isPengurus || (role === 'mahasiswa' && me?.id === t.penanggung_jawab_id)

  const nextTugasStatus = (s: TugasProkerStatus): TugasProkerStatus | null =>
    s === 'belum' ? 'berjalan' : s === 'berjalan' ? 'selesai' : null

  return (
    <main className="mx-auto max-w-5xl px-4 py-6">
      <Link to={proker?.organisasi_id ? organisasiDetail(proker.organisasi_id) : ROUTES.organisasi} className="text-sm font-medium text-primary-700 hover:underline">
        ← Kembali ke organisasi
      </Link>

      {loading ? (
        <div className="mt-4">
          <LoadingSkeleton label="Memuat detail proker…" />
        </div>
      ) : error || !proker ? (
        <div className="mt-4">
          <ErrorBox error={error ?? new Error('Proker tidak ditemukan.')} onRetry={() => void load()} />
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">{proker.nama}</h1>
              <p className="mt-1 text-slate-600">
                {proker.organisasi?.nama ?? ''}
                {` • ${formatTanggal(proker.tanggal_mulai)} – ${formatTanggal(proker.tanggal_selesai)}`}
                {proker.penanggung_jawab_nama ? ` • PJ: ${proker.penanggung_jawab_nama}` : ''}
                {proker.pembimbing_nama ? ` • Pembimbing: ${proker.pembimbing_nama}` : ''}
              </p>
              {proker.deskripsi ? <p className="mt-2 max-w-2xl text-slate-700">{proker.deskripsi}</p> : null}
            </div>
            <span className="flex flex-wrap gap-2">
              <ProkerStatusBadge status={proker.status} />
              <ProposalStatusBadge status={proker.proposal_status} jenis={jenis} />
            </span>
          </div>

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

          {/* Progres (D-02 langkah 5) + ubah status proker (D09) */}
          <section aria-label="Progres proker" className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
            <ProgressBar persen={persen} selesai={selesai} total={tugas.length} />
            {isPengurus && proker.status === 'rencana' ? (
              <Button
                type="button"
                disabled={busy}
                className="mt-3"
                onClick={() => void runAction(() => ubahProker(prokerId, { status: 'berjalan' }), 'Proker dimulai — status menjadi Berjalan.')}
              >
                Mulai proker (Rencana → Berjalan)
              </Button>
            ) : null}
            {isPengurus && proker.status === 'berjalan' ? (
              <p className="mt-3 text-sm text-slate-600">
                Proker selesai bila semua tugas selesai dan dokumentasi diarsipkan.{' '}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void runAction(() => ubahProker(prokerId, { status: 'selesai' }), 'Proker ditandai Selesai.')}
                >
                  Tandai selesai
                </Button>
              </p>
            ) : null}
            {isPembimbing ? (
              <p className="mt-3 text-sm text-slate-600">
                Anda memantau sebagai pembimbing: progres dan proposal terlihat, tugas/anggota tidak bisa
                diubah.
              </p>
            ) : null}
          </section>

          {/* Proposal — ringkasan + tautan ke halaman proposal (D-03) */}
          <section aria-labelledby="proposal" className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="proposal" className="text-lg font-semibold text-slate-900">
                  Proposal Kegiatan
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Alur persetujuan: Draf → Pembimbing → {labelTahapJurusan(jenis)} → Disetujui. Tidak ada jalan
                  pintas.
                </p>
                <K07Note jenis={jenis} />
              </div>
              <ProposalStatusBadge status={proker.proposal_status} jenis={jenis} />
            </div>
            <div className="mt-4">
              <ProposalTimeline status={proker.proposal_status} jenis={jenis} catatan={proker.proposal_catatan} riwayat={proker.riwayat} />
            </div>
            {proker.proposal_status === 'ditolak' && proker.proposal_catatan ? (
              <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
                Alasan penolakan: {proker.proposal_catatan}
              </p>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild>
                <Link to={organisasiProkerProposal(prokerId)}>
                  {proker.proposal_status === 'draft' ? 'Ajukan proposal' : 'Lihat proposal & keputusan'}
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to={ROUTES.organisasiProposal}>Antrean proposal</Link>
              </Button>
            </div>
          </section>

          {/* Tab Tugas | Dokumentasi */}
          <div className="mt-8 flex gap-1 border-b border-slate-200" role="tablist" aria-label="Detail proker">
            {(
              [
                ['tugas', `Tugas (${tugas.length})`],
                ['dokumentasi', `Dokumentasi (${proker.dokumentasi?.length ?? 0})`],
              ] as [Tab, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={`border-b-2 px-4 py-2 text-base font-medium ${
                  tab === key ? 'border-primary-700 text-primary-700' : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'tugas' ? (
            <section aria-label="Tugas proker" className="mt-4">
              {isPengurus ? (
                <form onSubmit={handleTambahTugas} className="rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="font-semibold text-slate-900">Tambah tugas</h3>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <div>
                      <label htmlFor="tugas-judul" className="mb-1 block text-sm font-medium text-slate-900">
                        Judul tugas *
                      </label>
                      <input
                        id="tugas-judul"
                        value={tugasJudul}
                        onChange={(e) => setTugasJudul(e.target.value)}
                        placeholder="mis. Desain poster"
                        className="h-11 w-full rounded-lg border border-slate-300 px-3 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700"
                      />
                    </div>
                    <div>
                      <label htmlFor="tugas-pj" className="mb-1 block text-sm font-medium text-slate-900">
                        Penanggung jawab *
                      </label>
                      <select
                        id="tugas-pj"
                        value={tugasPj}
                        onChange={(e) => setTugasPj(e.target.value)}
                        className="h-11 w-full rounded-lg border border-slate-300 px-3 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700"
                      >
                        <option value="">— Pilih anggota aktif —</option>
                        {anggotaAktif.map((a) => (
                          <option key={a.id} value={a.mahasiswa_id}>
                            {a.nama ?? 'Nama tidak tersedia'} — {a.jabatan}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="tugas-deadline" className="mb-1 block text-sm font-medium text-slate-900">
                        Batas waktu *
                      </label>
                      <input
                        id="tugas-deadline"
                        type="datetime-local"
                        value={tugasDeadline}
                        onChange={(e) => setTugasDeadline(e.target.value)}
                        className="h-11 w-full rounded-lg border border-slate-300 px-3 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700"
                      />
                    </div>
                  </div>
                  <Button type="submit" disabled={busy} className="mt-3">
                    Tambah tugas
                  </Button>
                </form>
              ) : null}
              {tugas.length === 0 ? (
                <div className="mt-4">
                  <EmptyState>Belum ada tugas untuk proker ini.</EmptyState>
                </div>
              ) : (
                <ul className="mt-4 space-y-2">
                  {tugas.map((t) => {
                    const next = nextTugasStatus(t.status)
                    return (
                      <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
                        <div>
                          <p className="font-medium text-slate-900">{t.judul}</p>
                          <p className="text-sm text-slate-600">
                            {t.penanggung_jawab_nama ?? 'Nama tidak tersedia'} • Batas waktu {formatTanggalWaktu(t.deadline)} • {labelTugasStatus(t.status)}
                          </p>
                        </div>
                        {next && canEditTugas(t) ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              void runAction(
                                () => ubahTugas(t.id, { status: next }),
                                next === 'berjalan' ? 'Tugas mulai dikerjakan.' : 'Tugas selesai — progres proker diperbarui.',
                              )
                            }
                          >
                            {next === 'berjalan' ? 'Mulai kerjakan' : 'Tandai selesai'}
                          </Button>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          ) : (
            <section aria-label="Dokumentasi proker" className="mt-4">
              {isPengurus ? (
                <form onSubmit={handleTambahDokumentasi} className="rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="font-semibold text-slate-900">Arsipkan dokumentasi / laporan pertanggungjawaban (LPJ)</h3>
                  <p className="mt-1 text-sm text-slate-600">
                    Dokumentasi dicatat sebagai tautan — unggah berkas belum tersedia; untuk sekarang tautan saja.
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <div>
                      <label htmlFor="dok-judul" className="mb-1 block text-sm font-medium text-slate-900">
                        Judul *
                      </label>
                      <input
                        id="dok-judul"
                        value={dokJudul}
                        onChange={(e) => setDokJudul(e.target.value)}
                        placeholder="mis. laporan pertanggungjawaban (LPJ) Workshop Web"
                        className="h-11 w-full rounded-lg border border-slate-300 px-3 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700"
                      />
                    </div>
                    <div>
                      <label htmlFor="dok-url" className="mb-1 block text-sm font-medium text-slate-900">
                        Tautan berkas *
                      </label>
                      <input
                        id="dok-url"
                        type="url"
                        value={dokUrl}
                        onChange={(e) => setDokUrl(e.target.value)}
                        placeholder="https://…"
                        className="h-11 w-full rounded-lg border border-slate-300 px-3 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700"
                      />
                    </div>
                    <div>
                      <label htmlFor="dok-jenis" className="mb-1 block text-sm font-medium text-slate-900">
                        Jenis *
                      </label>
                      <select
                        id="dok-jenis"
                        value={dokJenis}
                        onChange={(e) => setDokJenis(e.target.value as 'foto' | 'dokumen' | 'lainnya')}
                        className="h-11 w-full rounded-lg border border-slate-300 px-3 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700"
                      >
                        <option value="foto">Foto</option>
                        <option value="dokumen">Dokumen</option>
                        <option value="lainnya">Lainnya</option>
                      </select>
                    </div>
                  </div>
                  <Button type="submit" disabled={busy} className="mt-3">
                    Arsipkan
                  </Button>
                </form>
              ) : null}
              {(proker.dokumentasi?.length ?? 0) === 0 ? (
                <div className="mt-4">
                  <EmptyState>Belum ada dokumentasi yang diarsipkan untuk proker ini.</EmptyState>
                </div>
              ) : (
                <ul className="mt-4 space-y-2">
                  {proker.dokumentasi?.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
                      <div>
                        <p className="font-medium text-slate-900">{d.judul}</p>
                        <p className="text-sm text-slate-600">
                          {LABEL_JENIS_DOKUMENTASI[d.jenis] ?? d.jenis} {d.created_at ? `• ${formatTanggalWaktu(d.created_at)}` : ''}
                        </p>
                      </div>
                      <a
                        href={d.berkas_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-medium text-primary-700 hover:underline"
                      >
                        Buka berkas →
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </main>
  )
}
