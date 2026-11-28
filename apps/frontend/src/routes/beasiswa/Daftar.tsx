// Modul C2 — Beasiswa: daftar beasiswa (kartu + status buka/tutup +
// batas akhir pendaftaran) + cari + filter.
// Bahasa polos, tanpa jargon dev.

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/client'
import { useAuth } from '@/lib/auth'
import { formatJumlahOrang } from '@/lib/format'
import { listBeasiswa } from './api'
import type { Beasiswa } from './types'
import { labelJenisBeasiswa } from './types'
import { BEASISWA_PATHS, beasiswaDetail } from './beasiswaRoutes'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

function formatTanggal(tanggal: string | null): string {
  if (!tanggal) return 'Tanpa batas waktu'
  const d = new Date(`${tanggal}T00:00:00`)
  if (Number.isNaN(d.getTime())) return tanggal
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })
}

export default function DaftarBeasiswa() {
  const { me } = useAuth()
  const isMahasiswa = me?.role_aktif === 'mahasiswa'
  const isAdmin = me?.role_aktif === 'admin_jurusan' || me?.role_aktif === 'super_admin'

  const [q, setQ] = useState('')
  const [hanyaBuka, setHanyaBuka] = useState(false)
  const [items, setItems] = useState<Beasiswa[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { items: list, total: n } = await listBeasiswa({
        q: q || undefined,
        dibuka: hanyaBuka ? true : undefined,
        per_page: 50,
      })
      setItems(list)
      setTotal(n)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [q, hanyaBuka])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="mx-auto max-w-6xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Beasiswa</h1>
          <p className="mt-1 text-slate-600">
            Bantuan biaya kuliah untuk mahasiswa PNJ — lihat daftarnya, ajukan yang
            cocok, lalu pantau kabar pengajuanmu di satu tempat.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isMahasiswa ? (
            <Link to={BEASISWA_PATHS.pengajuanSaya}>
              <Button variant="outline">Pengajuan Saya</Button>
            </Link>
          ) : null}
          {isAdmin ? (
            <Link to={BEASISWA_PATHS.pengajuan}>
              <Button variant="outline">Semua Pengajuan</Button>
            </Link>
          ) : null}
        </div>
      </div>

      <form
        className="mt-6 flex flex-wrap gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void load()
        }}
      >
        <label className="flex flex-col gap-1 text-sm font-medium">
          Cari nama / pemberi beasiswa
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="mis. KIP Kuliah"
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          />
        </label>
        <label className="flex items-end gap-2 pb-3 text-sm font-medium">
          <input
            type="checkbox"
            checked={hanyaBuka}
            onChange={(e) => setHanyaBuka(e.target.checked)}
            className="h-5 w-5"
          />
          Hanya yang masih dibuka
        </label>
        <span className="flex items-end">
          <Button type="submit">Terapkan filter</Button>
        </span>
      </form>

      <div className="mt-6" aria-live="polite">
        {loading ? (
          <p>Memuat daftar beasiswa…</p>
        ) : error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
            {error}{' '}
            <button type="button" className="underline" onClick={() => void load()}>
              Coba lagi
            </button>
          </p>
        ) : items.length === 0 ? (
          <p className="text-slate-600">Tidak ada beasiswa yang cocok dengan filter.</p>
        ) : (
          <>
            <p className="text-sm text-slate-600">{total} beasiswa ditemukan.</p>
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((b) => (
                <li
                  key={b.id}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-lg font-semibold">{b.nama}</h2>
                      <span
                        className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${
                          b.dibuka ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {b.dibuka ? 'Dibuka' : 'Ditutup'}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">
                      {b.pemberi} · {labelJenisBeasiswa(b.jenis)}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      Kuota: {formatJumlahOrang(b.kuota)} · Batas waktu: {formatTanggal(b.deadline)}
                    </p>
                    {b.deskripsi ? (
                      <p className="mt-2 text-slate-700">{b.deskripsi}</p>
                    ) : null}
                    <div className="mt-4">
                      <Link to={beasiswaDetail(b.id)}>
                        <Button variant="outline" size="sm">
                          Lihat detail &amp; ajukan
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
