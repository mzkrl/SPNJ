// Modul B — Fasilitas: lapisan API (B01–B12 + C08 cek bentrok).
// Mengapa helper lokal, bukan api/client.ts: client.ts tidak mendukung header
// kustom (Idempotency-Key, wajib di B05) dan membuang `details`/`alternatives`
// dari body error 409. Helper ini meniru kontrak client.ts (satu origin
// VITE_API_URL, cookie __Host-sid via credentials:'include', satu bentuk
// error { error: { code, message }, request_id } — panduan §4.2) dan TIDAK
// mengubah file di luar routes/facility/.
//
// Foto: TIDAK ada fetch langsung ke MinIO — foto_url dipakai apa adanya;
// path relatif dinormalisasi ke origin API (streaming backend, §2h).

import type {
  AlternativeSlot,
  Availability,
  Fasilitas,
  Paginated,
  Peminjaman,
  PeminjamanCreate,
} from './types'

const API_URL = import.meta.env.VITE_API_URL as string | undefined

if (!API_URL) {
  console.warn('[SuperPNJ] VITE_API_URL belum diisi — isi di .env / Pages env vars')
}

/** Error API Modul B — selalu membawa kode error + request_id; yang ditampilkan ke user adalah "Kode laporan" (tanpa prefiks req_, tanpa error_code mentah). */
export class FacilityApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly requestId: string,
    message: string,
    public readonly details?: Array<{ field?: string; issue?: string; conflicting_with?: unknown }>,
    public readonly alternatives?: AlternativeSlot[],
  ) {
    super(message)
    this.name = 'FacilityApiError'
  }
}

interface ErrorBody {
  error?: {
    code?: string
    message?: string
    request_id?: string
    details?: FacilityApiError['details']
    alternatives?: AlternativeSlot[]
  }
}

const NETWORK_MESSAGE = 'Tidak bisa terhubung. Periksa koneksi internet Anda lalu coba lagi.'

/** fetch yang mengubah gagal jaringan (backend mati / offline) menjadi
 *  FacilityApiError berbahasa Indonesia — pola yang sama dengan api/client.ts
 *  (UPSTREAM_UNAVAILABLE), supaya pesan mentah "Failed to fetch" tidak
 *  pernah tampil ke user. */
