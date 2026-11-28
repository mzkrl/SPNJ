// Modul B — komponen bersama layar Fasilitas.
// components/ui/ baru berisi Button; Card/Badge/Input/Dialog belum ada
// (lihat README.md) — jadi komponen di sini Tailwind polos + Button shadcn.
// Semua tampilan error WAJIB menampilkan "Kode laporan" (request_id tanpa prefiks req_, tanpa error_code mentah; panduan §4.2).

import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ROLE_LABELS } from '@/lib/auth'
import type { Role } from '@superpnj/shared'
import type { FasilitasStatus, PeminjamanStatus } from './types'
import { FacilityApiError, fotoSrc } from './api'
import { formatJam } from './format'
import { tampilKodeLaporan } from '@/lib/format'
import { ROUTES } from '@/lib/routes'

export function toApiError(e: unknown): FacilityApiError {
  if (e instanceof FacilityApiError) return e
  // Pesan mentah (mis. TypeError "Failed to fetch" dari fetch yang lolos)
  // jangan tampil ke user — ganti pesan Indonesia generik.
  if (e instanceof TypeError)
    return new FacilityApiError(0, 'UPSTREAM_UNAVAILABLE', 'req_unknown', 'Tidak bisa terhubung. Periksa koneksi internet Anda lalu coba lagi.')
  return new FacilityApiError(0, 'INTERNAL_ERROR', 'req_unknown', 'Terjadi kesalahan')
}

/** Kotak error standar: pesan server + "Kode laporan" (request_id tanpa prefiks req_, tanpa error_code mentah). */
export function ErrorAlert({ error, onRetry }: { error: FacilityApiError; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-slate-800">
      <p className="font-medium text-red-800">Gagal memuat data</p>
      <p className="mt-1">{error.message}</p>
      {error.requestId !== 'req_unknown' ? (
        <>
          <p className="mt-2 text-sm text-slate-600">
            Kode laporan: <code className="font-mono">{tampilKodeLaporan(error.requestId)}</code>
          </p>
          <p className="mt-1 text-sm text-slate-600">Sebutkan kode ini bila menghubungi layanan bantuan.</p>
        </>
      ) : null}
      {onRetry ? (
        <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
          Coba lagi
        </Button>
      ) : null}
    </div>
  )
}

export const STATUS_LABEL: Record<PeminjamanStatus, string> = {
  menunggu: 'Menunggu',
  disetujui: 'Disetujui',
  ditolak: 'Ditolak',
  dipakai: 'Dipakai',
  selesai: 'Selesai',
  batal: 'Dibatalkan',
}

const STATUS_CLASS: Record<PeminjamanStatus, string> = {
  menunggu: 'bg-amber-100 text-amber-800',
  disetujui: 'bg-emerald-100 text-emerald-800',
  ditolak: 'bg-red-100 text-red-800',
  dipakai: 'bg-blue-100 text-blue-800',
  selesai: 'bg-slate-200 text-slate-700',
  batal: 'bg-slate-200 text-slate-700',
}

export function StatusBadge({ status }: { status: PeminjamanStatus }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-sm font-medium ${STATUS_CLASS[status] ?? 'bg-slate-100 text-slate-700'}`}>
      {STATUS_LABEL[status] ?? 'Status tidak diketahui'}
    </span>
  )
}

const FASILITAS_STATUS_CLASS: Record<FasilitasStatus, string> = {
  tersedia: 'bg-emerald-100 text-emerald-800',
  maintenance: 'bg-amber-100 text-amber-800',
  nonaktif: 'bg-slate-200 text-slate-700',
}

export const FASILITAS_STATUS_LABEL: Record<FasilitasStatus, string> = {
  tersedia: 'Tersedia',
  maintenance: 'Perawatan',
  nonaktif: 'Nonaktif',
}

export function FasilitasStatusBadge({ status }: { status: FasilitasStatus }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-sm font-medium ${FASILITAS_STATUS_CLASS[status] ?? 'bg-slate-100 text-slate-700'}`}>
      {FASILITAS_STATUS_LABEL[status] ?? 'Status tidak diketahui'}
    </span>
  )
}

export const JENIS_LABEL: Record<string, string> = {
  lab: 'Lab',
  ruang_kelas: 'Ruang Kelas',
  aula: 'Aula',
  perangkat: 'Perangkat',
}

/** Foto fasilitas (streaming backend via foto_url); placeholder bila belum ada. */
export function FacilityPhoto({ fotoUrl, nama, className }: { fotoUrl: string | null; nama: string; className?: string }) {
  const src = fotoSrc(fotoUrl)
  if (!src) {
    return (
      <div className={`flex items-center justify-center bg-primary-50 text-sm text-primary-700 ${className ?? ''}`}>
        Foto belum tersedia
      </div>
    )
  }
  return <img src={src} alt={`Foto ${nama}`} loading="lazy" className={`object-cover ${className ?? ''}`} />
}

/** Halaman penolakan akses (CORE-06): pesan tenang + tombol kembali. */
export function AccessDenied({ peran, halaman }: { peran: string; halaman: string }) {
  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <h1 className="text-2xl font-bold">Halaman ini hanya untuk {halaman}.</h1>
      <p className="mt-2 text-slate-600">Kamu masuk sebagai {ROLE_LABELS[peran as Role] ?? 'Tidak diketahui'}.</p>
      <Link to={ROUTES.fasilitas}>
        <Button className="mt-6">Kembali ke Fasilitas</Button>
      </Link>
    </main>
  )
}

export function PageShell({ title, subtitle, children, actions }: { title: string; subtitle?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{title}</h1>
          {subtitle ? <p className="mt-1 text-slate-600">{subtitle}</p> : null}
        </div>
        {actions}
      </div>
      <div className="mt-6">{children}</div>
    </main>
  )
}

/** Grid slot per jam (B03): Kosong bisa diklik, Terisi menampilkan penyebab. */
export function SlotGrid({
  slots,
  onPickEmpty,
}: {
  slots: Array<{ jam_mulai: string; jam_selesai: string; status: 'kosong' | 'terisi'; penyebab: string | null }>
  onPickEmpty?: (slot: { jam_mulai: string; jam_selesai: string }) => void
}) {
  if (slots.length === 0) return <p className="text-slate-600">Tidak ada jadwal untuk tanggal ini.</p>
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4" aria-label="Ketersediaan per jam">
      {slots.map((s) => (
        <li key={`${s.jam_mulai}-${s.jam_selesai}`}>
          {s.status === 'kosong' ? (
            <button
              type="button"
              onClick={() => onPickEmpty?.(s)}
              className="w-full rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-3 text-left transition-colors duration-150 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-primary-700"
            >
              <span className="block font-medium text-emerald-800">
                {formatJam(s.jam_mulai)}–{formatJam(s.jam_selesai)}
              </span>
              <span className="text-sm text-emerald-700">Kosong — ketuk untuk mengajukan</span>
            </button>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-3" aria-label={`Terisi: ${s.penyebab ?? 'tidak diketahui'}`}>
              <span className="block font-medium text-slate-700">
                {formatJam(s.jam_mulai)}–{formatJam(s.jam_selesai)}
              </span>
              <span className="text-sm text-slate-600">Terisi{s.penyebab ? ` — ${s.penyebab}` : ''}</span>
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
