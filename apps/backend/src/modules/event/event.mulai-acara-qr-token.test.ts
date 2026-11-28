// SuperPNJ — Modul E Event — regresi walkthrough organik 28 Nov 2026.
//
// D1 [KRITIS] "Mulai acara" di dashboard panitia GAGAL dengan error mentah
// "must be equal to constant" — event tetap Dibuka, TIDAK ADA token QR yang
// dibuat, flow QR/check-in (hero Event) mati total. Akar:
//   (a) skema body PATCH E04 (routes.ts EventUpdateBody) hanya mengizinkan
//       status 'draft' | 'dibatalkan' — padahal frontend mengirim
//       { status: 'berlangsung' } ("Mulai acara") dan { status: 'selesai' }
//       ("Selesaikan acara"); Elysia/TypeBox menolak literal lain dengan
//       "must be equal to constant". Service (TRANSISI_EVENT +
//       EventUpdateInput) sebenarnya sudah bisa, hanya skema route yang
//       memblokir.
//   (b) Token QR yang baru dibuat POST tidak bisa dibaca GET bila jendela
//       event sudah lewat: fetchActiveQrToken menyaring
//       `berlaku_sampai > now()` — POST 201 lalu GET 404 (inilah satu-satunya
//       fail harness baseline: RBAC-FIX P3 `AJ GET /events/:id/qr-token`).
//       Perbaikan: status 'aktif' adalah sumber kebenaran untuk BACA;
//       kedaluwarsa tetap ditegakkan saat presensi (recordAttendance
//       memeriksa jendela event + jendela token).
//   (c) Tidak ada elemen UI yang memanggil POST qr-token — "Mulai acara"
//       kini membentuk token QR otomatis (best-effort pasca-commit, pola
//       yang sama dengan sertifikat otomatis saat selesai).
//
// D11 "Nama tidak tersedia" di halaman panitia Workshop: join service
// sebenarnya mengembalikan nama, TETAPI backend mengirimnya sebagai
// `nama_peserta` sementara tipe RegistrasiEvent + OrganizerDashboard
// frontend membaca `nama_mahasiswa`. Perbaikan: alias aditif
// `nama_mahasiswa` di E08 + E14 (rekap), `nama_peserta` tetap ada; join
// diubah ke LEFT JOIN supaya baris registrasi tidak pernah hilang hanya
// karena baris mahasiswa/user penghubung tidak ada.
//
// AUTH: sesi via env SUPERPNJ_TEST_COOKIE_PANITIA / _MAHASISWA (pola sama
// seperti event.registrasi-presensi.test.ts). Dijalankan lewat harness
// `scripts/test-with-fixtures.sh` (butuh test-DB + cookie fixture).
import { describe, expect, test } from 'bun:test'
import { app } from '../../app'

type Json = Record<string, any>
const BASE = 'http://localhost'

const COOKIE = {
  panitia: Bun.env.SUPERPNJ_TEST_COOKIE_PANITIA ?? '',
  mahasiswa: Bun.env.SUPERPNJ_TEST_COOKIE_MAHASISWA ?? '',
  adminJurusan: Bun.env.SUPERPNJ_TEST_COOKIE_ADMIN_JURUSAN ?? '',
} as const
type RoleKey = keyof typeof COOKIE

const uid = () => crypto.randomUUID().slice(0, 8)

/** Event seed Workshop (db/seed.sql): publikasi, 28 Nov 16.00–18.00 WIB,
 *  penyelenggara Fajar (PANITIA), 1 pendaftar (Demo Mahasiswa), 1 token
 *  seed 'K7M4P9' yang jendelanya sudah lewat bila harness jalan malam hari. */
