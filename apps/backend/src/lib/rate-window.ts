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
// SEMANTIK (putaran 11, SEDANG-3 — evict-oldest DICABUT):
// - Satu entri per kunci: { count, resetAt }. Bila jendela sudah lewat,
//   hitungan mulai lagi dari 1 dengan resetAt baru.
// - Cap keras RATE_WINDOW_MAX_ENTRIES entri: bila Map penuh dan kunci baru
//   datang, entri yang SUDAH KEDALUWARSA di-evict dulu (mereka tidak lagi
//   melindungi apa pun). Bila TIDAK ADA entri kedaluwarsa dan Map sudah
//   penuh, kunci baru DITOLAK ({ allowed: false, retryAfterSec = sisa
//   jendela terpendek }) — JANGAN pernah meng-evict entri yang jendelanya
//   masih aktif: evict-oldest lama menghapus counter IP/user yang sedang
//   di-limit, sehingga penyerang bisa lolos dari limiter hanya dengan
//   membanjiri kunci-kunci baru. Perilaku lama (putaran 4) yang meng-evict
//   entri terlama tanpa peduli kedaluwarsa sudah diubah; test cap putaran 4
//   diperbarui mengikuti semantik baru ini.
// - Kunci yang sudah mencapai limit -> { allowed: false, retryAfterSec }.

export interface RateWindow {
  count: number
  resetAt: number
}

/**
 * Batas keras entri jendela (temuan putaran 4): tanpa ini Map tumbuh tak
 * terbatas bila banyak kunci berbeda datang (satu entri per IP/user).
 * Saat penuh, HANYA entri kedaluwarsa yang di-evict; entri aktif tidak
 * pernah dihapus demi kunci baru (putaran 11, SEDANG-3).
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
    const w = rateWindows.get(key)
    if (w && now < w.resetAt) {
      if (w.count >= limit) {
        return { allowed: false, retryAfterSec: Math.ceil((w.resetAt - now) / 1000) }
      }
      w.count += 1
      return { allowed: true, retryAfterSec: 0 }
    }
    // Kunci baru ATAU jendela lama sudah lewat: butuh satu slot entri.
    // Evict HANYA entri yang sudah kedaluwarsa — entri aktif yang sedang
    // di-limit tidak boleh dihapus demi kunci baru (SEDANG-3, putaran 11).
    if (w) rateWindows.delete(key) // jendela lama — diganti jendela baru di bawah
    if (rateWindows.size >= RATE_WINDOW_MAX_ENTRIES) {
      for (const [k, entry] of rateWindows) {
        if (now >= entry.resetAt) rateWindows.delete(k)
      }
    }
    if (rateWindows.size >= RATE_WINDOW_MAX_ENTRIES) {
      // Penuh dan tidak ada satu pun entri kedaluwarsa: tolak kunci baru
      // daripada menghapus counter aktif. retryAfterSec = sisa jendela
      // terpendek (paling cepat ada slot kosong lagi), minimal 1 detik.
      let soonest = Number.POSITIVE_INFINITY
      for (const entry of rateWindows.values()) {
        if (entry.resetAt < soonest) soonest = entry.resetAt
      }
      const retryAfterSec =
        soonest === Number.POSITIVE_INFINITY ? 1 : Math.max(1, Math.ceil((soonest - now) / 1000))
      return { allowed: false, retryAfterSec }
    }
    rateWindows.set(key, { count: 1, resetAt: now + windowMs })
    return { allowed: true, retryAfterSec: 0 }
  }

  function rateWindowEntryCount(): number {
    return rateWindows.size
  }

  return { takeFromWindow, rateWindowEntryCount }
}
