// SuperPNJ — routes/complaint/ComplaintDetail.tsx — detail + tracking (C-02/C-04)
// + triase petugas/admin (C-03/C-04/C-05/C-06).
//  - Tracking: timeline vertikal (design-system §3.3) dari `riwayat`
//    (laporan_update): tiap baris status baru + penulis + pesan + waktu.
//    Langkah yang belum terjadi tampil abu-abu "(menunggu)".
//  - Triase (server tetap menegakkan RBAC; UI hanya menyembunyikan):
//    * C104 ubah status — maju saja (NEXT_STATUS); `pesan` WAJIB karena
//      setiap perubahan status wajib disertai satu laporan_update (P0-05).
//      `ditolak` wajib alasan; `ditindaklanjuti` wajib petugas_id + ETA
//      dianjurkan (C-04). `selesai`/`ditolak` terminal — tidak ada aksi lagi.
//      Hanya admin_jurusan + super_admin (guard C104 backend) —
//      pengelola_fasilitas tidak ditampilkan form ini karena PATCH-nya
//      selalu 403. Petugas dipilih dari picker (GET /laporan/petugas),
//      bukan nama bebas: C104 wajib UUID staf.
//    * C105 tulis update tanpa ubah status (C-06) — pesan + ETA/foto opsional.
//      Untuk admin_jurusan + pengelola_fasilitas + super_admin (guard C105).
//  - Peran tanpa akses baca (mis. panitia_event) tidak mendapat ErrorBox
//    merah mentah: 403 detail diganti pesan peran yang jelas (putaran 2 #15).
//  - Foto sesudah (C-05) diunggah lewat form C104/C105 sebagai lampiran
//    (field lampiran_url) — memakai proxy yang sama seperti foto laporan.
//  - "Konfirmasi selesai" pelapor (C-02 langkah 3) TIDAK ada endpointnya di
//    OpenAPI — sengaja tidak dibuat (lihat README.md).
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { ROLE_LABELS, useAuth } from '@/lib/auth'
import { addLaporanUpdate, changeLaporanStatus, getLaporan, listPetugas, uploadPhoto, UploadUnavailableError } from './api'
import { ErrorBox } from './ErrorBox'
import { validatePhotoFile } from './photo'
import { StatusBadge } from './StatusBadge'
import {
  bolehMengubahStatusLaporan, bolehMelihatDaftarLaporan, bolehMenulisUpdateLaporan, formatTanggal, KATEGORI_LABEL, NEXT_STATUS, STATUS_LABEL, TIMELINE_STEPS,
  type LaporanDetail, type LaporanStatus, type Petugas,
} from './types'
import { ROUTES } from '@/lib/routes'

const inputCls =
  'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700'

function isHttpUrl(v: string | null | undefined): v is string {
  return !!v && (v.startsWith('http://') || v.startsWith('https://') || v.startsWith('/'))
}

