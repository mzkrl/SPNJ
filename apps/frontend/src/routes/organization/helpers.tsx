// SuperPNJ — routes/organization/helpers.tsx — label, format tanggal, dan
// komponen kecil bersama Modul D (design-system §2.5, §3.2–§3.3).
// Status SELALU ikon + kata, bukan warna saja (design-system §4.5).
// Komponen shadcn/ui yang BELUM ada di components/ui/ (hanya Button yang ada):
// Badge, Card, Tabs, Dialog, Progress, Skeleton — semuanya di bawah ini dibuat
// sebagai HTML/Tailwind polos di dalam modul, sesuai instruksi tugas.
// Bila komponen-komponen itu nanti ditambahkan ke components/ui/, ganti
// pemakaian di sini (satu tempat) tanpa mengubah layar.
//
// K-07 — tahap `menunggu_jurusan` untuk ormawa tingkat politeknik dibaca
// "menunggu Wakil Direktur III". TIDAK ada nilai enum baru: `proposal_status`
// di data tetap `menunggu_jurusan`; hanya label UI yang berubah.
// Alur nyata (alur-pemakaian.md §5): HMJ/KSM → Jurusan; ormawa lain
// (BEM/MPM/UKM/BO/SMPK) → Wakil Direktur III.

import type { ReactNode } from 'react'
import { ApiError } from '@/api/client'
import { tampilKodeLaporan } from '@/lib/format'
import type { OrganisasiJenis, ProkerStatus, ProposalStatus, RiwayatProposal, TugasProkerStatus } from './types'

export const ORGANISASI_JENIS: OrganisasiJenis[] = ['MPM', 'BEM', 'HMJ', 'UKM', 'KSM', 'BO', 'SMPK']

/** Ormawa tingkat jurusan (tahap persetujuan = Jurusan). Selain itu = politeknik. */
export function isTingkatJurusan(jenis: OrganisasiJenis | undefined | null): boolean {
  return jenis === 'HMJ' || jenis === 'KSM'
}

export function labelTahapJurusan(jenis: OrganisasiJenis | undefined | null): string {
  return isTingkatJurusan(jenis) ? 'Jurusan' : 'Wakil Direktur III'
}

/** Label status proposal — `jenis` menentukan label tahap menunggu_jurusan (K-07). */
export function labelProposalStatus(status: ProposalStatus, jenis?: OrganisasiJenis | null): string {
  switch (status) {
    case 'draft':
      return 'Draf'
    case 'menunggu_pembimbing':
      return 'Menunggu Pembimbing'
    case 'menunggu_jurusan':
      return `Menunggu ${labelTahapJurusan(jenis)}`
    case 'disetujui':
      return 'Disetujui'
    case 'ditolak':
      return 'Ditolak'
    default:
      return 'Status tidak diketahui'
  }
}

export function labelProkerStatus(status: ProkerStatus): string {
  switch (status) {
    case 'rencana':
      return 'Rencana'
    case 'berjalan':
      return 'Berjalan'
    case 'selesai':
      return 'Selesai'
    case 'dibatalkan':
      return 'Dibatalkan'
    default:
      return 'Status tidak diketahui'
  }
}

export function labelTugasStatus(status: TugasProkerStatus): string {
  switch (status) {
    case 'belum':
      return 'Belum dikerjakan'
    case 'berjalan':
      return 'Sedang dikerjakan'
    case 'selesai':
      return 'Selesai'
    default:
      return 'Status tidak diketahui'
  }
}

export function labelDokumentasiJenis(jenis: string): string {
  switch (jenis) {
    case 'foto':
      return 'Foto'
    case 'dokumen':
      return 'Dokumen'
    case 'lainnya':
      return 'Lainnya'
    default:
      return 'Dokumentasi'
  }
}

/** Pesan akses-terbatas untuk seksi detail organisasi (putaran perbaikan 2,
 *  28 Nov 2026, temuan walkthrough #11): peran yang bukan pengurus/anggota
 *  organisasi itu (mis. pengelola fasilitas) memang TIDAK BOLEH melihat
 *  seksi ini — penolakan itu RBAC yang benar, jadi pesannya harus
 *  menjelaskan siapa yang boleh, bukan error mentah "Tidak punya izin". */
export const PESAN_AKSES_TERBATAS_ANGGOTA_PROKER =
  'Hanya pengurus/anggota organisasi ini, dosen, atau admin jurusan yang dapat melihat anggota dan proker organisasi ini.'
export const PESAN_AKSES_TERBATAS_DOKUMENTASI =
  'Hanya pengurus/anggota organisasi ini, dosen, atau admin jurusan yang dapat melihat dokumentasi organisasi ini.'

/** Pemberitahuan seksi terbatas (bukan error): halaman tetap menampilkan
 *  info organisasi yang terbuka, hanya seksi ini yang tidak bisa dilihat
 *  peran Anda. */
