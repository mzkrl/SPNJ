// SuperPNJ — Modul Access Logs — test (endpoint admin + pencatatan hook).
// Kontrak: GET /api/v1/admin/access-logs (read-only, super_admin +
// admin_jurusan) + hook logging di app.ts (onAfterResponse + 401 pra-cek
// inline) + core/access-log.ts (ring buffer + flush batched best-effort).
// Route test via app.handle — tanpa buka port. Bun test.
//
// POLA (dipinjam dari api-keys.test.ts): probe lingkungan di top-level
// (app + route + DB + tabel api_access_logs + fixture) -> test kontrak
// di-skip (BUKAN gagal) bila prasyarat belum ada, supaya CI tetap hijau
// sebelum migrasi 013 diterapkan. Test yang di-skip = "menunggu migrasi".
//
// CATATAN TIMING (penting): onAfterResponse Elysia jalan ASINKRON setelah
// `app.handle()` resolve (probe 28 Nov 2026) — jadi SETIAP penegasan baris
// log memakai `waitForLogRow(requestId)`: polling flush + query sampai
// 5 detik. JANGAN pernah flush langsung setelah handle lalu menegasakan.

import { afterAll, describe, expect, test } from 'bun:test'
import {
  ADMIN_USER_ID,
  DOSEN_USER_ID,
  MHS2_USER_ID,
  MHS_USER_ID,
  SUPERADMIN_USER_ID,
  cleanupSessionTokens,
  expectErrorEnvelope,
  expectUnauthenticated,
  reqJson,
  sessionCookie,
  skipDb,
  skipRoutes,
  uuid,
  type ReqResult,
} from '../facility/facility.helpers.test'
import {
  buildAccessLogEntry,
  extractClientIp,
  flushAccessLogs,
  keyPrefixFromHeaders,
  purgeExpiredAccessLogs,
  resetAccessLogWriter,
  resolveRoutePattern,
  setAccessLogWriter,
  shouldLogRequest,
} from '../../core/access-log'

export const BASE = 'http://localhost'

// --- Probe lokal Modul Access Logs -------------------------------------------

type SqlFn = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Array<Record<string, unknown>>>

async function getSqlFn(): Promise<SqlFn> {
  const mod = (await import('../../core/db')) as typeof import('../../core/db')
  return mod.getSql() as unknown as SqlFn
}

