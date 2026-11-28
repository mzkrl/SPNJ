// SuperPNJ — Putaran 11 Fase 2 — test perbaikan backend.
// Cakupan:
// - SEDANG-1: throttle tulis di 6 handler baru (peminjaman, pinjaman-buku,
//   kuis-jawab, lab-kumpulkan, laporan-status, laporan-update) — unit
//   takeWriteSlot per scope + HTTP 101x POST /laporan/:id/updates -> 429,
//   user lain tetap 201.
// - SEDANG-2: foto_url/lampiran_url eksternal -> 400; key internal diterima.
// - SEDANG-3: rate-window cap 5000 — entri aktif tidak di-evict (kunci baru
//   ditolak); entri kedaluwarsa di-evict (kunci baru diterima).
// - RENDAH-2: CSV rekap — prefix ' untuk field diawali = + - @ / tab.
// - LOW-1: rotateQrToken bila token lama sudah kedaluwarsa (tidak 500).
// - LOW-2: peminjaman overlap maintenance -> 409 (dan sebaliknya).
// - LOW-3: maintenance soft-delete (deleted_at) tidak memblokir slot.
// - LOW-4: return rusak + maintenance bentrok (23P01) -> return tetap 200,
//   maintenance bentrok dilewati + tercatat di audit.
// - LOW-5: validateExpiresAt ISO 8601 ketat; date-only = akhir hari WIB.
// RENDAH-1 (GET qr-token read-only + POST buat) diuji di
// modules/event/event.registrasi-presensi.test.ts (E10, diperbarui putaran 11).
//
// Route test via app.handle — tanpa buka port. Bun test. User/fasilitas/
// event dibuat BARU per file (UUID acak) supaya tidak berbenturan dengan
// file test lain (DB test dipakai bersama dalam satu run harness).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { app } from '../app'
import { getSql } from '../core/db'
import { takeWriteSlot, WRITE_THROTTLE_LIMIT_PER_MINUTE } from '../lib/write-throttle'
import { createRateWindow, RATE_WINDOW_MAX_ENTRIES } from '../lib/rate-window'
import { buildRecapCsv, rotateQrToken } from '../modules/event/service'
import { validateExpiresAt } from '../modules/api-keys/service'
import {
  KELAS_ID,
  MHS2_USER_ID,
  PENGELOLA_USER_ID,
  buatMaintenance,
  buatPeminjaman,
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
  opts: { cookie?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {}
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
  return { status: res.status, json, headers: res.headers }
}

const dataOf = (json: Json | null): any => json?.data ?? null

// --- Fixture user/fasilitas baru (isolasi throttle + kuota antar file) ---
const R11_ADMIN1 = crypto.randomUUID()
const R11_ADMIN2 = crypto.randomUUID()
const R11_MHS = crypto.randomUUID()
const R11_PANITIA = crypto.randomUUID()
const R11_MHS_API = crypto.randomUUID()
const FAC_ID = crypto.randomUUID()
const FAC_KODE = `R11-${FAC_ID.slice(0, 8)}`
const LAPORAN_ID = crypto.randomUUID()

let admin1Cookie = ''
let admin2Cookie = ''
let mhsCookie = ''
let mhs2Cookie = ''
let panitiaCookie = ''
let apiCookie = ''
const myCookies: string[] = []
const createdEventIds: string[] = []
const createdKeyIds: string[] = []
let mhsIdR11 = ''

beforeAll(async () => {
  if (skipDb) return
  const sql = getSql()
  await sql`INSERT INTO fasilitas (id, kode, nama, jenis, gedung, kapasitas, status) VALUES
    (${FAC_ID}, ${FAC_KODE}, 'Ruang Uji R11', 'ruang_kelas', 'Gedung TI', 30, 'tersedia')
    ON CONFLICT (kode) DO NOTHING`
  const users: Array<[string, string, string, string]> = [
    [R11_ADMIN1, 'R11 Admin 1', `r11-admin1-${uid()}@demo.pnj.ac.id`, 'admin_jurusan'],
    [R11_ADMIN2, 'R11 Admin 2', `r11-admin2-${uid()}@demo.pnj.ac.id`, 'admin_jurusan'],
    [R11_MHS, 'R11 Mahasiswa', `r11-mhs-${uid()}@demo.pnj.ac.id`, 'mahasiswa'],
    [R11_PANITIA, 'R11 Panitia', `r11-panitia-${uid()}@demo.pnj.ac.id`, 'panitia_event'],
    [R11_MHS_API, 'R11 Mahasiswa API', `r11-mhsapi-${uid()}@demo.pnj.ac.id`, 'mahasiswa'],
  ]
  for (const [id, nama, email, role] of users) {
    await sql`INSERT INTO users (id, nama, email, password_hash, role_aktif)
      VALUES (${id}, ${nama}, ${email}, 'TEST-FIXTURE-NO-LOGIN', ${role})
      ON CONFLICT (email) DO NOTHING`
    await sql`INSERT INTO pengguna_peran (user_id, role, aktif) VALUES (${id}, ${role}, TRUE)
      ON CONFLICT DO NOTHING`
  }
  await sql`INSERT INTO mahasiswa (user_id, nim, prodi, kelas_id, angkatan) VALUES
    (${R11_MHS}, ${`R11${uid()}`}, 'Teknik Informatika', ${KELAS_ID}, 2026),
    (${R11_MHS_API}, ${`R11${uid()}`}, 'Teknik Informatika', ${KELAS_ID}, 2026)
    ON CONFLICT (nim) DO NOTHING`
  const mhsRows = (await sql`SELECT id FROM mahasiswa WHERE user_id = ${R11_MHS}`) as Array<{ id: string }>
  mhsIdR11 = mhsRows[0]?.id ?? ''
  await sql`INSERT INTO laporan (id, pelapor_id, kategori, lokasi, deskripsi, status)
    VALUES (${LAPORAN_ID}, ${mhsIdR11}, 'lainnya', 'R11 Lokasi', 'R11 laporan throttle', 'diajukan')
    ON CONFLICT (id) DO NOTHING`
  admin1Cookie = await sessionCookie(R11_ADMIN1, 'admin_jurusan')
  admin2Cookie = await sessionCookie(R11_ADMIN2, 'admin_jurusan')
  mhsCookie = await sessionCookie(R11_MHS, 'mahasiswa')
  mhs2Cookie = await sessionCookie(MHS2_USER_ID, 'mahasiswa')
  panitiaCookie = await sessionCookie(R11_PANITIA, 'panitia_event')
  apiCookie = await sessionCookie(R11_MHS_API, 'mahasiswa')
  myCookies.push(admin1Cookie, admin2Cookie, mhsCookie, mhs2Cookie, panitiaCookie, apiCookie)
})

afterAll(async () => {
  try {
    const sql = getSql()
    await sql`DELETE FROM laporan_update WHERE laporan_id = ${LAPORAN_ID}`
    await sql`DELETE FROM laporan WHERE id = ${LAPORAN_ID} OR deskripsi LIKE 'R11-%'`
    await sql`DELETE FROM peminjaman WHERE fasilitas_id = ${FAC_ID}`
    await sql`DELETE FROM jadwal_maintenance WHERE fasilitas_id = ${FAC_ID}`
    await sql`DELETE FROM room_reservations WHERE room_id = ${FAC_ID}`
    await sql`DELETE FROM fasilitas WHERE id = ${FAC_ID}`
    for (const evId of createdEventIds) {
      await sql`DELETE FROM qr_token_event WHERE event_id = ${evId}`
      await sql`DELETE FROM event WHERE id = ${evId}`
    }
    for (const keyId of createdKeyIds) {
      await sql`DELETE FROM api_keys WHERE id = ${keyId}`
    }
    await sql`DELETE FROM mahasiswa WHERE user_id IN (${R11_MHS}, ${R11_MHS_API})`
    await sql`DELETE FROM users WHERE id IN (${R11_ADMIN1}, ${R11_ADMIN2}, ${R11_MHS}, ${R11_PANITIA}, ${R11_MHS_API})`
  } catch {
    // best-effort
  }
  await cleanupSessionTokens(myCookies)
})

// ---------------------------------------------------------------------------
// SEDANG-3 — rate-window: jangan evict entri aktif; evict yang kedaluwarsa
// ---------------------------------------------------------------------------
describe('R11 SEDANG-3 — takeFromWindow cap 5000 tanpa evict-oldest', () => {
  test('store penuh entri AKTIF -> kunci baru ditolak (retryAfterSec wajar), entri lama tetap ter-limit', () => {
    const store = createRateWindow()
    expect(RATE_WINDOW_MAX_ENTRIES).toBe(5000)
    const prefix = `r11cap-aktif-${Date.now()}-`
    for (let i = 0; i < RATE_WINDOW_MAX_ENTRIES; i++) {
      expect(store.takeFromWindow(`${prefix}${i}`, 1, 60_000).allowed).toBe(true)
    }
    expect(store.rateWindowEntryCount()).toBe(RATE_WINDOW_MAX_ENTRIES)
    const denied = store.takeFromWindow(`${prefix}baru`, 1, 60_000)
    expect(denied.allowed).toBe(false)
    expect(denied.retryAfterSec).toBeGreaterThanOrEqual(1)
    expect(denied.retryAfterSec).toBeLessThanOrEqual(60)
    // Entri pertama TIDAK ter-evict: limit 1 -> masih ditolak.
    expect(store.takeFromWindow(`${prefix}0`, 1, 60_000).allowed).toBe(false)
    expect(store.rateWindowEntryCount()).toBe(RATE_WINDOW_MAX_ENTRIES)
  })

  test('store penuh entri KEDALUWARSA -> di-evict, kunci baru diterima', async () => {
    const store = createRateWindow()
    const prefix = `r11cap-exp-${Date.now()}-`
    for (let i = 0; i < RATE_WINDOW_MAX_ENTRIES; i++) {
      store.takeFromWindow(`${prefix}${i}`, 1, 100)
    }
    expect(store.rateWindowEntryCount()).toBe(RATE_WINDOW_MAX_ENTRIES)
    await new Promise((r) => setTimeout(r, 150))
    const ok = store.takeFromWindow(`${prefix}baru`, 1, 60_000)
    expect(ok.allowed).toBe(true)
    expect(store.rateWindowEntryCount()).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// SEDANG-1 — throttle tulis scope baru (unit + HTTP)
// ---------------------------------------------------------------------------
describe('R11 SEDANG-1 — takeWriteSlot scope baru', () => {
  test.each([
    'peminjaman',
    'pinjaman-buku',
    'kuis-jawab',
    'lab-kumpulkan',
    'laporan-status',
    'laporan-update',
  ] as const)('scope %s: 100 slot diizinkan, ke-101 ditolak, user/scope lain tidak terdampak', (scope) => {
    const u = `r11-unit-${scope}-${uid()}`
    for (let i = 0; i < WRITE_THROTTLE_LIMIT_PER_MINUTE; i++) {
      expect(takeWriteSlot(u, scope).allowed).toBe(true)
    }
    const denied = takeWriteSlot(u, scope)
    expect(denied.allowed).toBe(false)
    expect(denied.retryAfterSec).toBeGreaterThanOrEqual(1)
    expect(takeWriteSlot(`r11-unit-lain-${uid()}`, scope).allowed).toBe(true)
    expect(takeWriteSlot(u, 'laporan').allowed).toBe(true)
  })
})

describe('R11 SEDANG-1 — HTTP: 101x POST /laporan/:id/updates -> 429, user lain 201', () => {
  test.skipIf(skipDb)('user ke-101 -> 429 + Retry-After; admin lain tetap 201', async () => {
    for (let i = 0; i < 100; i++) {
      const r = await call('POST', `/api/v1/laporan/${LAPORAN_ID}/updates`, {
        cookie: admin1Cookie,
        body: { pesan: `R11 update ${i}` },
      })
      expect(r.status).toBe(201)
    }
    const denied = await call('POST', `/api/v1/laporan/${LAPORAN_ID}/updates`, {
      cookie: admin1Cookie,
      body: { pesan: 'R11 update 101' },
    })
    expect(denied.status).toBe(429)
    expect(denied.json?.error?.code).toBe('RATE_LIMITED')
    expect(denied.headers.get('retry-after')).toBeTruthy()
    const other = await call('POST', `/api/v1/laporan/${LAPORAN_ID}/updates`, {
      cookie: admin2Cookie,
      body: { pesan: 'R11 update admin lain' },
    })
    expect(other.status).toBe(201)
  })
})

// ---------------------------------------------------------------------------
// SEDANG-2 — foto_url/lampiran_url harus object key MinIO internal
// ---------------------------------------------------------------------------
describe('R11 SEDANG-2 — foto_url/lampiran_url eksternal ditolak 400', () => {
  test.skipIf(skipDb)('foto_url https://evil.example/x.png -> 400 VALIDATION_ERROR', async () => {
    const { status, json } = await call('POST', '/api/v1/laporan/', {
      cookie: mhsCookie,
      body: {
        kategori: 'lainnya',
        lokasi: 'R11 Lokasi',
        deskripsi: 'R11 laporan foto_url jahat',
        foto_url: 'https://evil.example/x.png',
      },
    })
    expect(status).toBe(400)
    expect(json?.error?.code).toBe('VALIDATION_ERROR')
  })

  test.skipIf(skipDb)('foto_url key internal laporan/<uuid>.jpg yang ADA di MinIO -> 201 diterima (putaran 12: key karangan tanpa objek -> 400)', async () => {
    // Putaran 12 (RENDAH-3): key internal saja tidak cukup — objeknya harus
    // ada di MinIO. Buat dulu objeknya langsung via s3 (isi bebas — cek
    // keberadaan tidak memvalidasi isi), lalu pakai key itu sebagai foto_url.
    const { s3 } = await import('../core/upload')
    const key = `laporan/${crypto.randomUUID()}.jpg`
    await s3.write(key, new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])]), { type: 'image/png' })
    const { status, json } = await call('POST', '/api/v1/laporan/', {
      cookie: mhsCookie,
      body: { kategori: 'lainnya', lokasi: 'R11 Lokasi', deskripsi: 'R11 laporan key internal', foto_url: key },
    })
    expect(status).toBe(201)
    expect(dataOf(json)?.foto_url).toBe(key)
  })

  test.skipIf(skipDb)('lampiran_url https://evil.example/x.png di update -> 400', async () => {
    const { status, json } = await call('POST', `/api/v1/laporan/${LAPORAN_ID}/updates`, {
      cookie: admin2Cookie,
      body: { pesan: 'R11 update lampiran jahat', lampiran_url: 'https://evil.example/x.png' },
    })
    expect(status).toBe(400)
    expect(json?.error?.code).toBe('VALIDATION_ERROR')
  })
})

// ---------------------------------------------------------------------------
// RENDAH-2 — CSV formula injection
// ---------------------------------------------------------------------------
describe('R11 RENDAH-2 — buildRecapCsv prefix kutip untuk formula', () => {
  const recap = (nama: string) => ({
    eventId: 'ev-r11',
    judul: 'Event R11',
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
  test.each(['=cmd|calc', '+cmd', '-cmd', '@cmd', '\tcmd'])('nama %p -> CSV berisi prefix kutip tunggal', (nama) => {
    const csv = buildRecapCsv(recap(nama) as never)
    expect(csv).toContain(`"'${nama}"`)
    expect(csv).not.toContain(`"${nama}"`)
  })
  test('nama biasa tidak di-prefix', () => {
    const csv = buildRecapCsv(recap('Budi Santoso') as never)
    // Putaran 12 (RENDAH-3): SEMUA kolom string kini lewat esc() — status +
    // registered_at ikut dikutip (dulu mentah). Nama biasa tetap tanpa prefix '.
    expect(csv).toContain('"Budi Santoso","terdaftar","2026-11-28T00:00:00.000Z"')
  })
})

// ---------------------------------------------------------------------------
// LOW-1 — rotateQrToken bila token lama sudah kedaluwarsa
// ---------------------------------------------------------------------------
describe('R11 LOW-1 — rotateQrToken dengan token lama kedaluwarsa', () => {
  test.skipIf(skipDb)('rotate setelah berlaku_sampai lewat -> token baru (bukan 500)', async () => {
    const d = wib(7 * DAY)
    const created = await call('POST', '/api/v1/events', {
      cookie: panitiaCookie,
      body: { judul: `Event R11 ${uid()}`, deskripsi: 'R11', tanggal: d.tanggal, jam_mulai: '10:00', jam_selesai: '12:00', kuota: 10 },
    })
    expect(created.status).toBe(201)
    const eventId = dataOf(created.json)?.id as string
    createdEventIds.push(eventId)
    const qr = await call('POST', `/api/v1/events/${eventId}/qr-token`, { cookie: panitiaCookie })
    expect(qr.status).toBe(201)
    const sql = getSql()
    // Token dibuat kedaluwarsa: geser SELURUH jendela ke masa lalu (CHECK
    // berlaku_sampai > berlaku_dari tetap harus dipenuhi).
    await sql`UPDATE qr_token_event
      SET berlaku_dari = now() - interval '2 hours', berlaku_sampai = now() - interval '1 hour'
      WHERE event_id = ${eventId}`
    const rotated = await rotateQrToken(
      { userId: R11_PANITIA, nama: 'R11 Panitia', roles: ['panitia_event'], roleAktif: 'panitia_event' },
      eventId,
    )
    expect(typeof rotated.token).toBe('string')
    expect(rotated.status).toBe('aktif')
    const aktif = (await sql`SELECT count(*)::int AS n FROM qr_token_event WHERE event_id = ${eventId} AND status = 'aktif'`) as Array<{ n: number }>
    expect(aktif[0]?.n).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// LOW-2 + LOW-3 — peminjaman vs maintenance
// ---------------------------------------------------------------------------
describe('R11 LOW-2/LOW-3 — peminjaman vs maintenance', () => {
  const tanggal = wib(45 * DAY).tanggal
  test.skipIf(skipDb)('maintenance dulu lalu peminjaman overlap -> 409', async () => {
    const m = await buatMaintenance(await sessionCookie(PENGELOLA_USER_ID, 'pengelola_fasilitas'), FAC_ID, {
      tanggal,
      jam_mulai: '10:00',
      jam_selesai: '12:00',
      alasan: 'R11 maintenance',
    })
    expect(m.status).toBe(201)
    const p = await buatPeminjaman(mhs2Cookie, {
      fasilitas_id: FAC_ID,
      tanggal,
      jam_mulai: '10:00',
      jam_selesai: '12:00',
      keperluan: 'R11',
      jumlah_orang: 5,
    })
    expect(p.status).toBe(409)
  })

  test.skipIf(skipDb)('peminjaman dulu lalu maintenance overlap -> 409 (tetap)', async () => {
    const p = await buatPeminjaman(mhs2Cookie, {
      fasilitas_id: FAC_ID,
      tanggal,
      jam_mulai: '13:00',
      jam_selesai: '15:00',
      keperluan: 'R11',
      jumlah_orang: 5,
    })
    expect(p.status).toBe(201)
    const m = await buatMaintenance(await sessionCookie(PENGELOLA_USER_ID, 'pengelola_fasilitas'), FAC_ID, {
      tanggal,
      jam_mulai: '14:00',
      jam_selesai: '16:00',
      alasan: 'R11 maintenance tabrakan',
    })
    expect(m.status).toBe(409)
  })

  test.skipIf(skipDb)('maintenance soft-delete (deleted_at) tidak memblokir peminjaman -> 201', async () => {
    const sql = getSql()
    await sql`INSERT INTO jadwal_maintenance (fasilitas_id, tanggal, jam_mulai, jam_selesai, alasan, dibuat_oleh, status, deleted_at)
      VALUES (${FAC_ID}, ${tanggal}, '16:00', '18:00', 'R11 maintenance dihapus', ${PENGELOLA_USER_ID}, 'aktif', now())`
    const p = await buatPeminjaman(mhs2Cookie, {
      fasilitas_id: FAC_ID,
      tanggal,
      jam_mulai: '16:00',
      jam_selesai: '18:00',
      keperluan: 'R11',
      jumlah_orang: 5,
    })
    expect(p.status).toBe(201)
  })
})

// ---------------------------------------------------------------------------
// LOW-4 — return rusak + maintenance bentrok (23P01) tetap sukses
// ---------------------------------------------------------------------------
describe('R11 LOW-4 — returnPeminjaman rusak + maintenance bentrok', () => {
  test.skipIf(skipDb)('pengembalian tetap 200 + selesai; maintenance bentrok dilewati + tercatat di audit', async () => {
    const tanggal = wib(46 * DAY).tanggal
    const pengelolaCookie = await sessionCookie(PENGELOLA_USER_ID, 'pengelola_fasilitas')
    myCookies.push(pengelolaCookie)
    const p = await buatPeminjaman(mhs2Cookie, {
      fasilitas_id: FAC_ID,
      tanggal,
      jam_mulai: '10:00',
      jam_selesai: '12:00',
      keperluan: 'R11 return rusak',
      jumlah_orang: 5,
    })
    expect(p.status).toBe(201)
    const peminjamanId = (p.body as { data?: { id?: string } })?.data?.id as string
    expect(await putuskan(pengelolaCookie, peminjamanId, 'disetujui').then((r) => r.status)).toBe(200)
    expect(await serahTerima(pengelolaCookie, peminjamanId).then((r) => r.status)).toBe(200)
    // Maintenance aktif untuk slot yang sama, disisipkan langsung (bypass
    // service — service akan menolaknya karena reservasi masih aktif).
    const sql = getSql()
    await sql`INSERT INTO jadwal_maintenance (fasilitas_id, tanggal, jam_mulai, jam_selesai, alasan, dibuat_oleh, status)
      VALUES (${FAC_ID}, ${tanggal}, '10:00', '12:00', 'R11 maintenance pra-ada', ${PENGELOLA_USER_ID}, 'aktif')`
    const ret = await kembalikan(pengelolaCookie, peminjamanId, 'rusak parah, layar pecah')
    expect(ret.status).toBe(200)
    expect((ret.body as { data?: { status?: string } })?.data?.status).toBe('selesai')
    const maint = (await sql`SELECT count(*)::int AS n FROM jadwal_maintenance
      WHERE fasilitas_id = ${FAC_ID} AND tanggal = ${tanggal} AND status = 'aktif' AND deleted_at IS NULL`) as Array<{ n: number }>
    expect(maint[0]?.n).toBe(1) // hanya yang pra-ada; INSERT bentrok dilewati
    const fac = (await sql`SELECT status FROM fasilitas WHERE id = ${FAC_ID}`) as Array<{ status: string }>
    expect(fac[0]?.status).toBe('maintenance')
    const audit = (await sql`SELECT sesudah FROM audit_log
      WHERE aksi = 'ROOM_RETURNED' AND entitas_id = ${peminjamanId}
      ORDER BY created_at DESC LIMIT 1`) as Array<{ sesudah: Record<string, unknown> | string }>
    // sesudah disimpan sebagai string JSON di kolom JSONB audit_log.
    const sesudah = audit[0]?.sesudah
    const meta = typeof sesudah === 'string' ? (JSON.parse(sesudah) as Record<string, unknown>) : (sesudah ?? {})
    expect(meta.maintenance_dilewati_bentrok).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// LOW-5 — validateExpiresAt ISO 8601 ketat
// ---------------------------------------------------------------------------
describe('R11 LOW-5 — validateExpiresAt ketat + date-only akhir hari WIB', () => {
  test('date-only masa depan -> ISO 23:59:59+07:00 (16:59:59Z), bukan UTC midnight', () => {
    const date = wib(30 * DAY).tanggal
    const out = validateExpiresAt(date)
    expect(out).toBe(new Date(`${date}T23:59:59+07:00`).toISOString())
  })
  test.each(['tomorrow', '2026/12/31', '31-12-2026', '2026-02-30', '2026-13-01'])(
    'format tidak valid %p -> 400',
    (v) => {
      expect(() => validateExpiresAt(v)).toThrow(/VALIDATION_ERROR|expires_at/)
    },
  )
  test('datetime tanpa zona -> 400', () => {
    const d = wib(30 * DAY)
    expect(() => validateExpiresAt(`${d.tanggal}T10:00:00`)).toThrow(/VALIDATION_ERROR|expires_at/)
  })
  test('datetime lengkap dengan zona -> diterima', () => {
    const future = new Date(Date.now() + 30 * DAY).toISOString()
    expect(validateExpiresAt(future)).toBe(new Date(future).toISOString())
  })

  test.skipIf(skipDb)('HTTP: date-only -> 201 + expires_at = akhir hari WIB', async () => {
    const date = wib(30 * DAY).tanggal
    const { status, json } = await call('POST', '/api/v1/api-keys', {
      cookie: apiCookie,
      body: { nama: 'R11 Kunci Date-Only', expires_at: date },
    })
    expect(status).toBe(201)
    const created = dataOf(json)
    createdKeyIds.push(String(created?.id))
    expect(new Date(String(created?.expires_at)).getTime()).toBe(
      new Date(`${date}T23:59:59+07:00`).getTime(),
    )
  })

  test.skipIf(skipDb)('HTTP: datetime tanpa zona / format non-ISO -> 400', async () => {
    const d = wib(30 * DAY)
    for (const bad of [`${d.tanggal}T10:00:00`, '2026/12/31', 'tomorrow']) {
      const { status, json } = await call('POST', '/api/v1/api-keys', {
        cookie: apiCookie,
        body: { nama: 'R11 Kunci Buruk', expires_at: bad },
      })
      expect(status).toBe(400)
      expect(json?.error?.code).toBe('VALIDATION_ERROR')
    }
  })
})
