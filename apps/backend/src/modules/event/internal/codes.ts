// SuperPNJ — modules/event/internal/codes.ts — pembangkit kode acak Modul E.
//
// - Token QR / kode manual: 6 karakter dari alfabet 31 huruf+angka TANPA
//   huruf ambigu 0/O/1/I/L (panduan §2i butir 7, Q-T14). Satu string yang
//   sama dipakai untuk QR maupun ketikan manual — keduanya melewati SATU
//   validasi yang sama (panduan §2i butir 2, P0-06).
// - Kode verifikasi sertifikat: `SUPERPNJ-XXXX-XXXX`, acak, bukan urutan
//   (panduan §2i butir 4). Unik dijamin constraint UNIQUE di DB; bila
//   bentrok (sangat kecil kemungkinannya), pemanggil mengulang generate.

import { randomInt } from 'node:crypto'

/** Alfabet tanpa 0/O/1/I/L: 23 huruf + 8 digit = 31 karakter. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

function randomFrom(alphabet: string, length: number): string {
  let out = ''
  for (let i = 0; i < length; i++) out += alphabet[randomInt(alphabet.length)]
  return out
}

/** Token QR / kode manual 6 karakter (dipakai di QR dan diinput manual). */
export function generateQrToken(): string {
  return randomFrom(CODE_ALPHABET, 6)
}

/** Kode verifikasi sertifikat `SUPERPNJ-XXXX-XXXX`. */
export function generateVerificationCode(): string {
  return `SUPERPNJ-${randomFrom(CODE_ALPHABET, 4)}-${randomFrom(CODE_ALPHABET, 4)}`
}

/** Normalisasi kode dari input pengguna (auto-uppercase + trim). */
export function normalizeCode(code: string): string {
  return code.trim().toUpperCase()
}
