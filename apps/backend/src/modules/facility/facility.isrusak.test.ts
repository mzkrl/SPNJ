// SuperPNJ — Modul B Fasilitas — unit test isRusak (service.ts).
// Regresi temuan fixer wave 1 (walkthrough 28 Nov 2026): `isRusak` lama
// memakai substring match sehingga "Baik, tidak ada kerusakan." terdeteksi
// rusak (kata "kerusakan" mengandung "rusak") dan pengembalian mengunci
// fasilitas ke maintenance. Kini dicocokkan sebagai kata utuh.
// Murni unit test (tanpa DB): hanya mengimpor `isRusak` dari service.ts.

import { describe, expect, test } from 'bun:test'
import { isRusak } from './service'

describe('isRusak — kata utuh, bukan substring', () => {
  test.each([
    ['Kursi rusak', true],
    ['Kaki meja RUSAK parah', true],
    ['rusak.', true],
    ['Layar proyektor pecah', true],
    ['Remote hilang', true],
    ['Cat dinding cacat', true],
  ])('rusak: %p -> true', (kondisi, expected) => {
    expect(isRusak(kondisi)).toBe(expected)
  })

  test.each([
    // Kasus pelapor: frasa negasi "tidak ada kerusakan" BUKAN rusak.
    ['Baik, tidak ada kerusakan.', false],
    ['Baik.', false],
    ['Kondisi baik, tidak ada kerusakan sama sekali.', false],
    ['Kerusakan tidak ada', false],
    // "kerusakan" sebagai kata benda saja bukan kata kunci eksplisit
    // (lihat komentar isRusak): kondisi rusak harus dinyatakan eksplisit.
    ['Ada kerusakan pada kursi', false],
    ['Bersih dan terawat', false],
    ['', false],
  ])('bukan rusak: %p -> false', (kondisi, expected) => {
    expect(isRusak(kondisi)).toBe(expected)
  })
})
