// Modul C2 — Beasiswa: lapisan API (pola api/client.ts — amplop { data } /
// { data, meta }, cookie __Host-sid via credentials:'include').

import { api } from '@/api/client'
import type { Beasiswa, PengajuanBeasiswa, PengajuanBeasiswaStatus } from './types'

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

export async function listBeasiswa(params: {
  dibuka?: boolean
  q?: string
  page?: number
  per_page?: number
}): Promise<ListResult<Beasiswa>> {
  const { items, meta } = await api.getList<Beasiswa>(`/api/v1/beasiswa${query(params)}`)
  return { items, total: meta?.total ?? items.length }
}

export function getBeasiswa(id: string): Promise<Beasiswa> {
  return api.getData<Beasiswa>(`/api/v1/beasiswa/${encodeURIComponent(id)}`)
}

export async function ajukanBeasiswa(id: string): Promise<PengajuanBeasiswa> {
  const body = await api.post<{ data: PengajuanBeasiswa }>(
    `/api/v1/beasiswa/${encodeURIComponent(id)}/ajukan`,
  )
  return body.data
}

export async function myPengajuan(params: {
  page?: number
  per_page?: number
}): Promise<ListResult<PengajuanBeasiswa>> {
  const { items, meta } = await api.getList<PengajuanBeasiswa>(
    `/api/v1/beasiswa/pengajuan/me${query(params)}`,
  )
  return { items, total: meta?.total ?? items.length }
}

export async function listPengajuan(params: {
  status?: PengajuanBeasiswaStatus
  page?: number
  per_page?: number
}): Promise<ListResult<PengajuanBeasiswa>> {
  const { items, meta } = await api.getList<PengajuanBeasiswa>(
    `/api/v1/beasiswa/pengajuan${query(params)}`,
  )
  return { items, total: meta?.total ?? items.length }
}

export async function putuskanPengajuan(
  id: string,
  data: { status: 'lolos_berkas' | 'diterima' | 'ditolak'; catatan_admin?: string },
): Promise<PengajuanBeasiswa> {
  const body = await api.patch<{ data: PengajuanBeasiswa }>(
    `/api/v1/beasiswa/pengajuan/${encodeURIComponent(id)}/putuskan`,
    data,
  )
  return body.data
}
