// SuperPNJ — routes/Dashboard.tsx — Dashboard "Hari Ini" (CORE-02, US-CORE-01).
// Pola: design-system §3.1 (Dashboard "Hari Ini") + §7.3 (tagline) + §4 (min. 16px,
// target sentuh 44px, status = warna + ikon + kata) + §5.1 (skeleton, tanpa animasi fancy).
// Kontrak: panduan-implementasi-teknis §3.1 (C06 agregasi read-only, satu query per
// sumber lalu gabung di service — bukan N+1 per widget) + §4.2 (error menampilkan
// pesan + "Kode laporan" dari request_id, tanpa error_code mentah) + openapi-integrasi §2.1 (C06/C07/C09) + alur-pemakaian
// CORE-02 & §7 "Satu Hari di PNJ" (4 kartu jawaban dalam 5 detik, keadaan kosong eksplisit).
//
// PENYIMPANGAN dari tugas yang diberikan (panduan menang atas tugas/skill):
// 1. Endpoint notifikasi: tugas menulis `GET /api/v1/notifications/unread-count` (C11).
//    Di OpenAPI, C11 adalah `POST /notifications/read-all`, TAPI backend juga
//    menyediakan `GET /api/v1/notifications/unread-count` (lihat
//    core/notifications.ts) dan halaman /notifikasi memakainya — jadi Dashboard
//    memakai endpoint itu JUGA untuk hitungan (fetchUnreadCount, sumber kanonik
//    yang sama dengan /notifikasi + popover lonceng; walkthrough 28 Nov 2026
//    putaran 2 item 8). Daftar kartu tetap dari C09
//    `GET /notifications?sudah_dibaca=false` (terbaru, maks. 5).
// 2. Skill frontend-development memakai MUI v7 + TanStack Query + TanStack Router.
//    Proyek ini memakai Tailwind + shadcn/ui + react-router-dom + wrapper `api` (§4.3
//    panduan) dan TanStack Query TIDAK terinstal. Dipakai stack proyek (panduan menang).
// 3. Skill melarang early return loading; tugas + design-system §5.1 mewajibkan skeleton.
//    Dipakai skeleton statis di tempat (layout tidak bergeser, tanpa spinner halaman penuh).
// 4. Tombol aksi §3.1 ("Tandai Selesai", "Daftar") TIDAK dipasang: dashboard ini read-only
//    (tugas) dan endpoint mutasinya milik agen modul. Kartu hanya berisi tautan "Lihat
//    semua" ke rute modul (rute itu dibangun agen masing-masing).
// 5. Sapaan §3.1 ditulis 14px — dinaikkan ke 16px (design-system §4.1: tubuh teks min 16px).
// 6. Rute belum dipasang di App.tsx (di luar area tugas ini) — lihat laporan.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { formatRentangJam as formatRentangJamKanonik, tampilKodeLaporan } from '@/lib/format'
import { ROLE_LABELS, useAuth } from '@/lib/auth'
import { ROUTES } from '@/lib/routes'
import { fetchUnreadCount } from '@/routes/Notifications'
import type { Role } from '@superpnj/shared'

// ---------------------------------------------------------------------------
// Tipe — cermin skema OpenAPI (Dashboard, CalendarItem, Notifikasi, Tugas,
// JadwalKuliah, Pengumuman, Event). Field dibuat opsional secara defensif:
// backend Sprint 0 belum tentu mengisi semua field.
// ---------------------------------------------------------------------------

export interface JadwalKuliah {
  id: string
  mata_kuliah_nama?: string | null
  kelas_nama?: string | null
  dosen_nama?: string | null
  ruangan_nama?: string | null
  hari?: string | null
  jam_mulai?: string | null
  jam_selesai?: string | null
  status?: string | null // aktif | diganti | diliburkan
}

export interface TugasMendesak {
  id: string
  judul?: string | null
  mata_kuliah_nama?: string | null
  deadline?: string | null // ISO date-time
  status_saya?: string | null
}

export interface Pengumuman {
  id: string
  judul?: string | null
  isi?: string | null
  prioritas?: string | null // biasa | penting
  created_at?: string | null
}

export interface PengajuanSaya {
  jenis: 'peminjaman' | 'laporan' | 'registrasi_event' | string
  id: string
  status?: string | null
  label?: string | null
  /** C06 mengirim ketiganya untuk peminjaman (fasilitas/tanggal/jam) —
   *  dirender di tiap baris supaya baris bisa dibedakan (walkthrough 28 Nov
   *  D11: 5 baris identik "Peminjaman / Menunggu"). */
  fasilitas?: string | null
  tanggal?: string | null // YYYY-MM-DD
  jam_mulai?: string | null
  jam_selesai?: string | null
  /** Nomor laporan pengaduan bila jenis laporan — tampil hanya bila ada
   *  (jangan placeholder "Laporan #?"). */
  nomor_laporan?: string | null
  updated_at?: string | null
}

export interface EventMingguIni {
  id: string
  judul?: string | null
  tanggal?: string | null // YYYY-MM-DD
  jam_mulai?: string | null
  jam_selesai?: string | null
  kuota?: number | null
  terdaftar?: number | null
  status?: string | null
}

export interface DashboardData {
  kuliah_hari_ini?: JadwalKuliah[] | null
  tugas_mendesak?: TugasMendesak[] | null
  pengumuman_terbaru?: Pengumuman[] | null
  pengajuan_saya?: PengajuanSaya[] | null
  event_minggu_ini?: EventMingguIni[] | null
}

