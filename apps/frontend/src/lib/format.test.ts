// SuperPNJ — lib/format.test.ts — test unit formatDurasi (bun test).
import { describe, expect, test } from 'bun:test'
import { formatDurasi, tampilKodeLaporan } from './format'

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
