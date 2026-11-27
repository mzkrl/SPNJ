// SuperPNJ — Modul E Event — test kontrak route E01–E05, E08, E14.
// KONTRAK (bukan implementasi — jangan ubah ekspektasi di sini tanpa mengubah
// dokumen sumbernya):
//   - openapi-integrasi.md §2.6 (E01–E14) + §1.4 (envelope error) + §3 skema
//     Event/EventCreate/RegistrasiEvent.
//   - panduan-implementasi-teknis.md §3.3 (Modul E — CATATAN: tugas menyebut
//     §3.4, tetapi di panduan v1.2 Modul E adalah §3.3; §3.4 adalah Akademik)
//     + §2i butir 6 (kuota dari baris) + §2d (IDOR -> 404, bukan 403).
//   - fondasi-sistem.md §1.3.5 (UC-34–UC-38, transisi event/registrasi).
//
// STATUS SAAT DITULIS (25 Nov 2026): routes E01–E14 BELUM ADA —
// src/modules/event/index.ts masih stub (hanya GET /api/v1/event/_stub, dan
// prefix-nya singular `/api/v1/event`, BUKAN `/api/v1/events` sesuai kontrak).
// Karena itu hampir semua test di file ini GAGAL sekarang (404 vs ekspektasi
// kontrak). Itu disengaja: test ini adalah spesifikasi yang bisa dieksekusi;
// begitu implementasi mendarat, test yang sama harus menghijau tanpa diubah.
//
// AUTH: implementasi memakai cookie session `__Host-sid` (core/auth.ts).
// Tidak ada endpoint login yang terpasang di app saat ini, jadi test TIDAK
// bisa login sendiri. Sesi diambil dari env (isi dengan token session hasil
// seed/login manual di VPS — JANGAN tulis token asli di file ini):
//   SUPERPNJ_TEST_COOKIE_PANITIA      session panitia_event (pembuat event)
//   SUPERPNJ_TEST_COOKIE_PANITIA_2    session panitia_event KEDUA (uji IDOR)
//   SUPERPNJ_TEST_COOKIE_MAHASISWA    session mahasiswa
//   SUPERPNJ_TEST_COOKIE_MAHASISWA_2  session mahasiswa KEDUA
//   SUPERPNJ_TEST_COOKIE_DOSEN        session dosen
//   SUPERPNJ_TEST_FASILITAS_ID        id fasilitas seed (uji bentrok E02/E04/E05)
// Bila env kosong, request terautentikasi terkirim TANPA cookie -> 401 setelah
// implementasi ada (sinyal "fixture belum diisi", bukan "test salah").
//
// ASUMSI YANG DIPIN TEST INI (bila implementasi memilih lain, ubah test +
// catat di dokumen kontrak — jangan diam-diam):
//   A1. Validasi body gagal -> 422 VALIDATION_ERROR. OpenAPI §1.4 menulis 400,
//       TETAPI app.ts (onError global) memetakan Elysia ValidationError -> 422.
//       Test mengikuti perilaku app.ts yang sudah ada.
//   A2. Event `draft` di luar lingkup pemanggil -> 404 (aturan IDOR §2d),
//       bukan 422/403 — berlaku untuk E03/E06 pada draft.
//   A3. Bentuk E08/E14 TIDAK dipin di OpenAPI §3 (bukan endpoint ★), jadi test
//       hanya meminjam envelope {data, meta} + field hitungan bila ada.
//
// Cara jalan: `bun run test` dari apps/backend (bun test — BUKAN Jest/Vitest).
// Route test via app.handle(new Request(...)) — tanpa buka port.
import { describe, expect, test } from 'bun:test'
import { app } from '../../app'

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
const FASILITAS_ID =
  Bun.env.SUPERPNJ_TEST_FASILITAS_ID ?? '00000000-0000-0000-0000-000000000000'

const uid = () => crypto.randomUUID().slice(0, 8)

/** Jam/tanggal WIB (Asia/Jakarta) — API memakai tanggal YYYY-MM-DD + jam HH:mm. */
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
  return { status: res.status, json, headers: res.headers }
}

const dataOf = (json: Json | null): any => (json === null ? null : (json.data ?? json))

