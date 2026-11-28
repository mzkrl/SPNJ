// Modul B7 — Surat Keterangan: daftar + ajukan.
// Mahasiswa: ajukan surat baru (jenis + keperluan) + daftar surat saya.
// Admin: daftar semua pengajuan + filter status (putusan di halaman detail).

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/client'
import { ROLE_LABELS, useAuth } from '@/lib/auth'
import { ajukanSurat, listSurat, mySurat } from './api'
import type { Surat, SuratJenis, SuratStatus } from './types'
import { SURAT_ALUR, SURAT_JENIS_PILIHAN, SURAT_STATUS_LABEL } from './types'
import { ROUTES, suratDetail } from '@/lib/routes'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

const STATUS_FILTER: Array<SuratStatus | ''> = ['', 'diajukan', 'diproses', 'selesai', 'ditolak']

export default function SuratPage() {
  const { me } = useAuth()
  const isMahasiswa = me?.role_aktif === 'mahasiswa'
  const isAdmin = me?.role_aktif === 'admin_jurusan' || me?.role_aktif === 'super_admin'
  // Backend surat: ajukan + daftar milik sendiri = mahasiswa saja; daftar
  // semua = admin saja (routes.ts surat: MAHASISWA_SAJA / admin guard).
  // Peran lain (dosen, pengelola, ormawa, panitia) tidak punya daftar surat
  // maupun form ajukan — jangan tampilkan teks "Ajukan surat pertama Anda di
  // atas" yang menyesatkan (walkthrough 28 Nov 2026 defect #15/D5/D10/D12).
  const bisaMelihatDaftar = isMahasiswa || isAdmin

  const [items, setItems] = useState<Surat[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [jenis, setJenis] = useState<SuratJenis>('aktif')
  const [keperluan, setKeperluan] = useState('')
  const [ajukanMsg, setAjukanMsg] = useState('')
  const [ajukanErr, setAjukanErr] = useState('')

  const [filterStatus, setFilterStatus] = useState<SuratStatus | ''>('')

  const loadSaya = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { items: list } = await mySurat({ per_page: 50 })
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
      const { items: list } = await listSurat({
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

  async function submitAjukan(e: React.FormEvent) {
    e.preventDefault()
    setAjukanMsg('')
    setAjukanErr('')
    try {
      await ajukanSurat({ jenis, keperluan: keperluan.trim() })
      setAjukanMsg('Pengajuan surat berhasil dikirim. Pantau statusnya di daftar bawah.')
      setKeperluan('')
      await loadSaya()
    } catch (err) {
      setAjukanErr(errMessage(err))
    }
  }

  return (
    <div className="mx-auto max-w-6xl p-6">
      <h1 className="text-2xl font-bold">Surat Keterangan</h1>
      <p className="mt-1 text-slate-600">
        Ajukan surat keterangan tanpa datang ke kampus. Alur: {SURAT_ALUR}
        {' '}— Admin Jurusan bisa menolak di tiap tahap. Surat yang sudah selesai bisa diunduh sebagai PDF.
      </p>

      {isMahasiswa ? (
        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold">Ajukan surat baru</h2>
          <form className="mt-4 flex flex-col gap-3" onSubmit={submitAjukan}>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Jenis surat
              <select
                value={jenis}
                onChange={(e) => setJenis(e.target.value as SuratJenis)}
                className="h-11 rounded-lg border border-slate-300 bg-white px-3"
              >
                {SURAT_JENIS_PILIHAN.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Keperluan
              <textarea
                value={keperluan}
                onChange={(e) => setKeperluan(e.target.value)}
                required
                maxLength={2000}
                rows={3}
                placeholder="mis. Keperluan pendaftaran beasiswa semester genap"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2"
              />
            </label>
            <span>
              <Button type="submit">Kirim pengajuan</Button>
            </span>
          </form>
          {ajukanMsg ? <p className="mt-3 text-sm text-green-700">{ajukanMsg}</p> : null}
          {ajukanErr ? <p className="mt-3 text-sm text-red-700">{ajukanErr}</p> : null}
        </section>
      ) : null}

      {!bisaMelihatDaftar ? (
        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold">Surat keterangan hanya untuk mahasiswa</h2>
          <p className="mt-2 text-slate-700">
            Surat keterangan hanya bisa diajukan oleh mahasiswa dan diproses oleh Admin Jurusan. Kamu masuk sebagai{' '}
            {me ? ROLE_LABELS[me.role_aktif] : 'Tidak diketahui'} — peran ini tidak memiliki pengajuan surat.
          </p>
          <Link to={ROUTES.dashboard} className="mt-3 inline-block text-sm font-medium text-blue-700 underline">
            Kembali ke Dashboard
          </Link>
        </section>
      ) : (
        <section className="mt-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-lg font-semibold">{isAdmin ? 'Semua pengajuan surat' : 'Surat saya'}</h2>
          {isAdmin ? (
            <label className="flex flex-col gap-1 text-sm font-medium">
              Filter status
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value as SuratStatus | '')}
                className="h-11 rounded-lg border border-slate-300 bg-white px-3"
              >
                <option value="">Semua status</option>
                {STATUS_FILTER.filter((s) => s !== '').map((s) => (
                  <option key={s} value={s}>
                    {SURAT_STATUS_LABEL[s as SuratStatus]}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        {loading ? (
          <p className="mt-2">Memuat…</p>
        ) : error ? (
          <p className="mt-2 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
            {error}{' '}
            <button
              type="button"
              className="underline"
              onClick={() => void (isAdmin ? loadAdmin() : loadSaya())}
            >
              Coba lagi
            </button>
          </p>
        ) : items.length === 0 ? (
          <p className="mt-2 text-slate-600">
            {isAdmin ? 'Belum ada pengajuan surat.' : 'Belum ada surat. Ajukan surat pertama Anda di atas.'}
          </p>
        ) : (
          <ul className="mt-2 grid gap-3">
            {items.map((s) => (
              <li key={s.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">
                    {isAdmin ? `${s.pemohon_nama ?? 'Nama tidak tersedia'} — ` : ''}
                    Surat {SURAT_JENIS_PILIHAN.find((p) => p.value === s.jenis)?.label.split(' — ')[0] ?? 'Jenis tidak diketahui'}
                  </p>
                  <span className="rounded-full bg-blue-100 px-2 py-1 text-xs font-medium text-blue-800">
                    {SURAT_STATUS_LABEL[s.status]}
                  </span>
                </div>
                <p className="mt-2 text-sm text-slate-600">{s.keperluan}</p>
                {s.catatan_admin ? (
                  <p className="mt-1 text-sm text-slate-600">Catatan Admin Jurusan: {s.catatan_admin}</p>
                ) : null}
                <p className="mt-1 text-xs text-slate-500">
                  Diajukan {Number.isNaN(new Date(s.created_at).getTime()) ? 'Tanggal tidak valid' : new Date(s.created_at).toLocaleString('id-ID')}
                </p>
                <Link to={suratDetail(s.id)} className="mt-2 inline-block text-sm font-medium text-blue-700 underline">
                  Lihat detail
                </Link>
              </li>
            ))}
          </ul>
        )}
        </section>
      )}
    </div>
  )
}
