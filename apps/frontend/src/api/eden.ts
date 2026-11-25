// SuperPNJ — api/eden.ts — cabang Eden Treaty (OPT-IN, BELUM AKTIF).
// Status: spike E-07 (panduan §5.1 gate 6) BELUM dijalankan saat file ini
// ditulis — Eden BELUM lolos dan BELUM dipakai. Default frontend memakai
// fetch wrapper di api/client.ts. Aktifkan cabang ini HANYA setelah E-07 lolos:
//   1. Jalankan spike: satu panggilan Eden ke route berskema + satu error
//      ter-parse dengan tipe benar. ATURAN 10 MENIT: 1 error TS/Vite = buang
//      Eden saat itu juga, jangan debug Eden (panduan §4.3).
//   2. Bila lolos, set VITE_USE_EDEN=1 (build-time) — getEdenClient() di bawah
//      mengembalikan treaty; bila tidak, kembalikan null dan pemanggil memakai
//      `api` dari client.ts (signature SAMA, layar tidak berubah).
// Syarat Eden (panduan §4.3): versi elysia di frontend HARUS identik dengan
// backend (2.0.0-rc.4); hindari segmen path bernama seperti HTTP method.
// Catatan: import '@elysia/eden' dilakukan DINAMIS supaya bundle default
// tidak memuat Eden sebelum cabang ini diaktifkan; import type App dihapus
// oleh compiler (type-only) sehingga tidak ada dependensi runtime ke backend.

import { API_URL } from './client'
import type { App } from '../../../backend/src/app'

export const EDEN_ENABLED = import.meta.env.VITE_USE_EDEN === '1'

export type EdenClient = ReturnType<typeof import('@elysia/eden').treaty<App>>

let cached: EdenClient | null = null

/**
 * Kembalikan Eden treaty bila VITE_USE_EDEN=1, bila tidak null.
 * Cookie tetap terkirim (credentials: 'include') — sama seperti fetch wrapper.
 */
export async function getEdenClient(): Promise<EdenClient | null> {
  if (!EDEN_ENABLED) return null
  if (cached) return cached
  const { treaty } = await import('@elysia/eden')
  cached = treaty<App>(API_URL, {
    // Eden Config rc.1: `fetch` (RequestInit default) — BUKAN `$fetch`
    // (properti itu tidak ada di tipe Config rc.1; diperbaiki rekonsiliasi).
    fetch: { credentials: 'include' },
  }) as EdenClient
  return cached
}
