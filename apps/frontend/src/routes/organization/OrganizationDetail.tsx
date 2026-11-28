// SuperPNJ — routes/organization/OrganizationDetail.tsx — D-02 Detail Organisasi.
// Alur D-01 (baca direktori + struktur), D-06 (anggota membaca tanpa hak ubah),
// D-01 langkah 2–4 (pengurus kelola anggota, D04/D05) + daftar proker (D06).
// Endpoint: D02 detail, D03 anggota, D04 tambah anggota, D05 ubah/nonaktifkan,
// D06 daftar proker organisasi itu.
// Pola detail design-system §3.2: tombol kembali, judul + lencana, tab
// (Anggota | Proker), aksi di bawah info utama sesuai peran + status.
// RBAC UI: tombol kelola anggota + buat proker HANYA untuk peran `pengurus_ormawa`.
// Penegakan sebenarnya di backend (403) — UI hanya menyembunyikan tombol.

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ROLE_LABELS, useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { getOrganisasi, isAksesTerbatasError, listAnggota, listDokumentasiOrganisasi, listProker, tambahAnggota, ubahAnggota, unwrapAnggota } from './api'
import {
  AksesTerbatasNotice,
  EmptyState,
  ErrorBox,
  LoadingSkeleton,
  PESAN_AKSES_TERBATAS_ANGGOTA_PROKER,
  PESAN_AKSES_TERBATAS_DOKUMENTASI,
  ProgressBar,
  ProkerStatusBadge,
  ProposalStatusBadge,
  formatTanggal,
  hitungProgres,
  labelDokumentasiJenis,
} from './helpers'
import type { AnggotaOrganisasi, Dokumentasi, Organisasi, Proker } from './types'
import { ORGANISASI_JENIS_LABEL } from './types'
import { ROUTES, organisasiProkerBaru, organisasiProkerDetail } from '@/lib/routes'

type Tab = 'anggota' | 'proker' | 'dokumentasi'

