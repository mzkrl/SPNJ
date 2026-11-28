// SuperPNJ — routes/event/EventDetail.tsx — E03 detail + E06 registrasi +
// E07 pembatalan (E-02, E-05). Kuota penuh → waiting_list OTOMATIS, bukan
// error: tombol tetap aktif dengan label "Daftar (waiting list)". Pembatalan
// → server menaikkan waiting list teratas otomatis + notifikasi (P0-08).
// Presensi QR bukan di layar ini — tautan ke /attend (milik agen QR).

import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { eventApi } from './api'
import { ApiErrorBox, PageHeader, QuotaBar, StatusBadge } from './components/EventUi'
import { formatJam, formatTanggal, formatWaktu, isFull, waitingPosition } from './helpers'
import type { EventItem, RegistrasiEvent, RegistrasiStatus } from './types'
import { ROUTES, attendEvent, eventPanitia } from '@/lib/routes'

/**
 * AKAR DEFECT walkthrough 28 Nov 2026 (mahasiswa D7): backend E03
 * mengembalikan `registrasi_saya` sebagai STRING status mentah
 * ('terdaftar' | 'waiting_list' | 'batal' | 'hadir' — lihat
 * apps/backend/src/modules/event/service.ts getEventDetail:
 * `registrasiSaya: RegistrasiStatus | null`), BUKAN objek RegistrasiEvent.
 * Frontend lama memperlakukannya sebagai objek: `mine.status` undefined →
 * StatusBadge "Status tidak diketahui", `mine.registered_at` undefined →
 * "Terdaftar pada ." (kosong), dan `!mine` false → tombol "Daftar event"
 * hilang walau statusnya sebenarnya terdaftar. Normalisasi dilakukan DI
 * SINI karena api.ts bukan file fixer ini — koordinator: pindahkan ke
 * attachMyRegistration di routes/event/api.ts saat wave 3 (dan perbaiki
 * EventCard di components/EventUi.tsx yang membaca `.status` yang sama).
 */
const KNOWN_REGISTRASI_STATUS: RegistrasiStatus[] = ['terdaftar', 'waiting_list', 'batal', 'hadir']

function normalizeRegistrasiSaya(ev: EventItem): RegistrasiEvent | null {
  const raw: unknown = ev.registrasi_saya as unknown
  if (typeof raw === 'string') {
    if ((KNOWN_REGISTRASI_STATUS as string[]).includes(raw)) {
      // API tidak mengirim tanggal pendaftaran — registered_at dikosongkan
      // dan layar TIDAK merender baris tanggal (jangan "Terdaftar pada .").
      return { id: '', event_id: ev.id, mahasiswa_id: '', status: raw as RegistrasiStatus, registered_at: '' }
    }
    return null
  }
  return (raw as RegistrasiEvent | null) ?? null
}

