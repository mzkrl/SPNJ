// SuperPNJ — core/notifications.test.ts — test Core Notification TANPA DB live.
// Strategi: fake `tx` (template-tag) yang merekam pernyataan SQL + mengembalikan
// baris canned per pola SQL. Ini menguji KONTRAK: event -> INSERT notifikasi,
// gerbang C104, urutan audit+notifikasi dalam satu transaksi — tanpa Postgres.
// Verifikasi live-DB (eksekusi nyata) adalah bagian spike Sprint 0 di VPS.

import { afterAll, describe, expect, test } from 'bun:test'
import {
  dispatchDomainEvent,
  changeLaporanStatus,
  insertNotification,
  type Tx,
} from './notifications'
import {
  cleanupSessionTokens,
  reqJson,
  sessionCookie,
  skipDb,
  skipRoutes,
  uuid,
} from '../modules/facility/facility.helpers.test'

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

// ---------------------------------------------------------------------------
// LIVE-DB: C09/C10/C11 — satu sumber (walkthrough 28 Nov 2026, defect #12
// + dugaan fasilitas D19 "Tandai Dibaca tidak tersimpan").
// Route test via app.handle — tanpa buka port. Bun test.
// - Pengguna TERISOLASI per test (baris users + pengguna_peran baru):
//   file test lain (library/facility/...) JUGA menulis notifikasi untuk
//   user fixture bersama (mis. BukuDipinjam untuk MHS2) — hitung absolut
//   atas user bersama akan flake. User baru = tidak ada penulis lain.
// - Sesi dibuat via sessionCookie (tanpa rotasi — lihat helper).
// ---------------------------------------------------------------------------

type SqlFn = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Array<Record<string, unknown>>>

async function probeNotifications(): Promise<{ appOk: boolean; routes: boolean; db: boolean; tables: boolean }> {
  const p = { appOk: false, routes: false, db: false, tables: false }
  let app: { handle: (req: Request) => Promise<Response> } | null = null
  try {
    const mod = (await import('../app')) as { app: { handle: (req: Request) => Promise<Response> } }
    app = mod.app
    p.appOk = true
  } catch {
    return p
  }
  try {
    const res = await app.handle(new Request('http://localhost/api/v1/notifications'))
    p.routes = res.status !== 404
  } catch {
    p.routes = false
  }
  try {
    const { pingDb, getSql } = (await import('./db')) as typeof import('./db')
    p.db = await pingDb()
    if (!p.db) return p
    const sql = getSql() as unknown as SqlFn
    const tables = await sql`SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN ('notifikasi')`
    const have = new Set(tables.map((r) => String(r.table_name)))
    p.tables = have.has('notifikasi')
  } catch {
    p.db = false
  }
  return p
}

const probeLive = await probeNotifications()
const skipNotifDb = skipRoutes || skipDb || !probeLive.appOk || !probeLive.routes || !probeLive.db || !probeLive.tables

const notifUserIds: string[] = []
const notifCookies: string[] = []

async function getSqlFn(): Promise<SqlFn> {
  const { getSql } = (await import('./db')) as typeof import('./db')
  return getSql() as unknown as SqlFn
}

/** Pengguna baru (terisolasi) + sesi mahasiswa — tidak dipakai file test lain. */
async function buatPenggunaNotif(): Promise<{ userId: string; cookie: string }> {
  const sql = await getSqlFn()
  const userId = uuid()
  const email = `notifikasi-uji-${userId.slice(0, 8)}@test.local`
  await sql`INSERT INTO users (id, nama, email, password_hash, role_aktif)
    VALUES (${userId}, 'Notifikasi Uji', ${email}, 'x', 'mahasiswa')`
  await sql`INSERT INTO pengguna_peran (user_id, role, aktif)
    VALUES (${userId}, 'mahasiswa', TRUE)`
  const cookie = await sessionCookie(userId, 'mahasiswa')
  notifUserIds.push(userId)
  notifCookies.push(cookie)
  return { userId, cookie }
}

/** Sisipkan n notifikasi belum dibaca untuk user itu; kembalikan id-nya. */
async function buatNotifikasi(userId: string, n: number): Promise<string[]> {
  const sql = await getSqlFn()
  const ids: string[] = []
  for (let i = 0; i < n; i++) {
    const id = uuid()
    await sql`INSERT INTO notifikasi (id, user_id, judul, isi, tipe, referensi_modul, referensi_id, kanal)
      VALUES (${id}, ${userId}, ${`Notifikasi uji ${i + 1}`}, 'Isi uji.', 'sistem', 'Core', ${uuid()}, 'in_app')`
    ids.push(id)
  }
  return ids
}

function notifListOf(body: unknown): Array<Record<string, unknown>> {
  return ((body as { data?: Array<Record<string, unknown>> } | null)?.data ?? []) as Array<Record<string, unknown>>
}

function notifDataOf(body: unknown): Record<string, unknown> {
  return ((body as { data?: Record<string, unknown> } | null)?.data ?? {}) as Record<string, unknown>
}

function notifMetaOf(body: unknown): Record<string, unknown> {
  return ((body as { meta?: Record<string, unknown> } | null)?.meta ?? {}) as Record<string, unknown>
}

afterAll(async () => {
  try {
    const sql = await getSqlFn()
    for (const id of notifUserIds) {
      // CASCADE menghapus sessions + pengguna_peran + notifikasi user itu.
      await sql`DELETE FROM users WHERE id = ${id}`
    }
  } catch {
    // best-effort
  }
  await cleanupSessionTokens(notifCookies)
})

