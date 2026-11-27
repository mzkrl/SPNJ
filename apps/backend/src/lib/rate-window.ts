// SuperPNJ — lib/rate-window.ts — rate limit jendela in-memory (satu kunci
// = satu jendela hitung + reset, mis. 30/menit per pengguna).
//
// SATU-SATUNYA definisi `takeFromWindow` (putaran 5): sebelumnya diduplikasi
// verbatim di modules/event/attendance.ts dan modules/event/routes.ts
// (implementasi identik, termasuk cap 5000 + evict, Map terpisah per modul).
// Kedua modul kini mengimpor dari sini.
//
// DESAIN: factory `createRateWindow()` — tiap modul punya Map-nya SENDIRI
// (bukan satu Map bersama), supaya perilaku lama tidak berubah: cap 5000
// berlaku PER MODUL, dan kunci presensi tidak berbagi hitungan dengan kunci
// check-in. Yang dideduplikasi adalah KODENYA, bukan state-nya.
//
// SEMANTIK (dipertahankan persis dari duplikasi lama — lihat test cap di
// src/test/round4-fixes.test.ts):
// - Satu entri per kunci: { count, resetAt }. Bila jendela sudah lewat,
//   hitungan mulai lagi dari 1 dengan resetAt baru.
// - Cap keras RATE_WINDOW_MAX_ENTRIES entri: bila Map penuh dan kunci baru
//   datang, entri TERLAMA (urutan sisip Map) di-evict dulu. Bila Map sudah
//   MELEBIHI cap (mis. setelah burst), entri yang sudah kedaluwarsa
//   dibersihkan dulu.
// - Kunci yang sudah mencapai limit -> { allowed: false, retryAfterSec }.

export interface RateWindow {
  count: number
  resetAt: number
}

/**
 * Batas keras entri jendela (temuan putaran 4): tanpa ini Map tumbuh tak
 * terbatas bila banyak kunci berbeda datang (satu entri per IP/user).
 * Saat penuh, entri TERLAMA di-evict dulu (Map menjaga urutan sisip) —
 * kunci lama itu hampir selalu sudah kedaluwarsa.
 */
export const RATE_WINDOW_MAX_ENTRIES = 5000

export interface RateWindowStore {
  /** Ambil 1 slot dari jendela kunci ini (buat jendela bila belum ada / sudah lewat). */
  takeFromWindow: (
    key: string,
    limit: number,
    windowMs: number,
  ) => { allowed: boolean; retryAfterSec: number }
  /** Jumlah entri jendela saat ini — hanya untuk test. */
  rateWindowEntryCount: () => number
}

/** Buat store jendela in-memory yang independen (satu per modul pemakai). */
export function createRateWindow(): RateWindowStore {
  const rateWindows = new Map<string, RateWindow>()

  function takeFromWindow(
    key: string,
    limit: number,
    windowMs: number,
  ): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now()
    if (rateWindows.size > RATE_WINDOW_MAX_ENTRIES) {
      for (const [k, w] of rateWindows) if (now >= w.resetAt) rateWindows.delete(k)
    }
    const w = rateWindows.get(key)
    if (!w || now >= w.resetAt) {
      while (rateWindows.size >= RATE_WINDOW_MAX_ENTRIES) {
        const oldest = rateWindows.keys().next().value
        if (oldest === undefined) break
        rateWindows.delete(oldest)
      }
      rateWindows.set(key, { count: 1, resetAt: now + windowMs })
      return { allowed: true, retryAfterSec: 0 }
    }
    if (w.count >= limit) {
      return { allowed: false, retryAfterSec: Math.ceil((w.resetAt - now) / 1000) }
    }
    w.count += 1
    return { allowed: true, retryAfterSec: 0 }
  }

  function rateWindowEntryCount(): number {
    return rateWindows.size
  }

  return { takeFromWindow, rateWindowEntryCount }
}
