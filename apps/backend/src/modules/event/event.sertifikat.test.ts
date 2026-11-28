// SuperPNJ — Modul E Event — test kontrak E11–E13 (sertifikat) +
// verifikasi publik UC-06 + trigger DB trg_sertifikat_hanya_hadir.
// KONTRAK:
//   - openapi-integrasi.md §2.6 (E11–E13) + §1.4 + §3 skema Sertifikat /
//     VerifikasiSertifikat + §1.2 (publik: hanya /public/events dan
//     /verify/certificate/{kode}).
//   - panduan-implementasi-teknis.md §2i butir 3–5 (gerbang `hadir` DUA lapis:
//     service menolak 422 + trigger DB menolak INSERT; kode acak
//     SUPERPNJ-XXXX-XXXX; verifikasi publik hanya nama+event+status, tanpa
//     NIM/email; rate limit 60/menit/IP) + §3.3.
//   - fondasi-sistem.md §1.3.5 (UC-37: sertifikat HANYA bila hadir;
//     pelanggaran = cacat P0) + §1.3.7 butir 3 (privasi halaman publik).
//   - database-schema.sql: trigger trg_sertifikat_hanya_hadir (BEFORE INSERT
//     ON sertifikat -> superpnj.cek_sertifikat_hadir()); tabel sertifikat
//     (registrasi_id UNIQUE, kode_verifikasi UNIQUE, file_url, snapshot nama).
//
// STATUS SAAT DITULIS: routes E11–E13 + /verify BELUM ADA (modul masih stub)
// dan Postgres test TIDAK terjangkau di VM ini (DATABASE_URL dummy di script
// `bun run test` menunjuk localhost:5432 yang tidak jalan) — test HTTP GAGAL
// sekarang (menunggu implementasi); test trigger DB DI-SKIP otomatis bila DB
// tidak terjangkau (skip = "menunggu DB + migrasi", bukan lolos).
//
// AUTH: lihat header event.routes.test.ts — sesi via env
// SUPERPNJ_TEST_COOKIE_PANITIA / _PANITIA_2 / _MAHASISWA / _MAHASISWA_2 /
// _DOSEN.
//
// ASUMSI YANG DIPIN TEST INI:
//   C1. E12 untuk event yang TIDAK PUNYA registrasi `hadir` sama sekali ->
//       422 INVALID_TRANSITION (kontrak §2i hanya menulis "ditolak 422").
//       E12 untuk event dengan NOL pendaftar hadir TETAPI event valid -> 200
//       dengan data [] (bukan error) — penerbitan massal yang tidak menemukan
//       target bukanlah kegagalan.
//   C2. E13: mahasiswa lain (bukan pemilik) -> 404 NOT_FOUND (aturan IDOR
//       panduan §2d menang atas daftar 403 di OpenAPI §3 — 403 dicadangkan
//       untuk peran yang sama sekali tidak berhak, mis. dosen).
//   C3. E13 mengembalikan JSON {data:{file_url, kode_verifikasi, ...}} sesuai
//       OpenAPI §3 (bukan byte PDF mentah).
//   C4. Verifikasi publik mengembalikan {data:{valid, nama_peserta,
//       nama_event, kode_verifikasi}} (envelope P-API-05; skema
//       VerifikasiSertifikat di §3 ditulis tanpa wrapper `data` — test
//       menerima keduanya lewat dataOf()).
//   C5. Kode sertifikat: /^SUPERPNJ-[A-Z0-9]{4}-[A-Z0-9]{4}$/ (contoh kontrak:
//       SUPERPNJ-7K2Q-9X4M).
//   C6. Rantai "hadir" memakai asumsi B4 dari event.registrasi-presensi.test.ts
//       (event `berlangsung` dari jendela waktu).
//
// Cara jalan: `bun run test` dari apps/backend (bun test, app.handle, tanpa port).
import { describe, expect, test } from 'bun:test'
import { app } from '../../app'
import { getSql } from '../../core/db'