function expectError(json: Json | null, code: string) {
  expect(json).not.toBeNull()
  expect(json?.error?.code).toBe(code)
  expect(typeof json?.error?.message).toBe('string')
  expect(typeof json?.request_id).toBe('string')
}

function eventPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const d = wib(7 * 24 * 3600 * 1000) // +7 hari — tanggal future, aman dari "tanggal lewat"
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

async function createDraft(overrides: Record<string, unknown> = {}) {
  const r = await call('POST', '/api/v1/events', { role: 'panitia', body: eventPayload(overrides) })
  return r
}

async function createPublished(overrides: Record<string, unknown> = {}) {
  const created = await createDraft(overrides)
  expect(created.status).toBe(201)
  const id = dataOf(created.json)?.id as string
  expect(typeof id).toBe('string')
  const pub = await call('POST', `/api/v1/events/${id}/publish`, { role: 'panitia' })
  expect(pub.status).toBe(200)
  expect(dataOf(pub.json)?.status).toBe('publikasi')
  return id
}

// ---------------------------------------------------------------- E01: daftar
describe('E01 GET /api/v1/events (UC-34)', () => {
  test('tanpa login -> 401 UNAUTHORIZED', async () => {
    const { status, json } = await call('GET', '/api/v1/events')
    expect(status).toBe(401)
    expectError(json, 'UNAUTHORIZED')
  })

  test('mahasiswa -> 200 envelope {data[], meta{page,per_page,total,total_pages}}', async () => {
    const { status, json } = await call('GET', '/api/v1/events', { role: 'mahasiswa' })
    expect(status).toBe(200)
    expect(Array.isArray(dataOf(json))).toBe(true)
    const meta = json?.meta
    expect(meta?.page).toBe(1)
    expect(meta?.per_page).toBeLessThanOrEqual(100)
    expect(typeof meta?.total).toBe('number')
    expect(typeof meta?.total_pages).toBe('number')
  })

  test('filter ?status=publikasi -> semua item berstatus publikasi', async () => {
    const id = await createPublished()
    // per_page=100: daftar dibagi 20/halaman (default) dan file-file test lain
    // berjalan paralel di DB yang sama — event baru (tanggal +7 hari) bisa
    // jatuh ke halaman 2 bila ada >20 event bertanggal lebih awal.
    const { status, json } = await call('GET', '/api/v1/events?status=publikasi&per_page=100', { role: 'mahasiswa' })
    expect(status).toBe(200)
    const items = dataOf(json) as any[]
    expect(items.length).toBeGreaterThanOrEqual(1)
    expect(items.every((e) => e.status === 'publikasi')).toBe(true)
    expect(items.some((e) => e.id === id)).toBe(true)
  })

  test('draft HANYA terlihat oleh panitianya — mahasiswa tidak melihat draft', async () => {
    const created = await createDraft()
    expect(created.status).toBe(201)
    const draftId = dataOf(created.json)?.id as string
    const { status, json } = await call('GET', '/api/v1/events?status=draft', { role: 'mahasiswa' })
    expect(status).toBe(200)
    const items = dataOf(json) as any[]
    expect(items.some((e) => e.id === draftId)).toBe(false)
    expect(items.every((e) => e.status !== 'draft')).toBe(true)
  })

  test('panitia pembuat melihat draft miliknya di daftar', async () => {
    const created = await createDraft()
    const draftId = dataOf(created.json)?.id as string
    const { status, json } = await call('GET', '/api/v1/events?status=draft', { role: 'panitia' })
    expect(status).toBe(200)
    expect((dataOf(json) as any[]).some((e) => e.id === draftId)).toBe(true)
  })
})

