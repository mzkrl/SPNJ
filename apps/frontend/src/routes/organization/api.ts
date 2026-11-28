// SuperPNJ — routes/organization/api.ts — panggilan endpoint Modul D (D01–D14).
// Semua panggilan lewat SATU wrapper `api` (src/api/client.ts, panduan §4.3):
// cookie session terkirim, error dinormalisasi ke ApiError { code, requestId }.
// Path mengikuti openapi-integrasi.md §2.1 (D01–D14), BUKAN prefix stub backend
// (/api/v1/organization) — backend Modul D sudah live dengan backend nyata.
//
// KONTRAK (catatan bentuk respons D01–D14 — laporkan ke Lead bila backend
// mengembalikan bentuk lain):
//  - D12 ajukan: body { tujuan, rundown, kebutuhan } (alur D-03 langkah 1).
//  - D13 keputusan: body { keputusan: 'setuju' | 'tolak', catatan? } — backend
//    memetakan 'setuju' ke tahap berikut sesuai peran + status berjalan
//    (pembimbing → menunggu_jurusan; admin jurusan → disetujui).
//    `catatan` WAJIB bila keputusan 'tolak' (alur D-03 langkah 4b/6b).
//  - D03/D08 boleh menyertakan nama tampilan (nama, nim, penanggung_jawab_nama,
//    pembimbing_nama) dan D08 boleh menyertakan `riwayat` + `progres`.
//  - Tidak ada endpoint khusus "proposal saya / antrean proposal": antrean
//    diambil dari GET /proker?proposal_status=... (D06) lalu difilter di UI.

import { api, ApiError } from '@/api/client'
import type {
  AnggotaOrganisasi,
  DataEnvelope,
  Dokumentasi,
  DokumentasiJenis,
  ListEnvelope,
  Organisasi,
  OrganisasiJenis,
  Proker,
  ProkerDetail,
  ProkerStatus,
  ProposalStatus,
  TugasProker,
  TugasProkerStatus,
} from './types'

export interface OrganisasiFilter {
  jenis?: OrganisasiJenis | ''
  jurusan?: string
  q?: string
  page?: number
}

export function listOrganisasi(f: OrganisasiFilter = {}) {
  const params = new URLSearchParams()
  if (f.jenis) params.set('jenis', f.jenis)
  if (f.jurusan) params.set('jurusan', f.jurusan)
  if (f.page) params.set('page', String(f.page))
  const qs = params.toString()
  return api.get<ListEnvelope<Organisasi>>(`/api/v1/organisasi${qs ? `?${qs}` : ''}`)
}

export function getOrganisasi(id: string) {
  return api.get<DataEnvelope<Organisasi>>(`/api/v1/organisasi/${id}`)
}

/** D03 — anggota organisasi (D-01 langkah 1, D-06). */
export function listAnggota(organisasiId: string) {
  return api.get<ListEnvelope<AnggotaOrganisasi> | DataEnvelope<AnggotaOrganisasi[]>>(
    `/api/v1/organisasi/${organisasiId}/anggota`,
  )
}

/** D04 — tambah anggota. `mahasiswa_id` diisi dari pemilih mahasiswa;
 *  sampai ada endpoint direktori mahasiswa, UI memakai input ID (lihat
 *  OrganizationDetail — dicatat sebagai kekurangan di laporan). */
export function tambahAnggota(
  organisasiId: string,
  body: { mahasiswa_id: string; jabatan: string; periode: string },
) {
  return api.post<DataEnvelope<AnggotaOrganisasi>>(`/api/v1/organisasi/${organisasiId}/anggota`, body)
}

/** D05 — ubah jabatan / nonaktifkan anggota (bukan hapus — panduan §3.6). */
export function ubahAnggota(
  organisasiId: string,
  anggotaId: string,
  body: { jabatan?: string; status_aktif?: boolean },
) {
  return api.patch<DataEnvelope<AnggotaOrganisasi>>(
    `/api/v1/organisasi/${organisasiId}/anggota/${anggotaId}`,
    body,
  )
}

export interface ProkerFilter {
  organisasi_id?: string
  status?: ProkerStatus | ''
  proposal_status?: ProposalStatus | ''
  page?: number
}

/** D06 — daftar proker + progres (dihitung backend: % tugas selesai). */
export function listProker(f: ProkerFilter = {}) {
  const params = new URLSearchParams()
  if (f.organisasi_id) params.set('organisasi_id', f.organisasi_id)
  if (f.status) params.set('status', f.status)
  if (f.proposal_status) params.set('proposal_status', f.proposal_status)
  if (f.page) params.set('page', String(f.page))
  const qs = params.toString()
  return api.get<ListEnvelope<Proker>>(`/api/v1/proker${qs ? `?${qs}` : ''}`)
}

