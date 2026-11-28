// SuperPNJ — routes/complaint/ComplaintForm.tsx — layar C-01 Buat Laporan (P0).
// Alur C-01 (alur-pemakaian.md): kategori + lokasi + deskripsi wajib,
// foto opsional (JPEG/PNG/WebP maks 2 MB, validasi frontend dulu —
// photo.ts — tapi validasi server yang menentukan). Dibuka dari B-03,
// lokasi/fasilitas sudah terisi via props (search param ?lokasi=&fasilitas_id=).
// Setelah berhasil: halaman konfirmasi (design-system §3.3 langkah 7) —
// status awal `diajukan`, SLA "diproses maks. 1×24 jam", tombol Lihat Status.
// Foto diunggah via backend proxy (api.uploadPhoto); bila layanan unggah
// belum tersedia, laporan TETAP dibuat tanpa foto (P0-10) + pemberitahuan.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ROLE_LABELS, useAuth } from '@/lib/auth'
import { ROUTES, pengaduanDetail } from '@/lib/routes'
import { UploadUnavailableError, createLaporan, uploadPhoto } from './api'
import { ErrorBox } from './ErrorBox'
import { MAX_PHOTO_BYTES, validatePhotoFile } from './photo'
import { KATEGORI_LABEL, LAPORAN_KATEGORI, bolehMelihatDaftarLaporan, type Laporan, type LaporanKategori } from './types'

const inputCls =
  'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700'
const fieldErrCls = 'mt-1 text-sm font-medium text-red-700'

type FieldErrors = { lokasi?: string; deskripsi?: string; foto?: string }

/**
 * Pesan error satu field (undefined = valid). Dipakai validate() penuh saat
 * submit DAN validasi per-field saat blur — supaya error satu field bisa
 * HILANG begitu field itu diperbaiki.
 *
 * ROOT CAUSE validasi palsu walkthrough 28 Nov 2026 (defect #8/#9/#15):
 * validate() lama membangun `errors` hanya untuk field yang sedang gagal lalu
 * `setFieldErrors((e) => ({ ...e, ...errors }))` — MERGE, bukan ganti. Error
 * "Deskripsi terlalu singkat" yang sekali ter-set (mis. blur saat deskripsi
 * masih kosong/pendek, sebelum pengguna selesai mengetik 70–130 karakter)
 * TIDAK PERNAH terhapus, karena validate() berikutnya tidak lagi memuat kunci
 * `deskripsi` sehingga spread mempertahankan error lama. Error basi itu lalu
 * tampil BERSAMAAN dengan penolakan role 403 dari server. Perbaikan: error
 * selalu dihitung ulang penuh (replace), dan blur hanya menilai field-nya
 * sendiri. Deskripsi <10 karakter tetap ditolak; deskripsi panjang yang valid
 * tidak lagi memunculkan error ini.
 */
function fieldError(
  field: 'lokasi' | 'deskripsi',
  lokasiVal: string,
  deskripsiVal: string,
): string | undefined {
  if (field === 'lokasi') {
    if (!lokasiVal.trim()) return 'Lokasi wajib diisi — tulis gedung/ruangan tempat kejadian.'
    if (lokasiVal.trim().length > 300) return 'Lokasi maksimal 300 karakter.'
    return undefined
  }
  if (!deskripsiVal.trim()) return 'Deskripsi wajib diisi — ceritakan apa yang terjadi.'
  if (deskripsiVal.trim().length < 10) return 'Deskripsi terlalu singkat — tulis minimal 10 karakter.'
  return undefined
}

