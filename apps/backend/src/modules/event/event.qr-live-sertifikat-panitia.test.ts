// SuperPNJ — Modul E Event — regresi putaran perbaikan 2 (walkthrough 28 Nov 2026).
//
// Dua sisa paling berat dari verifikasi ulang 21.06 WIB:
//   1. QR check-in end-to-end mati: "Mulai acara" SUDAH membuat token
//      (terverifikasi live), tapi TIDAK ADA layar yang mengambil /
//      menampilkannya — OrganizerDashboard tidak pernah memanggil GET
//      qr-token, /attend tidak pernah mengambil token untuk `?event=`.
//      Perbaikan: endpoint baru GET /:id/qr-token-live (semua peran login,
//      hanya bila event `berlangsung`) + UI dashboard / /attend.
//   2. /event/sertifikat untuk panitia selalu 403: GET /sertifikat/me
//      di-gate MAHASISWA_ROLES saja. Perbaikan: endpoint baru
//      GET /sertifikat/panitia (panitia = sertifikat event miliknya,
//      Super Admin = semuanya).
//
// AUTH: sesi via env SUPERPNJ_TEST_COOKIE_PANITIA / _PANITIA_2 / _MAHASISWA /
// _DOSEN. Dijalankan lewat harness `scripts/test-with-fixtures.sh`.
import { describe, expect, test } from 'bun:test'
import { app } from '../../app'

type Json = Record<string, any>
const BASE = 'http://localhost'
const KODE_RE = /^SUPERPNJ-[A-Z0-9]{4}-[A-Z0-9]{4}$/

