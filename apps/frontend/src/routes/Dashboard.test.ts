// SuperPNJ — routes/Dashboard.test.ts — test logika murni Dashboard (bun test).
// TIDAK ada testing-library terinstal di proyek (dan tugas melarang bun install),
// jadi yang diuji adalah helper murni yang diekspor Dashboard.tsx: salam, tanggal,
// label deadline, label status, urutan pengumuman, kalender mini, dan gabungan
// 3 sumber. Render/skeleton/error state komponen dicatat sebagai VERIFIKASI MANUAL
// (lihat laporan) karena tidak ada jsdom/testing-library.

import { describe, expect, test } from 'bun:test'
import {
  buildMinggu,
  formatDeadline,
  formatRentangJam,
  formatTanggalPanjang,
  gabungDashboard,
  isKuliahBerlangsung,
  labelJenisPengajuan,
  labelStatus,
  salamBerdasarkanJam,
  tambahHariISO,
  tanggalISO,
  urutPengumuman,
} from './Dashboard'

// 2026-11-26 adalah Kamis (submission CSFEST); 10.30 WIB = 03.30 UTC.
const NOW = new Date('2026-11-26T03:30:00.000Z')

describe('salamBerdasarkanJam', () => {
  test('pagi sebelum 11 WIB', () => {
    expect(salamBerdasarkanJam(new Date('2026-11-26T02:00:00.000Z'))).toBe('Selamat pagi')
  })
  test('siang 11–15 WIB', () => {
    expect(salamBerdasarkanJam(new Date('2026-11-26T05:00:00.000Z'))).toBe('Selamat siang')
  })
  test('sore 15–19 WIB', () => {
    expect(salamBerdasarkanJam(new Date('2026-11-26T09:00:00.000Z'))).toBe('Selamat sore')
  })
  test('malam setelah 19 WIB', () => {
    expect(salamBerdasarkanJam(new Date('2026-11-26T13:00:00.000Z'))).toBe('Selamat malam')
  })
})

describe('tanggal (WIB)', () => {
  test('tanggalISO memakai zona Asia/Jakarta, bukan UTC', () => {
    // 03.30 UTC = 10.30 WIB tanggal yang sama; 18.30 UTC = 01.30 WIB besok.
    expect(tanggalISO(NOW)).toBe('2026-11-26')
    expect(tanggalISO(new Date('2026-11-26T18:30:00.000Z'))).toBe('2026-11-27')
  })
  test('tambahHariISO melewati akhir bulan', () => {
    expect(tambahHariISO('2026-11-30', 1)).toBe('2026-12-01')
    expect(tambahHariISO('2026-11-26', 6)).toBe('2026-12-02')
  })
  test('formatTanggalPanjang memakai Bahasa Indonesia', () => {
    expect(formatTanggalPanjang(NOW)).toBe('Kamis, 26 Nov 2026')
  })
  test('formatRentangJam memakai titik', () => {
    expect(formatRentangJam('10:00', '12:00')).toBe('10.00–12.00')
    expect(formatRentangJam('13:00', null)).toBe('13.00')
    expect(formatRentangJam(null, null)).toBe('—')
  })
})

describe('formatDeadline (§3.1: kata yang bisa dipahami, bukan tanggal mentah)', () => {
  test('hari ini', () => {
    expect(formatDeadline('2026-11-26T23:59:00+07:00', NOW)).toBe('Hari ini, 23.59')
  })
  test('besok — kasus alur demo "Tugas 2 Basis Data, deadline besok 23.59"', () => {
    expect(formatDeadline('2026-11-27T23:59:00+07:00', NOW)).toBe('Besok, 23.59')
  })
  test('lusa', () => {
    expect(formatDeadline('2026-11-28T23:59:00+07:00', NOW)).toBe('Lusa, 23.59')
  })
  test('lebih jauh memakai nama hari + tanggal', () => {
    expect(formatDeadline('2026-12-02T23:59:00+07:00', NOW)).toBe('Rabu, 2 Des 2026, 23.59')
  })
})

describe('isKuliahBerlangsung', () => {
  test('di dalam rentang [mulai, selesai)', () => {
    expect(isKuliahBerlangsung('10:00', '12:00', NOW)).toBe(true)
  })
  test('tepat saat selesai sudah tidak berlangsung', () => {
    expect(isKuliahBerlangsung('08:00', '10:30', NOW)).toBe(false)
  })
  test('sebelum mulai belum berlangsung', () => {
    expect(isKuliahBerlangsung('13:00', '15:00', NOW)).toBe(false)
  })
  test('tanpa jam tidak berlangsung', () => {
    expect(isKuliahBerlangsung(null, null, NOW)).toBe(false)
  })
})

