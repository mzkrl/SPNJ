// SuperPNJ — Putaran 12 Fase 2 — test perbaikan backend.
// Cakupan:
// - SEDANG-1 (security+backend): throttle tulis di semua handler tulis yang
//   tersisa — unit takeWriteSlot per scope baru + HTTP 101x (event-buat,
//   usulan-buku, dokumen) -> 429; user lain tetap 201.
// - RENDAH-1/RENDAH-5: hash SHA-256 token QR + kode verifikasi (migrasi 018)
//   — DB berisi token_hash = sha256(token); verifikasi presensi + sertifikat
//   tetap lolos via hash meski plaintext di-acak di DB; kode salah -> 404.
// - RENDAH-2/RENDAH-6: resolveAttachment — prefix laporan/ + objek harus ada
//   di MinIO (dokumen/... -> 400, laporan/<uuid> karangan -> 400, key yang
//   ada -> 201); jalur upload file tetap jalan.
// - RENDAH-3: CSV anti-formula OWASP — " =2+2", "\r=2+2", "|calc", "%2+2"
//   -> semua ter-prefix '; status + registered_at juga lewat esc().
// - SEDANG-1 (backend): race B05-vs-B11 + B07-vs-B11 — FOR UPDATE fasilitas
//   di kedua sisi; berurutan + konkuren -> hanya satu lolos, lain 409.
//   updateEvent vs maintenance: event digeser ke slot maintenance -> 409.
// - SEDANG-3: PATCH /fasilitas/:id/status — maintenance -> tersedia ->
//   bisa dipinjam lagi; mahasiswa -> 403; body nonaktif -> 400 VALIDATION_ERROR
//   (putaran 13: FasilitasStatusBody dipersempit ke 'tersedia'; ValidationError
//   skema dipetakan kanonik ke 400, app.ts:368-375).
// - RENDAH-4: deleted_at IS NULL di findAlternatives/getAvailability/
//   core/calendar — maintenance soft-delete tidak memblokir (unit via B05:
//   maintenance dihapus -> slot bisa dipinjam).
// - RENDAH-7: POST qr-token kedua -> 200 + token sama; rotate -> token baru
//   + lama kedaluwarsa; revoke -> GET 404.
// - RENDAH-8: OpenAPI 404/409 dideklarasikan di GET/POST qr-token (+ rotate/
//   revoke) — ditegaskan lewat respons error yang sudah berkode (404/409).
// - RENDAH-9: replay Idempotency-Key 101x (B05/C102/E06) -> tetap 201 tanpa 429.
//
// Route test via app.handle — tanpa buka port. Bun test. User/fasilitas/
// event dibuat BARU per file (UUID acak) supaya tidak berbenturan dengan
// file test lain (DB test dipakai bersama dalam satu run harness).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { app } from '../app'
import { getSql } from '../core/db'
import { sha256Hex } from '../core/crypto'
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

