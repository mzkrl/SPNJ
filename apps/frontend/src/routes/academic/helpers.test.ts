// SuperPNJ — routes/academic/helpers.test.ts — test unit fungsi murni.
// Bun test (bawaan Bun — sama seperti src/api/client.test.ts). JANGAN Jest/Vitest.
import { describe, expect, test } from 'bun:test'
import {
  dateForHari,
  formatJamRange,
  formatTanggalId,
  hariForDate,
  labelPekan,
  mondayOf,
  readErrorExtras,
  toISODate,
  weekLabel,
} from './helpers'

describe('formatJamRange', () => {
  test('memakai titik, bukan titik dua (design-system §2.2)', () => {
    expect(formatJamRange('10:00', '12:00')).toBe('10.00–12.00 WIB')
  })
  test('"HH:MM:SS" dari TIME Postgres tidak menyisakan ":00" (walkthrough 28 Nov D5)', () => {
    expect(formatJamRange('13:00:00', '15:00:00')).toBe('13.00–15.00 WIB')
  })
})

describe('formatTanggalId', () => {
  test('tanggal Bahasa Indonesia', () => {
    expect(formatTanggalId('2026-11-26')).toBe('Kamis, 26 Nov 2026')
  })
  test('tanggal tak valid dikembalikan apa adanya', () => {
    expect(formatTanggalId('bukan-tanggal')).toBe('bukan-tanggal')
  })
})

describe('mondayOf / dateForHari / hariForDate', () => {
  test('Senin awal minggu dari Kamis 26 Nov 2026', () => {
    expect(toISODate(mondayOf(new Date(2026, 10, 26)))).toBe('2026-11-23')
  })
  test('Senin awal minggu dari Minggu 29 Nov 2026 tetap Senin minggu itu', () => {
    expect(toISODate(mondayOf(new Date(2026, 10, 29)))).toBe('2026-11-23')
  })
  test('dateForHari: Rabu minggu 23 Nov 2026 = 25 Nov', () => {
    expect(dateForHari(mondayOf(new Date(2026, 10, 26)), 'Rabu')).toBe('2026-11-25')
  })
  test('hariForDate: 2026-11-27 = Jumat; Minggu -> null', () => {
    expect(hariForDate('2026-11-27')).toBe('Jumat')
    expect(hariForDate('2026-11-29')).toBeNull()
  })
})

describe('weekLabel', () => {
  test('23–28 Nov 2026', () => {
    expect(weekLabel(mondayOf(new Date(2026, 10, 26)))).toBe('23–28 Nov 2026')
  })
})

describe('readErrorExtras', () => {
  test('membaca details/alternatives bila wrapper nanti membawanya', () => {
    const err = {
      details: [{ field: 'jam_mulai', issue: 'overlap' }],
      alternatives: [{ tanggal: '2026-11-26', jam_mulai: '13:00', jam_selesai: '15:00' }],
    }
    const out = readErrorExtras(err)
    expect(out.details?.[0].field).toBe('jam_mulai')
    expect(out.alternatives?.[0].tanggal).toBe('2026-11-26')
  })
  test('ApiError hari ini (tanpa details/alternatives) -> undefined', () => {
    expect(readErrorExtras(new Error('x'))).toEqual({})
  })
})

describe('labelPekan', () => {
  test('enum pekan -> label Indonesia (walkthrough 28 Nov 2026 D6)', () => {
    expect(labelPekan('setiap_minggu')).toBe('Setiap minggu')
    expect(labelPekan('ganjil')).toBe('Minggu ganjil')
    expect(labelPekan('genap')).toBe('Minggu genap')
  })
  test('kosong -> "—", tak dikenal dikembalikan apa adanya', () => {
    expect(labelPekan(null)).toBe('—')
    expect(labelPekan(undefined)).toBe('—')
    expect(labelPekan('')).toBe('—')
    expect(labelPekan('lain')).toBe('lain')
  })
})
