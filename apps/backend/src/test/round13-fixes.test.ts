// SuperPNJ — Putaran 13 Fase 2 — test perbaikan backend.
// Cakupan:
// - Throttle: scope baru D11 (proker-tugas-ubah), D13
//   (proker-proposal-keputusan), notifikasi-read, notifikasi-read-all,
//   auth-logout (per-IP), auth-switch-role (per-user) — unit takeWriteSlot
//   per scope + HTTP 101x -> 429 tiap scope.
// - Seed: token_hash seed qr_token_event 'K7M4P9' = sha256Hex; TIDAK ADA
//   baris qr_token_event dengan token_hash NULL. (Seed TIDAK punya baris
//   sertifikat — diverifikasi grep db/seed.sql: 0 baris sertifikat —
//   jadi tidak ada yang di-backfill di seed untuk kode_verifikasi_hash.)
// - Race event-vs-B11: publish-vs-B11 berurutan + konkuren -> satu lolos,
//   lain 409 (FOR UPDATE fasilitas di publishEvent/updateEvent).
// - B07: fasilitas non-tersedia di dalam tx -> 409 (bukan disetujui).
// - Jalur event: create/publish/update ke fasilitas non-tersedia -> 409.
// - resolveAttachment: 'laporan-updates/<uuid>.jpg' yang ADA -> 201;
//   'dokumen/...' tetap 400.
// - POST qr-token: flag created — race 10x paralel -> tepat satu 201 +
//   sisanya 200 + token sama.
// - B13: return rusak -> PATCH tersedia -> maintenance AKTIF jadi 'batal'
//   + slot bisa dipinjam lagi.
// - CSV: "\n=2+2", "\v=2+2", "\f=2+2", "\u00A0=2+2" -> ter-prefix "'".
// - Telemetry limiter: evict kedaluwarsa dulu, counter aktif tidak di-evict.
//
// Route test via app.handle — tanpa buka port. Bun test. User/fasilitas/
// event dibuat BARU per file (UUID acak) supaya tidak berbenturan dengan
// file test lain (DB test dipakai bersama dalam satu run harness).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { app } from '../app'
import { getSql } from '../core/db'
import { sha256Hex } from '../core/crypto'
import { checkClientErrorRateLimit, resetClientErrorRateLimit } from '../core/logger'
import { s3 } from '../core/upload'
import { takeWriteSlot, WRITE_THROTTLE_LIMIT_PER_MINUTE } from '../lib/write-throttle'
import { buildRecapCsv } from '../modules/event/service'
import {
  KELAS_ID,
  buatMaintenance,
  buatPeminjaman,
  buatPeminjamanMenunggu,
  cleanupSessionTokens,
  kembalikan,
  putuskan,
  serahTerima,
  sessionCookie,
  skipDb,
} from '../modules/facility/facility.helpers.test'

type Json = Record<string, any>
const BASE = 'http://localhost'
const DAY = 24 * 3600 * 1000
const uid = () => crypto.randomUUID().slice(0, 8)

function wib(offsetMs = 0): { tanggal: string; jam: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(Date.now() + offsetMs))
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return { tanggal: `${g('year')}-${g('month')}-${g('day')}`, jam: `${g('hour')}:${g('minute')}` }
}