function windowSatuHari(startOffsetMs: number, endOffsetMs: number): { tanggal: string; jam_mulai: string; jam_selesai: string } {
  const start = wib(startOffsetMs)
  const end = wib(endOffsetMs)
  if (start.tanggal === end.tanggal) {
    return { tanggal: start.tanggal, jam_mulai: start.jam, jam_selesai: end.jam }
  }
  if (start.tanggal === wib(0).tanggal) {
    return { tanggal: start.tanggal, jam_mulai: start.jam, jam_selesai: '23:59' }
  }
  return { tanggal: end.tanggal, jam_mulai: '00:00', jam_selesai: end.jam }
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
const R12_PANITIA = crypto.randomUUID()
const R12_PANITIA2 = crypto.randomUUID()
const R12_MHS = crypto.randomUUID()
const R12_MHS2 = crypto.randomUUID()
const R12_PENGELOLA = crypto.randomUUID()
const R12_ADMIN = crypto.randomUUID()
const FAC_ID = crypto.randomUUID()
const FAC_KODE = `R12-${FAC_ID.slice(0, 8)}`

let panitiaCookie = ''
let panitia2Cookie = ''
let mhsCookie = ''
let mhs2Cookie = ''
let pengelolaCookie = ''
let adminCookie = ''
const myCookies: string[] = []
const createdEventIds: string[] = []

beforeAll(async () => {
  if (skipDb) return
  const sql = getSql()
  await sql`INSERT INTO fasilitas (id, kode, nama, jenis, gedung, kapasitas, status) VALUES
    (${FAC_ID}, ${FAC_KODE}, 'Ruang Uji R12', 'ruang_kelas', 'Gedung TI', 30, 'tersedia')
    ON CONFLICT (kode) DO NOTHING`
  const users: Array<[string, string, string, string]> = [
    [R12_PANITIA, 'R12 Panitia', `r12-panitia-${uid()}@demo.pnj.ac.id`, 'panitia_event'],
    [R12_PANITIA2, 'R12 Panitia 2', `r12-panitia2-${uid()}@demo.pnj.ac.id`, 'panitia_event'],
    [R12_MHS, 'R12 Mahasiswa', `r12-mhs-${uid()}@demo.pnj.ac.id`, 'mahasiswa'],
    [R12_MHS2, 'R12 Mahasiswa 2', `r12-mhs2-${uid()}@demo.pnj.ac.id`, 'mahasiswa'],
    [R12_PENGELOLA, 'R12 Pengelola', `r12-pengelola-${uid()}@demo.pnj.ac.id`, 'pengelola_fasilitas'],
    [R12_ADMIN, 'R12 Admin', `r12-admin-${uid()}@demo.pnj.ac.id`, 'admin_jurusan'],
  ]
  for (const [id, nama, email, role] of users) {
    await sql`INSERT INTO users (id, nama, email, password_hash, role_aktif)
      VALUES (${id}, ${nama}, ${email}, 'TEST-FIXTURE-NO-LOGIN', ${role})
      ON CONFLICT (email) DO NOTHING`
    await sql`INSERT INTO pengguna_peran (user_id, role, aktif) VALUES (${id}, ${role}, TRUE)
      ON CONFLICT DO NOTHING`
  }
  await sql`INSERT INTO mahasiswa (user_id, nim, prodi, kelas_id, angkatan) VALUES
    (${R12_MHS}, ${`R12${uid()}`}, 'Teknik Informatika', ${KELAS_ID}, 2026),
    (${R12_MHS2}, ${`R12${uid()}`}, 'Teknik Informatika', ${KELAS_ID}, 2026)
    ON CONFLICT (nim) DO NOTHING`
  panitiaCookie = await sessionCookie(R12_PANITIA, 'panitia_event')
  panitia2Cookie = await sessionCookie(R12_PANITIA2, 'panitia_event')
  mhsCookie = await sessionCookie(R12_MHS, 'mahasiswa')
  mhs2Cookie = await sessionCookie(R12_MHS2, 'mahasiswa')
  pengelolaCookie = await sessionCookie(R12_PENGELOLA, 'pengelola_fasilitas')
  adminCookie = await sessionCookie(R12_ADMIN, 'admin_jurusan')
  myCookies.push(panitiaCookie, panitia2Cookie, mhsCookie, mhs2Cookie, pengelolaCookie, adminCookie)
})

afterAll(async () => {
  try {
    const sql = getSql()
    await sql`DELETE FROM room_reservations WHERE room_id = ${FAC_ID}`
    await sql`DELETE FROM peminjaman WHERE fasilitas_id = ${FAC_ID}`
    await sql`DELETE FROM jadwal_maintenance WHERE fasilitas_id = ${FAC_ID}`
    await sql`DELETE FROM fasilitas WHERE id = ${FAC_ID}`
    await sql`DELETE FROM event WHERE judul LIKE 'R12-%'`
    await sql`DELETE FROM usulan_buku WHERE judul LIKE 'R12-%'`
    await sql`DELETE FROM dokumen WHERE judul LIKE 'R12-%'`
    await sql`DELETE FROM laporan WHERE deskripsi LIKE 'R12-%'`
    await sql`DELETE FROM mahasiswa WHERE user_id IN (${R12_MHS}, ${R12_MHS2})`
    await sql`DELETE FROM users WHERE id IN (${R12_PANITIA}, ${R12_PANITIA2}, ${R12_MHS}, ${R12_MHS2}, ${R12_PENGELOLA}, ${R12_ADMIN})`
  } catch {
    // best-effort
  }
  await cleanupSessionTokens(myCookies)
})

function eventPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const d = wib(7 * DAY)
  return {
    judul: `R12-Event-${uid()}`,
    deskripsi: 'Event untuk test putaran 12',
    tanggal: d.tanggal,
    jam_mulai: '10:00',
    jam_selesai: '12:00',
    kuota: 10,
    ...overrides,
  }
}

async function createPublished(cookie: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const created = await call('POST', '/api/v1/events', { cookie, body: eventPayload(overrides) })
  expect(created.status).toBe(201)
  const id = dataOf(created.json)?.id as string
  createdEventIds.push(id)
  const pub = await call('POST', `/api/v1/events/${id}/publish`, { cookie })
  expect(pub.status).toBe(200)
  return id
}

