// SuperPNJ — Modul E Event — test kontrak E06, E07 (registrasi/waiting list)
// + E09, E10 (presensi QR / kode manual).
// KONTRAK:
//   - openapi-integrasi.md §2.6 (E06–E10) + §1.4 + §3 skema RegistrasiEvent /
//     PresensiEvent; E09 body: {token_qr} ATAU {kode_manual (+ registrasi_id)}.
//   - panduan-implementasi-teknis.md §2i butir 1–2 + 6 (satu validasi untuk
//     QR dan manual; kuota dari baris; waiting list otomatis + promosi) + §3.3.
//   - fondasi-sistem.md §1.3.5 (UC-35: daftar/batal/naik waiting list;
//     UC-36: presensi sah -> hadir; scan kedua ditolak; token kedaluwarsa /
//     dicabut / belum terdaftar ditolak).
//
// STATUS SAAT DITULIS: routes E06–E10 BELUM ADA (modul masih stub) — test
// GAGAL sekarang dan harus menghijau setelah implementasi, tanpa diubah.
// AUTH: lihat header event.routes.test.ts — sesi via env
// SUPERPNJ_TEST_COOKIE_PANITIA / _PANITIA_2 / _MAHASISWA / _MAHASISWA_2 /
// _DOSEN. Test waiting-list/promosi butuh DUA mahasiswa berbeda.
//
// AMBIGUITAS KONTRAK YANG DIPIN TEST INI (bila implementasi memilih lain,
// ubah test + catat di dokumen — jangan diam-diam):
//   B1. SIAPA MEMANGGIL E09: tabel §2.6 menulis Panitia Event, TETAPI UC-36 +
//       panduan §2i (jalur demo utama: peserta memindai QR dengan kamera HP
//       sendiri -> tombol "Konfirmasi Hadir") menuntut peserta bisa presensi
//       mandiri dengan token_qr. Test ini memin: token_qr dipanggil MAHASISWA
//       (peserta, identitas dari session), kode_manual dipanggil PANITIA
//       (dengan registrasi_id). Dosen -> 403 di kedua jalur.
//   B2. Token kedaluwarsa -> 422 VALIDATION_ERROR. Kontrak hanya menulis
//       "ditolak" tanpa kode; 422 dipilih karena konsisten dengan pemetaan
//       ValidationError di app.ts. Bila implementasi memilih 401, ubah test ini.
//   B3. Belum terdaftar -> 404 NOT_FOUND (tidak ada baris registrasi dalam
//       lingkup) — bukan 422.
//   B4. Event `berlangsung` didapat dari jendela waktu: event dibuat dengan
//       tanggal hari ini + jam_mulai 1 jam lalu + jam_selesai 2 jam lagi, lalu
//       dipublikasikan. Test mengasumsikan sistem menganggap event itu
//       `berlangsung` saat jamnya tiba (fondasi §1.3.5: publikasi ->
//       berlangsung "saat tanggal/jam mulai tiba, atau manual oleh panitia").
//       TIDAK ADA endpoint untuk mengubah status manual ke `berlangsung` di
//       E01–E14; bila implementasi butuh transisi manual, test ini gagal dan
//       itu adalah GAP implementasi/kontrak yang harus diputuskan.
//   B5. E10 mengembalikan token + (bila ada) kode_manual 6 karakter. Bila
//       E10 tidak mengembalikan kode_manual, test memakai token sebagai kode
//       manual (fallback yang dicatat).
//   B6. Kode manual: 6 karakter, TANPA huruf ambigu 0/O/1/I/L (panduan §2i
//       butir 7), auto-uppercase — regex /^[A-HJ-NP-Z2-9]{6}$/.
//
// Cara jalan: `bun run test` dari apps/backend (bun test, app.handle, tanpa port).
import { describe, expect, test } from 'bun:test'
import { app } from '../../app'
import { getSql } from '../../core/db'

type Json = Record<string, any>
const BASE = 'http://localhost'

