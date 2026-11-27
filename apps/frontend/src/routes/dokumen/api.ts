// Modul Dokumen: lapisan API (pola api/client.ts — amplop { data } /
// { data, meta }, cookie __Host-sid via credentials:'include').

import { api } from '@/api/client'
import type { Dokumen, DokumenCreate, DokumenKategori, DokumenUpdate } from './types'

export interface ListResult<T> {
  items: T[]
  total: number
}

function query(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') qs.set(k, String(v))
  }
  const s = qs.toString()
  return s ? `?${s}` : ''
}

export async function listDokumen(params: {
  q?: string
  kategori?: DokumenKategori
  unit?: string
  tahun?: number
  page?: number
  per_page?: number
}): Promise<ListResult<Dokumen>> {
  const { items, meta } = await api.getList<Dokumen>(`/api/v1/dokumen${query(params)}`)
  return { items, total: meta?.total ?? items.length }
}

export function getDokumen(id: string): Promise<Dokumen> {
  return api.getData<Dokumen>(`/api/v1/dokumen/${encodeURIComponent(id)}`)
}

export async function createDokumen(data: DokumenCreate): Promise<Dokumen> {
  const body = await api.post<{ data: Dokumen }>('/api/v1/dokumen', data)
  return body.data
}

export async function updateDokumen(id: string, data: DokumenUpdate): Promise<Dokumen> {
  const body = await api.patch<{ data: Dokumen }>(`/api/v1/dokumen/${encodeURIComponent(id)}`, data)
  return body.data
}

export async function deleteDokumen(id: string): Promise<Dokumen> {
  const body = await api.del<{ data: Dokumen }>(`/api/v1/dokumen/${encodeURIComponent(id)}`)
  return body.data
}
