// SuperPNJ — routes/event/helpers.ts — hitungan kuota + format Modul E.
// Aturan P0-08 (§2i butir 6): kuota dihitung dari BARIS registrasi_event
// (terdaftar + hadir), BUKAN dari counter yang disimpan. Semua hitungan di
// sini memakai baris — bila backend mengirim angka jadi (event.terdaftar),
// angka itu pun didefinisikan OpenAPI sebagai "hitungan baris terdaftar+hadir".

import type { EventItem, RegistrasiEvent, RekapEvent } from './types'

/** Kursi terisi = baris terdaftar + baris hadir. */
export function occupiedCount(ev: Pick<EventItem, 'terdaftar' | 'hadir'>): number {
  return (ev.terdaftar ?? 0) + (ev.hadir ?? 0)
}

export function remainingSeats(ev: Pick<EventItem, 'kuota' | 'terdaftar' | 'hadir'>): number {
  return Math.max(0, ev.kuota - occupiedCount(ev))
}

export function isFull(ev: Pick<EventItem, 'kuota' | 'terdaftar' | 'hadir'>): boolean {
  return remainingSeats(ev) <= 0
}

/** Hitung Terdaftar / Hadir / Waiting List dari baris E08 (fallback E14). */
export function computeCounts(regs: RegistrasiEvent[]): RekapEvent {
  let terdaftar = 0
  let hadir = 0
  let waiting_list = 0
  for (const r of regs) {
    if (r.status === 'terdaftar') terdaftar += 1
    else if (r.status === 'hadir') hadir += 1
    else if (r.status === 'waiting_list') waiting_list += 1
  }
  return { terdaftar, hadir, waiting_list }
}

/** Posisi waiting list (1 = teratas, urut registered_at paling awal). */
export function waitingPosition(reg: RegistrasiEvent, regs: RegistrasiEvent[]): number {
  const queue = regs
    .filter((r) => r.status === 'waiting_list')
    .sort((a, b) => a.registered_at.localeCompare(b.registered_at))
  const idx = queue.findIndex((r) => r.id === reg.id)
  return idx >= 0 ? idx + 1 : 1
}

export function formatTanggal(tanggal: string): string {
  const d = new Date(`${tanggal}T00:00:00`)
  if (Number.isNaN(d.getTime())) return tanggal
  return new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d)
}

export function formatJam(jamMulai: string, jamSelesai: string): string {
  // Potong detik ("13:00:00" -> "13:00") lalu titik sebagai pemisah
  // (design-system §2.2): "13.00–15.00 WIB", bukan "13:00–15:00".
  const pendek = (j: string): string => {
    const [h, m] = j.split(':')
    return h !== undefined && m !== undefined && h !== '' && m !== '' ? `${h}.${m}` : j
  }
  return `${pendek(jamMulai)}–${pendek(jamSelesai)} WIB`
}

/**
 * Status event untuk TAMPILAN (bukan status backend): event yang statusnya
 * masih 'publikasi' ("Dibuka") tapi tanggal + jam_selesainya sudah lewat
 * (WIB) ditampilkan "Selesai" — walkthrough 28 Nov 2026: Workshop
 * 16.00–18.00 dilihat 19.06 masih berlabel "Dibuka". Gating tombol
 * daftar/pendaftaran TIDAK berubah: tetap memakai `event.status` mentah.
 */
export function statusEventTampil(
  ev: Pick<EventItem, 'status' | 'tanggal' | 'jam_selesai'>,
  sekarang: Date = new Date(),
): string {
  if (ev.status !== 'publikasi') return ev.status
  const selesai = new Date(`${ev.tanggal}T${ev.jam_selesai.slice(0, 5)}:00+07:00`)
  if (Number.isNaN(selesai.getTime())) return ev.status
  return sekarang.getTime() > selesai.getTime() ? 'selesai' : ev.status
}

export function formatWaktu(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d)
}

export const EVENT_STATUS_LABEL: Record<string, string> = {
  draft: 'Draf',
  publikasi: 'Dibuka',
  berlangsung: 'Berlangsung',
  selesai: 'Selesai',
  dibatalkan: 'Dibatalkan',
}

export const REGISTRASI_STATUS_LABEL: Record<string, string> = {
  terdaftar: 'Terdaftar',
  waiting_list: 'Daftar tunggu',
  batal: 'Dibatalkan',
  hadir: 'Hadir',
}

/** Normalisasi kode verifikasi: huruf besar, tanpa spasi. Format SUPERPNJ-XXXX-XXXX. */
export function normalizeKodeVerifikasi(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '')
}

export function isKodeVerifikasiFormat(kode: string): boolean {
  return /^SUPERPNJ-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(kode)
}

export function sertifikatEventName(cert: { nama_event_snapshot?: string; nama_event?: string; event_judul?: string }): string {
  return cert.nama_event_snapshot ?? cert.nama_event ?? cert.event_judul ?? 'Event'
}