export default function OrganizationDetail() {
  const { id = '' } = useParams()
  const { me } = useAuth()
  const isPengurus = me?.role_aktif === 'pengurus_ormawa'

  const [org, setOrg] = useState<Organisasi | null>(null)
  const [anggota, setAnggota] = useState<AnggotaOrganisasi[]>([])
  const [proker, setProker] = useState<Proker[]>([])
  const [dokumentasi, setDokumentasi] = useState<Dokumentasi[]>([])
  const [tab, setTab] = useState<Tab>('anggota')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  // Error per seksi terbatas (anggota/proker/dokumentasi): 403 untuk peran
  // yang bukan pengurus/anggota org ini (mis. pengelola fasilitas) adalah
  // penolakan RBAC yang benar — seksi itu menampilkan pemberitahuan yang
  // jelas, BUKAN mematikan seluruh halaman (putaran perbaikan 2, 28 Nov 2026).
  const [anggotaError, setAnggotaError] = useState<unknown>(null)
  const [prokerError, setProkerError] = useState<unknown>(null)
  const [dokumentasiError, setDokumentasiError] = useState<unknown>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [formError, setFormError] = useState<unknown>(null)
  const [saving, setSaving] = useState(false)

  // Form tambah anggota (D04) — D-01 langkah 2.
  const [mahasiswaId, setMahasiswaId] = useState('')
  const [jabatan, setJabatan] = useState('')
  const [periode, setPeriode] = useState('2025/2026')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    setAnggotaError(null)
    setProkerError(null)
    setDokumentasiError(null)
    // D02 (detail organisasi) TERBUKA untuk semua peran yang login — muat
    // dulu; hanya bila ini gagal, seluruh halaman menampilkan error.
    let o: Awaited<ReturnType<typeof getOrganisasi>>
    try {
      o = await getOrganisasi(id)
    } catch (e) {
      setError(e)
      setLoading(false)
      return
    }
    setOrg(o.data)
    // Anggota/proker/dokumentasi dibatasi per peran (D03/D06/dokumentasi
    // organisasi): satu seksi boleh 403 tanpa mematikan halaman — tiap
    // seksi menanganinya sendiri (lihat render di bawah).
    const [a, p, d] = await Promise.allSettled([
      listAnggota(id),
      listProker({ organisasi_id: id }),
      listDokumentasiOrganisasi(id),
    ])
    if (a.status === 'fulfilled') setAnggota(unwrapAnggota(a.value))
    else setAnggotaError(a.reason)
    if (p.status === 'fulfilled') setProker(p.value.data)
    else setProkerError(p.reason)
    if (d.status === 'fulfilled') setDokumentasi(d.value.data)
    else setDokumentasiError(d.reason)
    setLoading(false)
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  const reloadAnggota = useCallback(async () => {
    try {
      const a = await listAnggota(id)
      setAnggota(unwrapAnggota(a))
    } catch (e) {
      setFormError(e)
    }
  }, [id])

  async function handleTambahAnggota(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    setNotice(null)
    if (!mahasiswaId.trim() || !jabatan.trim() || !/^\d{4}\/\d{4}$/.test(periode.trim())) {
      setFormError(new Error('Lengkapi nama/NIM mahasiswa, jabatan, dan periode (format 2025/2026).'))
      return
    }
    setSaving(true)
    try {
      await tambahAnggota(id, { mahasiswa_id: mahasiswaId.trim(), jabatan: jabatan.trim(), periode: periode.trim() })
      setNotice('Anggota baru ditambahkan.')
      setMahasiswaId('')
      setJabatan('')
      await reloadAnggota()
    } catch (err) {
      setFormError(err)
    } finally {
      setSaving(false)
    }
  }

  async function handleUbahAnggota(a: AnggotaOrganisasi, patch: { jabatan?: string; status_aktif?: boolean }) {
    setFormError(null)
    setNotice(null)
    try {
      await ubahAnggota(id, a.id, patch)
      setNotice(
        patch.status_aktif === false
          ? `${a.nama ?? 'Anggota'} dinonaktifkan — riwayat prokernya tetap tercatat.`
          : 'Jabatan anggota diperbarui.',
      )
      await reloadAnggota()
    } catch (err) {
      setFormError(err)
    }
  }

  const anggotaAktif = anggota.filter((a) => a.status_aktif)
  /** Nama proker per id — untuk tab Dokumentasi (nama proker tiap arsip). */
  const prokerById = new Map(proker.map((p) => [p.id, p.nama]))
  // Struktur (D-01 langkah 1): jabatan inti diutamakan, sisanya mengikuti.
  const strukturOrder = ['Ketua', 'Wakil Ketua', 'Sekretaris', 'Bendahara']
  const struktur = [...anggotaAktif].sort((a, b) => {
    const ia = strukturOrder.findIndex((s) => a.jabatan.toLowerCase().includes(s.toLowerCase()))
    const ib = strukturOrder.findIndex((s) => b.jabatan.toLowerCase().includes(s.toLowerCase()))
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
  })

  return (
    <main className="mx-auto max-w-5xl px-4 py-6">
      <Link to={ROUTES.organisasi} className="text-sm font-medium text-primary-700 hover:underline">
        ← Kembali ke Direktori Organisasi
      </Link>

      {loading ? (
        <div className="mt-4">
          <LoadingSkeleton label="Memuat detail organisasi…" />
        </div>
      ) : error || !org ? (
        <div className="mt-4">
          <ErrorBox error={error ?? new Error('Organisasi tidak ditemukan.')} onRetry={() => void load()} />
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">{org.nama}</h1>
              <p className="mt-1 text-slate-600">
                {ORGANISASI_JENIS_LABEL[org.jenis] ?? org.jenis}
                {org.jurusan ? ` • ${org.jurusan}` : ''}
                {org.pembimbing_nama ? ` • Pembimbing: ${org.pembimbing_nama}` : ''}
              </p>
              {org.deskripsi ? <p className="mt-2 max-w-2xl text-slate-700">{org.deskripsi}</p> : null}
            </div>
            <span
              title={ORGANISASI_JENIS_LABEL[org.jenis]}
              className="rounded-full bg-blue-100 px-2.5 py-1 text-sm font-medium text-blue-800"
            >
              {ORGANISASI_JENIS_LABEL[org.jenis] ?? org.jenis}
            </span>
          </div>

          {notice ? (
            <p role="status" className="mt-4 rounded-lg bg-green-50 px-4 py-2 text-sm font-medium text-green-800">
              {notice}
            </p>
          ) : null}
          {formError ? (
            <div className="mt-4">
              <ErrorBox error={formError} />
            </div>
          ) : null}

          {/* Struktur pengurus (D-01 langkah 1) — datanya dari daftar anggota,
              jadi ikut terbatas untuk peran yang bukan pengurus/anggota org ini. */}
          <section aria-labelledby="struktur" className="mt-6">
            <h2 id="struktur" className="text-lg font-semibold text-slate-900">
              Struktur Pengurus
            </h2>
            {anggotaError && isAksesTerbatasError(anggotaError) ? (
              <div className="mt-2">
                <AksesTerbatasNotice pesan={PESAN_AKSES_TERBATAS_ANGGOTA_PROKER} />
              </div>
            ) : anggotaError ? (
              <div className="mt-2">
                <ErrorBox error={anggotaError} onRetry={() => void load()} />
              </div>
            ) : struktur.length === 0 ? (
              <EmptyState>Belum ada anggota aktif yang tercatat.</EmptyState>
            ) : (
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {struktur.slice(0, 8).map((a) => (
                  <li key={a.id} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3">
                    <span
                      aria-hidden="true"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-800"
                    >
                      {(a.nama ?? '?').slice(0, 1).toUpperCase()}
                    </span>
                    <div>
                      <p className="font-medium text-slate-900">{a.nama ?? 'Nama belum tersedia'}</p>
                      <p className="text-sm text-slate-600">
                        {a.jabatan} • Periode {a.periode}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Tab Anggota | Proker | Dokumentasi */}
          <div className="mt-8 flex gap-1 border-b border-slate-200" role="tablist" aria-label="Detail organisasi">
            {(
              [
                ['anggota', `Anggota (${anggotaAktif.length} aktif)`],
                ['proker', `Proker (${proker.length})`],
                ['dokumentasi', dokumentasiError ? 'Dokumentasi' : `Dokumentasi (${dokumentasi.length})`],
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

          {tab === 'anggota' ? (
            <section aria-label="Daftar anggota" className="mt-4">
              {anggotaError ? (
                isAksesTerbatasError(anggotaError) ? (
                  <AksesTerbatasNotice pesan={PESAN_AKSES_TERBATAS_ANGGOTA_PROKER} />
                ) : (
                  <ErrorBox error={anggotaError} onRetry={() => void load()} />
                )
              ) : (
                <>
              {isPengurus ? (
                <form onSubmit={handleTambahAnggota} className="rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="font-semibold text-slate-900">Tambah anggota</h3>
                  <p className="mt-1 text-sm text-slate-600">
                    Mahasiswa yang ditambahkan akan melihat organisasi ini di daftarnya.
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <div>
                      <label htmlFor="mahasiswa-id" className="mb-1 block text-sm font-medium text-slate-900">
                        Mahasiswa (NIM atau nama) *
                      </label>
                      <input
                        id="mahasiswa-id"
                        value={mahasiswaId}
                        onChange={(e) => setMahasiswaId(e.target.value)}
                        placeholder="mis. 23121000 — Andi Pratama"
                        className="h-11 w-full rounded-lg border border-slate-300 px-3 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700"
                      />
                      <p className="mt-1 text-sm text-slate-500">
                        Pemilihan mahasiswa belum tersedia di sini — tulis NIM atau nama mahasiswa.
                      </p>
                    </div>
                    <div>
                      <label htmlFor="jabatan" className="mb-1 block text-sm font-medium text-slate-900">
                        Jabatan *
                      </label>
                      <input
                        id="jabatan"
                        value={jabatan}
                        onChange={(e) => setJabatan(e.target.value)}
                        placeholder="mis. Anggota Divisi Acara"
                        className="h-11 w-full rounded-lg border border-slate-300 px-3 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700"
                      />
                    </div>
                    <div>
                      <label htmlFor="periode" className="mb-1 block text-sm font-medium text-slate-900">
                        Periode *
                      </label>
                      <input
                        id="periode"
                        value={periode}
                        onChange={(e) => setPeriode(e.target.value)}
                        placeholder="2025/2026"
                        className="h-11 w-full rounded-lg border border-slate-300 px-3 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700"
                      />
                    </div>
                  </div>
                  <Button type="submit" disabled={saving} className="mt-3">
                    {saving ? 'Menambahkan…' : 'Tambah anggota'}
                  </Button>
                </form>
              ) : (
                <p className="rounded-lg bg-slate-50 px-4 py-2 text-sm text-slate-600">
                  Hanya pengurus organisasi ini yang bisa mengelola anggota. Anda membaca sebagai{' '}
                  {me ? ROLE_LABELS[me.role_aktif] : 'Tamu'}.
                </p>
              )}

              {anggota.length === 0 ? (
                <div className="mt-4">
                  <EmptyState>Belum ada anggota yang tercatat untuk organisasi ini.</EmptyState>
                </div>
              ) : (
                <ul className="mt-4 space-y-2">
                  {anggota.map((a) => (
                    <li
                      key={a.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${
                        a.status_aktif ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-70'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span
                          aria-hidden="true"
                          className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-800"
                        >
                          {(a.nama ?? '?').slice(0, 1).toUpperCase()}
                        </span>
                        <div>
                          <p className="font-medium text-slate-900">
                            {a.nama ?? 'Nama belum tersedia'}
                            {a.nim ? <span className="ml-2 text-sm font-normal text-slate-500">{a.nim}</span> : null}
                          </p>
                          <p className="text-sm text-slate-600">
                            {a.jabatan} • Periode {a.periode} • {a.status_aktif ? 'Aktif' : 'Nonaktif'}
                          </p>
                        </div>
                      </div>
                      {isPengurus && a.status_aktif ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleUbahAnggota(a, { status_aktif: false })}
                        >
                          Nonaktifkan
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-3 text-sm text-slate-500">
                Anggota dinonaktifkan, bukan dihapus — riwayat proker yang merujuknya tetap ada.
              </p>
                </>
              )}
            </section>
          ) : tab === 'proker' ? (
            <section aria-label="Daftar proker" className="mt-4">
              {prokerError ? (
                isAksesTerbatasError(prokerError) ? (
                  <AksesTerbatasNotice pesan={PESAN_AKSES_TERBATAS_ANGGOTA_PROKER} />
                ) : (
                  <ErrorBox error={prokerError} onRetry={() => void load()} />
                )
              ) : (
                <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-slate-900">Program kerja</h3>
                {isPengurus ? (
                  <Button asChild>
                    <Link to={organisasiProkerBaru(org.id)}>+ Buat proker</Link>
                  </Button>
                ) : null}
              </div>
              {proker.length === 0 ? (
                <div className="mt-4">
                  <EmptyState>Belum ada proker untuk organisasi ini.</EmptyState>
                </div>
              ) : (
                <ul className="mt-4 space-y-3">
                  {proker.map((p) => {
                    const persen = p.progres ?? 0
                    return (
                      <li key={p.id}>
                        <Link
                          to={organisasiProkerDetail(p.id)}
                          className="block rounded-xl border border-slate-200 bg-white p-4 hover:border-primary-700 focus-visible:outline-2 focus-visible:outline-primary-700"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <h4 className="text-base font-semibold text-slate-900">{p.nama}</h4>
                            <span className="flex flex-wrap gap-2">
                              <ProkerStatusBadge status={p.status} />
                              <ProposalStatusBadge status={p.proposal_status} jenis={org.jenis} />
                            </span>
                          </div>
                          <p className="mt-1 text-sm text-slate-600">
                            {formatTanggal(p.tanggal_mulai)} – {formatTanggal(p.tanggal_selesai)}
                            {p.penanggung_jawab_nama ? ` • PJ: ${p.penanggung_jawab_nama}` : ''}
                          </p>
                          <div className="mt-3">
                            <ProgressBar persen={persen} />
                          </div>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
              <p className="mt-3 text-sm text-slate-500">
                Progres dihitung dari tugas yang selesai.
              </p>
                </>
              )}
            </section>
          ) : (
            <section aria-label="Dokumentasi organisasi" className="mt-4">
              <h3 className="font-semibold text-slate-900">Dokumentasi kegiatan</h3>
              <p className="mt-1 text-sm text-slate-600">
                Arsip foto dan dokumen (mis. LPJ) dari seluruh proker organisasi ini.
              </p>
              {dokumentasiError ? (
                isAksesTerbatasError(dokumentasiError) ? (
                  <div className="mt-4">
                    <AksesTerbatasNotice pesan={PESAN_AKSES_TERBATAS_DOKUMENTASI} />
                  </div>
                ) : (
                  <div className="mt-4">
                    <ErrorBox error={dokumentasiError} onRetry={() => void load()} />
                  </div>
                )
              ) : dokumentasi.length === 0 ? (
                <div className="mt-4">
                  <EmptyState>Belum ada dokumentasi untuk organisasi ini.</EmptyState>
                </div>
              ) : (
                <ul className="mt-4 space-y-3">
                  {dokumentasi.map((d) => {
                    const prokerNama = prokerById.get(d.proker_id)
                    return (
                      <li key={d.id} className="rounded-xl border border-slate-200 bg-white p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h4 className="text-base font-semibold text-slate-900">{d.judul}</h4>
                          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-sm font-medium text-slate-700">
                            {labelDokumentasiJenis(d.jenis)}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-slate-600">
                          {prokerNama ? `Proker: ${prokerNama}` : null}
                          {prokerNama && d.created_at ? ' • ' : null}
                          {d.created_at ? formatTanggal(d.created_at) : null}
                        </p>
                        <a
                          href={d.berkas_url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-2 inline-block text-sm font-medium text-primary-700 hover:underline"
                        >
                          Buka berkas →
                        </a>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </main>
  )
}
