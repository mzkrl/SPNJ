// Modul F — Perpustakaan: pinjaman saya (kembalikan) + usulan saya +
// antrean usulan untuk admin (putuskan disetujui/ditolak).

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/client'
import { useAuth } from '@/lib/auth'
import { ROUTES } from '@/lib/routes'
import {
  decideSuggestion,
  listLoans,
  listSuggestions,
  markLost,
  returnBook,
} from './api'
import type { PeminjamanBuku, UsulanBuku } from './types'
import { STATUS_PINJAMAN_LABEL, STATUS_USULAN_LABEL } from './types'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

export default function PinjamanSaya() {
  const { me } = useAuth()
  const isAdmin = me?.role_aktif === 'admin_jurusan' || me?.role_aktif === 'super_admin'

  const [loans, setLoans] = useState<PeminjamanBuku[]>([])
  const [suggestions, setSuggestions] = useState<UsulanBuku[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [l, s] = await Promise.all([
        listLoans({ per_page: 50 }),
        listSuggestions({ per_page: 50 }),
      ])
      setLoans(l.items)
      setSuggestions(s.items)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function kembali(id: string) {
    setNotice('')
    try {
      await returnBook(id)
      setNotice('Buku berhasil dikembalikan. Terima kasih!')
      await load()
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function hilang(id: string) {
    setNotice('')
    try {
      await markLost(id)
      setNotice('Pinjaman ditandai hilang. Stok total buku berkurang satu.')
      await load()
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function putuskan(id: string, status: 'disetujui' | 'ditolak') {
    setNotice('')
    try {
      await decideSuggestion(id, { status })
      setNotice(`Usulan ${status === 'disetujui' ? 'disetujui' : 'ditolak'}.`)
      await load()
    } catch (e) {
      setError(errMessage(e))
    }
  }

  return (
    <div className="mx-auto max-w-6xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{isAdmin ? 'Semua Pinjaman' : 'Pinjaman Saya'}</h1>
          <p className="mt-1 text-slate-600">
            {isAdmin
              ? 'Semua pinjaman buku — admin memproses pengembalian dan kehilangan. Masa pinjam 14 hari.'
              : 'Buku yang sedang dipinjam dan riwayat pengembalian. Masa pinjam 14 hari.'}
          </p>
        </div>
        <Link to={ROUTES.library}>
          <Button variant="outline">Kembali ke katalog</Button>
        </Link>
      </div>

      {notice ? <p className="mt-4 text-sm text-green-700">{notice}</p> : null}
      {error ? (
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
          {error}
        </p>
      ) : null}

      <div className="mt-6" aria-live="polite">
        {loading ? (
          <p>Memuat pinjaman…</p>
        ) : loans.length === 0 ? (
          <p className="text-slate-600">Belum ada pinjaman. Yuk pinjam buku dari katalog.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {loans.map((l) => (
              <li
                key={l.id}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-lg font-semibold">{l.buku_judul ?? 'Buku'}</h2>
                  <span
                    className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${
                      l.status === 'dipinjam'
                        ? 'bg-blue-100 text-blue-800'
                        : l.status === 'dikembalikan'
                          ? 'bg-green-100 text-green-800'
                          : 'bg-red-100 text-red-800'
                    }`}
                  >
                    {STATUS_PINJAMAN_LABEL[l.status] ?? 'Status tidak diketahui'}
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-600">
                  Pinjam {l.tanggal_pinjam} · Jatuh tempo {l.tanggal_jatuh_tempo}
                </p>
                {l.tanggal_kembali ? (
                  <p className="mt-1 text-sm text-slate-600">
                    Dikembalikan {l.tanggal_kembali}
                  </p>
                ) : null}
                {l.peminjam_nama && isAdmin ? (
                  <p className="mt-1 text-sm text-slate-600">Peminjam: {l.peminjam_nama}</p>
                ) : null}
                {l.terlambat && l.status === 'dipinjam' ? (
                  <p className="mt-2 text-sm font-medium text-amber-700">
                    Terlambat — sudah lewat jatuh tempo.
                  </p>
                ) : null}
                <div className="mt-4 flex gap-2">
                  {l.status === 'dipinjam' ? (
                    <Button size="sm" onClick={() => void kembali(l.id)}>
                      Kembalikan
                    </Button>
                  ) : null}
                  {l.status === 'dipinjam' && isAdmin ? (
                    <Button size="sm" variant="outline" onClick={() => void hilang(l.id)}>
                      Tandai hilang
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <section className="mt-10">
        <h2 className="text-lg font-semibold">
          {isAdmin ? 'Usulan buku masuk' : 'Usulan buku saya'}
        </h2>
        {suggestions.length === 0 ? (
          <p className="mt-2 text-slate-600">Belum ada usulan.</p>
        ) : (
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {suggestions.map((s) => (
              <li
                key={s.id}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold">{s.judul}</h3>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-xs font-medium">
                    {STATUS_USULAN_LABEL[s.status] ?? 'Status tidak diketahui'}
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-600">
                  {s.penulis}
                  {s.pengusul_nama ? ` · diusulkan oleh ${s.pengusul_nama}` : ''}
                </p>
                {s.alasan ? <p className="mt-2 text-slate-700">{s.alasan}</p> : null}
                {s.catatan_admin ? (
                  <p className="mt-2 text-sm text-slate-600">
                    Catatan Admin Jurusan: {s.catatan_admin}
                  </p>
                ) : null}
                {isAdmin && s.status === 'diajukan' ? (
                  <div className="mt-4 flex gap-2">
                    <Button size="sm" onClick={() => void putuskan(s.id, 'disetujui')}>
                      Setujui
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void putuskan(s.id, 'ditolak')}
                    >
                      Tolak
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
