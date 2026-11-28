// SuperPNJ — routes/event/EventList.tsx — E01 daftar event (E-02 langkah 1).
// Kartu menampilkan kuota + sisa dari baris terdaftar+hadir (bukan counter).
// Draft hanya terlihat untuk panitianya (aturan server); publikasi/
// berlangsung/selesai untuk semua login.

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { eventApi } from './api'
import { ApiErrorBox, EventCard, PageHeader } from './components/EventUi'
import type { EventItem } from './types'
import { ROUTES } from '@/lib/routes'

export default function EventList() {
  const { me } = useAuth()
  const [events, setEvents] = useState<EventItem[]>([])
  const [status, setStatus] = useState('')
  const [tanggalDari, setTanggalDari] = useState('')
  const [tanggalSampai, setTanggalSampai] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setEvents(await eventApi.list({ status: status || undefined, tanggal_dari: tanggalDari || undefined, tanggal_sampai: tanggalSampai || undefined }))
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [status, tanggalDari, tanggalSampai])

  useEffect(() => {
    void load()
  }, [load])

  const isPanitia = me?.role_aktif === 'panitia_event' || me?.role_aktif === 'super_admin'
  // D2/D3 (walkthrough 28 Nov 2026): /event/sertifikat hanya melayani mahasiswa
  // (backend listMyCertificates butuh mahasiswaId — role lain 403). Link
  // disembunyikan untuk role selain mahasiswa supaya tidak mengarah ke error.
  const isMahasiswa = me?.role_aktif === 'mahasiswa'

  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <PageHeader title="Event" desc="Daftar event kampus — kuota dihitung dari pendaftar terdaftar + hadir.">
        <div className="mt-4 flex flex-wrap gap-3">
          <Link to={ROUTES.eventRegistrations} className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-5 text-base font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50">
            Pendaftaran saya
          </Link>
          {isMahasiswa ? (
            <Link to={ROUTES.eventCertificates} className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-5 text-base font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50">
              Sertifikat saya
            </Link>
          ) : null}
          <Link to={ROUTES.eventVerifikasi} className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-5 text-base font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50">
            Verifikasi sertifikat
          </Link>
          {isPanitia ? (
            <Link to={ROUTES.eventBaru} className="inline-flex h-11 items-center rounded-lg bg-primary-700 px-5 text-base font-medium text-white transition-colors duration-150 hover:bg-primary-600">
              Buat event
            </Link>
          ) : null}
        </div>
      </PageHeader>

      <form
        className="mb-6 flex flex-wrap items-end gap-4 rounded-xl border border-slate-200 bg-white p-4"
        onSubmit={(e) => {
          e.preventDefault()
          void load()
        }}
      >
        <label className="text-base text-slate-700">
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="mt-1 block h-11 rounded-lg border border-slate-300 bg-white px-3 text-base">
            <option value="">Semua</option>
            <option value="publikasi">Dibuka</option>
            <option value="berlangsung">Berlangsung</option>
            <option value="selesai">Selesai</option>
            <option value="draft">Draf (panitia)</option>
            <option value="dibatalkan">Dibatalkan</option>
          </select>
        </label>
        <label className="text-base text-slate-700">
          Dari tanggal
          <input type="date" value={tanggalDari} onChange={(e) => setTanggalDari(e.target.value)} className="mt-1 block h-11 rounded-lg border border-slate-300 px-3 text-base" />
        </label>
        <label className="text-base text-slate-700">
          Sampai tanggal
          <input type="date" value={tanggalSampai} onChange={(e) => setTanggalSampai(e.target.value)} className="mt-1 block h-11 rounded-lg border border-slate-300 px-3 text-base" />
        </label>
        <Button type="submit" disabled={loading}>
          {loading ? 'Memuat…' : 'Terapkan filter'}
        </Button>
      </form>

      {error ? <ApiErrorBox error={error} /> : null}
      {loading ? (
        <p className="text-base text-slate-600" aria-live="polite">Memuat daftar event…</p>
      ) : events.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-base text-slate-600">Belum ada event untuk filter ini.</p>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {events.map((ev) => (
            <EventCard key={ev.id} event={ev} />
          ))}
        </div>
      )}
    </main>
  )
}
