// SuperPNJ — health.test.ts — test plugin health LIVE (core/health.ts) via
// app.handle (tanpa buka port). Dijalankan lewat harness test-with-fixtures
// (butuh env + DB/MinIO lokal — pola probe/skip dari facility.helpers.test).
//
// REVISI Fase 2, putaran 1: file ini sebelumnya menguji src/health.ts —
// plugin MATI yang tidak pernah diimpor app (createHealthPlugin dengan
// dependensi mock). Route /status/summary kini hidup di core/health.ts dan
// GET /api/v1/admin/metrics kini ada sebagai route; test ini menguji
// keduanya LEWAT app yang sesungguhnya dipakai.
import { afterAll, describe, expect, test } from 'bun:test'
import {
  MHS_USER_ID,
  SUPERADMIN_USER_ID,
  cleanupSessionTokens,
  expectErrorEnvelope,
  expectRequestId,
  reqJson,
  sessionCookie,
  skipDb,
} from './modules/facility/facility.helpers.test'

const cookies: string[] = []

async function cookieFor(
  userId: string,
  role: 'mahasiswa' | 'super_admin',
): Promise<string> {
  const c = await sessionCookie(userId, role)
  cookies.push(c)
  return c
}

afterAll(async () => {
  await cleanupSessionTokens(cookies)
})

describe('GET /api/v1/health — liveness publik (live)', () => {
  test.skipIf(skipDb)('200 { ok: true, uptimeSec } tanpa login', async () => {
    const { status, body, headers } = await reqJson('/api/v1/health')
    expect(status).toBe(200)
    expect((body as { ok: unknown }).ok).toBe(true)
    expect(typeof (body as { uptimeSec: unknown }).uptimeSec).toBe('number')
    expectRequestId(headers)
  })

  test.skipIf(skipDb)('liveness cepat (< 500 ms via app.handle)', async () => {
    const t0 = performance.now()
    const { status } = await reqJson('/api/v1/health')
    expect(status).toBe(200)
    expect(performance.now() - t0).toBeLessThan(500)
  })
})

describe('GET /api/v1/health/ready — readiness live (DB + MinIO)', () => {
  test.skipIf(skipDb)('200 { ok: true, db: ok, minio: ok } bila stack test sehat', async () => {
    const { status, body } = await reqJson('/api/v1/health/ready')
    expect(status).toBe(200)
    expect(body).toEqual({ ok: true, db: 'ok', minio: 'ok' })
  })
})

describe('GET /api/v1/status/summary — publik minimal (live)', () => {
  test.skipIf(skipDb)('200, hanya ok + uptimeSec — tanpa detail internal', async () => {
    const { status, body } = await reqJson('/api/v1/status/summary')
    expect(status).toBe(200)
    expect((body as { ok: unknown }).ok).toBe(true)
    expect(typeof (body as { uptimeSec: unknown }).uptimeSec).toBe('number')
    expect(Object.keys(body as Record<string, unknown>).sort()).toEqual(['ok', 'uptimeSec'])
  })
})

describe('GET /api/v1/admin/metrics — Super Admin saja (live)', () => {
  test.skipIf(skipDb)('tanpa login -> 401', async () => {
    const { status, body } = await reqJson('/api/v1/admin/metrics')
    expect(status).toBe(401)
    expectErrorEnvelope(body, 'UNAUTHORIZED')
  })

  test.skipIf(skipDb)('mahasiswa -> 403', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { status, body } = await reqJson('/api/v1/admin/metrics', {
      headers: { cookie: mhs },
    })
    expect(status).toBe(403)
    expectErrorEnvelope(body, 'FORBIDDEN')
  })

  test.skipIf(skipDb)('super_admin -> 200 snapshot metrik in-memory', async () => {
    const admin = await cookieFor(SUPERADMIN_USER_ID, 'super_admin')
    const { status, body } = await reqJson('/api/v1/admin/metrics', {
      headers: { cookie: admin },
    })
    expect(status).toBe(200)
    const snap = body as Record<string, unknown>
    expect(typeof snap.uptime_s).toBe('number')
    expect(typeof snap.rss_mb).toBe('number')
    expect(typeof snap.error_rate_5m_pct).toBe('number')
    expect(typeof snap.requests_5m).toBe('number')
    expect(Array.isArray(snap.slowest_routes_p95_ms)).toBe(true)
    expect(Array.isArray(snap.recent_errors)).toBe(true)
    expect(typeof snap.status_counts).toBe('object')
    expect((snap.db_pool as { max: unknown }).max).toBe(5)
  })
})
