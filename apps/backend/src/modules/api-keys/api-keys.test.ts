// SuperPNJ — Modul API Keys per-user — test (3 endpoint + verifikasi key).
// Kontrak: POST /api/v1/api-keys (buat, key lengkap hanya di sini),
// GET /api/v1/api-keys (metadata saja), DELETE /api/v1/api-keys/:id (cabut),
// + Bearer spnj_… di endpoint lain (wiring koordinator di core/auth.ts +
// app.ts — lihat probe Bearer di bawah).
// Route test via app.handle — tanpa buka port. Bun test.
// Pola helper dipinjam dari facility.helpers.test.ts (probe + session +
// request + cleanup sesi) — TIDAK diduplikasi di sini; probe khusus
// Modul API Keys (tabel api_keys + wiring Bearer) ditulis lokal.
//
// PEMBAGIAN KUOTA RATE-LIMIT (maks 10 pembuatan/jam/user — hitungan tabel,
// jadi pembuatan di SEMUA test file ini dijumlah per user):
//   MHS (2222): buat+daftar (1) + cabut (1) + Bearer mahasiswa (1) + Bearer
//     ditolak di manajemen / cookie menang (1) + audit buat+cabut (1) +
//     switch-role Bearer (1) + fallback cookie-bogus (1) +
//     probe Bearer beasiswa (1) = 8
//   MHS2 (e2e2): lintas-user (1) + Bearer dicabut (1) + probe Bearer (1) +
//     probe Bearer surat+dokumen (1) = 4
//   DOSEN (3333): maks-5 (7) = 7
//   SUPERADMIN (1111): rate-limit (11 percobaan, 10 lolos + 1 ditolak) = 11
//   ADMIN (a0a0a0a0): Bearer admin (1) = 1
// Unit verifyApiKey memakai INSERT SQL langsung (bypass service) sehingga
// tidak memakan kuota rate-limit. Test penolakan Bearer juga memakai INSERT
// SQL langsung (bukan pembuatan via service).

import { afterAll, describe, expect, test } from 'bun:test'
import {
  ADMIN_USER_ID,
  DOSEN_USER_ID,
  MHS2_USER_ID,
  MHS_USER_ID,
  SUPERADMIN_USER_ID,
  auditActionsFor,
  bodyInit,
  cleanupSessionTokens,
  expectErrorEnvelope,
  expectRequestId,
  expectUnauthenticated,
  reqJson,
  sessionCookie,
  skipDb,
  skipRoutes,
  uuid,
  type ReqResult,
} from '../facility/facility.helpers.test'

export const BASE = 'http://localhost'

// --- Probe lokal Modul API Keys --------------------------------------------

type SqlFn = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Array<Record<string, unknown>>>