// ---------------------------------------------------------------------------
// SEDANG-1 — throttle: unit semua scope baru (100 lolos, ke-101 ditolak)
// ---------------------------------------------------------------------------
const NEW_SCOPES = [
  'akademia-presensi', 'akademia-nilai', 'akademia-edom', 'wisuda-daftar', 'wisuda-putuskan',
  'jadwal-kuliah', 'jadwal-kuliah-ubah', 'tugas', 'tugas-ubah', 'tugas-status', 'pengumuman',
  'api-key-hapus', 'beasiswa-putuskan', 'dokumen', 'dokumen-ubah', 'dokumen-hapus',
  'kursus', 'kursus-materi', 'kuis-buat', 'lab-buat', 'lab-nilai',
  'event-buat', 'event-ubah', 'event-publish', 'registrasi-batal', 'qr-token', 'sertifikat-terbitkan',
  'peminjaman-keputusan', 'peminjaman-serah-terima', 'peminjaman-kembalikan', 'maintenance', 'peminjaman-batal',
  'buku-tambah', 'pinjaman-kembali', 'pinjaman-hilang', 'usulan-buku', 'usulan-buku-ubah',
  'organisasi-anggota', 'organisasi-anggota-ubah', 'proker', 'proker-ubah', 'proker-tugas',
  'proker-proposal', 'proker-dokumentasi', 'karya', 'karya-kurasi', 'surat-putuskan', 'fasilitas-status',
] as const

describe('R12 SEDANG-1 — takeWriteSlot semua scope baru (unit)', () => {
  test('tiap scope baru: 100 slot lolos, ke-101 ditolak, scope/user lain tidak terdampak', () => {
    expect(WRITE_THROTTLE_LIMIT_PER_MINUTE).toBe(100)
    for (const scope of NEW_SCOPES) {
      const u = `r12-unit-${scope}-${uid()}`
      for (let i = 0; i < WRITE_THROTTLE_LIMIT_PER_MINUTE; i++) {
        expect(takeWriteSlot(u, scope).allowed).toBe(true)
      }
      expect(takeWriteSlot(u, scope).allowed).toBe(false)
      expect(takeWriteSlot(`r12-unit-lain-${uid()}`, scope).allowed).toBe(true)
      expect(takeWriteSlot(u, 'laporan').allowed).toBe(true)
    }
  })
})

// ---------------------------------------------------------------------------
// SEDANG-1 — throttle HTTP 101x (tiga scope perwakilan, user baru per scope)
// ---------------------------------------------------------------------------
describe('R12 SEDANG-1 — throttle HTTP 101x -> 429', () => {
  test.skipIf(skipDb)('POST /events 101x sebagai panitia baru -> 100x 201, ke-101 429', async () => {
    let last = 0
    const ids: string[] = []
    for (let i = 0; i < 101; i++) {
      const r = await call('POST', '/api/v1/events', { cookie: panitia2Cookie, body: eventPayload() })
      last = r.status
      if (i < 100) expect(r.status).toBe(201)
      else expect(r.status).toBe(429)
      if (r.status === 201) ids.push(dataOf(r.json)?.id as string)
    }
    expect(last).toBe(429)
    // Bersihkan 100 draft SEGERA (bukan di afterAll): daftar event file
    // test lain memakai paginasi default — 100 baris ini akan mendorong
    // baris mereka keluar dari halaman 1.
    const sql = getSql()
    for (const id of ids) await sql`DELETE FROM event WHERE id = ${id}`
  })

  test.skipIf(skipDb)('POST /perpustakaan/usulan 101x sebagai mahasiswa baru -> 100x 201, ke-101 429', async () => {
    // Mahasiswa R12_MHS2 belum pernah mengusulkan — counter scope mulai 0.
    for (let i = 0; i < 101; i++) {
      const r = await call('POST', '/api/v1/perpustakaan/usulan', {
        cookie: mhs2Cookie,
        body: { judul: `R12-Buku-${uid()}`, penulis: 'R12', alasan: 'uji throttle' },
      })
      if (i < 100) expect(r.status).toBe(201)
      else expect(r.status).toBe(429)
    }
    // Bersihkan SEGERA (alasan yang sama seperti 101x event di atas).
    await getSql()`DELETE FROM usulan_buku WHERE judul LIKE 'R12-Buku-%'`
  })

  test.skipIf(skipDb)('POST /dokumen 101x sebagai admin baru -> 100x 201, ke-101 429', async () => {
    for (let i = 0; i < 101; i++) {
      const r = await call('POST', '/api/v1/dokumen', {
        cookie: adminCookie,
        body: { judul: `R12-Dok-${uid()}`, kategori: 'peraturan', unit: 'TI', deskripsi: 'uji throttle' },
      })
      if (i < 100) expect(r.status).toBe(201)
      else expect(r.status).toBe(429)
    }
    // Bersihkan SEGERA: 100 baris ini mendorong baris D01 keluar dari
    // halaman 1 daftar dokumen (per_page default 20) — D01 gagal karenanya.
    await getSql()`DELETE FROM dokumen WHERE judul LIKE 'R12-Dok-%'`
  })
})