async function fetchOrThrowNetworkError(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init)
  } catch {
    throw new FacilityApiError(0, 'UPSTREAM_UNAVAILABLE', 'req_unknown', NETWORK_MESSAGE)
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetchOrThrowNetworkError(`${API_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  })
  const requestId = res.headers.get('x-request-id') ?? 'req_unknown'
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const err = (body as ErrorBody | null)?.error
    throw new FacilityApiError(
      res.status,
      err?.code ?? 'INTERNAL_ERROR',
      err?.request_id ?? requestId,
      err?.message ?? 'Terjadi kesalahan',
      err?.details,
      err?.alternatives,
    )
  }
  return body as T
}

/** Unwrap envelope { data } (panduan §4.2); terima juga body polos. */
function unwrap<T>(body: { data?: T } | T): T {
  return (body as { data?: T }).data !== undefined ? (body as { data: T }).data : (body as T)
}

function unwrapList<T>(body: Paginated<T> | { data?: T[] } | T[]): T[] {
  if (Array.isArray(body)) return body
  return Array.isArray(body.data) ? body.data : []
}

function qs(params: Record<string, string | undefined>): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v)
  const s = q.toString()
  return s ? `?${s}` : ''
}

/** Normalisasi foto_url: path relatif → origin API (streaming backend). */
export function fotoSrc(fotoUrl: string | null | undefined): string | null {
  if (!fotoUrl) return null
  if (/^https?:\/\//i.test(fotoUrl)) return fotoUrl
  return `${API_URL ?? ''}${fotoUrl.startsWith('/') ? fotoUrl : `/${fotoUrl}`}`
}

/** B05 — Idempotency-Key: satu UUID per pengajuan; kirim ulang dengan kunci
 *  yang sama mengembalikan hasil pertama, bukan baris kedua. */
export function newIdempotencyKey(): string {
  return crypto.randomUUID()
}

// --- B01/B02 katalog + detail ------------------------------------------------
export async function listFasilitas(params: {
  jenis?: string
  gedung?: string
  status?: string
  page?: number
}): Promise<Fasilitas[]> {
  const body = await request<Paginated<Fasilitas> | Fasilitas[]>(
    `/api/v1/fasilitas${qs({ ...params, page: params.page ? String(params.page) : undefined })}`,
  )
  return unwrapList(body)
}

export async function getFasilitas(id: string): Promise<Fasilitas> {
  return unwrap(await request<{ data: Fasilitas } | Fasilitas>(`/api/v1/fasilitas/${id}`))
}

// --- B03 availability per jam -------------------------------------------------
export async function getAvailability(fasilitasId: string, tanggal: string): Promise<Availability> {
  const body = await request<{ data: Availability } | Availability>(
    `/api/v1/fasilitas/${fasilitasId}/availability${qs({ tanggal })}`,
  )
  return unwrap(body)
}

// --- C08 cek bentrok (dipakai pratinjau sebelum keputusan B07) ----------------
export interface ConflictCheck {
  bentrok: boolean
  penabrak?: Array<{ type: string; label: string }>
  alternatives?: AlternativeSlot[]
}

export async function checkConflicts(params: {
  fasilitas_id: string
  tanggal: string
  jam_mulai: string
  jam_selesai: string
  exclude_peminjaman_id?: string
}): Promise<ConflictCheck> {
  const body = await request<{ data: ConflictCheck } | ConflictCheck>(
    `/api/v1/calendar/conflicts${qs(params)}`,
  )
  return unwrap(body)
}

// --- B04/B06 daftar + detail peminjaman ---------------------------------------
export async function listPeminjaman(params: {
  status?: string
  fasilitas_id?: string
  tanggal?: string
  peminjam_id?: string
  page?: number
}): Promise<Peminjaman[]> {
  const body = await request<Paginated<Peminjaman> | Peminjaman[]>(
    `/api/v1/peminjaman${qs({ ...params, page: params.page ? String(params.page) : undefined })}`,
  )
  return unwrapList(body)
}

export async function getPeminjaman(id: string): Promise<Peminjaman> {
  return unwrap(await request<{ data: Peminjaman } | Peminjaman>(`/api/v1/peminjaman/${id}`))
}

// --- B05 ajukan peminjaman -----------------------------------------------------
// Gerbang bentrok ada di server: 409 CONFLICT_DETECTED + alternatives[],
// baris TIDAK disimpan (FacilityApiError membawa alternatives).
export async function createPeminjaman(
  payload: PeminjamanCreate,
  idempotencyKey: string,
): Promise<Peminjaman> {
  return unwrap(
    await request<{ data: Peminjaman } | Peminjaman>('/api/v1/peminjaman', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(payload),
    }),
  )
}

// --- B07 keputusan pengelola (cek bentrok diulang di server saat disetujui) ----
export async function decidePeminjaman(
  id: string,
  body: { keputusan: 'disetujui' | 'ditolak'; catatan_pengelola?: string },
): Promise<Peminjaman> {
  return unwrap(
    await request<{ data: Peminjaman } | Peminjaman>(`/api/v1/peminjaman/${id}/keputusan`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  )
}

// --- B08 serah-terima, B09 kembalikan, B10 batal -------------------------------
export async function serahTerima(id: string): Promise<Peminjaman> {
  return unwrap(
    await request<{ data: Peminjaman } | Peminjaman>(`/api/v1/peminjaman/${id}/serah-terima`, {
      method: 'PATCH',
      body: JSON.stringify({}),
    }),
  )
}

export async function kembalikan(id: string, kondisiKembali: string): Promise<Peminjaman> {
  return unwrap(
    await request<{ data: Peminjaman } | Peminjaman>(`/api/v1/peminjaman/${id}/kembalikan`, {
      method: 'PATCH',
      body: JSON.stringify({ kondisi_kembali: kondisiKembali }),
    }),
  )
}

export async function batalkanPeminjaman(id: string, alasan?: string): Promise<Peminjaman> {
  return unwrap(
    await request<{ data: Peminjaman } | Peminjaman>(`/api/v1/peminjaman/${id}/batal`, {
      method: 'PATCH',
      body: JSON.stringify(alasan ? { alasan } : {}),
    }),
  )
}

// --- B11 maintenance, B12 riwayat ----------------------------------------------
export async function createMaintenance(
  fasilitasId: string,
  body: { tanggal: string; jam_mulai: string; jam_selesai: string; alasan: string },
): Promise<void> {
  await request(`/api/v1/fasilitas/${fasilitasId}/maintenance`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export async function getRiwayat(fasilitasId: string): Promise<Peminjaman[]> {
  const body = await request<Paginated<Peminjaman> | Peminjaman[]>(
    `/api/v1/fasilitas/${fasilitasId}/riwayat`,
  )
  return unwrapList(body)
}