const COOKIE = {
  panitia: Bun.env.SUPERPNJ_TEST_COOKIE_PANITIA ?? '',
  panitia2: Bun.env.SUPERPNJ_TEST_COOKIE_PANITIA_2 ?? '',
  mahasiswa: Bun.env.SUPERPNJ_TEST_COOKIE_MAHASISWA ?? '',
  mahasiswa2: Bun.env.SUPERPNJ_TEST_COOKIE_MAHASISWA_2 ?? '',
  dosen: Bun.env.SUPERPNJ_TEST_COOKIE_DOSEN ?? '',
} as const
type RoleKey = keyof typeof COOKIE

const uid = () => crypto.randomUUID().slice(0, 8)
const MANUAL_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/ // tanpa 0/O/1/I/L (panduan §2i butir 7)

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

/** Daftar pendaftar (E08) -> list registrasi apa pun bentuk data-nya. */
async function registrantList(eventId: string): Promise<any[]> {
  const r = await call('GET', `/api/v1/events/${eventId}/registrasi`, { role: 'panitia' })
  expect(r.status).toBe(200)
  const d = dataOf(r.json)
  return Array.isArray(d) ? d : (d?.registrasi ?? d?.pendaftar ?? d?.data ?? [])
}

async function register(eventId: string, role: RoleKey = 'mahasiswa') {
  return call('POST', `/api/v1/events/${eventId}/registrasi`, { role })
}

/**
 * Rantai UC-36 lengkap: event BERLANGSUNG (jendela waktu mencakup sekarang,
 * lihat B4) + 1 pendaftar terdaftar + token QR aktif.
 * Mengembalikan { eventId, registrasiId, token, kodeManual }.
 */
