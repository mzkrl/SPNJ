// SuperPNJ — routes/jurusan/data.test.ts — test unit data jurusan (murni).
// Bun test (bawaan Bun — sama seperti routes/academic/helpers.test.ts).
// JANGAN Jest/Vitest.
import { describe, expect, test } from 'bun:test'
import {
  JURUSAN,
  formatJamRange,
  formatTanggalId,
  jurusanBySlug,
  jurusanDetailPath,
} from './data'

describe('JURUSAN (F1–F8)', () => {
  test('tepat 8 jurusan', () => {
    expect(JURUSAN).toHaveLength(8)
  })

  test('slug unik dan nama sesuai direktori layanan F1–F8', () => {
    const slugs = JURUSAN.map((j) => j.slug)
    expect(new Set(slugs).size).toBe(8)
    expect(JURUSAN.map((j) => j.nama)).toEqual([
      'Teknik Sipil',
      'Teknik Mesin',
      'Teknik Elektro',
      'Akuntansi',
      'Administrasi Niaga',
      'Teknik Grafika dan Penerbitan',
      'Teknik Informatika dan Komputer',
      'Pascasarjana',
    ])
  })

  test('kelasId unik dan semuanya UUID valid', () => {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    const ids = JURUSAN.map((j) => j.kelasId)
    expect(new Set(ids).size).toBe(8)
    for (const id of ids) expect(id).toMatch(uuid)
  })

  test('TI memakai kelas TI-1A yang sudah ada di db/seed.sql (bukan duplikat)', () => {
    const ti = jurusanBySlug('teknik-informatika-dan-komputer')
    expect(ti?.kelasId).toBe('55555555-5555-4555-8555-555555555555')
    expect(ti?.kelasNama).toBe('TI-1A')
    // Nilai prodi TI di DB adalah 'Teknik Informatika', bukan nama jurusan.
    expect(ti?.prodi).toBe('Teknik Informatika')
  })

  test('7 jurusan lain memakai UUID prefix b5300000-...01–08 (tanpa 07)', () => {
    const lain = JURUSAN.filter((j) => j.slug !== 'teknik-informatika-dan-komputer')
    expect(lain.map((j) => j.kelasId)).toEqual([
      'b5300000-0000-4000-8000-000000000001',
      'b5300000-0000-4000-8000-000000000002',
      'b5300000-0000-4000-8000-000000000003',
      'b5300000-0000-4000-8000-000000000004',
      'b5300000-0000-4000-8000-000000000005',
      'b5300000-0000-4000-8000-000000000006',
      'b5300000-0000-4000-8000-000000000008',
    ])
  })

  test('setiap jurusan punya situs asli pnj.ac.id', () => {
    for (const j of JURUSAN) expect(j.urlAsli).toMatch(/^https:\/\/[a-z]+\.pnj\.ac\.id\/$/)
  })
})

describe('jurusanBySlug / jurusanDetailPath', () => {
  test('slug dikenal -> jurusan; slug asing -> undefined', () => {
    expect(jurusanBySlug('akuntansi')?.nama).toBe('Akuntansi')
    expect(jurusanBySlug('tidak-ada')).toBeUndefined()
    expect(jurusanBySlug(undefined)).toBeUndefined()
  })

  test('path detail memakai slug apa adanya', () => {
    expect(jurusanDetailPath('teknik-sipil')).toBe('/jurusan/teknik-sipil')
  })
})

describe('formatTanggalId', () => {
  test('tanggal pengumuman 27 Nov 2026', () => {
    expect(formatTanggalId('2026-11-27T09:00:00+07:00')).toBe('Jumat, 27 Nov 2026')
  })

  test('tanggal tak valid dikembalikan apa adanya', () => {
    expect(formatTanggalId('bukan-tanggal')).toBe('bukan-tanggal')
    expect(formatTanggalId('')).toBe('')
  })
})

describe('formatJamRange', () => {
  test('memakai titik, bukan titik dua (design-system §2.2)', () => {
    expect(formatJamRange('08:00', '10:00')).toBe('08.00–10.00')
  })
  test('"HH:MM:SS" tidak menyisakan ":00" (walkthrough 28 Nov D5)', () => {
    expect(formatJamRange('13:00:00', '15:00:00')).toBe('13.00–15.00')
  })
})