export function ComplaintDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { me } = useAuth()
  const role = me?.role_aktif
  // Putaran 2 #3: super_admin ikut triase (C104 guard backend sudah
  // mengizinkannya; sebelumnya UI menyembunyikan form untuk super_admin).
  // Form ubah status dan form kabar terbaru dipisah mengikuti guard backend:
  // C104 hanya admin_jurusan + super_admin, C105 tambah pengelola.
  const canChangeStatus = bolehMengubahStatusLaporan(role)
  const canAddUpdate = bolehMenulisUpdateLaporan(role)

  const [detail, setDetail] = useState<LaporanDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)

  const [targetStatus, setTargetStatus] = useState<LaporanStatus | ''>('')
  const [pesan, setPesan] = useState('')
  const [petugasId, setPetugasId] = useState('')
  const [eta, setEta] = useState('')
  const [alasan, setAlasan] = useState('')
  const [afterPhoto, setAfterPhoto] = useState<File | null>(null)
  const [triageError, setTriageError] = useState<unknown>(null)
  const [triageBusy, setTriageBusy] = useState(false)
  const [triageFieldError, setTriageFieldError] = useState<string | null>(null)

  const [updatePesan, setUpdatePesan] = useState('')
  const [updateEta, setUpdateEta] = useState('')
  const [updateError, setUpdateError] = useState<unknown>(null)
  const [updateBusy, setUpdateBusy] = useState(false)
  const [updateDone, setUpdateDone] = useState(false)

  // Daftar petugas untuk picker assign (C104) — dimuat sekali untuk peran
  // yang boleh ubah status; nama bebas tidak pernah lolos validasi UUID.
  const [petugasList, setPetugasList] = useState<Petugas[]>([])
  const [petugasLoading, setPetugasLoading] = useState(false)
  const [petugasError, setPetugasError] = useState(false)

  useEffect(() => {
    if (!canChangeStatus) return
    let batal = false
    setPetugasLoading(true)
    setPetugasError(false)
    listPetugas()
      .then((list) => {
        if (!batal) setPetugasList(list)
      })
      .catch(() => {
        if (!batal) setPetugasError(true)
      })
      .finally(() => {
        if (!batal) setPetugasLoading(false)
      })
    return () => {
      batal = true
    }
  }, [canChangeStatus])

  const load = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)
    try {
      setDetail(await getLaporan(id))
    } catch (err) {
      setError(err)
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  const nextOptions = detail ? NEXT_STATUS[detail.status] : []

  const handleStatusSubmit = useCallback(
    async (ev: FormEvent) => {
      ev.preventDefault()
      if (!detail || !targetStatus) return
      setTriageError(null)
      setTriageFieldError(null)
      if (!pesan.trim()) {
        setTriageFieldError('Pesan wajib diisi — setiap perubahan status harus disertai pesan.')
        return
      }
      if (targetStatus === 'ditolak' && !alasan.trim()) {
        setTriageFieldError('Alasan penolakan wajib diisi.')
        return
      }
      if (targetStatus === 'ditindaklanjuti' && !petugasId.trim()) {
        setTriageFieldError('Petugas wajib diisi saat status menjadi Ditindaklanjuti.')
        return
      }
      setTriageBusy(true)
      try {
        let lampiranUrl: string | null = null
        if (afterPhoto) {
          try {
            lampiranUrl = await uploadPhoto(afterPhoto)
          } catch (err) {
            if (!(err instanceof UploadUnavailableError)) throw err
            // P0-10: foto sesudah gagal diunggah bukan alasan membatalkan penyelesaian.
          }
        }
        // Foto sesudah (C-05): skema C104 di OpenAPI TIDAK punya field
        // lampiran — jadi foto dilampirkan lewat C105 SETELAH status berubah
        // (update ke-2, status tetap). Bila C105 menolak karena laporan sudah
        // terminal, status `selesai` tetap sah; foto dicatat di README.
        await changeLaporanStatus(detail.id, {
          status: targetStatus,
          pesan: pesan.trim(),
          ...(targetStatus === 'ditindaklanjuti' ? { petugas_id: petugasId.trim() } : {}),
          ...(eta ? { eta: new Date(eta).toISOString() } : {}),
          ...(targetStatus === 'ditolak' ? { alasan_penolakan: alasan.trim() } : {}),
        })
        if (lampiranUrl) {
          try {
            await addLaporanUpdate(detail.id, { pesan: 'Foto sesudah perbaikan.', lampiran_url: lampiranUrl })
          } catch {
            // Status sudah `selesai` — kegagalan melampirkan foto tidak
            // membatalkan penyelesaian; dicatat di README sebagai gap C104.
          }
        }
        setPesan('')
        setPetugasId('')
        setEta('')
        setAlasan('')
        setAfterPhoto(null)
        setTargetStatus('')
        await load()
      } catch (err) {
        setTriageError(err)
      } finally {
        setTriageBusy(false)
      }
    },
    [detail, targetStatus, pesan, petugasId, eta, alasan, afterPhoto, load],
  )

  const handleUpdateSubmit = useCallback(
    async (ev: FormEvent) => {
      ev.preventDefault()
      if (!detail || !updatePesan.trim()) return
      setUpdateError(null)
      setUpdateDone(false)
      setUpdateBusy(true)
      try {
        await addLaporanUpdate(detail.id, {
          pesan: updatePesan.trim(),
          ...(updateEta ? { eta: new Date(updateEta).toISOString() } : {}),
        })
        setUpdatePesan('')
        setUpdateEta('')
        setUpdateDone(true)
        await load()
      } catch (err) {
        setUpdateError(err)
      } finally {
        setUpdateBusy(false)
      }
    },
    [detail, updatePesan, updateEta, load],
  )

  if (loading) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-6" aria-label="Memuat detail laporan…">
        <div className="h-8 w-2/3 animate-pulse rounded bg-slate-100" />
        <div className="mt-4 h-48 animate-pulse rounded-xl bg-slate-100" />
      </main>
    )
  }

  if (error || !detail) {
    // Putaran 2 #15: 403 = peran aktif tidak boleh membaca laporan (mis.
    // panitia_event) — tampilkan pesan peran yang jelas, bukan ErrorBox
    // merah mentah ("Peran ini tidak boleh melihat detail laporan").
    // 404/500 tetap lewat ErrorBox (laporan tidak ada / gangguan server).
    if (error instanceof ApiError && error.status === 403) {
      const bisaLihatDaftar = bolehMelihatDaftarLaporan(role)
      return (
        <main className="mx-auto max-w-3xl px-4 py-6">
          <h1 className="text-2xl font-semibold">Detail Laporan</h1>
          <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <p className="text-base font-medium">Detail laporan tidak tersedia untuk peran Anda.</p>
            <p className="mt-2 text-base text-slate-600">
              Kamu masuk sebagai {role ? ROLE_LABELS[role] : 'Tidak diketahui'} — laporan pengaduan hanya bisa dibuka oleh Mahasiswa,
              Dosen, Admin Jurusan, Pengelola Fasilitas, Pengurus Ormawa, dan Admin Utama. Laporan pengaduan hanya bisa dibuat oleh
              mahasiswa dan ditangani Admin Jurusan beserta petugas terkait.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              {bisaLihatDaftar && (
                <Button onClick={() => navigate(ROUTES.pengaduan)}>Lihat daftar laporan</Button>
              )}
              <Button variant="outline" onClick={() => navigate(ROUTES.dashboard)}>
                Kembali ke Dashboard
              </Button>
            </div>
          </div>
        </main>
      )
    }
    return (
      <main className="mx-auto max-w-3xl px-4 py-6">
        <Button variant="outline" onClick={() => navigate(ROUTES.pengaduan)}>
          ← Kembali ke daftar
        </Button>
        <ErrorBox error={error ?? new Error('Laporan tidak ditemukan.')} className="mt-4" />
      </main>
    )
  }

  const riwayatByStatus = new Map(detail.riwayat.map((u) => [u.status_baru, u]))
  const rejected = detail.riwayat.find((u) => u.status_baru === 'ditolak')
  const isTerminal = detail.status === 'selesai' || detail.status === 'ditolak'

  return (
    <main className="mx-auto max-w-3xl px-4 py-6">
      <Button variant="outline" onClick={() => navigate(ROUTES.pengaduan)}>
        ← Kembali ke daftar
      </Button>

      <div className="mt-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">
            {KATEGORI_LABEL[detail.kategori]} — {detail.lokasi}
          </h1>
          <StatusBadge status={detail.status} />
        </div>
        <dl className="mt-4 grid gap-2 text-base sm:grid-cols-2">
          <div>
            <dt className="font-medium text-slate-500">Kategori</dt>
            <dd>{KATEGORI_LABEL[detail.kategori]}</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-500">Lokasi</dt>
            <dd>{detail.lokasi}</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-500">Dibuat</dt>
            <dd>{formatTanggal(detail.created_at)}</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-500">Penanggung jawab</dt>
            <dd>{detail.petugas_nama ?? (detail.petugas_id ? 'Petugas belum tercatat' : 'Belum ditugaskan')}</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-500">Perkiraan selesai</dt>
            <dd>{formatTanggal(detail.eta)}</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-500">Pelapor</dt>
            <dd>{detail.pelapor_nama ?? 'Pelapor (nama disembunyikan bila bukan petugas)'}</dd>
          </div>
        </dl>
        <div className="mt-4">
          <h2 className="font-medium text-slate-500">Deskripsi</h2>
          <p className="mt-1 whitespace-pre-wrap text-base">{detail.deskripsi}</p>
        </div>
        {detail.alasan_penolakan && (
          <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-base text-red-800">
            Ditolak: {detail.alasan_penolakan}. Laporan yang ditolak tidak bisa diubah lagi — buat laporan baru dengan merujuk laporan ini di
            deskripsi.
          </p>
        )}
        {detail.foto_url && (
          <figure className="mt-4">
            <figcaption className="font-medium text-slate-500">Foto laporan</figcaption>
            {isHttpUrl(detail.foto_url) ? (
              <img src={detail.foto_url} alt="Foto laporan" className="mt-1 max-h-80 rounded-lg border border-slate-200 object-contain" />
            ) : (
              <p className="mt-1 text-sm text-slate-500">Foto tersimpan, tetapi belum bisa ditampilkan di sini.</p>
            )}
          </figure>
        )}
        {detail.foto_sesudah_url && (
          <figure className="mt-4">
            <figcaption className="font-medium text-slate-500">Foto sesudah perbaikan</figcaption>
            {isHttpUrl(detail.foto_sesudah_url) ? (
              <img
                src={detail.foto_sesudah_url}
                alt="Foto sesudah perbaikan"
                className="mt-1 max-h-80 rounded-lg border border-slate-200 object-contain"
              />
            ) : (
              <p className="mt-1 text-sm text-slate-500">Foto tersimpan, tetapi belum bisa ditampilkan di sini.</p>
            )}
          </figure>
        )}
      </div>

      <section aria-label="Riwayat status" className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Lacak Status</h2>
        <ol className="mt-4 space-y-4 border-l-2 border-slate-200 pl-4">
          {TIMELINE_STEPS.map((step) => {
            const update = riwayatByStatus.get(step)
            const done = !!update
            const current = detail.status === step
            return (
              <li key={step} className="relative">
                <span
                  aria-hidden
                  className={`absolute -left-[21px] top-1.5 size-3 rounded-full border-2 ${
                    done ? 'border-emerald-600 bg-emerald-600' : current ? 'border-primary-700 bg-primary-700' : 'border-slate-300 bg-white'
                  }`}
                />
                <p className={`text-base font-medium ${done || current ? '' : 'text-slate-400'}`}>
                  {STATUS_LABEL[step]}
                  {done ? '' : current ? ' — sedang diproses' : ' (menunggu)'}
                </p>
                {update && (
                  <p className="text-base text-slate-600">
                    {formatTanggal(update.created_at)} — oleh {update.penulis_nama ?? 'Pengguna'}
                  </p>
                )}
                {update && <p className="text-base">{update.pesan}</p>}
              </li>
            )
          })}
          {rejected && (
            <li className="relative">
              <span aria-hidden className="absolute -left-[21px] top-1.5 size-3 rounded-full border-2 border-red-600 bg-red-600" />
              <p className="text-base font-medium">Ditolak</p>
              <p className="text-base text-slate-600">
                {formatTanggal(rejected.created_at)} — oleh {rejected.penulis_nama ?? 'Pengguna'}
              </p>
              <p className="text-base">{rejected.pesan}</p>
            </li>
          )}
        </ol>
        {detail.riwayat.length === 0 && (
          <p className="mt-3 text-base text-slate-600">Belum ada kabar terbaru — laporan baru saja diajukan.</p>
        )}
      </section>

      {canChangeStatus && !isTerminal && (
        <section aria-label="Penilaian awal petugas" className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold">Penilaian Awal Petugas</h2>
          <form onSubmit={handleStatusSubmit} noValidate className="mt-4">
            <label htmlFor="target-status" className="block text-base font-medium">
              Ubah status ke *
            </label>
            <select
              id="target-status"
              value={targetStatus}
              onChange={(e) => setTargetStatus(e.target.value as LaporanStatus)}
              className={inputCls}
            >
              <option value="">Pilih status berikutnya…</option>
              {nextOptions.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
            <p className="mt-1 text-sm text-slate-500">
              Status hanya bisa maju: diajukan → diverifikasi → ditindaklanjuti → selesai (atau ditolak beralasan).
            </p>

            {targetStatus === 'ditindaklanjuti' && (
              <>
                <div className="mt-4">
                  <label htmlFor="petugas-id" className="block text-base font-medium">
                    Petugas yang ditugaskan *
                  </label>
                  <select
                    id="petugas-id"
                    value={petugasId}
                    onChange={(e) => setPetugasId(e.target.value)}
                    disabled={petugasLoading}
                    className={inputCls}
                  >
                    <option value="">{petugasLoading ? 'Memuat daftar petugas…' : 'Pilih petugas…'}</option>
                    {petugasList.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nama}
                        {p.jabatan ? ` — ${p.jabatan}` : ''}
                        {p.unit ? ` (${p.unit})` : ''}
                      </option>
                    ))}
                  </select>
                  {petugasError ? (
                    <p className="mt-1 text-sm font-medium text-red-700">
                      Daftar petugas tidak bisa dimuat — muat ulang halaman dan coba lagi.
                    </p>
                  ) : !petugasLoading && petugasList.length === 0 ? (
                    <p className="mt-1 text-sm text-slate-500">Belum ada petugas terdaftar — hubungi admin untuk menambahkan petugas.</p>
                  ) : (
                    <p className="mt-1 text-sm text-slate-500">Pilih petugas yang menangani laporan ini.</p>
                  )}
                </div>
                <div className="mt-4">
                  <label htmlFor="eta" className="block text-base font-medium">
                    Perkiraan selesai
                  </label>
                  <input id="eta" type="datetime-local" value={eta} onChange={(e) => setEta(e.target.value)} className={inputCls} />
                </div>
              </>
            )}

            {targetStatus === 'ditolak' && (
              <div className="mt-4">
                <label htmlFor="alasan" className="block text-base font-medium">
                  Alasan penolakan *
                </label>
                <textarea
                  id="alasan"
                  value={alasan}
                  onChange={(e) => setAlasan(e.target.value)}
                  rows={3}
                  placeholder="Contoh: Lab 3 sedang perawatan — coba Lab 2."
                  className={inputCls}
                />
              </div>
            )}

            {targetStatus === 'selesai' && (
              <div className="mt-4">
                <label htmlFor="foto-sesudah" className="block text-base font-medium">
                  Foto sesudah perbaikan <span className="font-normal text-slate-500">(opsional, dianjurkan — JPEG/PNG/WebP, maks 2 MB)</span>
                </label>
                <input
                  id="foto-sesudah"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    if (!file) return setAfterPhoto(null)
                    const result = await validatePhotoFile(file)
                    if (!result.ok) {
                      setTriageFieldError(result.error)
                      setAfterPhoto(null)
                      return
                    }
                    URL.revokeObjectURL(result.previewUrl)
                    setTriageFieldError(null)
                    setAfterPhoto(file)
                  }}
                  className="mt-1 block w-full text-base file:mr-3 file:rounded-lg file:border-0 file:bg-primary-50 file:px-4 file:py-2 file:text-base file:font-medium file:text-primary-700"
                />
              </div>
            )}

            <div className="mt-4">
              <label htmlFor="pesan" className="block text-base font-medium">
                Pesan kabar terbaru *
              </label>
              <textarea
                id="pesan"
                value={pesan}
                onChange={(e) => setPesan(e.target.value)}
                rows={3}
                placeholder="Contoh: Sudah dicek, benar AC mati — petugas ditugaskan."
                className={inputCls}
              />
              <p className="mt-1 text-sm text-slate-500">
                Tanpa pesan, status tidak bisa berubah.
              </p>
            </div>

            {triageFieldError && <p className="mt-3 text-sm font-medium text-red-700">{triageFieldError}</p>}
            <ErrorBox error={triageError} className="mt-3" />
            <Button type="submit" disabled={triageBusy || !targetStatus} className="mt-4">
              {triageBusy ? 'Menyimpan…' : 'Simpan perubahan status'}
            </Button>
          </form>
        </section>
      )}

      {canAddUpdate && !isTerminal && (
        <section aria-label="Tulis kabar terbaru" className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold">Tulis kabar terbaru (tanpa ubah status)</h2>
          <p className="mt-1 text-base text-slate-600">Untuk kabar terbaru — mis. “Suku cadang AC sudah dipesan, diperkirakan selesai 2 hari lagi”.</p>
          <form onSubmit={handleUpdateSubmit} noValidate className="mt-4">
            <label htmlFor="update-pesan" className="block text-base font-medium">
              Pesan *
            </label>
            <textarea
              id="update-pesan"
              value={updatePesan}
              onChange={(e) => setUpdatePesan(e.target.value)}
              rows={3}
              className={inputCls}
            />
            <div className="mt-4">
              <label htmlFor="update-eta" className="block text-base font-medium">
                Perkiraan selesai baru <span className="font-normal text-slate-500">(opsional)</span>
              </label>
              <input
                id="update-eta"
                type="datetime-local"
                value={updateEta}
                onChange={(e) => setUpdateEta(e.target.value)}
                className={inputCls}
              />
            </div>
            <ErrorBox error={updateError} className="mt-3" />
            {updateDone && (
              <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-base text-emerald-800">
                Kabar terbaru tercatat — pelapor bisa melihatnya di bagian Lacak Status di atas.
              </p>
            )}
            <Button type="submit" variant="secondary" disabled={updateBusy || !updatePesan.trim()} className="mt-4">
              {updateBusy ? 'Menyimpan…' : 'Kirim kabar terbaru'}
            </Button>
          </form>
        </section>
      )}

      {isTerminal && (
        <p className="mt-6 rounded-xl border border-slate-200 bg-white p-4 text-base text-slate-600 shadow-sm">
          Laporan ini sudah {(STATUS_LABEL[detail.status] ?? 'Status tidak diketahui').toLowerCase()} — statusnya tidak bisa diubah lagi.
        </p>
      )}
    </main>
  )
}
