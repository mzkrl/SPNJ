// SuperPNJ — routes/academic/types.ts — tipe Modul A (Akademik).
// Sumber: openapi-integrasi.md §2.2 (A01–A11) + §3 schemas (JadwalKuliah,
// CalendarItem, ConflictCheck) + database-schema.sql (jadwal_kuliah, kelas,
// mata_kuliah). Satu-satunya sumber enum: @superpnj/shared (JADWAL_STATUS).
// PENYIMPANGAN yang dicatat (lihat README.md):
// - TIDAK ADA entitas/endpoint `class_sessions` di OpenAPI maupun skema DB.
//   "Daftar pertemuan" kelas = baris `jadwal_kuliah` mingguan kelas itu
//   (A01 ?kelas_id=). Bila backend nanti menambah class_sessions, tambah
//   tipenya di sini — layar KelasDetailPage tidak perlu berubah bentuk.

import { JADWAL_STATUS } from '@superpnj/shared'

export type JadwalStatus = (typeof JADWAL_STATUS)[number]

export const HARI_LIST = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const
export type Hari = (typeof HARI_LIST)[number]

export function isHari(value: string | null | undefined): value is Hari {
  return value !== null && value !== undefined && (HARI_LIST as readonly string[]).includes(value)
}

/** Satu slot jadwal mingguan — OpenAPI schema JadwalKuliah + kolom DB. */
export interface JadwalKuliah {
  id: string
  kelas_id: string
  kelas_nama?: string | null
  mata_kuliah_id: string
  mata_kuliah_nama?: string | null
  /** Kode matkul (mis. TIK301) — tidak ada di schema OpenAPI, ada di mata_kuliah. */
  mata_kuliah_kode?: string | null
  dosen_id: string
  dosen_nama?: string | null
  /** Merujuk ke fasilitas.id (K-01 fondasi). */
  ruangan_id: string
  ruangan_nama?: string | null
  hari: Hari
  /** Format "HH:MM" (contoh "10:00"). */
  jam_mulai: string
  jam_selesai: string
  status: JadwalStatus
  /** Kolom DB pekan_enum; tidak ada di schema OpenAPI (opsional). */
  pekan?: string | null
  /** Alasan perubahan — dicatat ke audit_log (K-02 / A-07). */
  alasan?: string | null
}

/** Detail kelas — A11: detail + wali kelas + jumlah mahasiswa. */
export interface KelasDetail {
  id: string
  nama: string
  prodi: string
  angkatan: number
  wali_kelas_id?: string | null
  wali_kelas_nama?: string | null
  jumlah_mahasiswa?: number | null
}

export interface MataKuliah {
  id: string
  kode: string
  nama: string
  sks: number
  semester: number
  prodi: string
}

/** Tugas ringkas — A05, dipakai hanya untuk hitungan "tugas terkait" di detail slot. */
export interface TugasRingkas {
  id: string
  mata_kuliah_id: string
  mata_kuliah_nama?: string | null
  kelas_id: string
  judul: string
  deadline: string
  status_saya?: string | null
}

/** Item Kalender Terpadu — C07 (OpenAPI schema CalendarItem). */
export type CalendarJenis = 'jadwal_kuliah' | 'peminjaman' | 'event' | 'maintenance'

/** `sumber` (nilai UNION ALL backend) -> `jenis` (kontrak frontend). */
export const JENIS_DARI_SUMBER: Record<string, CalendarJenis> = {
  jadwal: 'jadwal_kuliah',
  peminjaman: 'peminjaman',
  event: 'event',
  maintenance: 'maintenance',
}

export interface CalendarItem {
  id: string
  jenis: CalendarJenis
  /** Field backend lama: 'jadwal' | 'peminjaman' | 'event' | 'maintenance'.
   *  Backend wave 1 kini juga mengirim `jenis`, tapi item yang hanya membawa
   *  `sumber` tetap dinormalisasi di listCalendar (jangan "Jenis tidak
   *  diketahui" — walkthrough 28 Nov D2/D7/D16). */
  sumber?: string | null
  judul: string
  tanggal: string
  jam_mulai: string
  jam_selesai: string
  fasilitas_id?: string | null
  fasilitas_nama?: string | null
  /** ID baris sumber (jadwal_kuliah / peminjaman / event). */
  referensi_id?: string | null
}

export interface AlternativeSlot {
  tanggal: string
  jam_mulai: string
  jam_selesai: string
}

/** Hasil cek bentrok — C08 (OpenAPI schema ConflictCheck). */
export interface ConflictCheck {
  bentrok: boolean
  penabrak?: Array<{
    type: CalendarJenis
    id: string
    label: string
    jam_mulai?: string
    jam_selesai?: string
  }>
  alternatives?: AlternativeSlot[]
}

/** Body PATCH /jadwal-kuliah/{id} — A03 (endpoint tidak didokumentasikan penuh
 *  di OpenAPI §3; field mengikuti kolom jadwal_kuliah + alur A-07). */
export interface UpdateJadwalBody {
  hari?: Hari
  jam_mulai?: string
  jam_selesai?: string
  ruangan_id?: string
  status?: JadwalStatus
  /** Wajib diisi di UI (K-02): alasan dicatat di audit_log. */
  alasan?: string
}

/** Satu entri details[] pada error OpenAPI §1.4. */
export interface ErrorDetailItem {
  field?: string
  issue?: string
  conflicting_with?: { type?: string; id?: string; label?: string }
  allowed_from_current?: string[]
}

/** Bentuk sukses daftar — OpenAPI §1.4 ({ data, meta }). */
export interface Paginated<T> {
  data: T[]
  meta?: { page: number; per_page: number; total: number; total_pages: number }
}

/** Satu kelas untuk picker — GET /api/v1/academic/kelas (walkthrough 28 Nov
 *  2026 D3/D6: filter kelas free-text ditolak backend `must match format
 *  "uuid"`). Backend: kode = nama kelas (tabel `kelas` tidak punya kolom
 *  kode); keduanya tetap ditampilkan bila berbeda. */
export interface KelasLookup {
  id: string
  kode: string
  nama: string
  prodi: string
  angkatan: number
}

/** Satu ruangan untuk picker — GET /api/v1/fasilitas?per_page=100 (B01).
 *  Hanya id + nama yang dipakai picker "Ubah jadwal"; gedung opsional untuk
 *  membedakan ruangan bernama sama. */
export interface RuanganLookup {
  id: string
  nama: string
  gedung?: string | null
}