async function probeApiKeys(): Promise<{
  appOk: boolean
  routes: boolean
  db: boolean
  tables: boolean
  bearerWiring: boolean
}> {
  const p = { appOk: false, routes: false, db: false, tables: false, bearerWiring: false }
  let app: { handle: (req: Request) => Promise<Response> } | null = null
  try {
    const mod = (await import('../../app')) as { app: { handle: (req: Request) => Promise<Response> } }
    app = mod.app
    p.appOk = true
  } catch {
    return p
  }
  try {
    const res = await app.handle(new Request(`${BASE}/api/v1/api-keys`))
    p.routes = res.status !== 404
  } catch {
    p.routes = false
  }
  try {
    const { pingDb, getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    p.db = await pingDb()
    if (!p.db) return p
    const sql = getSql() as unknown as SqlFn
    const tables = await sql`SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'api_keys'`
    p.tables = tables.length > 0
    if (!p.tables) return p
  } catch {
    p.db = false
    return p
  }
  // Wiring Bearer: buat key sungguhan via service, pakai di endpoint lain.
  // 200 = derive core/auth.ts + pra-cek app.ts sudah menerima Bearer spnj_…;
  // 401 = wiring koordinator belum dipasang (bukan kegagalan modul ini).
  try {
    const { apiKeysService } = (await import('./service')) as typeof import('./service')
    const created = await apiKeysService.createApiKey(
      { userId: MHS2_USER_ID, activeRole: 'mahasiswa' },
      { nama: 'probe-wiring' },
    )
    const res = await app.handle(
      new Request(`${BASE}/api/v1/perpustakaan/buku`, {
        headers: { authorization: `Bearer ${created.key}` },
      }),
    )
    p.bearerWiring = res.status === 200
    const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    const sql = getSql() as unknown as SqlFn
    await sql`DELETE FROM api_keys WHERE id = ${created.id}`
  } catch {
    p.bearerWiring = false
  }
  return p
}

const probe = await probeApiKeys()
const skipApiKeysDb = skipRoutes || skipDb || !probe.appOk || !probe.routes || !probe.db || !probe.tables
const skipBearer = skipApiKeysDb || !probe.bearerWiring
// Test manajemen via app STANDALONE (modul + auth asli, tanpa app.ts):
// memverifikasi route/service saya SEKARANG — tidak menunggu wiring
// koordinator. Butuh DB + tabel saja (bukan route terdaftar di app.ts).
const skipLocalDb = skipDb || !probe.db || !probe.tables

// --- App standalone (hanya untuk test file ini) ----------------------------
// Modul dipasang lewat index.ts-nya (prefix /api/v1) + onError yang
// memetakan error ke bentuk tunggal OpenAPI §1.4 (salinan onError global
// app.ts — BUKAN perubahan app.ts).
import { Elysia } from 'elysia'
import { AppError } from '../../errors'
import { apiKeysModule } from './index'

const standaloneApp = new Elysia()
  .onError(({ error, set }) => {
    const isRequestValidation =
      (error as Error)?.name === 'ValidationError' &&
      (error as { type?: unknown })?.type !== 'response'
    const status =
      error instanceof AppError
        ? error.status
        : isRequestValidation
          ? 400
          : typeof (error as { status?: unknown })?.status === 'number'
            ? (error as { status: number }).status
            : 500
    const code =
      error instanceof AppError
        ? error.code
        : status === 404
          ? 'NOT_FOUND'
          : status === 400
            ? 'VALIDATION_ERROR'
            : 'INTERNAL_ERROR'
    set.status = status
    return {
      error: { code, message: error instanceof Error ? error.message : 'Terjadi kesalahan' },
      request_id: 'req_test',
    }
  })
  .use(apiKeysModule)

async function reqLocal(path: string, init: RequestInit = {}): Promise<ReqResult> {
  const res = await standaloneApp.handle(new Request(`${BASE}${path}`, init))
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  return { status: res.status, body, headers: res.headers }
}

// --- State test (cleanup afterAll) -----------------------------------------

const keyIds: string[] = []
const bookIds: string[] = []
const cookies: string[] = []

async function cookieFor(
  userId: string,
  role: 'mahasiswa' | 'dosen' | 'admin_jurusan' | 'super_admin',
): Promise<string> {
  const c = await sessionCookie(userId, role)
  cookies.push(c)
  return c
}

async function buatKunci(
  cookie: string,
  nama = 'Kunci Uji',
): Promise<{ status: number; body: unknown }> {
  return reqLocal('/api/v1/api-keys', bodyInit('POST', { nama }, cookie))
}

async function buatKunciOk(cookie: string, nama = 'Kunci Uji'): Promise<Record<string, unknown>> {
  const { status, body } = await buatKunci(cookie, nama)
  const data = dataOf(body)
  if (status !== 201 || !data.id || typeof data.key !== 'string') {
    throw new Error(`setup buatKunci gagal: ${status} ${JSON.stringify(body)}`)
  }
  keyIds.push(String(data.id))
  return data
}

async function cabutKunci(cookie: string, id: string): Promise<ReqResult> {
  return reqLocal(`/api/v1/api-keys/${id}`, { method: 'DELETE', headers: { cookie } })
}

function dataOf(body: unknown): Record<string, unknown> {
  return ((body as { data?: Record<string, unknown> } | null)?.data ?? {}) as Record<string, unknown>
}

function listOf(body: unknown): Array<Record<string, unknown>> {
  return ((body as { data?: Array<Record<string, unknown>> } | null)?.data ?? []) as Array<
    Record<string, unknown>
  >
}

afterAll(async () => {
  try {
    const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    const sql = getSql() as unknown as SqlFn
    for (const id of bookIds) {
      await sql`DELETE FROM buku WHERE id = ${id}`
    }
    for (const id of keyIds) {
      await sql`DELETE FROM api_keys WHERE id = ${id}`
    }
  } catch {
    // best-effort
  }
  await cleanupSessionTokens(cookies)
})

describe('Modul API Keys — probe lingkungan', () => {
  test('probe: app + route + DB + tabel api_keys + wiring Bearer terdokumentasi', () => {
    console.log(
      `[Modul API Keys] probe appOk=${probe.appOk} routes=${probe.routes} db=${probe.db} ` +
        `tables=${probe.tables} bearerWiring=${probe.bearerWiring} ` +
        `skipRoutes=${skipRoutes} skipDb=${skipDb}`,
    )
    expect(typeof probe.appOk).toBe('boolean')
  })
})

describe('POST/GET /api/v1/api-keys — buat + daftar [standalone]', () => {
  test.skipIf(skipApiKeysDb)('tanpa login -> 401 (GET dan POST) [app penuh]', async () => {
    const get = await reqJson('/api/v1/api-keys')
    expect(get.status).toBe(401)
    expectUnauthenticated(get.body)
    expectRequestId(get.headers)
    const post = await reqJson('/api/v1/api-keys', bodyInit('POST', { nama: 'X' }))
    expect(post.status).toBe(401)
    expectUnauthenticated(post.body)
  })

  test.skipIf(skipLocalDb)('buat 201: key spnj_… + prefix cocok; daftar TIDAK memuat key', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { status, body } = await buatKunci(mhs, 'MCP saya')
    expect(status).toBe(201)
    const created = dataOf(body)
    const key = String(created.key ?? '')
    expect(key.startsWith('spnj_')).toBe(true)
    expect(key.length).toBe(48) // 'spnj_' + 43 karakter base64url
    expect(created.key_prefix).toBe(key.slice(0, 12))
    expect(created.nama).toBe('MCP saya')
    expect(created.revoked_at).toBeNull()
    expect(created.last_used_at).toBeNull()
    keyIds.push(String(created.id))

    // Key hanya tampil saat pembuatan: daftar tidak boleh memuat nilai key
    // lengkap, dan tidak boleh ada field key / key_hash di item mana pun.
    const list = await reqLocal('/api/v1/api-keys', { headers: { cookie: mhs } })
    expect(list.status).toBe(200)
    expect(JSON.stringify(list.body)).not.toContain(key)
    const items = listOf(list.body)
    expect(items.some((k) => k.id === created.id)).toBe(true)
    for (const item of items) {
      expect('key' in item).toBe(false)
      expect('key_hash' in item).toBe(false)
      expect(typeof item.key_prefix).toBe('string')
    }
  })

  test.skipIf(skipLocalDb)('nama kosong / tanpa nama -> 400', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const kosong = await reqLocal('/api/v1/api-keys', bodyInit('POST', { nama: '' }, mhs))
    expect(kosong.status).toBe(400)
    expectErrorEnvelope(kosong.body, 'VALIDATION_ERROR')
    const hilang = await reqLocal('/api/v1/api-keys', bodyInit('POST', {}, mhs))
    expect(hilang.status).toBe(400)
    expectErrorEnvelope(hilang.body, 'VALIDATION_ERROR')
  })
})

