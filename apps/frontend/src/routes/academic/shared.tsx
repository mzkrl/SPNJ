// SuperPNJ — routes/academic/shared.tsx — potongan UI bersama Modul A.
// KOMPONEN YANG KURANG (dilaporkan, bukan dibuat di sini): components/ui/
// HANYA berisi button.tsx. Yang dipakai layar ini tapi belum ada di ui/:
// Card, Badge, Select, Input, Label, Dialog, Skeleton, Table, Tabs, Toast.
// Sesuai tugas: pakai Button dari ui/ + HTML/Tailwind polos untuk sisanya,
// dengan pola yang SAMA di semua layar Modul A (design-system P5, §2.5).
// Bila shadcn/ui ditambah (bunx shadcn add badge card input select skeleton),
// ganti potongan di file ini — layar tidak berubah.

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CalendarClock, CheckCircle2, CircleDashed, CircleSlash, RefreshCw } from 'lucide-react'
import { ApiError } from '@/api/client'
import { tampilKodeLaporan } from '@/lib/format'
import { academicApi } from './api'
import type { CalendarJenis, JadwalStatus, KelasLookup } from './types'

// ---- Gaya bersama (token design-system §2.1–§2.3) ---------------------------
export const pageWrap = 'mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6'
export const cardCls =
  'rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,.06)]'
export const inputCls =
  'h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 outline-none transition-colors duration-150 focus:border-primary-700 focus:outline-2 focus:outline-primary-700'
export const labelCls = 'mb-2 block text-base font-medium text-slate-900'
export const fieldErrorCls = 'mt-2 flex items-start gap-2 text-sm text-red-700'

// ---- Lencana status: SELALU ikon + kata, bukan warna saja (§2.1, P4) ------
const STATUS_META: Record<JadwalStatus, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  aktif: { label: 'Aktif', cls: 'bg-blue-100 text-blue-700', Icon: CheckCircle2 },
  diganti: { label: 'Berubah', cls: 'bg-amber-100 text-amber-800', Icon: RefreshCw },
  diliburkan: { label: 'Diliburkan', cls: 'bg-red-100 text-red-700', Icon: CircleSlash },
}

export function StatusBadge({ status }: { status: JadwalStatus }) {
  const meta = STATUS_META[status] ?? { label: 'Status tidak diketahui', cls: 'bg-slate-100 text-slate-700', Icon: CircleDashed }
  const { Icon } = meta
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium ${meta.cls}`}
    >
      <Icon className="size-4" aria-hidden />
      {meta.label}
    </span>
  )
}

const JENIS_META: Record<CalendarJenis, { label: string; cls: string }> = {
  jadwal_kuliah: { label: 'Kuliah', cls: 'bg-blue-100 text-blue-700' },
  peminjaman: { label: 'Peminjaman', cls: 'bg-emerald-100 text-emerald-800' },
  event: { label: 'Event', cls: 'bg-violet-100 text-violet-700' },
  maintenance: { label: 'Perawatan', cls: 'bg-slate-200 text-slate-700' },
}

export function JenisBadge({ jenis }: { jenis: CalendarJenis }) {
  const meta = JENIS_META[jenis] ?? { label: 'Jenis tidak diketahui', cls: 'bg-slate-100 text-slate-700' }
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-sm font-medium ${meta.cls}`}>
      {meta.label}
    </span>
  )
}

// ---- Kotak error: pesan server + Kode laporan (de-slop, wiring Fase 1 §18)
// Pola yang sama seperti file de-slop lain (facility/ui.tsx,
// complaint/ErrorBox.tsx): JANGAN tampilkan error_code mentah — hanya
// request_id sebagai "Kode laporan", dan sembunyikan bila fallback
// ('req_unknown'). JANGAN ubah perilaku error handling.
export function ErrorBox({ error, title }: { error: unknown; title?: string }) {
  if (!error) return null
  const isApi = error instanceof ApiError
  const message = error instanceof ApiError ? error.message : 'Terjadi kesalahan.'
  const requestId = isApi ? error.requestId : undefined
  const showCode = requestId !== undefined && requestId !== 'req_unknown'
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4">
      <p className="flex items-start gap-2 text-base font-semibold text-red-700">
        <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
        {title ?? 'Gagal memuat data.'}
      </p>
      <p className="mt-2 text-base text-slate-900">{message}</p>
      {showCode ? (
        <>
          <p className="mt-2 text-sm text-slate-700">
            Kode laporan: <code className="font-semibold">{tampilKodeLaporan(requestId)}</code>
          </p>
          <p className="mt-1 text-sm text-slate-700">Sebutkan kode ini bila menghubungi layanan bantuan.</p>
        </>
      ) : null}
    </div>
  )
}

// ---- Empty state (P7: jangan halaman putih) --------------------------------
export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
      <CalendarClock className="mx-auto size-8 text-slate-400" aria-hidden />
      <p className="mt-3 text-base font-semibold text-slate-900">{title}</p>
      {hint ? <p className="mt-1 text-base text-slate-700">{hint}</p> : null}
    </div>
  )
}

// ---- Skeleton loading (meniru bentuk konten, bukan spinner tengah) ---------
export function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Memuat data" className="space-y-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="animate-pulse rounded-xl border border-slate-200 bg-white p-4">
          <div className="h-5 w-2/3 rounded bg-slate-200" />
          <div className="mt-2 h-4 w-1/2 rounded bg-slate-100" />
        </div>
      ))}
    </div>
  )
}

// ---- Picker kelas (walkthrough 28 Nov 2026 D3/D6) --------------------------
// Filter kelas free-text ("TI-3A") ditolak backend `must match format "uuid"`.
// Picker ini memakai GET /api/v1/academic/kelas (id sebagai value, kode/nama
// sebagai label). Bila endpoint gagal, pemanggil menampilkan error yang jelas
// + tombol "Coba lagi" — JANGAN jatuh kembali ke textbox bebas (itu yang
// menghasilkan error uuid mentah ke user).
export function useKelasLookup() {
  const [kelas, setKelas] = useState<KelasLookup[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const reload = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setKelas(await academicApi.listKelas())
    } catch (e) {
      setError(e)
      setKelas([])
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    void reload()
  }, [reload])
  return { kelas, loading, error, reload }
}

export function KelasSelect({
  id,
  value,
  onChange,
  kelas,
  disabled,
  showSemua,
}: {
  id: string
  value: string
  onChange: (id: string) => void
  kelas: KelasLookup[]
  disabled?: boolean
  /** "Semua kelas" (tanpa filter) — hanya untuk staf; mahasiswa melihat
   *  jadwal kelasnya sendiri bila tanpa filter, jadi opsinya "Pilih kelas…". */
  showSemua: boolean
}) {
  return (
    <select
      id={id}
      className={inputCls}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    >
      {showSemua ? (
        <option value="">Semua kelas</option>
      ) : (
        <option value="">Pilih kelas…</option>
      )}
      {kelas.map((k) => (
        <option key={k.id} value={k.id}>
          {k.nama === k.kode ? k.kode : `${k.kode} — ${k.nama}`}
        </option>
      ))}
    </select>
  )
}
