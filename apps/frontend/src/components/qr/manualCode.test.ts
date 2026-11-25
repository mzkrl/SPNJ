// SuperPNJ — components/qr/manualCode.test.ts — bun test (bukan Jest/Vitest).
// Menguji: normalisasi, penolakan huruf ambigu, panjang, grace period.
import { describe, expect, test } from 'bun:test'
import {
  findAmbiguousChars,
  gracePeriodEnd,
  GRACE_PERIOD_SECONDS,
  isValidManualCode,
  isWithinGracePeriod,
  MANUAL_CODE_ALPHABET,
  normalizeManualCode,
  validateManualCode,
} from './manualCode'

describe('normalizeManualCode', () => {
  test('uppercase + buang spasi dan tanda hubung', () => {
    expect(normalizeManualCode('k7m-4p9')).toBe('K7M4P9')
    expect(normalizeManualCode('  k7m4p9  ')).toBe('K7M4P9')
  })
  test('TIDAK memetakan huruf ambigu secara diam-diam', () => {
    expect(normalizeManualCode('k0m4p9')).toBe('K0M4P9')
    expect(normalizeManualCode('k1m4p9')).toBe('K1M4P9')
  })
})

describe('alfabet kode manual', () => {
  test('tidak mengandung 0/O/1/I/L', () => {
    for (const ch of ['0', 'O', '1', 'I', 'L']) {
      expect(MANUAL_CODE_ALPHABET.includes(ch)).toBe(false)
    }
    expect(MANUAL_CODE_ALPHABET).toContain('K7M4P9'.slice(0, 1))
  })
})

describe('findAmbiguousChars', () => {
  test('menemukan huruf ambigu tanpa duplikat', () => {
    expect(findAmbiguousChars('k0o1il')).toEqual(['0', 'O', '1', 'I', 'L'])
    expect(findAmbiguousChars('k7m4p9')).toEqual([])
  })
})

describe('validateManualCode', () => {
  test('kode valid 6 karakter diterima', () => {
    expect(validateManualCode('k7m4p9')).toEqual({ valid: true, code: 'K7M4P9' })
    expect(isValidManualCode('K7M4P9')).toBe(true)
  })
  test('huruf ambigu DITOLAK dengan alasan ambiguous', () => {
    for (const bad of ['K0M4P9', 'KOM4P9', 'K1M4P9', 'KIM4P9', 'KLM4P9']) {
      const r = validateManualCode(bad)
      expect(r.valid).toBe(false)
      if (!r.valid) expect(r.reason).toBe('ambiguous')
      expect(isValidManualCode(bad)).toBe(false)
    }
  })
  test('terlalu pendek / panjang ditolak dengan alasan yang jelas', () => {
    expect(validateManualCode('K7M4')).toMatchObject({ valid: false, reason: 'too_short' })
    expect(validateManualCode('K7M4P9X')).toMatchObject({ valid: false, reason: 'too_long' })
  })
  test('karakter di luar alfabet ditolak', () => {
    expect(validateManualCode('K7M4P!')).toMatchObject({ valid: false, reason: 'invalid_char' })
  })
})

describe('grace period (QR berputar)', () => {
  test('default 20–30 detik', () => {
    expect(GRACE_PERIOD_SECONDS).toBeGreaterThanOrEqual(20)
    expect(GRACE_PERIOD_SECONDS).toBeLessThanOrEqual(30)
  })
  test('kode lama masih dalam grace period, lalu habis', () => {
    const rotatedAt = 1_000_000
    const end = gracePeriodEnd(rotatedAt)
    expect(isWithinGracePeriod(end, rotatedAt + 10_000)).toBe(true)
    expect(isWithinGracePeriod(end, rotatedAt + 24_999)).toBe(true)
    expect(isWithinGracePeriod(end, end)).toBe(false)
    expect(isWithinGracePeriod(end, end + 1_000)).toBe(false)
  })
})