describe('DELETE /api/v1/api-keys/:id — cabut + lintas user [standalone]', () => {
  test.skipIf(skipLocalDb)('cabut 200 + revoked_at terisi; cabut lagi tetap 200 (idempotent)', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const created = await buatKunciOk(mhs, 'Kunci untuk dicabut')
    const id = String(created.id)
    const first = await cabutKunci(mhs, id)
    expect(first.status).toBe(200)
    expect(dataOf(first.body).revoked_at).not.toBeNull()
    const again = await cabutKunci(mhs, id)
    expect(again.status).toBe(200)
    expect(dataOf(again.body).revoked_at).not.toBeNull()
  })

  test.skipIf(skipLocalDb)('key tidak bisa dipakai lintas user: daftar + cabut orang lain -> 404', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const created = await buatKunciOk(mhs2, 'Kunci MHS2')
    const id = String(created.id)

    const listMhs = await reqLocal('/api/v1/api-keys', { headers: { cookie: mhs } })
    expect(listMhs.status).toBe(200)
    expect(listOf(listMhs.body).some((k) => k.id === id)).toBe(false)

    const hapus = await cabutKunci(mhs, id)
    expect(hapus.status).toBe(404)
    expectErrorEnvelope(hapus.body, 'NOT_FOUND')

    // Pemilik masih bisa mencabutnya (bukti key tidak ikut terhapus).
    const own = await cabutKunci(mhs2, id)
    expect(own.status).toBe(200)
  })

  test.skipIf(skipLocalDb)('super_admin boleh mencabut key user lain', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const admin = await cookieFor(SUPERADMIN_USER_ID, 'super_admin')
    const created = await buatKunciOk(mhs2, 'Kunci dicabut admin')
    const { status, body } = await cabutKunci(admin, String(created.id))
    expect(status).toBe(200)
    expect(dataOf(body).revoked_at).not.toBeNull()
  })

  test.skipIf(skipLocalDb)('cabut id tidak ada -> 404', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { status, body } = await cabutKunci(mhs, uuid())
    expect(status).toBe(404)
    expectErrorEnvelope(body, 'NOT_FOUND')
  })
})