export function ComplaintForm({
  initialLokasi = '',
  initialFasilitasId = '',
}: {
  initialLokasi?: string
  initialFasilitasId?: string
}) {
  const navigate = useNavigate()
  const { me } = useAuth()
  // Role-gating (walkthrough 28 Nov 2026 defect #8): backend C102 hanya
  // mengizinkan mahasiswa ("Hanya mahasiswa yang boleh membuat laporan").
  // Jangan tawarkan form penuh yang pasti ditolak saat submit.
  const bukanMahasiswa = me !== null && me.role_aktif !== 'mahasiswa'
  const [kategori, setKategori] = useState<LaporanKategori>('kerusakan_fasilitas')
  const [lokasi, setLokasi] = useState(initialLokasi)
  const [fasilitasId, setFasilitasId] = useState(initialFasilitasId)
  const [deskripsi, setDeskripsi] = useState('')
  const [foto, setFoto] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [submitError, setSubmitError] = useState<unknown>(null)
  const [uploadNotice, setUploadNotice] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [created, setCreated] = useState<Laporan | null>(null)
  const previewRef = useRef<string | null>(null)

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current)
    }
  }, [])

  const handleFoto = useCallback(async (file: File | undefined) => {
    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current)
      previewRef.current = null
    }
    setPreviewUrl(null)
    setFoto(null)
    if (!file) return
    const result = await validatePhotoFile(file)
    if (!result.ok) {
      setFieldErrors((e) => ({ ...e, foto: result.error }))
      return
    }
    setFieldErrors((e) => ({ ...e, foto: undefined }))
    previewRef.current = result.previewUrl
    setPreviewUrl(result.previewUrl)
    setFoto(file)
  }, [])

  /** Validasi penuh saat submit — MENGGANTI semua error lama (bukan merge). */
  const validate = useCallback((): boolean => {
    const errors: FieldErrors = {}
    const lokasiErr = fieldError('lokasi', lokasi, deskripsi)
    if (lokasiErr) errors.lokasi = lokasiErr
    const deskripsiErr = fieldError('deskripsi', lokasi, deskripsi)
    if (deskripsiErr) errors.deskripsi = deskripsiErr
    setFieldErrors((e) => ({ foto: e.foto, ...errors }))
    return Object.keys(errors).length === 0
  }, [lokasi, deskripsi])

  /** Validasi satu field saat blur — error field itu dihitung ulang, field lain dibiarkan. */
  const validateField = useCallback(
    (field: 'lokasi' | 'deskripsi') => {
      const err = fieldError(field, lokasi, deskripsi)
      setFieldErrors((e) => ({ ...e, [field]: err }))
    },
    [lokasi, deskripsi],
  )

  const handleSubmit = useCallback(
    async (ev: FormEvent) => {
      ev.preventDefault()
      setSubmitError(null)
      setUploadNotice(null)
      if (!validate()) return
      setSending(true)
      try {
        let fotoUrl: string | null = null
        if (foto) {
          try {
            fotoUrl = await uploadPhoto(foto)
          } catch (err) {
            if (err instanceof UploadUnavailableError) {
              // P0-10: matikan upload, bukan matikan laporan.
              setUploadNotice('Foto belum terunggah karena layanan unggah belum tersedia — laporan tetap dibuat tanpa foto.')
            } else {
              throw err
            }
          }
        }
        const laporan = await createLaporan({
          kategori,
          lokasi: lokasi.trim(),
          fasilitas_id: fasilitasId.trim() || null,
          deskripsi: deskripsi.trim(),
          foto_url: fotoUrl,
        })
        setCreated(laporan)
      } catch (err) {
        setSubmitError(err)
      } finally {
        setSending(false)
      }
    },
    [validate, foto, kategori, lokasi, fasilitasId, deskripsi],
  )

  // Role-gating: peran non-mahasiswa tidak pernah bisa submit (backend C102
  // 403), jadi form penuh diganti pesan yang jelas + tautan relevan. "Kode
  // laporan" (ErrorBox) hanya muncul dari submitError — yaitu SESUDAH submit
  // gagal — tidak pernah sebelum submit.
  if (bukanMahasiswa) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-6">
        <h1 className="text-2xl font-semibold">Buat Laporan</h1>
        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-base font-medium">Hanya mahasiswa yang bisa membuat laporan pengaduan.</p>
          <p className="mt-2 text-base text-slate-600">
            Kamu masuk sebagai {me ? ROLE_LABELS[me.role_aktif] : 'Tidak diketahui'} — laporan pengaduan hanya bisa dikirim oleh
            mahasiswa. Laporan yang sudah masuk ditangani Admin Jurusan dan petugas terkait.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            {/* Putaran 2 #15: tautan daftar hanya untuk peran yang boleh
                melihat daftar — panitia tidak diarahkan ke halaman yang
                juga tertutup untuknya. */}
            {me && bolehMelihatDaftarLaporan(me.role_aktif) && (
              <Link to={ROUTES.pengaduan}>
                <Button>Lihat daftar laporan</Button>
              </Link>
            )}
            <Link to={ROUTES.dashboard}>
              <Button variant="outline">Kembali ke Dashboard</Button>
            </Link>
          </div>
        </div>
      </main>
    )
  }

  if (created) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-6">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-xl font-semibold">Laporanmu sudah dikirim</h1>
          <p className="mt-2 text-base">
            Laporan <span className="font-medium">{KATEGORI_LABEL[created.kategori]}</span> — {created.lokasi} sudah tercatat dengan status{' '}
            <span className="font-medium">Diajukan</span>.
          </p>
          <p className="mt-2 text-base text-slate-600">
            Admin jurusan akan memeriksa maks. 1×24 jam — kamu akan diberi tahu saat statusnya berubah. Kamu bisa melacaknya kapan saja di
            “Laporan Saya”.
          </p>
          {uploadNotice && (
            <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-base text-amber-800">
              {uploadNotice}
            </p>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            <Button onClick={() => navigate(pengaduanDetail(created.id))}>Lihat Status</Button>
            <Button
              variant="outline"
              onClick={() => {
                setCreated(null)
                setLokasi('')
                setFasilitasId('')
                setDeskripsi('')
                void handleFoto(undefined)
              }}
            >
              Buat Laporan Lain
            </Button>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-6">
      <h1 className="text-2xl font-semibold">Buat Laporan</h1>
      <p className="mt-1 text-base text-slate-600">
        Laporkan kerusakan, kebersihan, atau pelayanan administrasi kampus. Tanda <span aria-hidden>*</span> wajib diisi.
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div>
          <label htmlFor="kategori" className="block text-base font-medium">
            Kategori *
          </label>
          <select id="kategori" value={kategori} onChange={(e) => setKategori(e.target.value as LaporanKategori)} className={inputCls}>
            {LAPORAN_KATEGORI.map((k) => (
              <option key={k} value={k}>
                {KATEGORI_LABEL[k]}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-5">
          <label htmlFor="lokasi" className="block text-base font-medium">
            Lokasi *
          </label>
          <input
            id="lokasi"
            type="text"
            value={lokasi}
            onChange={(e) => setLokasi(e.target.value)}
            onBlur={() => validateField('lokasi')}
            placeholder="Contoh: Lab 3, Gedung TIK"
            maxLength={300}
            className={inputCls}
          />
          {fieldErrors.lokasi && <p className={fieldErrCls}>{fieldErrors.lokasi}</p>}
        </div>

        <div className="mt-5">
          <label htmlFor="fasilitas_id" className="block text-base font-medium">
            Fasilitas terkait <span className="font-normal text-slate-500">(opsional — bila terkait satu fasilitas)</span>
          </label>
          <input
            id="fasilitas_id"
            type="text"
            value={fasilitasId}
            onChange={(e) => setFasilitasId(e.target.value)}
            placeholder="Contoh: Lab 3, Gedung TIK"
            className={inputCls}
          />
          <p className="mt-1 text-sm text-slate-500">Bila dibuka dari halaman fasilitas, kolom ini sudah terisi otomatis.</p>
        </div>

        <div className="mt-5">
          <label htmlFor="deskripsi" className="block text-base font-medium">
            Deskripsi *
          </label>
          <textarea
            id="deskripsi"
            value={deskripsi}
            onChange={(e) => setDeskripsi(e.target.value)}
            onBlur={() => validateField('deskripsi')}
            rows={5}
            placeholder="Contoh: AC mati sejak pagi, ruangan panas."
            className={inputCls}
          />
          {fieldErrors.deskripsi && <p className={fieldErrCls}>{fieldErrors.deskripsi}</p>}
        </div>

        <div className="mt-5">
          <label htmlFor="foto" className="block text-base font-medium">
            Foto <span className="font-normal text-slate-500">(opsional — JPEG/PNG/WebP, maks 2 MB)</span>
          </label>
          <input
            id="foto"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => void handleFoto(e.target.files?.[0])}
            className="mt-1 block w-full text-base file:mr-3 file:rounded-lg file:border-0 file:bg-primary-50 file:px-4 file:py-2 file:text-base file:font-medium file:text-primary-700"
          />
          <p className="mt-1 text-sm text-slate-500">
            Foto diperiksa dulu di perangkatmu (tipe + ukuran + isi file), lalu diunggah.
            Foto diperiksa lagi sebelum disimpan; bila foto ditolak, laporan tetap dibuat tanpa foto.
          </p>
          {fieldErrors.foto && <p className={fieldErrCls}>{fieldErrors.foto}</p>}
          {previewUrl && (
            <div className="mt-3">
              <img src={previewUrl} alt="Pratinjau foto laporan" className="max-h-64 rounded-lg border border-slate-200 object-contain" />
              <p className="mt-1 text-sm text-slate-500">
                {foto?.name} — {foto ? (foto.size / 1024).toFixed(0) : 0} KB (maks {(MAX_PHOTO_BYTES / 1024 / 1024).toFixed(0)} MB)
              </p>
            </div>
          )}
        </div>

        <ErrorBox error={submitError} className="mt-5" />
        {uploadNotice && (
          <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-base text-amber-800">
            {uploadNotice}
          </p>
        )}

        <div className="sticky bottom-0 mt-6 bg-white pb-1 pt-2">
          <Button type="submit" disabled={sending} className="w-full sm:w-auto">
            {sending ? 'Mengirim…' : 'Kirim laporan'}
          </Button>
        </div>
      </form>
    </main>
  )
}
