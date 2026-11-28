// SuperPNJ — Modul E — alias check-in POST /api/v1/attendance/checkin.
// Frontend /attend memanggil endpoint ini bila event id belum diketahui
// (QR ?c=KODE / ketik manual) — token menyelesaikan event di server.
// Setup meniru event.registrasi-presensi.test.ts (E09): event BERLANGSUNG
// + pendaftar terdaftar + token QR aktif.
import { describe, expect, test } from 'bun:test'
import { app } from '../../app'

type Json = Record<string, any>
const BASE = 'http://localhost'
const CHECKIN = '/api/v1/attendance/checkin'

const COOKIE = {
  panitia: Bun.env.SUPERPNJ_TEST_COOKIE_PANITIA ?? '',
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

/** Jendela event SATU hari kalender WIB (cermin E09 — anti lintas tengah malam). */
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
    deskripsi: 'Event untuk test check-in alias',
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

/**
 * Rantai UC-36 lengkap via alias: event BERLANGSUNG + 1 pendaftar terdaftar
 * + token QR aktif. Mengembalikan { eventId, registrasiId, token, kodeManual }.
 */
async function setupBerlangsungWithRegistrant() {
  const win = windowSatuHari(-60 * 60 * 1000, 2 * 60 * 60 * 1000)
  const id = await createPublished({
    tanggal: win.tanggal,
    jam_mulai: win.jam_mulai,
    jam_selesai: win.jam_selesai,
    kuota: 10,
  })
  const reg = await call('POST', `/api/v1/events/${id}/registrasi`, { role: 'mahasiswa' })
  expect(reg.status).toBe(201)
  expect(dataOf(reg.json)?.status).toBe('terdaftar')
  const registrasiId = dataOf(reg.json)?.id as string
  const qr = await call('POST', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
  expect(qr.status).toBe(201)
  const qd = dataOf(qr.json)
  expect(typeof qd?.token).toBe('string')
  expect((qd?.token as string).length).toBeGreaterThan(0)
  const kodeManual = (qd?.kode_manual as string | undefined) ?? (qd?.token as string)
  return { eventId: id, registrasiId, token: qd.token as string, kodeManual }
}

describe('POST /api/v1/attendance/checkin — check-in tanpa event id (UC-36)', () => {
  test('tanpa login -> 401', async () => {
    const { status, json } = await call('POST', CHECKIN, { body: { token_qr: 'ABCDEF' } })
    expect(status).toBe(401)
    expectError(json, 'UNAUTHORIZED')
  })

  test('dosen -> 403 FORBIDDEN (bukan peserta)', async () => {
    const { token } = await setupBerlangsungWithRegistrant()
    const { status, json } = await call('POST', CHECKIN, {
      role: 'dosen',
      body: { token_qr: token },
    })
    expect(status).toBe(403)
    expectError(json, 'FORBIDDEN')
  })

  test('token_qr valid (mahasiswa peserta) -> 200 hadir + registrasi jadi hadir', async () => {
    const { eventId, token } = await setupBerlangsungWithRegistrant()
    const { status, json } = await call('POST', CHECKIN, {
      role: 'mahasiswa',
      body: { token_qr: token },
    })
    expect(status).toBe(200)
    const d = dataOf(json)
    expect(d?.metode).toBe('qr_scan')
    expect(typeof d?.registrasi_id).toBe('string')
    expect(typeof d?.event_id).toBe('string')
    expect(d?.event_id).toBe(eventId)
    expect(typeof d?.waktu_scan).toBe('string')
    const list = await registrantList(eventId)
    expect(list[0]?.status).toBe('hadir')
  })

  test('kode_manual valid -> 200 hadir, metode kode_manual_demo', async () => {
    const { eventId, kodeManual } = await setupBerlangsungWithRegistrant()
    const { status, json } = await call('POST', CHECKIN, {
      role: 'mahasiswa',
      body: { kode_manual: kodeManual },
    })
    expect(status).toBe(200)
    expect(dataOf(json)?.metode).toBe('kode_manual_demo')
    const list = await registrantList(eventId)
    expect(list[0]?.status).toBe('hadir')
  })

  test('kode salah (format benar, tidak ada) -> 404 NOT_FOUND', async () => {
    await setupBerlangsungWithRegistrant()
    const { status, json } = await call('POST', CHECKIN, {
      role: 'mahasiswa',
      body: { token_qr: 'ZZZZZZ' },
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('kode_manual format salah (huruf ambigu 0/O/1/I/L, < 6 karakter, huruf kecil) -> 400', async () => {
    const { kodeManual } = await setupBerlangsungWithRegistrant()
    expect(kodeManual.length).toBe(6)
    for (const bad of ['0O1ILX', 'ABC', 'abcdef']) {
      const { status, json } = await call('POST', CHECKIN, {
        role: 'mahasiswa',
        body: { kode_manual: bad },
      })
      expect(status).toBe(400)
      expectError(json, 'VALIDATION_ERROR')
    }
  })

  test('body kosong (tanpa token_qr maupun kode_manual) -> 400 VALIDATION_ERROR', async () => {
    await setupBerlangsungWithRegistrant()
    const { status, json } = await call('POST', CHECKIN, { role: 'mahasiswa', body: {} })
    expect(status).toBe(400)
    expectError(json, 'VALIDATION_ERROR')
  })

  test('check-in kedua dengan kode yang sama -> 409 DUPLICATE', async () => {
    const { eventId, token } = await setupBerlangsungWithRegistrant()
    const first = await call('POST', CHECKIN, { role: 'mahasiswa', body: { token_qr: token } })
    expect(first.status).toBe(200)
    const { status, json } = await call('POST', CHECKIN, {
      role: 'mahasiswa',
      body: { token_qr: token },
    })
    expect(status).toBe(409)
    expectError(json, 'DUPLICATE')
    const list = await registrantList(eventId)
    expect(list.filter((r) => r.status === 'hadir').length).toBe(1)
  })

  test('token kedaluwarsa (jendela acara sudah lewat) -> ditolak 422 + tetap terdaftar', async () => {
    const win = windowSatuHari(-3 * 60 * 60 * 1000, -60 * 60 * 1000)
    const id = await createPublished({ tanggal: win.tanggal, jam_mulai: win.jam_mulai, jam_selesai: win.jam_selesai })
    const reg = await call('POST', `/api/v1/events/${id}/registrasi`, { role: 'mahasiswa' })
    expect(reg.status).toBe(201)
    const qr = await call('POST', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
    expect(qr.status).toBe(201)
    const { status, json } = await call('POST', CHECKIN, {
      role: 'mahasiswa',
      body: { token_qr: dataOf(qr.json)?.token },
    })
    expect(status).toBe(422)
    expectError(json, 'VALIDATION_ERROR')
    const list = await registrantList(id)
    expect(list[0]?.status).toBe('terdaftar') // TIDAK berubah jadi hadir
  })

  test('belum terdaftar -> ditolak 404', async () => {
    const { token } = await setupBerlangsungWithRegistrant()
    // mahasiswa2 tidak punya registrasi di event ini.
    const { status, json } = await call('POST', CHECKIN, {
      role: 'mahasiswa2',
      body: { token_qr: token },
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('GET /api/v1/attendance/checkin -> 404 (hanya POST; tidak pernah mutasi di GET)', async () => {
    const { status } = await call('GET', CHECKIN, { role: 'mahasiswa' })
    expect(status).toBe(404)
  })
})
