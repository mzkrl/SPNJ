// SuperPNJ — routes/event/api.ts — API Modul E (E01–E14 + verifikasi publik).
// Kontrak: openapi-integrasi.md §2.6; panduan §3.3 (urut E) + §2i (QR/sertifikat).
// Wrapper lokal di sini (bukan edit api/client.ts) karena butuh dua hal yang
// tidak dimiliki client.ts: header Idempotency-Key (E06) dan unduh blob PDF
// (E13, streaming backend). Bentuk error tetap SATU: ApiError { status, code,
// requestId, message } — layar menampilkan "Kode laporan" via tampilKodeLaporan.
// Backend Modul E sudah LIVE (registrasi E06 terverifikasi live;
// Idempotency-Key ada di chunk live).

import { ApiError } from '@/api/client'
import type {
  EventCreateInput,
  EventItem,
  Paginated,
  RegistrasiEvent,
  RegistrasiStatus,
  RekapEvent,
  Sertifikat,
  VerifikasiSertifikat,
} from './types'

const API_URL = import.meta.env.VITE_API_URL as string | undefined

if (!API_URL) {
  console.warn('[SuperPNJ] VITE_API_URL belum diisi — isi di .env / Pages env vars')
}

const NETWORK_MESSAGE = 'Tidak bisa terhubung. Periksa koneksi internet Anda lalu coba lagi.'

/** fetch yang mengubah gagal jaringan (backend mati / offline) menjadi
 *  ApiError berbahasa Indonesia — pola yang sama dengan api/client.ts
 *  (UPSTREAM_UNAVAILABLE), supaya pesan mentah "Failed to fetch" tidak
 *  pernah tampil ke user. */
async function fetchOrThrowNetworkError(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init)
  } catch {
    throw new ApiError(0, 'UPSTREAM_UNAVAILABLE', 'req_unknown', NETWORK_MESSAGE)
  }
}

async function parseErrorBody(res: Response): Promise<{ code: string; message: string; request_id: string }> {
  const fallback = { code: 'INTERNAL_ERROR', message: 'Terjadi kesalahan', request_id: res.headers.get('x-request-id') ?? 'req_unknown' }
  const body: unknown = await res.json().catch(() => null)
  const err = (body as { error?: { code?: string; message?: string } } | null)?.error
  const topRequestId = (body as { request_id?: string } | null)?.request_id
  return {
    code: err?.code ?? fallback.code,
    message: err?.message ?? fallback.message,
    request_id: topRequestId ?? fallback.request_id,
  }
}