// ---------------------------------------------------------------------------
// RENDAH-9 — replay Idempotency-Key 101x tidak memakan slot throttle
// ---------------------------------------------------------------------------
describe('R12 RENDAH-9 — replay Idempotency-Key 101x tetap 201 tanpa 429', () => {
  test.skipIf(skipDb)('B05 replay key sama 101x -> semua 201 + id sama (tidak ada 429)', async () => {
    const d = wib(8 * DAY)
    const key = crypto.randomUUID()
    const body = { fasilitas_id: FAC_ID, tanggal: d.tanggal, jam_mulai: '10:00', jam_selesai: '11:00', keperluan: 'R12 replay B05', jumlah_orang: 5 }
    let firstId = ''
    for (let i = 0; i < 101; i++) {
      const r = await buatPeminjaman(mhsCookie, body, key)
      expect(r.status).toBe(201)
      const id = (r.body as any)?.data?.id as string
      expect(typeof id).toBe('string')
      if (i === 0) firstId = id
      else expect(id).toBe(firstId)
    }
  })

  test.skipIf(skipDb)('C102 replay key sama 101x -> semua 201 + id sama (tidak ada 429)', async () => {
    const key = crypto.randomUUID()
    let firstId = ''
    for (let i = 0; i < 101; i++) {
      const r = await call('POST', '/api/v1/laporan/', {
        cookie: mhsCookie,
        body: { kategori: 'lainnya', lokasi: 'R12 Lokasi', deskripsi: 'R12 replay C102', },
        headers: { 'Idempotency-Key': key },
      })
      expect(r.status).toBe(201)
      const id = dataOf(r.json)?.id as string
      if (i === 0) firstId = id
      else expect(id).toBe(firstId)
    }
  })

  test.skipIf(skipDb)('E06 replay key sama 101x -> semua 201 + registrasi sama (tidak ada 429)', async () => {
    const id = await createPublished(panitiaCookie)
    const key = crypto.randomUUID()
    let firstId = ''
    for (let i = 0; i < 101; i++) {
      const r = await call('POST', `/api/v1/events/${id}/registrasi`, {
        cookie: mhsCookie,
        headers: { 'Idempotency-Key': key },
      })
      expect(r.status).toBe(201)
      const rid = dataOf(r.json)?.id as string
      if (i === 0) firstId = rid
      else expect(rid).toBe(firstId)
    }
  })
})

