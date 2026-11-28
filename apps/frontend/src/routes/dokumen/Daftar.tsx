// Modul Dokumen: daftar dokumen kampus (cari + filter kategori/unit) —
// dulu tersebar di arsip.pnj.ac.id, spm.pnj.ac.id, peraturan.pnj.ac.id,
// dan senat.pnj.ac.id; sekarang satu katalog di sini.

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/client'
import { useAuth } from '@/lib/auth'
import { ROUTES, dokumenDetail } from '@/lib/routes'
import { listDokumen } from './api'
import type { Dokumen, DokumenKategori } from './types'
import { KATEGORI_LABEL, UNIT_LABEL, UNIT_OPTIONS } from './types'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

const KATEGORI_OPTIONS: Array<DokumenKategori | ''> = [
  '',
  'peraturan',
  'sop_mutu',
  'arsip',
  'ketetapan_senat',
  'lainnya',
]

function kategoriBadge(kategori: DokumenKategori): string {
  switch (kategori) {
    case 'peraturan':
      return 'bg-blue-100 text-blue-800'
    case 'sop_mutu':
      return 'bg-green-100 text-green-800'
    case 'arsip':
      return 'bg-amber-100 text-amber-800'
    case 'ketetapan_senat':
      return 'bg-violet-100 text-violet-800'
    case 'lainnya':
      return 'bg-slate-100 text-slate-800'
  }
}

export default function DaftarDokumen() {
  const { me } = useAuth()
  const isAdmin = me?.role_aktif === 'admin_jurusan' || me?.role_aktif === 'super_admin'

  const [q, setQ] = useState('')
  const [kategori, setKategori] = useState<DokumenKategori | ''>('')
  const [unit, setUnit] = useState('')
  const [items, setItems] = useState<Dokumen[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { items: list, total: n } = await listDokumen({
        q: q || undefined,
        kategori: kategori || undefined,
        unit: unit || undefined,
        per_page: 50,
      })
      setItems(list)
      setTotal(n)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [q, kategori, unit])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="mx-auto max-w-6xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Dokumen Kampus</h1>
          <p className="mt-1 text-slate-600">
            Peraturan, SOP (Prosedur Operasional Standar) mutu, arsip, dan ketetapan Senat PNJ dalam satu
            katalog. Dokumen yang belum punya tautan sumber hanya tercatat di
            sini — kami tidak menampilkan tautan yang belum terverifikasi.
          </p>
        </div>
        {isAdmin ? (
          <Link to={ROUTES.dokumenBaru}>
            <Button>Tambah dokumen</Button>
          </Link>
        ) : null}
      </div>

      <form
        className="mt-6 flex flex-wrap gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void load()
        }}
      >
        <label className="flex flex-col gap-1 text-sm font-medium">
          Cari judul / nomor dokumen
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="mis. Peraturan Akademik"
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Kategori
          <select
            value={kategori}
            onChange={(e) => setKategori(e.target.value as DokumenKategori | '')}
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          >
            <option value="">Semua kategori</option>
            {KATEGORI_OPTIONS.filter((k) => k !== '').map((k) => (
              <option key={k} value={k}>
                {KATEGORI_LABEL[k as DokumenKategori]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Unit
          <select
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          >
            <option value="">Semua unit</option>
            {UNIT_OPTIONS.map((u) => (
              <option key={u} value={u}>
                {UNIT_LABEL[u] ?? u}
              </option>
            ))}
          </select>
        </label>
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
          <p className="text-slate-600">Tidak ada dokumen yang cocok dengan filter.</p>
        ) : (
          <>
            <p className="text-sm text-slate-600">{total} dokumen ditemukan.</p>
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((d) => (
                <li
                  key={d.id}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="min-w-0 flex-1 break-words text-lg font-semibold">{d.judul}</h2>
                      <span
                        className={`max-w-[55%] shrink-0 whitespace-normal break-words rounded-full px-2 py-1 text-center text-xs font-medium leading-tight ${kategoriBadge(d.kategori)}`}
                      >
                        {KATEGORI_LABEL[d.kategori]}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">
                      {UNIT_LABEL[d.unit] ?? d.unit}
                      {d.nomor_dokumen ? ` · Nomor katalog: ${d.nomor_dokumen}` : ''}
                      {d.tahun ? ` · ${d.tahun}` : ''}
                    </p>
                    <p className="mt-2 line-clamp-3 text-slate-700">{d.deskripsi}</p>
                    <p className="mt-2 text-sm text-slate-500">
                      {d.tautan ? 'Tautan sumber tersedia' : 'Belum ada tautan sumber'}
                    </p>
                    <div className="mt-4">
                      <Link to={dokumenDetail(d.id)}>
                        <Button variant="outline" size="sm">
                          Lihat detail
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
