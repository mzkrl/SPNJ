// SuperPNJ — core/calendar-view.test.ts — test kalender/dashboard/pencarian.
// Strategi: fake `SqlExec` yang merekam query + mengembalikan baris canned
// per pola SQL (bagian utama file ini — TANPA DB live). Ini menguji:
// UNION ALL 4 cabang + filter, dashboard tepat satu query per sumber
// (bukan N+1), cek bentrok + alternatives, pencarian global dalam lingkup
// peran, dan guard auth plugin.
// Verifikasi live-DB adalah bagian spike Sprint 0 di VPS — KECUALI blok
// "regression DB live" di bawah (ditambah 26 Nov 2026, audit OpenAPI):
// GET /api/v1/calendar pernah 500 di DB nyata (`hari_enum = text`) karena
// fake-exec tidak pernah menjalankan SQL-nya. Blok itu memakai app nyata +
// cookie fixture harness (SUPERPNJ_TEST_COOKIE_*).

import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'
import {
  buildCalendarQuery,
  getCalendar,
  getDashboard,
  checkConflicts,
  searchGlobal,
  resolveScope,
  validateCalendarRange,
  calendarViewPlugin,
  type CalendarScope,
  type SqlExec,
} from './calendar-view'
import { notificationsPlugin } from './notifications'

function createFakeExec(routes: Array<{ match: string; rows: Array<Record<string, unknown>> }>) {
  const calls: Array<{ text: string; values: unknown[] }> = []
  const exec: SqlExec = async (text, values) => {
    calls.push({ text, values })
    for (const r of routes) {
      if (text.includes(r.match)) return r.rows
    }
    return []
  }
  return { exec, calls }
}

const mhsScope: CalendarScope = {
  role: 'mahasiswa',
  userId: 'user-mhs-1',
  mahasiswaId: 'mhs-1',
  kelasIds: ['kelas-ti3a'],
  dosenId: null,
  prodi: 'Teknik Informatika',
  canSeeAll: false,
}

