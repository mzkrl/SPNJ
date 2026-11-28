// SuperPNJ — routes/complaint/types.ts — Modul C Pengaduan (C01–C07, C101–C106).
// Sumber kebenaran: database-schema.sql §1 + openapi-integrasi.md (Laporan,
// LaporanCreate, LaporanUpdate, LaporanDetail) + panduan-implementasi-teknis §3.5
// + alur-pemakaian.md C-01–C-07 + design-system §6.4 (layar C-01–C-04).
//
// PERINGATAN DRIFT — JANGAN import LAPORAN_STATUS dari @superpnj/shared:
// packages/shared/src/enums.ts saat ini berisi ['baru','diproses','selesai','ditolak']
// yang TIDAK cocok dengan enum DB (laporan_status_enum), OpenAPI, maupun panduan.
// Sampai shared diperbaiki (di luar area Modul C), enum laporan didefinisikan
// di sini, mirror database-schema.sql — nilai persis, tanpa string bebas.

import type { Role } from '@superpnj/shared'

export const LAPORAN_KATEGORI = ['kerusakan_fasilitas', 'kebersihan', 'pelayanan_administrasi', 'lainnya'] as const
export type LaporanKategori = (typeof LAPORAN_KATEGORI)[number]

export const LAPORAN_STATUS = ['diajukan', 'diverifikasi', 'ditindaklanjuti', 'selesai', 'ditolak'] as const
export type LaporanStatus = (typeof LAPORAN_STATUS)[number]

/** Status yang bisa dipilih sebagai target C104 dari status saat ini (maju saja). */
export const NEXT_STATUS: Record<LaporanStatus, LaporanStatus[]> = {
  diajukan: ['diverifikasi', 'ditolak'],
  diverifikasi: ['ditindaklanjuti', 'ditolak'],
  ditindaklanjuti: ['selesai'],
  selesai: [],
  ditolak: [],
}

/**
 * Peran yang boleh melihat daftar laporan (C101, matriks §3 `complaint.read`)
 * — SATU sumber kebenaran untuk gate UI list/detail/form. Panitia_event
 * TIDAK ada di sini (backend 403): halaman list untuk peran itu menampilkan
 * pesan peran, bukan error merah mentah (walkthrough 28 Nov 2026 putaran 2
 * #15). Ubah daftar ini hanya bersamaan dengan guard C101 backend.
 */
export const LAPORAN_LIST_ROLES: readonly Role[] = [
  'mahasiswa',
  'dosen',
  'admin_jurusan',
  'pengelola_fasilitas',
  'pengurus_ormawa',
  'super_admin',
]

export function bolehMelihatDaftarLaporan(role: Role | null | undefined): boolean {
  return role !== null && role !== undefined && (LAPORAN_LIST_ROLES as readonly string[]).includes(role)
}

/** Hanya mahasiswa yang boleh membuat laporan (C102). */
export function bolehMembuatLaporan(role: Role | null | undefined): boolean {
  return role === 'mahasiswa'
}

/**
 * Ubah status (C104) — HANYA admin_jurusan + super_admin (guard C106 yang
 * sama). Pengelola_fasilitas TIDAK ikut: PATCH status-nya selalu 403 di
 * backend, jadi form ubah status tidak ditampilkan untuk peran itu.
 */
export function bolehMengubahStatusLaporan(role: Role | null | undefined): boolean {
  return role === 'admin_jurusan' || role === 'super_admin'
}

/**
 * Tulis kabar terbaru tanpa ubah status (C105) — admin_jurusan +
 * pengelola_fasilitas + super_admin (guard C105).
 */
export function bolehMenulisUpdateLaporan(role: Role | null | undefined): boolean {
  return role === 'admin_jurusan' || role === 'pengelola_fasilitas' || role === 'super_admin'
}

/** Baris picker petugas — GET /api/v1/laporan/petugas. */
export interface Petugas {
  id: string
  nama: string
  unit: string | null
  jabatan: string | null
}

export const KATEGORI_LABEL: Record<LaporanKategori, string> = {
  kerusakan_fasilitas: 'Kerusakan Fasilitas',
  kebersihan: 'Kebersihan',
  pelayanan_administrasi: 'Pelayanan Administrasi',
  lainnya: 'Lainnya',
}

export const STATUS_LABEL: Record<LaporanStatus, string> = {
  diajukan: 'Diajukan',
  diverifikasi: 'Diverifikasi',
  ditindaklanjuti: 'Ditindaklanjuti',
  selesai: 'Selesai',
  ditolak: 'Ditolak',
}

/** Urutan langkah maju di timeline (design-system §3.3). `ditolak` cabang terminal. */
export const TIMELINE_STEPS: LaporanStatus[] = ['diajukan', 'diverifikasi', 'ditindaklanjuti', 'selesai']

export interface Laporan {
  id: string
  kategori: LaporanKategori
  lokasi: string
  fasilitas_id: string | null
  deskripsi: string
  foto_url: string | null
  /** Ada di DB (database-schema.sql) tapi belum ada di skema OpenAPI Laporan. */
  foto_sesudah_url?: string | null
  status: LaporanStatus
  petugas_id: string | null
  /** Nama petugas bila backend menyertakannya (tidak ada di skema OpenAPI). */
  petugas_nama?: string | null
  /** Nama pelapor bila backend menyertakannya (tidak ada di skema OpenAPI). */
  pelapor_nama?: string | null
  eta: string | null
  alasan_penolakan?: string | null
  created_at: string
  updated_at: string
}

export interface LaporanUpdate {
  id: string
  laporan_id: string
  penulis_id: string
  /** Nama penulis bila backend menyertakannya (tidak ada di skema OpenAPI). */
  penulis_nama?: string | null
  status_baru: LaporanStatus
  pesan: string
  /** Ada di DB (lampiran_url) — foto progres / foto sesudah. */
  lampiran_url?: string | null
  created_at: string
}

export interface LaporanDetail extends Laporan {
  riwayat: LaporanUpdate[]
}

export interface LaporanCreateInput {
  kategori: LaporanKategori
  lokasi: string
  fasilitas_id?: string | null
  deskripsi: string
  foto_url?: string | null
}

/** Body C104 — openapi-integrasi.md §/laporan/{id}/status. */
export interface StatusChangeInput {
  status: LaporanStatus
  pesan: string
  petugas_id?: string
  eta?: string | null
  alasan_penolakan?: string
}

/**
 * Body C105 — POST /api/v1/laporan/{id}/updates.
 * ASUMSI (OpenAPI hanya mencatat endpointnya, tanpa skema request):
 * { pesan, eta?, lampiran_url? } — mengikuti field LaporanUpdate
 * (pesan + lampiran_url) dan deskripsi katalog "pesan, ETA, foto progres".
 */
export interface AddUpdateInput {
  pesan: string
  eta?: string | null
  lampiran_url?: string | null
}

export interface LaporanFilters {
  kategori?: LaporanKategori | ''
  status?: LaporanStatus | ''
  /** Difilter di sisi klien — spec live `GET /api/v1/laporan/` memang punya
   *  query param `lokasi`, tapi frontend tetap memfilter di klien. */
  lokasi?: string
}

export function formatTanggal(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** ID panjang (UUID) dipersingkat untuk tampilan penulis/petugas tanpa nama. */
export function shortId(id: string | null | undefined): string {
  if (!id) return '—'
  return id.length > 13 ? `…${id.slice(-8)}` : id
}
