// Modul B — Fasilitas: tipe frontend (mirror OpenAPI §2 B01–B12 + packages/shared).
// Sumber kebenaran field: openapi-integrasi.md skema Fasilitas / Peminjaman /
// PeminjamanCreate / Availability. Enum status/jenis dari @superpnj/shared.

import type { FASILITAS_JENIS, FASILITAS_STATUS, PeminjamanStatus } from '@superpnj/shared'

export type { PeminjamanStatus }

export type FasilitasJenis = (typeof FASILITAS_JENIS)[number]
export type FasilitasStatus = (typeof FASILITAS_STATUS)[number]

export interface Fasilitas {
  id: string
  kode: string
  nama: string
  jenis: FasilitasJenis
  gedung: string | null
  kapasitas: number
  deskripsi: string | null
  /** URL foto. Foto disajikan lewat backend (§2h panduan): bisa URL public-assets
   *  MinIO atau path relatif ke API — api.ts menormalisasi path relatif. */
  foto_url: string | null
  status: FasilitasStatus
}

export type SlotStatus = 'kosong' | 'terisi'

export interface AvailabilitySlot {
  jam_mulai: string
  jam_selesai: string
  status: SlotStatus
  /** Label penyebab slot terisi, mis. "Kuliah Pemrograman Web" (B03). */
  penyebab: string | null
}

export interface Availability {
  fasilitas_id: string
  tanggal: string
  slot: AvailabilitySlot[]
}

export interface Peminjaman {
  id: string
  fasilitas_id: string
  fasilitas_nama: string | null
  peminjam_id: string
  peminjam_nama?: string | null
  tanggal: string
  jam_mulai: string
  jam_selesai: string
  keperluan: string
  jumlah_orang: number
  status: PeminjamanStatus
  disetujui_oleh: string | null
  /** Nama approver — JANGAN tampilkan `disetujui_oleh` (users.id mentah)
   *  ke user. NULL bila belum diputuskan (tampilkan '—'). Opsional:
   *  respons replay lama / deploy lama belum membawa field ini. */
  disetujui_oleh_nama?: string | null
  catatan_pengelola: string | null
  kondisi_kembali: string | null
  created_at: string
  /** Riwayat status (B06) — bila backend mengembalikannya. */
  riwayat?: Array<{ status: string; at: string; oleh?: string | null; catatan?: string | null }>
}

export interface PeminjamanCreate {
  fasilitas_id: string
  tanggal: string
  jam_mulai: string
  jam_selesai: string
  keperluan: string
  jumlah_orang: number
}

/** Slot alternatif dari 409 CONFLICT_DETECTED (OpenAPI ConflictDetected). */
export interface AlternativeSlot {
  tanggal: string
  jam_mulai: string
  jam_selesai: string
}

export interface PageMeta {
  page: number
  per_page: number
  total: number
  total_pages: number
}

export interface Paginated<T> {
  data: T[]
  meta?: PageMeta
}