describe('C07 — kalender terpadu (UNION ALL, bukan tabel)', () => {
  test('satu query gabungan: 4 cabang UNION ALL + filter fasilitas/kelas terikat parameter', () => {
    const { text, values } = buildCalendarQuery({
      dari: '2026-11-26',
      sampai: '2026-11-28',
      fasilitasId: '00000000-0000-0000-0000-000000000001',
      kelasId: 'kelas-ti3a',
      scope: mhsScope,
    })
    expect(text.match(/UNION ALL/g)?.length).toBe(3) // 4 cabang
    expect(text).toContain('generate_series') // jadwal mingguan -> tanggal konkret
    expect(text).toContain("p.status IN ('disetujui', 'dipakai')")
    expect(text).toContain("e.status IN ('publikasi', 'berlangsung')")
    expect(text).toContain("jm.status = 'aktif'")
    expect(text).toContain('ORDER BY tanggal, jam_mulai, sumber')
    expect(values[0]).toBe('2026-11-26')
    expect(values[1]).toBe('2026-11-28')
    expect(values[2]).toBe(false) // canSeeAll mahasiswa = false
    expect(values[3]).toEqual(['kelas-ti3a'])
    expect(values[4]).toBe('00000000-0000-0000-0000-000000000001')
    expect(values[5]).toBe('kelas-ti3a')
    expect(values[6]).toBe('mhs-1')
    // Tidak ada interpolasi nilai mentah ke SQL (semua lewat $n).
    expect(text).not.toContain('2026-11-26')
    expect(text).not.toContain('kelas-ti3a')
  })

  test('getCalendar memetakan baris gabungan (tanggal YYYY-MM-DD, jam HH:mm)', async () => {
    const { exec, calls } = createFakeExec([
      {
        match: 'UNION ALL',
        rows: [
          { sumber: 'jadwal', id: 'jdw-1', judul: 'Pemrograman Web', tanggal: new Date('2026-11-26T00:00:00Z'), jam_mulai: '10:00:00', jam_selesai: '11:40:00', fasilitas_id: 'fas-1', fasilitas_nama: 'Lab 3', kelas_id: 'kelas-ti3a', kelas_nama: 'TI-3A', status: 'aktif', referensi_id: 'jdw-1' },
          { sumber: 'peminjaman', id: 'pmj-1', judul: 'Aula', tanggal: new Date('2026-11-26T00:00:00Z'), jam_mulai: '13:00:00', jam_selesai: '15:00:00', fasilitas_id: 'fas-2', fasilitas_nama: 'Aula', kelas_id: 'kelas-ti3a', kelas_nama: 'TI-3A', status: 'disetujui', referensi_id: 'pmj-1' },
          { sumber: 'event', id: 'ev-1', judul: 'Seminar AI', tanggal: new Date('2026-11-27T00:00:00Z'), jam_mulai: '09:00:00', jam_selesai: '11:00:00', fasilitas_id: null, fasilitas_nama: null, kelas_id: null, kelas_nama: null, status: 'publikasi', referensi_id: 'ev-1' },
        ],
      },
    ])
    const res = await getCalendar(exec, { dari: '2026-11-26', sampai: '2026-11-28', scope: mhsScope })
    expect(calls.length).toBe(1) // SATU query gabungan, bukan 4 query
    expect(res.items.length).toBe(3)
    expect(res.items.map((i) => i.sumber)).toEqual(['jadwal', 'peminjaman', 'event'])
    // Walkthrough 28 Nov 2026 (#4): `jenis` mengikuti kontrak frontend
    // (JENIS_META: jadwal_kuliah/peminjaman/event/maintenance) — `sumber`
    // tetap dipertahankan apa adanya.
    expect(res.items.map((i) => i.jenis)).toEqual(['jadwal_kuliah', 'peminjaman', 'event'])
    expect(res.items[0].tanggal).toBe('2026-11-26')
    expect(res.items[0].jam_mulai).toBe('10:00')
    expect(res.items[0].jam_selesai).toBe('11:40')
    expect(res.dari).toBe('2026-11-26')
    expect(res.sampai).toBe('2026-11-28')
  })

  test('jenis: keempat sumber dipetakan ke kontrak frontend (jadwal -> jadwal_kuliah)', async () => {
    const { exec } = createFakeExec([
      {
        match: 'UNION ALL',
        rows: [
          { sumber: 'jadwal', id: 'jdw-1', judul: 'Kuliah', tanggal: new Date('2026-11-26T00:00:00Z'), jam_mulai: '08:00:00', jam_selesai: '10:00:00', fasilitas_id: null, fasilitas_nama: null, kelas_id: null, kelas_nama: null, status: 'aktif', referensi_id: 'jdw-1' },
          { sumber: 'peminjaman', id: 'pmj-1', judul: 'Aula', tanggal: new Date('2026-11-26T00:00:00Z'), jam_mulai: '13:00:00', jam_selesai: '15:00:00', fasilitas_id: null, fasilitas_nama: null, kelas_id: null, kelas_nama: null, status: 'disetujui', referensi_id: 'pmj-1' },
          { sumber: 'event', id: 'ev-1', judul: 'Seminar', tanggal: new Date('2026-11-26T00:00:00Z'), jam_mulai: '16:00:00', jam_selesai: '18:00:00', fasilitas_id: null, fasilitas_nama: null, kelas_id: null, kelas_nama: null, status: 'publikasi', referensi_id: 'ev-1' },
          { sumber: 'maintenance', id: 'mnt-1', judul: 'Maintenance: Aula', tanggal: new Date('2026-11-26T00:00:00Z'), jam_mulai: '07:00:00', jam_selesai: '08:00:00', fasilitas_id: null, fasilitas_nama: null, kelas_id: null, kelas_nama: null, status: 'aktif', referensi_id: 'mnt-1' },
        ],
      },
    ])
    const res = await getCalendar(exec, { dari: '2026-11-26', sampai: '2026-11-26', scope: mhsScope })
    expect(res.items.map((i) => i.jenis)).toEqual(['jadwal_kuliah', 'peminjaman', 'event', 'maintenance'])
    // Semua nilai jenis dikenal JENIS_META frontend — tidak ada lagi yang
    // jatuh ke fallback "Jenis tidak diketahui".
    for (const item of res.items) {
      expect(['jadwal_kuliah', 'peminjaman', 'event', 'maintenance']).toContain(item.jenis)
    }
  })

  test('rentang tidak valid ditolak: dari > sampai, >31 hari', () => {
    expect(() => validateCalendarRange('2026-11-28', '2026-11-26')).toThrow(/tidak boleh sesudah/)
    expect(() => validateCalendarRange('2026-11-01', '2026-12-15')).toThrow(/maksimal 31 hari/)
    expect(() => validateCalendarRange('26-11-2026', undefined)).toThrow(/YYYY-MM-DD/)
  })
})