describe('Bearer spnj_… DITOLAK di manajemen key — cookie-only (Fase 2, putaran 1)', () => {
  // Sisipkan baris key langsung via SQL (bypass rate-limit pembuatan):
  // yang diuji adalah penolakan Bearer, bukan pembuatan key.
  async function sisipkanKunci(userId: string): Promise<{ id: string; key: string }> {
    const { generateApiKey } = (await import('../../core/api-keys-auth')) as typeof import(
      '../../core/api-keys-auth'
    )
    const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    const sql = getSql() as unknown as SqlFn
    const { key, keyPrefix, keyHash } = generateApiKey()
    const rows = await sql`
      INSERT INTO api_keys (user_id, nama, key_prefix, key_hash)
      VALUES (${userId}, 'Kunci uji Bearer ditolak', ${keyPrefix}, ${keyHash})
      RETURNING id`
    const id = String(rows[0]?.id)
    keyIds.push(id)
    return { id, key }
  }

  test.skipIf(skipLocalDb)('Bearer saja -> 401 untuk POST, GET, dan DELETE /api-keys', async () => {
    const { id, key } = await sisipkanKunci(MHS_USER_ID)
    const auth = { authorization: `Bearer ${key}` }
    try {
      const post = await reqLocal('/api/v1/api-keys', bodyInit('POST', { nama: 'Turunan' }, undefined, auth))
      expect(post.status).toBe(401)
      expectUnauthenticated(post.body)
      const get = await reqLocal('/api/v1/api-keys', { headers: auth })
      expect(get.status).toBe(401)
      expectUnauthenticated(get.body)
      const del = await reqLocal(`/api/v1/api-keys/${id}`, { method: 'DELETE', headers: auth })
      expect(del.status).toBe(401)
      expectUnauthenticated(del.body)
      // Key induk TIDAK ikut tercabut oleh upaya di atas.
      const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
      const sql = getSql() as unknown as SqlFn
      const rows = await sql`SELECT revoked_at FROM api_keys WHERE id = ${id}`
      expect(rows[0]?.revoked_at).toBeNull()
    } finally {
      const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
      const sql = getSql() as unknown as SqlFn
      await sql`DELETE FROM api_keys WHERE id = ${id}`
      keyIds.splice(keyIds.indexOf(id), 1)
    }
  })

  test.skipIf(skipLocalDb)('cookie valid + Bearer -> lolos (cookie menang, guard tidak menolak)', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { id, key } = await sisipkanKunci(MHS_USER_ID)
    try {
      const { status, body } = await reqLocal(
        '/api/v1/api-keys',
        bodyInit('POST', { nama: 'Cookie menang' }, mhs, { authorization: `Bearer ${key}` }),
      )
      expect(status).toBe(201)
      keyIds.push(String(dataOf(body).id))
    } finally {
      const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
      const sql = getSql() as unknown as SqlFn
      await sql`DELETE FROM api_keys WHERE id = ${id}`
      keyIds.splice(keyIds.indexOf(id), 1)
    }
  })

  test.skipIf(skipLocalDb)('buat + cabut menulis audit_log (API_KEY_CREATED / API_KEY_REVOKED)', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const created = await buatKunciOk(mhs, 'Kunci beraudit')
    const id = String(created.id)
    expect(await auditActionsFor(id)).toContain('API_KEY_CREATED')
    const cabut = await cabutKunci(mhs, id)
    expect(cabut.status).toBe(200)
    expect(await auditActionsFor(id)).toContain('API_KEY_REVOKED')
  })
})