async function probeAccessLogs(): Promise<{
  appOk: boolean
  routes: boolean
  db: boolean
  tables: boolean
}> {
  const p = { appOk: false, routes: false, db: false, tables: false }
  let app: { handle: (req: Request) => Promise<Response> } | null = null
  try {
    const mod = (await import('../../app')) as { app: { handle: (req: Request) => Promise<Response> } }
    app = mod.app
    p.appOk = true
  } catch {
    return p
  }
  try {
    // Tanpa cookie: route yang sudah di-mount + auth terpasang -> 401;
    // route belum ada -> 404.
    const res = await app.handle(new Request(`${BASE}/api/v1/admin/access-logs`))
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
      WHERE table_schema = 'public' AND table_name = 'api_access_logs'`
    p.tables = tables.length > 0
  } catch {
    p.db = false
    return p
  }
  return p
}

const probe = await probeAccessLogs()
const skipAccessLogsDb = skipRoutes || skipDb || !probe.appOk || !probe.routes || !probe.db || !probe.tables

// --- State test (cleanup afterAll) -------------------------------------------

const cookies: string[] = []
const keyIds: string[] = []

async function cookieFor(
  userId: string,
  role: 'mahasiswa' | 'dosen' | 'admin_jurusan' | 'super_admin',
): Promise<string> {
  const c = await sessionCookie(userId, role)
  cookies.push(c)
  return c
}

function requestIdOf(res: ReqResult): string | null {
  return res.headers.get('x-request-id')
}

function listOf(body: unknown): Array<Record<string, unknown>> {
  return ((body as { data?: Array<Record<string, unknown>> } | null)?.data ?? []) as Array<
    Record<string, unknown>
  >
}

/**
 * Tunggu baris log dengan request_id tertentu muncul di DB (polling flush +
 * query, maks 5 detik). Mengembalikan barisnya atau null bila tidak muncul.
 * Dipakai SEMUA penegasan pencatatan — onAfterResponse async (lihat header).
 */
async function waitForLogRow(
  requestId: string | null,
  timeoutMs = 5000,
): Promise<Record<string, unknown> | null> {
  if (!requestId) return null
  const sql = await getSqlFn()
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    await flushAccessLogs()
    const rows = await sql`SELECT id, created_at, request_id, user_id, active_role,
        auth_method, key_id, key_prefix, method, path, status, ip, user_agent, duration_ms
      FROM api_access_logs WHERE request_id = ${requestId} LIMIT 1`
    if (rows[0]) return rows[0]
    await new Promise((r) => setTimeout(r, 100))
  }
  return null
}

/** Jumlah baris log untuk satu request_id — HARUS tepat 1 (anti-duplikasi:
 *  401 pra-cek pernah tercatat ganda sebelum dedupe `_accessLogged`). */
async function countLogRows(requestId: string | null): Promise<number> {
  if (!requestId) return 0
  await flushAccessLogs()
  const sql = await getSqlFn()
  const rows = await sql`SELECT count(*)::int AS n FROM api_access_logs WHERE request_id = ${requestId}`
  return Number(rows[0]?.n ?? 0)
}

afterAll(async () => {
  resetAccessLogWriter()
  try {
    const sql = await getSqlFn()
    for (const id of keyIds) {
      await sql`DELETE FROM api_keys WHERE id = ${id}`
    }
  } catch {
    // best-effort
  }
  await cleanupSessionTokens(cookies)
})

describe('Modul Access Logs — probe lingkungan', () => {
  test('probe: app + route + DB + tabel api_access_logs', () => {
    console.log(
      `[Modul Access Logs] probe appOk=${probe.appOk} routes=${probe.routes} db=${probe.db} ` +
        `tables=${probe.tables} skipRoutes=${skipRoutes} skipDb=${skipDb}`,
    )
    expect(typeof probe.appOk).toBe('boolean')
  })
})

describe('core/access-log.ts — unit (tanpa DB)', () => {
  test('extractClientIp: CF-Connecting-IP didahulukan, lalu XFF entri pertama, header bukan IP -> null', () => {
    const h1 = new Headers({
      'cf-connecting-ip': '203.0.113.7',
      'x-forwarded-for': '198.51.100.9, 203.0.113.7',
    })
    expect(extractClientIp(h1)).toBe('203.0.113.7')
    const h2 = new Headers({ 'x-forwarded-for': '198.51.100.9, 203.0.113.7' })
    expect(extractClientIp(h2)).toBe('198.51.100.9')
    const h3 = new Headers({ 'cf-connecting-ip': 'bukan-ip', 'x-forwarded-for': 'juga-bukan' })
    expect(extractClientIp(h3)).toBeNull()
    expect(extractClientIp(new Headers())).toBeNull()
  })

  test('keyPrefixFromHeaders: hanya 12 karakter pertama; bukan Bearer spnj_ -> null', () => {
    const key = `spnj_${'a'.repeat(43)}`
    const h = new Headers({ authorization: `Bearer ${key}` })
    expect(keyPrefixFromHeaders(h)).toBe(key.slice(0, 12))
    expect(keyPrefixFromHeaders(h)?.length).toBe(12)
    expect(keyPrefixFromHeaders(new Headers({ authorization: 'Bearer xyz' }))).toBeNull()
    expect(keyPrefixFromHeaders(new Headers())).toBeNull()
  })

  test('shouldLogRequest: /api/v1 dicatat; /health, /health/ready, OPTIONS, di luar /api/v1 dikecualikan', () => {
    expect(shouldLogRequest('GET', '/api/v1/dokumen')).toBe(true)
    expect(shouldLogRequest('GET', '/api/v1/admin/access-logs')).toBe(true)
    expect(shouldLogRequest('GET', '/api/v1/health')).toBe(false)
    expect(shouldLogRequest('GET', '/api/v1/health/ready')).toBe(false)
    expect(shouldLogRequest('OPTIONS', '/api/v1/dokumen')).toBe(false)
    expect(shouldLogRequest('GET', '/openapi/json')).toBe(false)
    expect(shouldLogRequest('GET', '/api/v1/unknown-route')).toBe(true) // 404 tetap dicatat
  })

  test('resolveRoutePattern: pathname -> pola route; tidak cocok -> pathname mentah (tanpa query)', () => {
    const routes = [
      { method: 'GET', path: '/api/v1/dokumen' },
      { method: 'GET', path: '/api/v1/dokumen/:id' },
      { method: 'DELETE', path: '/api/v1/dokumen/:id' },
    ]
    expect(resolveRoutePattern(routes, 'GET', '/api/v1/dokumen')).toBe('/api/v1/dokumen')
    expect(resolveRoutePattern(routes, 'GET', '/api/v1/dokumen/123e4567-e89b-12d3-a456-426614174000')).toBe(
      '/api/v1/dokumen/:id',
    )
    expect(resolveRoutePattern(routes, 'GET', '/api/v1/tidak-ada')).toBe('/api/v1/tidak-ada')
  })

  test('buildAccessLogEntry: TIDAK PERNAH memuat raw key / body / cookie — hanya prefix', () => {
    const key = `spnj_${'b'.repeat(43)}`
    const headers = new Headers({
      authorization: `Bearer ${key}`,
      cookie: '__Host-sid=RAHASIA-SESI-123',
      'user-agent': 'test-agent',
      'cf-connecting-ip': '203.0.113.7',
    })
    const entry = buildAccessLogEntry({
      requestId: 'req_unit',
      method: 'GET',
      pathname: '/api/v1/dokumen',
      status: 200,
      headers,
      userId: '22222222-2222-4222-8222-222222222222',
      activeRole: 'mahasiswa',
      keyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    })
    expect(entry).not.toBeNull()
    expect(entry?.keyPrefix).toBe(key.slice(0, 12))
    expect(entry?.authMethod).toBe('bearer')
    expect(entry?.ip).toBe('203.0.113.7')
    const blob = JSON.stringify(entry)
    expect(blob).not.toContain(key)
    expect(blob).not.toContain('RAHASIA-SESI-123')
    expect(blob).not.toContain('Bearer')
    // Health dikecualikan -> null.
    expect(
      buildAccessLogEntry({
        requestId: 'req_unit',
        method: 'GET',
        pathname: '/api/v1/health',
        status: 200,
        headers,
      }),
    ).toBeNull()
  })
})

describe('Hook logging — cookie request tercatat [app penuh]', () => {
  test.skipIf(skipAccessLogsDb)('GET /api/v1/dokumen cookie -> 200 + baris log (cookie, user, role, path pola)', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const token = mhs.replace(/^__Host-sid=/, '')
    const res = await reqJson('/api/v1/dokumen', { headers: { cookie: mhs } })
    expect(res.status).toBe(200)
    const row = await waitForLogRow(requestIdOf(res))
    expect(row).not.toBeNull()
    expect(String(row?.user_id)).toBe(MHS_USER_ID)
    expect(row?.active_role).toBe('mahasiswa')
    expect(row?.auth_method).toBe('cookie')
    expect(row?.method).toBe('GET')
    expect(row?.path).toBe('/api/v1/dokumen')
    expect(row?.status).toBe(200)
    expect(row?.key_id).toBeNull()
    expect(row?.key_prefix).toBeNull()
    expect(typeof row?.request_id).toBe('string')
    expect(typeof row?.duration_ms).toBe('number')
    // Token sesi mentah TIDAK PERNAH muncul di baris log mana pun.
    expect(JSON.stringify(row)).not.toContain(token)
    // Tepat SATU baris per request (tidak ada duplikasi hook).
    expect(await countLogRows(requestIdOf(res))).toBe(1)
  })

  test.skipIf(skipAccessLogsDb)('GET /api/v1/dokumen tanpa login -> 401 tercatat (auth_method none, user null)', async () => {
    const res = await reqJson('/api/v1/dokumen')
    expect(res.status).toBe(401)
    expectUnauthenticated(res.body)
    const row = await waitForLogRow(requestIdOf(res))
    expect(row).not.toBeNull()
    expect(row?.status).toBe(401)
    expect(row?.auth_method).toBe('none')
    expect(row?.user_id).toBeNull()
    expect(row?.active_role).toBeNull()
    expect(row?.path).toBe('/api/v1/dokumen')
    // 401 pra-cek dicatat inline DAN lewat onAfterResponse (rc.4) — dedupe
    // `_accessLogged` harus memastikan tepat SATU baris (bukan 401 + 200).
    expect(await countLogRows(requestIdOf(res))).toBe(1)
  })

  test.skipIf(skipAccessLogsDb)('GET /api/v1/health -> 200 tapi TIDAK tercatat (noise dikecualikan)', async () => {
    const res = await reqJson('/api/v1/health')
    expect(res.status).toBe(200)
    const row = await waitForLogRow(requestIdOf(res), 2000)
    expect(row).toBeNull()
  })
})

describe('Hook logging — Bearer API key tercatat (prefix saja) [app penuh]', () => {
  test.skipIf(skipAccessLogsDb)('GET Bearer spnj_… -> 200 + baris log (key_prefix benar, raw key TIDAK PERNAH muncul)', async () => {
    const { apiKeysService } = (await import('../api-keys/service')) as typeof import('../api-keys/service')
    const created = await apiKeysService.createApiKey(
      { userId: MHS2_USER_ID, activeRole: 'mahasiswa' },
      { nama: 'Kunci Uji Access Log' },
    )
    keyIds.push(created.id)
    const key = created.key as string
    expect(key.startsWith('spnj_')).toBe(true)
    const res = await reqJson('/api/v1/dokumen', {
      headers: { authorization: `Bearer ${key}` },
    })
    expect(res.status).toBe(200)
    const row = await waitForLogRow(requestIdOf(res))
    expect(row).not.toBeNull()
    expect(row?.auth_method).toBe('bearer')
    expect(row?.key_prefix).toBe(key.slice(0, 12))
    expect(row?.key_id).toBe(created.id)
    expect(String(row?.user_id)).toBe(MHS2_USER_ID)
    expect(row?.active_role).toBe('mahasiswa')
    expect(row?.status).toBe(200)
    // Raw key TIDAK PERNAH muncul di baris log (hanya prefix 12 karakter).
    expect(JSON.stringify(row)).not.toContain(key)
  })
})

describe('Hook logging — 403 di luar role tercatat [app penuh]', () => {
  test.skipIf(skipAccessLogsDb)('DELETE /api/v1/dokumen/:id sebagai mahasiswa -> 403 tercatat dengan path POLA + role peminta', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const id = uuid()
    const res = await reqJson(`/api/v1/dokumen/${id}`, { method: 'DELETE', headers: { cookie: mhs } })
    expect(res.status).toBe(403)
    const row = await waitForLogRow(requestIdOf(res))
    expect(row).not.toBeNull()
    expect(row?.status).toBe(403)
    expect(row?.active_role).toBe('mahasiswa')
    expect(row?.auth_method).toBe('cookie')
    // Path yang dicatat = POLA route, bukan URL mentah ber-UUID.
    expect(row?.path).toBe('/api/v1/dokumen/:id')
    expect(String(row?.path)).not.toContain(id)
  })
})

describe('GET /api/v1/admin/access-logs — RBAC + filter [app penuh]', () => {
  test.skipIf(skipAccessLogsDb)('super_admin 200: data + meta; baris memuat metadata, tanpa field secret', async () => {
    const sa = await cookieFor(SUPERADMIN_USER_ID, 'super_admin')
    const res = await reqJson('/api/v1/admin/access-logs', { headers: { cookie: sa } })
    expect(res.status).toBe(200)
    const body = res.body as { data?: Array<Record<string, unknown>>; meta?: Record<string, unknown> }
    expect(Array.isArray(body.data)).toBe(true)
    expect(typeof body.meta?.total).toBe('number')
    expect((body.meta?.total as number) >= 1).toBe(true)
    for (const item of body.data ?? []) {
      expect(typeof item.request_id).toBe('string')
      expect(typeof item.path).toBe('string')
      expect(typeof item.status).toBe('number')
      // Tidak ada field yang bisa memuat secret (key mentah / hash / cookie).
      expect('key' in item).toBe(false)
      expect('key_hash' in item).toBe(false)
      expect('cookie' in item).toBe(false)
      expect('authorization' in item).toBe(false)
    }
  })

  test.skipIf(skipAccessLogsDb)('admin_jurusan 200; mahasiswa 403; tanpa login 401', async () => {
    const aj = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const ok = await reqJson('/api/v1/admin/access-logs', { headers: { cookie: aj } })
    expect(ok.status).toBe(200)

    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const forbiddenRes = await reqJson('/api/v1/admin/access-logs', { headers: { cookie: mhs } })
    expect(forbiddenRes.status).toBe(403)
    expectErrorEnvelope(forbiddenRes.body, 'FORBIDDEN')

    const anon = await reqJson('/api/v1/admin/access-logs')
    expect(anon.status).toBe(401)
    expectUnauthenticated(anon.body)
  })

  test.skipIf(skipAccessLogsDb)('filter status=403 hanya mengembalikan baris 403; from tidak valid -> 400', async () => {
    const sa = await cookieFor(SUPERADMIN_USER_ID, 'super_admin')
    const res = await reqJson('/api/v1/admin/access-logs?status=403&per_page=20', {
      headers: { cookie: sa },
    })
    expect(res.status).toBe(200)
    for (const item of listOf(res.body)) {
      expect(item.status).toBe(403)
    }
    const bad = await reqJson('/api/v1/admin/access-logs?from=bukan-tanggal', {
      headers: { cookie: sa },
    })
    expect(bad.status).toBe(400)
    expectErrorEnvelope(bad.body, 'VALIDATION_ERROR')
  })

  test.skipIf(skipAccessLogsDb)('filter key_prefix: hanya baris dengan prefix itu', async () => {
    const { apiKeysService } = (await import('../api-keys/service')) as typeof import('../api-keys/service')
    const created = await apiKeysService.createApiKey(
      { userId: DOSEN_USER_ID, activeRole: 'dosen' },
      { nama: 'Kunci Uji Filter Access Log' },
    )
    keyIds.push(created.id)
    const key = created.key as string
    const prefix = key.slice(0, 12)
    const used = await reqJson('/api/v1/dokumen', {
      headers: { authorization: `Bearer ${key}` },
    })
    expect(used.status).toBe(200)
    await waitForLogRow(requestIdOf(used))

    const sa = await cookieFor(SUPERADMIN_USER_ID, 'super_admin')
    const res = await reqJson(`/api/v1/admin/access-logs?key_prefix=${prefix}&per_page=20`, {
      headers: { cookie: sa },
    })
    expect(res.status).toBe(200)
    const items = listOf(res.body)
    expect(items.length >= 1).toBe(true)
    for (const item of items) {
      expect(item.key_prefix).toBe(prefix)
    }
  })
})

describe('Ketahanan flush — logging gagal tidak menggagalkan request', () => {
  test.skipIf(skipAccessLogsDb)('writer melempar -> request tetap 200; flush tidak melempar; request berikut tetap tercatat', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    setAccessLogWriter(async () => {
      throw new Error('DB logging mati (simulasi)')
    })
    try {
      const res = await reqJson('/api/v1/dokumen', { headers: { cookie: mhs } })
      expect(res.status).toBe(200)
      // Flush dengan writer rusak: harus resolve (bukan reject) + lapor dropped.
      const result = await flushAccessLogs()
      expect(typeof result.dropped).toBe('number')
    } finally {
      resetAccessLogWriter()
    }
    // Setelah writer pulih, request berikut tercatat normal.
    const res2 = await reqJson('/api/v1/dokumen', { headers: { cookie: mhs } })
    expect(res2.status).toBe(200)
    const row = await waitForLogRow(requestIdOf(res2))
    expect(row).not.toBeNull()
    expect(row?.status).toBe(200)
  })
})

describe('Retensi + append-only [DB langsung]', () => {
  test.skipIf(skipAccessLogsDb)('UPDATE baris log ditolak trigger (append-only); purge 90 hari menghapus baris lama saja', async () => {
    const sql = await getSqlFn()
    const oldId = uuid()
    const freshId = uuid()
    await sql`INSERT INTO api_access_logs (id, created_at, request_id, auth_method, method, path, status)
      VALUES (${oldId}, now() - interval '100 days', ${`req_retensi_lama_${oldId}`}, 'none', 'GET', '/api/v1/dokumen', 200),
             (${freshId}, now(), ${`req_retensi_baru_${freshId}`}, 'none', 'GET', '/api/v1/dokumen', 200)`
    // UPDATE harus ditolak trigger append-only.
    let updateFailed = false
    try {
      await sql`UPDATE api_access_logs SET status = 500 WHERE id = ${freshId}`
    } catch {
      updateFailed = true
    }
    expect(updateFailed).toBe(true)
    // Purge menghapus baris 100 hari, mempertahankan baris baru.
    const purged = await purgeExpiredAccessLogs()
    expect(purged >= 1).toBe(true)
    const remaining = await sql`SELECT id FROM api_access_logs WHERE id IN (${oldId}, ${freshId})`
    const ids = new Set(remaining.map((r) => String(r.id)))
    expect(ids.has(oldId)).toBe(false)
    expect(ids.has(freshId)).toBe(true)
    await sql`DELETE FROM api_access_logs WHERE id = ${freshId}`
  })
})
