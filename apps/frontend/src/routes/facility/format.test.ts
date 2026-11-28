// SuperPNJ — routes/facility/format.test.ts — regresi defect walkthrough
// organik 28 Nov 2026 D5/D8/D10 (jam rusak "13.00:00–15.00:00 WIB") +
// kata dobel "Gedung Gedung Utama" (wave 3).
import { describe, expect, test } from 'bun:test'
import { formatGedung, formatJam, formatRentangJam } from './format'

describe('formatJam — akar defect: TIME Postgres "HH:MM:SS"', () => {
  test('"13:00" -> "13.00"', () => {
    expect(formatJam('13:00')).toBe('13.00')
  })
  test('"13:00:00" -> "13.00" (bukan "13.00:00")', () => {
    expect(formatJam('13:00:00')).toBe('13.00')
    expect(formatJam('08:00:00')).toBe('08.00')
  })
  test('nilai aneh dikembalikan apa adanya', () => {
    expect(formatJam('')).toBe('')
    expect(formatJam('13')).toBe('13')
  })
})

describe('formatRentangJam', () => {
  test('"13:00:00"–"15:00:00" -> "13.00–15.00 WIB"', () => {
    expect(formatRentangJam('13:00:00', '15:00:00')).toBe('13.00–15.00 WIB')
  })
  test('tanpa detik tetap benar', () => {
    expect(formatRentangJam('13:00', '15:00')).toBe('13.00–15.00 WIB')
  })
})

describe('formatGedung — jangan "Gedung Gedung …"', () => {
  test('nilai sudah berawalan "Gedung " tidak digandakan', () => {
    expect(formatGedung('Gedung Utama')).toBe('Gedung Utama')
    expect(formatGedung('Gedung TI')).toBe('Gedung TI')
  })
  test('nilai tanpa prefiks diberi prefiks sekali', () => {
    expect(formatGedung('Utama')).toBe('Gedung Utama')
  })
  test('null/kosong -> kosong', () => {
    expect(formatGedung(null)).toBe('')
    expect(formatGedung('')).toBe('')
  })
})