async function setupBerlangsungWithRegistrant() {
  const win = windowSatuHari(-60 * 60 * 1000, 2 * 60 * 60 * 1000)
  const id = await createPublished({
    tanggal: win.tanggal,
    jam_mulai: win.jam_mulai,
    jam_selesai: win.jam_selesai,
    kuota: 10,
  })
  const reg = await register(id)
  expect(reg.status).toBe(201)
  expect(dataOf(reg.json)?.status).toBe('terdaftar')
  const registrasiId = dataOf(reg.json)?.id as string
  // Putaran 11 (RENDAH-1): token dibuat lewat POST (GET kini read-only).
  const qr = await call('POST', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
  expect(qr.status).toBe(201)
  const qd = dataOf(qr.json)
  expect(typeof qd?.token).toBe('string')
  expect((qd?.token as string).length).toBeGreaterThan(0)
  const kodeManual = (qd?.kode_manual as string | undefined) ?? (qd?.token as string)
  return { eventId: id, registrasiId, token: qd.token as string, kodeManual }
}

// ---------------------------------------------------------------- E06: daftar
describe('E06 POST /api/v1/events/{id}/registrasi (UC-35)', () => {
  test('tanpa login -> 401', async () => {
    const { status, json } = await call('POST', `/api/v1/events/${crypto.randomUUID()}/registrasi`)
    expect(status).toBe(401)
    expectError(json, 'UNAUTHORIZED')
  })

  test('panitia -> 403 FORBIDDEN (hanya mahasiswa)', async () => {
    const id = await createPublished()
    const { status, json } = await call('POST', `/api/v1/events/${id}/registrasi`, { role: 'panitia' })
    expect(status).toBe(403)
    expectError(json, 'FORBIDDEN')
  })

  test('event tidak ada -> 404', async () => {
    const { status, json } = await call('POST', `/api/v1/events/${crypto.randomUUID()}/registrasi`, {
      role: 'mahasiswa',
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('event draft -> 404 (mahasiswa tidak melihat draft, asumsi A2)', async () => {
    const created = await call('POST', '/api/v1/events', { role: 'panitia', body: eventPayload() })
    const id = dataOf(created.json)?.id as string
    const { status, json } = await call('POST', `/api/v1/events/${id}/registrasi`, { role: 'mahasiswa' })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('kuota tersedia -> 201 status terdaftar + kuota terpakai bertambah', async () => {
    const id = await createPublished({ kuota: 5 })
    const before = await call('GET', `/api/v1/events/${id}`, { role: 'mahasiswa' })
    const terdaftarBefore = dataOf(before.json)?.terdaftar as number
    const { status, json } = await register(id)
    expect(status).toBe(201)
    const d = dataOf(json)
    expect(d?.event_id).toBe(id)
    expect(d?.status).toBe('terdaftar')
    expect(typeof d?.registered_at).toBe('string')
    const after = await call('GET', `/api/v1/events/${id}`, { role: 'mahasiswa' })
    expect(dataOf(after.json)?.terdaftar).toBe(terdaftarBefore + 1)
  })

  test('kuota penuh -> 201 waiting_list (BUKAN error) + nomor waiting list', async () => {
    const id = await createPublished({ kuota: 1 })
    const first = await register(id, 'mahasiswa')
    expect(first.status).toBe(201)
    expect(dataOf(first.json)?.status).toBe('terdaftar')
    const second = await register(id, 'mahasiswa2')
    expect(second.status).toBe(201)
    expect(dataOf(second.json)?.status).toBe('waiting_list')
    // Pesan "Anda di waiting list nomor N" (UC-35) — di body atau meta.
    const text = JSON.stringify(second.json)
    expect(text).toMatch(/waiting_list/i)
  })

  test('daftar kedua oleh mahasiswa yang sama -> 409 DUPLICATE (satu baris per event)', async () => {
    const id = await createPublished()
    const first = await register(id)
    expect(first.status).toBe(201)
    const { status, json } = await register(id)
    expect(status).toBe(409)
    expectError(json, 'DUPLICATE')
    const list = await registrantList(id)
    expect(list.length).toBe(1)
  })

  test('Idempotency-Key sama dua kali -> hasil pertama, satu baris (P-API-07)', async () => {
    const id = await createPublished()
    const key = crypto.randomUUID()
    const first = await call('POST', `/api/v1/events/${id}/registrasi`, {
      role: 'mahasiswa',
      headers: { 'Idempotency-Key': key },
    })
    expect(first.status).toBe(201)
    const second = await call('POST', `/api/v1/events/${id}/registrasi`, {
      role: 'mahasiswa',
      headers: { 'Idempotency-Key': key },
    })
    expect(second.status).toBe(201)
    expect(dataOf(second.json)?.id).toBe(dataOf(first.json)?.id)
    expect((await registrantList(id)).length).toBe(1)
  })

  test('Idempotency-Key sama, dua request PARALEL -> keduanya 201, id sama, satu baris (putaran 6)', async () => {
    // Balapan check-then-act: keduanya bisa lolos idempotencyGet sebelum
    // satu pun PUT; yang kalah kena UNIQUE -> 409 DUPLICATE dari service,
    // lalu route mengecek ulang store replay dan mengembalikan 201 + id
    // pertama. Jendela balapan bergantung timing — test ini memin kontrak
    // (dua 201 + satu baris), bukan memaksa interleaving tertentu.
    const id = await createPublished()
    const key = crypto.randomUUID()
    const [first, second] = await Promise.all([
      call('POST', `/api/v1/events/${id}/registrasi`, {
        role: 'mahasiswa',
        headers: { 'Idempotency-Key': key },
      }),
      call('POST', `/api/v1/events/${id}/registrasi`, {
        role: 'mahasiswa',
        headers: { 'Idempotency-Key': key },
      }),
    ])
    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    expect(dataOf(second.json)?.id).toBe(dataOf(first.json)?.id)
    expect((await registrantList(id)).length).toBe(1)
  })

  test('Idempotency-Key: replay tersimpan atomik bersama registrasi — retry key sama -> 201 id sama (putaran 9, MEDIUM-2)', async () => {
    // Pola lama (PUT best-effort pasca-commit di routes) bisa kehilangan
    // replay: PUT pemenang gagal/telat -> retry key sama selamanya 409
    // DUPLICATE padahal sudah terdaftar. Pola baru (klaim + INSERT + isi
    // replay dalam SATU tx di service): replay TIDAK BISA hilang sementara
    // registrasinya ada — dibuktikan baris idempotency_keys sudah ada
    // tepat setelah 201 pertama, dan retry mengembalikan hasil pertama.
    const id = await createPublished()
    const key = crypto.randomUUID()
    const first = await call('POST', `/api/v1/events/${id}/registrasi`, {
      role: 'mahasiswa',
      headers: { 'Idempotency-Key': key },
    })
    expect(first.status).toBe(201)
    const firstId = dataOf(first.json)?.id as string
    expect(typeof firstId).toBe('string')
    const sql = getSql()
    const rows = (await sql`SELECT status, body FROM idempotency_keys
      WHERE scope = 'event-register' AND resource_id = ${id} AND idempotency_key = ${key}`) as Array<{
      status: number
      body: unknown
    }>
    expect(rows.length).toBe(1)
    expect(rows[0]?.status).toBe(201)
    const stored =
      typeof rows[0]?.body === 'string' ? JSON.parse(rows[0].body as string) : rows[0]?.body
    expect((stored as { registrasi?: { id?: string } })?.registrasi?.id).toBe(firstId)
    const second = await call('POST', `/api/v1/events/${id}/registrasi`, {
      role: 'mahasiswa',
      headers: { 'Idempotency-Key': key },
    })
    expect(second.status).toBe(201)
    expect(dataOf(second.json)?.id).toBe(firstId)
    expect((await registrantList(id)).length).toBe(1)
  })

  test('batal lalu daftar ulang -> 201 terdaftar, baris yang SAMA dipakai lagi (UC-35)', async () => {
    const id = await createPublished()
    const first = await register(id)
    expect(first.status).toBe(201)
    const firstId = dataOf(first.json)?.id as string
    const cancel = await call('DELETE', `/api/v1/events/${id}/registrasi`, { role: 'mahasiswa' })
    expect(cancel.status).toBe(200)
    const again = await register(id)
    expect(again.status).toBe(201)
    expect(dataOf(again.json)?.status).toBe('terdaftar')
    expect(dataOf(again.json)?.id).toBe(firstId)
  })
})

// ---------------------------------------------------------------- E07: batal
describe('E07 DELETE /api/v1/events/{id}/registrasi (UC-35)', () => {
  test('tanpa login -> 401', async () => {
    const { status, json } = await call('DELETE', `/api/v1/events/${crypto.randomUUID()}/registrasi`)
    expect(status).toBe(401)
    expectError(json, 'UNAUTHORIZED')
  })

  test('panitia -> 403 (endpoint ini milik pendaftar, bukan panitia)', async () => {
    const id = await createPublished()
    const { status, json } = await call('DELETE', `/api/v1/events/${id}/registrasi`, { role: 'panitia' })
    expect(status).toBe(403)
    expectError(json, 'FORBIDDEN')
  })

  test('event tidak ada -> 404', async () => {
    const { status, json } = await call('DELETE', `/api/v1/events/${crypto.randomUUID()}/registrasi`, {
      role: 'mahasiswa',
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('mahasiswa yang tidak terdaftar membatalkan -> 404', async () => {
    const id = await createPublished()
    const { status, json } = await call('DELETE', `/api/v1/events/${id}/registrasi`, { role: 'mahasiswa2' })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('batal terdaftar -> 200 status batal', async () => {
    const id = await createPublished()
    await register(id)
    const { status, json } = await call('DELETE', `/api/v1/events/${id}/registrasi`, { role: 'mahasiswa' })
    expect(status).toBe(200)
    expect(dataOf(json)?.status).toBe('batal')
    const list = await registrantList(id)
    expect(list[0]?.status).toBe('batal')
  })

  test('pembatalan -> waiting list TERATAS naik jadi terdaftar + notifikasi (P0-08)', async () => {
    const id = await createPublished({ kuota: 1 })
    await register(id, 'mahasiswa') // terdaftar
    await register(id, 'mahasiswa2') // waiting_list
    let list = await registrantList(id)
    expect(list.find((r) => r.status === 'waiting_list')).toBeDefined()
    const cancel = await call('DELETE', `/api/v1/events/${id}/registrasi`, { role: 'mahasiswa' })
    expect(cancel.status).toBe(200)
    list = await registrantList(id)
    const naik = list.filter((r) => r.status === 'terdaftar')
    expect(naik.length).toBe(1)
    // Yang naik adalah pendaftar waiting list (mahasiswa2) — bukan kursi kosong.
    const detail = await call('GET', `/api/v1/events/${id}`, { role: 'mahasiswa2' })
    expect(dataOf(detail.json)?.terdaftar).toBe(1)
  })

  test('batal dari waiting_list -> 200, yang terdaftar tetap terdaftar', async () => {
    const id = await createPublished({ kuota: 1 })
    await register(id, 'mahasiswa')
    await register(id, 'mahasiswa2')
    const { status, json } = await call('DELETE', `/api/v1/events/${id}/registrasi`, { role: 'mahasiswa2' })
    expect(status).toBe(200)
    expect(dataOf(json)?.status).toBe('batal')
    const list = await registrantList(id)
    expect(list.filter((r) => r.status === 'terdaftar').length).toBe(1)
    expect(list.filter((r) => r.status === 'waiting_list').length).toBe(0)
  })

  test('batal dua kali (sudah batal) -> 422 INVALID_TRANSITION', async () => {
    const id = await createPublished()
    await register(id)
    await call('DELETE', `/api/v1/events/${id}/registrasi`, { role: 'mahasiswa' })
    const { status, json } = await call('DELETE', `/api/v1/events/${id}/registrasi`, { role: 'mahasiswa' })
    expect(status).toBe(422)
    expectError(json, 'INVALID_TRANSITION')
  })
})

// ---------------------------------------------------------------- E10: qr-token
describe('E10 GET+POST /api/v1/events/{id}/qr-token (UC-36, putaran 11: GET read-only, POST buat)', () => {
  test('tanpa login -> 401', async () => {
    const { status, json } = await call('GET', `/api/v1/events/${crypto.randomUUID()}/qr-token`)
    expect(status).toBe(401)
    expectError(json, 'UNAUTHORIZED')
  })

  test('mahasiswa -> 403 FORBIDDEN (hanya panitia pembuat)', async () => {
    const id = await createPublished()
    const { status, json } = await call('GET', `/api/v1/events/${id}/qr-token`, { role: 'mahasiswa' })
    expect(status).toBe(403)
    expectError(json, 'FORBIDDEN')
  })

  test('IDOR: panitia lain -> 404 (bukan 403)', async () => {
    const id = await createPublished()
    const { status, json } = await call('GET', `/api/v1/events/${id}/qr-token`, { role: 'panitia2' })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('id acak -> 404', async () => {
    const { status, json } = await call('GET', `/api/v1/events/${crypto.randomUUID()}/qr-token`, {
      role: 'panitia',
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('panitia pembuat: GET tanpa token -> 404; POST -> 201 + token; GET sesudah POST -> 200 token sama', async () => {
    const id = await createPublished()
    const empty = await call('GET', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
    expect(empty.status).toBe(404)
    expectError(empty.json, 'NOT_FOUND')
    const empty2 = await call('GET', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
    expect(empty2.status).toBe(404)
    // GET read-only (putaran 11, RENDAH-1): dua GET tanpa token TIDAK
    // membuat baris qr_token_event.
    const sql = getSql()
    const rows = (await sql`SELECT count(*)::int AS n FROM qr_token_event WHERE event_id = ${id}`) as Array<{ n: number }>
    expect(rows[0]?.n).toBe(0)
    const created = await call('POST', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
    expect(created.status).toBe(201)
    const d = dataOf(created.json)
    expect(typeof d?.token).toBe('string')
    expect((d?.token as string).length).toBeGreaterThan(0)
    expect(d?.token).not.toBe(id) // token BUKAN id event (fondasi: tidak bisa ditebak)
    expect(typeof d?.berlaku_dari).toBe('string')
    expect(typeof d?.berlaku_sampai).toBe('string')
    expect(new Date(d?.berlaku_sampai).getTime()).toBeGreaterThan(new Date(d?.berlaku_dari).getTime())
    expect(d?.status).toBe('aktif')
    if (d?.kode_manual !== undefined) {
      expect(MANUAL_CODE_RE.test(d.kode_manual as string)).toBe(true)
    }
    const read = await call('GET', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
    expect(read.status).toBe(200)
    expect(dataOf(read.json)?.token).toBe(d?.token)
  })

  test('POST dua kali -> 200 + token aktif yang SAMA (putaran 12, RENDAH-7: POST kedua tidak membuat baru); GET dua kali -> token yang sama (read-only)', async () => {
    const id = await createPublished()
    const first = await call('POST', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
    expect(first.status).toBe(201)
    const second = await call('POST', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
    expect(second.status).toBe(200)
    expect(dataOf(second.json)?.token).toBe(dataOf(first.json)?.token)
    const g1 = await call('GET', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
    const g2 = await call('GET', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
    expect(g1.status).toBe(200)
    expect(g2.status).toBe(200)
    expect(dataOf(g2.json)?.token).toBe(dataOf(g1.json)?.token)
    expect(dataOf(g1.json)?.token).toBe(dataOf(first.json)?.token)
  })
})

// ---------------------------------------------------------------- E09: presensi
describe('E09 POST /api/v1/events/{id}/presensi (UC-36)', () => {
  test('tanpa login -> 401', async () => {
    const { status, json } = await call('POST', `/api/v1/events/${crypto.randomUUID()}/presensi`, {
      body: { token_qr: 'DUMMY00' },
    })
    expect(status).toBe(401)
    expectError(json, 'UNAUTHORIZED')
  })

  test('dosen -> 403 FORBIDDEN (bukan panitia, bukan peserta)', async () => {
    const { eventId, token } = await setupBerlangsungWithRegistrant()
    const { status, json } = await call('POST', `/api/v1/events/${eventId}/presensi`, {
      role: 'dosen',
      body: { token_qr: token },
    })
    expect(status).toBe(403)
    expectError(json, 'FORBIDDEN')
  })

  test('event tidak ada -> 404', async () => {
    const { status, json } = await call('POST', `/api/v1/events/${crypto.randomUUID()}/presensi`, {
      role: 'mahasiswa',
      body: { token_qr: 'DUMMY00' },
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('IDOR: panitia lain presensi di event orang lain -> 404', async () => {
    const { eventId, token } = await setupBerlangsungWithRegistrant()
    const { status, json } = await call('POST', `/api/v1/events/${eventId}/presensi`, {
      role: 'panitia2',
      body: { token_qr: token },
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('token_qr valid (mahasiswa peserta) -> 200 hadir + baris presensi_event qr_scan', async () => {
    const { eventId, token } = await setupBerlangsungWithRegistrant()
    const { status, json } = await call('POST', `/api/v1/events/${eventId}/presensi`, {
      role: 'mahasiswa',
      body: { token_qr: token },
    })
    expect(status).toBe(200)
    const d = dataOf(json)
    expect(d?.metode).toBe('qr_scan')
    expect(typeof d?.registrasi_id).toBe('string')
    expect(typeof d?.waktu_scan).toBe('string')
    const list = await registrantList(eventId)
    expect(list[0]?.status).toBe('hadir')
  })

  test('kode_manual valid (panitia + registrasi_id) -> 200 hadir, metode kode_manual_demo', async () => {
    const { eventId, registrasiId, kodeManual } = await setupBerlangsungWithRegistrant()
    const { status, json } = await call('POST', `/api/v1/events/${eventId}/presensi`, {
      role: 'panitia',
      body: { kode_manual: kodeManual, registrasi_id: registrasiId },
    })
    expect(status).toBe(200)
    expect(dataOf(json)?.metode).toBe('kode_manual_demo')
    const list = await registrantList(eventId)
    expect(list[0]?.status).toBe('hadir')
  })

  test('scan kedua dengan token yang sama -> 409 DUPLICATE', async () => {
    const { eventId, token } = await setupBerlangsungWithRegistrant()
    const first = await call('POST', `/api/v1/events/${eventId}/presensi`, {
      role: 'mahasiswa',
      body: { token_qr: token },
    })
    expect(first.status).toBe(200)
    const { status, json } = await call('POST', `/api/v1/events/${eventId}/presensi`, {
      role: 'mahasiswa',
      body: { token_qr: token },
    })
    expect(status).toBe(409)
    expectError(json, 'DUPLICATE')
    const list = await registrantList(eventId)
    expect(list.filter((r) => r.status === 'hadir').length).toBe(1)
  })

  test('scan kedua via kode_manual -> 409 DUPLICATE', async () => {
    const { eventId, registrasiId, kodeManual } = await setupBerlangsungWithRegistrant()
    const first = await call('POST', `/api/v1/events/${eventId}/presensi`, {
      role: 'panitia',
      body: { kode_manual: kodeManual, registrasi_id: registrasiId },
    })
    expect(first.status).toBe(200)
    const { status, json } = await call('POST', `/api/v1/events/${eventId}/presensi`, {
      role: 'panitia',
      body: { kode_manual: kodeManual, registrasi_id: registrasiId },
    })
    expect(status).toBe(409)
    expectError(json, 'DUPLICATE')
  })

  test('token kedaluwarsa (jendela acara sudah lewat) -> ditolak 422 + tetap terdaftar', async () => {
    const win = windowSatuHari(-3 * 60 * 60 * 1000, -60 * 60 * 1000)
    const id = await createPublished({ tanggal: win.tanggal, jam_mulai: win.jam_mulai, jam_selesai: win.jam_selesai })
    await register(id)
    const qr = await call('POST', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
    expect(qr.status).toBe(201)
    const { status, json } = await call('POST', `/api/v1/events/${id}/presensi`, {
      role: 'mahasiswa',
      body: { token_qr: dataOf(qr.json)?.token },
    })
    expect(status).toBe(422)
    expectError(json, 'VALIDATION_ERROR')
    const list = await registrantList(id)
    expect(list[0]?.status).toBe('terdaftar') // TIDAK berubah jadi hadir
  })

  test('belum terdaftar -> ditolak 404 (asumsi B3)', async () => {
    const { eventId, token } = await setupBerlangsungWithRegistrant()
    // mahasiswa2 tidak punya registrasi di event ini.
    const { status, json } = await call('POST', `/api/v1/events/${eventId}/presensi`, {
      role: 'mahasiswa2',
      body: { token_qr: token },
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('event belum berlangsung (masih publikasi, tanggal future) -> 422 INVALID_TRANSITION', async () => {
    const id = await createPublished() // tanggal +7 hari, jam 10.00-12.00
    await register(id)
    const qr = await call('POST', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
    expect(qr.status).toBe(201)
    const { status, json } = await call('POST', `/api/v1/events/${id}/presensi`, {
      role: 'mahasiswa',
      body: { token_qr: dataOf(qr.json)?.token },
    })
    expect(status).toBe(422)
    expectError(json, 'INVALID_TRANSITION')
    const list = await registrantList(id)
    expect(list[0]?.status).toBe('terdaftar')
  })

  test('body kosong (tanpa token_qr maupun kode_manual) -> 400 VALIDATION_ERROR', async () => {
    const { eventId } = await setupBerlangsungWithRegistrant()
    const { status, json } = await call('POST', `/api/v1/events/${eventId}/presensi`, {
      role: 'mahasiswa',
      body: {},
    })
    expect(status).toBe(400)
    expectError(json, 'VALIDATION_ERROR')
  })

  test('kode_manual format salah (huruf ambigu 0/O/1/I/L, atau < 6 karakter) -> 400', async () => {
    const { eventId, registrasiId } = await setupBerlangsungWithRegistrant()
    for (const bad of ['0O1ILX', 'ABC', 'abcdef']) {
      const { status, json } = await call('POST', `/api/v1/events/${eventId}/presensi`, {
        role: 'panitia',
        body: { kode_manual: bad, registrasi_id: registrasiId },
      })
      expect(status).toBe(400)
      expectError(json, 'VALIDATION_ERROR')
    }
  })
})
