// Modul C2 — Beasiswa: pengajuan saya (mahasiswa) — riwayat + status
// tiap pengajuan beserta catatan dari admin.
// Bahasa polos, tanpa jargon dev.

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { myPengajuan } from './api'
import type { PengajuanBeasiswa } from './types'
import { STATUS_PENGAJUAN_LABEL } from './types'
import { BEASISWA_PATHS, beasiswaDetail } from './beasiswaRoutes'
import { ApiError } from '@/api/client'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

function formatWaktu(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })
}

const STATUS_STYLE: Record<PengajuanBeasiswa['status'], string> = {
  diajukan: 'bg-slate-200 text-slate-700',
  lolos_berkas: 'bg-blue-100 text-blue-800',
  diterima: 'bg-green-100 text-green-800',
  ditolak: 'bg-red-100 text-red-800',
}

export default function PengajuanSaya() {
  const [items, setItems] = useState<PengajuanBeasiswa[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { items: list, total: n } = await myPengajuan({ per_page: 50 })
      setItems(list)
      setTotal(n)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="mx-auto max-w-3xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Pengajuan Saya</h1>
          <p className="mt-1 text-slate-600">
            Semua beasiswa yang sudah kamu ajukan, beserta kabar terbarunya dari Admin Jurusan.
          </p>
        </div>
        <Link to={BEASISWA_PATHS.daftar} className="text-sm underline">
          Cari beasiswa lain
        </Link>
      </div>

      <div className="mt-6" aria-live="polite">
        {loading ? (
          <p>Memuat pengajuanmu…</p>
        ) : error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
            {error}{' '}
            <button type="button" className="underline" onClick={() => void load()}>
              Coba lagi
            </button>
          </p>
        ) : items.length === 0 ? (
          <p className="text-slate-600">
            Kamu belum mengajukan beasiswa apa pun.{' '}
            <Link to={BEASISWA_PATHS.daftar} className="underline">
              Lihat daftar beasiswa
            </Link>
          </p>
        ) : (
          <>
            <p className="text-sm text-slate-600">{total} pengajuan.</p>
            <ul className="mt-4 space-y-4">
              {items.map((p) => (
                <li
                  key={p.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <Link to={beasiswaDetail(p.beasiswa_id)} className="text-lg font-semibold underline">
                      {p.beasiswa_nama ?? 'Beasiswa'}
                    </Link>
                    <span
                      className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${STATUS_STYLE[p.status]}`}
                    >
                      {STATUS_PENGAJUAN_LABEL[p.status]}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    Diajukan {formatWaktu(p.created_at)}
                  </p>
                  {p.catatan_admin ? (
                    <p className="mt-2 text-slate-700">Catatan Admin Jurusan: {p.catatan_admin}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}
