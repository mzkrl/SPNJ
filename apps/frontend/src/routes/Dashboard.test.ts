// SuperPNJ — routes/Dashboard.test.ts — test logika murni Dashboard (bun test).
// TIDAK ada testing-library terinstal di proyek (dan tugas melarang bun install),
// jadi yang diuji adalah helper murni yang diekspor Dashboard.tsx: salam, tanggal,
// label deadline, label status, urutan pengumuman, kalender mini, dan gabungan
// 3 sumber. Render/skeleton/error state komponen dicatat sebagai VERIFIKASI MANUAL
// (lihat laporan) karena tidak ada jsdom/testing-library.

import { describe, expect, test } from 'bun:test'
import {
  bolehBuatLaporan,
  buildMinggu,
  fetchDashboardData,
  formatDeadline,
  formatRentangJam,
  formatTanggalPanjang,
  gabungDashboard,
  isKuliahBerlangsung,
  jenisKalender,
  labelJenisPengajuan,
  labelStatus,
  melihatAntreanPengajuan,
  normalisasiDashboard,
  pesanKosongPengajuan,
  salamBerdasarkanJam,
  statusEventTampil,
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
    expect(formatRentangJam('10:00', '12:00')).toBe('10.00–12.00 WIB')
    expect(formatRentangJam('13:00', null)).toBe('13.00 WIB')
    expect(formatRentangJam(null, null)).toBe('—')
  })
  test('"HH:MM:SS" tidak menyisakan ":00" (walkthrough 28 Nov D5)', () => {
    expect(formatRentangJam('13:00:00', '15:00:00')).toBe('13.00–15.00 WIB')
    expect(formatRentangJam('13:00:00', null)).toBe('13.00 WIB')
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
  test('item hanya membawa `sumber` (backend lama) tetap terhitung peminjaman aktif (D21)', () => {
    const kalenderSumber = [
      { id: 'p9', jenis: undefined as unknown as string, sumber: 'peminjaman', judul: 'Aula', tanggal: '2026-11-26', jam_mulai: '13:00:00', jam_selesai: '15:00:00', fasilitas_nama: 'Aula' },
      { id: 'j9', jenis: undefined as unknown as string, sumber: 'jadwal', judul: 'Kuliah', tanggal: '2026-11-26', jam_mulai: '10:00', jam_selesai: '12:00' },
    ]
    expect(jenisKalender(kalenderSumber[0])).toBe('peminjaman')
    expect(jenisKalender(kalenderSumber[1])).toBe('jadwal_kuliah')
    const g = gabungDashboard({}, kalenderSumber, '2026-11-26')
    expect(g.peminjamanAktif.map((i) => i.id)).toEqual(['p9'])
    expect(g.agendaHariIni.map((i) => i.id)).toEqual(['p9', 'j9'])
  })
})

describe('normalisasiDashboard — alias SQL C06 ≠ nama field layar', () => {
  test('kuliah: mata_kuliah/kelas/ruangan -> *_nama; tugas: mata_kuliah/status -> *_nama/status_saya', () => {
    const d = normalisasiDashboard({
      kuliah_hari_ini: [
        { id: 'k1', mata_kuliah: 'Pemrograman Web', kelas: 'TI-1A', ruangan: 'Lab 3', jam_mulai: '10:00', jam_selesai: '12:00' } as unknown as never,
      ],
      tugas_mendesak: [
        { id: 't1', judul: 'Tugas 2 Basis Data', mata_kuliah: 'Basis Data', deadline: '2026-11-27T23:59:00+07:00', status: 'belum' } as unknown as never,
      ],
    })
    expect(d.kuliah_hari_ini?.[0]).toMatchObject({ mata_kuliah_nama: 'Pemrograman Web', kelas_nama: 'TI-1A', ruangan_nama: 'Lab 3' })
    expect(d.tugas_mendesak?.[0]).toMatchObject({ mata_kuliah_nama: 'Basis Data', status_saya: 'belum' })
  })
})

describe('statusEventTampil — "Dibuka" yang sudah lewat jam selesai tampil "Selesai"', () => {
  // Sabtu 28 Nov 2026 19.06 WIB = 12.06 UTC; Workshop 16.00–18.00 WIB.
  const NOW = new Date('2026-11-28T12:06:00.000Z')
  test('publikasi + selesai 18.00 dilihat 19.06 -> selesai', () => {
    expect(statusEventTampil({ status: 'publikasi', tanggal: '2026-11-28', jam_selesai: '18:00' }, NOW)).toBe('selesai')
  })
  test('publikasi + belum selesai -> tetap publikasi', () => {
    expect(statusEventTampil({ status: 'publikasi', tanggal: '2026-11-28', jam_selesai: '20:00' }, NOW)).toBe('publikasi')
  })
  test('status lain tidak diubah', () => {
    expect(statusEventTampil({ status: 'berlangsung', tanggal: '2026-11-28', jam_selesai: '18:00' }, NOW)).toBe('berlangsung')
    expect(statusEventTampil({ status: 'dibatalkan', tanggal: '2026-11-28', jam_selesai: '18:00' }, NOW)).toBe('dibatalkan')
  })
})