type Json = Record<string, any>
const BASE = 'http://localhost'
const KODE_RE = /^SUPERPNJ-[A-Z0-9]{4}-[A-Z0-9]{4}$/

const COOKIE = {
  panitia: Bun.env.SUPERPNJ_TEST_COOKIE_PANITIA ?? '',
  panitia2: Bun.env.SUPERPNJ_TEST_COOKIE_PANITIA_2 ?? '',
  mahasiswa: Bun.env.SUPERPNJ_TEST_COOKIE_MAHASISWA ?? '',
  mahasiswa2: Bun.env.SUPERPNJ_TEST_COOKIE_MAHASISWA_2 ?? '',
  dosen: Bun.env.SUPERPNJ_TEST_COOKIE_DOSEN ?? '',
} as const
type RoleKey = keyof typeof COOKIE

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

/**
 * Jendela event SATU hari kalender WIB dari dua offset relatif terhadap
 * sekarang. Model produk (satu `tanggal` + jam_mulai/jam_selesai) tidak bisa
 * mewakili event lintas tengah malam: `wib(-1 jam)` + `wib(+2 jam)` pada
 * 22.30 WIB menghasilkan jam_selesai 00.30 < jam_mulai 21.30 pada tanggal
 * yang sama -> create 400 dan SEMUA test E09/E11/E12/E13 yang memakai setup
 * berlangsung GAGAL SETELAH 22.00 WIB (ditemukan rekonsiliasi 25 Nov 2026).
 * Jepit: akhir yang jatuh besok -> selesai 23.59 hari ini; awal yang masih
 * kemarin -> mulai 00.00 hari ini. Jendela "berlangsung" tetap mengandung
 * sekarang; jendela lampau tetap seluruhnya sebelum sekarang.
 */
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
  opts: { role?: RoleKey; body?: unknown; headers?: Record<string, string> } = {},
) {
  const headers: Record<string, string> = { ...opts.headers }
  if (opts.role && COOKIE[opts.role]) headers.Cookie = `__Host-sid=${COOKIE[opts.role]}`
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

const dataOf = (json: Json | null): any => (json === null ? null : (json.data ?? json))

function expectError(json: Json | null, code: string) {
  expect(json).not.toBeNull()
  expect(json?.error?.code).toBe(code)
  expect(typeof json?.error?.message).toBe('string')
  expect(typeof json?.request_id).toBe('string')
}

function eventPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const d = wib(7 * 24 * 3600 * 1000)
  return {
    judul: `Event Uji ${uid()}`,
    deskripsi: 'Event untuk test kontrak Modul E',
    tanggal: d.tanggal,
    jam_mulai: '10:00',
    jam_selesai: '12:00',
    kuota: 10,
    ...overrides,
  }
}

async function createPublished(overrides: Record<string, unknown> = {}): Promise<string> {
  const created = await call('POST', '/api/v1/events', { role: 'panitia', body: eventPayload(overrides) })
  expect(created.status).toBe(201)
  const id = dataOf(created.json)?.id as string
  const pub = await call('POST', `/api/v1/events/${id}/publish`, { role: 'panitia' })
  expect(pub.status).toBe(200)
  return id
}

async function registrantList(eventId: string): Promise<any[]> {
  const r = await call('GET', `/api/v1/events/${eventId}/registrasi`, { role: 'panitia' })
  expect(r.status).toBe(200)
  const d = dataOf(r.json)
  return Array.isArray(d) ? d : (d?.registrasi ?? d?.pendaftar ?? d?.data ?? [])
}