// ---------------------------------------------------------------------------
// RENDAH-1 — hash SHA-256 token QR + kode verifikasi (migrasi 018)
// ---------------------------------------------------------------------------
describe('R12 RENDAH-1 — token QR + kode sertifikat disimpan sebagai hash', () => {
  test.skipIf(skipDb)('POST qr-token -> DB token_hash = sha256(token); presensi via hash lolos meski token plaintext di-acak', async () => {
    const win = windowSatuHari(-60 * 60 * 1000, 2 * 60 * 60 * 1000)
    const id = await createPublished(panitiaCookie, { tanggal: win.tanggal, jam_mulai: win.jam_mulai, jam_selesai: win.jam_selesai, kuota: 10 })
    const reg = await call('POST', `/api/v1/events/${id}/registrasi`, { cookie: mhsCookie })
    expect(reg.status).toBe(201)
    const qr = await call('POST', `/api/v1/events/${id}/qr-token`, { cookie: panitiaCookie })
    expect(qr.status).toBe(201)
    const token = dataOf(qr.json)?.token as string
    expect(typeof token).toBe('string')
    const sql = getSql()
    const rows = (await sql`SELECT token, token_hash FROM qr_token_event WHERE event_id = ${id} AND status = 'aktif'`) as Array<{ token: string; token_hash: string | null }>
    expect(rows.length).toBe(1)
    expect(rows[0].token_hash).toBe(sha256Hex(token))
    // Bukti verifikasi memakai HASH, bukan plaintext: acak kolom token —
    // presensi dengan token asli harus tetap lolos (hash tidak berubah).
    // Nilai acak dipilih dari alfabet kode (bukan 'ZZZZZZ' — itu sentinel
    // yang dipakai attendance.test.ts untuk "kode salah") dan DIPULIHKAN
    // sesudahnya supaya tidak mencemari test lain yang berbagi DB test.
    await sql`UPDATE qr_token_event SET token = 'QWERTY' WHERE event_id = ${id} AND status = 'aktif'`
    const hadir = await call('POST', `/api/v1/events/${id}/presensi`, { cookie: mhsCookie, body: { token_qr: token } })
    expect(hadir.status).toBe(200)
    await sql`UPDATE qr_token_event SET token = ${token} WHERE event_id = ${id} AND status = 'aktif'`
    // Token salah tetap ditolak.
    const salah = await call('POST', `/api/v1/events/${id}/presensi`, { cookie: mhs2Cookie, body: { token_qr: 'AAAAAA' } })
    expect([404, 409]).toContain(salah.status)
  })

  test.skipIf(skipDb)('sertifikat: kode benar -> 200; kode salah -> 404; verify via hash lolos meski kode plaintext di-acak', async () => {
    const win = windowSatuHari(-60 * 60 * 1000, 2 * 60 * 60 * 1000)
    const id = await createPublished(panitiaCookie, { tanggal: win.tanggal, jam_mulai: win.jam_mulai, jam_selesai: win.jam_selesai, kuota: 10 })
    const reg = await call('POST', `/api/v1/events/${id}/registrasi`, { cookie: mhsCookie })
    expect(reg.status).toBe(201)
    const qr = await call('POST', `/api/v1/events/${id}/qr-token`, { cookie: panitiaCookie })
    const token = dataOf(qr.json)?.token as string
    const hadir = await call('POST', `/api/v1/events/${id}/presensi`, { cookie: mhsCookie, body: { token_qr: token } })
    expect(hadir.status).toBe(200)
    const terbit = await call('POST', `/api/v1/events/${id}/sertifikat/terbitkan`, { cookie: panitiaCookie })
    expect(terbit.status).toBe(200)
    const mine = await call('GET', '/api/v1/sertifikat/me', { cookie: mhsCookie })
    expect(mine.status).toBe(200)
    const certs = (dataOf(mine.json) ?? []) as Array<{ kode_verifikasi: string }>
    const kode = certs.find((c) => /^SUPERPNJ-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(c?.kode_verifikasi ?? ''))?.kode_verifikasi
    expect(typeof kode).toBe('string')
    const sql = getSql()
    const rows = (await sql`SELECT kode_verifikasi, kode_verifikasi_hash FROM sertifikat WHERE kode_verifikasi = ${kode as string}`) as Array<{ kode_verifikasi: string; kode_verifikasi_hash: string | null }>
    expect(rows.length).toBe(1)
    expect(rows[0].kode_verifikasi_hash).toBe(sha256Hex(kode as string))
    const ok = await call('GET', `/api/v1/verify/certificate/${kode}`)
    expect(ok.status).toBe(200)
    expect(dataOf(ok.json)?.valid).toBe(true)
    const salah = await call('GET', '/api/v1/verify/certificate/SUPERPNJ-XXXX-YYYY')
    expect(salah.status).toBe(404)
    // Bukti verify memakai HASH: acak kolom plaintext — kode asli tetap valid.
    // Nilai acak DIPULIHKAN sesudahnya supaya tidak mencemari test lain.
    await sql`UPDATE sertifikat SET kode_verifikasi = 'SUPERPNJ-AAAA-BBBB' WHERE kode_verifikasi = ${kode as string}`
    const ok2 = await call('GET', `/api/v1/verify/certificate/${kode}`)
    expect(ok2.status).toBe(200)
    expect(dataOf(ok2.json)?.valid).toBe(true)
    await sql`UPDATE sertifikat SET kode_verifikasi = ${kode as string} WHERE kode_verifikasi = 'SUPERPNJ-AAAA-BBBB'`
  })
})

// ---------------------------------------------------------------------------
// RENDAH-2 — resolveAttachment: prefix laporan/ + objek harus ada di MinIO
// ---------------------------------------------------------------------------
describe('R12 RENDAH-2 — foto_url/lampiran_url: prefix + keberadaan objek', () => {
  test.skipIf(skipDb)("key 'dokumen/...' -> 400 (prefix bukan laporan/)", async () => {
    const r = await call('POST', '/api/v1/laporan/', {
      cookie: mhsCookie,
      body: { kategori: 'lainnya', lokasi: 'R12 Lokasi', deskripsi: 'R12 prefix dokumen', foto_url: `dokumen/${crypto.randomUUID()}.jpg` },
    })
    expect(r.status).toBe(400)
  })

  test.skipIf(skipDb)("key 'laporan/<uuid>.jpg' yang tidak ada di MinIO -> 400", async () => {
    const r = await call('POST', '/api/v1/laporan/', {
      cookie: mhsCookie,
      body: { kategori: 'lainnya', lokasi: 'R12 Lokasi', deskripsi: 'R12 key karangan', foto_url: `laporan/${crypto.randomUUID()}.jpg` },
    })
    expect(r.status).toBe(400)
  })

  test.skipIf(skipDb)('key laporan yang ADA di MinIO -> 201; jalur upload file tetap jalan', async () => {
    const key = `laporan/${crypto.randomUUID()}.jpg`
    await s3.write(key, new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])]), { type: 'image/png' })
    const r = await call('POST', '/api/v1/laporan/', {
      cookie: mhsCookie,
      body: { kategori: 'lainnya', lokasi: 'R12 Lokasi', deskripsi: 'R12 key ada', foto_url: key },
    })
    expect(r.status).toBe(201)
    expect(dataOf(r.json)?.foto_url).toBe(key)
    // Jalur upload file (multipart) tetap jalan — foto PNG valid.
    const fd = new FormData()
    fd.append('kategori', 'lainnya')
    fd.append('lokasi', 'R12 Lokasi')
    fd.append('deskripsi', 'R12 upload file')
    fd.append('foto', new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'foto.png', { type: 'image/png' }))
    const res = await app.handle(new Request(`${BASE}/api/v1/laporan/`, { method: 'POST', headers: { Cookie: mhsCookie }, body: fd }))
    expect([200, 201]).toContain(res.status)
  })
})

