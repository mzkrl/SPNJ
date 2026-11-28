// Modul H — Repository: katalog karya ilmiah (cari + filter jenis/prodi/
// tahun/status) — dulu katalog seperti ini ada di repository.pnj.ac.id
// (EPrints), sekarang langsung dari sini.

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { ROUTES, repositoryDetail } from '@/lib/routes'
import { listKarya } from './api'
import type { KaryaIlmiah, KaryaJenis, KaryaStatus } from './types'
import { JENIS_LABEL, PRODI_OPTIONS, STATUS_KARYA_LABEL } from './types'
import { ApiError } from '@/api/client'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

const JENIS_OPTIONS: Array<KaryaJenis | ''> = [
  '',
  'skripsi',
  'tugas_akhir',
  'jurnal',
  'laporan_pkl',
  'laporan',
  'tesis',
]

const STATUS_OPTIONS: Array<KaryaStatus | ''> = [
  '',
  'diajukan',
  'disetujui',
  'ditolak',
  'dipublikasikan',
]

function statusBadge(status: KaryaStatus): string {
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

export default function KatalogKarya() {
  const { me } = useAuth()
  const isAdmin = me?.role_aktif === 'admin_jurusan' || me?.role_aktif === 'super_admin'

  const [q, setQ] = useState('')
  const [jenis, setJenis] = useState<KaryaJenis | ''>('')
  const [prodi, setProdi] = useState('')
  const [tahun, setTahun] = useState('')
  const [status, setStatus] = useState<KaryaStatus | ''>('')
  const [items, setItems] = useState<KaryaIlmiah[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const tahunNum = tahun.trim() ? Number.parseInt(tahun.trim(), 10) : undefined
      const { items: list, total: n } = await listKarya({
        q: q || undefined,
        jenis: jenis || undefined,
        prodi: prodi || undefined,
        tahun: tahunNum !== undefined && Number.isInteger(tahunNum) ? tahunNum : undefined,
        status: isAdmin && status ? status : undefined,
        per_page: 50,
      })
      setItems(list)
      setTotal(n)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [q, jenis, prodi, tahun, status, isAdmin])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="mx-auto max-w-6xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Repositori Karya Ilmiah</h1>
          <p className="mt-1 text-slate-600">
            Tugas akhir, skripsi, jurnal, dan laporan PKL mahasiswa PNJ — dulu
            tersebar di repository.pnj.ac.id, sekarang satu katalog di sini.
            Hanya karya yang sudah dipublikasikan yang tampil untuk umum.
          </p>
        </div>
        <Link to={ROUTES.repositoryUnggah}>
          <Button>Unggah karya</Button>
        </Link>
      </div>

      <form
        className="mt-6 flex flex-wrap gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void load()
        }}
      >
        <label className="flex flex-col gap-1 text-sm font-medium">
          Cari judul / penulis / abstrak
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="mis. Sistem Informasi"
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Jenis
          <select
            value={jenis}
            onChange={(e) => setJenis(e.target.value as KaryaJenis | '')}
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          >
            <option value="">Semua jenis</option>
            {JENIS_OPTIONS.filter((j) => j !== '').map((j) => (
              <option key={j} value={j}>
                {JENIS_LABEL[j as KaryaJenis]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Prodi
          <select
            value={prodi}
            onChange={(e) => setProdi(e.target.value)}
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          >
            <option value="">Semua prodi</option>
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
            placeholder="mis. 2025"
            inputMode="numeric"
            className="h-11 w-24 rounded-lg border border-slate-300 bg-white px-3"
          />
        </label>
        {isAdmin ? (
          <label className="flex flex-col gap-1 text-sm font-medium">
            Status kurasi
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as KaryaStatus | '')}
              className="h-11 rounded-lg border border-slate-300 bg-white px-3"
            >
              <option value="">Semua status</option>
              {STATUS_OPTIONS.filter((s) => s !== '').map((s) => (
                <option key={s} value={s}>
                  {STATUS_KARYA_LABEL[s as KaryaStatus]}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <span className="flex items-end">
          <Button type="submit">Terapkan filter</Button>
        </span>
      </form>

      <div className="mt-6" aria-live="polite">
        {loading ? (
          <p>Memuat katalog…</p>
        ) : error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
            {error}{' '}
            <button type="button" className="underline" onClick={() => void load()}>
              Coba lagi
            </button>
          </p>
        ) : items.length === 0 ? (
          <p className="text-slate-600">Tidak ada karya yang cocok dengan filter.</p>
        ) : (
          <>
            <p className="text-sm text-slate-600">{total} karya ditemukan.</p>
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((k) => (
                <li
                  key={k.id}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-lg font-semibold">{k.judul}</h2>
                      <span
                        className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${statusBadge(k.status)}`}
                      >
                        {STATUS_KARYA_LABEL[k.status] ?? 'Status tidak diketahui'}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">
                      {k.penulis_nama}
                      {k.pembimbing_nama ? ` · Pembimbing: ${k.pembimbing_nama}` : ''}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      {JENIS_LABEL[k.jenis]} · {k.prodi} · {k.tahun}
                    </p>
                    <p className="mt-2 line-clamp-3 text-slate-700">{k.abstrak}</p>
                    <p className="mt-2 text-sm text-slate-500">
                      {k.ada_file ? `Berkas PDF tersedia · Diunduh ${k.unduhan}x` : 'Berkas belum tersedia'}
                    </p>
                    <div className="mt-4">
                      <Link to={repositoryDetail(k.id)}>
                        <Button variant="outline" size="sm">
                          Lihat detail &amp; unduh
                        </Button>
                      </Link>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}
