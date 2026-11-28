// SuperPNJ — routes/event/components/EventUi.tsx — potongan UI bersama Modul E.
// KOMPONEN KURANG (dilaporkan ke induk): components/ui/ baru berisi Button.
// Yang dipakai layar ini tapi BELUM ADA sebagai komponen shadcn/ui: Card,
// Badge, Input, Label, Alert, Skeleton, Table, Dialog. Sementara dipakai
// HTML/Tailwind polos di bawah (bukan copy-paste komponen dari luar —
// design-system: tambah hanya via `bunx shadcn@latest add <nama>`).
// Warna mengikuti design-system: biru #1D4ED8 (primary-700), body min 16px,
// transisi 150–200ms, tanpa animasi berlebihan.

import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '@/api/client'
import { tampilKodeLaporan } from '@/lib/format'
import { EVENT_STATUS_LABEL, REGISTRASI_STATUS_LABEL, formatJam, formatTanggal, occupiedCount, remainingSeats, statusEventTampil } from '../helpers'
import type { EventItem } from '../types'
import { eventDetail } from '@/lib/routes'

export function PageHeader({ title, desc, children }: { title: string; desc?: string; children?: ReactNode }) {
  return (
    <header className="mb-6">
      <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
      {desc ? <p className="mt-1 text-base text-slate-600">{desc}</p> : null}
      {children}
    </header>
  )
}

/** Error API: hanya Kode laporan + kalimat helpdesk; sembunyikan bila req_unknown/kosong. */
export function ApiErrorBox({ error }: { error: unknown }) {
  if (!error) return null
  const isApi = error instanceof ApiError
  const requestId = isApi ? error.requestId : ''
  const showCode = Boolean(requestId) && requestId !== 'req_unknown'
  // Pesan mentah (mis. TypeError "Failed to fetch" dari fetch yang lolos)
  // jangan tampil ke user — ganti pesan Indonesia generik.
  const message = isApi
    ? error.message
    : error instanceof TypeError
      ? 'Tidak bisa terhubung. Periksa koneksi internet Anda lalu coba lagi.'
      : 'Terjadi kesalahan'
  return (
    <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-base text-red-800">
      <p className="font-medium">{message}</p>
      {showCode ? (
        <>
          <p className="mt-1 text-sm">
            Kode laporan: <code className="font-mono">{tampilKodeLaporan(requestId)}</code>
          </p>
          <p className="mt-1 text-sm">Sebutkan kode ini bila menghubungi layanan bantuan.</p>
        </>
      ) : null}
    </div>
  )
}

export function StatusBadge({ status }: { status: string }) {
  const label = EVENT_STATUS_LABEL[status] ?? REGISTRASI_STATUS_LABEL[status] ?? 'Status tidak diketahui'
  const color: Record<string, string> = {
    draft: 'bg-slate-100 text-slate-700',
    publikasi: 'bg-primary-50 text-primary-700',
    berlangsung: 'bg-amber-100 text-amber-800',
    selesai: 'bg-emerald-100 text-emerald-800',
    dibatalkan: 'bg-red-100 text-red-800',
    terdaftar: 'bg-primary-50 text-primary-700',
    waiting_list: 'bg-amber-100 text-amber-800',
    hadir: 'bg-emerald-100 text-emerald-800',
    batal: 'bg-slate-100 text-slate-700',
  }
  return <span className={`inline-flex rounded-full px-3 py-1 text-sm font-medium ${color[status] ?? 'bg-slate-100 text-slate-700'}`}>{label}</span>
}

/** Bilah kuota: terisi = baris terdaftar+hadir (bukan counter). */
export function QuotaBar({ event }: { event: EventItem }) {
  const occupied = occupiedCount(event)
  const sisa = remainingSeats(event)
  const pct = event.kuota > 0 ? Math.min(100, Math.round((occupied / event.kuota) * 100)) : 0
  return (
    <div>
      <p className="text-base text-slate-700">
        Terdaftar <strong>{occupied}/{event.kuota}</strong>
        {event.waiting_list > 0 ? <span> · Daftar tunggu: <strong>{event.waiting_list}</strong></span> : null}
        {event.hadir > 0 ? <span> · Hadir: <strong>{event.hadir}</strong></span> : null}
        <span className="text-slate-500"> · Sisa {sisa} kursi</span>
      </p>
      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Kuota terisi">
        <div className="h-full rounded-full bg-primary-700 transition-[width] duration-200" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

export function EventCard({ event }: { event: EventItem }) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow duration-150 hover:shadow-md">
      {event.poster_url ? (
        <img src={event.poster_url} alt={`Poster ${event.judul}`} className="mb-4 h-40 w-full rounded-lg object-cover" loading="lazy" />
      ) : null}
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-900">
          <Link to={eventDetail(event.id)} className="hover:text-primary-700 hover:underline">
            {event.judul}
          </Link>
        </h2>
        {/* Status tampilan: event "Dibuka" yang jam selesainya sudah lewat
            tampil "Selesai" (helpers.statusEventTampil — display only). */}
        <StatusBadge status={statusEventTampil(event)} />
      </div>
      <p className="mt-1 text-base text-slate-600">
        {formatTanggal(event.tanggal)} · {formatJam(event.jam_mulai, event.jam_selesai)}
      </p>
      <p className="mt-1 text-base text-slate-600">{event.nama_ruangan ?? 'Lokasi diumumkan panitia'}</p>
      {event.deskripsi ? <p className="mt-2 line-clamp-2 text-base text-slate-600">{event.deskripsi}</p> : null}
      <div className="mt-4">
        <QuotaBar event={event} />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link to={eventDetail(event.id)} className="inline-flex h-11 items-center rounded-lg bg-primary-700 px-5 text-base font-medium text-white transition-colors duration-150 hover:bg-primary-600">
          Lihat detail
        </Link>
        {event.registrasi_saya ? (
          <span className="inline-flex h-11 items-center gap-2 rounded-lg bg-slate-100 px-4 text-base text-slate-700">
            Status saya: <StatusBadge status={event.registrasi_saya.status} />
          </span>
        ) : null}
      </div>
    </article>
  )
}
