// SuperPNJ — routes/event/types.ts — tipe Modul E (UC-34–UC-38, E01–E14).
// Sumber kanonik: openapi-integrasi.md §2.6/§3 (skema Event, RegistrasiEvent,
// Sertifikat, VerifikasiSertifikat) + database-schema.sql (enum + kolom snapshot).
//
// PENYIMPANGAN DICATAT: packages/shared/src/enums.ts menulis EVENT_STATUS
// sebagai ['draft','published','berlangsung','selesai','batal'], TETAPI
// database-schema.sql §1 (event_status_enum) dan OpenAPI memakai
// 'publikasi' dan 'dibatalkan'. File ini memakai nilai DB/OpenAPI — JANGAN
// impor EVENT_STATUS dari @superpnj/shared sampai enum itu diperbaiki.
// (Panduan menang atas skill bila bertentangan; di sini panduan + DB menang.)

export type EventStatus = 'draft' | 'publikasi' | 'berlangsung' | 'selesai' | 'dibatalkan'

export type RegistrasiStatus = 'terdaftar' | 'waiting_list' | 'batal' | 'hadir'

export interface RegistrasiEvent {
  id: string
  event_id: string
  mahasiswa_id: string
  status: RegistrasiStatus
  registered_at: string
  /** Nama peserta bila backend menyertakannya di E08 (opsional, bukan NIM/email). */
  nama_mahasiswa?: string
}

export interface EventItem {
  id: string
  judul: string
  deskripsi?: string | null
  poster_url?: string | null
  ruangan_id?: string | null
  /** Nama ruangan bila backend menyertakannya (opsional). */
  nama_ruangan?: string | null
  tanggal: string
  jam_mulai: string
  jam_selesai: string
  kuota: number
  /** Hitungan baris terdaftar+hadir (OpenAPI: "Hitungan baris terdaftar+hadir"). */
  terdaftar: number
  hadir: number
  waiting_list: number
  status: EventStatus
  /** Status registrasi saya (E03). Nama field belum dikunci backend — lihat api.ts. */
  registrasi_saya?: RegistrasiEvent | null
}

export interface EventCreateInput {
  judul: string
  deskripsi?: string
  poster_url?: string
  ruangan_id?: string
  tanggal: string
  jam_mulai: string
  jam_selesai: string
  kuota: number
}

export interface Sertifikat {
  id: string
  registrasi_id: string
  kode_verifikasi: string
  file_url: string
  diterbitkan_at: string
  /** Snapshot (database-schema.sql): nama tidak boleh berubah setelah terbit. */
  nama_peserta_snapshot?: string
  nama_event_snapshot?: string
  /** Nama peserta seperti yang dikirim backend (toSnakeSertifikat: `nama_peserta`). */
  nama_peserta?: string | null
  /** Alias longgar bila backend mengirim nama event di field lain. */
  nama_event?: string
  event_judul?: string
}

export interface VerifikasiSertifikat {
  valid: boolean
  /** UC-06: HANYA nama + event + status valid — TANPA NIM, TANPA email. */
  nama_peserta?: string | null
  nama_event?: string | null
  kode_verifikasi: string
}

export interface RekapEvent {
  terdaftar: number
  hadir: number
  waiting_list: number
  sertifikat_terbit?: number
}

export interface Paginated<T> {
  data: T[]
  meta?: { page?: number; per_page?: number; total?: number }
}
