// Modul B7 — Surat Keterangan: lapisan API (pola api/client.ts — amplop
// { data } / { data, meta }, cookie __Host-sid via credentials:'include').
// Unduh PDF memakai fetch langsung (pola routes/event/api.ts E13): respons
// application/pdf di-stream sebagai blob lalu diunduh lewat <a>.

import { API_URL, ApiError, api } from '@/api/client'
import type { Surat, SuratAjukan, SuratPutusan, SuratStatus } from './types'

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

export async function ajukanSurat(data: SuratAjukan): Promise<Surat> {
  const body = await api.post<{ data: Surat }>('/api/v1/surat', data)
  return body.data
}

export async function mySurat(params: {
  page?: number
  per_page?: number
} = {}): Promise<ListResult<Surat>> {
  const { items, meta } = await api.getList<Surat>(
    `/api/v1/surat/me${query(params)}`,
  )
  return { items, total: meta?.total ?? items.length }
}

export async function listSurat(params: {
  status?: SuratStatus
  page?: number
  per_page?: number
} = {}): Promise<ListResult<Surat>> {
  const { items, meta } = await api.getList<Surat>(
    `/api/v1/surat${query(params)}`,
  )
  return { items, total: meta?.total ?? items.length }
}

export async function getSurat(id: string): Promise<Surat> {
  return api.getData<Surat>(`/api/v1/surat/${encodeURIComponent(id)}`)
}

export async function putuskanSurat(id: string, data: SuratPutusan): Promise<Surat> {
  const body = await api.patch<{ data: Surat }>(
    `/api/v1/surat/${encodeURIComponent(id)}/putuskan`,
    data,
  )
  return body.data
}

/** Unduh PDF surat — respons application/pdf diunduh sebagai file. */
export async function unduhSurat(surat: Surat): Promise<void> {
  let res: Response
  try {
    res = await fetch(`${API_URL}/api/v1/surat/${encodeURIComponent(surat.id)}/unduh`, {
      credentials: 'include',
    })
  } catch {
    // Gagal jaringan (backend mati / offline) — bukan respons HTTP; pesan
    // Indonesia, pola yang sama dengan api/client.ts (UPSTREAM_UNAVAILABLE).
    throw new ApiError(0, 'UPSTREAM_UNAVAILABLE', 'req_unknown', 'Tidak bisa terhubung. Periksa koneksi internet Anda lalu coba lagi.')
  }
  if (!res.ok) {
    let message = 'Gagal mengunduh surat.'
    try {
      const body = (await res.json()) as { error?: { message?: string } }
      if (body.error?.message) message = body.error.message
    } catch {
      // biarkan pesan default
    }
    throw new ApiError(res.status, 'INTERNAL_ERROR', 'req_unknown', message)
  }
  const blob = await res.blob()
  const objectUrl = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = objectUrl
  a.download = `surat-keterangan-${surat.jenis}.pdf`
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
}
