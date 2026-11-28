// SuperPNJ — routes/organization/types.ts — tipe Modul D (Organisasi, UC-27–UC-33).
// Sumber kebenaran field: database-schema.sql (organisasi, anggota_organisasi,
// proker, tugas_proker, dokumentasi) + openapi-integrasi.md D01–D14.
// Amplop respons mengikuti panduan §4.2: { data } / { data, meta }.
// Nilai enum proposal_status TIDAK ditambah (K-07): tahap `menunggu_jurusan`
// tetap bernama itu di data; hanya label UI yang berubah (lihat helpers.tsx).

export type OrganisasiJenis = 'MPM' | 'BEM' | 'HMJ' | 'UKM' | 'KSM' | 'BO' | 'SMPK'

/** Kepanjangan jenis ormawa — terverifikasi dari Buku Panduan Kegiatan
 *  Kemahasiswaan PNJ (TAP MUSMA No. 05/TAP/MUSMA PNJ/2000): MPM lembaga
 *  tertinggi/legislatif-yudikatif, BEM lembaga eksekutif tertinggi, HMJ
 *  eksekutif tiap jurusan, UKM/BO lembaga pelaksana satu bidang peminatan,
 *  KSM kelompok studi, SMPK lembaga eksekutif Program Khusus. */
export const ORGANISASI_JENIS_LABEL: Record<OrganisasiJenis, string> = {
  MPM: 'Majelis Permusyawaratan Mahasiswa',
  BEM: 'Badan Eksekutif Mahasiswa',
  HMJ: 'Himpunan Mahasiswa Jurusan',
  UKM: 'Unit Kegiatan Mahasiswa',
  KSM: 'Kelompok Studi Mahasiswa',
  BO: 'Badan Otonom',
  SMPK: 'Senat Mahasiswa Program Khusus',
}

export type ProposalStatus =
  | 'draft'
  | 'menunggu_pembimbing'
  | 'menunggu_jurusan'
  | 'disetujui'
  | 'ditolak'

export type ProkerStatus = 'rencana' | 'berjalan' | 'selesai' | 'dibatalkan'

export type TugasProkerStatus = 'belum' | 'berjalan' | 'selesai'

export type DokumentasiJenis = 'foto' | 'dokumen' | 'lainnya'

export interface PageMeta {
  page: number
  per_page: number
  total: number
  total_pages: number
}

export interface DataEnvelope<T> {
  data: T
}

export interface ListEnvelope<T> {
  data: T[]
  meta: PageMeta
}

export interface Organisasi {
  id: string
  nama: string
  jenis: OrganisasiJenis
  jurusan?: string | null
  deskripsi?: string | null
  logo_url?: string | null
  /** Jumlah anggota aktif — diisi D02 bila backend menyertakannya. */
  jumlah_anggota_aktif?: number
  /** Nama pembimbing (D03 langkah 3–4) — diisi D02 bila backend menyertakannya. */
  pembimbing_nama?: string | null
}

export interface AnggotaOrganisasi {
  id: string
  organisasi_id: string
  mahasiswa_id: string
  /** Nama tampilan mahasiswa — D03 mengembalikan join ke mahasiswa/users bila ada. */
  nama?: string | null
  nim?: string | null
  jabatan: string
  periode: string
  status_aktif: boolean
}

export interface TugasProker {
  id: string
  proker_id: string
  judul: string
  penanggung_jawab_id: string
  /** Nama tampilan penanggung jawab — diisi D08 bila backend menyertakannya. */
  penanggung_jawab_nama?: string | null
  deadline: string
  status: TugasProkerStatus
  selesai_at?: string | null
}

export interface Dokumentasi {
  id: string
  proker_id: string
  judul: string
  berkas_url: string
  jenis: DokumentasiJenis
  created_at?: string
  /** Ukuran berkas (byte) — diisi GET dokumentasi organisasi bila backend menyertakannya. */
  ukuran_bytes?: number | null
  /** Tipe MIME berkas — diisi GET dokumentasi organisasi bila backend menyertakannya. */
  mime_type?: string | null
  /** ID user pengunggah (UUID) — JANGAN ditampilkan mentah ke pengguna. */
  diunggah_oleh?: string
}

/** Satu baris riwayat proposal — diisi D08 bila backend menyertakan `riwayat`.
 *  Bila backend belum menyertakannya, UI menurunkan timeline dari
 *  `proposal_status` + `proposal_catatan` + `updated_at` (lihat helpers.tsx). */
export interface RiwayatProposal {
  status: ProposalStatus
  oleh?: string | null
  catatan?: string | null
  waktu?: string | null
}

export interface Proker {
  id: string
  organisasi_id: string
  nama: string
  deskripsi?: string | null
  tanggal_mulai: string
  tanggal_selesai: string
  status: ProkerStatus
  penanggung_jawab_id: string
  penanggung_jawab_nama?: string | null
  proposal_status: ProposalStatus
  pembimbing_id?: string | null
  pembimbing_nama?: string | null
  /** Alasan penolakan / catatan keputusan terakhir (wajib bila `ditolak`). */
  proposal_catatan?: string | null
  /** Progres dihitung backend dari tugas (selesai / total), bukan disimpan. */
  progres?: number
  updated_at?: string
  /** Organisasi induk — diisi D06/D08 bila backend menyertakannya. */
  organisasi?: Pick<Organisasi, 'id' | 'nama' | 'jenis' | 'jurusan'> | null
}

export interface ProkerDetail extends Proker {
  tugas?: TugasProker[]
  dokumentasi?: Dokumentasi[]
  riwayat?: RiwayatProposal[]
}
