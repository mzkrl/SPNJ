// SuperPNJ — core/notifications.test.ts — test Core Notification TANPA DB live.
// Strategi: fake `tx` (template-tag) yang merekam pernyataan SQL + mengembalikan
// baris canned per pola SQL. Ini menguji KONTRAK: event -> INSERT notifikasi,
// gerbang C104, urutan audit+notifikasi dalam satu transaksi — tanpa Postgres.
// Verifikasi live-DB (eksekusi nyata) adalah bagian spike Sprint 0 di VPS.

import { describe, expect, test } from 'bun:test'
import {
  dispatchDomainEvent,
  changeLaporanStatus,
  insertNotification,
  type Tx,
} from './notifications'

function sqlText(strings: TemplateStringsArray, values: unknown[]): string {
  let out = ''
  strings.forEach((s, i) => {
    out += s
    if (i < values.length) out += `$${i + 1}`
  })
  return out
}

interface Route {
  match: string
  rows: unknown[]
}

function createFakeTx(routes: Route[]) {
  const calls: Array<{ text: string; values: unknown[] }> = []
  const tx = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = sqlText(strings, values)
    calls.push({ text, values })
    for (const r of routes) {
      if (text.includes(r.match)) return r.rows as unknown[]
    }
    return []
  }) as unknown as Tx
  // core/audit.ts assertTransaction menuntut tx membawa `.savepoint`
  // (tanda client dari sql.begin); fake ini memodelkan client transaksi,
  // jadi savepoint ikut dimodelkan (rekonsiliasi 25 Nov 2026 — sebelumnya
  // changeLaporanStatus -> publishStatusChange -> writeAudit melempar di
  // sini karena fake tidak punya savepoint).
  ;(tx as unknown as Record<string, unknown>).savepoint = async (fn: (t: unknown) => unknown) => fn(tx)
  return { tx, calls }
}

const has = (calls: Array<{ text: string }>, frag: string) => calls.some((c) => c.text.includes(frag))

