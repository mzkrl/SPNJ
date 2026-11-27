// Modul C2 — Beasiswa: tipe frontend (mirror DTO backend
// apps/backend/src/modules/beasiswa/routes.ts).

export type PengajuanBeasiswaStatus = 'diajukan' | 'lolos_berkas' | 'diterima' | 'ditolak'

export interface Beasiswa {
  id: string
  nama: string
  pemberi: string
  jenis: string
  kuota: number
  deadline: string | null // YYYY-MM-DD
  deskripsi: string | null
  dibuka: boolean
  created_at: string
}

export interface PengajuanBeasiswa {
  id: string
  beasiswa_id: string
  beasiswa_nama: string | null
  pemohon_id: string
  pemohon_nama: string | null
  status: PengajuanBeasiswaStatus
  catatan_admin: string | null
  created_at: string
  updated_at: string
}

export const JENIS_LABEL: Record<string, string> = {
  pemerintah: 'Pemerintah',
  pemerintah_daerah: 'Pemerintah daerah',
  alumni: 'Alumni',
  swasta: 'Swasta',
  kampus: 'Kampus',
}

export const STATUS_PENGAJUAN_LABEL: Record<PengajuanBeasiswaStatus, string> = {
  diajukan: 'Diajukan',
  lolos_berkas: 'Lolos berkas',
  diterima: 'Diterima',
  ditolak: 'Ditolak',
}