// ---------------------------------------------------------------------------
// RENDAH-3 — CSV anti-formula OWASP
// ---------------------------------------------------------------------------
describe('R12 RENDAH-3 — buildRecapCsv pola OWASP + semua kolom lewat esc()', () => {
  test('" =2+2", "\\r=2+2", "|calc", "%2+2" -> semua ter-prefix apostrof', () => {
    const recap = {
      eventId: 'ev-r12', judul: 'Event R12', kuota: 10, terdaftar: 4, hadir: 0,
      waitingList: 0, batal: 0, sisaKuota: 6, sertifikatTerbit: 0,
      pendaftar: [
        { registrasiId: 'r1', namaPeserta: ' =2+2', status: 'terdaftar', registeredAt: '2026-11-28T00:00:00.000Z' },
        { registrasiId: 'r2', namaPeserta: '\r=2+2', status: 'terdaftar', registeredAt: '2026-11-28T00:00:00.000Z' },
        { registrasiId: 'r3', namaPeserta: '|calc', status: 'terdaftar', registeredAt: '2026-11-28T00:00:00.000Z' },
        { registrasiId: 'r4', namaPeserta: '%2+2', status: 'terdaftar', registeredAt: '2026-11-28T00:00:00.000Z' },
        { registrasiId: 'r5', namaPeserta: 'Biasa', status: '=2+2', registeredAt: '\r=2+2' },
      ],
      sertifikat: [],
    }
    const csv = buildRecapCsv(recap as never)
    const lines = csv.trim().split('\n')
    expect(lines.length).toBe(6)
    // 4 nama formula + status formula + registered_at formula -> prefix '.
    expect(lines[1]).toContain(`"' =2+2"`)
    expect(lines[2]).toContain(`"'\r=2+2"`)
    expect(lines[3]).toContain(`"'|calc"`)
    expect(lines[4]).toContain(`"'%2+2"`)
    expect(lines[5]).toContain(`"'=2+2"`)
    expect(lines[5]).toContain(`"'\r=2+2"`)
    // Nama biasa tidak ikut ter-prefix.
    expect(lines[5].startsWith('"Biasa"')).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// SEDANG-1 (backend) — race B05-vs-B11 + B07-vs-B11 + updateEvent maintenance
// ---------------------------------------------------------------------------
describe('R12 SEDANG-1 — race maintenance vs peminjaman/event', () => {
  test.skipIf(skipDb)('berurutan: B11 dulu -> B05 slot sama 409; B05 menunggu dulu -> B11 slot sama 409; B07 setuju dulu -> B11 409', async () => {
    const d = wib(9 * DAY)
    const slot = { tanggal: d.tanggal, jam_mulai: '10:00', jam_selesai: '12:00' }
    // B11 dulu -> B05 409.
    const m1 = await buatMaintenance(pengelolaCookie, FAC_ID, { ...slot, alasan: 'R12 maint 1' })
    expect(m1.status).toBe(201)
    const b1 = await buatPeminjaman(mhsCookie, { fasilitas_id: FAC_ID, ...slot, keperluan: 'R12 bentrok maint', jumlah_orang: 5 }, crypto.randomUUID())
    expect(b1.status).toBe(409)
    // Slot lain: B05 menunggu dulu -> B11 409.
    const slot2 = { tanggal: d.tanggal, jam_mulai: '13:00', jam_selesai: '14:00' }
    const pid = await buatPeminjamanMenunggu(mhsCookie, { fasilitas_id: FAC_ID, ...slot2, keperluan: 'R12 menunggu', jumlah_orang: 5 })
    const m2 = await buatMaintenance(pengelolaCookie, FAC_ID, { ...slot2, alasan: 'R12 maint 2' })
    expect(m2.status).toBe(409)
    // B07 setujui -> B11 409.
    const ok = await putuskan(pengelolaCookie, pid, 'disetujui')
    expect(ok.status).toBe(200)
    const m3 = await buatMaintenance(pengelolaCookie, FAC_ID, { ...slot2, alasan: 'R12 maint 3' })
    expect(m3.status).toBe(409)
  })

  test.skipIf(skipDb)('konkuren: B05 + B11 bersamaan ke slot sama -> tepat satu 201, satu 409', async () => {
    const d = wib(10 * DAY)
    const slot = { tanggal: d.tanggal, jam_mulai: '10:00', jam_selesai: '12:00' }
    const [b, m] = await Promise.all([
      buatPeminjaman(mhsCookie, { fasilitas_id: FAC_ID, ...slot, keperluan: 'R12 race B05', jumlah_orang: 5 }, crypto.randomUUID()),
      buatMaintenance(pengelolaCookie, FAC_ID, { ...slot, alasan: 'R12 race B11' }),
    ])
    const statuses = [b.status, m.status].sort()
    expect(statuses).toEqual([201, 409])
  })

  test.skipIf(skipDb)('konkuren: B07 setujui + B11 bersamaan ke slot sama -> tepat satu lolos, satu 409', async () => {
    const d = wib(11 * DAY)
    const slot = { tanggal: d.tanggal, jam_mulai: '10:00', jam_selesai: '12:00' }
    const pid = await buatPeminjamanMenunggu(mhsCookie, { fasilitas_id: FAC_ID, ...slot, keperluan: 'R12 race B07', jumlah_orang: 5 })
    const [a, m] = await Promise.all([
      putuskan(pengelolaCookie, pid, 'disetujui'),
      buatMaintenance(pengelolaCookie, FAC_ID, { ...slot, alasan: 'R12 race B11 vs B07' }),
    ])
    const statuses = [a.status, m.status].sort()
    expect(statuses).toEqual([200, 409])
  })

  test.skipIf(skipDb)('updateEvent: event publikasi digeser ke slot maintenance aktif -> 409', async () => {
    const d = wib(12 * DAY)
    const id = await createPublished(panitiaCookie, { tanggal: d.tanggal, jam_mulai: '10:00', jam_selesai: '12:00', ruangan_id: FAC_ID })
    const m = await buatMaintenance(pengelolaCookie, FAC_ID, { tanggal: d.tanggal, jam_mulai: '14:00', jam_selesai: '15:00', alasan: 'R12 maint event' })
    expect(m.status).toBe(201)
    const geser = await call('PATCH', `/api/v1/events/${id}`, { cookie: panitiaCookie, body: { jam_mulai: '14:00', jam_selesai: '15:00' } })
    expect(geser.status).toBe(409)
  })
})

// ---------------------------------------------------------------------------
// RENDAH-4 — maintenance soft-delete tidak memblokir slot
// ---------------------------------------------------------------------------
describe('R12 RENDAH-4 — deleted_at maintenance tidak memblokir', () => {
  test.skipIf(skipDb)('maintenance di-soft-delete -> slot bisa dipinjam lagi (findAlternatives/getAvailability/calendar)', async () => {
    const d = wib(13 * DAY)
    const slot = { tanggal: d.tanggal, jam_mulai: '10:00', jam_selesai: '12:00' }
    const m = await buatMaintenance(pengelolaCookie, FAC_ID, { ...slot, alasan: 'R12 maint hapus' })
    expect(m.status).toBe(201)
    const mid = (m.body as any)?.data?.id as string
    const sql = getSql()
    await sql`UPDATE jadwal_maintenance SET deleted_at = now() WHERE id = ${mid}`
    const b = await buatPeminjaman(mhsCookie, { fasilitas_id: FAC_ID, ...slot, keperluan: 'R12 sesudah hapus maint', jumlah_orang: 5 }, crypto.randomUUID())
    expect(b.status).toBe(201)
  })
})

// ---------------------------------------------------------------------------
// SEDANG-3 — PATCH /fasilitas/:id/status (B13)
// ---------------------------------------------------------------------------
describe('R12 SEDANG-3 — PATCH /fasilitas/:id/status pulihkan maintenance', () => {
  test.skipIf(skipDb)('return rusak -> maintenance -> PATCH status -> tersedia -> bisa dipinjam lagi', async () => {
    const d = wib(14 * DAY)
    const slot = { tanggal: d.tanggal, jam_mulai: '10:00', jam_selesai: '12:00' }
    const pid = await buatPeminjamanMenunggu(mhsCookie, { fasilitas_id: FAC_ID, ...slot, keperluan: 'R12 rusak', jumlah_orang: 5 })
    expect((await putuskan(pengelolaCookie, pid, 'disetujui')).status).toBe(200)
    expect((await serahTerima(pengelolaCookie, pid)).status).toBe(200)
    expect((await kembalikan(pengelolaCookie, pid, 'rusak parah, layar pecah')).status).toBe(200)
    const sql = getSql()
    const fac = (await sql`SELECT status FROM fasilitas WHERE id = ${FAC_ID}`) as Array<{ status: string }>
    expect(fac[0]?.status).toBe('maintenance')
    // Selama maintenance, peminjaman slot lain di hari yang sama tetap bisa
    // (status memblokir SEMUA slot di getAvailability, tapi B05 menolak
    // fasilitas non-tersedia) — pastikan B05 ditolak dulu.
    const tolak = await buatPeminjaman(mhsCookie, { fasilitas_id: FAC_ID, tanggal: d.tanggal, jam_mulai: '13:00', jam_selesai: '14:00', keperluan: 'R12 saat maint', jumlah_orang: 5 }, crypto.randomUUID())
    expect([400, 409]).toContain(tolak.status)
    const pulih = await call('PATCH', `/api/v1/fasilitas/${FAC_ID}/status`, { cookie: pengelolaCookie, body: { status: 'tersedia' } })
    expect(pulih.status).toBe(200)
    expect(dataOf(pulih.json)?.status).toBe('tersedia')
    const lagi = await buatPeminjaman(mhsCookie, { fasilitas_id: FAC_ID, tanggal: d.tanggal, jam_mulai: '13:00', jam_selesai: '14:00', keperluan: 'R12 sesudah pulih', jumlah_orang: 5 }, crypto.randomUUID())
    expect(lagi.status).toBe(201)
  })

  test.skipIf(skipDb)('mahasiswa -> 403; body nonaktif -> 400 (putaran 13: body hanya tersedia); fasilitas hilang -> 404', async () => {
    const sql = getSql()
    await sql`UPDATE fasilitas SET status = 'maintenance' WHERE id = ${FAC_ID}`
    const mhs = await call('PATCH', `/api/v1/fasilitas/${FAC_ID}/status`, { cookie: mhsCookie, body: { status: 'tersedia' } })
    expect(mhs.status).toBe(403)
    const pulih = await call('PATCH', `/api/v1/fasilitas/${FAC_ID}/status`, { cookie: pengelolaCookie, body: { status: 'tersedia' } })
    expect(pulih.status).toBe(200)
    const nonaktif = await call('PATCH', `/api/v1/fasilitas/${FAC_ID}/status`, { cookie: pengelolaCookie, body: { status: 'nonaktif' } })
    // Putaran 13 (item 9): FasilitasStatusBody dipersempit ke 'tersedia' —
    // 'nonaktif' kini ditolak validasi skema: 400 VALIDATION_ERROR (kanonik,
    // bukan 422; bukan 400 dari service).
    expect(nonaktif.status).toBe(400)
    const hilang = await call('PATCH', `/api/v1/fasilitas/${crypto.randomUUID()}/status`, { cookie: pengelolaCookie, body: { status: 'tersedia' } })
    expect(hilang.status).toBe(404)
  })
})

// ---------------------------------------------------------------------------
// RENDAH-7 + RENDAH-8 — POST qr-token 200/201, rotate, revoke, 404/409
// ---------------------------------------------------------------------------
describe('R12 RENDAH-7 — POST qr-token 200/201 + rotate + revoke', () => {
  test.skipIf(skipDb)('POST kedua -> 200 + token sama; rotate -> token baru + lama kedaluwarsa; revoke -> GET 404', async () => {
    const id = await createPublished(panitiaCookie)
    const first = await call('POST', `/api/v1/events/${id}/qr-token`, { cookie: panitiaCookie })
    expect(first.status).toBe(201)
    const token1 = dataOf(first.json)?.token as string
    const second = await call('POST', `/api/v1/events/${id}/qr-token`, { cookie: panitiaCookie })
    expect(second.status).toBe(200)
    expect(dataOf(second.json)?.token).toBe(token1)
    const rot = await call('POST', `/api/v1/events/${id}/qr-token/rotate`, { cookie: panitiaCookie })
    expect(rot.status).toBe(201)
    const token2 = dataOf(rot.json)?.token as string
    expect(typeof token2).toBe('string')
    expect(token2).not.toBe(token1)
    const sql = getSql()
    const lama = (await sql`SELECT status FROM qr_token_event WHERE event_id = ${id} AND token = ${token1}`) as Array<{ status: string }>
    expect(lama[0]?.status).toBe('kedaluwarsa')
    const rev = await call('POST', `/api/v1/events/${id}/qr-token/revoke`, { cookie: panitiaCookie })
    expect(rev.status).toBe(200)
    expect(dataOf(rev.json)?.status).toBe('dicabut')
    const get = await call('GET', `/api/v1/events/${id}/qr-token`, { cookie: panitiaCookie })
    expect(get.status).toBe(404)
    expect(get.json?.error?.code).toBe('NOT_FOUND')
  })

  test.skipIf(skipDb)('rotate/revoke event hilang -> 404; mahasiswa rotate -> 403', async () => {
    const hilang = crypto.randomUUID()
    const r1 = await call('POST', `/api/v1/events/${hilang}/qr-token/rotate`, { cookie: panitiaCookie })
    expect(r1.status).toBe(404)
    const r2 = await call('POST', `/api/v1/events/${hilang}/qr-token/revoke`, { cookie: panitiaCookie })
    expect(r2.status).toBe(404)
    const id = await createPublished(panitiaCookie)
    const mhs = await call('POST', `/api/v1/events/${id}/qr-token/rotate`, { cookie: mhsCookie })
    expect(mhs.status).toBe(403)
  })
})