async function call(
  method: string,
  path: string,
  opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {},
) {
  const headers: Record<string, string> = { ...opts.headers }
  if (opts.cookie) headers.Cookie = opts.cookie
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await app.handle(
    new Request(`${BASE}${path}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
  )
  let json: Json | null = null
  try {
    json = (await res.json()) as Json
  } catch {
    json = null
  }
  return { status: res.status, json }
}

const dataOf = (json: Json | null): any => json?.data ?? null

// --- Fixture user/fasilitas baru (isolasi throttle + kuota antar file) ---
const R13_PANITIA = crypto.randomUUID()
const R13_MHS = crypto.randomUUID()
const R13_MHS2 = crypto.randomUUID()
const R13_PENGELOLA = crypto.randomUUID()
const R13_ORMAWA = crypto.randomUUID()
const R13_DOSEN = crypto.randomUUID()
const FAC_ID = crypto.randomUUID()
const FAC_KODE = `R13-${FAC_ID.slice(0, 8)}`
const FAC2_ID = crypto.randomUUID()
const FAC2_KODE = `R13-${FAC2_ID.slice(0, 8)}`
const FAC3_ID = crypto.randomUUID()
const FAC3_KODE = `R13-${FAC3_ID.slice(0, 8)}`

let panitiaCookie = ''
let mhsCookie = ''
let mhs2Cookie = ''
let pengelolaCookie = ''
let ormawaCookie = ''
let dosenCookie = ''
const myCookies: string[] = []
const createdEventIds: string[] = []

beforeAll(async () => {
  if (skipDb) return
  const sql = getSql()
  await sql`INSERT INTO fasilitas (id, kode, nama, jenis, gedung, kapasitas, status) VALUES
    (${FAC_ID}, ${FAC_KODE}, 'Ruang Uji R13', 'ruang_kelas', 'Gedung TI', 30, 'tersedia'),
    (${FAC2_ID}, ${FAC2_KODE}, 'Ruang Nonaktif R13', 'ruang_kelas', 'Gedung TI', 30, 'nonaktif'),
    (${FAC3_ID}, ${FAC3_KODE}, 'Ruang Uji R13-B07', 'ruang_kelas', 'Gedung TI', 30, 'tersedia')
    ON CONFLICT (kode) DO NOTHING`
  const users: Array<[string, string, string, string]> = [
    [R13_PANITIA, 'R13 Panitia', `r13-panitia-${uid()}@demo.pnj.ac.id`, 'panitia_event'],
    [R13_MHS, 'R13 Mahasiswa', `r13-mhs-${uid()}@demo.pnj.ac.id`, 'mahasiswa'],
    [R13_MHS2, 'R13 Mahasiswa 2', `r13-mhs2-${uid()}@demo.pnj.ac.id`, 'mahasiswa'],
    [R13_PENGELOLA, 'R13 Pengelola', `r13-pengelola-${uid()}@demo.pnj.ac.id`, 'pengelola_fasilitas'],
    [R13_ORMAWA, 'R13 Ormawa', `r13-ormawa-${uid()}@demo.pnj.ac.id`, 'pengurus_ormawa'],
    [R13_DOSEN, 'R13 Dosen', `r13-dosen-${uid()}@demo.pnj.ac.id`, 'dosen'],
  ]
  for (const [id, nama, email, role] of users) {
    await sql`INSERT INTO users (id, nama, email, password_hash, role_aktif)
      VALUES (${id}, ${nama}, ${email}, 'TEST-FIXTURE-NO-LOGIN', ${role})
      ON CONFLICT (email) DO NOTHING`
    await sql`INSERT INTO pengguna_peran (user_id, role, aktif) VALUES (${id}, ${role}, TRUE)
      ON CONFLICT DO NOTHING`
  }
  await sql`INSERT INTO mahasiswa (user_id, nim, prodi, kelas_id, angkatan) VALUES
    (${R13_MHS}, ${`R13${uid()}`}, 'Teknik Informatika', ${KELAS_ID}, 2026),
    (${R13_MHS2}, ${`R13${uid()}`}, 'Teknik Informatika', ${KELAS_ID}, 2026)
    ON CONFLICT (nim) DO NOTHING`
  panitiaCookie = await sessionCookie(R13_PANITIA, 'panitia_event')
  mhsCookie = await sessionCookie(R13_MHS, 'mahasiswa')
  mhs2Cookie = await sessionCookie(R13_MHS2, 'mahasiswa')
  pengelolaCookie = await sessionCookie(R13_PENGELOLA, 'pengelola_fasilitas')
  ormawaCookie = await sessionCookie(R13_ORMAWA, 'pengurus_ormawa')
  dosenCookie = await sessionCookie(R13_DOSEN, 'dosen')
  myCookies.push(panitiaCookie, mhsCookie, mhs2Cookie, pengelolaCookie, ormawaCookie, dosenCookie)
})

afterAll(async () => {
  try {
    const sql = getSql()
    await sql`DELETE FROM room_reservations WHERE room_id IN (${FAC_ID}, ${FAC2_ID}, ${FAC3_ID})`
    await sql`DELETE FROM peminjaman WHERE fasilitas_id IN (${FAC_ID}, ${FAC2_ID}, ${FAC3_ID})`
    await sql`DELETE FROM jadwal_maintenance WHERE fasilitas_id IN (${FAC_ID}, ${FAC2_ID}, ${FAC3_ID})`
    await sql`DELETE FROM fasilitas WHERE id IN (${FAC_ID}, ${FAC2_ID}, ${FAC3_ID})`
    await sql`DELETE FROM event WHERE judul LIKE 'R13-%'`
    await sql`DELETE FROM laporan WHERE deskripsi LIKE 'R13-%'`
    await sql`DELETE FROM mahasiswa WHERE user_id IN (${R13_MHS}, ${R13_MHS2})`
    await sql`DELETE FROM users WHERE id IN (${R13_PANITIA}, ${R13_MHS}, ${R13_MHS2}, ${R13_PENGELOLA}, ${R13_ORMAWA}, ${R13_DOSEN})`
  } catch {
    // best-effort
  }
  await cleanupSessionTokens(myCookies)
})

function eventPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const d = wib(7 * DAY)
  return {
    judul: `R13-Event-${uid()}`,
    deskripsi: 'Event untuk test putaran 13',
    tanggal: d.tanggal,
    jam_mulai: '10:00',
    jam_selesai: '12:00',
    kuota: 10,
    ...overrides,
  }
}

async function createDraft(cookie: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const created = await call('POST', '/api/v1/events', { cookie, body: eventPayload(overrides) })
  expect(created.status).toBe(201)
  const id = dataOf(created.json)?.id as string
  createdEventIds.push(id)
  return id
}

// ---------------------------------------------------------------------------
// Throttle — unit scope baru putaran 13
// ---------------------------------------------------------------------------
describe('R13 throttle — unit scope baru (100 lolos, ke-101 ditolak)', () => {
  test.each([
    'proker-tugas-ubah',
    'proker-proposal-keputusan',
    'notifikasi-read',
    'notifikasi-read-all',
    'auth-logout',
    'auth-switch-role',
  ] as const)('scope %s: 100 slot diizinkan, ke-101 ditolak, user/scope lain tidak terdampak', (scope) => {
    const u = `r13-unit-${uid()}`
    for (let i = 0; i < WRITE_THROTTLE_LIMIT_PER_MINUTE; i++) {
      expect(takeWriteSlot(u, scope).allowed).toBe(true)
    }
    const denied = takeWriteSlot(u, scope)
    expect(denied.allowed).toBe(false)
    expect(denied.retryAfterSec).toBeGreaterThan(0)
    expect(takeWriteSlot(`r13-unit-lain-${uid()}`, scope).allowed).toBe(true)
    expect(takeWriteSlot(u, 'laporan').allowed).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Throttle — HTTP 101x -> 429 tiap scope baru
// ---------------------------------------------------------------------------
describe('R13 throttle — HTTP 101x -> 429 (D11, D13, notifikasi, auth)', () => {
  test.skipIf(skipDb)('D11 PATCH /tugas-proker/:id 101x -> ke-101 429', async () => {
    const tugasId = crypto.randomUUID()
    let last = 0
    for (let i = 0; i < 101; i++) {
      const r = await call('PATCH', `/api/v1/tugas-proker/${tugasId}`, {
        cookie: ormawaCookie,
        body: { status: 'selesai' },
      })
      last = r.status
    }
    expect(last).toBe(429)
  })

  test.skipIf(skipDb)('D13 POST /proker/:id/proposal/keputusan 101x -> ke-101 429', async () => {
    const prokerId = crypto.randomUUID()
    let last = 0
    for (let i = 0; i < 101; i++) {
      const r = await call('POST', `/api/v1/proker/${prokerId}/proposal/keputusan`, {
        cookie: dosenCookie,
        body: { keputusan: 'setuju' },
      })
      last = r.status
    }
    expect(last).toBe(429)
  })

  test.skipIf(skipDb)('C10 PATCH /notifications/:id/read 101x -> ke-101 429', async () => {
    const sql = getSql()
    const notifId = crypto.randomUUID()
    await sql`INSERT INTO notifikasi (id, user_id, judul, isi, tipe, referensi_modul, referensi_id)
      VALUES (${notifId}, ${R13_MHS}, 'R13 notif', 'R13 isi', 'sistem', 'Core', ${crypto.randomUUID()})`
    let last = 0
    for (let i = 0; i < 101; i++) {
      const r = await call('PATCH', `/api/v1/notifications/${notifId}/read`, { cookie: mhsCookie })
      if (i === 0) expect(r.status).toBe(200)
      last = r.status
    }
    expect(last).toBe(429)
    // User lain tidak terdampak: read-all-nya sendiri masih jalan (scope lain).
    const other = await call('POST', '/api/v1/notifications/read-all', { cookie: mhs2Cookie })
    expect(other.status).toBe(200)
  })

  test.skipIf(skipDb)('C11 POST /notifications/read-all 101x -> ke-101 429', async () => {
    let last = 0
    for (let i = 0; i < 101; i++) {
      const r = await call('POST', '/api/v1/notifications/read-all', { cookie: mhs2Cookie })
      if (i === 0) expect(r.status).toBe(200)
      last = r.status
    }
    expect(last).toBe(429)
  })

  test.skipIf(skipDb)('POST /auth/logout 101x (satu IP) -> ke-101 429', async () => {
    // Logout idempotent: 100x pertama 200, ke-101 429. IP diisolasi via
    // header x-real-ip supaya tidak memakai bucket 'unknown' bersama test lain.
    // SATU SESI SEGAR PER PANGGILAN (bukan satu cookie dipakai ulang):
    // derive auth (core/auth.ts) "bocor" ke /auth/logout dan 401 'Sesi tidak
    // valid' bila cookie-nya sudah dicabut logout sebelumnya — perilaku lama
    // (bypass derive ada untuk /login, belum untuk /logout; service.logout
    // sendiri idempotent, tapi derive mendahului handler). Mengubah derive
    // H-1 terlalu berisiko — dicatat sebagai temuan pasca-final, bukan
    // diperbaiki di sini. Throttle per-IP tetap teruji: semua sesi dari
    // IP yang sama mengisi bucket yang sama.
    let last = 0
    for (let i = 0; i < 101; i++) {
      const fresh = await sessionCookie(R13_MHS2, 'mahasiswa')
      myCookies.push(fresh)
      const r = await call('POST', '/api/v1/auth/logout', { cookie: fresh, headers: { 'x-real-ip': '10.13.13.1' } })
      if (i === 0) expect(r.status).toBe(200)
      last = r.status
    }
    expect(last).toBe(429)
  })

  test.skipIf(skipDb)('POST /auth/switch-role 101x (peran sama) -> ke-101 429', async () => {
    let last = 0
    for (let i = 0; i < 101; i++) {
      const r = await call('POST', '/api/v1/auth/switch-role', { cookie: mhsCookie, body: { role: 'mahasiswa' } })
      if (i === 0) expect(r.status).toBe(200)
      last = r.status
    }
    expect(last).toBe(429)
  })
})

// ---------------------------------------------------------------------------
// Seed — token_hash baris seed qr_token_event terisi
// ---------------------------------------------------------------------------
describe('R13 seed — token_hash seed K7M4P9 terisi, tanpa baris hash NULL', () => {
  test.skipIf(skipDb)('seed qr_token_event K7M4P9 punya token_hash = sha256Hex + 0 baris hash NULL', async () => {
    const sql = getSql()
    const rows = (await sql`SELECT token, token_hash FROM qr_token_event WHERE token = 'K7M4P9'`) as Array<{
      token: string
      token_hash: string | null
    }>
    expect(rows.length).toBeGreaterThanOrEqual(1)
    expect(rows[0]?.token_hash).toBe(sha256Hex('K7M4P9'))
    const nulls = (await sql`SELECT count(*)::int AS n FROM qr_token_event WHERE token_hash IS NULL`) as Array<{ n: number }>
    expect(nulls[0]?.n).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Race event-vs-B11: publish vs maintenance
// ---------------------------------------------------------------------------
describe('R13 race — publishEvent vs B11 maintenance', () => {
  test.skipIf(skipDb)('berurutan: maintenance dulu -> publish 409', async () => {
    const d = wib(7 * DAY)
    const slot = { tanggal: d.tanggal, jam_mulai: '10:00', jam_selesai: '12:00' }
    const eventId = await createDraft(panitiaCookie, { ruangan_id: FAC_ID, ...slot })
    const maint = await buatMaintenance(pengelolaCookie, FAC_ID, { ...slot, alasan: 'R13 maint dulu' })
    expect(maint.status).toBe(201)
    const pub = await call('POST', `/api/v1/events/${eventId}/publish`, { cookie: panitiaCookie })
    expect(pub.status).toBe(409)
  })

  test.skipIf(skipDb)('konkuren: publish + B11 paralel -> satu lolos, lain 409', async () => {
    const d = wib(8 * DAY)
    const slot = { tanggal: d.tanggal, jam_mulai: '10:00', jam_selesai: '12:00' }
    const eventId = await createDraft(panitiaCookie, { ruangan_id: FAC_ID, ...slot })
    const [pub, maint] = await Promise.all([
      call('POST', `/api/v1/events/${eventId}/publish`, { cookie: panitiaCookie }),
      buatMaintenance(pengelolaCookie, FAC_ID, { ...slot, alasan: 'R13 maint balapan' }),
    ])
    const stats = [pub.status, maint.status].sort()
    expect(stats.filter((s) => s === 200 || s === 201)).toHaveLength(1)
    expect(stats).toContain(409)
  })
})

// ---------------------------------------------------------------------------
// B07 + jalur event: fasilitas non-tersedia -> 409
// ---------------------------------------------------------------------------
describe('R13 status fasilitas — B07 + jalur event menolak non-tersedia', () => {
  test.skipIf(skipDb)('B07: fasilitas maintenance -> putuskan disetujui 409, status tetap menunggu', async () => {
    const d = wib(10 * DAY)
    const slot = { tanggal: d.tanggal, jam_mulai: '10:00', jam_selesai: '12:00' }
    const pid = await buatPeminjamanMenunggu(mhsCookie, { fasilitas_id: FAC3_ID, ...slot, keperluan: 'R13 B07', jumlah_orang: 3 })
    const sql = getSql()
    try {
      await sql`UPDATE fasilitas SET status = 'maintenance' WHERE id = ${FAC3_ID}`
      const r = await putuskan(pengelolaCookie, pid, 'disetujui')
      expect(r.status).toBe(409)
      const row = (await sql`SELECT status FROM peminjaman WHERE id = ${pid}`) as Array<{ status: string }>
      expect(row[0]?.status).toBe('menunggu')
    } finally {
      await sql`UPDATE fasilitas SET status = 'tersedia' WHERE id = ${FAC3_ID}`
    }
  })

  test.skipIf(skipDb)('createEvent ke fasilitas nonaktif -> 409', async () => {
    const r = await call('POST', '/api/v1/events', { cookie: panitiaCookie, body: eventPayload({ ruangan_id: FAC2_ID }) })
    expect(r.status).toBe(409)
  })

  test.skipIf(skipDb)('publishEvent saat fasilitas maintenance -> 409', async () => {
    // Slot hari ke-9 (bukan ke-7): test race di atas sudah membuat maintenance
    // aktif FAC_ID di slot hari ke-7 — draft di slot itu akan 409 di create.
    const d = wib(9 * DAY)
    const eventId = await createDraft(panitiaCookie, { ruangan_id: FAC_ID, tanggal: d.tanggal, jam_mulai: '10:00', jam_selesai: '12:00' })
    const sql = getSql()
    await sql`UPDATE fasilitas SET status = 'maintenance' WHERE id = ${FAC_ID}`
    try {
      const pub = await call('POST', `/api/v1/events/${eventId}/publish`, { cookie: panitiaCookie })
      expect(pub.status).toBe(409)
    } finally {
      await sql`UPDATE fasilitas SET status = 'tersedia' WHERE id = ${FAC_ID}`
    }
  })

  test.skipIf(skipDb)('updateEvent geser ke fasilitas nonaktif -> 409', async () => {
    // Slot hari ke-11 (alasan sama seperti test publish di atas).
    const d = wib(11 * DAY)
    const eventId = await createDraft(panitiaCookie, { ruangan_id: FAC_ID, tanggal: d.tanggal, jam_mulai: '10:00', jam_selesai: '12:00' })
    const r = await call('PATCH', `/api/v1/events/${eventId}`, { cookie: panitiaCookie, body: { ruangan_id: FAC2_ID } })
    expect(r.status).toBe(409)
  })
})

// ---------------------------------------------------------------------------
// resolveAttachment — prefix laporan-updates/
// ---------------------------------------------------------------------------
describe('R13 resolveAttachment — prefix laporan-updates/ diterima', () => {
  test.skipIf(skipDb)("key 'laporan-updates/<uuid>.jpg' yang ADA di MinIO -> 201", async () => {
    const key = `laporan-updates/${crypto.randomUUID()}.jpg`
    await s3.write(key, new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])]), { type: 'image/png' })
    const r = await call('POST', '/api/v1/laporan/', {
      cookie: mhsCookie,
      body: { kategori: 'lainnya', lokasi: 'R13 Lokasi', deskripsi: 'R13 key updates ada', foto_url: key },
    })
    expect(r.status).toBe(201)
    expect(dataOf(r.json)?.foto_url).toBe(key)
  })

  test.skipIf(skipDb)("key 'dokumen/...' tetap 400", async () => {
    const r = await call('POST', '/api/v1/laporan/', {
      cookie: mhsCookie,
      body: { kategori: 'lainnya', lokasi: 'R13 Lokasi', deskripsi: 'R13 prefix dokumen', foto_url: `dokumen/${crypto.randomUUID()}.jpg` },
    })
    expect(r.status).toBe(400)
  })
})

// ---------------------------------------------------------------------------
// POST qr-token — flag created: race paralel tepat satu 201
// ---------------------------------------------------------------------------
describe('R13 qr-token — race paralel tepat satu 201 + sisanya 200 + token sama', () => {
  test.skipIf(skipDb)('10x POST qr-token paralel -> 1x 201, 9x 200, token sama', async () => {
    const d = wib(7 * DAY)
    const created = await call('POST', '/api/v1/events', {
      cookie: panitiaCookie,
      body: { judul: `R13-Event-QR-${uid()}`, deskripsi: 'R13 QR race', tanggal: d.tanggal, jam_mulai: '10:00', jam_selesai: '12:00', kuota: 10 },
    })
    expect(created.status).toBe(201)
    const eventId = dataOf(created.json)?.id as string
    createdEventIds.push(eventId)
    const pub = await call('POST', `/api/v1/events/${eventId}/publish`, { cookie: panitiaCookie })
    expect(pub.status).toBe(200)
    const results = await Promise.all(
      Array.from({ length: 10 }, () => call('POST', `/api/v1/events/${eventId}/qr-token`, { cookie: panitiaCookie })),
    )
    const stats = results.map((r) => r.status)
    expect(stats.filter((s) => s === 201)).toHaveLength(1)
    expect(stats.filter((s) => s === 200)).toHaveLength(9)
    const tokens = new Set(results.map((r) => dataOf(r.json)?.token as string))
    expect(tokens.size).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// B13 — PATCH ke tersedia membatalkan maintenance aktif
// ---------------------------------------------------------------------------
describe('R13 B13 — pulih ke tersedia membatalkan maintenance aktif', () => {
  test.skipIf(skipDb)('return rusak -> PATCH status -> maintenance batal + slot bisa dipinjam', async () => {
    const d = wib(14 * DAY)
    const slot = { tanggal: d.tanggal, jam_mulai: '10:00', jam_selesai: '12:00' }
    const pid = await buatPeminjamanMenunggu(mhsCookie, { fasilitas_id: FAC_ID, ...slot, keperluan: 'R13 rusak', jumlah_orang: 5 })
    expect((await putuskan(pengelolaCookie, pid, 'disetujui')).status).toBe(200)
    expect((await serahTerima(pengelolaCookie, pid)).status).toBe(200)
    expect((await kembalikan(pengelolaCookie, pid, 'rusak parah, layar pecah')).status).toBe(200)
    const sql = getSql()
    const maintSebelum = (await sql`SELECT id, status FROM jadwal_maintenance
      WHERE fasilitas_id = ${FAC_ID} AND status = 'aktif' AND deleted_at IS NULL`) as Array<{ id: string; status: string }>
    expect(maintSebelum.length).toBeGreaterThanOrEqual(1)
    const pulih = await call('PATCH', `/api/v1/fasilitas/${FAC_ID}/status`, { cookie: pengelolaCookie, body: { status: 'tersedia' } })
    expect(pulih.status).toBe(200)
    expect(dataOf(pulih.json)?.status).toBe('tersedia')
    const maintSesudah = (await sql`SELECT id, status FROM jadwal_maintenance
      WHERE fasilitas_id = ${FAC_ID} AND status = 'aktif' AND deleted_at IS NULL`) as Array<{ id: string; status: string }>
    expect(maintSesudah.length).toBe(0)
    const batal = (await sql`SELECT count(*)::int AS n FROM jadwal_maintenance
      WHERE fasilitas_id = ${FAC_ID} AND status = 'batal'`) as Array<{ n: number }>
    expect(batal[0]?.n).toBeGreaterThanOrEqual(1)
    const lagi = await buatPeminjaman(mhsCookie, { fasilitas_id: FAC_ID, tanggal: d.tanggal, jam_mulai: '13:00', jam_selesai: '14:00', keperluan: 'R13 sesudah pulih', jumlah_orang: 5 }, crypto.randomUUID())
    expect(lagi.status).toBe(201)
  })
})

// ---------------------------------------------------------------------------
// CSV — whitespace penuh sebelum karakter formula
// ---------------------------------------------------------------------------
describe('R13 CSV — whitespace penuh (\\n \\v \\f NBSP) sebelum formula', () => {
  const recap = (nama: string) => ({
    eventId: 'ev-r13',
    judul: 'Event R13',
    kuota: 10,
    terdaftar: 1,
    hadir: 0,
    waitingList: 0,
    batal: 0,
    sisaKuota: 9,
    sertifikatTerbit: 0,
    pendaftar: [{ registrasiId: 'r1', namaPeserta: nama, status: 'terdaftar' as const, registeredAt: '2026-11-28T00:00:00.000Z' }],
    sertifikat: [],
  })
  test.each(['\n=2+2', '\v=2+2', '\f=2+2', ' =2+2'])('nama %p -> CSV berisi prefix kutip tunggal', (nama) => {
    const csv = buildRecapCsv(recap(nama) as never)
    expect(csv).toContain(`"'${nama}"`)
    expect(csv).not.toContain(`"${nama}"`)
  })
})

// ---------------------------------------------------------------------------
// Telemetry limiter — evict kedaluwarsa dulu, counter aktif tidak di-evict
// ---------------------------------------------------------------------------
describe('R13 telemetry — checkClientErrorRateLimit evict kedaluwarsa dulu', () => {
  test('map penuh: IP baru ditolak (counter aktif tidak di-evict); setelah jendela lewat, IP baru lolos', () => {
    resetClientErrorRateLimit()
    const t0 = Date.now()
    const ips = Array.from({ length: 1000 }, (_, i) => `10.13.0.${i % 250}.${Math.floor(i / 250)}`)
    // Isi 1000 entri aktif (1 hit tiap IP, di bawah batas 10/menit).
    for (const ip of ips) {
      expect(checkClientErrorRateLimit(ip, t0)).toBe(true)
    }
    // IP baru saat map penuh + tidak ada entri kedaluwarsa -> ditolak.
    expect(checkClientErrorRateLimit('10.13.99.99', t0)).toBe(false)
    // Counter IP aktif TIDAK di-evict: IP pertama masih terhitung — 9 hit
    // lagi lolos (total 10), hit ke-11 ditolak.
    for (let i = 0; i < 9; i++) {
      expect(checkClientErrorRateLimit(ips[0]!, t0)).toBe(true)
    }
    expect(checkClientErrorRateLimit(ips[0]!, t0)).toBe(false)
    // Jendela lewat (61 detik): entri lama kedaluwarsa -> di-evict, IP baru lolos.
    expect(checkClientErrorRateLimit('10.13.99.99', t0 + 61_000)).toBe(true)
    resetClientErrorRateLimit()
  })
})
