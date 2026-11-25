// SuperPNJ — health.test.ts — test plugin health via app.handle (tanpa buka
// port, tanpa DB/MinIO nyata — dependensi di-mock lewat createHealthPlugin).
// Dijalankan: `bun test src/health.test.ts` (tidak butuh env — default lazy
// tidak pernah dipanggil karena semua cek di-mock).
import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'
import { createHealthPlugin, type HealthDeps } from './health'

const allOk: HealthDeps = {
  pingDb: async () => true,
  pingMinio: async () => true,
  checkDisk: () => ({ ok: true, freeMB: 12345, freePct: 42.5 }),
}

const buildApp = (deps: HealthDeps) => new Elysia().use(createHealthPlugin(deps))

const getJson = async (app: ReturnType<typeof buildApp>, path: string) => {
  const res = await app.handle(new Request(`http://localhost${path}`))
  return { res, body: (await res.json()) as Record<string, unknown> }
}

describe('GET /api/v1/health — liveness publik', () => {
  test('200 { ok: true } MESKI DB down (liveness tanpa cek DB)', async () => {
    const app = buildApp({
      pingDb: async () => {
        throw new Error('DB down — liveness tidak boleh peduli')
      },
      pingMinio: async () => false,
      checkDisk: () => ({ ok: false, freeMB: 0, freePct: 0 }),
    })
    const { res, body } = await getJson(app, '/api/v1/health')
    expect(res.status).toBe(200)
    expect(body.ok).toBe(true)
    expect(typeof body.uptimeSec).toBe('number')
  })

  test('liveness < 50 ms', async () => {
    const app = buildApp(allOk)
    const t0 = performance.now()
    const res = await app.handle(new Request('http://localhost/api/v1/health'))
    const ms = performance.now() - t0
    expect(res.status).toBe(200)
    expect(ms).toBeLessThan(50)
  })
})

describe('GET /api/v1/health/ready — readiness dengan checks per komponen', () => {
  test('200 + checks semua ok bila DB + MinIO + disk sehat', async () => {
    const { res, body } = await getJson(buildApp(allOk), '/api/v1/health/ready')
    expect(res.status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.checks).toEqual({ db: 'ok', minio: 'ok', disk: 'ok' })
    expect(body.disk).toEqual({ freeMB: 12345, freePct: 42.5 })
  })

  test('503 + checks.db down bila DB gagal', async () => {
    const { res, body } = await getJson(
      buildApp({ ...allOk, pingDb: async () => false }),
      '/api/v1/health/ready',
    )
    expect(res.status).toBe(503)
    expect(body.ok).toBe(false)
    expect(body.checks).toEqual({ db: 'down', minio: 'ok', disk: 'ok' })
  })

  test('503 + checks.minio down bila MinIO gagal (bukan 200 diam-diam)', async () => {
    const { res, body } = await getJson(
      buildApp({ ...allOk, pingMinio: async () => false }),
      '/api/v1/health/ready',
    )
    expect(res.status).toBe(503)
    expect(body.checks).toEqual({ db: 'ok', minio: 'down', disk: 'ok' })
  })

  test('503 + checks.disk down bila disk penuh', async () => {
    const { res, body } = await getJson(
      buildApp({ ...allOk, checkDisk: () => ({ ok: false, freeMB: 120, freePct: 4.2 }) }),
      '/api/v1/health/ready',
    )
    expect(res.status).toBe(503)
    expect(body.checks).toEqual({ db: 'ok', minio: 'ok', disk: 'down' })
    expect(body.disk).toEqual({ freeMB: 120, freePct: 4.2 })
  })

  test('cek yang throw / hang tetap 503 (bukan hang) — readiness < 500 ms', async () => {
    const app = buildApp({
      pingDb: () => new Promise<boolean>(() => {}), // hang selamanya
      pingMinio: async () => {
        throw new Error('MinIO timeout')
      },
      checkDisk: () => ({ ok: true, freeMB: 9999, freePct: 50 }),
    })
    const t0 = performance.now()
    const res = await app.handle(new Request('http://localhost/api/v1/health/ready'))
    const ms = performance.now() - t0
    expect(res.status).toBe(503)
    expect(ms).toBeLessThan(500)
    const body = (await res.json()) as { checks: unknown }
    expect(body.checks).toEqual({ db: 'down', minio: 'down', disk: 'ok' })
  })
})

describe('GET /api/v1/status/summary — publik minimal', () => {
  test('200, hanya ok + uptimeSec — tanpa detail internal', async () => {
    const { res, body } = await getJson(buildApp(allOk), '/api/v1/status/summary')
    expect(res.status).toBe(200)
    expect(body.ok).toBe(true)
    expect(typeof body.uptimeSec).toBe('number')
    expect(Object.keys(body).sort()).toEqual(['ok', 'uptimeSec'])
  })
})
