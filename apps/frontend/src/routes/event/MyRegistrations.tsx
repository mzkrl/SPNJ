// SuperPNJ — routes/event/MyRegistrations.tsx — "Pendaftaran saya" (E-02
// langkah 5, E-05). Menampilkan registrasi_event milik saya + status + tautan
// presensi /attend + tombol batal (dengan konfirmasi; batal → waiting list
// teratas naik otomatis, P0-08).
//
// CATATAN KONTRAK: katalog E01–E14 tidak menyediakan endpoint khusus
// "registrasi saya" — halaman ini memuat daftar event lalu E03 per event dan
// menyaring yang punya registrasi_saya. Skala demo kecil (seed: 3 event),
// jadi ini dapat diterima; bila backend menambah GET /registrations/me,
// ganti isi load() tanpa mengubah layar.

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { eventApi } from './api'
import { ApiErrorBox, PageHeader, StatusBadge } from './components/EventUi'
import { formatJam, formatTanggal, formatWaktu } from './helpers'
import type { EventItem } from './types'
import { ROUTES, attendEvent, eventDetail } from '@/lib/routes'

export default function MyRegistrations() {
  const [mine, setMine] = useState<EventItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [actionError, setActionError] = useState<unknown>(null)
  const [actionMsg, setActionMsg] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const list = await eventApi.list({})
      const details = await Promise.all(list.map((ev) => eventApi.get(ev.id).catch(() => null)))
      setMine(details.filter((ev): ev is EventItem => ev !== null && ev.registrasi_saya != null))
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function handleCancel(eventId: string) {
    setBusyId(eventId)
    setActionError(null)
    setActionMsg(null)
    try {
      await eventApi.cancelRegistration(eventId)
      setActionMsg('Pendaftaran dibatalkan. Kursi Anda diteruskan ke peserta daftar tunggu teratas secara otomatis.')
      setConfirmId(null)
      await load()
    } catch (e) {
      setActionError(e)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-8">
      <Link to={ROUTES.event} className="text-base text-primary-700 hover:underline">← Kembali ke daftar event</Link>
      <div className="mt-4">
        <PageHeader title="Pendaftaran saya" desc="Semua event yang Anda daftarkan — beserta status dan bukti pendaftaran." />
      </div>
      {actionMsg ? (
        <div role="status" className="mb-4 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-base text-emerald-800">{actionMsg}</div>
      ) : null}
      {actionError ? <div className="mb-4"><ApiErrorBox error={actionError} /></div> : null}
      {error ? <ApiErrorBox error={error} /> : null}
      {loading ? (
        <p className="text-base text-slate-600" aria-live="polite">Memuat pendaftaran Anda…</p>
      ) : mine.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-base text-slate-600">
          Anda belum terdaftar di event apa pun. <Link to={ROUTES.event} className="font-medium text-primary-700 hover:underline">Lihat daftar event →</Link>
        </p>
      ) : (
        <ul className="space-y-4">
          {mine.map((ev) => {
            const reg = ev.registrasi_saya
            if (!reg) return null
            return (
              <li key={ev.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900">
                      <Link to={eventDetail(ev.id)} className="hover:text-primary-700 hover:underline">{ev.judul}</Link>
                    </h2>
                    <p className="mt-1 text-base text-slate-600">{formatTanggal(ev.tanggal)} · {formatJam(ev.jam_mulai, ev.jam_selesai)}</p>
                    {/* registered_at kosong bila backend hanya mengirim
                        status string (normalisasi api.ts) — jangan render
                        "Terdaftar pada ." (walkthrough 28 Nov D7). */}
                    {reg.registered_at ? (
                      <p className="mt-1 text-base text-slate-600">Terdaftar pada {formatWaktu(reg.registered_at)}</p>
                    ) : null}
                  </div>
                  <StatusBadge status={reg.status} />
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {reg.status === 'terdaftar' ? (
                    <Link to={attendEvent(ev.id)} className="inline-flex h-11 items-center rounded-lg bg-primary-700 px-5 text-base font-medium text-white transition-colors duration-150 hover:bg-primary-600">
                      Buka presensi
                    </Link>
                  ) : null}
                  {reg.status === 'hadir' ? (
                    <Link to={ROUTES.eventCertificates} className="inline-flex h-11 items-center rounded-lg bg-primary-700 px-5 text-base font-medium text-white transition-colors duration-150 hover:bg-primary-600">
                      Lihat sertifikat saya
                    </Link>
                  ) : null}
                  {(reg.status === 'terdaftar' || reg.status === 'waiting_list') && confirmId !== ev.id ? (
                    <Button variant="outline" onClick={() => setConfirmId(ev.id)} disabled={busyId === ev.id}>
                      Batalkan pendaftaran
                    </Button>
                  ) : null}
                </div>
                {confirmId === ev.id ? (
                  <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4">
                    <p className="text-base text-amber-900">Batalkan pendaftaran ke {ev.judul}? Kursi Anda diteruskan ke daftar tunggu teratas.</p>
                    <div className="mt-3 flex gap-2">
                      <Button variant="outline" onClick={() => void handleCancel(ev.id)} disabled={busyId === ev.id}>Ya, batalkan</Button>
                      <Button variant="ghost" onClick={() => setConfirmId(null)} disabled={busyId === ev.id}>Tidak jadi</Button>
                    </div>
                  </div>
                ) : null}
                {reg.status === 'waiting_list' ? (
                  <p className="mt-3 text-base text-amber-800">Anda di daftar tunggu — bila ada yang batal, peserta teratas naik otomatis dan Anda diberitahu.</p>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </main>
  )
}
