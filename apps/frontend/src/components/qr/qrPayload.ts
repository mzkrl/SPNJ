// SuperPNJ — components/qr/qrPayload.ts — payload QR presensi + body check-in.
// Panduan §2i butir 1 + §2l D-12: payload URL PENDEK https://<domain>/attend?c=K7M4P9
// (JANGAN JWT panjang). Token QR dan kode manual memakai validasi yang SAMA di
// server (security.md §3.1) — frontend hanya memilih field body yang benar.
// Endpoint check-in: POST /api/v1/attendance/checkin (disebut di panduan §2i
// butir 1b — token menyelesaikan event di sisi server). Bila event id sudah
// diketahui (param ?event=), pakai E09 kanonik POST /api/v1/events/{id}/presensi.

import { ApiError } from '@/api/client'
import { isValidManualCode, normalizeManualCode } from './manualCode'

export type CheckinSource = 'qr' | 'manual'

/** Bentuk body presensi (OpenAPI E09): isi SALAH SATU token_qr atau kode_manual. */
export type CheckinBody = { token_qr: string } | { kode_manual: string }

/** Susun body check-in dari kode + asal kode (QR hasil scan vs ketik manual). */
export function buildCheckinBody(code: string, source: CheckinSource): CheckinBody {
  const normalized = normalizeManualCode(code)
  return source === 'qr' ? { token_qr: normalized } : { kode_manual: normalized }
}

/** URL pendek yang di-encode ke QR (payload QR — JANGAN JWT panjang). */
export function buildAttendUrl(origin: string, code: string): string {
  const base = origin.replace(/\/+$/, '')
  return `${base}/attend?c=${encodeURIComponent(normalizeManualCode(code))}`
}

/**
 * Ambil kode dari hasil scan: URL /attend?c=XXXXXX, URL lain yang membawa ?c=,
 * atau kode mentah 6 karakter. Mengembalikan null bila tidak ada kode yang sah.
 */
export function parseScannedText(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  try {
    const url = new URL(trimmed)
    const c = url.searchParams.get('c')
    if (c && isValidManualCode(c)) return normalizeManualCode(c)
    return null
  } catch {
    // Bukan URL — mungkin kode mentah hasil scan.
    return isValidManualCode(trimmed) ? normalizeManualCode(trimmed) : null
  }
}

/** Ambil kode dari query string halaman /attend (?c=…), null bila tidak ada/tidak sah. */
export function parseAttendQuery(search: string): string | null {
  const c = new URLSearchParams(search).get('c')
  return c && isValidManualCode(c) ? normalizeManualCode(c) : null
}

/** Path API check-in: E09 bila event id diketahui, /attendance/checkin bila hanya kode. */
export function checkinPath(eventId: string | null): string {
  return eventId
    ? `/api/v1/events/${encodeURIComponent(eventId)}/presensi`
    : '/api/v1/attendance/checkin'
}

export type CheckinErrorKind = 'duplicate' | 'unauthorized' | 'invalid_or_expired' | 'generic'

export interface MappedCheckinError {
  kind: CheckinErrorKind
  /** Pesan untuk pengguna (bukan "gagal" yang samar — security.md §3.1). */
  message: string
  requestId: string | null
}

/**
 * Petakan error API check-in ke pesan pengguna.
 * - 409 DUPLICATE: scan kedua untuk registrasi yang sama (security.md §3.1).
 * - 401: sesi habis — kode disimpan, pengguna login lalu kembali.
 * - 422: token/kode kedaluwarsa atau di luar masa berlaku event.
 */
export function mapCheckinError(error: unknown): MappedCheckinError {
  if (error instanceof ApiError) {
    if (error.status === 409 && error.code === 'DUPLICATE') {
      return {
        kind: 'duplicate',
        message: 'Kehadiran ini sudah tercatat sebelumnya — scan kedua tidak membuat baris baru.',
        requestId: error.requestId,
      }
    }
    if (error.status === 401) {
      return {
        kind: 'unauthorized',
        message: 'Sesi berakhir. Masuk kembali, lalu kembali ke halaman ini — kode presensi tersimpan.',
        requestId: error.requestId,
      }
    }
    if (error.status === 422) {
      return {
        kind: 'invalid_or_expired',
        message: 'Kode sudah kedaluwarsa atau di luar jam acara. Minta kode terbaru ke panitia.',
        requestId: error.requestId,
      }
    }
    return { kind: 'generic', message: error.message || 'Presensi gagal. Coba lagi.', requestId: error.requestId }
  }
  if (error instanceof Error) {
    return { kind: 'generic', message: 'Presensi gagal. Coba lagi.', requestId: null }
  }
  return { kind: 'generic', message: 'Presensi gagal. Coba lagi.', requestId: null }
}