describe('C06 — dashboard: satu query per sumber, gabung di service', () => {
  const routes = [
    { match: 'FROM jadwal_kuliah j', rows: [{ id: 'jdw-1', mata_kuliah: 'Pemrograman Web', kelas: 'TI-3A', ruangan: 'Lab 3', jam_mulai: '10:00:00', jam_selesai: '11:40:00', status: 'aktif' }] },
    { match: 'FROM tugas t', rows: [{ id: 'tgs-1', judul: 'Tugas 3 Basis Data', mata_kuliah: 'Basis Data', deadline: new Date('2026-11-27T16:59:00Z'), status: 'belum' }] },
    { match: 'FROM pengumuman', rows: [{ id: 'png-1', judul: 'Registrasi diperpanjang', isi: '...', sasaran_type: 'kampus', prioritas: 'penting', created_at: new Date('2026-11-25T10:00:00Z') }] },
    { match: 'FROM peminjaman p', rows: [{ id: 'pmj-1', fasilitas: 'Lab 3', tanggal: new Date('2026-11-26T00:00:00Z'), jam_mulai: '13:00:00', jam_selesai: '15:00:00', status: 'menunggu', created_at: new Date('2026-11-25T09:00:00Z') }] },
    { match: 'FROM event', rows: [{ id: 'ev-1', judul: 'Seminar AI', tanggal: new Date('2026-11-27T00:00:00Z'), jam_mulai: '09:00:00', jam_selesai: '11:00:00', kuota: 100, status: 'publikasi' }] },
    { match: 'FROM notifikasi', rows: [{ id: 'ntf-1', judul: 'Disetujui: Lab 3', isi: '...', tipe: 'peminjaman', referensi_modul: 'B', referensi_id: 'pmj-1', sudah_dibaca: false, created_at: new Date('2026-11-25T11:00:00Z'), unread_count: '3' }] },
  ]

  test('mahasiswa: tepat 6 query (satu per sumber), semua kunci terisi', async () => {
    const { exec, calls } = createFakeExec(routes)
    const d = await getDashboard(exec, mhsScope, new Date('2026-11-26T03:00:00Z'))
    expect(calls.length).toBe(6)
    expect(d.tanggal).toBe('2026-11-26')
    expect(d.kuliah_hari_ini.length).toBe(1)
    expect(d.tugas_mendesak.length).toBe(1)
    expect(d.pengumuman_terbaru.length).toBe(1)
    expect(d.pengajuan_saya.length).toBe(1)
    expect(d.event_minggu_ini.length).toBe(1)
    expect(d.notifikasi_terbaru.length).toBe(1)
    expect(d.unread_count).toBe(3)
    // Tugas mahasiswa memakai tugas_status miliknya (bukan N+1 per tugas).
    const tugasCall = calls.find((c) => c.text.includes('FROM tugas t'))!
    expect(tugasCall.values[0]).toBe('mhs-1')
    // Tidak ada query kedua untuk menghitung unread (window COUNT dalam query notifikasi).
    expect(calls.filter((c) => c.text.includes('FROM notifikasi')).length).toBe(1)
  })

  test('dosen: sumber pengajuan tidak berlaku -> 5 query, pengajuan_saya kosong', async () => {
    const dosenScope: CalendarScope = { ...mhsScope, role: 'dosen', mahasiswaId: null, dosenId: 'dsn-1' }
    const { exec, calls } = createFakeExec(routes)
    const d = await getDashboard(exec, dosenScope, new Date('2026-11-26T03:00:00Z'))
    expect(calls.length).toBe(5)
    expect(d.pengajuan_saya).toEqual([])
    const tugasCall = calls.find((c) => c.text.includes('FROM tugas t'))!
    expect(tugasCall.values[0]).toBe('dsn-1')
  })

  test('Minggu 29 Nov 2026: tanpa query kuliah (hari_enum hanya Senin–Sabtu), kuliah_hari_ini kosong', async () => {
    // CI 29 Nov 2026 (Minggu): dashboard 500 — hariIndonesia() mengembalikan
    // "Minggu" dan getDashboard meng-bind-nya ke j.hari (hari_enum) → Postgres
    // menolak (invalid input value for enum hari_enum). Di hari Minggu tidak
    // ada kuliah, jadi query kuliah dilewati dan hasilnya [].
    const { exec, calls } = createFakeExec(routes)
    const d = await getDashboard(exec, mhsScope, new Date('2026-11-29T05:00:00Z')) // Minggu, 29 Nov 2026, 12.00 WIB
    expect(d.tanggal).toBe('2026-11-29')
    expect(calls.filter((c) => c.text.includes('FROM jadwal_kuliah j')).length).toBe(0)
    expect(d.kuliah_hari_ini).toEqual([])
    expect(calls.length).toBe(5) // 6 sumber minus kuliah
  })

  test('walkthrough 28 Nov #17: pengumuman jurusan tampil + event bawa terdaftar/hadir', async () => {
    // Sebelum perbaikan: query pengumuman hanya 'kampus' + 'kelas', padahal
    // SEMUA pengumuman seed adalah 'jurusan' — dashboard selalu "Belum ada
    // pengumuman". Query event tidak memilih terdaftar — kartu event tidak
    // pernah menampilkan "terdaftar / kuota" (frontend sudah membacanya).
    const { exec, calls } = createFakeExec([
      { match: 'FROM jadwal_kuliah j', rows: [] },
      { match: 'FROM tugas t', rows: [] },
      {
        match: 'FROM pengumuman',
        rows: [{ id: 'png-j', judul: 'Perkuliahan TI Dimulai 30 November', isi: '...', sasaran_type: 'jurusan', prioritas: 'penting', created_at: new Date('2026-11-27T09:30:00Z') }],
      },
      { match: 'FROM peminjaman p', rows: [] },
      {
        match: 'FROM event',
        rows: [{ id: 'ev-1', judul: 'Workshop Public Speaking', tanggal: new Date('2026-11-28T00:00:00Z'), jam_mulai: '09:00:00', jam_selesai: '11:00:00', kuota: 50, status: 'publikasi', terdaftar: 12, hadir: 3 }],
      },
      { match: 'FROM notifikasi', rows: [] },
    ])
    const d = await getDashboard(exec, mhsScope, new Date('2026-11-26T03:00:00Z'))
    const pengumumanCall = calls.find((c) => c.text.includes('FROM pengumuman'))!
    expect(pengumumanCall.text).toContain("sasaran_type = 'jurusan'")
    expect(d.pengumuman_terbaru[0].sasaran_type).toBe('jurusan')
    const eventCall = calls.find((c) => c.text.includes('FROM event'))!
    expect(eventCall.text).toContain('v_event_kuota')
    expect(d.event_minggu_ini[0].terdaftar).toBe(12)
    expect(d.event_minggu_ini[0].hadir).toBe(3)
  })
})

