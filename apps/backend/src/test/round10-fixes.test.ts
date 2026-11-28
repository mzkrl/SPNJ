// SuperPNJ — Putaran 10 Fase 2 — test perbaikan backend.
// Cakupan: limiter /health/ready (security #1), throttle tulis per-user
// (security #2), expires_at API key (security #3, di api-keys.test.ts),
// E04 self-conflict (MEDIUM-1), B09 bebaskan reservasi (MEDIUM-2),
// B11 re-check + EXCLUDE 017 (MEDIUM-3), B05 re-check status (LOW-1),
// 40P01/55P03 -> 503 tanpa konflik nyata (LOW-2), 55P03 -> 503
// (LOW-3), B11 tanggal lampau + race token QR (LOW-4).
//
// Route test via app.handle — tanpa buka port. Bun test.
// Fasilitas dibuat BARU per file (UUID acak) + tanggal jauh (+40 hari dst.)
// supaya tidak berbenturan dengan slot file test lain (DB test dipakai
// bersama dalam satu run harness, bukan reset per test).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { app } from '../app'
import { getSql } from '../core/db'
import { AppError, mapPgError } from '../errors'
import { takeWriteSlot, WRITE_THROTTLE_LIMIT_PER_MINUTE } from '../lib/write-throttle'
import { sha256 } from '../core/auth'
import { updateEvent as updateEventService } from '../modules/event/service'
import {
  MHS_USER_ID,
  PENGELOLA_USER_ID,
  buatMaintenance,
  buatPeminjaman,
  cleanupSessionTokens,
  kembalikan,
  putuskan,
  serahTerima,
  sessionCookie,
  skipDb,
  uuid,
} from '../modules/facility/facility.helpers.test'

type Json = Record<string, any>
const BASE = 'http://localhost'

const COOKIE = {
  panitia: Bun.env.SUPERPNJ_TEST_COOKIE_PANITIA ?? '',
  mahasiswa: Bun.env.SUPERPNJ_TEST_COOKIE_MAHASISWA ?? '',
  mahasiswa2: Bun.env.SUPERPNJ_TEST_COOKIE_MAHASISWA_2 ?? '',
} as const

const FAC_ID = crypto.randomUUID()
const FAC_KODE = `R10-${FAC_ID.slice(0, 8)}`

/** Jam/tanggal WIB — tanggal future jauh dari slot file test lain. */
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
const DAY = 24 * 3600 * 1000
const uid = () => crypto.randomUUID().slice(0, 8)

async function call(
  method: string,
  path: string,
  opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {},
) {
  const headers: Record<string, string> = { ...opts.headers }
  if (opts.cookie) headers.Cookie = `__Host-sid=${opts.cookie}`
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
  return { status: res.status, json, headers: res.headers }
}

const dataOf = (json: Json | null): any => json?.data ?? null

let mhsCookie = ''
let pengelolaCookie = ''
const myCookies: string[] = []

beforeAll(async () => {
  if (skipDb) return
  const sql = getSql()
  await sql`INSERT INTO fasilitas (id, kode, nama, jenis, gedung, kapasitas, status) VALUES
    (${FAC_ID}, ${FAC_KODE}, 'Ruang Uji R10', 'ruang_kelas', 'Gedung TI', 30, 'tersedia')
    ON CONFLICT (kode) DO NOTHING`
  mhsCookie = await sessionCookie(MHS_USER_ID, 'mahasiswa')
  pengelolaCookie = await sessionCookie(PENGELOLA_USER_ID, 'pengelola_fasilitas')
  myCookies.push(mhsCookie, pengelolaCookie)
})

afterAll(async () => {
  try {
    const sql = getSql()
    await sql`DELETE FROM laporan WHERE deskripsi LIKE 'R10-throttle-%'`
    await sql`DELETE FROM peminjaman WHERE fasilitas_id = ${FAC_ID}`
    await sql`DELETE FROM jadwal_maintenance WHERE fasilitas_id = ${FAC_ID}`
    await sql`DELETE FROM room_reservations WHERE room_id = ${FAC_ID}`
    await sql`DELETE FROM fasilitas WHERE id = ${FAC_ID}`
  } catch {
    // best-effort
  }
  await cleanupSessionTokens(myCookies)
})

