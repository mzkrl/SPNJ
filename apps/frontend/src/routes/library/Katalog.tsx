// Modul F — Perpustakaan: katalog buku (cari + filter kategori + stok) +
// form usulan buku + form tambah buku (admin jurusan / super_admin).

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ROLE_LABELS, useAuth } from '@/lib/auth'
import { ROUTES, libraryDetail } from '@/lib/routes'
import {
  createBook,
  listBooks,
  suggestBook,
} from './api'
import type { Buku, BukuKategori } from './types'
import { KATEGORI_LABEL } from './types'
import { ApiError } from '@/api/client'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

const KATEGORI_OPTIONS: Array<BukuKategori | ''> = [
  '',
  'teknik_informatika',
  'teknik_elektro',
  'teknik_mesin',
  'teknik_sipil',
  'akuntansi',
  'administrasi_niaga',
  'teknik_grafika',
  'umum',
]

export default function KatalogBuku() {
  const { me } = useAuth()
  const isAdmin = me?.role_aktif === 'admin_jurusan' || me?.role_aktif === 'super_admin'
  // Role-gating usulan (walkthrough 28 Nov 2026 defect #18/D4/D13): backend
  // F09 hanya mengizinkan mahasiswa + dosen ("Hanya mahasiswa dan dosen yang
  // boleh mengusulkan buku"). Form untuk peran lain disembunyikan — bukan
  // dibiarkan aktif lalu diam/tolak saat submit (silent no-op).
  // me null (auth belum termuat) = jangan gate dulu.
  const bisaMengusulkan = !me || me.role_aktif === 'mahasiswa' || me.role_aktif === 'dosen'

  const [q, setQ] = useState('')
  const [kategori, setKategori] = useState<BukuKategori | ''>('')
  const [tersedia, setTersedia] = useState(false)
  const [items, setItems] = useState<Buku[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [usulanJudul, setUsulanJudul] = useState('')
  const [usulanPenulis, setUsulanPenulis] = useState('')
  const [usulanAlasan, setUsulanAlasan] = useState('')
  const [usulanMsg, setUsulanMsg] = useState('')
  const [usulanErr, setUsulanErr] = useState('')

  const [tambahJudul, setTambahJudul] = useState('')
  const [tambahPenulis, setTambahPenulis] = useState('')
  const [tambahKategori, setTambahKategori] = useState<BukuKategori>('umum')
  const [tambahJumlah, setTambahJumlah] = useState(1)
  const [tambahRak, setTambahRak] = useState('')
  const [tambahMsg, setTambahMsg] = useState('')
  const [tambahErr, setTambahErr] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { items: list, total: n } = await listBooks({
        q: q || undefined,
        kategori: kategori || undefined,
        tersedia: tersedia || undefined,
        per_page: 50,
      })
      setItems(list)
      setTotal(n)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [q, kategori, tersedia])

  useEffect(() => {
    void load()
  }, [load])

  async function submitUsulan(e: React.FormEvent) {
    e.preventDefault()
    setUsulanMsg('')
    setUsulanErr('')
    try {
      await suggestBook({
        judul: usulanJudul.trim(),
        penulis: usulanPenulis.trim(),
        alasan: usulanAlasan.trim() || undefined,
      })
      setUsulanMsg('Usulan terkirim. Pustakawan akan meninjaunya.')
      setUsulanJudul('')
      setUsulanPenulis('')
      setUsulanAlasan('')
    } catch (err) {
      setUsulanErr(errMessage(err))
    }
  }

  async function submitTambah(e: React.FormEvent) {
    e.preventDefault()
    setTambahMsg('')
    setTambahErr('')
    try {
      await createBook({
        judul: tambahJudul.trim(),
        penulis: tambahPenulis.trim(),
        kategori: tambahKategori,
        jumlah_total: tambahJumlah,
        rak: tambahRak.trim() || undefined,
      })
      setTambahMsg('Buku ditambahkan ke katalog.')
      setTambahJudul('')
      setTambahPenulis('')
      setTambahRak('')
      setTambahJumlah(1)
      await load()
    } catch (err) {
      setTambahErr(errMessage(err))
    }
  }

  return (
    <div className="mx-auto max-w-6xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Perpustakaan</h1>
          <p className="mt-1 text-slate-600">
            Katalog buku UPA Perpustakaan — cari, pinjam, dan usulkan koleksi baru.
            Maksimal 3 buku aktif per mahasiswa, masa pinjam 14 hari.
          </p>
        </div>
        <Link to={ROUTES.libraryLoans}>
          <Button variant="outline">Pinjaman Saya</Button>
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
          Cari judul / penulis / penerbit
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="mis. Basis Data"
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Kategori
          <select
            value={kategori}
            onChange={(e) => setKategori(e.target.value as BukuKategori | '')}
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          >
            <option value="">Semua kategori</option>
            {KATEGORI_OPTIONS.filter((k) => k !== '').map((k) => (
              <option key={k} value={k}>
                {KATEGORI_LABEL[k as BukuKategori]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-end gap-2 pb-3 text-sm font-medium">
          <input
            type="checkbox"
            checked={tersedia}
            onChange={(e) => setTersedia(e.target.checked)}
            className="h-5 w-5"
          />
          Hanya yang tersedia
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
          <p className="text-slate-600">Tidak ada buku yang cocok dengan filter.</p>
        ) : (
          <>
            <p className="text-sm text-slate-600">{total} buku ditemukan.</p>
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((b) => (
                <li
                  key={b.id}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-lg font-semibold">{b.judul}</h2>
                      <span
                        className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${
                          b.jumlah_tersedia > 0
                            ? 'bg-green-100 text-green-800'
                            : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {b.jumlah_tersedia > 0
                          ? `Tersedia ${b.jumlah_tersedia}/${b.jumlah_total}`
                          : 'Habis'}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">
                      {b.penulis}
                      {b.penerbit ? ` · ${b.penerbit}` : ''}
                      {b.tahun_terbit ? ` · ${b.tahun_terbit}` : ''}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      {KATEGORI_LABEL[b.kategori]}
                      {b.rak ? ` · ${b.rak}` : ''}
                      {b.isbn ? ` · ISBN ${b.isbn}` : ''}
                    </p>
                    {b.deskripsi ? (
                      <p className="mt-2 text-slate-700">{b.deskripsi}</p>
                    ) : null}
                    <div className="mt-4">
                      <Link to={libraryDetail(b.id)}>
                        <Button variant="outline" size="sm">
                          Lihat detail &amp; pinjam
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

      <section className="mt-10 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-lg font-semibold">Usulkan buku baru</h2>
        <p className="mt-1 text-sm text-slate-600">
          Tidak menemukan buku yang dicari? Usulkan judulnya — dulu pengajuan seperti
          ini lewat Google Form, sekarang langsung dari sini.
        </p>
        {bisaMengusulkan ? (
          <>
            <form className="mt-4 flex flex-wrap gap-3" onSubmit={submitUsulan}>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Judul buku
                <input
                  value={usulanJudul}
                  onChange={(e) => setUsulanJudul(e.target.value)}
                  required
                  className="h-11 rounded-lg border border-slate-300 bg-white px-3"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Penulis
                <input
                  value={usulanPenulis}
                  onChange={(e) => setUsulanPenulis(e.target.value)}
                  required
                  className="h-11 rounded-lg border border-slate-300 bg-white px-3"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Alasan (opsional)
                <input
                  value={usulanAlasan}
                  onChange={(e) => setUsulanAlasan(e.target.value)}
                  placeholder="mis. referensi tugas akhir"
                  className="h-11 rounded-lg border border-slate-300 bg-white px-3"
                />
              </label>
              <span className="flex items-end">
                <Button type="submit">Kirim usulan</Button>
              </span>
            </form>
            {usulanMsg ? <p className="mt-3 text-sm text-green-700">{usulanMsg}</p> : null}
            {usulanErr ? (
              <p role="alert" className="mt-3 text-sm text-red-700">
                {usulanErr}
              </p>
            ) : null}
          </>
        ) : (
          <div className="mt-4">
            <p className="text-sm text-slate-700">
              Usulan buku baru hanya bisa dikirim oleh mahasiswa dan dosen. Kamu masuk sebagai{' '}
              {me ? ROLE_LABELS[me.role_aktif] : 'Tidak diketahui'}.
            </p>
            <Link to={ROUTES.libraryLoans} className="mt-2 inline-block text-sm font-medium text-blue-700 underline">
              Lihat usulan buku
            </Link>
          </div>
        )}
      </section>

      {isAdmin ? (
        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold">Tambah buku ke katalog</h2>
          <form className="mt-4 flex flex-wrap gap-3" onSubmit={submitTambah}>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Judul buku
              <input
                value={tambahJudul}
                onChange={(e) => setTambahJudul(e.target.value)}
                required
                className="h-11 rounded-lg border border-slate-300 bg-white px-3"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Penulis
              <input
                value={tambahPenulis}
                onChange={(e) => setTambahPenulis(e.target.value)}
                required
                className="h-11 rounded-lg border border-slate-300 bg-white px-3"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Kategori
              <select
                value={tambahKategori}
                onChange={(e) => setTambahKategori(e.target.value as BukuKategori)}
                className="h-11 rounded-lg border border-slate-300 bg-white px-3"
              >
                {KATEGORI_OPTIONS.filter((k) => k !== '').map((k) => (
                  <option key={k} value={k}>
                    {KATEGORI_LABEL[k as BukuKategori]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Jumlah eksemplar
              <input
                type="number"
                min={1}
                max={99}
                value={tambahJumlah}
                onChange={(e) => setTambahJumlah(Number(e.target.value) || 1)}
                className="h-11 w-24 rounded-lg border border-slate-300 bg-white px-3"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Rak (opsional)
              <input
                value={tambahRak}
                onChange={(e) => setTambahRak(e.target.value)}
                placeholder="mis. Rak A-1"
                className="h-11 rounded-lg border border-slate-300 bg-white px-3"
              />
            </label>
            <span className="flex items-end">
              <Button type="submit">Tambah buku</Button>
            </span>
          </form>
          {tambahMsg ? <p className="mt-3 text-sm text-green-700">{tambahMsg}</p> : null}
          {tambahErr ? <p className="mt-3 text-sm text-red-700">{tambahErr}</p> : null}
        </section>
      ) : null}
    </div>
  )
}
