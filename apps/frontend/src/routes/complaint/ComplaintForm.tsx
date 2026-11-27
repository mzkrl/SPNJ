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
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { UploadUnavailableError, createLaporan, uploadPhoto } from './api'
import { ErrorBox } from './ErrorBox'
import { MAX_PHOTO_BYTES, validatePhotoFile } from './photo'
import { KATEGORI_LABEL, LAPORAN_KATEGORI, type Laporan, type LaporanKategori } from './types'
import { pengaduanDetail } from '@/lib/routes'

const inputCls =
  'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700'
const fieldErrCls = 'mt-1 text-sm font-medium text-red-700'

export function ComplaintForm({
  initialLokasi = '',
  initialFasilitasId = '',
}: {
  initialLokasi?: string
  initialFasilitasId?: string
}) {
  const navigate = useNavigate()
  const [kategori, setKategori] = useState<LaporanKategori>('kerusakan_fasilitas')
  const [lokasi, setLokasi] = useState(initialLokasi)
  const [fasilitasId, setFasilitasId] = useState(initialFasilitasId)
  const [deskripsi, setDeskripsi] = useState('')
  const [foto, setFoto] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<{ lokasi?: string; deskripsi?: string; foto?: string }>({})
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

  const validate = useCallback((): boolean => {
    const errors: { lokasi?: string; deskripsi?: string } = {}
    if (!lokasi.trim()) errors.lokasi = 'Lokasi wajib diisi — tulis gedung/ruangan tempat kejadian.'
    if (lokasi.trim().length > 300) errors.lokasi = 'Lokasi maksimal 300 karakter.'
    if (!deskripsi.trim()) errors.deskripsi = 'Deskripsi wajib diisi — ceritakan apa yang terjadi.'
    if (deskripsi.trim().length < 10) errors.deskripsi = 'Deskripsi terlalu singkat — tulis minimal 10 karakter.'
    setFieldErrors((e) => ({ ...e, ...errors }))
    return Object.keys(errors).length === 0
  }, [lokasi, deskripsi])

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
            onBlur={validate}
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
            onBlur={validate}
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
            Foto diperiksa dulu di perangkatmu (tipe + ukuran + isi file), lalu diunggah lewat backend — bukan langsung ke penyimpanan.
            Pemeriksaan akhir tetap di server; bila foto ditolak server, laporan tetap dibuat tanpa foto.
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
