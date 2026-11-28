// Modul H — Repository: unggah karya ilmiah (form metadata + file PDF)
// + daftar "Karya saya" dengan status kurasi.

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/client'
import { ROUTES, repositoryDetail } from '@/lib/routes'
import { listKaryaSaya, uploadKarya } from './api'
import type { KaryaIlmiah, KaryaJenis } from './types'
import { JENIS_LABEL, PRODI_OPTIONS, STATUS_KARYA_LABEL } from './types'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

const JENIS_OPTIONS: KaryaJenis[] = ['skripsi', 'tugas_akhir', 'jurnal', 'laporan_pkl', 'laporan', 'tesis']

function statusBadge(status: KaryaIlmiah['status']): string {
  switch (status) {
    case 'dipublikasikan':
      return 'bg-green-100 text-green-800'
    case 'disetujui':
      return 'bg-blue-100 text-blue-800'
    case 'diajukan':
      return 'bg-amber-100 text-amber-800'
    case 'ditolak':
      return 'bg-red-100 text-red-800'
  }
}

export default function UnggahKarya() {
  const [judul, setJudul] = useState('')
  const [prodi, setProdi] = useState('Teknik Informatika')
  const [tahun, setTahun] = useState(String(new Date().getFullYear()))
  const [jenis, setJenis] = useState<KaryaJenis>('tugas_akhir')
  const [abstrak, setAbstrak] = useState('')
  const [kataKunci, setKataKunci] = useState('')
  const [pembimbingId, setPembimbingId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [mengunggah, setMengunggah] = useState(false)

  const [saya, setSaya] = useState<KaryaIlmiah[]>([])
  const [totalSaya, setTotalSaya] = useState(0)
  const [loadingSaya, setLoadingSaya] = useState(true)
  const [errSaya, setErrSaya] = useState('')

  const loadSaya = useCallback(async () => {
    setLoadingSaya(true)
    setErrSaya('')
    try {
      const { items, total } = await listKaryaSaya({ per_page: 50 })
      setSaya(items)
      setTotalSaya(total)
    } catch (e) {
      setErrSaya(errMessage(e))
    } finally {
      setLoadingSaya(false)
    }
  }, [])

  useEffect(() => {
    void loadSaya()
  }, [loadSaya])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    setErr('')
    if (!file) {
      setErr('Pilih file PDF karya terlebih dahulu.')
      return
    }
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErr('Hanya file PDF yang diterima.')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setErr('Ukuran file maksimal 2 MB.')
      return
    }
    const tahunNum = Number.parseInt(tahun, 10)
    if (!Number.isInteger(tahunNum) || tahunNum < 2000 || tahunNum > 2100) {
      setErr('Tahun harus antara 2000 dan 2100.')
      return
    }
    const form = new FormData()
    form.append('judul', judul.trim())
    form.append('prodi', prodi.trim())
    form.append('tahun', String(tahunNum))
    form.append('jenis', jenis)
    form.append('abstrak', abstrak.trim())
    if (kataKunci.trim()) form.append('kata_kunci', kataKunci.trim())
    if (pembimbingId.trim()) form.append('pembimbing_id', pembimbingId.trim())
    form.append('file', file)
    setMengunggah(true)
    try {
      const created = await uploadKarya(form)
      setMsg(`Karya "${created.judul}" berhasil diunggah dengan status Diajukan — menunggu kurasi Admin Jurusan.`)
      setJudul('')
      setAbstrak('')
      setKataKunci('')
      setPembimbingId('')
      setFile(null)
      const input = document.getElementById('repo-file') as HTMLInputElement | null
      if (input) input.value = ''
      await loadSaya()
    } catch (e2) {
      setErr(errMessage(e2))
    } finally {
      setMengunggah(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl p-6">
      <Link to={ROUTES.repository} className="text-sm underline">
        ← Kembali ke katalog
      </Link>
      <h1 className="mt-4 text-2xl font-bold">Unggah Karya Ilmiah</h1>
      <p className="mt-1 text-slate-600">
        Unggah tugas akhir, skripsi, jurnal, atau laporan PKL Anda (PDF, maks 2 MB).
        Karya masuk status Diajukan dan baru tampil di katalog setelah admin jurusan
        menyetujui lalu mempublikasikannya.
      </p>

      <form
        className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
        onSubmit={submit}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Judul karya
            <input
              value={judul}
              onChange={(e) => setJudul(e.target.value)}
              required
              maxLength={300}
              placeholder="mis. Rancang Bangun Sistem Informasi Akademik Berbasis Web"
              className="h-11 rounded-lg border border-slate-300 bg-white px-3"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Prodi
            <select
              value={prodi}
              onChange={(e) => setProdi(e.target.value)}
              className="h-11 rounded-lg border border-slate-300 bg-white px-3"
            >
              {PRODI_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Tahun
            <input
              value={tahun}
              onChange={(e) => setTahun(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
              required
              inputMode="numeric"
              className="h-11 rounded-lg border border-slate-300 bg-white px-3"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Jenis karya
            <select
              value={jenis}
              onChange={(e) => setJenis(e.target.value as KaryaJenis)}
              className="h-11 rounded-lg border border-slate-300 bg-white px-3"
            >
              {JENIS_OPTIONS.map((j) => (
                <option key={j} value={j}>
                  {JENIS_LABEL[j]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
            Abstrak
            <textarea
              value={abstrak}
              onChange={(e) => setAbstrak(e.target.value)}
              required
              rows={5}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Kata kunci (pisah koma, opsional)
            <input
              value={kataKunci}
              onChange={(e) => setKataKunci(e.target.value)}
              placeholder="mis. sistem informasi, akademik, web"
              className="h-11 rounded-lg border border-slate-300 bg-white px-3"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Dosen pembimbing (opsional)
            <input
              value={pembimbingId}
              onChange={(e) => setPembimbingId(e.target.value)}
              placeholder="mis. Dr. Andi Pratama"
              className="h-11 rounded-lg border border-slate-300 bg-white px-3"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
            File PDF karya (maks 2 MB)
            <input
              id="repo-file"
              type="file"
              accept="application/pdf,.pdf"
              required
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2"
            />
            {file ? (
              <span className="text-sm font-normal text-slate-600">
                {file.name} · {(file.size / 1024).toFixed(0)} KB
              </span>
            ) : null}
          </label>
        </div>
        <div className="mt-4">
          <Button type="submit" disabled={mengunggah}>
            {mengunggah ? 'Mengunggah…' : 'Unggah karya'}
          </Button>
        </div>
        {msg ? <p className="mt-3 text-sm text-green-700">{msg}</p> : null}
        {err ? <p className="mt-3 text-sm text-red-700">{err}</p> : null}
      </form>

      <section className="mt-10">
        <h2 className="text-lg font-semibold">Karya saya ({totalSaya})</h2>
        {loadingSaya ? (
          <p className="mt-2 text-slate-600">Memuat karya saya…</p>
        ) : errSaya ? (
          <p className="mt-2 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
            {errSaya}{' '}
            <button type="button" className="underline" onClick={() => void loadSaya()}>
              Coba lagi
            </button>
          </p>
        ) : saya.length === 0 ? (
          <p className="mt-2 text-slate-600">Belum ada karya yang Anda unggah.</p>
        ) : (
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {saya.map((k) => (
              <li
                key={k.id}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
              >
                <div className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-lg font-semibold">{k.judul}</h3>
                    <span
                      className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${statusBadge(k.status)}`}
                    >
                      {STATUS_KARYA_LABEL[k.status]}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    {JENIS_LABEL[k.jenis]} · {k.prodi} · {k.tahun}
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    {k.ada_file ? 'Berkas PDF tersedia' : 'Berkas belum tersedia'} · Diunduh {k.unduhan}x
                  </p>
                  <div className="mt-4">
                    <Link to={repositoryDetail(k.id)}>
                      <Button variant="outline" size="sm">
                        Lihat detail
                      </Button>
                    </Link>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
