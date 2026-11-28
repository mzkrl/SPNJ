// SuperPNJ — routes/academia/pickers.test.ts — test helper murni picker
// Academia (bun test). TIDAK ada testing-library/jsdom di repo ini, jadi
// yang diuji adalah helper yang diekspor Nilai/Presensi/Edom.tsx —
// logika yang sama yang dipakai <select> di halaman:
//   - opsiSemester: daftar semester unik, terbaru dulu, nilai form tetap
//     dipertahankan bila belum ada di data.
//   - labelMahasiswa / labelDosen / labelSesi: label picker membawa nama
//     + NIM/NIDN/tanggal/jam — TANPA UUID mentah.
//   - sesiHariIni / tanggalHariIniWib: check-in mahasiswa hanya sesi hari ini.
//   - namaDosenTampil: dosen melihat NAMANYA di form agregat EDOM, bukan
//     UUID id sesi login (defect verifikasi ulang 28 Nov 2026).
// Render <select> sungguhan di browser tetap perlu verifikasi manual/e2e
// (Chromium tidak terinstal; pemasangannya dilarang keputusan user 26 Nov 2026).

import { describe, expect, test } from 'bun:test'
import { labelMahasiswa, opsiSemester } from './Nilai'
import {
  formatTanggalSesi,
  labelMahasiswaPresensi,
  labelSesi,
  sesiHariIni,
  tanggalHariIniWib,
} from './Presensi'
import { labelDosen, namaDosenTampil } from './Edom'
import type { DosenLookup, MahasiswaLookup, SesiLookup } from './types'

const MHS_DEMO: MahasiswaLookup = {
  id: '22222222-2222-4222-8222-222222222222',
  nama: 'Demo Mahasiswa',
  nim: '23010001',
  kelas_id: '55555555-5555-4555-8555-555555555555',
  kelas_nama: 'TI-1A',
  prodi: 'Teknik Informatika',
}

const DOSEN_DEMO: DosenLookup = {
  id: '33333333-3333-4333-8333-333333333333',
  nama: 'Demo Dosen',
  nidn: '0001018001',
  prodi: 'Teknik Informatika',
}

const SESI_30_NOV: SesiLookup = {
  id: '13131313-1313-4131-8131-131313131313',
  tanggal: '2026-11-30',
  jam_mulai: '08:00',
  jam_selesai: '10:00',
  mata_kuliah_id: '88888888-8888-4888-8888-888888888888',
  mata_kuliah_kode: 'TI101',
  mata_kuliah_nama: 'Pemrograman Web',
  kelas_id: '55555555-5555-4555-8555-555555555555',
  kelas_nama: 'TI-1A',
  dosen_nama: 'Demo Dosen',
  status: 'aktif',
}

describe('opsiSemester', () => {
  test('unik + terbaru dulu (genap sebelum ganjil di tahun ajaran yang sama)', () => {
    expect(
      opsiSemester([
        '2025/2026-genap',
        '2026/2027-ganjil',
        '2024/2025-ganjil',
        '2025/2026-genap',
        '2026/2027-genap',
      ]),
    ).toEqual(['2026/2027-genap', '2026/2027-ganjil', '2025/2026-genap', '2024/2025-ganjil'])
  })

  test('nilai form saat ini dipertahankan bila belum ada di data', () => {
    expect(opsiSemester(['2026/2027-ganjil'], '2025/2026-genap')).toEqual([
      '2026/2027-ganjil',
      '2025/2026-genap',
    ])
  })

  test('daftar kosong + tanpa nilai saat ini -> []', () => {
    expect(opsiSemester([])).toEqual([])
  })
})

describe('label picker — tanpa UUID mentah', () => {
  test('labelMahasiswa: "Demo Mahasiswa — NIM 23010001"', () => {
    expect(labelMahasiswa(MHS_DEMO)).toBe('Demo Mahasiswa — NIM 23010001')
    expect(labelMahasiswa(MHS_DEMO)).not.toContain('22222222')
  })

  test('labelMahasiswaPresensi sama dengan labelMahasiswa', () => {
    expect(labelMahasiswaPresensi(MHS_DEMO)).toBe(labelMahasiswa(MHS_DEMO))
  })

  test('labelDosen: "Demo Dosen — NIDN 0001018001"', () => {
    expect(labelDosen(DOSEN_DEMO)).toBe('Demo Dosen — NIDN 0001018001')
    expect(labelDosen(DOSEN_DEMO)).not.toContain('33333333')
  })

  test('formatTanggalSesi: 2026-11-30 -> Senin, 30 Nov 2026', () => {
    expect(formatTanggalSesi('2026-11-30')).toBe('Senin, 30 Nov 2026')
    expect(formatTanggalSesi('2026-12-07')).toBe('Senin, 7 Des 2026')
  })

  test('labelSesi: matkul + tanggal + jam + kelas, tanpa UUID sesi', () => {
    const label = labelSesi(SESI_30_NOV)
    expect(label).toBe('Pemrograman Web — Senin, 30 Nov 2026, 08.00–10.00 (TI-1A)')
    expect(label).not.toContain('13131313')
  })
})

describe('sesi hari ini (check-in mahasiswa)', () => {
  test('sesiHariIni hanya mengembalikan sesi yang tanggalnya hari ini', () => {
    const lain: SesiLookup = { ...SESI_30_NOV, id: '14141414-1414-4141-8141-141414141414', tanggal: '2026-12-07' }
    expect(sesiHariIni([SESI_30_NOV, lain], '2026-11-30')).toEqual([SESI_30_NOV])
    expect(sesiHariIni([SESI_30_NOV, lain], '2026-12-01')).toEqual([])
  })

  test('tanggalHariIniWib memakai zona Asia/Jakarta, bukan UTC', () => {
    // 12.00 UTC = 19.00 WIB tanggal yang sama; 18.30 UTC = 01.30 WIB besok.
    expect(tanggalHariIniWib(new Date('2026-11-28T12:00:00.000Z'))).toBe('2026-11-28')
    expect(tanggalHariIniWib(new Date('2026-11-28T18:30:00.000Z'))).toBe('2026-11-29')
  })
})

describe('namaDosenTampil (EDOM agregat)', () => {
  test('dosen melihat namanya, bukan UUID id sesi login', () => {
    const tampil = namaDosenTampil({
      id: '33333333-3333-4333-8333-333333333333',
      nama: 'Demo Dosen',
      email: 'dosen@demo.pnj.ac.id',
      role_aktif: 'dosen',
      peran_dimiliki: ['dosen'],
    })
    expect(tampil).toBe('Demo Dosen')
    expect(tampil).not.toContain('33333333')
  })

  test('tanpa sesi login -> string kosong (bukan "null"/UUID)', () => {
    expect(namaDosenTampil(null)).toBe('')
  })
})
