// Modul F — Perpustakaan: lapisan API (pola api/client.ts — amplop { data } /
// { data, meta }, cookie __Host-sid via credentials:'include').

import { api } from '@/api/client'
import type {
  Buku,
  BukuCreate,
  BukuKategori,
  PeminjamanBuku,
  PeminjamanBukuStatus,
  UsulanBuku,
  UsulanBukuStatus,
  UsulanCreate,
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

export async function listBooks(params: {
  q?: string
  kategori?: BukuKategori
  tersedia?: boolean
  page?: number
  per_page?: number
}): Promise<ListResult<Buku>> {
  const { items, meta } = await api.getList<Buku>(
    `/api/v1/perpustakaan/buku${query(params)}`,
  )
  return { items, total: meta?.total ?? items.length }
}

export function getBook(id: string): Promise<Buku> {
  return api.getData<Buku>(`/api/v1/perpustakaan/buku/${encodeURIComponent(id)}`)
}

export async function createBook(data: BukuCreate): Promise<Buku> {
  const body = await api.post<{ data: Buku }>('/api/v1/perpustakaan/buku', data)
  return body.data
}

export async function borrowBook(buku_id: string): Promise<PeminjamanBuku> {
  const body = await api.post<{ data: PeminjamanBuku }>('/api/v1/perpustakaan/pinjam', {
    buku_id,
  })
  return body.data
}

export type LoansScope = 'saya' | 'semua'

export async function listLoans(params: {
  status?: PeminjamanBukuStatus
  buku_id?: string
  /** 'saya' = hanya milik pemanggil (semua peran); 'semua' = semua pinjaman (staf saja, non-staf -> 403). */
  scope?: LoansScope
  page?: number
  per_page?: number
}): Promise<ListResult<PeminjamanBuku>> {
  const { items, meta } = await api.getList<PeminjamanBuku>(
    `/api/v1/perpustakaan/pinjaman${query(params)}`,
  )
  return { items, total: meta?.total ?? items.length }
}

export async function returnBook(id: string): Promise<PeminjamanBuku> {
  const body = await api.post<{ data: PeminjamanBuku }>(
    `/api/v1/perpustakaan/pinjaman/${encodeURIComponent(id)}/kembali`,
  )
  return body.data
}

export async function markLost(id: string): Promise<PeminjamanBuku> {
  const body = await api.post<{ data: PeminjamanBuku }>(
    `/api/v1/perpustakaan/pinjaman/${encodeURIComponent(id)}/hilang`,
  )
  return body.data
}

export async function suggestBook(data: UsulanCreate): Promise<UsulanBuku> {
  const body = await api.post<{ data: UsulanBuku }>('/api/v1/perpustakaan/usulan', data)
  return body.data
}

export async function listSuggestions(params: {
  status?: UsulanBukuStatus
  page?: number
  per_page?: number
}): Promise<ListResult<UsulanBuku>> {
  const { items, meta } = await api.getList<UsulanBuku>(
    `/api/v1/perpustakaan/usulan${query(params)}`,
  )
  return { items, total: meta?.total ?? items.length }
}

export async function decideSuggestion(
  id: string,
  data: { status: 'disetujui' | 'ditolak'; catatan_admin?: string },
): Promise<UsulanBuku> {
  const body = await api.patch<{ data: UsulanBuku }>(
    `/api/v1/perpustakaan/usulan/${encodeURIComponent(id)}`,
    data,
  )
  return body.data
}
