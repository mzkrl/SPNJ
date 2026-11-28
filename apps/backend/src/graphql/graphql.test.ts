// SuperPNJ — apps/backend/src/graphql/graphql.test.ts — tes GraphQL v2
// (Fase 3). Dijalankan via harness `scripts/test-with-fixtures.sh`.
// Pola login mengikuti security.test.ts: user SEMENTARA milik test ini
// (bukan akun demo — login memutar sesi dan akan mencabut cookie harness
// yang dipakai test lain bila login sebagai akun demo).

import { describe, expect, test } from 'bun:test'
import { app } from '../app'
import { getSql } from '../core/db'
import { sha256 } from '../core/auth'

const req = (path: string, init?: RequestInit) =>
  app.handle(new Request(`http://localhost${path}`, init))

const gql = (cookieOrBearer: string, query: string, variables?: Record<string, unknown>) =>
  req('/api/v2/graphql', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(cookieOrBearer.startsWith('Bearer ')
        ? { authorization: cookieOrBearer }
        : { cookie: cookieOrBearer }),
    },
    body: JSON.stringify({ query, ...(variables ? { variables } : {}) }),
  })

interface GqlBody {
  data?: Record<string, unknown> | null
  errors?: Array<{ message: string; extensions?: { code?: string } }>
  request_id?: string
}

const TEMP = {
  // UUID ini HARUS berbeda dari 8 akun demo seed (mahasiswa = 22222222-…,
  // dosen = 33333333-…, dst.) — tabrakan id membuat INSERT … ON CONFLICT
  // menimpa password_hash akun demo (login temp user 401 + hash demo rusak).
  id: '12121212-1212-4121-8121-121212121214',
  email: 'graphql-spike@demo.pnj.ac.id',
  password: 'Graphql-Spike-1',
}

/**
 * Cookie sesi untuk user sementara — dibuat LANGSUNG di DB (INSERT-only,
 * pola facility.helpers.test.ts `sessionCookie`), BUKAN via HTTP login.
 * Alasan: login HTTP dibatasi 10/menit/IP dan limiter-nya dipakai bersama
 * seluruh file test yang jalan paralel di harness — 5x login di file ini
 * membuat login ke-4/ke-5 kena 429 di CI (run 46109833607). Sesi langsung
 * tidak memutar sesi lain (skema mengizinkan banyak sesi per user) dan
 * tidak menyentuh limiter. Login HTTP sendiri sudah diuji auth.test.ts.
 */
async function cookieTempMahasiswa(): Promise<string> {
  const sql = getSql()
  const hash = await Bun.password.hash(TEMP.password, { algorithm: 'bcrypt', cost: 10 })
  await sql`
    INSERT INTO users (id, nama, email, password_hash, role_aktif)
    VALUES (${TEMP.id}, 'Uji GraphQL', ${TEMP.email}, ${hash}, 'mahasiswa')
    ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash`
  await sql`
    INSERT INTO pengguna_peran (user_id, role, aktif)
    VALUES (${TEMP.id}, 'mahasiswa', true)
    ON CONFLICT DO NOTHING`
  const token = crypto.randomUUID()
  await sql`
    INSERT INTO sessions (user_id, token_hash, active_role, ip, device, expires_at)
    VALUES (${TEMP.id}, ${sha256(token)}, 'mahasiswa', NULL, NULL, now() + interval '24 hours')`
  return `__Host-sid=${token}`
}

async function cleanupTemp(): Promise<void> {
  const sql = getSql()
  // audit_log IMMUTABLE (trigger tolak_ubah_audit melarang DELETE/UPDATE)
  // dan aktor_id-nya RESTRICT — baris user TIDAK BOLEH dihapus setelah login
  // menulis LOGIN_SUCCESS. Yang dihapus hanya sesi + key + peran; baris
  // user dibiarkan (harness me-reset DB tiap run; cookieTempMahasiswa
  // memakai ON CONFLICT sehingga pemakaian ulang antar-test dalam satu file
  // aman).
  await sql`DELETE FROM sessions WHERE user_id = ${TEMP.id}`
  await sql`DELETE FROM api_keys WHERE user_id = ${TEMP.id}`
  await sql`DELETE FROM pengguna_peran WHERE user_id = ${TEMP.id}`
}

