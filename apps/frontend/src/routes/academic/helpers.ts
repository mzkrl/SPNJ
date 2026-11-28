// SuperPNJ — routes/academic/helpers.ts — fungsi murni (tanggal/jam/error).
// Dipakai semua layar Modul A; diuji unit di helpers.test.ts (bun test).

import type { AlternativeSlot, ErrorDetailItem, Hari } from './types'
import { HARI_LIST } from './types'
import { formatRentangJam as formatRentangJamKanonik } from '@/lib/format'

/** "10:00" -> "10.00" (design-system §2.2: jam 24 jam, titik sebagai pemisah).
 *  Potong ke HH:MM dulu (split ':') — "10:00:00" dari TIME Postgres harus
 *  jadi "10.00", bukan "10.00:00" (akar defect walkthrough 28 Nov D5). */
export function formatJam(jam: string): string {
  const [h, m] = jam.split(':')
  if (h === undefined || m === undefined || h === '' || m === '') return jam
  return `${h}.${m}`
}

/** Label Indonesia untuk pekan_enum ('setiap_minggu' | 'ganjil' | 'genap').
 *  Walkthrough 28 Nov 2026 (D6/D10): detail jadwal menampilkan enum mentah
 *  "setiap_minggu". Nilai tak dikenal dikembalikan apa adanya (jangan
 *  sembunyikan data); kosong -> "—". */
export function labelPekan(pekan: string | null | undefined): string {
  if (!pekan) return '—'
  if (pekan === 'setiap_minggu') return 'Setiap minggu'
  if (pekan === 'ganjil') return 'Minggu ganjil'
  if (pekan === 'genap') return 'Minggu genap'
  return pekan
}

/** Rentang jam dengan spasi sebelum WIB — delegasi ke helper kanonik
 *  lib/format (`{x} WIB` di JSX rapuh: "13.00–15.00WIB" di verifikasi
 *  ulang walkthrough 28 Nov 2026). */
export function formatJamRange(jamMulai: string, jamSelesai: string): string {
  return formatRentangJamKanonik(jamMulai, jamSelesai)
}

/** "2026-11-26" -> "Kamis, 26 Nov 2026" (Bahasa Indonesia, design-system §4.4). */
export function formatTanggalId(tanggal: string): string {
  const d = new Date(`${tanggal}T00:00:00`)
  if (Number.isNaN(d.getTime())) return tanggal
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d)
}

/** Senin (awal minggu, design-system: minggu dimulai Senin) dari tanggal apa pun. */
export function mondayOf(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const dow = (d.getDay() + 6) % 7 // Senin=0 … Minggu=6
  d.setDate(d.getDate() - dow)
  return d
}

export function addDays(date: Date, n: number): Date {
  const d = new Date(date)
  d.setDate(d.getDate() + n)
  return d
}

export function toISODate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Enam tanggal Senin–Sabtu dari Senin awal minggu. */
export function weekDates(monday: Date): Date[] {
  return HARI_LIST.map((_, i) => addDays(monday, i))
}

/** Tanggal (ISO) untuk satu hari dalam minggu berjalan. */
export function dateForHari(monday: Date, hari: Hari): string {
  return toISODate(addDays(monday, HARI_LIST.indexOf(hari)))
}

/** Hari (Senin–Sabtu) dari tanggal ISO; null bila Minggu / tanggal tak valid. */
export function hariForDate(tanggal: string): Hari | null {
  const d = new Date(`${tanggal}T00:00:00`)
  if (Number.isNaN(d.getTime())) return null
  const idx = (d.getDay() + 6) % 7
  return idx < 6 ? HARI_LIST[idx] : null
}

/** Label minggu "23–28 Nov 2026" untuk header jadwal/kalender. */
export function weekLabel(monday: Date): string {
  const sabtu = addDays(monday, 5)
  const sameMonth = monday.getMonth() === sabtu.getMonth()
  const fmtDayMonth = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' })
  const fmtFull = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
  return sameMonth
    ? `${monday.getDate()}–${fmtFull.format(sabtu)}`
    : `${fmtDayMonth.format(monday)} – ${fmtFull.format(sabtu)}`
}

/** Urutkan jadwal: hari Senin–Sabtu, lalu jam_mulai. */
export function compareJadwal(
  a: { hari: Hari; jam_mulai: string },
  b: { hari: Hari; jam_mulai: string },
): number {
  const dh = HARI_LIST.indexOf(a.hari) - HARI_LIST.indexOf(b.hari)
  if (dh !== 0) return dh
  return a.jam_mulai.localeCompare(b.jam_mulai)
}

/**
 * Baca `details[]` / `alternatives[]` dari error — DEFENSIF.
 * Kontrak OpenAPI §1.4 menyertakan keduanya, tetapi wrapper
 * `src/api/client.ts` (ApiError) saat ini HANYA membawa status/code/
 * requestId/message, dan `packages/shared` ApiErrorBody tidak punya field
 * details/alternatives. Bila Core memperbaiki wrapper itu, layar ini langsung
 * memakai datanya tanpa perubahan; selama belum, alternatives diambil dari
 * pre-flight GET /calendar/conflicts (lihat UbahJadwalPage).
 */
export function readErrorExtras(err: unknown): {
  details?: ErrorDetailItem[]
  alternatives?: AlternativeSlot[]
} {
  if (typeof err !== 'object' || err === null) return {}
  const e = err as { details?: unknown; alternatives?: unknown }
  return {
    details: Array.isArray(e.details) ? (e.details as ErrorDetailItem[]) : undefined,
    alternatives: Array.isArray(e.alternatives) ? (e.alternatives as AlternativeSlot[]) : undefined,
  }
}

/** Pesan error per-field dari details[] (VALIDATION_ERROR 400). */
export function fieldErrors(details: ErrorDetailItem[] | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  for (const d of details ?? []) {
    if (d.field && d.issue && !out[d.field]) out[d.field] = d.issue
  }
  return out
}