export default function EventDetail() {
  const { id } = useParams<{ id: string }>()
  const { me } = useAuth()
  const [event, setEvent] = useState<EventItem | null>(null)
  const [regs, setRegs] = useState<RegistrasiEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [actionError, setActionError] = useState<unknown>(null)
  const [actionMsg, setActionMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)

  const load = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)
    try {
      const ev = await eventApi.get(id)
      setEvent(ev)
      // Posisi waiting list butuh antrean — hanya panitia yang boleh E08.
      if (me?.role_aktif === 'panitia_event' || me?.role_aktif === 'super_admin') {
        try {
          setRegs(await eventApi.listRegistrations(id))
        } catch {
          setRegs([])
        }
      }
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [id, me?.role_aktif])

  useEffect(() => {
    void load()
  }, [load])

  const mine = event ? normalizeRegistrasiSaya(event) : null
  const canRegister =
    me?.role_aktif === 'mahasiswa' && event?.status === 'publikasi' && !mine
  const full = event ? isFull(event) : false

  async function handleRegister() {
    if (!id) return
    setBusy(true)
    setActionError(null)
    setActionMsg(null)
    try {
      const reg = await eventApi.register(id)
      if (reg.status === 'waiting_list') {
        setActionMsg('Kuota penuh — Anda masuk daftar tunggu otomatis. Bila ada yang batal, peserta teratas naik otomatis dan Anda diberitahu.')
      } else {
        setActionMsg('Pendaftaran berhasil — Anda terdaftar. Tunjukkan QR di pintu masuk saat acara berlangsung.')
      }
      await load()
    } catch (e) {
      setActionError(e)
    } finally {
      setBusy(false)
    }
  }

  async function handleCancel() {
    if (!id) return
    setBusy(true)
    setActionError(null)
    setActionMsg(null)
    try {
      await eventApi.cancelRegistration(id)
      setActionMsg('Pendaftaran dibatalkan. Kursi Anda diteruskan ke peserta daftar tunggu teratas secara otomatis.')
      setConfirmCancel(false)
      await load()
    } catch (e) {
      setActionError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-8">
      <Link to={ROUTES.event} className="text-base text-primary-700 hover:underline">← Kembali ke daftar event</Link>
      {loading ? (
        <p className="mt-6 text-base text-slate-600" aria-live="polite">Memuat detail event…</p>
      ) : error ? (
        <div className="mt-6">
          <ApiErrorBox error={error} />
        </div>
      ) : event ? (
        <>
          <div className="mt-4">
            <PageHeader title={event.judul} desc={`${formatTanggal(event.tanggal)} · ${formatJam(event.jam_mulai, event.jam_selesai)}`}>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <StatusBadge status={event.status} />
                {event.status === 'dibatalkan' ? <span className="text-base text-red-700">Event ini dibatalkan — pendaftaran ditutup.</span> : null}
              </div>
            </PageHeader>
          </div>

          {event.poster_url ? <img src={event.poster_url} alt={`Poster ${event.judul}`} className="mb-6 w-full rounded-xl object-cover" /> : null}
          {event.deskripsi ? <p className="mb-6 text-base leading-relaxed text-slate-700">{event.deskripsi}</p> : null}
          <p className="mb-6 text-base text-slate-600">Lokasi: {event.nama_ruangan ?? 'Diumumkan panitia'}</p>

          <section aria-label="Kuota" className="mb-6 rounded-xl border border-slate-200 bg-white p-5">
            <QuotaBar event={event} />
            {full && event.status === 'publikasi' ? (
              <p className="mt-3 text-base text-amber-800">Kuota penuh — pendaftar baru masuk daftar tunggu otomatis (bukan ditolak).</p>
            ) : null}
          </section>

          {actionMsg ? (
            <div role="status" className="mb-4 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-base text-emerald-800">{actionMsg}</div>
          ) : null}
          {actionError ? <div className="mb-4"><ApiErrorBox error={actionError} /></div> : null}

          <section aria-label="Pendaftaran saya" className="rounded-xl border border-slate-200 bg-white p-5">
            {!me ? (
              <p className="text-base text-slate-600">Masuk terlebih dahulu untuk mendaftar event ini.</p>
            ) : mine ? (
              <div>
                <p className="text-base text-slate-700">
                  Status pendaftaran Anda: <StatusBadge status={mine.status} />
                  {mine.status === 'waiting_list' && regs.length > 0 ? <span> · Posisi antrean: {waitingPosition(mine, regs)}</span> : null}
                  {mine.status === 'waiting_list' && regs.length === 0 ? <span> · Posisi antrean dihitung panitia dari waktu pendaftaran paling awal.</span> : null}
                </p>
                {mine.registered_at ? (
                  <p className="mt-2 text-base text-slate-600">Terdaftar pada {formatWaktu(mine.registered_at)}.</p>
                ) : null}
                {mine.status === 'terdaftar' ? (
                  <p className="mt-3 text-base text-slate-700">
                    Tunjukkan QR Anda di pintu masuk — presensi lewat{' '}
                    <Link to={attendEvent(event.id)} className="font-medium text-primary-700 hover:underline">halaman presensi</Link>
                    {' '}(dibuka panitia saat acara berlangsung).
                  </p>
                ) : null}
                {mine.status === 'hadir' ? (
                  <p className="mt-3 text-base text-slate-700">
                    Anda tercatat hadir. Sertifikat terbit setelah acara ditutup — lihat{' '}
                    <Link to={ROUTES.eventCertificates} className="font-medium text-primary-700 hover:underline">Sertifikat saya</Link>.
                  </p>
                ) : null}
                {(mine.status === 'terdaftar' || mine.status === 'waiting_list') && !confirmCancel ? (
                  <Button variant="outline" className="mt-4" onClick={() => setConfirmCancel(true)} disabled={busy}>
                    Batalkan pendaftaran
                  </Button>
                ) : null}
                {confirmCancel ? (
                  <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4">
                    <p className="text-base text-amber-900">Batalkan pendaftaran? Kursi Anda langsung diteruskan ke peserta daftar tunggu teratas.</p>
                    <div className="mt-3 flex gap-2">
                      <Button variant="outline" onClick={handleCancel} disabled={busy}>Ya, batalkan</Button>
                      <Button variant="ghost" onClick={() => setConfirmCancel(false)} disabled={busy}>Tidak jadi</Button>
                    </div>
                  </div>
                ) : null}
                {mine.status === 'batal' ? (
                  <p className="mt-3 text-base text-slate-600">Pendaftaran ini sudah dibatalkan. Satu mahasiswa hanya bisa terdaftar sekali per event — untuk mendaftar ulang, hubungi panitia event.</p>
                ) : null}
              </div>
            ) : canRegister ? (
              <div>
                <p className="text-base text-slate-700">
                  Status pendaftaran Anda: <strong>Belum terdaftar</strong>
                </p>
                <p className="mb-3 mt-2 text-base text-slate-700">
                  {full
                    ? 'Kuota sudah penuh. Bila Anda mendaftar sekarang, Anda masuk daftar tunggu — bila ada yang batal, Anda naik otomatis sesuai urutan pendaftaran.'
                    : 'Pendaftaran dibuka. Kuota dihitung dari pendaftar terdaftar + hadir.'}
                </p>
                <Button onClick={handleRegister} disabled={busy}>
                  {busy ? 'Mendaftar…' : full ? 'Daftar (daftar tunggu)' : 'Daftar event'}
                </Button>
              </div>
            ) : (
              <p className="text-base text-slate-600">
                {event.status === 'draft' && 'Event masih draf — pendaftaran belum dibuka.'}
                {event.status === 'berlangsung' && 'Acara sedang berlangsung — pendaftaran sudah ditutup.'}
                {(event.status === 'selesai' || event.status === 'dibatalkan') && 'Event sudah berakhir/dibatalkan — pendaftaran ditutup.'}
                {me?.role_aktif !== 'mahasiswa' && event.status === 'publikasi' && 'Pendaftaran hanya untuk mahasiswa.'}
              </p>
            )}
          </section>

          {(me?.role_aktif === 'panitia_event' || me?.role_aktif === 'super_admin') ? (
            <p className="mt-4 text-base">
              <Link to={eventPanitia(event.id)} className="font-medium text-primary-700 hover:underline">Buka beranda panitia →</Link>
            </p>
          ) : null}
        </>
      ) : null}
    </main>
  )
}