describe('Batas — maks 5 aktif + maks 10/jam [standalone]', () => {
  test.skipIf(skipLocalDb)('key aktif ke-6 -> 409; setelah 1 dicabut, buat lagi 201', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const ids: string[] = []
    for (let i = 0; i < 5; i++) {
      const created = await buatKunciOk(dosen, `Kunci Dosen ${i + 1}`)
      ids.push(String(created.id))
    }
    const keenam = await buatKunci(dosen, 'Kunci Dosen 6')
    expect(keenam.status).toBe(409)
    expectErrorEnvelope(keenam.body, 'CONFLICT_DETECTED')

    const cabut = await cabutKunci(dosen, ids[0] as string)
    expect(cabut.status).toBe(200)
    const lagi = await buatKunciOk(dosen, 'Kunci Dosen pengganti')
    ids.push(String(lagi.id))
    // Bersihkan: cabut semua yang masih aktif supaya tidak bocor ke test lain.
    for (const id of ids) {
      await cabutKunci(dosen, id)
    }
  })

  test.skipIf(skipLocalDb)('pembuatan ke-11 dalam 1 jam -> 429 RATE_LIMITED', async () => {
    const admin = await cookieFor(SUPERADMIN_USER_ID, 'super_admin')
    const ids: string[] = []
    // Siklus buat-5 + cabut-5 supaya batas 5 aktif tidak menutupi rate-limit.
    for (let ronde = 0; ronde < 2; ronde++) {
      for (let i = 0; i < 5; i++) {
        const created = await buatKunciOk(admin, `Kunci rate ${ronde}-${i}`)
        ids.push(String(created.id))
      }
      for (const id of ids.splice(0)) {
        const r = await cabutKunci(admin, id)
        expect(r.status).toBe(200)
      }
    }
    const kesebelas = await buatKunci(admin, 'Kunci rate ke-11')
    expect(kesebelas.status).toBe(429)
    expectErrorEnvelope(kesebelas.body, 'RATE_LIMITED')
  })

  test.skipIf(skipLocalDb)(
    'paralel di batas 5 aktif: 2 create bersamaan -> tepat satu 201 + satu 409 (lock FOR UPDATE)',
    async () => {
      // User SEMENTARA milik test ini (pola security.test.ts skenario 2):
      // kuota rate-limit 10/jam user fixture tidak boleh dipakai test
      // paralel, dan user baru = hitungan jam mulai dari 0 (4 sekuensial
      // + 2 paralel = 6 < 10, jadi yang diuji MURNI batas 5 aktif).
      const userId = uuid()
      // Email DIACAK per run (temuan putaran 3 N6): email tetap
      // 'paralel-apikeys@demo.pnj.ac.id' membuat run ulang gagal UNIQUE
      // bila cleanup DELETE FROM users run sebelumnya gagal diam-diam
      // (audit_log.aktor_id FK RESTRICT — baris user tertinggal). userId
      // sudah acak; email acak membuat baris sisa run lama tidak bentrok.
      const email = `paralel-apikeys-${uuid().slice(0, 8)}@demo.pnj.ac.id`
      const password = 'Paralel-Apikeys-1'
      const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
      const sql = getSql() as unknown as SqlFn
      const hash = await Bun.password.hash(password, { algorithm: 'bcrypt', cost: 10 })
      let cookie = ''
      try {
        await sql`
          INSERT INTO users (id, nama, email, password_hash, role_aktif)
          VALUES (${userId}, 'Uji Paralel Kunci', ${email}, ${hash}, 'mahasiswa')
          ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash`
        await sql`
          INSERT INTO pengguna_peran (user_id, role, aktif)
          VALUES (${userId}, 'mahasiswa', true)
          ON CONFLICT DO NOTHING`
        cookie = await cookieFor(userId, 'mahasiswa')
        for (let i = 0; i < 4; i++) {
          await buatKunciOk(cookie, `Kunci paralel ${i + 1}`)
        }
        // Dua create BERSAMAAN di batas 5 aktif: lock `FOR UPDATE` pada
        // baris users menyeragamkan keduanya — yang kedua melihat 5 aktif
        // setelah yang pertama commit, jadi hanya satu boleh lolos.
        const [a, b] = await Promise.all([
          buatKunci(cookie, 'Kunci paralel A'),
          buatKunci(cookie, 'Kunci paralel B'),
        ])
        const statuses = [a.status, b.status].sort()
        expect(statuses).toEqual([201, 409])
        const okBody = a.status === 201 ? a.body : b.body
        const badBody = a.status === 409 ? a.body : b.body
        expectErrorEnvelope(badBody, 'CONFLICT_DETECTED')
        expect(dataOf(okBody).id).toBeTruthy()
      } finally {
        // Bersihkan semua yang BISA dihapus (jangan bocor ke run berikut).
        // Catatan: baris users TIDAK bisa dihapus — audit_log.aktor_id FK
        // ON DELETE RESTRICT + trigger tolak_ubah_audit() melarang hapus
        // baris audit (API_KEY_CREATED atas nama user ini). User yang
        // tertinggal INERT (tanpa sesi + tanpa key + tanpa peran), dan
        // harness me-TRUNCATE test-DB di awal setiap run.
        await sql`DELETE FROM api_keys WHERE user_id = ${userId}`
        await sql`DELETE FROM sessions WHERE user_id = ${userId}`
        await sql`DELETE FROM pengguna_peran WHERE user_id = ${userId}`
        await sql`DELETE FROM users WHERE id = ${userId}`.catch(() => undefined)
      }
    },
  )
})