describe('C08 — cek bentrok (pre-check room_reservations)', () => {
  test('bentrok -> penabrak + alternatives[] (slot kosong, jam WIB)', async () => {
    const clashRow = {
      id: 'rr-1', peminjaman_id: 'pmj-9', event_id: null, class_session_id: null,
      start_at: new Date('2026-11-26T06:00:00Z'), end_at: new Date('2026-11-26T08:00:00Z'),
      peminjaman_label: 'Praktikum', fasilitas_nama: 'Lab 3', event_judul: null,
    }
    let n = 0
    const exec: SqlExec = async () => {
      n++
      return n === 1 ? [clashRow] : [] // bentrok di slot diminta, kosong di kandidat
    }
    const res = await checkConflicts(exec, {
      fasilitasId: '00000000-0000-0000-0000-000000000001',
      tanggal: '2026-11-26',
      jamMulai: '13:00',
      jamSelesai: '15:00',
    })
    expect(res.bentrok).toBe(true)
    expect(res.penabrak[0].sumber).toBe('peminjaman')
    expect(res.penabrak[0].label).toContain('Lab 3')
    expect(res.alternatives.length).toBe(3)
    expect(res.alternatives[0]).toEqual({ tanggal: '2026-11-26', jam_mulai: '15:00', jam_selesai: '17:00' })
    expect(res.alternatives[1]).toEqual({ tanggal: '2026-11-26', jam_mulai: '16:00', jam_selesai: '18:00' })
  })

  test('tidak bentrok -> bentrok false, alternatives kosong', async () => {
    const { exec, calls } = createFakeExec([{ match: 'FROM room_reservations', rows: [] }])
    const res = await checkConflicts(exec, {
      fasilitasId: '00000000-0000-0000-0000-000000000001',
      tanggal: '2026-11-26',
      jamMulai: '13:00',
      jamSelesai: '15:00',
    })
    expect(res).toEqual({ bentrok: false, penabrak: [], alternatives: [] })
    expect(calls.length).toBe(1) // tanpa bentrok, tidak ada query kandidat
  })

  test('jam tidak valid ditolak 400', async () => {
    const { exec } = createFakeExec([])
    await expect(
      checkConflicts(exec, {
        fasilitasId: '00000000-0000-0000-0000-000000000001',
        tanggal: '2026-11-26',
        jamMulai: '15:00',
        jamSelesai: '13:00',
      }),
    ).rejects.toMatchObject({ status: 400 })
  })
})

