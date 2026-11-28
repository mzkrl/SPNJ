// SuperPNJ — routes/complaint/api.ts — lapisan API Modul C (C101–C106).
// Memakai SATU wrapper @/api/client (api.get/post/patch) — cookie session
// __Host-sid ikut via credentials:'include'; error berbentuk ApiError
// { status, code, requestId, message } (OpenAPI §1.4).
//
// C101 GET    /api/v1/laporan?kategori=&status=&sort=-created_at
// C102 POST   /api/v1/laporan            (foto_url; foto opsional — P0-10)
// C103 GET    /api/v1/laporan/{id}       (detail + riwayat laporan_update)
// C104 PATCH  /api/v1/laporan/{id}/status (pesan WAJIB — satu laporan_update)
// C105 POST   /api/v1/laporan/{id}/updates (update tanpa ubah status)
// C106 GET    /api/v1/laporan/analitik  — P2, DIPOTONG (tidak diimplementasi).
//
// Upload foto: HANYA lewat backend proxy (panduan §2h) — JANGAN langsung ke
// MinIO. Endpoint upload generik belum ada di OpenAPI/backend (modul
// complaint backend sudah live, C101–C105), jadi upload memakai
// POST /api/v1/uploads (multipart, field `file`) dan MENERIMA jawaban
// { data: { url | file_url | key } }. Bila backend menjawab 404/501
// (endpoint belum dibangun), uploadPhoto() melempar UploadUnavailableError
// dan pemanggil membuat laporan TANPA foto (P0-10: matikan upload, bukan
// matikan laporan). Jangan ubah path ini diam-diam — sesuaikan dengan
// backend Sprint 1 dan perbarui README.md di folder ini.

import { ApiError, api } from '@/api/client'
import type { AddUpdateInput, Laporan, LaporanCreateInput, LaporanDetail, LaporanFilters, Petugas, StatusChangeInput } from './types'

export class UploadUnavailableError extends Error {
  constructor() {
    super('Layanan unggah foto belum tersedia — laporan tetap bisa dibuat tanpa foto.')
    this.name = 'UploadUnavailableError'
  }
}

interface Envelope<T> {
  data: T
}

function buildQuery(filters: LaporanFilters): string {
  const q = new URLSearchParams()
  if (filters.kategori) q.set('kategori', filters.kategori)
  if (filters.status) q.set('status', filters.status)
  q.set('sort', '-created_at')
  const s = q.toString()
  return s ? `?${s}` : ''
}

/** C101 — daftar laporan (server membatasi scope per peran: pelapor miliknya,
 *  admin antrean jurusannya, petugas yang ditugaskan/terkait — panduan §3.5). */
export async function listLaporan(filters: LaporanFilters): Promise<Laporan[]> {
  const { items } = await api.getList<Laporan>(`/api/v1/laporan${buildQuery(filters)}`)
  const lokasi = (filters.lokasi ?? '').trim().toLowerCase()
  if (!lokasi) return items
  return items.filter((l) => l.lokasi.toLowerCase().includes(lokasi))
}

/** C102 — buat laporan. Status awal `diajukan` (ditentukan server). */
export async function createLaporan(input: LaporanCreateInput): Promise<Laporan> {
  const body = await api.post<Envelope<Laporan>>('/api/v1/laporan', {
    kategori: input.kategori,
    lokasi: input.lokasi,
    ...(input.fasilitas_id ? { fasilitas_id: input.fasilitas_id } : {}),
    deskripsi: input.deskripsi,
    ...(input.foto_url ? { foto_url: input.foto_url } : {}),
  })
  return body.data
}

/** C103 — detail + riwayat laporan_update lengkap (tracking = fitur inti). */
export async function getLaporan(id: string): Promise<LaporanDetail> {
  const body = await api.get<Envelope<LaporanDetail>>(`/api/v1/laporan/${encodeURIComponent(id)}`)
  return { ...body.data, riwayat: body.data.riwayat ?? [] }
}

/**
 * C104 — ubah status (maju saja; server menolak lompatan/mundur dengan 422
 * INVALID_TRANSITION). `pesan` wajib: setiap perubahan status WAJIB disertai
 * satu laporan_update dalam transaksi yang sama (P0-05).
 */
export async function changeLaporanStatus(id: string, input: StatusChangeInput): Promise<Laporan> {
  const body = await api.patch<Envelope<Laporan>>(`/api/v1/laporan/${encodeURIComponent(id)}/status`, {
    status: input.status,
    pesan: input.pesan,
    ...(input.petugas_id ? { petugas_id: input.petugas_id } : {}),
    ...(input.eta ? { eta: input.eta } : { eta: null }),
    ...(input.alasan_penolakan ? { alasan_penolakan: input.alasan_penolakan } : {}),
  })
  return body.data
}

/**
 * Daftar petugas untuk picker assign (C104) — GET /api/v1/laporan/petugas.
 * Hanya admin_jurusan + super_admin (guard backend sama seperti C104);
 * peran lain mendapat 403 dari server. Tanpa endpoint ini, form assign
 * hanya punya input nama bebas padahal C104 wajib petugas_id UUID staf.
 */
export async function listPetugas(): Promise<Petugas[]> {
  const body = await api.get<Envelope<Petugas[]>>('/api/v1/laporan/petugas')
  return body.data ?? []
}

/** C105 — tambah update penanganan tanpa mengubah status (C-06). */
export async function addLaporanUpdate(id: string, input: AddUpdateInput): Promise<void> {
  await api.post(`/api/v1/laporan/${encodeURIComponent(id)}/updates`, {
    pesan: input.pesan,
    ...(input.eta ? { eta: input.eta } : {}),
    ...(input.lampiran_url ? { lampiran_url: input.lampiran_url } : {}),
  })
}

/**
 * Upload foto via backend proxy (multipart, `api.upload` — TANPA header
 * Content-Type JSON, browser yang mengisi boundary; cookie session ikut).
 * TIDAK PERNAH memanggil MinIO / presigned URL dari browser.
 * Bila backend menjawab 404/501 (endpoint belum dibangun) → UploadUnavailableError.
 */
export async function uploadPhoto(file: File): Promise<string> {
  const form = new FormData()
  form.append('file', file)
  let body: Envelope<Record<string, unknown>>
  try {
    body = await api.upload<Envelope<Record<string, unknown>>>('/api/v1/uploads', form)
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 501)) throw new UploadUnavailableError()
    throw err
  }
  const data = body?.data ?? {}
  const url = data['url'] ?? data['file_url'] ?? data['key']
  if (typeof url !== 'string' || !url) throw new ApiError(200, 'UPLOAD_FAILED', 'req_unknown', 'Unggah foto gagal — alamat foto tidak diterima. Coba lagi.')
  return url
}
