// SuperPNJ — core/db.ts — SHIM kompatibilitas (Sprint 0).
// Implementasi kanonik pindah ke ../db/client.ts (panduan §1.1: src/db/ adalah
// rumah client + schema) supaya hanya ada SATU pool postgres.js (maks. 5
// koneksi, D-8). File ini hanya me-re-export agar import lama
// (`from './db'` di core/auth.ts, core/rate-limit.ts, core/reservations.ts,
// core/health.ts, core/seed.ts) tetap jalan tanpa diubah.
// JANGAN membuat pool kedua di sini — dua pool = sampai 10 koneksi di VPS
// yang swap-nya sudah tertekan.

export { getDb, getSql, pingDb, withAdvisoryLock } from '../db/client'
export type { Db, Sql } from '../db/client'

/**
 * Escape karakter wildcard LIKE (`\`, `%`, `_`) dari input user sebelum
 * nilai itu dibungkus `%...%` menjadi pola LIKE/ILIKE. Postgres memakai
 * backslash sebagai escape default LIKE, jadi pola hasil escape ini aman
 * dipakai tanpa klausa ESCAPE eksplisit. Tanpa ini, `%`/`_` dari input
 * user bertindak sebagai wildcard (pencarian terlalu longgar).
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/([\\%_])/g, '\\$1')
}
