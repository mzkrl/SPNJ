// SuperPNJ — api/types.ts — tipe respons API (kontrak OpenAPI §1.4).
// Bentuk sukses: { data: ... } atau { data: [...], meta: { page, per_page, total, total_pages } }.
// Bentuk error (wire): { error: { code, message, details?, alternatives? } } + request_id.
// Yang ditampilkan ke user adalah "Kode laporan", bukan error_code mentah.
// TODO(Sprint 1): bila backend sudah mengekspor /openapi/json, generate tipe
//   lengkap dari sana dan ganti tipe manual di bawah ini:
//     bunx openapi-typescript <openapi.json> -o src/api/openapi-types.ts
//   (openapi.json BELUM ADA saat file ini ditulis — backend belum mengekspornya;
//    tipe di sini ditulis tangan dari openapi-integrasi.md §3, BUKAN ditebak.)

import type { Role } from '@superpnj/shared'

export interface PageMeta {
  page: number
  per_page: number
  total: number
  total_pages: number
}

/** Amplop sukses untuk satu resource. */
export interface DataEnvelope<T> {
  data: T
  meta?: PageMeta
}

/** Amplop sukses untuk daftar. */
export interface ListEnvelope<T> {
  data: T[]
  meta: PageMeta
}

/** Profil pengguna dari GET /api/v1/auth/me (OpenAPI: skema User). */
export interface User {
  id: string
  nama: string
  email: string
  /** Peran aktif sesi ini (dari tabel sessions.active_role). */
  role_aktif: Role
  /** Alias camelCase lama (dipakai normalizeMe untuk toleransi bentuk lama —
   * backend hanya mengirim role_aktif; JANGAN mengisi ini dari API). */
  activeRole?: Role
  /** Semua peran yang dimiliki (tabel pengguna_peran). */
  peran_dimiliki: Role[]
  profil?: {
    nim?: string | null
    kelas?: string | null
    prodi?: string | null
  } | null
}

/** Hasil verifikasi sertifikat — HANYA nama + event + valid (tanpa NIM/email).
 * Backend GET /api/v1/verify/certificate/:kode TIDAK mengirim field `status`
 * (hanya nama_peserta, nama_event, valid, kode_verifikasi) — status tampil
 * diturunkan dari `valid` di Verify.tsx. Field ini opsional untuk toleransi. */
export interface CertificateVerification {
  nama_peserta: string | null
  nama_event: string | null
  status?: string
  valid: boolean
}

/** Ringkasan status publik dari GET /api/v1/status/summary (observabilitas). */
export interface StatusSummary {
  status: string
  uptime_s?: number
  version?: string
  components?: Record<string, string>
  [key: string]: unknown
}
