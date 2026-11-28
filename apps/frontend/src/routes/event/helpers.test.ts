// SuperPNJ — routes/event/helpers.test.ts — regresi walkthrough organik
// 28 Nov 2026: formatJam bertitik + event "Dibuka" yang jam selesainya sudah
// lewat tampil "Selesai" (display only).
import { describe, expect, test } from 'bun:test'
import { formatJam, statusEventTampil } from './helpers'

describe('formatJam', () => {
  test('"13:00"–"15:00" -> "13.00–15.00 WIB" (titik, design-system §2.2)', () => {
    expect(formatJam('13:00', '15:00')).toBe('13.00–15.00 WIB')
  })
  test('"13:00:00" tidak menyisakan detik', () => {
    expect(formatJam('13:00:00', '15:00:00')).toBe('13.00–15.00 WIB')
  })
})

describe('statusEventTampil', () => {
  // Sabtu 28 Nov 2026 19.06 WIB = 12.06 UTC; Workshop 16.00–18.00 WIB.
  const NOW = new Date('2026-11-28T12:06:00.000Z')
  test('publikasi + selesai 18.00 dilihat 19.06 -> selesai', () => {
    expect(statusEventTampil({ status: 'publikasi', tanggal: '2026-11-28', jam_selesai: '18:00' }, NOW)).toBe('selesai')
  })
  test('publikasi + jam selesai berdetik tetap terhitung', () => {
    expect(statusEventTampil({ status: 'publikasi', tanggal: '2026-11-28', jam_selesai: '18:00:00' }, NOW)).toBe('selesai')
  })
  test('publikasi + belum selesai -> tetap publikasi', () => {
    expect(statusEventTampil({ status: 'publikasi', tanggal: '2026-11-28', jam_selesai: '20:00' }, NOW)).toBe('publikasi')
  })
  test('status lain tidak diubah', () => {
    expect(statusEventTampil({ status: 'draft', tanggal: '2026-11-28', jam_selesai: '18:00' }, NOW)).toBe('draft')
    expect(statusEventTampil({ status: 'selesai', tanggal: '2026-11-28', jam_selesai: '18:00' }, NOW)).toBe('selesai')
  })
})
