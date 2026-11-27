// Modul F — Perpustakaan: detail satu buku + pinjam.

import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/client'
import { useAuth } from '@/lib/auth'
import { ROUTES } from '@/lib/routes'
import { borrowBook, getBook } from './api'
import type { Buku } from './types'
import { KATEGORI_LABEL } from './types'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

export default function DetailBuku() {
  const { id } = useParams()
  const { me } = useAuth()
  const canBorrow = me?.role_aktif === 'mahasiswa' || me?.role_aktif === 'dosen'

  const [book, setBook] = useState<Buku | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [borrowMsg, setBorrowMsg] = useState('')
  const [borrowErr, setBorrowErr] = useState('')
  const [borrowing, setBorrowing] = useState(false)

  useEffect(() => {
    if (!id) return
    let alive = true
    setLoading(true)
    getBook(id)
      .then((b) => {
        if (alive) setBook(b)
      })
      .catch((e: unknown) => {
        if (alive) setError(errMessage(e))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [id])

  async function pinjam() {
    if (!id) return
    setBorrowMsg('')
    setBorrowErr('')
    setBorrowing(true)
    try {
      const loan = await borrowBook(id)
      setBorrowMsg(
        `Berhasil dipinjam. Kembalikan sebelum ${loan.tanggal_jatuh_tempo} (14 hari).`,
      )
      const fresh = await getBook(id)
      setBook(fresh)
    } catch (e) {
      setBorrowErr(errMessage(e))
    } finally {
      setBorrowing(false)
    }
  }

  if (loading) return <p className="p-6">Memuat detail buku…</p>
  if (error || !book) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
          {error || 'Buku tidak ditemukan.'}
        </p>
        <Link to={ROUTES.library} className="mt-4 inline-block underline">
          Kembali ke katalog
        </Link>
      </div>
    )
  }

  const habis = book.jumlah_tersedia <= 0

  return (
    <div className="mx-auto max-w-3xl p-6">
      <Link to={ROUTES.library} className="text-sm underline">
        ← Kembali ke katalog
      </Link>
      <h1 className="mt-4 text-2xl font-bold">{book.judul}</h1>
      <p className="mt-1 text-slate-600">
        {book.penulis}
        {book.penerbit ? ` · ${book.penerbit}` : ''}
        {book.tahun_terbit ? ` · ${book.tahun_terbit}` : ''}
      </p>
      <dl className="mt-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2">
        <div>
          <dt className="text-sm font-medium text-slate-500">Kategori</dt>
          <dd>{KATEGORI_LABEL[book.kategori]}</dd>
        </div>
        <div>
          <dt className="text-sm font-medium text-slate-500">Lokasi rak</dt>
          <dd>{book.rak ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-sm font-medium text-slate-500">ISBN</dt>
          <dd>{book.isbn ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-sm font-medium text-slate-500">Stok</dt>
          <dd>
            {habis
              ? 'Habis — semua eksemplar sedang dipinjam.'
              : `Tersedia ${book.jumlah_tersedia} dari ${book.jumlah_total} eksemplar.`}
          </dd>
        </div>
      </dl>
      {book.deskripsi ? <p className="mt-4 text-slate-700">{book.deskripsi}</p> : null}

      <div className="mt-6 flex flex-wrap gap-3">
        {canBorrow ? (
          <Button onClick={() => void pinjam()} disabled={habis || borrowing}>
            {habis ? 'Stok habis' : borrowing ? 'Meminjam…' : 'Pinjam buku ini'}
          </Button>
        ) : (
          <p className="text-sm text-slate-600">
            Hanya mahasiswa dan dosen yang bisa meminjam buku.
          </p>
        )}
        <Link to={ROUTES.libraryLoans}>
          <Button variant="outline">Lihat pinjaman saya</Button>
        </Link>
      </div>
      {borrowMsg ? <p className="mt-3 text-sm text-green-700">{borrowMsg}</p> : null}
      {borrowErr ? <p className="mt-3 text-sm text-red-700">{borrowErr}</p> : null}
    </div>
  )
}