describe('event domain -> notifikasi tertulis (L4, P0-05)', () => {
  test('PeminjamanDiputuskan (disetujui) -> satu INSERT notifikasi ke peminjam', async () => {
    const { tx, calls } = createFakeTx([
      { match: 'FROM peminjaman p JOIN mahasiswa', rows: [{ user_id: 'user-peminjam-1' }] },
    ])
    await dispatchDomainEvent(tx, {
      type: 'PeminjamanDiputuskan',
      peminjamanId: 'pmj-1',
      fasilitasNama: 'Lab Komputer 3',
      tanggal: '2026-11-26',
      jamMulai: '13:00',
      jamSelesai: '15:00',
      disetujui: true,
      catatan: 'Bawa KTM.',
      actorId: 'user-pengelola-1',
    })
    const inserts = calls.filter((c) => c.text.includes('INSERT INTO notifikasi'))
    expect(inserts.length).toBe(1)
    expect(inserts[0].values[0]).toBe('user-peminjam-1')
    expect(String(inserts[0].values[1])).toContain('Disetujui')
    expect(String(inserts[0].values[1])).toContain('Lab Komputer 3')
    // Guard dedupe: satu peristiwa tidak boleh menduplikasi lonceng.
    expect(inserts[0].text).toContain('NOT EXISTS')
  })

  test('JadwalDiganti -> notifikasi ke SEMUA mahasiswa kelas itu (bukan kelas lain)', async () => {
    const { tx, calls } = createFakeTx([
      { match: 'FROM mahasiswa WHERE kelas_id', rows: [{ user_id: 'mhs-1' }, { user_id: 'mhs-2' }] },
    ])
    await dispatchDomainEvent(tx, {
      type: 'JadwalDiganti',
      jadwalId: 'jdw-1',
      mataKuliahNama: 'Pemrograman Web',
      ruanganNama: 'Lab 3',
      jamMulai: '10:00',
      jamSelesai: '11:40',
      kelasId: 'kelas-ti3a',
      actorId: 'user-dosen-1',
    })
    const inserts = calls.filter((c) => c.text.includes('INSERT INTO notifikasi'))
    expect(inserts.length).toBe(2)
    expect(inserts.map((c) => c.values[0]).sort()).toEqual(['mhs-1', 'mhs-2'])
  })

  test('aktor TIDAK menerima notifikasi atas aksinya sendiri', async () => {
    const { tx, calls } = createFakeTx([
      { match: 'FROM laporan l JOIN mahasiswa', rows: [{ user_id: 'actor-1' }] },
    ])
    await dispatchDomainEvent(tx, {
      type: 'LaporanStatusBerubah',
      laporanId: '22222222-2222-4222-8222-222222222222',
      statusLama: 'diajukan',
      statusBaru: 'diverifikasi',
      lokasi: 'Lab 3',
      pesan: 'Sedang dicek.',
      petugasUserId: null,
      actorId: 'actor-1',
    })
    expect(calls.filter((c) => c.text.includes('INSERT INTO notifikasi')).length).toBe(0)
  })

  test('PeminjamanDiajukan -> notifikasi ke pengelola fasilitas', async () => {
    const { tx, calls } = createFakeTx([
      { match: 'FROM pengguna_peran WHERE role', rows: [{ user_id: 'pengelola-1' }, { user_id: 'pengelola-2' }] },
    ])
    await dispatchDomainEvent(tx, {
      type: 'PeminjamanDiajukan',
      peminjamanId: 'pmj-2',
      fasilitasNama: 'Aula',
      tanggal: '2026-11-27',
      jamMulai: '08:00',
      jamSelesai: '10:00',
      peminjamNama: 'Rani',
      kelasNama: 'TI-3A',
      actorId: 'user-rani',
    })
    const inserts = calls.filter((c) => c.text.includes('INSERT INTO notifikasi'))
    expect(inserts.length).toBe(2)
    expect(String(inserts[0].values[2])).toContain('Rani')
  })

  test('insertNotification memakai guard NOT EXISTS (dedupe satu peristiwa)', async () => {
    const { tx, calls } = createFakeTx([])
    await insertNotification(tx, {
      userId: 'u-1',
      judul: 'X',
      isi: 'Y',
      tipe: 'sistem',
      referensiModul: 'Core',
      referensiId: '00000000-0000-0000-0000-000000000001',
    })
    expect(calls.length).toBe(1)
    expect(calls[0].text).toContain('INSERT INTO notifikasi')
    expect(calls[0].text).toContain('WHERE NOT EXISTS')
  })
})