describe('C12 — pencarian global dalam lingkup peran', () => {
  test("q='lab': 6 query (satu per sumber), semua ILIKE + lingkup kelas", async () => {
    const { exec, calls } = createFakeExec([
      { match: 'FROM jadwal_kuliah j', rows: [{ id: 'jdw-1', mata_kuliah: 'Lab Pemrograman Web', kelas: 'TI-3A', hari: 'Kamis', jam_mulai: '10:00:00', jam_selesai: '11:40:00' }] },
      { match: 'FROM tugas t', rows: [] },
      { match: 'FROM pengumuman', rows: [] },
      { match: 'FROM fasilitas', rows: [{ id: 'fas-1', kode: 'LAB-03', nama: 'Lab Komputer 3', jenis: 'lab', gedung: 'Gedung A', kapasitas: 40 }] },
      { match: 'FROM event', rows: [] },
      { match: 'FROM organisasi', rows: [] },
    ])
    const res = await searchGlobal(exec, mhsScope, 'lab')
    expect(calls.length).toBe(6)
    for (const c of calls) expect(c.text).toContain('ILIKE')
    expect(res.q).toBe('lab')
    expect(res.fasilitas.length).toBe(1)
    expect(res.fasilitas[0].nama).toBe('Lab Komputer 3')
    expect(res.jadwal.length).toBe(1)
    // Lingkup: jadwal hanya kelas dalam scope.
    const jadwalCall = calls.find((c) => c.text.includes('FROM jadwal_kuliah j'))!
    expect(jadwalCall.values[1]).toEqual(['kelas-ti3a'])
    // Walkthrough 28 Nov #17: pencarian pengumuman juga mencakup 'jurusan'
    // (paritas A09 — sebelumnya hanya 'kampus' + 'kelas').
    const pengumumanCall = calls.find((c) => c.text.includes('FROM pengumuman'))!
    expect(pengumumanCall.text).toContain("sasaran_type = 'jurusan'")
  })

  test('q terlalu pendek -> 400', async () => {
    const { exec } = createFakeExec([])
    await expect(searchGlobal(exec, mhsScope, 'x')).rejects.toMatchObject({ status: 400 })
  })
})

