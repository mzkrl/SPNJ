// SuperPNJ — components/qr/manualCode.ts — kode manual presensi (panduan §2i butir 7, §2l D-12).
// Kode manual: 6 karakter alfanumerik TANPA huruf ambigu (0/O/1/I/L).
// - Normalisasi: uppercase + buang spasi/tanda hubung (bukan diam-diam memetakan
//   huruf ambigu — tidak ada pemetaan yang aman, karena 0 dan O SAMA-SAMA ambigu).
// - Huruf ambigu DITOLAK dengan pesan yang menyebut hurufnya (bukan "gagal" samar).
// - Grace period 20–30 detik (default 25 dtk, panduan §2l D-12): kode sebelumnya
//   masih diterima server selama jendela ini bila QR berputar (anti-proxy).

/** Alfabet kode manual: A–Z tanpa I/L/O + 2–9 (tanpa 0/1). 31 karakter. */
export const MANUAL_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

/** Huruf/angka ambigu yang TIDAK PERNAH muncul di kode valid — dan ditolak di input. */
export const AMBIGUOUS_CHARS = ['0', 'O', '1', 'I', 'L'] as const

export const MANUAL_CODE_LENGTH = 6

/** Grace period default untuk kode sebelumnya bila QR berputar (detik). */
export const GRACE_PERIOD_SECONDS = 25

/**
 * Normalisasi input pengguna: huruf besar + buang spasi dan tanda hubung.
 * TIDAK memetakan huruf ambigu (0/O/1/I/L) — pemetaan itu menebak-nebak.
 */
export function normalizeManualCode(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]+/g, '')
}

/** Huruf ambigu apa saja yang ada di `raw` (setelah uppercase), urut kemunculan. */
export function findAmbiguousChars(raw: string): string[] {
  const seen: string[] = []
  for (const ch of raw.toUpperCase()) {
    if ((AMBIGUOUS_CHARS as readonly string[]).includes(ch) && !seen.includes(ch)) seen.push(ch)
  }
  return seen
}

export type ManualCodeValidation =
  | { valid: true; code: string }
  | { valid: false; reason: 'too_short' | 'too_long' | 'ambiguous' | 'invalid_char'; detail: string }

/**
 * Validasi kode manual. Mengembalikan kode ternormalisasi bila valid,
 * atau alasan yang spesifik bila tidak (dipakai untuk pesan error di UI).
 */
export function validateManualCode(raw: string): ManualCodeValidation {
  const code = normalizeManualCode(raw)
  const ambiguous = findAmbiguousChars(code)
  if (ambiguous.length > 0) {
    return {
      valid: false,
      reason: 'ambiguous',
      detail: `Huruf ${ambiguous.join(', ')} tidak dipakai di kode presensi — periksa kembali kode di layar panitia.`,
    }
  }
  if (code.length < MANUAL_CODE_LENGTH) {
    return { valid: false, reason: 'too_short', detail: `Kode harus ${MANUAL_CODE_LENGTH} karakter (baru ${code.length}).` }
  }
  if (code.length > MANUAL_CODE_LENGTH) {
    return { valid: false, reason: 'too_long', detail: `Kode harus ${MANUAL_CODE_LENGTH} karakter (kelebihan ${code.length - MANUAL_CODE_LENGTH}).` }
  }
  for (const ch of code) {
    if (!MANUAL_CODE_ALPHABET.includes(ch)) {
      return { valid: false, reason: 'invalid_char', detail: `Karakter “${ch}” tidak ada di kode presensi.` }
    }
  }
  return { valid: true, code }
}

export function isValidManualCode(raw: string): boolean {
  return validateManualCode(raw).valid
}

/**
 * Apakah kode sebelumnya masih dalam grace period (QR berputar)?
 * `graceUntilMs` = epoch-ms saat jendela berakhir (dibuat server/panitia:
 * waktu pergantian QR + 20–30 detik). `nowMs` bisa di-inject untuk test.
 */
export function isWithinGracePeriod(graceUntilMs: number, nowMs: number = Date.now()): boolean {
  return nowMs < graceUntilMs
}

/** Hitung akhir grace period dari waktu pergantian QR (epoch-ms). */
export function gracePeriodEnd(rotatedAtMs: number, graceSeconds: number = GRACE_PERIOD_SECONDS): number {
  return rotatedAtMs + graceSeconds * 1000
}