describe('GraphQL v2 — transport + auth (spike)', () => {
  test('tanpa token -> 401 envelope REST (sama seperti route REST)', async () => {
    const res = await req('/api/v2/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: '{ ping }' }),
    })
    expect(res.status).toBe(401)
    const body = (await res.json()) as { error: { code: string }; request_id: string }
    expect(body.error.code).toBe('UNAUTHORIZED')
    expect(body.request_id).toMatch(/^req_/)
  })

  test('GET /api/v2/graphql -> 404 (hanya POST yang didaftarkan)', async () => {
    const res = await req('/api/v2/graphql')
    expect(res.status).toBe(404)
  })

  test('{ ping } + { me } sebagai mahasiswa -> 200 + request_id', async () => {
    try {
      const cookie = await cookieTempMahasiswa()
      const res = await gql(cookie, '{ ping me { id nama activeRole } }')
      expect(res.status).toBe(200)
      const body = (await res.json()) as GqlBody
      expect(body.data?.ping).toBe('pong')
      const me = body.data?.me as { id: string; nama: string; activeRole: string }
      expect(me.id).toBe(TEMP.id)
      expect(me.nama).toBe('Uji GraphQL')
      expect(me.activeRole).toBe('mahasiswa')
      expect(body.request_id).toMatch(/^req_/)
      expect(body.errors).toBeUndefined()
    } finally {
      await cleanupTemp()
    }
  })

  test('introspeksi via POST -> 200', async () => {
    try {
      const cookie = await cookieTempMahasiswa()
      const res = await gql(cookie, '{ __schema { queryType { name } } }')
      expect(res.status).toBe(200)
      const body = (await res.json()) as GqlBody
      const schema = body.data?.__schema as { queryType: { name: string } }
      expect(schema.queryType.name).toBe('Query')
    } finally {
      await cleanupTemp()
    }
  })

  test('query field tidak dikenal -> 400 GRAPHQL_VALIDATION_FAILED', async () => {
    try {
      const cookie = await cookieTempMahasiswa()
      const res = await gql(cookie, '{ tidakAda }')
      expect(res.status).toBe(400)
      const body = (await res.json()) as GqlBody
      expect(body.errors?.[0]?.extensions?.code).toBe('GRAPHQL_VALIDATION_FAILED')
      expect(body.request_id).toMatch(/^req_/)
    } finally {
      await cleanupTemp()
    }
  })

  test('body tanpa query -> 400 VALIDATION_ERROR', async () => {
    try {
      const cookie = await cookieTempMahasiswa()
      const res = await req('/api/v2/graphql', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({}),
      })
      expect(res.status).toBe(400)
      const body = (await res.json()) as GqlBody
      expect(body.errors?.[0]?.extensions?.code).toBe('VALIDATION_ERROR')
    } finally {
      await cleanupTemp()
    }
  })

  test('Bearer API key spnj_… tanpa cookie -> 200 (auth sama seperti REST)', async () => {
    try {
      const cookie = await cookieTempMahasiswa()
      const created = await req('/api/v1/api-keys', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ nama: 'kunci-graphql-spike' }),
      })
      expect(created.status).toBe(201)
      const createdBody = (await created.json()) as { data?: { key?: string } }
      expect(typeof createdBody.data?.key).toBe('string')
      const res = await gql(`Bearer ${createdBody.data?.key}`, '{ me { id activeRole } }')
      expect(res.status).toBe(200)
      const body = (await res.json()) as GqlBody
      const me = body.data?.me as { id: string; activeRole: string }
      expect(me.id).toBe(TEMP.id)
      expect(me.activeRole).toBe('mahasiswa')
    } finally {
      await cleanupTemp()
    }
  })

  test('Bearer spnj_ palsu -> 401', async () => {
    const res = await gql('Bearer spnj_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', '{ ping }')
    expect(res.status).toBe(401)
  })
})
