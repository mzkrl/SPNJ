// Modul H — Repository: koleksi TIK (D4) — laporan PKL + laporan Jurusan
// Teknik Informatika dan Komputer.
//
// KENAPA HALAMAN INI ADA (bukan deep-link ke /repository):
// Katalog.tsx memang punya filter prodi + jenis di UI, TAPI state-nya
// tidak dibaca dari query string (tidak ada useSearchParams) — jadi
// /repository?prodi=...&jenis=laporan_pkl TIDAK memfilter apa pun dan
// hanya menampilkan katalog penuh. Halaman ini mengunci filter itu di
// kode: prodi TIK + jenis laporan_pkl/laporan, supaya Direktori Layanan
// (F7 — Teknik Informatika dan Komputer, status 'sebagian' →
// 'terintegrasi') punya satu tautan koleksi yang pasti benar.
//
// CATATAN PRODI (wiring Fase 1 §17): string kanonik prodi TI adalah
// 'Teknik Informatika' — sama seperti seed lama, PRODI_OPTIONS, data users,
// dan halaman Jurusan. Filter prodi backend adalah pencocokan persis, jadi
// string inilah yang dipakai di sini dan di db/seed-tik.sql. Akibatnya karya
// TIK lama (mis. laporan_pkl a3000000-...-0004, prodi 'Teknik Informatika')
// kini IKUT masuk koleksi ini.

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { listKarya } from './api'
import type { KaryaIlmiah, KaryaJenis } from './types'
import { JENIS_LABEL } from './types'
import { ApiError } from '@/api/client'
import { ROUTES, repositoryDetail } from '@/lib/routes'

/** Prodi koleksi ini — string kanonik prodi TI (wiring Fase 1 §17). */
export const TIK_PRODI = 'Teknik Informatika'

/** Jenis yang masuk koleksi TIK: laporan PKL + laporan (bukan skripsi/TA/jurnal). */
export const JENIS_KOLEKSI_TIK: KaryaJenis[] = ['laporan_pkl', 'laporan']

/** Path halaman ini (wiring ada di repositoryRoutes.tsx — koordinator). */
export const TIK_COLLECTION_PATH = '/repository/tik'

/**
 * Filter murni koleksi TIK: prodi harus TIK_PRODI dan jenis harus salah
 * satu dari JENIS_KOLEKSI_TIK. Dipakai komponen + unit test (bun test).
 */
export function filterKaryaTik(items: KaryaIlmiah[]): KaryaIlmiah[] {
  return items.filter(
    (k) => k.prodi === TIK_PRODI && (JENIS_KOLEKSI_TIK as string[]).includes(k.jenis),
  )
}

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

export default function TikCollection() {
  const [items, setItems] = useState<KaryaIlmiah[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setError('')
      try {
        // listKarya tidak menerima banyak jenis sekaligus, jadi ambil
        // semua karya prodi TIK (per_page 50) lalu saring jenis di klien.
        // Backend sudah memaksa status 'dipublikasikan' untuk non-admin.
        const { items: list } = await listKarya({ prodi: TIK_PRODI, per_page: 50 })
        if (cancelled) return
        const tik = filterKaryaTik(list)
        setItems(tik)
        setTotal(tik.length)
      } catch (e) {
        if (!cancelled) setError(errMessage(e))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="mx-auto max-w-6xl p-6">
      <div>
        <h1 className="text-2xl font-bold">Koleksi Repositori TIK</h1>
        <p className="mt-1 text-slate-600">
          Laporan PKL dan laporan Jurusan Teknik Informatika dan Komputer —
          laporan praktik kerja lapangan, laporan praktikum, laporan proyek
          akhir, dan panduan laboratorium. Hanya karya yang sudah
          dipublikasikan yang tampil.
        </p>
        <p className="mt-2 text-sm">
          <Link to={ROUTES.repository} className="text-blue-700 underline">
            Lihat semua karya di katalog Repositori
          </Link>
        </p>
      </div>

      <div className="mt-6" aria-live="polite">
        {loading ? (
          <p>Memuat koleksi TIK…</p>
        ) : error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
            {error}
          </p>
        ) : items.length === 0 ? (
          <p className="text-slate-600">Belum ada laporan PKL atau laporan TIK yang dipublikasikan.</p>
        ) : (
          <>
            <p className="text-sm text-slate-600">{total} karya TIK ditemukan.</p>
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((k) => (
                <li
                  key={k.id}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="p-4">
                    <h2 className="text-lg font-semibold">{k.judul}</h2>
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
                        <span className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium">
                          Lihat detail &amp; unduh
                        </span>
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