describe('lingkup peran (resolveScope)', () => {
  test('mahasiswa: kelas + mahasiswaId dari baris mahasiswa', async () => {
    const { exec } = createFakeExec([
      { match: 'FROM mahasiswa WHERE user_id', rows: [{ id: 'mhs-1', kelas_id: 'kelas-ti3a', prodi: 'Teknik Informatika' }] },
      { match: 'FROM dosen WHERE user_id', rows: [] },
    ])
    const s = await resolveScope(exec, 'user-mhs-1', 'mahasiswa')
    expect(s.mahasiswaId).toBe('mhs-1')
    expect(s.kelasIds).toEqual(['kelas-ti3a'])
    expect(s.canSeeAll).toBe(false)
  })

  test('admin jurusan tanpa prodi yang bisa di-resolve -> lingkup KOSONG (default-deny)', async () => {
    const { exec } = createFakeExec([
      { match: 'FROM mahasiswa WHERE user_id', rows: [] },
      { match: 'FROM dosen WHERE user_id', rows: [] },
      { match: 'FROM staf WHERE user_id', rows: [] },
    ])
    const s = await resolveScope(exec, 'user-admin-1', 'admin_jurusan')
    expect(s.prodi).toBeNull()
    expect(s.kelasIds).toEqual([])
    expect(s.canSeeAll).toBe(false)
  })
})

describe('plugin terpasang + guard auth (tanpa cookie -> 401)', () => {
  const testApp = new Elysia().use(notificationsPlugin).use(calendarViewPlugin)

  test('GET /api/v1/notifications tanpa sesi -> 401', async () => {
    const res = await testApp.handle(new Request('http://localhost/api/v1/notifications'))
    expect(res.status).toBe(401)
  })

  test('GET /api/v1/calendar tanpa sesi -> 401', async () => {
    const res = await testApp.handle(new Request('http://localhost/api/v1/calendar'))
    expect(res.status).toBe(401)
  })

  test('GET /api/v1/dashboard tanpa sesi -> 401', async () => {
    const res = await testApp.handle(new Request('http://localhost/api/v1/dashboard'))
    expect(res.status).toBe(401)
  })

  test('GET /api/v1/search tanpa sesi -> 401', async () => {
    const res = await testApp.handle(new Request('http://localhost/api/v1/search?q=lab'))
    expect(res.status).toBe(401)
  })
})