describe('labelStatus & labelJenisPengajuan (§4.4: Bahasa Indonesia, tanpa jargon)', () => {
  test('status pengajuan diterjemahkan ke kata kerja yang dipahami', () => {
    expect(labelStatus('menunggu')).toBe('Menunggu')
    expect(labelStatus('diajukan')).toBe('Diajukan')
    expect(labelStatus('ditindaklanjuti')).toBe('Ditindaklanjuti')
    expect(labelStatus('disetujui')).toBe('Disetujui')
    expect(labelStatus('ditolak')).toBe('Ditolak')
    expect(labelStatus('terdaftar')).toBe('Terdaftar')
  })
  test('status kosong dan tak dikenal tidak crash', () => {
    expect(labelStatus(null)).toBe('—')
    expect(labelStatus('aneh')).toBe('Status tidak diketahui')
  })
  test('jenis pengajuan', () => {
    expect(labelJenisPengajuan('peminjaman')).toBe('Peminjaman')
    expect(labelJenisPengajuan('laporan')).toBe('Laporan')
    expect(labelJenisPengajuan('registrasi_event')).toBe('Pendaftaran Event')
  })
})

describe('urutPengumuman (§3.1: penting paling atas, maks. 3)', () => {
  test('penting di atas biasa walau lebih lama, lalu terbaru', () => {
    const hasil = urutPengumuman([
      { id: '1', judul: 'Biasa baru', prioritas: 'biasa', created_at: '2026-11-26T03:00:00Z' },
      { id: '2', judul: 'Penting lama', prioritas: 'penting', created_at: '2026-11-25T03:00:00Z' },
      { id: '3', judul: 'Biasa lama', prioritas: 'biasa', created_at: '2026-11-24T03:00:00Z' },
      { id: '4', judul: 'Biasa paling lama', prioritas: 'biasa', created_at: '2026-11-23T03:00:00Z' },
    ])
    expect(hasil.map((p) => p.id)).toEqual(['2', '1', '3'])
  })
  test('daftar kosong tetap kosong', () => {
    expect(urutPengumuman([])).toEqual([])
  })
})

describe('buildMinggu + gabungDashboard (C06 + C07 digabung di service)', () => {
  const kalender = [
    { id: 'k1', jenis: 'jadwal_kuliah', judul: 'Pemrograman Web — TI-3A', tanggal: '2026-11-26', jam_mulai: '10:00', jam_selesai: '12:00' },
    { id: 'p1', jenis: 'peminjaman', judul: 'Lab 3 — Rani', tanggal: '2026-11-26', jam_mulai: '13:00', jam_selesai: '15:00', fasilitas_nama: 'Lab Komputer 3' },
    { id: 'e1', jenis: 'event', judul: 'Seminar AI untuk Vokasi', tanggal: '2026-11-28', jam_mulai: '09:00', jam_selesai: '12:00' },
  ]
  test('minggu berisi 7 hari mulai hari ini, titik hanya di hari beragenda', () => {
    const minggu = buildMinggu(kalender, '2026-11-26')
    expect(minggu).toHaveLength(7)
    expect(minggu[0].iso).toBe('2026-11-26')
    expect(minggu[0].isHariIni).toBe(true)
    expect(minggu[0].adaAgenda).toBe(true)
    expect(minggu[1].adaAgenda).toBe(false)
    expect(minggu[2].adaAgenda).toBe(true)
    expect(minggu[6].iso).toBe('2026-12-02')
  })
  test('peminjaman aktif = item C07 jenis peminjaman HARI INI saja', () => {
    const g = gabungDashboard({}, kalender, '2026-11-26')
    expect(g.peminjamanAktif.map((i) => i.id)).toEqual(['p1'])
    expect(g.agendaHariIni.map((i) => i.id)).toEqual(['k1', 'p1'])
  })
  test('kalender kosong → minggu tanpa titik, tanpa peminjaman aktif', () => {
    const g = gabungDashboard({}, [], '2026-11-26')
    expect(g.peminjamanAktif).toEqual([])
    expect(g.minggu.every((h) => !h.adaAgenda)).toBe(true)
  })
})
