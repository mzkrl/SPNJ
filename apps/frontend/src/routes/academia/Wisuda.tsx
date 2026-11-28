// Modul G — Academia: wisuda.
// Mahasiswa: daftar wisuda periode aktif + status pendaftaran.
// Admin: daftar semua pendaftar + putuskan (verifikasi / setujui / tolak).

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/client'
import { useAuth } from '@/lib/auth'
import { daftarWisuda, decideWisuda, listWisuda, myWisuda } from './api'
import type { Wisuda, WisudaStatus } from './types'
import { STATUS_WISUDA_LABEL } from './types'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

const STATUS_FILTER: Array<WisudaStatus | ''> = ['', 'diajukan', 'diverifikasi', 'disetujui', 'ditolak']

export default function WisudaPage() {
  const { me } = useAuth()
  const isMahasiswa = me?.role_aktif === 'mahasiswa'
  const isAdmin = me?.role_aktif === 'admin_jurusan' || me?.role_aktif === 'super_admin'

  const [items, setItems] = useState<Wisuda[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [periode, setPeriode] = useState('2026-genap')
  const [daftarMsg, setDaftarMsg] = useState('')
  const [daftarErr, setDaftarErr] = useState('')

  const [filterStatus, setFilterStatus] = useState<WisudaStatus | ''>('')
  const [catatan, setCatatan] = useState('')
  const [aksiMsg, setAksiMsg] = useState('')
  const [aksiErr, setAksiErr] = useState('')

  const loadSaya = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { items: list } = await myWisuda({ per_page: 50 })
      setItems(list)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  const loadAdmin = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { items: list } = await listWisuda({
        status: filterStatus || undefined,
        per_page: 100,
      })
      setItems(list)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [filterStatus])

  useEffect(() => {
    if (isMahasiswa) void loadSaya()
    else if (isAdmin) void loadAdmin()
    else setLoading(false)
  }, [isMahasiswa, isAdmin, loadSaya, loadAdmin])

  async function submitDaftar(e: React.FormEvent) {
    e.preventDefault()
    setDaftarMsg('')
    setDaftarErr('')
    try {
      await daftarWisuda(periode.trim())
      setDaftarMsg(`Pendaftaran wisuda periode ${periode.trim()} berhasil dikirim.`)
      await loadSaya()
    } catch (err) {
      setDaftarErr(errMessage(err))
    }
  }

  async function putuskan(id: string, status: 'diverifikasi' | 'disetujui' | 'ditolak') {
    setAksiMsg('')
    setAksiErr('')
    try {
      await decideWisuda(id, { status, catatan: catatan.trim() || undefined })
      setAksiMsg(`Pendaftaran diubah ke “${STATUS_WISUDA_LABEL[status]}”.`)
      await loadAdmin()
    } catch (err) {
      setAksiErr(errMessage(err))
    }
  }

  return (
    <div className="mx-auto max-w-6xl p-6">
      <h1 className="text-2xl font-bold">Wisuda</h1>
      <p className="mt-1 text-slate-600">
        Pendaftaran wisuda periode aktif. Alur: diajukan → diverifikasi → disetujui
        (Admin Jurusan bisa menolak di tiap tahap).
      </p>

      {isMahasiswa ? (
        <>
          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-lg font-semibold">Daftar wisuda</h2>
            <form className="mt-4 flex flex-wrap gap-3" onSubmit={submitDaftar}>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Periode wisuda
                <input
                  value={periode}
                  onChange={(e) => setPeriode(e.target.value)}
                  required
                  placeholder="mis. 2026-genap"
                  className="h-11 rounded-lg border border-slate-300 bg-white px-3"
                />
              </label>
              <span className="flex items-end">
                <Button type="submit">Daftar wisuda</Button>
              </span>
            </form>
            {daftarMsg ? <p className="mt-3 text-sm text-green-700">{daftarMsg}</p> : null}
            {daftarErr ? <p className="mt-3 text-sm text-red-700">{daftarErr}</p> : null}
          </section>

          <section className="mt-6">
            <h2 className="text-lg font-semibold">Status pendaftaran saya</h2>
            {loading ? (
              <p className="mt-2">Memuat…</p>
            ) : error ? (
              <p className="mt-2 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
                {error}{' '}
                <button type="button" className="underline" onClick={() => void loadSaya()}>
                  Coba lagi
                </button>
              </p>
            ) : items.length === 0 ? (
              <p className="mt-2 text-slate-600">Belum ada pendaftaran wisuda.</p>
            ) : (
              <ul className="mt-2 grid gap-3">
                {items.map((w) => (
                  <li key={w.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold">Periode {w.periode}</p>
                      <span className="rounded-full bg-blue-100 px-2 py-1 text-xs font-medium text-blue-800">
                        {STATUS_WISUDA_LABEL[w.status]}
                      </span>
                    </div>
                    {w.catatan ? <p className="mt-2 text-sm text-slate-600">Catatan: {w.catatan}</p> : null}
                    <p className="mt-1 text-xs text-slate-500">
                      Diajukan {Number.isNaN(new Date(w.created_at).getTime()) ? 'Tanggal tidak valid' : new Date(w.created_at).toLocaleString('id-ID')}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}

      {isAdmin ? (
        <section className="mt-6">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Filter status
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value as WisudaStatus | '')}
                className="h-11 rounded-lg border border-slate-300 bg-white px-3"
              >
                <option value="">Semua status</option>
                {STATUS_FILTER.filter((s) => s !== '').map((s) => (
                  <option key={s} value={s}>
                    {STATUS_WISUDA_LABEL[s as WisudaStatus]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Catatan keputusan (opsional, dipakai tombol di bawah)
              <input
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                placeholder="mis. berkas lengkap"
                className="h-11 w-72 max-w-full rounded-lg border border-slate-300 bg-white px-3"
              />
            </label>
          </div>
          {aksiMsg ? <p className="mt-3 text-sm text-green-700">{aksiMsg}</p> : null}
          {aksiErr ? <p className="mt-3 text-sm text-red-700">{aksiErr}</p> : null}
          {loading ? (
            <p className="mt-4">Memuat pendaftar…</p>
          ) : error ? (
            <p className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
              {error}{' '}
              <button type="button" className="underline" onClick={() => void loadAdmin()}>
                Coba lagi
              </button>
            </p>
          ) : items.length === 0 ? (
            <p className="mt-4 text-slate-600">Belum ada pendaftar.</p>
          ) : (
            <table className="mt-4 w-full overflow-hidden rounded-xl border border-slate-200 bg-white text-left text-sm shadow-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-3">Mahasiswa</th>
                  <th className="px-4 py-3">NIM</th>
                  <th className="px-4 py-3">Periode</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Catatan</th>
                  <th className="px-4 py-3">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {items.map((w) => (
                  <tr key={w.id} className="border-t border-slate-200">
                    <td className="px-4 py-3">{w.mahasiswa_nama ?? 'Nama tidak tersedia'}</td>
                    <td className="px-4 py-3">{w.nim ?? '—'}</td>
                    <td className="px-4 py-3">{w.periode}</td>
                    <td className="px-4 py-3">{STATUS_WISUDA_LABEL[w.status]}</td>
                    <td className="px-4 py-3">{w.catatan ?? '—'}</td>
                    <td className="px-4 py-3">
                      <span className="flex flex-wrap gap-2">
                        {w.status === 'diajukan' ? (
                          <>
                            <Button size="sm" variant="outline" onClick={() => void putuskan(w.id, 'diverifikasi')}>
                              Verifikasi
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => void putuskan(w.id, 'ditolak')}>
                              Tolak
                            </Button>
                          </>
                        ) : null}
                        {w.status === 'diverifikasi' ? (
                          <>
                            <Button size="sm" variant="outline" onClick={() => void putuskan(w.id, 'disetujui')}>
                              Setujui
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => void putuskan(w.id, 'ditolak')}>
                              Tolak
                            </Button>
                          </>
                        ) : null}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ) : null}
    </div>
  )
}