describe('C104 — perubahan status laporan (gerbang keras)', () => {
  const base = {
    laporanId: '22222222-2222-4222-8222-222222222222',
    penulisId: '11111111-1111-4111-8111-111111111111',
    penulisNama: 'Bu Sari',
    actorRole: 'admin_jurusan' as const,
  }

  test('tanpa pesan laporan_update -> DITOLAK 400 VALIDATION_ERROR dan TIDAK ADA pernyataan mutasi', async () => {
    const { tx, calls } = createFakeTx([])
    let err: unknown
    try {
      await changeLaporanStatus(tx, { ...base, statusBaru: 'diverifikasi', pesan: '   ' })
    } catch (e) {
      err = e
    }
    expect(err).toBeDefined()
    expect((err as { status?: number }).status).toBe(400)
    expect((err as Error).message).toContain('laporan_update')
    expect(calls.length).toBe(0) // dimatikan sebelum menyentuh satu baris pun
  })

  test('dengan pesan -> UPDATE laporan + INSERT laporan_update + audit + notifikasi, dalam SATU tx', async () => {
    const { tx, calls } = createFakeTx([
      {
        match: 'FROM laporan WHERE id',
        rows: [{ id: '22222222-2222-4222-8222-222222222222', status: 'diajukan', lokasi: 'Lab 3', pelapor_id: 'pel-1', petugas_id: null }],
      },
      { match: 'FROM laporan l JOIN mahasiswa', rows: [{ user_id: 'user-pelapor' }] },
    ])
    const res = await changeLaporanStatus(tx, {
      ...base,
      statusBaru: 'diverifikasi',
      pesan: 'Laporan diterima, sedang dicek ke Lab 3.',
    })
    expect(res).toEqual({ laporan_id: '22222222-2222-4222-8222-222222222222', status_lama: 'diajukan', status_baru: 'diverifikasi' })
    expect(has(calls, 'UPDATE laporan')).toBe(true)
    expect(has(calls, 'INSERT INTO laporan_update')).toBe(true)
    expect(has(calls, 'INSERT INTO audit_log')).toBe(true)
    expect(has(calls, 'INSERT INTO notifikasi')).toBe(true)
    // Urutan dalam transaksi yang sama: kunci baris -> update -> update-row -> audit -> notifikasi.
    const idx = (frag: string) => calls.findIndex((c) => c.text.includes(frag))
    expect(idx('FOR UPDATE')).toBeLessThan(idx('UPDATE laporan'))
    expect(idx('UPDATE laporan')).toBeLessThan(idx('INSERT INTO laporan_update'))
    expect(idx('INSERT INTO laporan_update')).toBeLessThan(idx('INSERT INTO audit_log'))
    expect(idx('INSERT INTO audit_log')).toBeLessThan(idx('INSERT INTO notifikasi'))
    // Notifikasi sampai ke pelapor.
    const notif = calls.find((c) => c.text.includes('INSERT INTO notifikasi'))!
    expect(notif.values[0]).toBe('user-pelapor')
    expect(String(notif.values[1])).toContain('diverifikasi')
  })

  test('transisi ilegal (selesai -> diverifikasi) -> 422, tanpa mutasi', async () => {
    const { tx, calls } = createFakeTx([
      {
        match: 'FROM laporan WHERE id',
        rows: [{ id: '22222222-2222-4222-8222-222222222222', status: 'selesai', lokasi: 'Lab 3', pelapor_id: 'pel-1', petugas_id: 'staf-1' }],
      },
    ])
    let err: unknown
    try {
      await changeLaporanStatus(tx, { ...base, statusBaru: 'diverifikasi', pesan: 'Coba mundur.' })
    } catch (e) {
      err = e
    }
    expect((err as { status?: number }).status).toBe(422)
    expect((err as Error).message).toContain('tidak diizinkan')
    expect(has(calls, 'UPDATE laporan')).toBe(false)
    expect(has(calls, 'INSERT INTO laporan_update')).toBe(false)
  })

  test("ditolak tanpa alasan -> 400 VALIDATION_ERROR (CHECK skema ditegakkan di service)", async () => {
    const { tx, calls } = createFakeTx([
      {
        match: 'FROM laporan WHERE id',
        rows: [{ id: '22222222-2222-4222-8222-222222222222', status: 'diajukan', lokasi: 'Lab 3', pelapor_id: 'pel-1', petugas_id: null }],
      },
    ])
    let err: unknown
    try {
      await changeLaporanStatus(tx, { ...base, statusBaru: 'ditolak', pesan: 'Ditolak.' })
    } catch (e) {
      err = e
    }
    expect((err as { status?: number }).status).toBe(400)
    expect(has(calls, 'UPDATE laporan')).toBe(false)
  })

  test('ditindaklanjuti tanpa petugas -> 400 VALIDATION_ERROR (CHECK skema ditegakkan di service)', async () => {
    const { tx, calls } = createFakeTx([
      {
        match: 'FROM laporan WHERE id',
        rows: [{ id: '22222222-2222-4222-8222-222222222222', status: 'diverifikasi', lokasi: 'Lab 3', pelapor_id: 'pel-1', petugas_id: null }],
      },
    ])
    let err: unknown
    try {
      await changeLaporanStatus(tx, { ...base, statusBaru: 'ditindaklanjuti', pesan: 'Dikerjakan.' })
    } catch (e) {
      err = e
    }
    expect((err as { status?: number }).status).toBe(400)
    expect(has(calls, 'UPDATE laporan')).toBe(false)
  })
})