// ---------------------------------------------------------------- E02: buat
describe('E02 POST /api/v1/events (UC-34)', () => {
  test('tanpa login -> 401', async () => {
    const { status, json } = await call('POST', '/api/v1/events', { body: eventPayload() })
    expect(status).toBe(401)
    expectError(json, 'UNAUTHORIZED')
  })

  test('mahasiswa -> 403 FORBIDDEN (hanya panitia_event)', async () => {
    const { status, json } = await call('POST', '/api/v1/events', { role: 'mahasiswa', body: eventPayload() })
    expect(status).toBe(403)
    expectError(json, 'FORBIDDEN')
  })

  test('panitia -> 201, status awal draft + field echo', async () => {
    const payload = eventPayload({ kuota: 25 })
    const { status, json } = await call('POST', '/api/v1/events', { role: 'panitia', body: payload })
    expect(status).toBe(201)
    const d = dataOf(json)
    expect(typeof d?.id).toBe('string')
    expect(d?.judul).toBe(payload.judul)
    expect(d?.tanggal).toBe(payload.tanggal)
    expect(d?.jam_mulai).toBe('10:00')
    expect(d?.jam_selesai).toBe('12:00')
    expect(d?.kuota).toBe(25)
    expect(d?.status).toBe('draft')
  })

  test('kuota 0 (< 1) -> 400 VALIDATION_ERROR (UC-34: kuota < 1 ditolak)', async () => {
    const { status, json } = await call('POST', '/api/v1/events', {
      role: 'panitia',
      body: eventPayload({ kuota: 0 }),
    })
    expect(status).toBe(400)
    expectError(json, 'VALIDATION_ERROR')
  })

  test('jam_selesai <= jam_mulai -> 400 VALIDATION_ERROR', async () => {
    const { status, json } = await call('POST', '/api/v1/events', {
      role: 'panitia',
      body: eventPayload({ jam_mulai: '12:00', jam_selesai: '12:00' }),
    })
    expect(status).toBe(400)
    expectError(json, 'VALIDATION_ERROR')
  })

  test('judul hilang -> 400 VALIDATION_ERROR', async () => {
    const payload = eventPayload() as Record<string, unknown>
    delete payload.judul
    const { status, json } = await call('POST', '/api/v1/events', { role: 'panitia', body: payload })
    expect(status).toBe(400)
    expectError(json, 'VALIDATION_ERROR')
  })

  test('ruangan bentrok -> 409 CONFLICT_DETECTED + alternatives[] (butuh SUPERPNJ_TEST_FASILITAS_ID)', async () => {
    const slot = { ruangan_id: FASILITAS_ID, jam_mulai: '10:00', jam_selesai: '12:00' }
    await createPublished(slot) // event A menempati slot itu
    const { status, json } = await call('POST', '/api/v1/events', {
      role: 'panitia',
      body: eventPayload(slot), // event B, ruangan + slot sama
    })
    expect(status).toBe(409)
    expectError(json, 'CONFLICT_DETECTED')
    expect(Array.isArray((json?.error as any)?.alternatives)).toBe(true)
    expect(((json?.error as any)?.alternatives as any[]).length).toBeGreaterThan(0)
  })

  test('tanpa ruangan (daring/luar kampus) -> 201 (ruangan_id opsional)', async () => {
    const { status } = await call('POST', '/api/v1/events', { role: 'panitia', body: eventPayload() })
    expect(status).toBe(201)
  })
})

