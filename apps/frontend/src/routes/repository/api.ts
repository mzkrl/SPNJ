// Modul H — Repository: lapisan API (pola api/client.ts — amplop { data } /
// { data, meta }, cookie __Host-sid via credentials:'include').
// Unggah memakai api.upload (FormData multipart — TANPA header Content-Type
// JSON, browser yang mengisi boundary).

import { api } from '@/api/client'
import type {
  KaryaIlmiah,
  KaryaJenis,
  KaryaStatus,
  UnduhKarya,
} from './types'

export interface ListResult<T> {
  items: T[]
  total: number
}

function query(params: Record<string, string | number | boolean | undefined>): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') qs.set(k, String(v))
  }
  const s = qs.toString()
  return s ? `?${s}` : ''
}

export async function listKarya(params: {
  q?: string
  jenis?: KaryaJenis
  prodi?: string
  tahun?: number
  status?: KaryaStatus
  /** Walkthrough 28 Nov 2026 #13/#16 (backend wave 1): hanya karya
   * penulis = pemanggil, semua status (setara H02). */
  milik_saya?: boolean
  page?: number
  per_page?: number
}): Promise<ListResult<KaryaIlmiah>> {
  const { items, meta } = await api.getList<KaryaIlmiah>(
    `/api/v1/repository/karya${query(params)}`,
  )
  return { items, total: meta?.total ?? items.length }
}

export function getKarya(id: string): Promise<KaryaIlmiah> {
  return api.getData<KaryaIlmiah>(`/api/v1/repository/karya/${encodeURIComponent(id)}`)
}

/**
 * "Karya saya" (halaman Unggah) — HANYA karya penulis = pemanggil.
 * Walkthrough 28 Nov 2026 (mahasiswa D16): daftar ini menampilkan karya
 * penulis lain ("Karya saya (14)"). Perbaikan: pakai param wave-1
 * `?milik_saya=true` di list publik (GET /api/v1/repository/karya) —
 * backend membatasi ke penulis_id = pemanggil, semua status (pemilik
 * harus bisa melihat status kurasi karyanya sendiri). JANGAN pakai
 * filter status di sini: tanpa status eksplisit, milik_saya
 * mengembalikan semua status karya sendiri; filter status eksplisit
 * hanya mempersempit bila sengaja dikirim.
 */
export async function listKaryaSaya(params: {
  page?: number
  per_page?: number
}): Promise<ListResult<KaryaIlmiah>> {
  return listKarya({ milik_saya: true, ...params })
}

export async function uploadKarya(form: FormData): Promise<KaryaIlmiah> {
  const body = await api.upload<{ data: KaryaIlmiah }>('/api/v1/repository/karya', form)
  return body.data
}

export function getUnduhUrl(id: string): Promise<UnduhKarya> {
  return api.getData<UnduhKarya>(`/api/v1/repository/karya/${encodeURIComponent(id)}/unduh`)
}

export async function kurasiKarya(
  id: string,
  data: { status: 'disetujui' | 'ditolak' | 'dipublikasikan'; catatan_admin?: string },
): Promise<KaryaIlmiah> {
  const body = await api.patch<{ data: KaryaIlmiah }>(
    `/api/v1/repository/karya/${encodeURIComponent(id)}/kurasi`,
    data,
  )
  return body.data
}