const EVENT_SEED = '20202020-2020-4202-8202-020202020202'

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
  const d = new Date(Date.now() + 7 * 24 * 3600 * 1000)
  const tanggal = d.toISOString().slice(0, 10)
  return {
    judul: `Event Uji Mulai ${uid()}`,
    deskripsi: 'Event untuk test regresi mulai-acara / qr-token',
    tanggal,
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

// ---------------------------------------------------------------- D1 (a): PATCH status
describe('REGRESI D1 — PATCH /events/:id boleh memulai & menutup acara', () => {
  test("'Mulai acara' PATCH {status:'berlangsung'} pada event publikasi -> 200 (dulu 400 'must be equal to constant')", async () => {
    const id = await createPublished()
    const { status, json } = await call('PATCH', `/api/v1/events/${id}`, {
      role: 'panitia',
      body: { status: 'berlangsung' },
    })
    expect(status).toBe(200)
    expect(dataOf(json)?.status).toBe('berlangsung')
  })

  test("'Selesaikan acara' PATCH {status:'selesai'} dari berlangsung -> 200 (kelas yang sama)", async () => {
    const id = await createPublished()
    const mulai = await call('PATCH', `/api/v1/events/${id}`, {
      role: 'panitia',
      body: { status: 'berlangsung' },
    })
    expect(mulai.status).toBe(200)
    const { status, json } = await call('PATCH', `/api/v1/events/${id}`, {
      role: 'panitia',
      body: { status: 'selesai' },
    })
    expect(status).toBe(200)
    expect(dataOf(json)?.status).toBe('selesai')
  })

  test("PATCH {status:'publikasi'} tetap 400 — publikasi HARUS lewat E05 publish", async () => {
    const created = await call('POST', '/api/v1/events', { role: 'panitia', body: eventPayload() })
    expect(created.status).toBe(201)
    const id = dataOf(created.json)?.id as string
    const { status, json } = await call('PATCH', `/api/v1/events/${id}`, {
      role: 'panitia',
      body: { status: 'publikasi' },
    })
    expect(status).toBe(400)
    expect(json?.error?.code).toBe('VALIDATION_ERROR')
  })

  test("PATCH {status:'berlangsung'} dari draft tetap ditolak service (409, bukan 400 skema)", async () => {
    const created = await call('POST', '/api/v1/events', { role: 'panitia', body: eventPayload() })
    expect(created.status).toBe(201)
    const id = dataOf(created.json)?.id as string
    const { status, json } = await call('PATCH', `/api/v1/events/${id}`, {
      role: 'panitia',
      body: { status: 'berlangsung' },
    })
    expect(status).toBe(409)
    expect(json?.error?.code).toBe('CONFLICT_DETECTED')
  })
})

// ---------------------------------------------------------------- D1 (b)+(c): token QR
describe('REGRESI D1 — token QR terbentuk saat mulai + bisa dibaca GET', () => {
  test("'Mulai acara' membentuk token: GET /qr-token sesudah PATCH berlangsung -> 200 + token", async () => {
    const id = await createPublished()
    const mulai = await call('PATCH', `/api/v1/events/${id}`, {
      role: 'panitia',
      body: { status: 'berlangsung' },
    })
    expect(mulai.status).toBe(200)
    const { status, json } = await call('GET', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
    expect(status).toBe(200)
    const token = dataOf(json)?.token as string | undefined
    expect(typeof token).toBe('string')
    expect((token ?? '').length).toBeGreaterThan(0)
    // POST sesudahnya memakai ulang token yang sama (dedup 200), bukan baru.
    const lagi = await call('POST', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
    expect([200, 201]).toContain(lagi.status)
    expect(dataOf(lagi.json)?.token).toBe(token)
  })

  test('POST qr-token pada event seed (jendela sudah lewat) -> 200/201, lalu GET mengembalikan token YANG SAMA (dulu GET 404)', async () => {
    const created = await call('POST', `/api/v1/events/${EVENT_SEED}/qr-token`, { role: 'panitia' })
    expect([200, 201]).toContain(created.status)
    const token = dataOf(created.json)?.token as string | undefined
    expect(typeof token).toBe('string')
    expect((token ?? '').length).toBeGreaterThan(0)
    const baca = await call('GET', `/api/v1/events/${EVENT_SEED}/qr-token`, { role: 'panitia' })
    expect(baca.status).toBe(200)
    expect(dataOf(baca.json)?.token).toBe(token)
    // Admin jurusan membaca token yang sama (kontrak RBAC-FIX P3).
    const bacaAj = await call('GET', `/api/v1/events/${EVENT_SEED}/qr-token`, { role: 'adminJurusan' })
    expect(bacaAj.status).toBe(200)
    expect(dataOf(bacaAj.json)?.token).toBe(token)
  })

  test('GET /qr-token pada event yang belum pernah punya token -> 404 (GET tetap read-only, tidak membuat token)', async () => {
    const id = await createPublished()
    const { status } = await call('GET', `/api/v1/events/${id}/qr-token`, { role: 'panitia' })
    expect(status).toBe(404)
  })

  test('token lewat jendela TETAP ditolak saat presensi (422) — perbaikan baca tidak melemahkan validasi scan', async () => {
    const created = await call('POST', `/api/v1/events/${EVENT_SEED}/qr-token`, { role: 'panitia' })
    expect([200, 201]).toContain(created.status)
    const token = dataOf(created.json)?.token as string
    // Pendaftar seed (Demo Mahasiswa) memindai token event yang jendelanya
    // sudah lewat (28 Nov 16.00–18.00): jendela presensi sudah ditutup.
    const { status, json } = await call('POST', `/api/v1/events/${EVENT_SEED}/presensi`, {
      role: 'mahasiswa',
      body: { token_qr: token },
    })
    expect(status).toBe(422)
    expect(json?.error?.code).toBe('VALIDATION_ERROR')
  })
})

// ---------------------------------------------------------------- D11: nama pendaftar
describe('REGRESI D11 — nama pendaftar tampil di E08 + E14', () => {
  test('E08 registrasi membawa nama_mahasiswa (alias nama_peserta) + E14 rekap juga', async () => {
    const id = await createPublished()
    const reg = await call('POST', `/api/v1/events/${id}/registrasi`, { role: 'mahasiswa' })
    expect(reg.status).toBe(201)
    const list = await call('GET', `/api/v1/events/${id}/registrasi`, { role: 'panitia' })
    expect(list.status).toBe(200)
    const rows = dataOf(list.json) as any[]
    expect(Array.isArray(rows)).toBe(true)
    expect(rows.length).toBe(1)
    // Nama dari users (Demo Mahasiswa) — inilah yang dibaca dashboard
    // panitia; sebelumnya field ini tidak ada sehingga tampil
    // "Nama tidak tersedia".
    expect(rows[0].nama_mahasiswa).toBe('Demo Mahasiswa')
    expect(rows[0].nama_mahasiswa).toBe(rows[0].nama_peserta)
    const rekap = await call('GET', `/api/v1/events/${id}/rekap`, { role: 'panitia' })
    expect(rekap.status).toBe(200)
    const pendaftar = dataOf(rekap.json)?.pendaftar as any[]
    expect(pendaftar.length).toBe(1)
    expect(pendaftar[0].nama_mahasiswa).toBe('Demo Mahasiswa')
    expect(pendaftar[0].nama_mahasiswa).toBe(pendaftar[0].nama_peserta)
  })

  test('E08 seed Workshop: satu-satunya pendaftar bernama (bukan "Nama tidak tersedia")', async () => {
    const list = await call('GET', `/api/v1/events/${EVENT_SEED}/registrasi`, { role: 'panitia' })
    expect(list.status).toBe(200)
    const rows = dataOf(list.json) as any[]
    expect(rows.length).toBe(1)
    expect(rows[0].nama_mahasiswa).toBe('Demo Mahasiswa')
  })
})
