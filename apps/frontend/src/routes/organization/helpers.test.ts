// SuperPNJ — routes/organization/helpers.test.ts — test unit helper Modul D
// (bun test, tanpa DOM). Yang diuji (putaran perbaikan 2, 28 Nov 2026):
//  - labelDokumentasiJenis memetakan enum dokumentasi ke label Indonesia.
//  - Pesan akses-terbatas menyebut siapa yang boleh melihat (pengurus/
//    anggota, dosen, admin jurusan) — bukan "Tidak punya izin" mentah
//    (temuan walkthrough #11: penolakan fasilitas harus jelas).
import { describe, expect, test } from 'bun:test'
import {
  PESAN_AKSES_TERBATAS_ANGGOTA_PROKER,
  PESAN_AKSES_TERBATAS_DOKUMENTASI,
  labelDokumentasiJenis,
} from './helpers'

describe('labelDokumentasiJenis', () => {
  test('foto/dokumen/lainnya → label Indonesia', () => {
    expect(labelDokumentasiJenis('foto')).toBe('Foto')
    expect(labelDokumentasiJenis('dokumen')).toBe('Dokumen')
    expect(labelDokumentasiJenis('lainnya')).toBe('Lainnya')
  })

  test('nilai tak dikenal → label generik, bukan mentah', () => {
    expect(labelDokumentasiJenis('video')).toBe('Dokumentasi')
  })
})

describe('Pesan akses-terbatas detail organisasi', () => {
  test('pesan anggota/proker menyebut pengurus/anggota + dosen + admin jurusan', () => {
    expect(PESAN_AKSES_TERBATAS_ANGGOTA_PROKER).toContain('pengurus/anggota')
    expect(PESAN_AKSES_TERBATAS_ANGGOTA_PROKER).toContain('dosen')
    expect(PESAN_AKSES_TERBATAS_ANGGOTA_PROKER).toContain('admin jurusan')
    expect(PESAN_AKSES_TERBATAS_ANGGOTA_PROKER).not.toBe('Tidak punya izin')
  })

  test('pesan dokumentasi menyebut dokumentasi + pengurus/anggota', () => {
    expect(PESAN_AKSES_TERBATAS_DOKUMENTASI).toContain('dokumentasi')
    expect(PESAN_AKSES_TERBATAS_DOKUMENTASI).toContain('pengurus/anggota')
    expect(PESAN_AKSES_TERBATAS_DOKUMENTASI).not.toBe('Tidak punya izin')
  })
})
