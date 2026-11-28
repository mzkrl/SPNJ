// SuperPNJ — lib/format.test.ts — test unit formatDurasi (bun test).
import { describe, expect, test } from 'bun:test'
import { formatDurasi, formatJam, formatJumlahOrang, formatRentangJam, formatTanggalWaktu, tampilKodeLaporan } from './format'

describe('formatDurasi', () => {
  test('di bawah 1 menit → detik', () => {
    expect(formatDurasi(0)).toBe('0 detik')
    expect(formatDurasi(45)).toBe('45 detik')
    expect(formatDurasi(59)).toBe('59 detik')
  })

  test('di bawah 1 jam → menit', () => {
    expect(formatDurasi(60)).toBe('1 menit')
    expect(formatDurasi(90)).toBe('1 menit')
    expect(formatDurasi(3599)).toBe('59 menit')
  })

  test('di bawah 1 hari → jam + menit', () => {
    expect(formatDurasi(3600)).toBe('1 jam')
    expect(formatDurasi(5400)).toBe('1 jam 30 menit')
    expect(formatDurasi(86399)).toBe('23 jam 59 menit')
  })

  test('1 hari ke atas → hari + jam', () => {
    expect(formatDurasi(86400)).toBe('1 hari')
    expect(formatDurasi(259200)).toBe('3 hari')
    expect(formatDurasi(90000)).toBe('1 hari 1 jam')
  })

  test('negatif / pecahan dibulatkan ke bawah 0', () => {
    expect(formatDurasi(-5)).toBe('0 detik')
    expect(formatDurasi(59.6)).toBe('1 menit')
  })
})

describe('tampilKodeLaporan', () => {
  test('prefiks req_ dihapus, sisa kode utuh', () => {
    expect(tampilKodeLaporan('req_abc123')).toBe('abc123')
    expect(tampilKodeLaporan('req_9f2c4a7e1b')).toBe('9f2c4a7e1b')
  })

  test('tanpa prefiks req_ dikembalikan apa adanya', () => {
    expect(tampilKodeLaporan('abc123')).toBe('abc123')
    expect(tampilKodeLaporan('')).toBe('')
  })
})

describe('formatTanggalWaktu — tanpa detik (walkthrough 28 Nov D20)', () => {
  test('ISO dengan detik -> "28 Nov 2026, 08.51 WIB" (WIB, tanpa detik)', () => {
    expect(formatTanggalWaktu('2026-11-28T01:51:55.145Z')).toBe('28 Nov 2026, 08.51 WIB')
  })
  test('deadline lab "15/12/2026, 23.59.00" -> tanpa detik', () => {
    expect(formatTanggalWaktu('2026-12-15T23:59:00+07:00')).toBe('15 Des 2026, 23.59 WIB')
  })
  test('kosong -> "—"; tak valid -> "Tanggal tidak valid"', () => {
    expect(formatTanggalWaktu(null)).toBe('—')
    expect(formatTanggalWaktu(undefined)).toBe('—')
    expect(formatTanggalWaktu('bukan-tanggal')).toBe('Tanggal tidak valid')
  })
})

describe('formatJam / formatRentangJam — spasi sebelum WIB (verifikasi ulang walkthrough 28 Nov 2026 #16)', () => {
  test('"13:00:00" (TIME Postgres) -> "13.00", bukan "13.00:00"', () => {
    expect(formatJam('13:00:00')).toBe('13.00')
    expect(formatJam('13:00')).toBe('13.00')
    expect(formatJam('08:30')).toBe('08.30')
  })

  test('rentang SELALU "HH.MM–HH.MM WIB" — spasi sebelum WIB ada di dalam string', () => {
    expect(formatRentangJam('13:00', '15:00')).toBe('13.00–15.00 WIB')
    expect(formatRentangJam('13:00:00', '15:00:00')).toBe('13.00–15.00 WIB')
    expect(formatRentangJam('08:00', '10:00')).toBe('08.00–10.00 WIB')
    // Regresi harfiah temuan verifikasi: "08.00–10.00WIB" tanpa spasi.
    expect(formatRentangJam('08:00', '10:00')).not.toContain('00WIB')
  })
})

describe('formatJumlahOrang — spasi sebelum satuan (verifikasi ulang walkthrough 28 Nov 2026 #16)', () => {
  test('1 -> "1 orang", bukan "1orang"', () => {
    expect(formatJumlahOrang(1)).toBe('1 orang')
    expect(formatJumlahOrang(5)).toBe('5 orang')
    expect(formatJumlahOrang(25)).toBe('25 orang')
  })
})
