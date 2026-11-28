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

/** Label jenis beasiswa; nilai di luar peta ditampilkan apa adanya (huruf
 *  pertama kapital, '_' jadi spasi) — backend memakai string bebas untuk
 *  jenis, jadi jangan tampilkan 'Jenis tidak diketahui' untuk jenis baru
 *  yang dibuat admin. */
export function labelJenisBeasiswa(jenis: string): string {
  const mapped = JENIS_LABEL[jenis]
  if (mapped) return mapped
  const kata = jenis.replaceAll('_', ' ')
  return kata ? kata[0].toUpperCase() + kata.slice(1) : jenis
}

export const STATUS_PENGAJUAN_LABEL: Record<PengajuanBeasiswaStatus, string> = {
  diajukan: 'Diajukan',
  lolos_berkas: 'Lolos berkas',
  diterima: 'Diterima',
  ditolak: 'Ditolak',
}
