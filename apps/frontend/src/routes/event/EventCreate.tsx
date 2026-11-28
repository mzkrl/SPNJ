// SuperPNJ — routes/event/EventCreate.tsx — E01/E02 buat event + E05 publikasi
// (E-01). Form: judul, deskripsi, poster, penyelenggara (di deskripsi bila
// perlu), ruangan_id opsional, tanggal, jam, kuota (minimal 1 — EDGE: kuota
// ≤ 0 ditolak "Kuota minimal 1."). Cek bentrok ruangan dilakukan server
// (E02 dan E05 mengulang cek) — 409 CONFLICT_DETECTED
// ditampilkan lewat ApiErrorBox: pesan + "Kode laporan" (request_id via tampilKodeLaporan). Event tersimpan sebagai draft;
// tombol "Publikasikan" memanggil E05.

import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { eventApi } from './api'
import { ApiErrorBox, PageHeader } from './components/EventUi'
import type { EventItem } from './types'
import { ROUTES, eventDetail } from '@/lib/routes'

export default function EventCreate() {
  const { me } = useAuth()
  const navigate = useNavigate()
  const [judul, setJudul] = useState('')
  const [deskripsi, setDeskripsi] = useState('')
  const [posterUrl, setPosterUrl] = useState('')
  const [ruanganId, setRuanganId] = useState('')
  const [tanggal, setTanggal] = useState('')
  const [jamMulai, setJamMulai] = useState('')
  const [jamSelesai, setJamSelesai] = useState('')
  const [kuota, setKuota] = useState(100)
  const [created, setCreated] = useState<EventItem | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const isPanitia = me?.role_aktif === 'panitia_event' || me?.role_aktif === 'super_admin'

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    setError(null)
    if (!judul.trim() || !tanggal || !jamMulai || !jamSelesai) {
      setFormError('Judul, tanggal, jam mulai, dan jam selesai wajib diisi.')
      return
    }
    if (!Number.isInteger(kuota) || kuota < 1) {
      setFormError('Kuota minimal 1.')
      return
    }
    if (jamSelesai <= jamMulai) {
      setFormError('Jam selesai harus setelah jam mulai.')
      return
    }
    setBusy(true)
    try {
      const ev = await eventApi.create({
        judul: judul.trim(),
        deskripsi: deskripsi.trim() || undefined,
        poster_url: posterUrl.trim() || undefined,
        ruangan_id: ruanganId.trim() || undefined,
        tanggal,
        jam_mulai: jamMulai,
        jam_selesai: jamSelesai,
        kuota,
      })
      setCreated(ev)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  async function handlePublish() {
    if (!created) return
    setBusy(true)
    setError(null)
    try {
      await eventApi.publish(created.id)
      navigate(eventDetail(created.id))
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const inputCls = 'mt-1 block h-11 w-full rounded-lg border border-slate-300 px-3 text-base'

  return (
    <main className="mx-auto max-w-2xl px-6 py-8">
      <Link to={ROUTES.event} className="text-base text-primary-700 hover:underline">← Kembali ke daftar event</Link>
      <div className="mt-4">
        <PageHeader title="Buat event" desc="Event tersimpan sebagai draf — belum terlihat publik sampai dipublikasikan." />
      </div>

      {!isPanitia ? (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-base text-amber-900">
          Hanya Panitia Event (atau Admin Utama) yang bisa membuat event. Peran aktif Anda saat ini bukan panitia.
        </p>
      ) : null}
      {formError ? (
        <p role="alert" className="mb-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-base text-red-800">{formError}</p>
      ) : null}
      {error ? <div className="mb-4"><ApiErrorBox error={error} /></div> : null}

      {created ? (
        <section className="rounded-xl border border-emerald-300 bg-emerald-50 p-5">
          <h2 className="text-lg font-semibold text-emerald-900">Draf tersimpan: {created.judul}</h2>
          <p className="mt-1 text-base text-emerald-800">
            Draf belum terlihat publik dan belum bisa didaftar. Periksa pratinjau di halaman detail, lalu publikasikan — publikasi mengulang cek bentrok ruangan bila event memakai ruangan.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={handlePublish} disabled={busy}>{busy ? 'Mempublikasikan…' : 'Publikasikan'}</Button>
            <Link to={eventDetail(created.id)} className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-5 text-base font-medium text-slate-700 hover:bg-slate-50">
              Lihat pratinjau
            </Link>
          </div>
        </section>
      ) : (
        <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-5">
          <label className="block text-base font-medium text-slate-700">
            Judul *
            <input value={judul} onChange={(e) => setJudul(e.target.value)} className={inputCls} placeholder="Seminar AI untuk Vokasi" />
          </label>
          <label className="mt-4 block text-base font-medium text-slate-700">
            Deskripsi
            <textarea value={deskripsi} onChange={(e) => setDeskripsi(e.target.value)} rows={4} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-base" />
          </label>
          <label className="mt-4 block text-base font-medium text-slate-700">
            Poster (tautan)
            <input value={posterUrl} onChange={(e) => setPosterUrl(e.target.value)} className={inputCls} placeholder="https://…" inputMode="url" />
          </label>
          <label className="mt-4 block text-base font-medium text-slate-700">
            Ruangan (opsional — bila diisi, kami mengecek bentrok dengan jadwal kuliah, peminjaman, dan event lain)
            <input value={ruanganId} onChange={(e) => setRuanganId(e.target.value)} className={inputCls} placeholder="cth. Aula 1" />
          </label>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label className="block text-base font-medium text-slate-700">
              Tanggal *
              <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className={inputCls} />
            </label>
            <label className="block text-base font-medium text-slate-700">
              Jam mulai *
              <input type="time" value={jamMulai} onChange={(e) => setJamMulai(e.target.value)} className={inputCls} />
            </label>
            <label className="block text-base font-medium text-slate-700">
              Jam selesai *
              <input type="time" value={jamSelesai} onChange={(e) => setJamSelesai(e.target.value)} className={inputCls} />
            </label>
          </div>
          <label className="mt-4 block text-base font-medium text-slate-700">
            Kuota *
            <input type="number" min={1} value={kuota} onChange={(e) => setKuota(Number(e.target.value))} className={inputCls} />
          </label>
          <p className="mt-2 text-sm text-slate-500">Kuota minimal 1. Setelah event dibuka, mengubah tanggal/ruangan/jam harus memberitahu pendaftar — jangan ubah diam-diam.</p>
          <Button type="submit" className="mt-6" disabled={busy || !isPanitia}>
            {busy ? 'Menyimpan…' : 'Simpan sebagai draf'}
          </Button>
        </form>
      )}
    </main>
  )
}