export interface CalendarItem {
  id: string
  jenis: 'jadwal_kuliah' | 'peminjaman' | 'event' | 'maintenance' | string
  /** Field backend lama: 'jadwal' | 'peminjaman' | 'event' | 'maintenance'.
   *  Backend wave 1 kini juga mengirim `jenis`, tapi item yang hanya membawa
   *  `sumber` tetap dinormalisasi di gabungDashboard (jangan "Peminjaman
   *  Aktif" kosong — walkthrough 28 Nov D21). */
  sumber?: string | null
  judul?: string | null
  tanggal?: string | null // YYYY-MM-DD
  jam_mulai?: string | null
  jam_selesai?: string | null
  fasilitas_nama?: string | null
}

export interface Notifikasi {
  id: string
  judul?: string | null
  isi?: string | null
  tipe?: string | null
  sudah_dibaca?: boolean | null
  created_at?: string | null
}

interface DashboardEnvelope {
  data: DashboardData
}
interface CalendarEnvelope {
  data: CalendarItem[]
}
interface NotifikasiEnvelope {
  data: Notifikasi[]
  meta?: { total?: number | null } | null
}

// ---------------------------------------------------------------------------
// Helper murni (diekspos untuk bun test colocated) — tanpa efek samping.
// Zona waktu tampilan: Asia/Jakarta (pengguna & kampus di WIB).
// ---------------------------------------------------------------------------

export const ZONA_WAKTU = 'Asia/Jakarta'

/** "Selamat pagi/siang/sore/malam" berdasarkan jam lokal WIB. */
export function salamBerdasarkanJam(now: Date): string {
  const jam = Number(
    new Intl.DateTimeFormat('id-ID', { timeZone: ZONA_WAKTU, hour: 'numeric', hour12: false }).format(now),
  )
  if (jam < 11) return 'Selamat pagi'
  if (jam < 15) return 'Selamat siang'
  if (jam < 19) return 'Selamat sore'
  return 'Selamat malam'
}