describe('C09/C11 — satu sumber: lonceng/Dashboard vs halaman /notifikasi (defect #12)', () => {
  test.skipIf(skipNotifDb)('query Dashboard, query halaman, dan unread-count sepakat', async () => {
    const { userId, cookie } = await buatPenggunaNotif()
    const lain = await buatPenggunaNotif()
    const ids = await buatNotifikasi(userId, 3)

    // Query PERSIS yang dipakai Dashboard (sudah_dibaca=false + sort).
    const dash = await reqJson('/api/v1/notifications?sudah_dibaca=false&per_page=5&sort=-created_at', {
      headers: { cookie },
    })
    expect(dash.status).toBe(200)
    const dashItems = notifListOf(dash.body)
    expect(dashItems.length).toBe(3)
    expect(notifMetaOf(dash.body).total).toBe(3)
    expect(ids.every((id) => dashItems.some((n) => n.id === id))).toBe(true)

    // Query PERSIS yang dipakai halaman /notifikasi (tanpa filter).
    const page = await reqJson('/api/v1/notifications?page=1&per_page=20', { headers: { cookie } })
    expect(page.status).toBe(200)
    const pageItems = notifListOf(page.body)
    expect(pageItems.length).toBe(3)
    expect(ids.every((id) => pageItems.some((n) => n.id === id))).toBe(true)

    // Filter sudah dibaca (belum ada yang dibaca) -> kosong.
    const sudah = await reqJson('/api/v1/notifications?sudah_dibaca=true', { headers: { cookie } })
    expect(sudah.status).toBe(200)
    expect(notifListOf(sudah.body).length).toBe(0)

    // Unread-count: angka yang sama dengan meta.total Dashboard.
    const count = await reqJson('/api/v1/notifications/unread-count', { headers: { cookie } })
    expect(count.status).toBe(200)
    expect(notifDataOf(count.body).unread_count).toBe(3)

    // Isolasi: pengguna lain tidak melihat satu pun.
    const pageLain = await reqJson('/api/v1/notifications?page=1&per_page=20', { headers: { cookie: lain.cookie } })
    expect(pageLain.status).toBe(200)
    expect(notifListOf(pageLain.body).length).toBe(0)
    const countLain = await reqJson('/api/v1/notifications/unread-count', { headers: { cookie: lain.cookie } })
    expect(notifDataOf(countLain.body).unread_count).toBe(0)
  })

  test.skipIf(skipNotifDb)('C10 — tandai satu dibaca BERTAHAN di GET berikutnya (dugaan fasilitas D19)', async () => {
    const { userId, cookie } = await buatPenggunaNotif()
    const ids = await buatNotifikasi(userId, 3)
    const target = ids[0]!

    const marked = await reqJson(`/api/v1/notifications/${target}/read`, {
      method: 'PATCH',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{}',
    })
    expect(marked.status).toBe(200)
    expect(notifDataOf(marked.body).sudah_dibaca).toBe(true)
    expect(notifDataOf(marked.body).dibaca_at).not.toBeNull()

    // GET ulang (request baru, bukan state in-memory): tetap terbaca.
    const page1 = await reqJson('/api/v1/notifications?page=1&per_page=20', { headers: { cookie } })
    expect(page1.status).toBe(200)
    const item1 = notifListOf(page1.body).find((n) => n.id === target)
    expect(item1?.sudah_dibaca).toBe(true)
    const page2 = await reqJson('/api/v1/notifications?page=1&per_page=20', { headers: { cookie } })
    expect(notifListOf(page2.body).find((n) => n.id === target)?.sudah_dibaca).toBe(true)

    // Unread-count turun 3 -> 2 dan TIDAK kembali ke 3.
    const count = await reqJson('/api/v1/notifications/unread-count', { headers: { cookie } })
    expect(notifDataOf(count.body).unread_count).toBe(2)
    const belum = await reqJson('/api/v1/notifications?sudah_dibaca=false', { headers: { cookie } })
    expect(notifListOf(belum.body).length).toBe(2)
    expect(notifListOf(belum.body).some((n) => n.id === target)).toBe(false)

    // Tandai milik pengguna lain -> 404 (bukan 403 — tidak membocorkan).
    const lain = await buatPenggunaNotif()
    const foreign = await reqJson(`/api/v1/notifications/${target}/read`, {
      method: 'PATCH',
      headers: { cookie: lain.cookie, 'content-type': 'application/json' },
      body: '{}',
    })
    expect(foreign.status).toBe(404)
  })

  test.skipIf(skipNotifDb)('C11 — tandai semua dibaca BERTAHAN; list tetap menampilkan semuanya', async () => {
    const { userId, cookie } = await buatPenggunaNotif()
    const ids = await buatNotifikasi(userId, 3)

    const all = await reqJson('/api/v1/notifications/read-all', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{}',
    })
    expect(all.status).toBe(200)
    expect(notifDataOf(all.body).updated).toBe(3)

    const count = await reqJson('/api/v1/notifications/unread-count', { headers: { cookie } })
    expect(notifDataOf(count.body).unread_count).toBe(0)

    // List TANPA filter tetap menampilkan ketiganya — sekarang sudah dibaca.
    const page = await reqJson('/api/v1/notifications?page=1&per_page=20', { headers: { cookie } })
    expect(page.status).toBe(200)
    const items = notifListOf(page.body)
    expect(items.length).toBe(3)
    expect(ids.every((id) => items.some((n) => n.id === id && n.sudah_dibaca === true))).toBe(true)
  })
})

