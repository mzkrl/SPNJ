// Modul C2 — Beasiswa: semua pengajuan (admin jurusan / super_admin) —
// filter status + putuskan (lolos berkas / diterima / ditolak) + catatan.
// Bahasa polos, tanpa jargon dev.

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { listPengajuan, putuskanPengajuan } from './api'
import type { PengajuanBeasiswa, PengajuanBeasiswaStatus } from './types'
import { STATUS_PENGAJUAN_LABEL } from './types'
import { BEASISWA_PATHS, beasiswaDetail } from './beasiswaRoutes'
import { ApiError } from '@/api/client'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

const STATUS_OPTIONS: Array<PengajuanBeasiswaStatus | ''> = [
  '',
  'diajukan',
  'lolos_berkas',
  'diterima',
  'ditolak',
]

const STATUS_STYLE: Record<PengajuanBeasiswaStatus, string> = {
  diajukan: 'bg-slate-200 text-slate-700',
  lolos_berkas: 'bg-blue-100 text-blue-800',
  diterima: 'bg-green-100 text-green-800',
  ditolak: 'bg-red-100 text-red-800',
}

export default function DaftarPengajuan() {
  const [status, setStatus] = useState<PengajuanBeasiswaStatus | ''>('')
  const [items, setItems] = useState<PengajuanBeasiswa[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [catatan, setCatatan] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState('')
  const [aksiErr, setAksiErr] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { items: list, total: n } = await listPengajuan({
        status: status || undefined,
        per_page: 50,
      })
      setItems(list)
      setTotal(n)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [status])

  useEffect(() => {
    void load()
  }, [load])

  async function putuskan(
    id: string,
    next: 'lolos_berkas' | 'diterima' | 'ditolak',
  ) {
    setMsg('')
    setAksiErr('')
    try {
      await putuskanPengajuan(id, {
        status: next,
        catatan_admin: catatan[id]?.trim() || undefined,
      })
      setMsg(`Pengajuan diubah ke “${STATUS_PENGAJUAN_LABEL[next]}”.`)
      await load()
    } catch (e) {
      setAksiErr(errMessage(e))
    }
  }

  return (
    <div className="mx-auto max-w-4xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Semua Pengajuan Beasiswa</h1>
          <p className="mt-1 text-slate-600">
            Periksa data pelamar (NIM, prodi, IPK, SKS) di bawah, lalu teruskan
            ke tahap berikutnya atau putuskan diterima / ditolak. Pengajuan
            ini tidak menyertakan berkas — belum ada unggah berkas di flow
            pengajuan, jadi keputusan diambil dari data akademik yang tampil.
          </p>
        </div>
        <Link to={BEASISWA_PATHS.daftar} className="text-sm underline">
          Kembali ke daftar beasiswa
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
          Status pengajuan
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as PengajuanBeasiswaStatus | '')}
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          >
            <option value="">Semua status</option>
            {STATUS_OPTIONS.filter((s) => s !== '').map((s) => (
              <option key={s} value={s}>
                {STATUS_PENGAJUAN_LABEL[s as PengajuanBeasiswaStatus]}
              </option>
            ))}
          </select>
        </label>
        <span className="flex items-end">
          <Button type="submit">Terapkan filter</Button>
        </span>
      </form>

      {msg ? <p className="mt-4 text-sm text-green-700">{msg}</p> : null}
      {aksiErr ? <p className="mt-4 text-sm text-red-700">{aksiErr}</p> : null}

      <div className="mt-6" aria-live="polite">
        {loading ? (
          <p>Memuat pengajuan…</p>
        ) : error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
            {error}{' '}
            <button type="button" className="underline" onClick={() => void load()}>
              Coba lagi
            </button>
          </p>
        ) : items.length === 0 ? (
          <p className="text-slate-600">Tidak ada pengajuan yang cocok dengan filter.</p>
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
                    <div>
                      <Link to={beasiswaDetail(p.beasiswa_id)} className="text-lg font-semibold underline">
                        {p.beasiswa_nama ?? 'Beasiswa'}
                      </Link>
                      <p className="mt-1 text-sm text-slate-600">
                        {p.pemohon_nama ?? 'Mahasiswa'} · diajukan{' '}
                        {Number.isNaN(new Date(p.created_at).getTime())
                          ? 'Tanggal tidak valid'
                          : new Date(p.created_at).toLocaleDateString('id-ID', {
                              day: 'numeric',
                              month: 'long',
                              year: 'numeric',
                            })}
                      </p>
                      <p className="mt-1 text-sm text-slate-700">
                        NIM: {p.pemohon_nim ?? '—'} · Prodi: {p.pemohon_prodi ?? '—'} · IPK:{' '}
                        {p.ipk === null || p.ipk === undefined ? 'Belum ada nilai' : p.ipk.toFixed(2)} · Total SKS:{' '}
                        {p.total_sks ?? 0}
                      </p>
                      <p className="mt-1 text-sm text-slate-600">
                        Berkas: belum tersedia — pengajuan ini tidak menyertakan berkas
                        (belum ada unggah berkas di flow pengajuan).
                      </p>
                      {p.catatan_admin ? (
                        <p className="mt-1 text-sm text-slate-700">
                          Catatan Admin Jurusan: {p.catatan_admin}
                        </p>
                      ) : null}
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${STATUS_STYLE[p.status]}`}
                    >
                      {STATUS_PENGAJUAN_LABEL[p.status]}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <label className="flex flex-col gap-1 text-sm font-medium">
                      Catatan untuk mahasiswa (opsional)
                      <input
                        value={catatan[p.id] ?? ''}
                        onChange={(e) =>
                          setCatatan((c) => ({ ...c, [p.id]: e.target.value }))
                        }
                        placeholder="mis. berkas kurang: slip gaji orang tua"
                        className="h-11 w-72 rounded-lg border border-slate-300 bg-white px-3"
                      />
                    </label>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={p.status !== 'diajukan'}
                      onClick={() => void putuskan(p.id, 'lolos_berkas')}
                    >
                      Lolos berkas
                    </Button>
                    <Button
                      size="sm"
                      disabled={p.status !== 'diajukan' && p.status !== 'lolos_berkas'}
                      onClick={() => void putuskan(p.id, 'diterima')}
                    >
                      Terima
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={p.status !== 'diajukan' && p.status !== 'lolos_berkas'}
                      onClick={() => void putuskan(p.id, 'ditolak')}
                    >
                      Tolak
                    </Button>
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
