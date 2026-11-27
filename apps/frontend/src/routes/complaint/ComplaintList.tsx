// SuperPNJ — routes/complaint/ComplaintList.tsx — daftar laporan.
// Satu daftar, tiga pemakaian (alur-pemakaian.md):
//  - C-02 "Laporan Saya" (mahasiswa — server hanya mengembalikan miliknya),
//  - C-03 "Antrean Laporan" (admin jurusan — filter kategori/lokasi/status),
//  - C-06 "Laporan Terkait Fasilitas Saya" (pengelola — server membatasi
//    ke laporan yang ditugaskan/terkait fasilitas kelolaannya).
// TIDAK ada daftar publik di MVP (panduan §3.5 keputusan 1) — komponen ini
// selalu menampilkan laporan yang memang boleh dilihat peran aktif.
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { listLaporan } from './api'
import { ErrorBox } from './ErrorBox'
import { StatusBadge } from './StatusBadge'
import { formatTanggal, KATEGORI_LABEL, LAPORAN_KATEGORI, LAPORAN_STATUS, STATUS_LABEL, type Laporan, type LaporanFilters } from './types'
import { ROUTES, pengaduanDetail } from '@/lib/routes'

const selectCls =
  'rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700'

export function ComplaintList({ title, subtitle }: { title: string; subtitle: string }) {
  const [filters, setFilters] = useState<LaporanFilters>({ kategori: '', status: '', lokasi: '' })
  const [items, setItems] = useState<Laporan[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setItems(await listLaporan(filters))
    } catch (err) {
      setError(err)
    } finally {
      setLoading(false)
    }
  }, [filters])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <main className="mx-auto max-w-4xl px-4 py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="mt-1 text-base text-slate-600">{subtitle}</p>
        </div>
        <Button asChild>
          <Link to={ROUTES.pengaduanBaru}>Buat Laporan</Link>
        </Button>
      </div>

      <div className="mt-5 flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-label="Filter laporan">
        <label className="flex flex-col text-base font-medium">
          Kategori
          <select
            value={filters.kategori ?? ''}
            onChange={(e) => setFilters((f) => ({ ...f, kategori: e.target.value as LaporanFilters['kategori'] }))}
            className={selectCls}
          >
            <option value="">Semua kategori</option>
            {LAPORAN_KATEGORI.map((k) => (
              <option key={k} value={k}>
                {KATEGORI_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-base font-medium">
          Status
          <select
            value={filters.status ?? ''}
            onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as LaporanFilters['status'] }))}
            className={selectCls}
          >
            <option value="">Semua status</option>
            {LAPORAN_STATUS.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-base font-medium">
          Lokasi
          <input
            type="search"
            value={filters.lokasi ?? ''}
            onChange={(e) => setFilters((f) => ({ ...f, lokasi: e.target.value }))}
            placeholder="Cari lokasi…"
            className={selectCls}
          />
        </label>
      </div>

      <div className="mt-5" aria-live="polite">
        {loading ? (
          <div className="space-y-3" aria-label="Memuat laporan…">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : error ? (
          <ErrorBox error={error} />
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
            <p className="text-base font-medium">Belum ada laporan yang cocok.</p>
            <p className="mt-1 text-base text-slate-600">
              Coba ubah filter, atau buat laporan baru bila kamu menemukan masalah di kampus.
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {items.map((l) => (
              <li key={l.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <Link to={pengaduanDetail(l.id)} className="block focus:outline-2 focus:outline-primary-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-base font-medium">
                      {KATEGORI_LABEL[l.kategori]} — {l.lokasi}
                    </span>
                    <StatusBadge status={l.status} />
                  </div>
                  <p className="mt-1 line-clamp-2 text-base text-slate-600">{l.deskripsi}</p>
                  <p className="mt-2 text-sm text-slate-500">
                    {formatTanggal(l.created_at)}
                    {l.petugas_nama ? ` · Ditangani ${l.petugas_nama}` : l.petugas_id ? ' · Petugas ditugaskan' : ''}
                    {l.eta ? ` · Perkiraan selesai ${formatTanggal(l.eta)}` : ''}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  )
}
