// Modul G — Academia: lapisan API (pola api/client.ts — amplop { data } /
// { data, meta }, cookie __Host-sid via credentials:'include').

import { api } from '@/api/client'
import type {
  Edom,
  EdomAgregat,
  EdomSubmit,
  MataKuliahLookup,
  Nilai,
  NilaiInput,
  NilaiSaya,
  Presensi,
  PresensiRecord,
  PresensiSaya,
  Transkrip,
  Wisuda,
  WisudaStatus,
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

// --- Presensi ---

export async function recordPresensi(data: PresensiRecord): Promise<Presensi> {
  const body = await api.post<{ data: Presensi }>('/api/v1/akademia/presensi', data)
  return body.data
}

export async function listPresensiBySession(params: {
  class_session_id: string
  page?: number
  per_page?: number
}): Promise<ListResult<Presensi>> {
  const { items, meta } = await api.getList<Presensi>(
    `/api/v1/akademia/presensi${query(params)}`,
  )
  return { items, total: meta?.total ?? items.length }
}

export function myPresensi(): Promise<PresensiSaya> {
  return api.getData<PresensiSaya>('/api/v1/akademia/presensi/saya')
}

// --- Nilai + transkrip ---

export function myNilai(): Promise<NilaiSaya> {
  return api.getData<NilaiSaya>('/api/v1/akademia/nilai/saya')
}

/** Daftar nilai sesuai peran — GET /api/v1/akademia/nilai (walkthrough 28
 *  Nov 2026 #5: /akademia/nilai KOSONG untuk semua role non-mahasiswa).
 *  Dipakai api.get (bukan getList) karena meta membawa lingkup/ipk/total_sks
 *  di luar PageMeta standar. */
export interface NilaiPeranEnvelope {
  data: Nilai[]
  meta: {
    page: number
    per_page: number
    total: number
    total_pages: number
    lingkup: string
    ipk: number | null
    total_sks: number
  }
}

export async function listNilaiPeran(params: {
  page?: number
  per_page?: number
} = {}): Promise<{
  items: Nilai[]
  total: number
  lingkup: string
  ipk: number | null
  total_sks: number
}> {
  const body = await api.get<NilaiPeranEnvelope>(`/api/v1/akademia/nilai${query(params)}`)
  return {
    items: body.data,
    total: body.meta.total,
    lingkup: body.meta.lingkup,
    ipk: body.meta.ipk,
    total_sks: body.meta.total_sks,
  }
}

/** Daftar mata kuliah untuk picker — GET /api/v1/mata-kuliah (A04). */
export async function listMataKuliah(): Promise<MataKuliahLookup[]> {
  const { items } = await api.getList<MataKuliahLookup>('/api/v1/mata-kuliah')
  return items
}

export async function inputNilai(data: NilaiInput): Promise<Nilai> {
  const body = await api.post<{ data: Nilai }>('/api/v1/akademia/nilai', data)
  return body.data
}

export async function listNilaiKelas(params: {
  mata_kuliah_id: string
  semester?: string
  page?: number
  per_page?: number
}): Promise<ListResult<Nilai>> {
  const { items, meta } = await api.getList<Nilai>(
    `/api/v1/akademia/nilai/kelas${query(params)}`,
  )
  return { items, total: meta?.total ?? items.length }
}

export function myTranskrip(): Promise<Transkrip> {
  return api.getData<Transkrip>('/api/v1/akademia/transkrip')
}

// --- EDOM ---

export async function submitEdom(data: EdomSubmit): Promise<Edom> {
  const body = await api.post<{ data: Edom }>('/api/v1/akademia/edom', data)
  return body.data
}

export async function myEdom(params: {
  page?: number
  per_page?: number
} = {}): Promise<ListResult<Edom>> {
  const { items, meta } = await api.getList<Edom>(
    `/api/v1/akademia/edom/saya${query(params)}`,
  )
  return { items, total: meta?.total ?? items.length }
}

export function edomDosenSummary(
  dosenId: string,
  semester?: string,
): Promise<EdomAgregat> {
  return api.getData<EdomAgregat>(
    `/api/v1/akademia/edom/dosen/${encodeURIComponent(dosenId)}${query({ semester })}`,
  )
}

// --- Wisuda ---

export async function daftarWisuda(periode: string): Promise<Wisuda> {
  const body = await api.post<{ data: Wisuda }>('/api/v1/akademia/wisuda/daftar', {
    periode,
  })
  return body.data
}

export async function myWisuda(params: {
  page?: number
  per_page?: number
} = {}): Promise<ListResult<Wisuda>> {
  const { items, meta } = await api.getList<Wisuda>(
    `/api/v1/akademia/wisuda/saya${query(params)}`,
  )
  return { items, total: meta?.total ?? items.length }
}

export async function listWisuda(params: {
  status?: WisudaStatus
  page?: number
  per_page?: number
} = {}): Promise<ListResult<Wisuda>> {
  const { items, meta } = await api.getList<Wisuda>(
    `/api/v1/akademia/wisuda${query(params)}`,
  )
  return { items, total: meta?.total ?? items.length }
}

export async function decideWisuda(
  id: string,
  data: { status: 'diverifikasi' | 'disetujui' | 'ditolak'; catatan?: string },
): Promise<Wisuda> {
  const body = await api.patch<{ data: Wisuda }>(
    `/api/v1/akademia/wisuda/${encodeURIComponent(id)}`,
    data,
  )
  return body.data
}