export function AksesTerbatasNotice({ pesan }: { pesan: string }) {
  return (
    <div role="note" className="rounded-xl border border-amber-200 bg-amber-50 p-4">
      <p className="font-medium text-amber-800">Bagian ini tidak dapat ditampilkan untuk peran Anda</p>
      <p className="mt-1 text-sm text-amber-700">{pesan}</p>
    </div>
  )
}

/** Langkah timeline persetujuan proposal (D-04 layar design-system §6.5). */
export function proposalSteps(jenis?: OrganisasiJenis | null): { key: ProposalStatus; label: string }[] {
  return [
    { key: 'draft', label: 'Draf' },
    { key: 'menunggu_pembimbing', label: 'Pembimbing' },
    { key: 'menunggu_jurusan', label: labelTahapJurusan(jenis) },
    { key: 'disetujui', label: 'Disetujui' },
  ]
}

/** Indeks langkah aktif dari status berjalan (ditolak = terminal, di luar jalur). */
export function proposalStepIndex(status: ProposalStatus): number {
  const order: ProposalStatus[] = ['draft', 'menunggu_pembimbing', 'menunggu_jurusan', 'disetujui']
  return order.indexOf(status)
}

export function formatTanggal(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Tanggal tidak valid'
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(d)
}

export function formatTanggalWaktu(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Tanggal tidak valid'
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d) + ' WIB'
}

/** Progres = % tugas selesai (dihitung, bukan diketik — D-02 langkah 5). */
export function hitungProgres(tugas: { status: TugasProkerStatus }[]): number {
  if (tugas.length === 0) return 0
  const selesai = tugas.filter((t) => t.status === 'selesai').length
  return Math.round((selesai / tugas.length) * 100)
}

const badgeStyles: Record<string, string> = {
  info: 'bg-blue-100 text-blue-800',
  success: 'bg-green-100 text-green-800',
  warning: 'bg-amber-100 text-amber-800',
  danger: 'bg-red-100 text-red-800',
  neutral: 'bg-slate-100 text-slate-700',
}

export function StatusBadge({ tone, icon, children }: { tone: keyof typeof badgeStyles; icon: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-sm font-medium ${badgeStyles[tone]}`}>
      <span aria-hidden="true">{icon}</span>
      {children}
    </span>
  )
}

export function ProposalStatusBadge({ status, jenis }: { status: ProposalStatus; jenis?: OrganisasiJenis | null }) {
  const tone: Record<ProposalStatus, keyof typeof badgeStyles> = {
    draft: 'neutral',
    menunggu_pembimbing: 'warning',
    menunggu_jurusan: 'warning',
    disetujui: 'success',
    ditolak: 'danger',
  }
  const icon: Record<ProposalStatus, string> = {
    draft: '✎',
    menunggu_pembimbing: '◷',
    menunggu_jurusan: '◷',
    disetujui: '✓',
    ditolak: '✕',
  }
  return (
    <StatusBadge tone={tone[status]} icon={icon[status]}>
      {labelProposalStatus(status, jenis)}
    </StatusBadge>
  )
}

export function ProkerStatusBadge({ status }: { status: ProkerStatus }) {
  const tone: Record<ProkerStatus, keyof typeof badgeStyles> = {
    rencana: 'neutral',
    berjalan: 'info',
    selesai: 'success',
    dibatalkan: 'danger',
  }
  const icon: Record<ProkerStatus, string> = { rencana: '○', berjalan: '▶', selesai: '✓', dibatalkan: '✕' }
  return (
    <StatusBadge tone={tone[status]} icon={icon[status]}>
      {labelProkerStatus(status)}
    </StatusBadge>
  )
}

/** Progress: batang + angka persen + teks (design-system §2.5) — jangan angka saja. */
export function ProgressBar({ persen, selesai, total }: { persen: number; selesai?: number; total?: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-slate-900">{persen}% selesai</span>
        {typeof selesai === 'number' && typeof total === 'number' && total > 0 ? (
          <span className="text-sm text-slate-600">
            {selesai} dari {total} tugas selesai
          </span>
        ) : null}
      </div>
      <div
        className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200"
        role="progressbar"
        aria-valuenow={persen}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Progres proker ${persen} persen`}
      >
        <div className="h-full rounded-full bg-primary-700 transition-all duration-200" style={{ width: `${persen}%` }} />
      </div>
    </div>
  )
}

