// Modul B7 — Surat Keterangan: tipe frontend (string union LOKAL — sengaja
// TIDAK memakai @superpnj/shared; modul ini di-wiring pemilik tugas).
// Sumber kebenaran field: DTO di apps/backend/src/modules/surat/dto.ts.

export type SuratJenis = 'aktif' | 'beasiswa' | 'visa' | 'lainnya'
export type SuratStatus = 'diajukan' | 'diproses' | 'selesai' | 'ditolak'

export interface Surat {
  id: string
  pemohon_id: string
  pemohon_nama: string | null
  nim: string | null
  jenis: SuratJenis
  keperluan: string
  status: SuratStatus
  diputuskan_oleh: string | null
  diputuskan_oleh_nama: string | null
  catatan_admin: string | null
  created_at: string
  updated_at: string
}

export interface SuratAjukan {
  jenis: SuratJenis
  keperluan: string
}

export interface SuratPutusan {
  status: 'diproses' | 'selesai' | 'ditolak'
  catatan_admin?: string
}

export const SURAT_JENIS_LABEL: Record<SuratJenis, string> = {
  aktif: 'Aktif Kuliah',
  beasiswa: 'Beasiswa',
  visa: 'Visa / Keperluan Luar Negeri',
  lainnya: 'Lainnya',
}

export const SURAT_JENIS_PILIHAN: Array<{ value: SuratJenis; label: string }> = [
  { value: 'aktif', label: 'Aktif Kuliah — bukti masih kuliah aktif' },
  { value: 'beasiswa', label: 'Beasiswa — syarat pengajuan beasiswa' },
  { value: 'visa', label: 'Visa — keperluan luar negeri / kunjungan studi' },
  { value: 'lainnya', label: 'Lainnya' },
]

export const SURAT_STATUS_LABEL: Record<SuratStatus, string> = {
  diajukan: 'Diajukan',
  diproses: 'Diproses',
  selesai: 'Selesai',
  ditolak: 'Ditolak',
}

/** Alur status: diajukan → diproses → selesai (admin bisa menolak di tiap tahap). */
export const SURAT_ALUR = 'Diajukan → Diproses → Selesai'