/** Tanggal lokal WIB sebagai YYYY-MM-DD (untuk ?dari/&sampai C07). */
export function tanggalISO(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_WAKTU, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

/** YYYY-MM-DD + n hari (kalender, format kalender C07 memakai tanggal ISO). */
export function tambahHariISO(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00+07:00`)
  d.setDate(d.getDate() + n)
  return tanggalISO(d)
}

/** "Selasa, 25 Nov 2026" — Bahasa Indonesia, tanpa tanggal mentah (§4.4). */
export function formatTanggalPanjang(date: Date): string {
  if (Number.isNaN(date.getTime())) return 'Tanggal tidak valid'
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: ZONA_WAKTU,
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

/** "10.00–12.00 WIB" — spasi sebelum WIB hidup DI DALAM string hasil
 *  (delegasi ke helper kanonik lib/format; `{x} WIB` di JSX rapuh: spasi
 *  JSX hilang bila baris dirapikan ulang — itulah "13.00–15.00WIB" di
 *  verifikasi ulang walkthrough 28 Nov 2026).
 *  Potong ke HH:MM dulu — "13:00:00" (TIME Postgres) harus jadi "13.00",
 *  bukan "13.00:00" (akar defect walkthrough 28 Nov D5). */
export function formatRentangJam(jamMulai?: string | null, jamSelesai?: string | null): string {
  const rapikan = (j?: string | null) => {
    if (!j) return ''
    const [h, m] = j.split(':')
    return h !== undefined && m !== undefined && h !== '' && m !== '' ? `${h}.${m}` : j
  }
  if (jamMulai && jamSelesai) return formatRentangJamKanonik(jamMulai, jamSelesai)
  const satu = rapikan(jamMulai) || rapikan(jamSelesai)
  return satu ? `${satu} WIB` : '—'
}

/** "23.59" dari ISO date-time (jam WIB). */
export function formatJam(deadlineISO: string): string {
  if (Number.isNaN(new Date(deadlineISO).getTime())) return 'Tanggal tidak valid'
  return new Intl.DateTimeFormat('id-ID', { timeZone: ZONA_WAKTU, hour: '2-digit', minute: '2-digit' })
    .format(new Date(deadlineISO))
    .replace(':', '.')
}

/**
 * Label deadline yang bisa dipahami (§3.1): "Hari ini, 23.59" / "Besok, 23.59" /
 * "Lusa, 23.59" / "Rabu, 27 Nov 2026, 23.59" — bukan tanggal mentah.
 */
export function formatDeadline(deadlineISO: string, now: Date): string {
  if (Number.isNaN(new Date(deadlineISO).getTime())) return 'Tanggal tidak valid'
  const jam = formatJam(deadlineISO)
  const hariIni = tanggalISO(now)
  const hariDeadline = tanggalISO(new Date(deadlineISO))
  if (hariDeadline === hariIni) return `Hari ini, ${jam}`
  if (hariDeadline === tambahHariISO(hariIni, 1)) return `Besok, ${jam}`
  if (hariDeadline === tambahHariISO(hariIni, 2)) return `Lusa, ${jam}`
  const tanggal = new Intl.DateTimeFormat('id-ID', {
    timeZone: ZONA_WAKTU,
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(deadlineISO))
  return `${tanggal}, ${jam}`
}

/** Apakah kuliah sedang berlangsung sekarang (jam WIB, [mulai, selesai)). */
export function isKuliahBerlangsung(jamMulai: string | undefined | null, jamSelesai: string | undefined | null, now: Date): boolean {
  if (!jamMulai || !jamSelesai) return false
  const keMenit = (j: string) => {
    const [h, m] = j.split(':').map(Number)
    return h * 60 + (m || 0)
  }
  const sekarang = Number(
    new Intl.DateTimeFormat('id-ID', { timeZone: ZONA_WAKTU, hour: 'numeric', hour12: false }).format(now),
  ) * 60 +
    Number(new Intl.DateTimeFormat('id-ID', { timeZone: ZONA_WAKTU, minute: 'numeric' }).format(now))
  return sekarang >= keMenit(jamMulai) && sekarang < keMenit(jamSelesai)
}

const LABEL_JENIS_PENGAJUAN: Record<string, string> = {
  peminjaman: 'Peminjaman',
  laporan: 'Laporan',
  registrasi_event: 'Pendaftaran Event',
}

export function labelJenisPengajuan(jenis: string): string {
  return LABEL_JENIS_PENGAJUAN[jenis] ?? 'Jenis tidak diketahui'
}

/**
 * Hanya mahasiswa yang boleh membuat laporan pengaduan — ditegakkan backend
 * (403 "Hanya mahasiswa yang boleh membuat laporan", modul C) dan digate di
 * ComplaintForm. Dipakai kartu "Status Pengajuan Saya" supaya peran lain
 * tidak disiratkan bisa membuat laporan (walkthrough 28 Nov 2026: dashboard
 * panitia menyiratkan panitia bisa membuat laporan, padahal /complaint
 * menolak peran itu).
 */
export function bolehBuatLaporan(role?: Role | null): boolean {
  return role === 'mahasiswa'
}

/**
 * Peran yang kartunya menampilkan ANTREAN pengajuan (bukan milik sendiri):
 * pengelola melihat yang menunggu, super_admin juga, admin_jurusan melihat
 * peminjaman prodinya (C06 `pengajuan_saya`). Peran lain di luar mahasiswa
 * tidak mendapat baris apa pun dari C06.
 */
export function melihatAntreanPengajuan(role?: Role | null): boolean {
  return role === 'pengelola_fasilitas' || role === 'super_admin' || role === 'admin_jurusan'
}

/** Teks kosong kartu "Status Pengajuan Saya" menurut peran — jangan biarkan
 *  peran yang tidak bisa mengajukan membaca ajakan seolah-olah bisa. */
export function pesanKosongPengajuan(role?: Role | null): string {
  if (role === 'mahasiswa') return 'Belum ada pengajuan. Peminjaman fasilitasmu akan tampil di sini.'
  if (melihatAntreanPengajuan(role)) return 'Belum ada pengajuan yang menunggu.'
  if (role) {
    return `Peran Anda (${ROLE_LABELS[role]}) tidak membuat pengajuan peminjaman atau laporan pengaduan. Hanya mahasiswa yang bisa membuat laporan pengaduan.`
  }
  return 'Belum ada pengajuan.'
}

const LABEL_STATUS: Record<string, string> = {
  menunggu: 'Menunggu',
  diajukan: 'Diajukan',
  disetujui: 'Disetujui',
  ditolak: 'Ditolak',
  dipakai: 'Dipakai',
  selesai: 'Selesai',
  diverifikasi: 'Diverifikasi',
  ditindaklanjuti: 'Ditindaklanjuti',
  dibatalkan: 'Dibatalkan',
  terdaftar: 'Terdaftar',
  hadir: 'Hadir',
  waiting_list: 'Daftar Tunggu',
  aktif: 'Aktif',
  diganti: 'Jadwal Berubah',
  diliburkan: 'Diliburkan',
  publikasi: 'Dibuka',
  berlangsung: 'Berlangsung',
}

export function labelStatus(status?: string | null): string {
  if (!status) return '—'
  return LABEL_STATUS[status] ?? 'Status tidak diketahui'
}

/** Pengumuman: `penting` paling atas, lalu terbaru; maks. 3 (§3.1). */
export function urutPengumuman(list: Pengumuman[]): Pengumuman[] {
  return [...list]
    .sort((a, b) => {
      const penting = (x: Pengumuman) => (x.prioritas === 'penting' ? 0 : 1)
      if (penting(a) !== penting(b)) return penting(a) - penting(b)
      return String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))
    })
    .slice(0, 3)
}

export interface HariMinggu {
  iso: string
  labelHari: string
  labelTanggal: string
  adaAgenda: boolean
  isHariIni: boolean
}

/** Strip 7 hari (hari ini + 6 hari ke depan) dengan titik penanda agenda (§3.1). */
export function buildMinggu(items: CalendarItem[], hariIniISO: string): HariMinggu[] {
  const tanggalDenganAgenda = new Set(items.map((i) => i.tanggal).filter(Boolean))
  return Array.from({ length: 7 }, (_, i) => {
    const iso = tambahHariISO(hariIniISO, i)
    const d = new Date(`${iso}T12:00:00+07:00`)
    return {
      iso,
      labelHari: new Intl.DateTimeFormat('id-ID', { timeZone: ZONA_WAKTU, weekday: 'short' }).format(d),
      labelTanggal: new Intl.DateTimeFormat('id-ID', { timeZone: ZONA_WAKTU, day: 'numeric' }).format(d),
      adaAgenda: tanggalDenganAgenda.has(iso),
      isHariIni: iso === hariIniISO,
    }
  })
}

/** `sumber` C07 (nilai UNION ALL) -> `jenis` (kontrak frontend). */
const JENIS_DARI_SUMBER: Record<string, string> = {
  jadwal: 'jadwal_kuliah',
  peminjaman: 'peminjaman',
  event: 'event',
  maintenance: 'maintenance',
}

/** Jenis kalender efektif sebuah item: `jenis` bila ada, kalau tidak `sumber`. */
export function jenisKalender(item: CalendarItem): string {
  return item.jenis ?? JENIS_DARI_SUMBER[item.sumber ?? ''] ?? item.sumber ?? ''
}

/**
 * Status event untuk TAMPILAN (bukan status backend): event 'publikasi'
 * ("Dibuka") yang tanggal + jam_selesainya sudah lewat (WIB) tampil
 * "Selesai" (walkthrough 28 Nov: Workshop 16.00–18.00 dilihat 19.06 masih
 * "Dibuka"). Gating tombol daftar tidak ada di dashboard (read-only).
 */
export function statusEventTampil(
  e: Pick<EventMingguIni, 'status' | 'tanggal' | 'jam_selesai'>,
  sekarang: Date = new Date(),
): string {
  if (e.status !== 'publikasi' || !e.tanggal || !e.jam_selesai) return e.status ?? ''
  const selesai = new Date(`${e.tanggal}T${e.jam_selesai.slice(0, 5)}:00+07:00`)
  if (Number.isNaN(selesai.getTime())) return e.status
  return sekarang.getTime() > selesai.getTime() ? 'selesai' : e.status
}

/** Gabung 3 sumber di service layer frontend (bukan N+1 per widget). */
export function gabungDashboard(
  dashboard: DashboardData,
  kalender: CalendarItem[],
  hariIniISO: string,
): { peminjamanAktif: CalendarItem[]; agendaHariIni: CalendarItem[]; minggu: HariMinggu[] } {
  const agendaHariIni = kalender.filter((i) => i.tanggal === hariIniISO)
  return {
    // C07 hanya mengembalikan peminjaman disetujui/dipakai; jenis diambil
    // dari `jenis` ATAU `sumber` (backend lama hanya mengirim `sumber`).
    peminjamanAktif: agendaHariIni.filter((i) => jenisKalender(i) === 'peminjaman'),
    agendaHariIni,
    minggu: buildMinggu(kalender, hariIniISO),
  }
}

// ---------------------------------------------------------------------------
// Service: SATU panggilan per sumber, paralel (Promise.allSettled — satu sumber
// gagal tidak mematikan kartu lain; tiap sumber membawa error-nya sendiri).
// ---------------------------------------------------------------------------

export interface DashboardLoadResult {
  dashboard: DashboardData | null
  kalender: CalendarItem[]
  notifikasi: Notifikasi[]
  belumDibaca: number
  errorDashboard: ApiError | null
  errorKalender: ApiError | null
  errorNotifikasi: ApiError | null
}

/**
 * Normalisasi nama field C06 ke interface frontend. Backend getDashboard
 * memakai alias SQL yang BERBEDA dari nama yang dibaca layar ini:
 * kuliah `mata_kuliah`/`kelas`/`ruangan` (layar: `mata_kuliah_nama` /
 * `kelas_nama` / `ruangan_nama`) dan tugas `mata_kuliah` + `status` (layar:
 * `mata_kuliah_nama` / `status_saya`). Tanpa ini kartu menampilkan fallback
 * "Mata kuliah" dan filter `status_saya !== 'selesai'` tidak pernah cocok
 * (walkthrough 28 Nov D10: "Tugas Mendesak" tanpa judul/matkul yang benar).
 * Field yang sudah bernama benar dibiarkan apa adanya.
 */
export function normalisasiDashboard(d: DashboardData): DashboardData {
  const ambil = (row: Record<string, unknown>, ...keys: string[]): string | null | undefined => {
    for (const k of keys) {
      const v = row[k]
      if (typeof v === 'string' && v) return v
    }
    return undefined
  }
  const kuliah = (d.kuliah_hari_ini ?? []).map((k) => {
    const r = k as unknown as Record<string, unknown>
    return {
      ...k,
      mata_kuliah_nama: k.mata_kuliah_nama ?? ambil(r, 'mata_kuliah'),
      kelas_nama: k.kelas_nama ?? ambil(r, 'kelas'),
      ruangan_nama: k.ruangan_nama ?? ambil(r, 'ruangan'),
    }
  })
  const tugas = (d.tugas_mendesak ?? []).map((t) => {
    const r = t as unknown as Record<string, unknown>
    return {
      ...t,
      mata_kuliah_nama: t.mata_kuliah_nama ?? ambil(r, 'mata_kuliah'),
      status_saya: t.status_saya ?? ambil(r, 'status'),
    }
  })
  return { ...d, kuliah_hari_ini: kuliah, tugas_mendesak: tugas }
}

export async function fetchDashboardData(signal: AbortSignal): Promise<DashboardLoadResult> {
  const hariIni = tanggalISO(new Date())
  const mingguDepan = tambahHariISO(hariIni, 6)
  const [rDashboard, rKalender, rNotifikasi, rUnread] = await Promise.allSettled([
    api.get<DashboardEnvelope>('/api/v1/dashboard'),
    api.get<CalendarEnvelope>(`/api/v1/calendar?dari=${hariIni}&sampai=${mingguDepan}`),
    // C09 — daftar belum dibaca untuk kartu (terbaru, maks. 5).
    api.get<NotifikasiEnvelope>('/api/v1/notifications?sudah_dibaca=false&per_page=5&sort=-created_at'),
    // Hitungan belum dibaca — dari endpoint yang SAMA dengan /notifikasi +
    // popover lonceng (fetchUnreadCount), BUKAN dari meta.total C09:
    // walkthrough 28 Nov 2026 putaran 2 item 8: dashboard sempat bilang
    // "2 Belum Dibaca" sementara /notifikasi 0, lalu hitungan hilang sendiri
    // (fetch mount saja + gagal diam-diam jadi 0). Fallback ke meta.total
    // hanya bila unread-count gagal — lebih baik angka basi sesaat daripada
    // lencana yang hilang tanpa jejak.
    fetchUnreadCount().then(
      (unread) => ({ unread }),
      () => ({ unread: null as number | null }),
    ),
  ])
  void signal
  const ambil = <T,>(r: PromiseSettledResult<T>): { data: T | null; error: ApiError | null } =>
    r.status === 'fulfilled'
      ? { data: r.value, error: null }
      : { data: null, error: r.reason instanceof ApiError ? r.reason : new ApiError(0, 'INTERNAL_ERROR', 'req_unknown', 'Terjadi kesalahan') }
  const d = ambil(rDashboard)
  const k = ambil(rKalender)
  const n = ambil(rNotifikasi)
  const u = ambil(rUnread)
  return {
    dashboard: d.data?.data ? normalisasiDashboard(d.data.data) : null,
    kalender: k.data?.data ?? [],
    notifikasi: n.data?.data ?? [],
    belumDibaca: u.data?.unread ?? n.data?.meta?.total ?? n.data?.data.length ?? 0,
    errorDashboard: d.error,
    errorKalender: k.error,
    errorNotifikasi: n.error,
  }
}

// ---------------------------------------------------------------------------
// Komponen kecil (lokal routes/ — BUKAN components/ui/ milik agen lain).
// ---------------------------------------------------------------------------

function Lencana({ tone, children }: { tone: 'primer' | 'amber' | 'netral' | 'hijau' | 'merah'; children: string }) {
  const warna = {
    primer: 'bg-primary-700 text-white',
    amber: 'bg-amber-100 text-amber-900',
    netral: 'bg-slate-100 text-slate-800',
    hijau: 'bg-emerald-100 text-emerald-900',
    merah: 'bg-red-100 text-red-900',
  }[tone]
  return (
    <span className={`inline-flex items-center rounded-full px-3 py-1 text-base font-semibold ${warna}`}>{children}</span>
  )
}

function Kartu({ judul, tautan, children }: { judul: string; tautan?: { href: string; label: string }; children: React.ReactNode }) {
  const kelasTautan =
    'shrink-0 rounded-lg px-2 py-2 text-base font-semibold text-primary-700 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-primary-700'
  return (
    <section aria-label={judul} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-3 flex items-start justify-between gap-3">
        <h2 className="text-xl font-bold text-slate-900">{judul}</h2>
        {tautan ? (
          // Tautan internal dirender sebagai Link (navigasi client-side, tanpa
          // reload penuh); tautan eksternal tetap <a> biasa.
          tautan.href.startsWith('/') ? (
            <Link to={tautan.href} className={kelasTautan}>
              {tautan.label}
            </Link>
          ) : (
            <a href={tautan.href} className={kelasTautan}>
              {tautan.label}
            </a>
          )
        ) : null}
      </div>
      {children}
    </section>
  )
}

function Kosong({ teks }: { teks: string }) {
  return <p className="rounded-lg bg-slate-50 px-4 py-4 text-base text-slate-600">{teks}</p>
}

/** Error satu sumber: hanya Kode laporan + kalimat helpdesk; sembunyikan bila req_unknown. */
function ErrorSumber({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  const showCode = Boolean(error.requestId) && error.requestId !== 'req_unknown'
  return (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4">
      <p className="text-base font-semibold text-red-900">Bagian ini belum bisa dimuat: {error.message}</p>
      {showCode ? (
        <>
          <p className="mt-1 text-base text-red-800">
            Kode laporan: {tampilKodeLaporan(error.requestId)}
          </p>
          <p className="mt-1 text-base text-red-800">Sebutkan kode ini bila menghubungi layanan bantuan.</p>
        </>
      ) : null}
      <Button variant="outline" size="default" className="mt-3" onClick={onRetry}>
        Coba lagi
      </Button>
    </div>
  )
}

function SkeletonKartu({ judul }: { judul: string }) {
  return (
    <section aria-label={judul} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-3 h-7 w-48 rounded bg-slate-200" />
      <div className="space-y-3">
        <div className="h-12 rounded-lg bg-slate-100" />
        <div className="h-12 rounded-lg bg-slate-100" />
        <div className="h-12 rounded-lg bg-slate-100" />
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Layar Dashboard — read-only. Satu H1, lalu H2 per kartu (§4.3).
// ---------------------------------------------------------------------------

export default function Dashboard() {
  const { me } = useAuth()
  const [muatUlang, setMuatUlang] = useState(0)
  const [loading, setLoading] = useState(true)
  const [hasil, setHasil] = useState<DashboardLoadResult | null>(null)

  const sekarang = useMemo(() => new Date(), [])
  const hariIniISO = useMemo(() => tanggalISO(sekarang), [sekarang])

  useEffect(() => {
    document.title = 'SuperPNJ — Beranda'
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    fetchDashboardData(controller.signal)
      .then((r) => {
        if (!controller.signal.aborted) setHasil(r)
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setHasil({
            dashboard: null,
            kalender: [],
            notifikasi: [],
            belumDibaca: 0,
            errorDashboard: new ApiError(0, 'INTERNAL_ERROR', 'req_unknown', 'Beranda belum bisa dimuat.'),
            errorKalender: null,
            errorNotifikasi: null,
          })
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [muatUlang])

  const muatLagi = useCallback(() => setMuatUlang((n) => n + 1), [])

  // Hitungan notifikasi tidak boleh basi: fetch ulang saat tab kembali
  // terlihat (mis. notifikasi ditandai dibaca di tab lain, atau sekadar
  // kembali ke Beranda setelah /notifikasi) — walkthrough 28 Nov 2026
  // putaran 2 item 8: dashboard menampilkan hitungan mount pertama yang
  // sudah tidak berlaku. Navigasi antar-route sudah me-remount + fetch ulang;
  // ini menutup celah tab yang sama tapi lama tidak aktif.
  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden) muatLagi()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [muatLagi])

  const gabungan = useMemo(
    () => gabungDashboard(hasil?.dashboard ?? {}, hasil?.kalender ?? [], hariIniISO),
    [hasil, hariIniISO],
  )
  const dashboard = hasil?.dashboard
  const kuliah = dashboard?.kuliah_hari_ini ?? []
  const tugas = (dashboard?.tugas_mendesak ?? []).filter((t) => t.status_saya !== 'selesai')
  const pengumuman = urutPengumuman(dashboard?.pengumuman_terbaru ?? [])
  // Query pengajuan_saya backend saat ini hanya mengembalikan baris peminjaman
  // TANPA kolom jenis/label — default-kan jenis agar kartu tidak menampilkan
  // "Jenis tidak diketahui".
  const pengajuan = (dashboard?.pengajuan_saya ?? []).map((p) => ({
    ...p,
    jenis: p.jenis ?? 'peminjaman',
  }))
  const event = (dashboard?.event_minggu_ini ?? []).slice(0, 3)

  const nama = me?.nama?.trim() ? me.nama.trim() : null

  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6">
      {/* Header: nama + tagline (§7.3) + lonceng notifikasi (§3.0). */}
      <header className="mb-6">
        <p className="text-base font-semibold text-primary-700">SuperPNJ</p>
        <p className="mt-1 text-base text-slate-600">Satu Portal untuk Semua Urusan Kampus.</p>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-base text-slate-600">
              {salamBerdasarkanJam(sekarang)}
              {nama ? `, ${nama}` : ''} — {formatTanggalPanjang(sekarang)}
            </p>
            <h1 className="mt-1 text-[28px] font-bold leading-tight text-slate-900">Beranda — Hari Ini</h1>
          </div>
          <Link
            to={ROUTES.notifikasi}
            aria-label={
              hasil && hasil.belumDibaca > 0
                ? `${hasil.belumDibaca} notifikasi belum dibaca — buka notifikasi`
                : 'Notifikasi — tidak ada yang belum dibaca'
            }
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-base font-semibold text-slate-900 focus-visible:outline-2 focus-visible:outline-primary-700"
          >
            <span aria-hidden="true">🔔</span>
            Notifikasi
            {hasil && hasil.belumDibaca > 0 ? (
              <span className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-full bg-primary-700 px-2 text-base font-bold text-white">
                {hasil.belumDibaca}
              </span>
            ) : null}
          </Link>
        </div>
      </header>

      {loading ? (
        // Skeleton statis di tempat (§5.1) — tanpa animasi, tanpa spinner halaman penuh.
        <div role="status" aria-label="Memuat beranda" aria-busy="true" className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <p className="sr-only">Memuat beranda…</p>
          <SkeletonKartu judul="Kuliah Hari Ini" />
          <SkeletonKartu judul="Tugas Mendesak" />
          <SkeletonKartu judul="Pengumuman" />
          <SkeletonKartu judul="Status Pengajuan Saya" />
          <SkeletonKartu judul="Event Minggu Ini" />
          <SkeletonKartu judul="Notifikasi Belum Dibaca" />
        </div>
      ) : hasil?.errorDashboard ? (
        // Error utama (C06 gagal): pesan + "Kode laporan" (request_id via tampilKodeLaporan) + tombol coba lagi.
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6">
          <h2 className="text-xl font-bold text-red-900">Beranda belum bisa dimuat</h2>
          <p className="mt-2 text-base text-red-800">
            {hasil.errorDashboard.message} Periksa koneksi internetmu, lalu coba lagi. Bila masih gagal, hubungi Admin
            Jurusan.
          </p>
          {hasil.errorDashboard.requestId && hasil.errorDashboard.requestId !== 'req_unknown' ? (
            <>
              <p className="mt-2 text-base text-red-800">
                Kode laporan: {tampilKodeLaporan(hasil.errorDashboard.requestId)}
              </p>
              <p className="mt-2 text-base text-red-800">Sebutkan kode ini bila menghubungi layanan bantuan.</p>
            </>
          ) : null}
          <Button size="default" className="mt-4" onClick={muatLagi}>
            Coba lagi
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* 1. Kuliah Hari Ini (§3.1) */}
          <Kartu judul="Kuliah Hari Ini" tautan={{ href: ROUTES.calendar, label: 'Lihat Kalender' }}>
            {kuliah.length === 0 ? (
              <Kosong teks="Tidak ada kuliah hari ini." />
            ) : (
              <ul className="space-y-3">
                {kuliah.map((k) => {
                  const berlangsung = isKuliahBerlangsung(k.jam_mulai, k.jam_selesai, sekarang)
                  return (
                    <li key={k.id} className="rounded-lg border border-slate-200 px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-base font-semibold text-slate-900">
                          {formatRentangJam(k.jam_mulai, k.jam_selesai)}
                        </p>
                        {berlangsung ? <Lencana tone="primer">● Sedang Berlangsung</Lencana> : null}
                        {k.status === 'diganti' ? <Lencana tone="amber">▲ Jadwal Berubah</Lencana> : null}
                        {k.status === 'diliburkan' ? <Lencana tone="netral">Diliburkan</Lencana> : null}
                      </div>
                      <p className="mt-1 text-base font-semibold text-slate-900">{k.mata_kuliah_nama ?? 'Mata kuliah'}</p>
                      <p className="text-base text-slate-600">
                        {[k.ruangan_nama, k.kelas_nama, k.dosen_nama ? `Dosen: ${k.dosen_nama}` : null]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </p>
                    </li>
                  )
                })}
              </ul>
            )}
          </Kartu>

          {/* 2. Tugas Mendesak — deadline < 48 jam (§3.1, alur §7: "Tugas 2 Basis Data, deadline besok 23.59"). */}
          <Kartu judul="Tugas Mendesak">
            {tugas.length === 0 ? (
              <Kosong teks="Tidak ada tugas yang mendesak. Semua tugas sudah selesai atau belum mendekati batas waktu." />
            ) : (
              <ul className="space-y-3">
                {tugas.map((t) => (
                  <li key={t.id} className="rounded-lg border border-slate-200 px-4 py-3">
                    <p className="text-base font-semibold text-slate-900">{t.judul ?? 'Tugas'}</p>
                    <p className="mt-1 text-base text-slate-600">
                      {t.mata_kuliah_nama ?? 'Mata kuliah'} · Batas waktu{' '}
                      {t.deadline ? formatDeadline(t.deadline, sekarang) : '—'}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Kartu>

          {/* 3. Pengumuman — maks. 3, `penting` menonjol (§3.1, CORE-02). */}
          <Kartu judul="Pengumuman">
            {pengumuman.length === 0 ? (
              <Kosong teks="Tidak ada pengumuman terbaru." />
            ) : (
              <ul className="space-y-3">
                {pengumuman.map((p) => (
                  <li key={p.id} className="rounded-lg border border-slate-200 px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-base font-semibold text-slate-900">{p.judul ?? 'Pengumuman'}</p>
                      {p.prioritas === 'penting' ? <Lencana tone="amber">★ Penting</Lencana> : null}
                    </div>
                    {p.isi ? <p className="mt-1 line-clamp-2 text-base text-slate-600">{p.isi}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </Kartu>

          {/* 4. Status Pengajuan Saya — saat ini hanya peminjaman (query pengajuan_saya belum mengembalikan jenis/label).
              Peran yang tidak boleh membuat laporan (semua kecuali mahasiswa)
              TIDAK diberi tautan/ajakan seolah-olah bisa mengajukan: tautan
              "Lihat Semua Pengajuan" disembunyikan bila kartu kosong dan peran
              itu tidak punya antrean pengajuan, dan teks kosong menjelaskan
              peran (walkthrough 28 Nov 2026 panitia: dashboard menyiratkan
              panitia bisa membuat laporan, padahal /complaint menolak peran itu). */}
          <Kartu
            judul="Status Pengajuan Saya"
            tautan={
              pengajuan.length > 0 || bolehBuatLaporan(me?.role_aktif) || melihatAntreanPengajuan(me?.role_aktif)
                ? { href: ROUTES.peminjaman, label: 'Lihat Semua Pengajuan' }
                : undefined
            }
          >
            {pengajuan.length === 0 ? (
              <Kosong teks={pesanKosongPengajuan(me?.role_aktif)} />
            ) : (
              <ul className="space-y-3">
                {pengajuan.map((p) => {
                  // Judul baris: label backend bila ada; laporan tanpa nomor
                  // tampil "Laporan pengaduan" — JANGAN "Laporan #?"
                  // (walkthrough 28 Nov D19: nomor laporan hilang).
                  const judulBaris =
                    p.jenis === 'laporan'
                      ? (p.label ?? (p.nomor_laporan ? `Laporan ${p.nomor_laporan}` : 'Laporan pengaduan'))
                      : (p.label ?? p.fasilitas ?? labelJenisPengajuan(p.jenis))
                  const detailBaris = [
                    p.jenis === 'peminjaman' ? p.fasilitas : null,
                    p.tanggal ? formatTanggalPanjang(new Date(`${p.tanggal}T12:00:00+07:00`)) : null,
                    p.jam_mulai && p.jam_selesai ? `${formatRentangJam(p.jam_mulai, p.jam_selesai)}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                  return (
                    <li key={`${p.jenis}-${p.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-4 py-3">
                      <div>
                        <p className="text-base font-semibold text-slate-900">{judulBaris}</p>
                        {detailBaris ? (
                          <p className="text-base text-slate-600">{detailBaris}</p>
                        ) : (
                          <p className="text-base text-slate-600">{labelJenisPengajuan(p.jenis)}</p>
                        )}
                      </div>
                      <Lencana tone={p.status === 'ditolak' || p.status === 'dibatalkan' ? 'merah' : p.status === 'disetujui' || p.status === 'selesai' || p.status === 'hadir' ? 'hijau' : 'netral'}>
                        {labelStatus(p.status)}
                      </Lencana>
                    </li>
                  )
                })}
              </ul>
            )}
          </Kartu>

          {/* 5. Peminjaman Aktif Hari Ini — dari kalender terpadu C07 (disetujui/dipakai). */}
          <Kartu judul="Peminjaman Aktif Hari Ini" tautan={{ href: '/fasilitas', label: 'Lihat Fasilitas' }}>
            {hasil?.errorKalender ? (
              <ErrorSumber error={hasil.errorKalender} onRetry={muatLagi} />
            ) : gabungan.peminjamanAktif.length === 0 ? (
              <Kosong teks="Tidak ada peminjaman aktif hari ini." />
            ) : (
              <ul className="space-y-3">
                {gabungan.peminjamanAktif.map((item) => (
                  <li key={item.id} className="rounded-lg border border-slate-200 px-4 py-3">
                    <p className="text-base font-semibold text-slate-900">{item.judul ?? 'Peminjaman'}</p>
                    <p className="mt-1 text-base text-slate-600">
                      {formatRentangJam(item.jam_mulai, item.jam_selesai)}
                      {item.fasilitas_nama ? ` · ${item.fasilitas_nama}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Kartu>

          {/* 6. Event Minggu Ini — maks. 3, kuota "terdaftar / kuota" (§3.1). */}
          <Kartu judul="Event Minggu Ini" tautan={{ href: '/event', label: 'Lihat Semua Event' }}>
            {event.length === 0 ? (
              <Kosong teks="Tidak ada event minggu ini." />
            ) : (
              <ul className="space-y-3">
                {event.map((e) => {
                  const statusTampil = statusEventTampil(e, sekarang)
                  return (
                    <li key={e.id} className="rounded-lg border border-slate-200 px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-base font-semibold text-slate-900">{e.judul ?? 'Event'}</p>
                        {e.status ? <Lencana tone={statusTampil === 'berlangsung' ? 'primer' : 'netral'}>{labelStatus(statusTampil)}</Lencana> : null}
                      </div>
                      <p className="mt-1 text-base text-slate-600">
                        {e.tanggal ? formatTanggalPanjang(new Date(`${e.tanggal}T12:00:00+07:00`)) : '—'}
                        {e.jam_mulai ? ` · ${formatRentangJam(e.jam_mulai, e.jam_selesai)}` : ''}
                      </p>
                      {typeof e.kuota === 'number' && typeof e.terdaftar === 'number' ? (
                        <p className="mt-1 text-base text-slate-600">
                          {e.terdaftar} / {e.kuota} terdaftar
                        </p>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            )}
          </Kartu>

          {/* 7. Notifikasi Belum Dibaca — C09, maks. 5 terbaru (alur §7: pengumuman penting +
              notifikasi terbaru tetap terlihat tanpa membuka lonceng). */}
          <Kartu judul="Notifikasi Belum Dibaca" tautan={{ href: '/notifikasi', label: 'Lihat Semua Notifikasi' }}>
            {hasil?.errorNotifikasi ? (
              <ErrorSumber error={hasil.errorNotifikasi} onRetry={muatLagi} />
            ) : (hasil?.notifikasi ?? []).length === 0 ? (
              <Kosong teks="Tidak ada notifikasi yang belum dibaca." />
            ) : (
              <ul className="space-y-3">
                {(hasil?.notifikasi ?? []).map((n) => (
                  <li key={n.id} className="rounded-lg border border-slate-200 px-4 py-3">
                    <p className="text-base font-semibold text-slate-900">{n.judul ?? 'Notifikasi'}</p>
                    {n.isi ? <p className="mt-1 line-clamp-2 text-base text-slate-600">{n.isi}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </Kartu>

          {/* 8. Kalender mini — minggu berjalan, titik di hari yang ada agenda (§3.1).
              Tautan + teks memakai SUMBER DATA YANG SAMA (gabungan.minggu dari
              C07): tautan "Lihat Kalender Lengkap" hanya tampil bila minggu
              ini memang ada agenda — sebelumnya tautan selalu tampil walau
              kartu bilang "Tidak ada agenda" (walkthrough 28 Nov D10). */}
          <Kartu
            judul="Kalender Minggu Ini"
            tautan={
              gabungan.minggu.some((h) => h.adaAgenda)
                ? { href: ROUTES.calendar, label: 'Lihat Kalender Lengkap' }
                : undefined
            }
          >
            {hasil?.errorKalender && gabungan.agendaHariIni.length === 0 ? (
              <ErrorSumber error={hasil.errorKalender} onRetry={muatLagi} />
            ) : (
              <>
                <ul className="grid grid-cols-7 gap-2 text-center" aria-label="Minggu berjalan">
                  {gabungan.minggu.map((h) => (
                    <li
                      key={h.iso}
                      className={`rounded-lg border px-1 py-3 ${h.isHariIni ? 'border-primary-700 bg-primary-50' : 'border-slate-200'}`}
                    >
                      <p className="text-base font-semibold text-slate-900">{h.labelHari}</p>
                      <p className="text-base text-slate-900">{h.labelTanggal}</p>
                      <p aria-hidden="true" className="text-base leading-none text-primary-700">
                        {h.adaAgenda ? '●' : ' '}
                      </p>
                      <span className="sr-only">{h.adaAgenda ? 'ada agenda' : 'tidak ada agenda'}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-base text-slate-600">
                  {gabungan.agendaHariIni.length === 0
                    ? gabungan.minggu.some((h) => h.adaAgenda)
                      ? 'Tidak ada agenda hari ini, tapi ada agenda minggu ini.'
                      : 'Tidak ada agenda minggu ini.'
                    : `${gabungan.agendaHariIni.length} agenda hari ini.`}
                </p>
              </>
            )}
          </Kartu>
        </div>
      )}
    </main>
  )
}