describe('core/api-keys-auth — verifikasi key (unit, tanpa HTTP)', () => {
  test.skipIf(skipDb)('generate: format spnj_ + 43 karakter; hash deterministik 64 hex', async () => {
    const { generateApiKey, hashApiKey } = (await import('../../core/api-keys-auth')) as typeof import(
      '../../core/api-keys-auth'
    )
    const a = generateApiKey()
    const b = generateApiKey()
    expect(a.key.startsWith('spnj_')).toBe(true)
    expect(a.key.length).toBe(48)
    expect(a.keyPrefix).toBe(a.key.slice(0, 12))
    expect(a.keyHash).toBe(hashApiKey(a.key))
    expect(a.keyHash).toMatch(/^[0-9a-f]{64}$/)
    expect(a.key).not.toBe(b.key)
    expect(a.keyHash).not.toBe(b.keyHash)
  })

  test.skipIf(skipLocalDb)('verify: key sah -> identitas + activeRole users.role_aktif; last_used_at terisi', async () => {
    const { generateApiKey, verifyApiKey } = (await import(
      '../../core/api-keys-auth'
    )) as typeof import('../../core/api-keys-auth')
    const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    const sql = getSql() as unknown as SqlFn
    const { key, keyPrefix, keyHash } = generateApiKey()
    const rows = await sql`
      INSERT INTO api_keys (user_id, nama, key_prefix, key_hash)
      VALUES (${MHS_USER_ID}, 'Kunci unit', ${keyPrefix}, ${keyHash})
      RETURNING id`
    const id = String(rows[0]?.id)
    keyIds.push(id)
    try {
      const identity = await verifyApiKey(`Bearer ${key}`)
      expect(identity?.user.id).toBe(MHS_USER_ID)
      expect(identity?.activeRole).toBe('mahasiswa')
      expect(identity?.keyId).toBe(id)
      const after = await sql`SELECT last_used_at FROM api_keys WHERE id = ${id}`
      expect(after[0]?.last_used_at).not.toBeNull()
    } finally {
      await sql`DELETE FROM api_keys WHERE id = ${id}`
      keyIds.splice(keyIds.indexOf(id), 1)
    }
  })

  test.skipIf(skipLocalDb)('verify: last_used_at di-throttle — verify kedua dalam 1 menit TIDAK menulis ulang', async () => {
    const { generateApiKey, verifyApiKey } = (await import(
      '../../core/api-keys-auth'
    )) as typeof import('../../core/api-keys-auth')
    const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    const sql = getSql() as unknown as SqlFn
    const { key, keyPrefix, keyHash } = generateApiKey()
    const rows = await sql`
      INSERT INTO api_keys (user_id, nama, key_prefix, key_hash)
      VALUES (${MHS_USER_ID}, 'Kunci unit throttle', ${keyPrefix}, ${keyHash})
      RETURNING id`
    const id = String(rows[0]?.id)
    keyIds.push(id)
    try {
      await verifyApiKey(`Bearer ${key}`)
      const first = await sql`SELECT last_used_at FROM api_keys WHERE id = ${id}`
      const t1 = String(first[0]?.last_used_at)
      expect(first[0]?.last_used_at).not.toBeNull()
      await verifyApiKey(`Bearer ${key}`)
      const second = await sql`SELECT last_used_at FROM api_keys WHERE id = ${id}`
      // Tanpa throttle, UPDATE kedua akan menggeser last_used_at (now() baru).
      expect(String(second[0]?.last_used_at)).toBe(t1)
    } finally {
      await sql`DELETE FROM api_keys WHERE id = ${id}`
      keyIds.splice(keyIds.indexOf(id), 1)
    }
  })

  test.skipIf(skipLocalDb)('verify: key tidak dikenal / dicabut / kedaluwarsa -> 401; header bukan spnj_ -> null', async () => {
    const { generateApiKey, verifyApiKey } = (await import(
      '../../core/api-keys-auth'
    )) as typeof import('../../core/api-keys-auth')
    const { getSql } = (await import('../../core/db')) as typeof import('../../core/db')
    const sql = getSql() as unknown as SqlFn

    expect(await verifyApiKey(null)).toBeNull()
    expect(await verifyApiKey(undefined)).toBeNull()
    expect(await verifyApiKey('Bearer token-bukan-spnj')).toBeNull()
    await expect(verifyApiKey(`Bearer spnj_${'x'.repeat(43)}`)).rejects.toThrow('Kunci API tidak valid')

    // Dicabut.
    const revoked = generateApiKey()
    const r1 = await sql`
      INSERT INTO api_keys (user_id, nama, key_prefix, key_hash, revoked_at)
      VALUES (${MHS_USER_ID}, 'Kunci dicabut', ${revoked.keyPrefix}, ${revoked.keyHash}, now())
      RETURNING id`
    const rid = String(r1[0]?.id)
    await expect(verifyApiKey(`Bearer ${revoked.key}`)).rejects.toThrow('Kunci API sudah dicabut')
    await sql`DELETE FROM api_keys WHERE id = ${rid}`

    // Kedaluwarsa.
    const expired = generateApiKey()
    const r2 = await sql`
      INSERT INTO api_keys (user_id, nama, key_prefix, key_hash, expires_at)
      VALUES (${MHS_USER_ID}, 'Kunci kedaluwarsa', ${expired.keyPrefix}, ${expired.keyHash}, now() - interval '1 hour')
      RETURNING id`
    const eid = String(r2[0]?.id)
    await expect(verifyApiKey(`Bearer ${expired.key}`)).rejects.toThrow('Kunci API sudah kedaluwarsa')
    await sql`DELETE FROM api_keys WHERE id = ${eid}`
  })
})

