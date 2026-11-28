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
    // Putaran 15 — isolasi jendela limiter readiness: IP test sendiri
    // (TEST-NET-3) supaya tidak berbagi jendela `ready:unknown` dengan
    // banjir round10 (tanpa ini, tes ini bisa 429).
    //
    // Putaran 26 — retry terbatas (pola yang sama seperti round4-fixes):
    // /ready memakai timeout cek DB 400 ms di sisi server (core/health.ts
    // CHECK_TIMEOUT_MS); satu probe bisa transient 503 padahal DB sehat
    // (flake putaran 25 di tes round4: gagal 1 dari 3 run harness).
    // Readiness memang transient: retry membedakan "lambat sesaat" dari
    // "benar-benar down" tanpa mengubah perilaku produk. Limiter /ready
    // 60/menit/IP — 5 probe dari IP test ini jauh di bawah batas.
    let status = 0
    let body: unknown
    for (let attempt = 0; attempt < 5; attempt++) {
      const res = await reqJson('/api/v1/health/ready', {
        headers: { 'x-real-ip': '203.0.113.96' },
      })
      status = res.status
      body = res.body
      if (status === 200) break
      await Bun.sleep(200)
    }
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

  test.skipIf(skipDb)(
    'super_admin -> angka TERISI setelah ada traffic (observabilityPlugin ter-wire, Fase 2 putaran 2)',
    async () => {
      const admin = await cookieFor(SUPERADMIN_USER_ID, 'super_admin')
      const before = await reqJson('/api/v1/admin/metrics', {
        headers: { cookie: admin },
      })
      expect(before.status).toBe(200)
      const b = before.body as Record<string, unknown>
      // Traffic lewat handler (dicatat plugin secara sinkron — bukan via
      // onAfterResponse yang asinkron): 2x health + 1x summary + 1x beasiswa.
      await reqJson('/api/v1/health')
      await reqJson('/api/v1/health')
      await reqJson('/api/v1/status/summary')
      await reqJson('/api/v1/beasiswa', { headers: { cookie: admin } })
      const after = await reqJson('/api/v1/admin/metrics', {
        headers: { cookie: admin },
      })
      expect(after.status).toBe(200)
      const snap = after.body as Record<string, unknown>
      // requests_5m naik (traffic + request metrics "before" itu sendiri,
      // yang tercatat setelah handler-nya mengembalikan snapshot).
      expect(snap.requests_5m as number).toBeGreaterThan(b.requests_5m as number)
      expect((snap.status_counts as Record<string, number>)['200']).toBeGreaterThan(0)
      // p95 per route terisi (bukan array kosong).
      const slowest = snap.slowest_routes_p95_ms as Array<Record<string, unknown>>
      expect(slowest.length).toBeGreaterThan(0)
      expect(typeof slowest[0]!.p95_ms).toBe('number')
      // db_pool + disk_free disegarkan saat dibaca (bukan nol/null).
      const pool = snap.db_pool as Record<string, unknown>
      expect(pool.max).toBe(5)
      expect(pool.total as number).toBeGreaterThanOrEqual(1)
      expect(typeof snap.disk_free_pct).toBe('number')
      expect(snap.disk_free_pct as number).toBeGreaterThan(0)
      expect(snap.disk_free_pct as number).toBeLessThanOrEqual(100)
    },
  )
})