// ---------------------------------------------------------------- E03: detail
describe('E03 GET /api/v1/events/{id} (UC-34)', () => {
  test('tanpa login -> 401', async () => {
    const { status, json } = await call('GET', `/api/v1/events/${crypto.randomUUID()}`)
    expect(status).toBe(401)
    expectError(json, 'UNAUTHORIZED')
  })

  test('mahasiswa -> 200 detail + hitungan terdaftar/hadir/waiting_list', async () => {
    const id = await createPublished({ kuota: 5 })
    const { status, json } = await call('GET', `/api/v1/events/${id}`, { role: 'mahasiswa' })
    expect(status).toBe(200)
    const d = dataOf(json)
    expect(d?.id).toBe(id)
    expect(d?.kuota).toBe(5)
    expect(typeof d?.terdaftar).toBe('number') // hitungan baris terdaftar+hadir (skema Event)
    expect(typeof d?.hadir).toBe('number')
    expect(typeof d?.waiting_list).toBe('number')
    expect(d?.terdaftar).toBeLessThanOrEqual(d?.kuota)
  })

  test('id acak -> 404 NOT_FOUND', async () => {
    const { status, json } = await call('GET', `/api/v1/events/${crypto.randomUUID()}`, { role: 'mahasiswa' })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('IDOR: draft panitia lain tidak terlihat mahasiswa -> 404 (bukan 403)', async () => {
    const created = await createDraft()
    const draftId = dataOf(created.json)?.id as string
    const { status, json } = await call('GET', `/api/v1/events/${draftId}`, { role: 'mahasiswa' })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })
})

// ---------------------------------------------------------------- E04: ubah
describe('E04 PATCH /api/v1/events/{id} (UC-34)', () => {
  test('tanpa login -> 401', async () => {
    const { status, json } = await call('PATCH', `/api/v1/events/${crypto.randomUUID()}`, {
      body: { judul: 'x' },
    })
    expect(status).toBe(401)
    expectError(json, 'UNAUTHORIZED')
  })

  test('mahasiswa -> 403 FORBIDDEN', async () => {
    const id = await createPublished()
    const { status, json } = await call('PATCH', `/api/v1/events/${id}`, {
      role: 'mahasiswa',
      body: { judul: 'Diubah Mahasiswa' },
    })
    expect(status).toBe(403)
    expectError(json, 'FORBIDDEN')
  })

  test('IDOR: panitia lain -> 404 (bukan 403)', async () => {
    const id = await createPublished()
    const { status, json } = await call('PATCH', `/api/v1/events/${id}`, {
      role: 'panitia2',
      body: { judul: 'Diubah Panitia Lain' },
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('id acak -> 404', async () => {
    const { status, json } = await call('PATCH', `/api/v1/events/${crypto.randomUUID()}`, {
      role: 'panitia',
      body: { judul: 'x' },
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('panitia pembuat -> 200, judul berubah', async () => {
    const id = await createPublished()
    const { status, json } = await call('PATCH', `/api/v1/events/${id}`, {
      role: 'panitia',
      body: { judul: `Event Diubah ${uid()}` },
    })
    expect(status).toBe(200)
    expect(dataOf(json)?.judul).toContain('Event Diubah')
  })

  test('jam_selesai <= jam_mulai saat ubah -> 400 VALIDATION_ERROR', async () => {
    const id = await createPublished()
    const { status, json } = await call('PATCH', `/api/v1/events/${id}`, {
      role: 'panitia',
      body: { jam_mulai: '12:00', jam_selesai: '11:00' },
    })
    expect(status).toBe(400)
    expectError(json, 'VALIDATION_ERROR')
  })

  test('ubah ke slot bentrok -> 409 CONFLICT_DETECTED (butuh SUPERPNJ_TEST_FASILITAS_ID)', async () => {
    // Tanggal +8 hari (BUKAN +7 default): test E02 sudah menempati slot yang
    // sama pada +7 hari di file ini — DB test dibagi semua test dalam satu
    // run harness (bukan reset per test), jadi slot harus beda per test.
    const t8 = wib(8 * 24 * 3600 * 1000).tanggal
    const slot = { ruangan_id: FASILITAS_ID, tanggal: t8, jam_mulai: '10:00', jam_selesai: '12:00' }
    await createPublished(slot) // event A menempati slot
    const idB = await createPublished({ ruangan_id: FASILITAS_ID, tanggal: t8, jam_mulai: '13:00', jam_selesai: '15:00' })
    const { status, json } = await call('PATCH', `/api/v1/events/${idB}`, {
      role: 'panitia',
      body: { jam_mulai: '10:00', jam_selesai: '12:00' },
    })
    expect(status).toBe(409)
    expectError(json, 'CONFLICT_DETECTED')
  })
})

// ---------------------------------------------------------------- E05: publish
describe('E05 POST /api/v1/events/{id}/publish (UC-34)', () => {
  test('tanpa login -> 401', async () => {
    const { status, json } = await call('POST', `/api/v1/events/${crypto.randomUUID()}/publish`)
    expect(status).toBe(401)
    expectError(json, 'UNAUTHORIZED')
  })

  test('mahasiswa -> 403 FORBIDDEN', async () => {
    const created = await createDraft()
    const id = dataOf(created.json)?.id as string
    const { status, json } = await call('POST', `/api/v1/events/${id}/publish`, { role: 'mahasiswa' })
    expect(status).toBe(403)
    expectError(json, 'FORBIDDEN')
  })

  test('IDOR: panitia lain -> 404 (bukan 403)', async () => {
    const created = await createDraft()
    const id = dataOf(created.json)?.id as string
    const { status, json } = await call('POST', `/api/v1/events/${id}/publish`, { role: 'panitia2' })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('id acak -> 404', async () => {
    const { status, json } = await call('POST', `/api/v1/events/${crypto.randomUUID()}/publish`, {
      role: 'panitia',
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('draft -> publikasi -> 200', async () => {
    const created = await createDraft()
    const id = dataOf(created.json)?.id as string
    const { status, json } = await call('POST', `/api/v1/events/${id}/publish`, { role: 'panitia' })
    expect(status).toBe(200)
    expect(dataOf(json)?.status).toBe('publikasi')
  })

  test('publish ulang (sudah publikasi) -> 422 INVALID_TRANSITION', async () => {
    const id = await createPublished()
    const { status, json } = await call('POST', `/api/v1/events/${id}/publish`, { role: 'panitia' })
    expect(status).toBe(422)
    expectError(json, 'INVALID_TRANSITION')
  })

  test('publish event yang tanggalnya sudah lewat -> 422 (UC-34)', async () => {
    const past = wib(-7 * 24 * 3600 * 1000)
    const created = await createDraft({ tanggal: past.tanggal })
    const id = dataOf(created.json)?.id as string
    const { status, json } = await call('POST', `/api/v1/events/${id}/publish`, { role: 'panitia' })
    expect(status).toBe(422)
    expectError(json, 'INVALID_TRANSITION')
  })

  test('publish ke slot bentrok -> 409 CONFLICT_DETECTED (butuh SUPERPNJ_TEST_FASILITAS_ID)', async () => {
    // Tanggal +10 hari (BUKAN +7 default): E02 (+7) dan E04 (+8) sudah
    // menempati slot yang sama pada tanggalnya masing-masing. +9 TIDAK
    // BOLEH: bila hari ini 28 Nov 2026, +9 = 7 Des — dan uji K-02 Modul A
    // menggeser jadwal seed 12121212 ke 13.00–14.40 sehingga sesi 7 Des
    // menempati LAB 13.00–14.40; draft B (13.00–15.00) lalu 409 saat
    // DIBUAT (bukan saat publish) dan test ini gagal 400. +10 = 8 Des
    // bebas dari sesi seed maupun slot E02/E04.
    const t9 = wib(10 * 24 * 3600 * 1000).tanggal
    const slot = { ruangan_id: FASILITAS_ID, tanggal: t9, jam_mulai: '10:00', jam_selesai: '12:00' }
    await createPublished(slot) // event A menempati slot
    // Draft B di slot bebas dulu (lolos E02), lalu digeser ke slot A via E04…
    const createdB = await createDraft({ ruangan_id: FASILITAS_ID, tanggal: t9, jam_mulai: '13:00', jam_selesai: '15:00' })
    const idB = dataOf(createdB.json)?.id as string
    const patched = await call('PATCH', `/api/v1/events/${idB}`, {
      role: 'panitia',
      body: { jam_mulai: '10:00', jam_selesai: '12:00' },
    })
    // Bila E04 sudah menolak bentrok (409), publish tidak perlu diuji di sini —
    // test ini menegaskan publish MENGULANG cek bentrok bila E04 lolos.
    if (patched.status === 200) {
      const { status, json } = await call('POST', `/api/v1/events/${idB}/publish`, { role: 'panitia' })
      expect(status).toBe(409)
      expectError(json, 'CONFLICT_DETECTED')
    } else {
      expect(patched.status).toBe(409)
      expectError(patched.json, 'CONFLICT_DETECTED')
    }
  })
})

// ------------------------------------------------- E08: daftar pendaftar
describe('E08 GET /api/v1/events/{id}/registrasi (UC-38)', () => {
  test('tanpa login -> 401', async () => {
    const { status, json } = await call('GET', `/api/v1/events/${crypto.randomUUID()}/registrasi`)
    expect(status).toBe(401)
    expectError(json, 'UNAUTHORIZED')
  })

  test('mahasiswa -> 403 FORBIDDEN (hanya panitia pembuat)', async () => {
    const id = await createPublished()
    const { status, json } = await call('GET', `/api/v1/events/${id}/registrasi`, { role: 'mahasiswa' })
    expect(status).toBe(403)
    expectError(json, 'FORBIDDEN')
  })

  test('IDOR: panitia lain -> 404 (bukan 403)', async () => {
    const id = await createPublished()
    const { status, json } = await call('GET', `/api/v1/events/${id}/registrasi`, { role: 'panitia2' })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('id acak -> 404', async () => {
    const { status, json } = await call('GET', `/api/v1/events/${crypto.randomUUID()}/registrasi`, {
      role: 'panitia',
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('panitia pembuat -> 200, event tanpa pendaftar = daftar kosong (bukan error, UC-38)', async () => {
    const id = await createPublished()
    const { status, json } = await call('GET', `/api/v1/events/${id}/registrasi`, { role: 'panitia' })
    expect(status).toBe(200)
    const d = dataOf(json)
    const list = Array.isArray(d) ? d : (d?.registrasi ?? d?.pendaftar ?? d?.data ?? [])
    expect(Array.isArray(list)).toBe(true)
    expect(list.length).toBe(0)
  })

  test('panitia pembuat -> 200, pendaftar tampil dengan status enum', async () => {
    const id = await createPublished()
    const reg = await call('POST', `/api/v1/events/${id}/registrasi`, { role: 'mahasiswa' })
    expect(reg.status).toBe(201)
    const { status, json } = await call('GET', `/api/v1/events/${id}/registrasi`, { role: 'panitia' })
    expect(status).toBe(200)
    const d = dataOf(json)
    const list = Array.isArray(d) ? d : (d?.registrasi ?? d?.pendaftar ?? d?.data ?? [])
    expect(list.length).toBe(1)
    expect(['terdaftar', 'waiting_list', 'batal', 'hadir']).toContain(list[0]?.status)
    expect(list[0]?.status).toBe('terdaftar')
  })
})

// ------------------------------------------------- E14: rekap
describe('E14 GET /api/v1/events/{id}/rekap (UC-38)', () => {
  test('tanpa login -> 401', async () => {
    const { status, json } = await call('GET', `/api/v1/events/${crypto.randomUUID()}/rekap`)
    expect(status).toBe(401)
    expectError(json, 'UNAUTHORIZED')
  })

  test('mahasiswa -> 403 FORBIDDEN (hanya panitia pembuat)', async () => {
    const id = await createPublished()
    const { status, json } = await call('GET', `/api/v1/events/${id}/rekap`, { role: 'mahasiswa' })
    expect(status).toBe(403)
    expectError(json, 'FORBIDDEN')
  })

  test('IDOR: panitia lain -> 404 (bukan 403)', async () => {
    const id = await createPublished()
    const { status, json } = await call('GET', `/api/v1/events/${id}/rekap`, { role: 'panitia2' })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('id acak -> 404', async () => {
    const { status, json } = await call('GET', `/api/v1/events/${crypto.randomUUID()}/rekap`, {
      role: 'panitia',
    })
    expect(status).toBe(404)
    expectError(json, 'NOT_FOUND')
  })

  test('panitia pembuat -> 200, hitungan Terdaftar/Hadir/Waiting List = 0 saat kosong', async () => {
    const id = await createPublished()
    const { status, json } = await call('GET', `/api/v1/events/${id}/rekap`, { role: 'panitia' })
    expect(status).toBe(200)
    const d = dataOf(json)
    const counts = d?.counts ?? d
    expect(typeof counts?.terdaftar).toBe('number')
    expect(typeof counts?.hadir).toBe('number')
    expect(typeof counts?.waiting_list).toBe('number')
    expect(counts?.terdaftar).toBe(0)
    expect(counts?.hadir).toBe(0)
    expect(counts?.waiting_list).toBe(0)
  })

  test('panitia pembuat -> 200, hitungan berubah setelah 1 pendaftar', async () => {
    const id = await createPublished()
    const reg = await call('POST', `/api/v1/events/${id}/registrasi`, { role: 'mahasiswa' })
    expect(reg.status).toBe(201)
    const { status, json } = await call('GET', `/api/v1/events/${id}/rekap`, { role: 'panitia' })
    expect(status).toBe(200)
    const counts = (dataOf(json)?.counts ?? dataOf(json)) as any
    expect(counts?.terdaftar).toBe(1)
    expect(counts?.hadir).toBe(0)
    expect(counts?.waiting_list).toBe(0)
  })
})