describe('Bearer spnj_… di endpoint lain (butuh wiring koordinator)', () => {
  test.skipIf(skipBearer)('key mahasiswa: GET katalog buku 200; POST tambah buku 403 (di luar role)', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const created = await buatKunciOk(mhs, 'Kunci Bearer mhs')
    const key = String(created.key)
    try {
      const baca = await reqJson('/api/v1/perpustakaan/buku', {
        headers: { authorization: `Bearer ${key}` },
      })
      expect(baca.status).toBe(200)
      const tulis = await reqJson(
        '/api/v1/perpustakaan/buku',
        bodyInit('POST', { judul: 'Buku via key', penulis: 'Key', kategori: 'umum', jumlah_total: 1 }, undefined, {
          authorization: `Bearer ${key}`,
        }),
      )
      expect(tulis.status).toBe(403)
      expectErrorEnvelope(tulis.body, 'FORBIDDEN')
    } finally {
      await cabutKunci(mhs, String(created.id))
    }
  })

  test.skipIf(skipBearer)('key admin_jurusan: POST tambah buku 201 (role yang sama, jalur key)', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const created = await buatKunciOk(admin, 'Kunci Bearer admin')
    const key = String(created.key)
    try {
      const { status, body } = await reqJson(
        '/api/v1/perpustakaan/buku',
        bodyInit('POST', { judul: 'Buku via key admin', penulis: 'Key', kategori: 'umum', jumlah_total: 1 }, undefined, {
          authorization: `Bearer ${key}`,
        }),
      )
      expect(status).toBe(201)
      bookIds.push(String(dataOf(body).id))
    } finally {
      await cabutKunci(admin, String(created.id))
    }
  })

  test.skipIf(skipBearer)('key yang dicabut langsung 401 di endpoint lain', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const created = await buatKunciOk(mhs2, 'Kunci Bearer dicabut')
    const key = String(created.key)
    const sebelum = await reqJson('/api/v1/perpustakaan/buku', {
      headers: { authorization: `Bearer ${key}` },
    })
    expect(sebelum.status).toBe(200)
    const cabut = await cabutKunci(mhs2, String(created.id))
    expect(cabut.status).toBe(200)
    const sesudah = await reqJson('/api/v1/perpustakaan/buku', {
      headers: { authorization: `Bearer ${key}` },
    })
    expect(sesudah.status).toBe(401)
    expectUnauthenticated(sesudah.body)
  })

  test.skipIf(skipBearer)('key TIDAK bisa ganti peran: switch-role dengan Bearer saja -> 401', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const created = await buatKunciOk(mhs, 'Kunci Bearer switch-role')
    const key = String(created.key)
    try {
      const { status, body } = await reqJson(
        '/api/v1/auth/switch-role',
        bodyInit('POST', { role: 'super_admin' }, undefined, {
          authorization: `Bearer ${key}`,
        }),
      )
      expect(status).toBe(401)
      expectUnauthenticated(body)
    } finally {
      await cabutKunci(mhs, String(created.id))
    }
  })

  test.skipIf(skipBearer)('presedence (Fase 2, putaran 1): cookie valid + Bearer INVALID -> 200 (cookie menang)', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { status } = await reqJson('/api/v1/perpustakaan/buku', {
      headers: { cookie: mhs, authorization: `Bearer spnj_${'z'.repeat(43)}` },
    })
    expect(status).toBe(200)
  })

  test.skipIf(skipBearer)('presedence: cookie TIDAK VALID + Bearer valid -> 200 via Bearer (fallback)', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const created = await buatKunciOk(mhs, 'Kunci Bearer fallback')
    const key = String(created.key)
    try {
      const { status } = await reqJson('/api/v1/perpustakaan/buku', {
        headers: { cookie: '__Host-sid=sesi-bogus', authorization: `Bearer ${key}` },
      })
      expect(status).toBe(200)
    } finally {
      await cabutKunci(mhs, String(created.id))
    }
  })

  test.skipIf(skipBearer)(
    'regresi guard (Fase 2, putaran 2): Bearer valid -> 200 di GET /api/v1/beasiswa',
    async () => {
      // Probe SATU modul di luar api-keys/perpustakaan supaya kebocoran
      // guard (Bearer ditolak di modul yang tidak memakai guard cookie-only)
      // tidak terulang diam-diam: beasiswa terbuka untuk semua peran login.
      const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
      const created = await buatKunciOk(mhs, 'Kunci Bearer beasiswa')
      const key = String(created.key)
      try {
        const { status, body } = await reqJson('/api/v1/beasiswa', {
          headers: { authorization: `Bearer ${key}` },
        })
        expect(status).toBe(200)
        expect(Array.isArray((body as { data?: unknown }).data)).toBe(true)
      } finally {
        await cabutKunci(mhs, String(created.id))
      }
    },
  )

  test.skipIf(skipBearer)(
    'regresi guard (Fase 2, putaran 3 B3): Bearer valid -> 200 di GET /api/v1/surat/me + GET /api/v1/dokumen',
    async () => {
      // SATU key MHS2 untuk dua probe (hemat kuota 10/jam): surat (modul
      // B7, GET /surat/me mahasiswa saja) + dokumen (modul D, GET /dokumen
      // semua peran login). Sebelum putaran 3 hanya beasiswa yang
      // di-probe Bearer-nya; guard cookie-only yang bocor ke modul lain
      // (seperti yang pernah terjadi di beasiswa) harus ketahuan di sini.
      const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
      const created = await buatKunciOk(mhs2, 'Kunci Bearer surat+dokumen')
      const key = String(created.key)
      try {
        const surat = await reqJson('/api/v1/surat/me', {
          headers: { authorization: `Bearer ${key}` },
        })
        expect(surat.status).toBe(200)
        expect(Array.isArray((surat.body as { data?: unknown }).data)).toBe(true)
        const dokumen = await reqJson('/api/v1/dokumen', {
          headers: { authorization: `Bearer ${key}` },
        })
        expect(dokumen.status).toBe(200)
        expect(Array.isArray((dokumen.body as { data?: unknown }).data)).toBe(true)
      } finally {
        await cabutKunci(mhs2, String(created.id))
      }
    },
  )
})

