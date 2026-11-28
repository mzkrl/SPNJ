// SuperPNJ — routes/elearning/Lab.test.tsx — test kontrol grading lab
// (bun test). Defect verifikasi ulang 28 Nov 2026 (dosen): Lab 1 tidak
// menampilkan kontrol grading apa pun untuk submission yang SUDAH dinilai
// (nilai 85) — dan tidak bisa dites apakah kontrol muncul untuk submission
// BELUM dinilai (tidak ada yang belum dinilai).
//
// HASIL PENYELIDIKAN (putaran perbaikan 2, item 5): kontrol grading
// (FormNilai: input skor 0–100 + tombol "Simpan nilai") MEMANG hanya
// dirender untuk pengumpulan berstatus 'dikumpulkan' — lihat
// kontrolGradingPengumpulan() di Lab.tsx. Yang sudah dinilai sengaja
// tidak bisa dinilai ulang: PATCH /pengumpulan/:id/nilai menolak
// penilaian kedua dengan 422 (diuji backend: elearning.test.ts,
// 'kontrol grading: list dosen menampilkan pengumpulan BELUM dinilai;
// PATCH menyimpan nilai 85' + 'nilai kedua -> 422').
// Jadi tidak ada kontrol yang dibangun ulang di sini — yang diuji adalah
// kedua sisi sambungan alur yang sudah ada:
//   1. kontrolGradingPengumpulan: 'dikumpulkan' -> form-nilai,
//      'dinilai' -> sudah-dinilai.
//   2. FormNilai me-render input "Nilai (0–100)" + tombol "Simpan nilai"
//      (renderToString — tanpa DOM pun jalan, pola ApiKeys.test.tsx),
//      dan terisi nilai yang sudah ada bila dibuka lagi (value="85").
// Klik "Simpan nilai" -> PATCH di browser nyata tetap perlu verifikasi
// manual/e2e (Chromium tidak terinstal; pemasangannya dilarang keputusan
// user 26 Nov 2026).

import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { createElement } from 'react'
import { FormNilai, kontrolGradingPengumpulan } from './Lab'
import type { PengumpulanLab } from './types'

function pengumpulan(overrides: Partial<PengumpulanLab> = {}): PengumpulanLab {
  return {
    id: 'p1',
    lab_id: 'lab1',
    mahasiswa_id: '22222222-2222-4222-8222-222222222222',
    mahasiswa_nama: 'Demo Mahasiswa',
    kode: 'print("halo")',
    status: 'dikumpulkan',
    nilai: null,
    komentar_dosen: null,
    dinilai_oleh: null,
    created_at: '2026-11-28T10:00:00.000Z',
    updated_at: '2026-11-28T10:00:00.000Z',
    ...overrides,
  }
}

describe('kontrolGradingPengumpulan', () => {
  test('pengumpulan BELUM dinilai -> form-nilai (kontrol grading tampil)', () => {
    expect(kontrolGradingPengumpulan(pengumpulan({ status: 'dikumpulkan', nilai: null }))).toBe(
      'form-nilai',
    )
  })

  test('pengumpulan SUDAH dinilai -> sudah-dinilai (kontrol TIDAK tampil, by design)', () => {
    expect(kontrolGradingPengumpulan(pengumpulan({ status: 'dinilai', nilai: 85 }))).toBe(
      'sudah-dinilai',
    )
  })
})

describe('FormNilai — render (SSR)', () => {
  test('pengumpulan belum dinilai: input "Nilai (0–100)" + tombol "Simpan nilai" tampil', () => {
    const html = renderToString(
      createElement(FormNilai, { pengumpulan: pengumpulan(), onSelesai: () => {} }),
    )
    expect(html).toContain('Nilai (0–100)')
    expect(html).toContain('Simpan nilai')
    expect(html).toContain('Komentar dosen')
  })

  test('pengumpulan yang sudah dinilai (dibuka lagi): nilai lama terisi di input', () => {
    const html = renderToString(
      createElement(FormNilai, {
        pengumpulan: pengumpulan({ status: 'dinilai', nilai: 85, komentar_dosen: 'Bagus.' }),
        onSelesai: () => {},
      }),
    )
    expect(html).toContain('value="85"')
    expect(html).toContain('Bagus.')
  })
})
