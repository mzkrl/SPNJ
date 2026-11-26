// Modul F — Perpustakaan: tipe frontend (mirror OpenAPI + @superpnj/shared).
// Sumber kebenaran field: DTO Buku / PeminjamanBuku / UsulanBuku di
// apps/backend/src/lib/response-schemas.ts.

import type {
  BUKU_KATEGORI,
  PEMINJAMAN_BUKU_STATUS,
  USULAN_BUKU_STATUS,
} from '@superpnj/shared'

export type BukuKategori = (typeof BUKU_KATEGORI)[number]
export type PeminjamanBukuStatus = (typeof PEMINJAMAN_BUKU_STATUS)[number]
export type UsulanBukuStatus = (typeof USULAN_BUKU_STATUS)[number]

export interface Buku {
  id: string
  isbn: string | null
  judul: string
  penulis: string
  penerbit: string | null
  tahun_terbit: number | null
  kategori: BukuKategori
  jumlah_total: number
  jumlah_tersedia: number
  rak: string | null
  deskripsi: string | null
  created_at: string
}

export interface PeminjamanBuku {
  id: string
  buku_id: string
  buku_judul: string | null
  peminjam_id: string
  peminjam_nama: string | null
  tanggal_pinjam: string // YYYY-MM-DD
  tanggal_jatuh_tempo: string // YYYY-MM-DD
  tanggal_kembali: string | null // YYYY-MM-DD
  status: PeminjamanBukuStatus
  terlambat: boolean
  created_at: string
}

export interface UsulanBuku {
  id: string
  pengusul_id: string
  pengusul_nama: string | null
  judul: string
  penulis: string
  alasan: string | null
  status: UsulanBukuStatus
  diputuskan_oleh: string | null
  catatan_admin: string | null
  created_at: string
}

export interface BukuCreate {
  isbn?: string
  judul: string
  penulis: string
  penerbit?: string
  tahun_terbit?: number
  kategori: BukuKategori
  jumlah_total: number
  rak?: string
  deskripsi?: string
}

export interface UsulanCreate {
  judul: string
  penulis: string
  alasan?: string
}

export const KATEGORI_LABEL: Record<BukuKategori, string> = {
  teknik_informatika: 'Teknik Informatika',
  teknik_elektro: 'Teknik Elektro',
  teknik_mesin: 'Teknik Mesin',
  teknik_sipil: 'Teknik Sipil',
  akuntansi: 'Akuntansi',
  administrasi_niaga: 'Administrasi Niaga',
  teknik_grafika: 'Teknik Grafika',
  umum: 'Umum',
}

export const STATUS_PINJAMAN_LABEL: Record<PeminjamanBukuStatus, string> = {
  dipinjam: 'Dipinjam',
  dikembalikan: 'Dikembalikan',
  hilang: 'Hilang',
}

export const STATUS_USULAN_LABEL: Record<UsulanBukuStatus, string> = {
  diajukan: 'Diajukan',
  disetujui: 'Disetujui',
  ditolak: 'Ditolak',
}
