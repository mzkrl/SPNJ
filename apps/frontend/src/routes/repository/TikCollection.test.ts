// SuperPNJ — routes/repository/TikCollection.test.ts — test fungsi murni
// koleksi Repository TIK (D4). Bun test (bawaan Bun) — JANGAN
// Jest/Vitest/Mocha. Render komponen dicatat sebagai verifikasi e2e
// (route /repository/tik).
import { describe, expect, test } from 'bun:test'
import {
  filterKaryaTik,
  JENIS_KOLEKSI_TIK,
  TIK_COLLECTION_PATH,
  TIK_PRODI,
} from './TikCollection'
import type { KaryaIlmiah } from './types'

function karya(over: Partial<KaryaIlmiah>): KaryaIlmiah {
  return {
    id: 'b5400000-0000-4000-8000-000000000001',
    judul: 'Laporan PKL di PT Telkom Indonesia',
    penulis_id: '22222222-2222-4222-8222-222222222222',
    penulis_nama: 'Demo Mahasiswa',
    pembimbing_id: '33333333-3333-4333-8333-333333333333',
    pembimbing_nama: 'Demo Dosen',
    prodi: TIK_PRODI,
    tahun: 2025,
    jenis: 'laporan_pkl',
    abstrak: 'Laporan PKL.',
    kata_kunci: 'pkl',
    file_nama: null,
    ada_file: false,
    status: 'dipublikasikan',
    unduhan: 0,
    created_at: '2026-11-28T00:00:00.000Z',
    updated_at: '2026-11-28T00:00:00.000Z',
    ...over,
  }
}

describe('konstanta koleksi TIK', () => {
  test('prodi = string kanonik prodi TI, path /repository/tik', () => {
    expect(TIK_PRODI).toBe('Teknik Informatika')
    expect(TIK_COLLECTION_PATH).toBe('/repository/tik')
    expect(JENIS_KOLEKSI_TIK).toEqual(['laporan_pkl', 'laporan'])
  })
})

describe('filterKaryaTik', () => {
  test('lolos: prodi TIK + laporan_pkl dan laporan', () => {
    const items = [
      karya({ id: 'b5400000-0000-4000-8000-000000000001', jenis: 'laporan_pkl' }),
      karya({ id: 'b5400000-0000-4000-8000-000000000004', jenis: 'laporan' }),
    ]
    expect(filterKaryaTik(items).map((k) => k.id)).toEqual([
      'b5400000-0000-4000-8000-000000000001',
      'b5400000-0000-4000-8000-000000000004',
    ])
  })

  test('gugur: jenis lain (skripsi/tugas_akhir/jurnal) walau prodi TIK', () => {
    const items = [
      karya({ id: 'x1', jenis: 'skripsi' }),
      karya({ id: 'x2', jenis: 'tugas_akhir' }),
      karya({ id: 'x3', jenis: 'jurnal' }),
    ]
    expect(filterKaryaTik(items)).toEqual([])
  })

  test('lolos: karya lama laporan_pkl Telkom FTTH prodi Teknik Informatika kini TERMASUK koleksi', () => {
    // Wiring Fase 1 §17: prodi kanonik TI adalah 'Teknik Informatika' —
    // karya lama a3000000-...-0004 (prodi singkat) kini masuk koleksi;
    // yang gugur hanya prodi lain (mis. Teknik Elektro).
    const items = [
      karya({ id: 'a3000000-0000-4000-8000-000000000004', prodi: 'Teknik Informatika', jenis: 'laporan_pkl' }),
      karya({ id: 'a3000000-0000-4000-8000-000000000002', prodi: 'Teknik Elektro', jenis: 'skripsi' }),
    ]
    expect(filterKaryaTik(items).map((k) => k.id)).toEqual([
      'a3000000-0000-4000-8000-000000000004',
    ])
  })

  test('daftar kosong tetap kosong', () => {
    expect(filterKaryaTik([])).toEqual([])
  })
})
