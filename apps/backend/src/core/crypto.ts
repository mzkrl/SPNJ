// SuperPNJ — src/core/crypto.ts — helper kriptografi kecil (dipakai core/auth).
// - sha256Hex: hash token session sebelum disimpan (DB hanya menyimpan hash,
//   token mentah tidak pernah tersimpan — bila DB bocor, token tidak bisa dipakai).
// - randomSessionToken: token acak 128-bit (UUID v4, crypto bawaan Bun).
// - constantTimeEqual: perbandingan hash key (dipakai seed-reset; di sini
//   diekspor supaya satu pola constant-time di seluruh backend).
// JANGAN taruh secret di file ini — hanya fungsi.

import { timingSafeEqual } from 'node:crypto'

/** SHA-256 hex (64 karakter) dari string UTF-8. */
export function sha256Hex(s: string): string {
  return new Bun.CryptoHasher('sha256').update(s).digest('hex')
}

/** Token session acak — 122 bit entropi (UUID v4). */
export function randomSessionToken(): string {
  return crypto.randomUUID()
}

/** Perbandingan constant-time dua Buffer dengan panjang sama. */
export function constantTimeEqual(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}