/** Kotak error — SELALU menampilkan "Kode laporan" (request_id tanpa prefiks req_, tanpa error_code mentah; panduan §4.2). */
export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const apiError = error instanceof ApiError ? error : null
  const requestId = apiError?.requestId ?? 'req_unknown'
  const message = error instanceof ApiError ? error.message : 'Terjadi kesalahan.'
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4">
      <p className="font-medium text-red-800">Gagal memuat data: {message}</p>
      {requestId !== 'req_unknown' ? (
        <>
          <p className="mt-1 text-sm text-red-700">Kode laporan: <code>{tampilKodeLaporan(requestId)}</code></p>
          <p className="mt-1 text-sm text-red-700">
            Sebutkan kode ini bila menghubungi layanan bantuan.
          </p>
        </>
      ) : null}
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-100"
        >
          Coba lagi
        </button>
      ) : null}
    </div>
  )
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-slate-600">{children}</div>
}

export function LoadingSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true" className="animate-pulse rounded-xl border border-slate-200 p-4">
      <div className="h-5 w-2/3 rounded bg-slate-200" />
      <div className="mt-3 h-4 w-full rounded bg-slate-200" />
      <div className="mt-2 h-4 w-1/2 rounded bg-slate-200" />
      <p className="mt-3 text-sm text-slate-500">{label}</p>
    </div>
  )
}

/**
 * Timeline persetujuan proposal (design-system §2.5 Stepper/Timeline).
 * Bila backend mengirim `riwayat`, tiap langkah menampilkan siapa + kapan.
 * Bila tidak, langkah diturunkan dari status berjalan (langkah selesai =
 * tahap yang sudah dilewati; langkah saat ini ditandai; berikutnya abu-abu).
 * Penolakan (`ditolak`) tampil sebagai cabang terminal + alasan — riwayat
 * penolakan lama tetap terlihat (D-03 EDGE: pengajuan ulang tidak menghapus jejak).
 */
export function ProposalTimeline({
  status,
  jenis,
  catatan,
  riwayat,
}: {
  status: ProposalStatus
  jenis?: OrganisasiJenis | null
  catatan?: string | null
  riwayat?: RiwayatProposal[]
}) {
  const steps = proposalSteps(jenis)
  const active = proposalStepIndex(status)
  const riwayatByStatus = new Map((riwayat ?? []).map((r) => [r.status, r]))
  return (
    <ol className="space-y-0">
      {steps.map((step, i) => {
        const done = status === 'disetujui' ? true : i < active
        const current = i === active && status !== 'disetujui'
        const r = riwayatByStatus.get(step.key)
        return (
          <li key={step.key} className="relative flex gap-3 pb-5 last:pb-0">
            <span className="flex flex-col items-center">
              <span
                aria-hidden="true"
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold ${
                  done
                    ? 'border-green-600 bg-green-600 text-white'
                    : current
                      ? 'border-primary-700 bg-white text-primary-700'
                      : 'border-slate-300 bg-white text-slate-400'
                }`}
              >
                {done ? '✓' : i + 1}
              </span>
              {i < steps.length - 1 ? <span className={`w-0.5 flex-1 ${done ? 'bg-green-600' : 'bg-slate-300'}`} /> : null}
            </span>
            <div className="pt-0.5">
              <p className={`font-medium ${current ? 'text-primary-700' : done ? 'text-slate-900' : 'text-slate-500'}`}>
                {step.label}
                {current ? ' — tahap saat ini' : ''}
              </p>
              {r ? (
                <p className="text-sm text-slate-600">
                  {r.oleh ? `oleh ${r.oleh}` : ''} {r.waktu ? `• ${formatTanggalWaktu(r.waktu)}` : ''}
                  {r.catatan ? ` — ${r.catatan}` : ''}
                </p>
              ) : (
                <p className="text-sm text-slate-500">{done ? 'Selesai' : current ? 'Menunggu keputusan' : 'Belum sampai tahap ini'}</p>
              )}
            </div>
          </li>
        )
      })}
      {status === 'ditolak' ? (
        <li className="relative flex gap-3 pt-1">
          <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-red-600 bg-red-600 text-sm font-bold text-white">
            ✕
          </span>
          <div className="pt-0.5">
            <p className="font-medium text-red-700">Ditolak</p>
            <p className="text-sm text-slate-600">
              Alasan: {catatan ?? riwayatByStatus.get('ditolak')?.catatan ?? 'tidak dicantumkan'}
            </p>
            <p className="text-sm text-slate-500">
              Perbaiki proposal, lalu ajukan ulang sebagai draf baru — riwayat penolakan ini tetap tercatat.
            </p>
          </div>
        </li>
      ) : null}
    </ol>
  )
}

/** Catatan K-07 — ditampilkan di bawah label tahap jurusan agar pengguna
 *  politeknik tidak bingung kenapa tahapnya bernama "jurusan" di sistem. */
export function K07Note({ jenis }: { jenis?: OrganisasiJenis | null }) {
  if (isTingkatJurusan(jenis)) return null
  return (
    <p className="mt-2 text-sm text-slate-600">
      Untuk ormawa tingkat politeknik, tahap ini dijalankan oleh Wakil Direktur III.
    </p>
  )
}
