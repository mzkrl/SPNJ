// Modul Dokumen — tipe frontend (string union LOKAL — TIDAK dari
// @superpnj/shared, supaya modul ini tidak menyentuh kontrak bersama).
// Sumber kebenaran field: DTO Dokumen di
// apps/backend/src/modules/dokumen/routes.ts (+ dto.ts).

export type DokumenKategori = 'peraturan' | 'sop_mutu' | 'arsip' | 'ketetapan_senat' | 'lainnya'

export interface Dokumen {
  id: string
  judul: string
  kategori: DokumenKategori
  unit: string
  deskripsi: string
  /** URL dokumen asli di sistem sumbernya; null = belum ada sumbernya. */
  tautan: string | null
  nomor_dokumen: string | null
  tahun: number | null
  created_at: string
  updated_at: string
}

export interface DokumenCreate {
  judul: string
  kategori: DokumenKategori
  unit: string
  deskripsi: string
  tautan?: string | null
  nomor_dokumen?: string | null
  tahun?: number | null
}

export type DokumenUpdate = Partial<DokumenCreate>

export const KATEGORI_LABEL: Record<DokumenKategori, string> = {
  peraturan: 'Peraturan',
  sop_mutu: 'SOP (Prosedur Operasional Standar) Mutu',
  arsip: 'Arsip',
  ketetapan_senat: 'Ketetapan Senat',
  lainnya: 'Lainnya',
}

/** Unit yang paling sering muncul (filter + pilihan cepat; backend menerima unit bebas). */
export const UNIT_OPTIONS: string[] = ['SPM', 'Senat', 'Rektorat', 'UPATIK', 'PPMPP', 'UPMP']

/**
 * Label unit yang tampil ke user. Hanya SPM yang kepanjangannya terverifikasi
 * di repo (direktori G14: 'SPM (Satuan Penjaminan Mutu)'). Senat/Rektorat
 * sudah kata polos; UPATIK/PPMPP/UPMP tidak ada kepanjangan terverifikasi di
 * repo, jadi tetap tampil sebagai singkatan (jangan mengarang).
 */
export const UNIT_LABEL: Record<string, string> = {
  SPM: 'SPM (Satuan Penjaminan Mutu)',
  Senat: 'Senat',
  Rektorat: 'Rektorat',
  UPATIK: 'UPATIK',
  PPMPP: 'PPMPP',
  UPMP: 'UPMP',
}