const COOKIE = {
  panitia: Bun.env.SUPERPNJ_TEST_COOKIE_PANITIA ?? '',
  panitia2: Bun.env.SUPERPNJ_TEST_COOKIE_PANITIA_2 ?? '',
  mahasiswa: Bun.env.SUPERPNJ_TEST_COOKIE_MAHASISWA ?? '',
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
  opts: { role?: RoleKey; body?: unknown } = {},
) {
  const headers: Record<string, string> = {}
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

function eventPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const d = wib(7 * 24 * 3600 * 1000)
  return {
    judul: `Event Uji QR Live ${uid()}`,
    deskripsi: 'Event untuk test regresi qr-token-live / sertifikat panitia',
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

/** Event yang jendelanya mengandung sekarang, lalu dimulai ("Mulai acara"). */
async function createBerlangsung(): Promise<string> {
  const win = windowSatuHari(-60 * 60 * 1000, 2 * 60 * 60 * 1000)
  const id = await createPublished({ tanggal: win.tanggal, jam_mulai: win.jam_mulai, jam_selesai: win.jam_selesai })
  const mulai = await call('PATCH', `/api/v1/events/${id}`, { role: 'panitia', body: { status: 'berlangsung' } })
  expect(mulai.status).toBe(200)
  expect(dataOf(mulai.json)?.status).toBe('berlangsung')
  return id
}

/** Rantai UC-36+UC-37 (disalin dari event.sertifikat.test.ts): mahasiswa HADIR. */
async function setupHadir(): Promise<{ eventId: string }> {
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

// ---------------------------------------------------------------- E10-live
describe('E10-live GET /api/v1/events/{id}/qr-token-live (putaran perbaikan 2)', () => {
  test('event Berlangsung: mahasiswa (bukan penyelenggara) membaca token yang SAMA dengan token panitia', async () => {
    const id = await createBerlangsung()
    const milikPanitia = await call('GET', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
    expect(milikPanitia.status).toBe(200)
    const tokenPanitia = dataOf(milikPanitia.json)?.token as string
    expect(tokenPanitia.length).toBe(6)
    const live = await call('GET', `/api/v1/events/${id}/qr-token-live`, { role: 'mahasiswa' })
    expect(live.status).toBe(200)
    expect(dataOf(live.json)?.token).toBe(tokenPanitia)
  })

  test('event Berlangsung: dosen juga bisa membaca token live (semua peran login)', async () => {
    const id = await createBerlangsung()
    const { status, json } = await call('GET', `/api/v1/events/${id}/qr-token-live`, { role: 'dosen' })
    expect(status).toBe(200)
    expect((dataOf(json)?.token as string).length).toBe(6)
  })

  test('event masih Dibuka (belum berlangsung): qr-token-live -> 404, /attend tetap "Belum ada kode QR"', async () => {
    const id = await createPublished()
    const { status, json } = await call('GET', `/api/v1/events/${id}/qr-token-live`, { role: 'mahasiswa' })
    expect(status).toBe(404)
    expect(json?.error?.code).toBe('NOT_FOUND')
  })

  test('tanpa login -> 401 (jalur ini tetap butuh sesi)', async () => {
    const id = await createBerlangsung()
    const { status, json } = await call('GET', `/api/v1/events/${id}/qr-token-live`)
    expect(status).toBe(401)
    expect(json?.error?.code).toBe('UNAUTHORIZED')
  })

  test('event tidak ada -> 404', async () => {
    const { status } = await call('GET', `/api/v1/events/${crypto.randomUUID()}/qr-token-live`, { role: 'mahasiswa' })
    expect(status).toBe(404)
  })
})

// ---------------------------------------------------------------- E11b
describe('E11b GET /api/v1/sertifikat/panitia (putaran perbaikan 2)', () => {
  test('panitia -> 200 + array (bukan 403 seperti dulu di /sertifikat/me)', async () => {
    const { status, json } = await call('GET', '/api/v1/sertifikat/panitia', { role: 'panitia' })
    expect(status).toBe(200)
    // Isi tidak diasumsikan kosong: harness berbagi satu DB dan test lain
    // bisa sudah menerbitkan sertifikat untuk event panitia yang sama.
    expect(Array.isArray(dataOf(json))).toBe(true)
  })

  test('mahasiswa -> 403 FORBIDDEN (endpoint milik panitia / Super Admin)', async () => {
    const { status, json } = await call('GET', '/api/v1/sertifikat/panitia', { role: 'mahasiswa' })
    expect(status).toBe(403)
    expect(json?.error?.code).toBe('FORBIDDEN')
  })

  test('dosen -> 403 FORBIDDEN', async () => {
    const { status, json } = await call('GET', '/api/v1/sertifikat/panitia', { role: 'dosen' })
    expect(status).toBe(403)
    expect(json?.error?.code).toBe('FORBIDDEN')
  })

  test('tanpa login -> 401', async () => {
    const { status, json } = await call('GET', '/api/v1/sertifikat/panitia')
    expect(status).toBe(401)
    expect(json?.error?.code).toBe('UNAUTHORIZED')
  })

  test('setelah hadir + terbit: panitia penyelenggara MELIHAT sertifikat event-nya, panitia lain TIDAK', async () => {
    const { eventId } = await setupHadir()
    const issued = await call('POST', `/api/v1/events/${eventId}/sertifikat/terbitkan`, { role: 'panitia' })
    expect(issued.status).toBe(200)
    const mine = await call('GET', '/api/v1/sertifikat/panitia', { role: 'panitia' })
    expect(mine.status).toBe(200)
    const rows = dataOf(mine.json) as any[]
    expect(Array.isArray(rows)).toBe(true)
    const found = rows.find((c) => KODE_RE.test(c?.kode_verifikasi ?? ''))
    expect(found).toBeDefined()
    expect(found?.nama_peserta).toBe('Demo Mahasiswa')
    // Panitia lain (bukan penyelenggara event ini) tidak melihat sertifikat ini.
    const other = await call('GET', '/api/v1/sertifikat/panitia', { role: 'panitia2' })
    expect(other.status).toBe(200)
    const otherRows = dataOf(other.json) as any[]
    expect(otherRows.some((c) => c?.kode_verifikasi === found?.kode_verifikasi)).toBe(false)
  })
})
