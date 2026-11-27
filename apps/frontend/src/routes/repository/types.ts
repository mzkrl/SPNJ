// Modul H — Repository: tipe frontend (string union LOKAL — TIDAK dari
// @superpnj/shared, supaya modul ini tidak menyentuh kontrak bersama).
// Sumber kebenaran field: DTO KaryaIlmiah di
// apps/backend/src/modules/repository/routes.ts (+ dto.ts).

export type KaryaJenis = 'skripsi' | 'tugas_akhir' | 'jurnal' | 'laporan_pkl' | 'laporan' | 'tesis'
export type KaryaStatus = 'diajukan' | 'disetujui' | 'ditolak' | 'dipublikasikan'

export interface KaryaIlmiah {
  id: string
  judul: string
  penulis_id: string
  penulis_nama: string
  pembimbing_id: string | null
  pembimbing_nama: string | null
  prodi: string
  tahun: number
  jenis: KaryaJenis
  abstrak: string
  kata_kunci: string | null
  file_nama: string | null
  ada_file: boolean
  status: KaryaStatus
  unduhan: number
  created_at: string
  updated_at: string
}

export interface UnduhKarya {
  unduh_url: string
  file_nama: string | null
  expires_in: number
}

/** Metadata unggah (file PDF dikirim terpisah sebagai FormData). */
export interface KaryaCreate {
  judul: string
  prodi: string
  tahun: number
  jenis: KaryaJenis
  abstrak: string
  kata_kunci?: string
  pembimbing_id?: string
}

export const JENIS_LABEL: Record<KaryaJenis, string> = {
  skripsi: 'Skripsi',
  tugas_akhir: 'Tugas Akhir',
  jurnal: 'Jurnal',
  laporan_pkl: 'Laporan PKL',
  laporan: 'Laporan',
  tesis: 'Tesis',
}

export const STATUS_KARYA_LABEL: Record<KaryaStatus, string> = {
  diajukan: 'Diajukan',
  disetujui: 'Disetujui',
  ditolak: 'Ditolak',
  dipublikasikan: 'Dipublikasikan',
}

/** Prodi PNJ yang paling sering muncul (filter + pilihan cepat; backend menerima prodi bebas). */
export const PRODI_OPTIONS: string[] = [
  'Teknik Informatika',
  'Teknik Elektro',
  'Teknik Mesin',
  'Teknik Sipil',
  'Akuntansi',
  'Administrasi Niaga',
  'Teknik Grafika dan Penerbitan',
]