// ---------------------------------------------------------------------------
// Putaran 10 — expires_at opsional (temuan security #3).
// Kuota: MHS2 dipakai (headroom 10/jam masih cukup — lihat header file);
// key yang dibuat di sini masuk keyIds supaya afterAll menghapusnya.
// ---------------------------------------------------------------------------
describe('POST /api/v1/api-keys — expires_at opsional (putaran 10)', () => {
  async function buatKunciExpiring(cookie: string, expiresAt: unknown) {
    return reqLocal('/api/v1/api-keys', bodyInit('POST', { nama: 'Kunci Expiring Uji', expires_at: expiresAt }, cookie))
  }

  test.skipIf(skipLocalDb)('expires_at masa depan (30 hari) -> 201 + expires_at terisi', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const future = new Date(Date.now() + 30 * 24 * 3600_000).toISOString()
    const { status, body } = await buatKunciExpiring(mhs2, future)
    expect(status).toBe(201)
    const created = dataOf(body)
    expect(typeof created.id).toBe('string')
    expect(typeof created.key).toBe('string')
    expect(created.expires_at).toBeTruthy()
    expect(Math.abs(new Date(String(created.expires_at)).getTime() - new Date(future).getTime())).toBeLessThan(5000)
    keyIds.push(String(created.id))
  })

  test.skipIf(skipLocalDb)('tanpa expires_at -> 201 + expires_at null (tidak pernah kedaluwarsa)', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const created = await buatKunciOk(mhs2, 'Kunci Tanpa Expiry Uji')
    expect(created.expires_at).toBeNull()
  })

  test.skipIf(skipLocalDb)('expires_at masa lalu -> 400 VALIDATION_ERROR (tanpa membuat key)', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const past = new Date(Date.now() - 3600_000).toISOString()
    const { status, body } = await buatKunciExpiring(mhs2, past)
    expect(status).toBe(400)
    expect((body as { error?: { code?: string } })?.error?.code).toBe('VALIDATION_ERROR')
  })

  test.skipIf(skipLocalDb)('expires_at > 1 tahun -> 400 VALIDATION_ERROR (tanpa membuat key)', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const tooFar = new Date(Date.now() + 400 * 24 * 3600_000).toISOString()
    const { status, body } = await buatKunciExpiring(mhs2, tooFar)
    expect(status).toBe(400)
    expect((body as { error?: { code?: string } })?.error?.code).toBe('VALIDATION_ERROR')
  })

  test.skipIf(skipLocalDb)('expires_at bukan tanggal -> 400 VALIDATION_ERROR', async () => {
    const mhs2 = await cookieFor(MHS2_USER_ID, 'mahasiswa')
    const { status, body } = await buatKunciExpiring(mhs2, 'bukan-tanggal')
    expect(status).toBe(400)
    expect((body as { error?: { code?: string } })?.error?.code).toBe('VALIDATION_ERROR')
  })
})