/** Rantai UC-36+UC-37: event berlangsung + mahasiswa HADIR (via token_qr). */
async function setupHadir() {
  const win = windowSatuHari(-60 * 60 * 1000, 2 * 60 * 60 * 1000)
  const eventId = await createPublished({
    tanggal: win.tanggal,
    jam_mulai: win.jam_mulai,
    jam_selesai: win.jam_selesai,
    kuota: 10,
  })
  const reg = await call('POST', `/api/v1/events/${eventId}/registrasi`, { role: 'mahasiswa' })
  expect(reg.status).toBe(201)
  const qr = await call('POST', `/api/v1/events/${eventId}/qr-token`, { role: 'panitia' })
  expect(qr.status).toBe(201)
  const pres = await call('POST', `/api/v1/events/${eventId}/presensi`, {
    role: 'mahasiswa',
    body: { token_qr: dataOf(qr.json)?.token },
  })
  expect(pres.status).toBe(200)
  return { eventId }
}

async function myCertificates(): Promise<any[]> {
  const r = await call('GET', '/api/v1/sertifikat/me', { role: 'mahasiswa' })
  expect(r.status).toBe(200)
  const d = dataOf(r.json)
  return Array.isArray(d) ? d : (d?.sertifikat ?? d?.data ?? [])
}

// ---------------------------------------------------------------- E11: sertifikat saya
describe('E11 GET /api/v1/sertifikat/me (UC-37)', () => {
  test('tanpa login -> 401', async () => {
    const { status, json } = await call('GET', '/api/v1/sertifikat/me')
    expect(status).toBe(401)
    expectError(json, 'UNAUTHORIZED')
  })

  test('panitia -> 403 FORBIDDEN (endpoint milik mahasiswa)', async () => {
    const { status, json } = await call('GET', '/api/v1/sertifikat/me', { role: 'panitia' })
    expect(status).toBe(403)
    expectError(json, 'FORBIDDEN')
  })

  test('mahasiswa tanpa sertifikat -> 200 data [] (bukan error)', async () => {
    const { status, json } = await call('GET', '/api/v1/sertifikat/me', { role: 'mahasiswa' })
    expect(status).toBe(200)
    expect(Array.isArray(dataOf(json))).toBe(true)
  })

  test('setelah hadir + terbit -> 200, kode format SUPERPNJ-XXXX-XXXX', async () => {
    const { eventId } = await setupHadir()
    const issued = await call('POST', `/api/v1/events/${eventId}/sertifikat/terbitkan`, { role: 'panitia' })
    expect(issued.status).toBe(200)
    const certs = await myCertificates()
    expect(certs.length).toBeGreaterThanOrEqual(1)
    const mine = certs.find((c) => KODE_RE.test(c?.kode_verifikasi ?? ''))
    expect(mine).toBeDefined()
    expect(typeof mine?.file_url).toBe('string')
    expect((mine?.file_url as string).length).toBeGreaterThan(0)
    expect(typeof mine?.diterbitkan_at).toBe('string')
  })
})