describe('C06–C08 + C12 — regression DB live (audit OpenAPI, 26 Nov 2026)', () => {
  // GET /api/v1/calendar pernah 500 di DB nyata:
  // `operator does not exist: hari_enum = text` — CASE isodow di
  // buildCalendarQuery tanpa cast `::hari_enum`. Fake-exec di atas tidak
  // pernah menjalankan SQL-nya, jadi bug ini lolos. Blok ini menembak app
  // nyata + DB test harness. Tanpa cookie fixture, test gagal eksplisit
  // (bukan skip diam-diam) — pola yang sama seperti complaint.test.ts.
  const cookie = () => {
    const token = Bun.env.SUPERPNJ_TEST_COOKIE_MAHASISWA
    if (!token) throw new Error('butuh env SUPERPNJ_TEST_COOKIE_MAHASISWA dari harness (scripts/test-with-fixtures.sh)')
    return { Cookie: `__Host-sid=${token}` }
  }

  test('GET /api/v1/calendar (DB test) -> 200 + data array', async () => {
    const { app } = await import('../app')
    const res = await app.handle(
      new Request('http://localhost/api/v1/calendar?dari=2026-11-26&sampai=2026-11-28', {
        headers: cookie(),
      }),
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as { data: unknown[] }
    expect(Array.isArray(body.data)).toBe(true)
  })

  test('GET /api/v1/calendar (DB test) -> tiap item punya jenis kontrak frontend', async () => {
    // Walkthrough 28 Nov 2026 (#4): 2026-11-28 ada peminjaman disetujui
    // (Aula 13.00–15.00) + event publikasi (Workshop 16.00–18.00) di seed —
    // keduanya harus membawa `jenis` yang dikenal JENIS_META frontend.
    const { app } = await import('../app')
    const res = await app.handle(
      new Request('http://localhost/api/v1/calendar?dari=2026-11-28&sampai=2026-11-28', {
        headers: cookie(),
      }),
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      data: Array<{ sumber: string; jenis: string; judul: string | null }>
    }
    expect(body.data.length).toBeGreaterThan(0)
    for (const item of body.data) {
      expect(['jadwal_kuliah', 'peminjaman', 'event', 'maintenance']).toContain(item.jenis)
    }
    expect(body.data.some((i) => i.jenis === 'peminjaman')).toBe(true)
    expect(body.data.some((i) => i.jenis === 'event')).toBe(true)
  })

  test('GET /api/v1/dashboard (DB test) -> 200 + data.tanggal', async () => {
    const { app } = await import('../app')
    const res = await app.handle(
      new Request('http://localhost/api/v1/dashboard', { headers: cookie() }),
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as { data: { tanggal: string } }
    expect(typeof body.data?.tanggal).toBe('string')
  })

  test('GET /api/v1/dashboard (DB test) -> pengumuman jurusan tampil + event bawa terdaftar/hadir', async () => {
    // Walkthrough 28 Nov 2026 #17 (sisa, backend): seed hanya punya 8
    // pengumuman 'jurusan' (27 Nov 2026) — sebelum perbaikan, C06 tidak
    // pernah mengembalikannya sehingga dashboard selalu "Belum ada
    // pengumuman". A10 paling banyak menambah ~3 pengumuman kampus yang
    // lebih baru, jadi top-5 tetap memuat jurusan.
    const { app } = await import('../app')
    const res = await app.handle(
      new Request('http://localhost/api/v1/dashboard', { headers: cookie() }),
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      data: {
        pengumuman_terbaru: Array<{ sasaran_type: string }>
        event_minggu_ini: Array<{ judul: string; kuota: unknown; terdaftar: unknown; hadir: unknown }>
      }
    }
    expect(body.data.pengumuman_terbaru.length).toBeGreaterThan(0)
    expect(body.data.pengumuman_terbaru.some((p) => p.sasaran_type === 'jurusan')).toBe(true)
    // Tiap event minggu ini membawa hitungan pendaftar numerik (JOIN
    // v_event_kuota) untuk kartu "terdaftar / kuota" di Dashboard.
    // (Tidak menegaskan Workshop hadir: jendela event mengikuti tanggal
    // hari ini, jadi daftar bisa kosong di luar 28 Nov–4 Des 2026.)
    for (const e of body.data.event_minggu_ini) {
      expect(typeof e.terdaftar).toBe('number')
      expect(typeof e.hadir).toBe('number')
      expect(typeof e.kuota).toBe('number')
    }
  })

  test('GET /api/v1/calendar/conflicts + /api/v1/search (DB test) -> 200', async () => {
    const { app } = await import('../app')
    const conflicts = await app.handle(
      new Request(
        'http://localhost/api/v1/calendar/conflicts?fasilitas_id=77777777-7777-4777-8777-777777777777&tanggal=2026-11-28&jam_mulai=10:00&jam_selesai=11:00',
        { headers: cookie() },
      ),
    )
    expect(conflicts.status).toBe(200)
    const search = await app.handle(
      new Request('http://localhost/api/v1/search?q=lab', { headers: cookie() }),
    )
    expect(search.status).toBe(200)
  })
})