/** D07 — buat proker (status awal `rencana`, proposal_status `draft`). */
export function buatProker(body: {
  organisasi_id: string
  nama: string
  deskripsi?: string
  tanggal_mulai: string
  tanggal_selesai: string
  penanggung_jawab_id: string
}) {
  return api.post<DataEnvelope<Proker>>('/api/v1/proker', body)
}

/** D08 — detail proker + tugas + dokumentasi + proposal_status (+ riwayat bila ada). */
export function getProker(id: string) {
  return api.get<DataEnvelope<ProkerDetail>>(`/api/v1/proker/${id}`)
}

/** D09 — ubah proker / ubah status (rencana → berjalan → selesai; batal wajib alasan). */
export function ubahProker(id: string, body: { status?: ProkerStatus; alasan?: string; nama?: string; deskripsi?: string }) {
  return api.patch<DataEnvelope<Proker>>(`/api/v1/proker/${id}`, body)
}

/** D10 — pecah proker jadi tugas (penanggung jawab harus anggota aktif). */
export function tambahTugas(
  prokerId: string,
  body: { judul: string; penanggung_jawab_id: string; deadline: string },
) {
  return api.post<DataEnvelope<TugasProker>>(`/api/v1/proker/${prokerId}/tugas`, body)
}

/** D11 — penanggung jawab ubah status tugas (belum → berjalan → selesai). */
export function ubahTugas(id: string, body: { status: TugasProkerStatus }) {
  return api.patch<DataEnvelope<TugasProker>>(`/api/v1/tugas-proker/${id}`, body)
}

export interface ProposalAjukanBody {
  tujuan: string
  rundown: string
  kebutuhan: string
}

/** D12 — ajukan proposal (draft → menunggu_pembimbing). */
export function ajukanProposal(prokerId: string, body: ProposalAjukanBody) {
  return api.post<DataEnvelope<Proker>>(`/api/v1/proker/${prokerId}/proposal/ajukan`, body)
}

/** D13 — keputusan proposal. Tidak ada jalan pintas draft → disetujui:
 *  backend menolak transisi lompat tingkat dengan 422 INVALID_TRANSITION. */
export function putuskanProposal(
  prokerId: string,
  body: { keputusan: 'setuju' | 'tolak'; catatan?: string },
) {
  return api.post<DataEnvelope<Proker>>(`/api/v1/proker/${prokerId}/proposal/keputusan`, body)
}

/** D14 — arsip dokumentasi/LPJ. Bila dipotong (panduan §3.6), dokumentasi
 *  dicatat sebagai tautan teks — itulah yang dilakukan form ini (tanpa upload). */
export function tambahDokumentasi(
  prokerId: string,
  body: { judul: string; berkas_url: string; jenis: DokumentasiJenis },
) {
  return api.post<DataEnvelope<Dokumentasi>>(`/api/v1/proker/${prokerId}/dokumentasi`, body)
}

/** Dokumentasi organisasi (putaran perbaikan 2, 28 Nov 2026): arsip semua
 *  proker organisasi itu — untuk tab Dokumentasi di halaman detail
 *  organisasi. Peran yang tidak berhak (bukan pengurus/anggota org itu,
 *  bukan dosen/admin jurusan) mendapat 403 FORBIDDEN dengan pesan yang
 *  jelas — pemanggil WAJIB menanganinya sebagai seksi terbatas, bukan
 *  sebagai kegagalan halaman (lihat isAksesTerbatasError). */
export function listDokumentasiOrganisasi(organisasiId: string, page?: number) {
  const params = new URLSearchParams()
  if (page) params.set('page', String(page))
  const qs = params.toString()
  return api.get<ListEnvelope<Dokumentasi>>(
    `/api/v1/organisasi/${organisasiId}/dokumentasi${qs ? `?${qs}` : ''}`,
  )
}

/** 403 FORBIDDEN dari API = peran ini tidak berhak melihat seksi itu (bukan
 *  error teknis dan bukan data yang hilang). Dipakai halaman detail
 *  organisasi untuk menampilkan pemberitahuan akses-terbatas yang jelas
 *  pada seksi Anggota/Proker/Dokumentasi, alih-alih mematikan halaman. */
export function isAksesTerbatasError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403 && error.code === 'FORBIDDEN'
}

/** Normalisasi D03: backend boleh mengembalikan { data: [...] } atau { data: { data: [...] } }.
 *  Dipakai pemanggil listAnggota agar dua bentuk amplop tetap jalan. */
export function unwrapAnggota(
  res: ListEnvelope<AnggotaOrganisasi> | DataEnvelope<AnggotaOrganisasi[]>,
): AnggotaOrganisasi[] {
  return Array.isArray(res.data) ? res.data : []
}