// ---------------------------------------------------------------- E12: terbitkan
describe('E12 POST /api/v1/events/{id}/sertifikat/terbitkan (UC-37)', () => {
  test('tanpa login -> 401', async () => {
    const { status, json } = await call('POST', `/api/v1/events/${crypto.randomUUID()}/sertifikat/terbitkan`)
    expect(status).toBe(401)
    expectError(json, 'UNAUTHORIZED')
  })

  test('mahasiswa -> 403 FORBIDDEN (hanya panitia pembuat / sistem)', async () => {
    const id = await createPublished()
    const { status, json } = await call('POST', `/api/v1/events/${id}/sertifikat/terbitkan`, {
      role: 'mahasiswa',
    })
    expect(status).toBe(403)
    expectError(json, 'FORBIDDEN')
  })

  test('IDOR: panitia lain -> 404 (bukan 403)', async () => {
    const id = await createPublished()
    const { status, json } = await call('POST', `/api/v1/events/${id}/sertifikat/terbitkan`, {
      role: 'panitia2',
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('id acak -> 404', async () => {
    const { status, json } = await call('POST', `/api/v1/events/${crypto.randomUUID()}/sertifikat/terbitkan`, {
      role: 'panitia',
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('hadir -> 200 terbit, kode acak format SUPERPNJ-XXXX-XXXX + unik', async () => {
    const { eventId } = await setupHadir()
    const { status, json } = await call('POST', `/api/v1/events/${eventId}/sertifikat/terbitkan`, {
      role: 'panitia',
    })
    expect(status).toBe(200)
    const d = dataOf(json)
    const list = Array.isArray(d) ? d : (d?.sertifikat ?? d?.data ?? [d])
    expect(list.length).toBeGreaterThanOrEqual(1)
    const codes = list.map((c: any) => c?.kode_verifikasi as string)
    for (const code of codes) expect(KODE_RE.test(code)).toBe(true)
    expect(new Set(codes).size).toBe(codes.length) // unik
  })

  test('terbitkan dua kali -> idempotent, TIDAK ada sertifikat ganda', async () => {
    const { eventId } = await setupHadir()
    const first = await call('POST', `/api/v1/events/${eventId}/sertifikat/terbitkan`, { role: 'panitia' })
    expect(first.status).toBe(200)
    const countAfterFirst = (await myCertificates()).length
    const second = await call('POST', `/api/v1/events/${eventId}/sertifikat/terbitkan`, { role: 'panitia' })
    expect(second.status).toBe(200)
    const countAfterSecond = (await myCertificates()).length
    expect(countAfterSecond).toBe(countAfterFirst)
    // Dan E12 kedua tidak mengembalikan kode baru untuk registrasi yang sama.
    const d2 = dataOf(second.json)
    const list2 = Array.isArray(d2) ? d2 : (d2?.sertifikat ?? d2?.data ?? [])
    expect(list2.length).toBe(0)
  })

  test('BUKAN hadir (hanya terdaftar) -> 422 + TIDAK ada sertifikat yang tercipta', async () => {
    const id = await createPublished()
    const reg = await call('POST', `/api/v1/events/${id}/registrasi`, { role: 'mahasiswa' })
    expect(reg.status).toBe(201)
    expect(dataOf(reg.json)?.status).toBe('terdaftar') // belum hadir
    const before = (await myCertificates()).length
    const { status, json } = await call('POST', `/api/v1/events/${id}/sertifikat/terbitkan`, {
      role: 'panitia',
    })
    expect(status).toBe(422)
    expectError(json, 'INVALID_TRANSITION')
    expect((await myCertificates()).length).toBe(before)
  })

  test('event tanpa pendaftar hadir -> 200 data [] (bukan error, asumsi C1)', async () => {
    const id = await createPublished()
    const { status, json } = await call('POST', `/api/v1/events/${id}/sertifikat/terbitkan`, {
      role: 'panitia',
    })
    expect(status).toBe(200)
    const d = dataOf(json)
    const list = Array.isArray(d) ? d : (d?.sertifikat ?? d?.data ?? [])
    expect(list.length).toBe(0)
  })
})

// ---------------------------------------------------------------- E13: unduh
describe('E13 GET /api/v1/sertifikat/{id}/unduh (UC-37)', () => {
  async function setupIssuedCertificate() {
    const { eventId } = await setupHadir()
    const issued = await call('POST', `/api/v1/events/${eventId}/sertifikat/terbitkan`, { role: 'panitia' })
    expect(issued.status).toBe(200)
    const certs = await myCertificates()
    const cert = certs.find((c) => KODE_RE.test(c?.kode_verifikasi ?? ''))
    expect(cert).toBeDefined()
    return { eventId, certId: cert.id as string, kode: cert.kode_verifikasi as string }
  }

  test('tanpa login -> 401', async () => {
    const { status, json } = await call('GET', `/api/v1/sertifikat/${crypto.randomUUID()}/unduh`)
    expect(status).toBe(401)
    expectError(json, 'UNAUTHORIZED')
  })

  test('dosen -> 403 FORBIDDEN (bukan pemilik, bukan panitia pembuat)', async () => {
    const { certId } = await setupIssuedCertificate()
    const { status, json } = await call('GET', `/api/v1/sertifikat/${certId}/unduh`, { role: 'dosen' })
    expect(status).toBe(403)
    expectError(json, 'FORBIDDEN')
  })

  test('IDOR: mahasiswa lain (bukan pemilik) -> 404, bukan 403 (asumsi C2)', async () => {
    const { certId } = await setupIssuedCertificate()
    const { status, json } = await call('GET', `/api/v1/sertifikat/${certId}/unduh`, { role: 'mahasiswa2' })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('id acak -> 404', async () => {
    const { status, json } = await call('GET', `/api/v1/sertifikat/${crypto.randomUUID()}/unduh`, {
      role: 'mahasiswa',
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('pemilik -> 200 file_url + kode_verifikasi format', async () => {
    const { certId, kode } = await setupIssuedCertificate()
    const { status, json } = await call('GET', `/api/v1/sertifikat/${certId}/unduh`, { role: 'mahasiswa' })
    expect(status).toBe(200)
    const d = dataOf(json)
    expect(typeof d?.file_url).toBe('string')
    expect((d?.file_url as string).length).toBeGreaterThan(0)
    expect(d?.kode_verifikasi).toBe(kode)
    expect(KODE_RE.test(d?.kode_verifikasi as string)).toBe(true)
  })

  test('panitia pembuat -> 200 (boleh unduh sertifikat eventnya)', async () => {
    const { certId } = await setupIssuedCertificate()
    const { status } = await call('GET', `/api/v1/sertifikat/${certId}/unduh`, { role: 'panitia' })
    expect(status).toBe(200)
  })
})

// ------------------------------------------------------- Verifikasi publik (UC-06)
describe('GET /api/v1/verify/certificate/{kode} — publik, tanpa login (UC-06)', () => {
  async function setupVerifiedCode(): Promise<{ kode: string; namaPeserta: string; namaEvent: string }> {
    const { eventId } = await setupHadir()
    const issued = await call('POST', `/api/v1/events/${eventId}/sertifikat/terbitkan`, { role: 'panitia' })
    expect(issued.status).toBe(200)
    const certs = await myCertificates()
    const cert = certs.find((c) => KODE_RE.test(c?.kode_verifikasi ?? ''))
    expect(cert).toBeDefined()
    const detail = await call('GET', `/api/v1/events/${eventId}`, { role: 'mahasiswa' })
    return {
      kode: cert.kode_verifikasi as string,
      namaPeserta: '', // nama pemilik tidak diketahui test; dicek hanya "ada + string"
      namaEvent: dataOf(detail.json)?.judul as string,
    }
  }

  test('kode valid -> 200, hanya nama peserta + nama event + status valid (TANPA nim/email)', async () => {
    const { kode, namaEvent } = await setupVerifiedCode()
    const { status, json } = await call('GET', `/api/v1/verify/certificate/${kode}`)
    expect(status).toBe(200)
    const d = dataOf(json)
    expect(d?.valid).toBe(true)
    expect(typeof d?.nama_peserta).toBe('string')
    expect((d?.nama_peserta as string).length).toBeGreaterThan(0)
    expect(d?.nama_event).toBe(namaEvent)
    expect(d?.kode_verifikasi).toBe(kode)
    // Privasi (§1.3.7 butir 3): respons TIDAK BOLEH memuat NIM/email di level mana pun.
    const flat = JSON.stringify(json)
    expect(flat).not.toMatch(/"nim"\s*:/)
    expect(flat).not.toMatch(/"email"\s*:/)
    expect(flat).not.toMatch(/"nidn"\s*:/)
  })

  test('kode tidak ada -> 404 NOT_FOUND (tanpa login — publik)', async () => {
    const { status, json } = await call('GET', '/api/v1/verify/certificate/SUPERPNJ-ZZZZ-ZZZZ')
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('404 kode salah TIDAK dibedakan dari 404 route tak dikenal (tidak ada oracle)', async () => {
    const bad = await call('GET', '/api/v1/verify/certificate/SUPERPNJ-ZZZZ-ZZZZ')
    const unknown = await call('GET', '/api/v1/rute-yang-tidak-ada')
    expect(bad.status).toBe(404)
    expect(unknown.status).toBe(404)
    // Bentuk error sama persis: {error:{code,message,request_id}} — penyerang
    // tidak bisa membedakan "kode salah" dari "route tidak ada".
    expect(Object.keys(bad.json?.error ?? {}).sort()).toEqual(Object.keys(unknown.json?.error ?? {}).sort())
    expect(bad.json?.error?.code).toBe(unknown.json?.error?.code)
  })

  test('kode format salah -> 404 yang sama (bukan 400/422 yang membocorkan validasi)', async () => {
    const { status, json } = await call('GET', '/api/v1/verify/certificate/BUKAN-KODE')
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })
})

// --------------------------------------- Trigger DB trg_sertifikat_hanya_hadir
// Dijalankan HANYA bila Postgres terjangkau (skip bila tidak — env test dummy).
// Fixture dibuat + dibersihkan di dalam test (raw SQL, test-only — bukan
// implementasi). Kolom mengikuti database-schema.sql.
const sql = getSql()
let dbReachable = false
try {
  await Promise.race([
    sql`SELECT 1`.then(() => true),
    new Promise<boolean>((_, reject) => setTimeout(() => reject(new Error('db probe timeout')), 6000)),
  ])
  dbReachable = true
} catch {
  dbReachable = false
}

describe('Trigger DB trg_sertifikat_hanya_hadir (panduan §2i butir 3, lapis b)', () => {
  test.skipIf(!dbReachable)(
    'trigger trg_sertifikat_hanya_hadir terpasang di database',
    async () => {
      const rows = await sql`
        SELECT tgname FROM pg_trigger
        WHERE tgname = 'trg_sertifikat_hanya_hadir' AND NOT tgisinternal`
      expect(rows.length).toBe(1)
    },
  )

  test.skipIf(!dbReachable)(
    'INSERT sertifikat untuk registrasi BUKAN hadir -> trigger MENOLAK',
    async () => {
      const suffix = uid()
      const userId = crypto.randomUUID()
      const kelasId = crypto.randomUUID()
      const mhsId = crypto.randomUUID()
      const eventId = crypto.randomUUID()
      const regId = crypto.randomUUID()
      try {
        await sql`INSERT INTO users (id, nama, email, password_hash, role_aktif)
          VALUES (${userId}, ${'Peserta Uji ' + suffix}, ${'uji-' + suffix + '@demo.superpnj'}, 'x', 'mahasiswa')`
        await sql`INSERT INTO kelas (id, nama, prodi, angkatan)
          VALUES (${kelasId}, ${'TI-3X-' + suffix}, 'Teknik Informatika dan Komputer', 2024)`
        await sql`INSERT INTO mahasiswa (id, user_id, nim, prodi, kelas_id, angkatan, status_aktif)
          VALUES (${mhsId}, ${userId}, ${'DUMMY-' + suffix}, 'Teknik Informatika dan Komputer', ${kelasId}, 2024, TRUE)`
        await sql`INSERT INTO event (id, judul, penyelenggara_id, tanggal, jam_mulai, jam_selesai, kuota, status)
          VALUES (${eventId}, ${'Event Uji ' + suffix}, ${userId}, CURRENT_DATE, '10:00', '12:00', 10, 'publikasi')`
        await sql`INSERT INTO registrasi_event (id, event_id, mahasiswa_id, status)
          VALUES (${regId}, ${eventId}, ${mhsId}, 'terdaftar')`
        let threw: unknown = null
        try {
          await sql`INSERT INTO sertifikat (registrasi_id, kode_verifikasi, file_url, nama_peserta_snapshot, nama_event_snapshot)
            VALUES (${regId}, ${'SUPERPNJ-' + suffix.slice(0, 4).toUpperCase() + '-' + suffix.slice(4, 8).toUpperCase()}, 'https://example.invalid/sertifikat.pdf', 'Peserta Uji', 'Event Uji')`
        } catch (e) {
          threw = e
        }
        expect(threw).not.toBeNull()
        expect(String((threw as Error)?.message ?? threw)).toMatch(/hanya boleh diterbitkan bila registrasi berstatus hadir/)
        const rows = await sql`SELECT id FROM sertifikat WHERE registrasi_id = ${regId}`
        expect(rows.length).toBe(0)
      } finally {
        await sql`DELETE FROM registrasi_event WHERE id = ${regId}`.catch(() => {})
        await sql`DELETE FROM event WHERE id = ${eventId}`.catch(() => {})
        await sql`DELETE FROM mahasiswa WHERE id = ${mhsId}`.catch(() => {})
        await sql`DELETE FROM kelas WHERE id = ${kelasId}`.catch(() => {})
        await sql`DELETE FROM users WHERE id = ${userId}`.catch(() => {})
      }
    },
  )

  test.skipIf(!dbReachable)(
    'INSERT sertifikat untuk registrasi HADIR -> trigger MENGIZINKAN + kode format',
    async () => {
      const suffix = uid()
      const userId = crypto.randomUUID()
      const kelasId = crypto.randomUUID()
      const mhsId = crypto.randomUUID()
      const eventId = crypto.randomUUID()
      const regId = crypto.randomUUID()
      const kode = `SUPERPNJ-${suffix.slice(0, 4).toUpperCase()}-${suffix.slice(4, 8).toUpperCase()}`
      try {
        await sql`INSERT INTO users (id, nama, email, password_hash, role_aktif)
          VALUES (${userId}, ${'Peserta Uji ' + suffix}, ${'uji-' + suffix + '@demo.superpnj'}, 'x', 'mahasiswa')`
        await sql`INSERT INTO kelas (id, nama, prodi, angkatan)
          VALUES (${kelasId}, ${'TI-3X-' + suffix}, 'Teknik Informatika dan Komputer', 2024)`
        await sql`INSERT INTO mahasiswa (id, user_id, nim, prodi, kelas_id, angkatan, status_aktif)
          VALUES (${mhsId}, ${userId}, ${'DUMMY-' + suffix}, 'Teknik Informatika dan Komputer', ${kelasId}, 2024, TRUE)`
        await sql`INSERT INTO event (id, judul, penyelenggara_id, tanggal, jam_mulai, jam_selesai, kuota, status)
          VALUES (${eventId}, ${'Event Uji ' + suffix}, ${userId}, CURRENT_DATE, '10:00', '12:00', 10, 'publikasi')`
        await sql`INSERT INTO registrasi_event (id, event_id, mahasiswa_id, status)
          VALUES (${regId}, ${eventId}, ${mhsId}, 'hadir')`
        const rows = await sql`INSERT INTO sertifikat (registrasi_id, kode_verifikasi, file_url, nama_peserta_snapshot, nama_event_snapshot)
          VALUES (${regId}, ${kode}, 'https://example.invalid/sertifikat.pdf', 'Peserta Uji', 'Event Uji')
          RETURNING id, kode_verifikasi`
        expect(rows.length).toBe(1)
        expect(KODE_RE.test(rows[0].kode_verifikasi as string)).toBe(true)
      } finally {
        await sql`DELETE FROM sertifikat WHERE registrasi_id = ${regId}`.catch(() => {})
        await sql`DELETE FROM registrasi_event WHERE id = ${regId}`.catch(() => {})
        await sql`DELETE FROM event WHERE id = ${eventId}`.catch(() => {})
        await sql`DELETE FROM mahasiswa WHERE id = ${mhsId}`.catch(() => {})
        await sql`DELETE FROM kelas WHERE id = ${kelasId}`.catch(() => {})
        await sql`DELETE FROM users WHERE id = ${userId}`.catch(() => {})
      }
    },
  )
})
