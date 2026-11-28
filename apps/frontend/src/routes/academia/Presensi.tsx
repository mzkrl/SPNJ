// Modul G — Academia: presensi kuliah.
// Mahasiswa: riwayat + ringkasan + check-in mandiri (hanya sesi hari ini).
// Dosen/admin: rekap satu sesi + catat presensi untuk mahasiswa.

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { listPresensiBySession, myPresensi, recordPresensi } from './api'
import type { Presensi, PresensiStatus } from './types'
import { STATUS_PRESENSI_LABEL } from './types'
import { ApiError } from '@/api/client'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

const STATUS_OPTIONS: PresensiStatus[] = ['hadir', 'izin', 'sakit', 'alpa']

export default function PresensiPage() {
  const { me } = useAuth()
  const isMahasiswa = me?.role_aktif === 'mahasiswa'
  const isDosenAdmin =
    me?.role_aktif === 'dosen' ||
    me?.role_aktif === 'admin_jurusan' ||
    me?.role_aktif === 'super_admin'

  const [items, setItems] = useState<Presensi[]>([])
  const [ringkasan, setRingkasan] = useState({ hadir: 0, izin: 0, sakit: 0, alpa: 0, total: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [sesiId, setSesiId] = useState('')
  const [status, setStatus] = useState<PresensiStatus>('hadir')
  const [catatan, setCatatan] = useState('')
  const [checkMsg, setCheckMsg] = useState('')
  const [checkErr, setCheckErr] = useState('')

  const [rekapSesiId, setRekapSesiId] = useState('')
  const [rekap, setRekap] = useState<Presensi[]>([])
  const [rekapTotal, setRekapTotal] = useState(0)
  const [rekapLoading, setRekapLoading] = useState(false)
  const [rekapErr, setRekapErr] = useState('')

  const [catatSesiId, setCatatSesiId] = useState('')
  const [catatMhsId, setCatatMhsId] = useState('')
  const [catatStatus, setCatatStatus] = useState<PresensiStatus>('hadir')
  const [catatCatatan, setCatatCatatan] = useState('')
  const [catatMsg, setCatatMsg] = useState('')
  const [catatErr, setCatatErr] = useState('')

  const loadSaya = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await myPresensi()
      setItems(data.items)
      setRingkasan(data.ringkasan)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (isMahasiswa) void loadSaya()
    else setLoading(false)
  }, [isMahasiswa, loadSaya])

  async function submitCheckIn(e: React.FormEvent) {
    e.preventDefault()
    setCheckMsg('')
    setCheckErr('')
    try {
      await recordPresensi({
        class_session_id: sesiId.trim(),
        status,
        catatan: catatan.trim() || undefined,
      })
      setCheckMsg('Presensi berhasil dicatat.')
      setSesiId('')
      setCatatan('')
      await loadSaya()
    } catch (err) {
      setCheckErr(errMessage(err))
    }
  }

  async function submitRekap(e: React.FormEvent) {
    e.preventDefault()
    setRekapLoading(true)
    setRekapErr('')
    try {
      const { items: list, total } = await listPresensiBySession({
        class_session_id: rekapSesiId.trim(),
        per_page: 100,
      })
      setRekap(list)
      setRekapTotal(total)
    } catch (err) {
      setRekapErr(errMessage(err))
    } finally {
      setRekapLoading(false)
    }
  }

  async function submitCatat(e: React.FormEvent) {
    e.preventDefault()
    setCatatMsg('')
    setCatatErr('')
    try {
      await recordPresensi({
        class_session_id: catatSesiId.trim(),
        mahasiswa_id: catatMhsId.trim(),
        status: catatStatus,
        catatan: catatCatatan.trim() || undefined,
      })
      setCatatMsg('Presensi berhasil dicatat.')
      setCatatCatatan('')
      if (rekapSesiId.trim() === catatSesiId.trim()) await submitRekap(e)
    } catch (err) {
      setCatatErr(errMessage(err))
    }
  }

  return (
    <div className="mx-auto max-w-6xl p-6">
      <h1 className="text-2xl font-bold">Presensi Kuliah</h1>
      <p className="mt-1 text-slate-600">
        Kehadiran kuliah — dulu dicatat di kertas absen, sekarang langsung dari sini.
        Mahasiswa boleh mencatat kehadiran sendiri hanya untuk sesi hari ini.
      </p>

      {isMahasiswa ? (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {(
              [
                ['Hadir', ringkasan.hadir, 'bg-green-100 text-green-800'],
                ['Izin', ringkasan.izin, 'bg-amber-100 text-amber-800'],
                ['Sakit', ringkasan.sakit, 'bg-orange-100 text-orange-800'],
                ['Alpa', ringkasan.alpa, 'bg-red-100 text-red-800'],
                ['Total', ringkasan.total, 'bg-slate-100 text-slate-800'],
              ] as const
            ).map(([label, n, cls]) => (
              <div key={label} className={`rounded-xl p-4 ${cls}`}>
                <p className="text-sm font-medium">{label}</p>
                <p className="mt-1 text-2xl font-bold">{n}</p>
              </div>
            ))}
          </div>

          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-lg font-semibold">Presensi sesi hari ini</h2>
            <p className="mt-1 text-sm text-slate-600">
              Masukkan kode sesi kuliah hari ini (ada di jadwal kuliah atau dari dosen).
            </p>
            <form className="mt-4 flex flex-wrap gap-3" onSubmit={submitCheckIn}>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Sesi kuliah
                <input
                  value={sesiId}
                  onChange={(e) => setSesiId(e.target.value)}
                  required
                  placeholder="mis. Algoritma & Pemrograman — Senin 07.00"
                  className="h-11 w-80 max-w-full rounded-lg border border-slate-300 bg-white px-3"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Status
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as PresensiStatus)}
                  className="h-11 rounded-lg border border-slate-300 bg-white px-3"
                >
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_PRESENSI_LABEL[s]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Catatan (opsional)
                <input
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  placeholder="mis. izin keperluan keluarga"
                  className="h-11 rounded-lg border border-slate-300 bg-white px-3"
                />
              </label>
              <span className="flex items-end">
                <Button type="submit">Catat presensi</Button>
              </span>
            </form>
            {checkMsg ? <p className="mt-3 text-sm text-green-700">{checkMsg}</p> : null}
            {checkErr ? <p className="mt-3 text-sm text-red-700">{checkErr}</p> : null}
          </section>

          <div className="mt-6" aria-live="polite">
            {loading ? (
              <p>Memuat riwayat presensi…</p>
            ) : error ? (
              <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
                {error}{' '}
                <button type="button" className="underline" onClick={() => void loadSaya()}>
                  Coba lagi
                </button>
              </p>
            ) : items.length === 0 ? (
              <p className="text-slate-600">Belum ada presensi tercatat.</p>
            ) : (
              <table className="w-full overflow-hidden rounded-xl border border-slate-200 bg-white text-left text-sm shadow-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3">Tanggal</th>
                    <th className="px-4 py-3">Mata kuliah</th>
                    <th className="px-4 py-3">Jam</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Dicatat oleh</th>
                    <th className="px-4 py-3">Catatan</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((p) => (
                    <tr key={p.id} className="border-t border-slate-200">
                      <td className="px-4 py-3">{p.tanggal}</td>
                      <td className="px-4 py-3">
                        {p.mata_kuliah_nama ?? '—'}
                        {p.mata_kuliah_kode ? ` (${p.mata_kuliah_kode})` : ''}
                      </td>
                      <td className="px-4 py-3">
                        {p.jam_mulai && p.jam_selesai ? `${p.jam_mulai}–${p.jam_selesai}` : '—'}
                      </td>
                      <td className="px-4 py-3">{STATUS_PRESENSI_LABEL[p.status]}</td>
                      <td className="px-4 py-3">{p.dicatat_oleh_nama ?? '—'}</td>
                      <td className="px-4 py-3">{p.catatan ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      ) : null}

      {isDosenAdmin ? (
        <>
          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-lg font-semibold">Catat presensi mahasiswa</h2>
            <form className="mt-4 flex flex-wrap gap-3" onSubmit={submitCatat}>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Sesi kuliah
                <input
                  value={catatSesiId}
                  onChange={(e) => setCatatSesiId(e.target.value)}
                  required
                  placeholder="mis. Algoritma & Pemrograman — Senin 07.00"
                  className="h-11 w-72 max-w-full rounded-lg border border-slate-300 bg-white px-3"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Nama mahasiswa
                <input
                  value={catatMhsId}
                  onChange={(e) => setCatatMhsId(e.target.value)}
                  required
                  placeholder="mis. Andi Pratama — NIM 23121000"
                  className="h-11 w-72 max-w-full rounded-lg border border-slate-300 bg-white px-3"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Status
                <select
                  value={catatStatus}
                  onChange={(e) => setCatatStatus(e.target.value as PresensiStatus)}
                  className="h-11 rounded-lg border border-slate-300 bg-white px-3"
                >
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_PRESENSI_LABEL[s]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Catatan (opsional)
                <input
                  value={catatCatatan}
                  onChange={(e) => setCatatCatatan(e.target.value)}
                  className="h-11 rounded-lg border border-slate-300 bg-white px-3"
                />
              </label>
              <span className="flex items-end">
                <Button type="submit">Catat</Button>
              </span>
            </form>
            {catatMsg ? <p className="mt-3 text-sm text-green-700">{catatMsg}</p> : null}
            {catatErr ? <p className="mt-3 text-sm text-red-700">{catatErr}</p> : null}
          </section>

          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-lg font-semibold">Rekap satu sesi</h2>
            <form className="mt-4 flex flex-wrap gap-3" onSubmit={submitRekap}>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Sesi kuliah
                <input
                  value={rekapSesiId}
                  onChange={(e) => setRekapSesiId(e.target.value)}
                  required
                  placeholder="mis. Algoritma & Pemrograman — Senin 07.00"
                  className="h-11 w-80 max-w-full rounded-lg border border-slate-300 bg-white px-3"
                />
              </label>
              <span className="flex items-end">
                <Button type="submit">Lihat rekap</Button>
              </span>
            </form>
            {rekapErr ? <p className="mt-3 text-sm text-red-700">{rekapErr}</p> : null}
            {rekapLoading ? (
              <p className="mt-3">Memuat rekap…</p>
            ) : rekap.length > 0 ? (
              <div className="mt-4">
                <p className="text-sm text-slate-600">{rekapTotal} presensi tercatat di sesi ini.</p>
                <table className="mt-2 w-full text-left text-sm">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-4 py-2">Mahasiswa</th>
                      <th className="px-4 py-2">Status</th>
                      <th className="px-4 py-2">Waktu</th>
                      <th className="px-4 py-2">Dicatat oleh</th>
                      <th className="px-4 py-2">Catatan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rekap.map((p) => (
                      <tr key={p.id} className="border-t border-slate-200">
                        <td className="px-4 py-2">{p.mahasiswa_nama ?? 'Nama belum tersedia'}</td>
                        <td className="px-4 py-2">{STATUS_PRESENSI_LABEL[p.status]}</td>
                        <td className="px-4 py-2">{Number.isNaN(new Date(p.waktu_presensi).getTime()) ? 'Tanggal tidak valid' : new Date(p.waktu_presensi).toLocaleString('id-ID')}</td>
                        <td className="px-4 py-2">{p.dicatat_oleh_nama ?? '—'}</td>
                        <td className="px-4 py-2">{p.catatan ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
        </>
      ) : null}
    </div>
  )
}
