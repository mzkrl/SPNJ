// Modul I — E-Learning: tipe frontend (string union LOKAL — TIDAK dari
// @superpnj/shared, supaya modul ini tidak menyentuh kontrak bersama).
// Sumber kebenaran field: DTO di
// apps/backend/src/modules/elearning/routes.ts (+ dto.ts).

export type KursusStatus = 'aktif' | 'arsip'
export type MateriTipe = 'teks' | 'tautan' | 'file' | 'video'
export type KuisStatus = 'draft' | 'dibuka' | 'ditutup'
export type PercobaanStatus = 'berlangsung' | 'selesai'
export type PengumpulanStatus = 'dikumpulkan' | 'dinilai'
export type OpsiKunci = 'A' | 'B' | 'C' | 'D'

export interface Kursus {
  id: string
  mata_kuliah_id: string
  mata_kuliah_kode: string
  mata_kuliah_nama: string
  judul: string
  deskripsi: string | null
  dosen_id: string
  dosen_nama: string
  status: KursusStatus
  created_at: string
  updated_at: string
}

export interface MateriKursus {
  id: string
  kursus_id: string
  judul: string
  tipe: MateriTipe
  isi: string
  urutan: number
  created_at: string
  updated_at: string
}

export interface KuisRingkas {
  id: string
  kursus_id: string
  judul: string
  deskripsi: string | null
  durasi_menit: number | null
  dibuka_at: string | null
  ditutup_at: string | null
  status: KuisStatus
  jumlah_soal: number
}

export interface LabRingkas {
  id: string
  kursus_id: string
  judul: string
  deskripsi: string | null
  bahasa: string
  deadline: string | null
}

export interface KursusDetail {
  kursus: Kursus
  materi: MateriKursus[]
  kuis: KuisRingkas[]
  lab: LabRingkas[]
}

export interface SoalKuis {
  id: string
  kuis_id: string
  pertanyaan: string
  opsi_a: string
  opsi_b: string
  opsi_c: string
  opsi_d: string
  /** NULL untuk mahasiswa (kunci tidak dibocorkan). */
  kunci: string | null
  bobot: number
  urutan: number
}

export interface KuisDetail {
  id: string
  kursus_id: string
  kursus_judul: string
  judul: string
  deskripsi: string | null
  durasi_menit: number | null
  dibuka_at: string | null
  ditutup_at: string | null
  status: KuisStatus
  soal: SoalKuis[]
  created_at: string
  updated_at: string
}

export interface RincianJawaban {
  soal_id: string
  pertanyaan: string
  jawaban: string | null
  kunci: string
  benar: boolean
  bobot: number
}

export interface PercobaanHasil {
  id: string
  kuis_id: string
  mahasiswa_id: string
  mahasiswa_nama: string
  jawaban: Record<string, string>
  nilai: number | null
  status: PercobaanStatus
  dimulai_at: string
  selesai_at: string | null
  rincian: RincianJawaban[]
}

export interface PesertaHasil {
  mahasiswa_id: string
  mahasiswa_nama: string
  nilai: number | null
  status: PercobaanStatus
  selesai_at: string | null
}

export interface RekapHasil {
  kuis_id: string
  jumlah_peserta: number
  rata_rata: number | null
  peserta: PesertaHasil[]
}

export interface HasilKuis {
  kuis_id: string
  mode: 'saya' | 'rekap'
  percobaan: PercobaanHasil | null
  rekap: RekapHasil | null
}

export interface Lab {
  id: string
  kursus_id: string
  kursus_judul: string
  judul: string
  deskripsi: string | null
  bahasa: string
  deadline: string | null
  created_at: string
  updated_at: string
}

export interface PengumpulanLab {
  id: string
  lab_id: string
  mahasiswa_id: string
  mahasiswa_nama: string
  kode: string
  status: PengumpulanStatus
  nilai: number | null
  komentar_dosen: string | null
  dinilai_oleh: string | null
  created_at: string
  updated_at: string
}

export const STATUS_KURSUS_LABEL: Record<KursusStatus, string> = {
  aktif: 'Aktif',
  arsip: 'Arsip',
}

export const MATERI_TIPE_LABEL: Record<MateriTipe, string> = {
  teks: 'Teks',
  tautan: 'Tautan',
  file: 'Berkas',
  video: 'Video',
}

export const STATUS_KUIS_LABEL: Record<KuisStatus, string> = {
  draft: 'Draf',
  dibuka: 'Dibuka',
  ditutup: 'Ditutup',
}

export const STATUS_PENGUMPULAN_LABEL: Record<PengumpulanStatus, string> = {
  dikumpulkan: 'Dikumpulkan',
  dinilai: 'Dinilai',
}

/** Bahasa pemrograman yang didukung lab (VPL sederhana — eksekusi client-side untuk JavaScript & Python via CodeRunner.ts; bahasa lain dinilai manual). */
export const BAHASA_OPTIONS: string[] = ['python', 'java', 'c', 'cpp', 'javascript', 'sql']

/** Label tampil untuk BAHASA_OPTIONS — value yang dikirim ke backend tetap kode mentah. */
export const BAHASA_LABEL: Record<string, string> = {
  python: 'Python',
  java: 'Java',
  c: 'C',
  cpp: 'C++',
  javascript: 'JavaScript',
  sql: 'SQL',
}

export const OPSI_LABEL: Array<OpsiKunci> = ['A', 'B', 'C', 'D']