// ---------------------------------------------------------------------------
// Security #1 — GET /api/v1/health/ready 60/menit/IP -> 429
// ---------------------------------------------------------------------------
describe('R10 security #1 — limiter /health/ready', () => {
  test.skipIf(skipDb)('banjir /ready dari satu IP -> 429 RATE_LIMITED + Retry-After', async () => {
    // Putaran 15 — banjir ini memakai IP test sendiri (TEST-NET-3) supaya
    // TIDAK menghabiskan jendela `ready:unknown` yang dipakai bersama
    // seluruh suite: sebelumnya 61 request tanpa header IP memakan window
    // bersama, sehingga kontrol whitelist default-deny (dan tes /ready lain)
    // bisa 429 bila jalan setelah banjir ini dalam jendela 60 detik yang
    // sama (CI 46095558937). Dengan IP sendiri, jendela banjir ini segar:
    // 60 request pertama lolos, request ke-61 → 429.
    // Yang ditegaskan: (a) request-request awal TIDAK 429, (b) 429 PERTAMA
    // muncul dalam 61 request pertama, (c) bodinya RATE_LIMITED + header
    // Retry-After.
    const statuses: number[] = []
    let first429 = -1
    for (let i = 0; i < 61; i++) {
      const res = await app.handle(
        new Request(`${BASE}/api/v1/health/ready`, {
          headers: { 'x-real-ip': '203.0.113.98' },
        }),
      )
      statuses.push(res.status)
      await res.text().catch(() => {})
      if (res.status === 429 && first429 === -1) first429 = i
    }
    expect(first429).toBeGreaterThanOrEqual(0)
    expect(first429).toBeLessThan(61)
    expect(statuses.slice(0, first429).every((s) => s !== 429)).toBe(true)
    const probe = await app.handle(
      new Request(`${BASE}/api/v1/health/ready`, {
        headers: { 'x-real-ip': '203.0.113.98' },
      }),
    )
    expect(probe.status).toBe(429)
    const body = (await probe.json().catch(() => null)) as Json | null
    expect(body?.error?.code).toBe('RATE_LIMITED')
    expect(probe.headers.get('retry-after')).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------
// Security #2 — throttle tulis per-user (helper + HTTP laporan)
// ---------------------------------------------------------------------------
describe('R10 security #2 — throttle tulis per-user', () => {
  test('takeWriteSlot: batas diizinkan, selebihnya ditolak, user/scope lain tidak terdampak', () => {
    const u = `r10-unit-${uid()}`
    for (let i = 0; i < WRITE_THROTTLE_LIMIT_PER_MINUTE; i++) {
      expect(takeWriteSlot(u, 'surat').allowed).toBe(true)
    }
    const denied = takeWriteSlot(u, 'surat')
    expect(denied.allowed).toBe(false)
    expect(denied.retryAfterSec).toBeGreaterThan(0)
    expect(takeWriteSlot(`r10-unit-lain-${uid()}`, 'surat').allowed).toBe(true)
    expect(takeWriteSlot(u, 'beasiswa').allowed).toBe(true)
  })

  test.skipIf(skipDb)('POST /laporan: batas pertama 201, selebihnya 429, user lain tetap 201', async () => {
    const mk = (i: number) => ({
      kategori: 'kerusakan_fasilitas',
      lokasi: 'Gedung A, Lantai 2',
      deskripsi: `R10-throttle-${i} AC mati.`,
    })
    for (let i = 0; i < WRITE_THROTTLE_LIMIT_PER_MINUTE; i++) {
      const r = await call('POST', '/api/v1/laporan', { cookie: COOKIE.mahasiswa2, body: mk(i) })
      expect(r.status).toBe(201)
    }
    const over = await call('POST', '/api/v1/laporan', { cookie: COOKIE.mahasiswa2, body: mk(WRITE_THROTTLE_LIMIT_PER_MINUTE) })
    expect(over.status).toBe(429)
    expect(over.json?.error?.code).toBe('RATE_LIMITED')
    expect(over.headers.get('retry-after')).toBeTruthy()
    // User lain tidak terdampak.
    const other = await call('POST', '/api/v1/laporan', { cookie: COOKIE.mahasiswa, body: mk(WRITE_THROTTLE_LIMIT_PER_MINUTE + 1) })
    expect(other.status).toBe(201)
  })
})

// ---------------------------------------------------------------------------
// LOW-3 — mapPgError 55P03 -> 503 (bukan 500)
// ---------------------------------------------------------------------------
describe('R10 LOW-3 — mapPgError 55P03', () => {
  test('55P03 -> AppError 503 UPSTREAM_UNAVAILABLE; 40P01 tetap 409', () => {
    const mapped = mapPgError({ code: '55P03' })
    expect(mapped instanceof AppError).toBe(true)
    expect((mapped as AppError).status).toBe(503)
    expect((mapped as AppError).code).toBe('UPSTREAM_UNAVAILABLE')
    const deadlock = mapPgError({ code: '40P01' })
    expect((deadlock as AppError).status).toBe(409)
  })
})

// ---------------------------------------------------------------------------
// MEDIUM-1 — E04: geser event publikasi ke slot tumpang tindih slot lama
// ---------------------------------------------------------------------------
describe('R10 MEDIUM-1 — E04 geser event publikasi (self-conflict)', () => {
  async function createPublishedEvent(tanggal: string, jamMulai: string, jamSelesai: string) {
    const created = await call('POST', '/api/v1/events', {
      cookie: COOKIE.panitia,
      body: { judul: `R10 E04 ${uid()}`, deskripsi: 'uji geser', tanggal, jam_mulai: jamMulai, jam_selesai: jamSelesai, kuota: 10, ruangan_id: FAC_ID },
    })
    expect(created.status).toBe(201)
    const id = dataOf(created.json)?.id as string
    const pub = await call('POST', `/api/v1/events/${id}/publish`, { cookie: COOKIE.panitia })
    expect(pub.status).toBe(200)
    return id
  }

  test.skipIf(skipDb)('geser 10.00-12.00 -> 11.00-13.00 harus 200, bukan 409', async () => {
    const tgl = wib(40 * DAY).tanggal
    const id = await createPublishedEvent(tgl, '10:00', '12:00')
    const geser = await call('PATCH', `/api/v1/events/${id}`, {
      cookie: COOKIE.panitia,
      body: { jam_mulai: '11:00', jam_selesai: '13:00' },
    })
    expect(geser.status).toBe(200)
    expect(dataOf(geser.json)?.jam_mulai).toBe('11:00')
    expect(dataOf(geser.json)?.jam_selesai).toBe('13:00')
  })

  test.skipIf(skipDb)('event selesai membebaskan reservasi (room_reservations -> batal)', async () => {
    // TIDAK ADA endpoint HTTP untuk publikasi -> berlangsung -> selesai
    // (PATCH status hanya mengizinkan draft/dibatalkan; transisi
    // berlangsung/selesai lewat jendela waktu/service) — jadi transisi
    // ini diuji di level service (updateEvent), bukan HTTP.
    const tgl = wib(41 * DAY).tanggal
    const id = await createPublishedEvent(tgl, '10:00', '12:00')
    const sql = getSql()
    const token = COOKIE.panitia
    const sess = (await sql`SELECT user_id FROM sessions WHERE token_hash = ${sha256(token)}`) as Array<{ user_id: string }>
    const panitiaUserId = sess[0]?.user_id
    expect(typeof panitiaUserId).toBe('string')
    await sql`UPDATE event SET status = 'berlangsung' WHERE id = ${id}`
    const selesai = await updateEventService(
      { userId: panitiaUserId as string, nama: null, roles: ['panitia_event'], roleAktif: 'panitia_event' },
      id,
      { status: 'selesai' },
    )
    expect(selesai.status).toBe('selesai')
    const rows = (await sql`SELECT status FROM room_reservations WHERE event_id = ${id}`) as Array<{ status: string }>
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((r) => r.status === 'batal')).toBe(true)
  })

  test.skipIf(skipDb)('race create token QR paralel (POST) -> satu token aktif, 200/201 token sama', async () => {
    const tgl = wib(42 * DAY).tanggal
    const id = await createPublishedEvent(tgl, '10:00', '12:00')
    const results = await Promise.all(
      Array.from({ length: 5 }, () => call('POST', `/api/v1/events/${id}/qr-token`, { cookie: COOKIE.panitia })),
    )
    // Semantik putaran 12: POST pertama membuat token (201), yang lain
    // mengembalikan token aktif yang sudah ada (200) — keduanya sah.
    expect(results.every((r) => r.status === 200 || r.status === 201)).toBe(true)
    expect(results.some((r) => r.status === 201)).toBe(true)
    const tokens = results.map((r) => dataOf(r.json)?.token as string)
    expect(new Set(tokens).size).toBe(1)
    const sql = getSql()
    const rows = (await sql`SELECT count(*)::int AS n FROM qr_token_event WHERE event_id = ${id} AND status = 'aktif'`) as Array<{ n: number }>
    expect(rows[0]?.n).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// MEDIUM-2 / LOW-1 / LOW-2 / MEDIUM-3 / LOW-4 — Modul B
// ---------------------------------------------------------------------------
describe('R10 Modul B — B09/B11/LOW-1/LOW-2', () => {
  test.skipIf(skipDb)('B09: pinjam -> kembalikan dini -> pinjam sisa slot hari yang sama 201', async () => {
    const tgl = wib(43 * DAY).tanggal
    const body = {
      fasilitas_id: FAC_ID, tanggal: tgl, jam_mulai: '08:00', jam_selesai: '12:00',
      keperluan: 'R10 B09 pagi', jumlah_orang: 5,
    }
    const { status, body: b } = await buatPeminjaman(mhsCookie, body, uuid())
    expect(status).toBe(201)
    const id = (b as { data?: { id?: string } })?.data?.id as string
    expect(await putuskan(pengelolaCookie, id, 'disetujui')).toMatchObject({ status: 200 })
    expect(await serahTerima(pengelolaCookie, id)).toMatchObject({ status: 200 })
    const kembali = await kembalikan(pengelolaCookie, id, 'baik')
    expect(kembali.status).toBe(200)
    // Reservasi lama harus sudah dibebaskan (batal).
    const sql = getSql()
    const res = (await sql`SELECT status FROM room_reservations WHERE peminjaman_id = ${id}`) as Array<{ status: string }>
    expect(res[0]?.status).toBe('batal')
    // Sisa slot (10.00-12.00, di dalam slot lama) kini bisa dipinjam lagi.
    const kedua = await buatPeminjaman(mhsCookie, {
      fasilitas_id: FAC_ID, tanggal: tgl, jam_mulai: '10:00', jam_selesai: '12:00',
      keperluan: 'R10 B09 sisa slot', jumlah_orang: 5,
    }, uuid())
    expect(kedua.status).toBe(201)
  })

  test.skipIf(skipDb)('B11: tanggal lampau -> 400; dua maintenance tumpang tindih paralel -> satu 201 satu 409', async () => {
    const tglLalu = wib(-7 * DAY).tanggal
    const lalu = await buatMaintenance(pengelolaCookie, FAC_ID, {
      tanggal: tglLalu, jam_mulai: '09:00', jam_selesai: '11:00', alasan: 'R10 B11 lampau',
    })
    expect(lalu.status).toBe(400)
    const tgl = wib(44 * DAY).tanggal
    const slot = { tanggal: tgl, jam_mulai: '13:00', jam_selesai: '15:00', alasan: 'R10 B11 paralel' }
    const [r1, r2] = await Promise.all([
      buatMaintenance(pengelolaCookie, FAC_ID, slot),
      buatMaintenance(pengelolaCookie, FAC_ID, slot),
    ])
    const statuses = [r1.status, r2.status].sort()
    expect(statuses).toEqual([201, 409])
  })

  test.skipIf(skipDb)('LOW-2: dua pengajuan paralel ke slot yang sama -> satu 201 satu 409 (bukan 500/503)', async () => {
    const tgl = wib(45 * DAY).tanggal
    const body = {
      fasilitas_id: FAC_ID, tanggal: tgl, jam_mulai: '08:00', jam_selesai: '10:00',
      keperluan: 'R10 LOW-2 paralel', jumlah_orang: 5,
    }
    const [r1, r2] = await Promise.all([
      buatPeminjaman(mhsCookie, body, uuid()),
      buatPeminjaman(mhsCookie, body, uuid()),
    ])
    const statuses = [r1.status, r2.status].sort()
    expect(statuses).toEqual([201, 409])
  })
})