describe('bolehBuatLaporan / melihatAntreanPengajuan / pesanKosongPengajuan (walkthrough 28 Nov panitia)', () => {
  // Regresi putaran 2 item 15: dashboard menyiratkan panitia bisa membuat
  // laporan, padahal /complaint menolak peran itu — hanya mahasiswa yang
  // boleh membuat laporan (backend 403 + gate ComplaintForm).
  test('hanya mahasiswa yang boleh membuat laporan', () => {
    expect(bolehBuatLaporan('mahasiswa')).toBe(true)
    for (const r of ['dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'super_admin'] as const) {
      expect(bolehBuatLaporan(r)).toBe(false)
    }
    expect(bolehBuatLaporan(null)).toBe(false)
    expect(bolehBuatLaporan(undefined)).toBe(false)
  })
  test('antrean pengajuan hanya pengelola / super_admin / admin_jurusan', () => {
    expect(melihatAntreanPengajuan('pengelola_fasilitas')).toBe(true)
    expect(melihatAntreanPengajuan('super_admin')).toBe(true)
    expect(melihatAntreanPengajuan('admin_jurusan')).toBe(true)
    for (const r of ['mahasiswa', 'dosen', 'pengurus_ormawa', 'panitia_event'] as const) {
      expect(melihatAntreanPengajuan(r)).toBe(false)
    }
  })
  test('pesan kosong mahasiswa tetap ajakan peminjaman milik sendiri', () => {
    expect(pesanKosongPengajuan('mahasiswa')).toBe('Belum ada pengajuan. Peminjaman fasilitasmu akan tampil di sini.')
  })
  test('pesan kosong antrean: menunggu, bukan milik sendiri', () => {
    expect(pesanKosongPengajuan('pengelola_fasilitas')).toBe('Belum ada pengajuan yang menunggu.')
    expect(pesanKosongPengajuan('super_admin')).toBe('Belum ada pengajuan yang menunggu.')
  })
  test('pesan kosong panitia/dosen/ormawa: pesan peran yang jelas, tanpa ajakan membuat laporan', () => {
    for (const [role, label] of [['panitia_event', 'Panitia Event'], ['dosen', 'Dosen'], ['pengurus_ormawa', 'Pengurus Ormawa']] as const) {
      const pesan = pesanKosongPengajuan(role)
      expect(pesan).toContain(`Peran Anda (${label})`)
      expect(pesan).toContain('Hanya mahasiswa yang bisa membuat laporan pengaduan')
    }
  })
  test('peran tak diketahui: netral, tanpa ajakan', () => {
    expect(pesanKosongPengajuan(null)).toBe('Belum ada pengajuan.')
  })
})

// --- Stub fetch global (api/client memakai fetch global) --------------------

type RouteStub = [(u: string) => boolean, unknown]

function pasangFetchStub(routes: RouteStub[]) {
  const calls: string[] = []
  const asli = globalThis.fetch
  globalThis.fetch = (async (input: string | URL) => {
    const u = String(input)
    calls.push(u)
    for (const [cocok, body] of routes) {
      if (cocok(u)) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          text: async () => JSON.stringify(body),
        }
      }
    }
    throw new Error(`fetch tak terduga: ${u}`)
  }) as unknown as typeof fetch
  return { calls, pulihkan: () => { globalThis.fetch = asli } }
}

describe('fetchDashboardData — hitungan belum dibaca dari unread-count (SATU SUMBER dengan /notifikasi)', () => {
  // Regresi walkthrough 28 Nov 2026 putaran 2 item 8: dashboard mengambil
  // hitungan dari meta.total C09, sementara /notifikasi memakai unread-count
  // — keduanya membaca tabel yang sama, tapi diambil lewat jalur berbeda
  // dan pada waktu berbeda, sehingga sempat tampil "2 Belum Dibaca" saat
  // /notifikasi 0. Di sini meta.total SENGAJA dibuat berbeda (7) dari
  // unread-count (2): Dashboard HARUS memakai 2.
  test('belumDibaca = unread-count, bukan meta.total C09; list kartu tetap dari C09', async () => {
    const stub = pasangFetchStub([
      [(u) => u.includes('/api/v1/dashboard'), { data: { kuliah_hari_ini: [], tugas_mendesak: [], pengumuman_terbaru: [], pengajuan_saya: [], event_minggu_ini: [] } }],
      [(u) => u.includes('/api/v1/calendar?'), { data: [] }],
      [
        (u) => u.includes('/api/v1/notifications?sudah_dibaca=false'),
        {
          data: [{ id: 'n1', judul: 'Jadwal berubah', tipe: 'jadwal', sudah_dibaca: false, created_at: '2026-11-28T12:00:00.000Z' }],
          meta: { page: 1, per_page: 5, total: 7, total_pages: 2 },
        },
      ],
      [(u) => u.endsWith('/api/v1/notifications/unread-count'), { data: { unread_count: 2 } }],
    ])
    try {
      const hasil = await fetchDashboardData(new AbortController().signal)
      expect(hasil.belumDibaca).toBe(2)
      expect(hasil.notifikasi.map((n) => n.id)).toEqual(['n1'])
      expect(hasil.errorNotifikasi).toBeNull()
      expect(stub.calls.some((u) => u.endsWith('/api/v1/notifications/unread-count'))).toBe(true)
    } finally {
      stub.pulihkan()
    }
  })
  test('unread-count gagal -> fallback meta.total C09 (bukan diam-diam 0)', async () => {
    const stub = pasangFetchStub([
      [(u) => u.includes('/api/v1/dashboard'), { data: {} }],
      [(u) => u.includes('/api/v1/calendar?'), { data: [] }],
      [
        (u) => u.includes('/api/v1/notifications?sudah_dibaca=false'),
        { data: [], meta: { page: 1, per_page: 5, total: 3, total_pages: 1 } },
      ],
      // unread-count TIDAK ada di stub -> fetch melempar -> fallback.
    ])
    try {
      const hasil = await fetchDashboardData(new AbortController().signal)
      expect(hasil.belumDibaca).toBe(3)
    } finally {
      stub.pulihkan()
    }
  })
})