async function request<T>(path: string, init: RequestInit = {}, extraHeaders: Record<string, string> = {}): Promise<T> {
  const res = await fetchOrThrowNetworkError(`${API_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...extraHeaders, ...(init.headers as Record<string, string> | undefined) },
  })
  if (!res.ok) {
    const err = await parseErrorBody(res)
    throw new ApiError(res.status, err.code, err.request_id, err.message)
  }
  return (await res.json().catch(() => null)) as T
}

/** Verifikasi publik (UC-06): TANPA login, TANPA cookie — benar-benar publik. */
async function requestPublic<T>(path: string): Promise<T> {
  const res = await fetchOrThrowNetworkError(`${API_URL}${path}`, { credentials: 'omit' })
  if (!res.ok) {
    const err = await parseErrorBody(res)
    throw new ApiError(res.status, err.code, err.request_id, err.message)
  }
  return (await res.json().catch(() => null)) as T
}

/** Respons bisa { data: … } atau objek langsung — normalisasi di satu tempat. */
function unwrap<T>(body: unknown): T {
  if (body !== null && typeof body === 'object' && 'data' in body) return (body as { data: T }).data
  return body as T
}

function asArray<T>(body: unknown): T[] {
  const data = unwrap<unknown>(body)
  return Array.isArray(data) ? (data as T[]) : []
}

const KNOWN_REGISTRASI_STATUS: RegistrasiStatus[] = ['terdaftar', 'waiting_list', 'batal', 'hadir']

/**
 * Normalisasi `registrasi_saya` ke objek RegistrasiEvent | null.
 * AKAR DEFECT walkthrough 28 Nov 2026 (mahasiswa D7): backend E03
 * mengembalikan `registrasi_saya` sebagai STRING status mentah
 * ('terdaftar' | 'waiting_list' | 'batal' | 'hadir' — lihat
 * apps/backend/src/modules/event/service.ts getEventDetail:
 * `registrasiSaya: RegistrasiStatus | null`), BUKAN objek. Frontend yang
 * membaca `.status`/`.registered_at` langsung mendapat undefined →
 * StatusBadge "Status tidak diketahui" + "Terdaftar pada ." (kosong).
 * String dikenal -> objek dengan registered_at '' (API tidak mengirim
 * tanggal pendaftaran — pemanggil JANGAN merender baris tanggal bila kosong);
 * string tak dikenal -> null; objek -> apa adanya.
 * Dipakai attachMyRegistration di bawah + EventDetail (dulu normalisasi
 * lokal di sana, wave 3 dipindah ke sini supaya EventCard/MyRegistrations
 * yang membaca `.status` juga benar).
 */
export function normalizeRegistrasiSaya(ev: EventItem): RegistrasiEvent | null {
  const raw: unknown = ev.registrasi_saya as unknown
  if (typeof raw === 'string') {
    if ((KNOWN_REGISTRASI_STATUS as string[]).includes(raw)) {
      return { id: '', event_id: ev.id, mahasiswa_id: '', status: raw as RegistrasiStatus, registered_at: '' }
    }
    return null
  }
  return (raw as RegistrasiEvent | null) ?? null
}

/** E03: nama field "status registrasi saya" belum dikunci backend — terima varian. */
function attachMyRegistration(ev: EventItem, raw: Record<string, unknown>): EventItem {
  const mine =
    (raw.registrasi_saya as RegistrasiEvent | string | null | undefined) ??
    (raw.my_registration as RegistrasiEvent | string | null | undefined) ??
    (raw.registrasi as RegistrasiEvent | string | null | undefined) ??
    (raw.myRegistration as RegistrasiEvent | string | null | undefined) ??
    ev.registrasi_saya ??
    null
  return { ...ev, registrasi_saya: normalizeRegistrasiSaya({ ...ev, registrasi_saya: mine as RegistrasiEvent }) }
}

export const eventApi = {
  /** E01 — daftar event. Draft hanya untuk panitianya (aturan server). */
  async list(params: { status?: string; tanggal_dari?: string; tanggal_sampai?: string } = {}): Promise<EventItem[]> {
    const q = new URLSearchParams()
    if (params.status) q.set('status', params.status)
    if (params.tanggal_dari) q.set('tanggal_dari', params.tanggal_dari)
    if (params.tanggal_sampai) q.set('tanggal_sampai', params.tanggal_sampai)
    const body = await request<Paginated<EventItem> | EventItem[]>(`/api/v1/events${q.toString() ? `?${q}` : ''}`)
    // Normalisasi registrasi_saya juga di list — EventCard membaca `.status`.
    return asArray<EventItem>(body).map((ev) => attachMyRegistration(ev, ev as unknown as Record<string, unknown>))
  },

  /** E03 — detail event + kuota + status registrasi saya. */
  async get(id: string): Promise<EventItem> {
    const body = await request<unknown>(`/api/v1/events/${encodeURIComponent(id)}`)
    const ev = unwrap<EventItem>(body)
    return attachMyRegistration(ev, body as Record<string, unknown>)
  },

  /** E02 — buat event (selalu tersimpan sebagai draft; publikasi lewat E05). */
  async create(input: EventCreateInput): Promise<EventItem> {
    const body = await request<unknown>('/api/v1/events', { method: 'POST', body: JSON.stringify(input) })
    return unwrap<EventItem>(body)
  },

  /** E04 — ubah event (sebelum berlangsung). Dipakai juga untuk membatalkan. */
  async update(id: string, patch: Partial<EventCreateInput> & { status?: string; alasan_batal?: string }): Promise<EventItem> {
    const body = await request<unknown>(`/api/v1/events/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    })
    return unwrap<EventItem>(body)
  },

  /** E05 — draft → publikasi (cek bentrok ruangan diulang server bila ada ruangan). */
  async publish(id: string): Promise<EventItem> {
    const body = await request<unknown>(`/api/v1/events/${encodeURIComponent(id)}/publish`, { method: 'POST', body: JSON.stringify({}) })
    return unwrap<EventItem>(body)
  },

  /**
   * E06 — daftar event. Kuota dihitung server dari baris terdaftar+hadir
   * (§2i butir 6): penuh → status `waiting_list` OTOMATIS, bukan error.
   * Idempotency-Key: klik ganda / retry tidak boleh membuat baris kedua.
   */
  async register(id: string): Promise<RegistrasiEvent> {
    const key = typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
    const body = await request<unknown>(
      `/api/v1/events/${encodeURIComponent(id)}/registrasi`,
      { method: 'POST', body: JSON.stringify({}) },
      { 'Idempotency-Key': key },
    )
    return unwrap<RegistrasiEvent>(body)
  },

  /**
   * E07 — batalkan pendaftaran saya (terdaftar/waiting_list → batal).
   * Server menaikkan waiting list teratas otomatis + notifikasi (P0-08).
   */
  async cancelRegistration(id: string): Promise<RegistrasiEvent> {
    const body = await request<unknown>(`/api/v1/events/${encodeURIComponent(id)}/registrasi`, { method: 'DELETE' })
    return unwrap<RegistrasiEvent>(body)
  },

  /** E08 — daftar pendaftar (panitia pembuat). */
  async listRegistrations(id: string): Promise<RegistrasiEvent[]> {
    const body = await request<unknown>(`/api/v1/events/${encodeURIComponent(id)}/registrasi`)
    return asArray<RegistrasiEvent>(body)
  },

  /**
   * E12 — terbitkan sertifikat untuk semua `hadir` yang belum punya.
   * Gerbang dua lapis (§2i butir 3): service menolak 422 bila bukan `hadir`
   * + trigger DB menolak INSERT. Frontend JUGA mematikan tombol bila
   * belum ada yang hadir — jangan pernah menerbitkan tanpa gerbang.
   */
  async issueCertificates(id: string): Promise<Sertifikat[]> {
    const body = await request<unknown>(`/api/v1/events/${encodeURIComponent(id)}/sertifikat/terbitkan`, {
      method: 'POST',
      body: JSON.stringify({}),
    })
    return asArray<Sertifikat>(body)
  },

  /** E11 — sertifikat saya. */
  async myCertificates(): Promise<Sertifikat[]> {
    const body = await request<unknown>('/api/v1/sertifikat/me')
    return asArray<Sertifikat>(body)
  },

  /**
   * E13 — unduh PDF sertifikat via streaming backend (§2i butir 5, §2h).
   * Endpoint default-nya JSON (C3/OpenAPI §3); PDF didapat lewat
   * `?format=pdf` yang men-stream application/pdf langsung dari MinIO.
   * Frontend TIDAK pernah membuka URL MinIO mentah tanpa lewat backend:
   * `file_url` di JSON adalah bare object key MinIO (bukan URL), jadi
   * cabang fallback fetch(file_url) DIHAPUS (putaran 16) — fetch key
   * mentah itu resolve relatif ke origin frontend dan 404 di Vercel.
   * Respons 200 yang bukan PDF adalah kondisi tak terduga → error.
   */
  async downloadCertificate(cert: Sertifikat): Promise<void> {
    const requestId = 'req_unknown'
    const res = await fetchOrThrowNetworkError(`${API_URL}/api/v1/sertifikat/${encodeURIComponent(cert.id)}/unduh?format=pdf`, { credentials: 'include' })
    if (!res.ok) {
      const err = await parseErrorBody(res)
      throw new ApiError(res.status, err.code, err.request_id, err.message)
    }
    const contentType = res.headers.get('content-type') ?? ''
    if (!contentType.includes('application/pdf')) {
      throw new ApiError(res.status, 'INTERNAL_ERROR', requestId, 'Respons unduhan bukan file PDF')
    }
    const blob = await res.blob()
    const objectUrl = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = objectUrl
    a.download = `${cert.kode_verifikasi}.pdf`
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  },

  /**
   * E14 — rekap Terdaftar/Hadir/Waiting List + sertifikat terbit.
   * Boleh dipotong bila mepet (panduan §3.3): pemanggil jatuh kembali
   * ke hitungan dari E08 — lihat helpers.computeCounts.
   */
  async getRekap(id: string): Promise<RekapEvent> {
    const body = await request<unknown>(`/api/v1/events/${encodeURIComponent(id)}/rekap`)
    return unwrap<RekapEvent>(body)
  },

  /** E10 — token QR event (panitia). Layar QR/scan milik agen QR; di sini
   *  hanya dipakai untuk membangun tautan /attend — token TIDAK ditampilkan
   *  sebagai teks di layar Modul E. */
  async getQrToken(id: string): Promise<{ token: string; kode_manual?: string; berlaku_sampai?: string }> {
    const body = await request<unknown>(`/api/v1/events/${encodeURIComponent(id)}/qr-token`)
    return unwrap<{ token: string; kode_manual?: string; berlaku_sampai?: string }>(body)
  },

  /**
   * E10-live — token QR event yang sedang BERLANGSUNG, untuk /attend
   * (putaran perbaikan 2): semua peran yang login boleh membaca kode acara
   * yang sedang berjalan; sebelum mulai / sesudah selesai backend 404 dan
   * pemanggil menampilkan "Belum ada kode QR". Membaca kode bukan check-in.
   */
  async getQrTokenLive(id: string): Promise<{ token: string; berlaku_sampai?: string }> {
    const body = await request<unknown>(`/api/v1/events/${encodeURIComponent(id)}/qr-token-live`)
    return unwrap<{ token: string; berlaku_sampai?: string }>(body)
  },

  /**
   * E10b — buat (atau pakai ulang) token QR. Dipakai dashboard panitia bila
   * GET qr-token 404 padahal acara sudah berlangsung — mis. pembuatan
   * otomatis saat "Mulai acara" gagal — supaya kode tetap bisa ditampilkan
   * tanpa menunggu perbaikan backend.
   */
  async createQrToken(id: string): Promise<{ token: string; berlaku_sampai?: string }> {
    const body = await request<unknown>(`/api/v1/events/${encodeURIComponent(id)}/qr-token`, { method: 'POST' })
    return unwrap<{ token: string; berlaku_sampai?: string }>(body)
  },

  /** E10c — rotate token QR (kode lama langsung kedaluwarsa, kode baru dibuat). */
  async rotateQrToken(id: string): Promise<{ token: string; berlaku_sampai?: string }> {
    const body = await request<unknown>(`/api/v1/events/${encodeURIComponent(id)}/qr-token/rotate`, { method: 'POST' })
    return unwrap<{ token: string; berlaku_sampai?: string }>(body)
  },

  /**
   * E11b — sertifikat event yang saya selenggarakan (panitia / Super Admin).
   * Dipakai /event/sertifikat untuk peran panitia — sebelumnya halaman itu
   * selalu 403 karena hanya memanggil /me yang khusus mahasiswa.
   */
  async myOrganizerCertificates(): Promise<Sertifikat[]> {
    const body = await request<unknown>('/api/v1/sertifikat/panitia')
    return asArray<Sertifikat>(body)
  },

  /**
   * UC-06 — verifikasi sertifikat publik (tanpa login).
   * 404 yang SAMA untuk kode tidak ada / sudah dicabut (§2i butir 4) —
   * pemanggil tidak boleh membedakan keduanya di pesan.
   */
  async verifyCertificate(kode: string): Promise<VerifikasiSertifikat> {
    const body = await requestPublic<unknown>(`/api/v1/verify/certificate/${encodeURIComponent(kode)}`)
    return unwrap<VerifikasiSertifikat>(body)
  },
}
