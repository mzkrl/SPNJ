// SuperPNJ — Putaran 14 Fase 2 — test perbaikan backend.
// Cakupan:
// - RENDAH-1: GET /api/v1/status disembunyikan dari OpenAPI (hide: true)
//   — tidak ada lagi di /openapi/json; perilakunya tetap (404 tanpa key).
// - RENDAH-2: requestContext membaca status dari kotak ElysiaStatus
//   (return status(404/403, ...) dari beforeHandle/handler) — metrik +
//   log JSON mencatat 404/403, bukan 200. Harness standalone (plugin +
//   Logger penangkap + MetricsStore segar) + probe app penuh (seed-reset
//   tanpa key -> respons 404 DAN status_counts 404 naik).
// - Regression test fix CORS putaran 14 (cff0024): preflight OPTIONS ke
//   path /api/v1/* dengan Access-Control-Request-Headers berisi
//   idempotency-key mengembalikan access-control-allow-headers yang memuat
//   Idempotency-Key (B05 peminjaman + E06 registrasi event).
//
// Route test via app.handle — tanpa buka port. Bun test.
import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'
import { app } from '../app'
import {
  Logger,
  metricsStore,
  observabilityPlugin,
} from '../core/logger'
import { MetricsStore } from '../core/metrics'

const BASE = 'http://localhost'
const ORIGIN = Bun.env.APP_ORIGIN ?? 'http://localhost:5173'

// --- Harness standalone (plugin + auth tidak dipakai; hanya observabilitas) --

function buildStatusHarness() {
  const lines: string[] = []
  const log = new Logger({ level: 'info', write: (l) => lines.push(l) })
  const store = new MetricsStore()
  const harness = new Elysia()
    .use(observabilityPlugin({ log, metricsStore: store }))
    // Bentuk seed-reset: beforeHandle mengembalikan status(404, ...).
    .post(
      '/deny-404',
      { beforeHandle: ({ status }) => status(404, { error: { code: 'NOT_FOUND' } }) },
      () => ({ ok: true }),
    )
    // Bentuk guard: handler mengembalikan status(403, ...).
    .get('/deny-403', ({ status }) => status(403, { error: { code: 'FORBIDDEN' } }))
    // Kontrol: objek polos -> 200; Response mentah -> 429 (temuan N3).
    .get('/ok', () => ({ ok: true }))
    .get('/raw-429', () => new Response('terlalu banyak', { status: 429 }))
  const parsed = () => lines.map((l) => JSON.parse(l) as Record<string, unknown>)
  const lineFor = (route: string) => parsed().find((l) => l.route === route)
  return { harness, parsed, lineFor, store }
}

describe('putaran 14 RENDAH-2 — requestContext: status() ElysiaStatus tercatat benar [harness]', () => {
  test('beforeHandle status(404) + handler status(403) -> metrik + log 404/403, bukan 200', async () => {
    const { harness, lineFor, store } = buildStatusHarness()
    const r404 = await harness.handle(new Request(`${BASE}/deny-404`, { method: 'POST' }))
    expect(r404.status).toBe(404)
    const r403 = await harness.handle(new Request(`${BASE}/deny-403`))
    expect(r403.status).toBe(403)
    const r200 = await harness.handle(new Request(`${BASE}/ok`))
    expect(r200.status).toBe(200)
    const r429 = await harness.handle(new Request(`${BASE}/raw-429`))
    expect(r429.status).toBe(429)

    // Baris log JSON (onAfterHandle plugin) membawa status yang benar.
    expect(lineFor('/deny-404')?.status).toBe(404)
    expect(lineFor('/deny-403')?.status).toBe(403)
    expect(lineFor('/ok')?.status).toBe(200)
    expect(lineFor('/raw-429')?.status).toBe(429)

    // MetricsStore: tepat satu per status — 404/403 TIDAK bocor ke 200.
    const counts = store.snapshot().status_counts
    expect(counts['404']).toBe(1)
    expect(counts['403']).toBe(1)
    expect(counts['200']).toBe(1)
    expect(counts['429']).toBe(1)
  })
})

describe('putaran 14 RENDAH-2 — seed-reset tanpa key [app penuh]', () => {
  test('respons 404 DAN status_counts 404 naik (bukan 200)', async () => {
    const before = metricsStore.getStatusCounts()
    const before404 = before['404'] ?? 0
    const res = await app.handle(
      new Request(`${BASE}/api/v1/admin/seed/reset`, { method: 'POST' }),
    )
    expect(res.status).toBe(404)
    const after = metricsStore.getStatusCounts()
    expect((after['404'] ?? 0) - before404).toBeGreaterThanOrEqual(1)
  })
})

describe('putaran 14 RENDAH-1 — /api/v1/status disembunyikan dari OpenAPI [app penuh]', () => {
  test('/openapi/json: /api/v1/status TIDAK ADA; /api/v1/status/summary tetap ada; seed-reset tetap tidak ada', async () => {
    const res = await app.handle(new Request(`${BASE}/openapi/json`))
    expect(res.status).toBe(200)
    const spec = (await res.json()) as { paths?: Record<string, unknown> }
    expect(spec.paths?.['/api/v1/status']).toBeUndefined()
    expect(spec.paths?.['/api/v1/status/summary']).toBeDefined()
    expect(spec.paths?.['/api/v1/admin/seed/reset']).toBeUndefined()
  })

  test('perilaku /api/v1/status tetap: tanpa key -> 404', async () => {
    const res = await app.handle(new Request(`${BASE}/api/v1/status`))
    expect(res.status).toBe(404)
  })
})

describe('putaran 14 — regression CORS preflight Idempotency-Key (cff0024) [app penuh]', () => {
  test('OPTIONS /api/v1/peminjaman + idempotency-key -> 204, allow-headers memuat Idempotency-Key', async () => {
    const res = await app.handle(
      new Request(`${BASE}/api/v1/peminjaman`, {
        method: 'OPTIONS',
        headers: {
          origin: ORIGIN,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type, idempotency-key',
        },
      }),
    )
    expect(res.status).toBe(204)
    const allow = res.headers.get('access-control-allow-headers') ?? ''
    expect(allow.toLowerCase()).toContain('idempotency-key')
    expect(allow.toLowerCase()).toContain('content-type')
  })

  test('OPTIONS /api/v1/events/x/registrasi + idempotency-key (E06) -> 204, allow-headers memuat Idempotency-Key', async () => {
    const res = await app.handle(
      new Request(`${BASE}/api/v1/events/x/registrasi`, {
        method: 'OPTIONS',
        headers: {
          origin: ORIGIN,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type, idempotency-key',
        },
      }),
    )
    expect(res.status).toBe(204)
    const allow = res.headers.get('access-control-allow-headers') ?? ''
    expect(allow.toLowerCase()).toContain('idempotency-key')
  })
})

// Putaran 16 (hunter CORS) — dua celah sejenis bug B05 kemarin:
// - Expose-Headers: tanpa `Access-Control-Expose-Headers`, browser tidak
//   bisa membaca `Retry-After` (hitung mundur rate-limit Login.tsx) dan
//   `X-Request-Id` (Kode laporan) — keduanya selalu null di
//   `res.headers.get()` walau server mengirimnya.
// - PUT laten: `api.put` terdefinisi di frontend (client.ts) dengan zero
//   caller; tanpa PUT di allow-methods, pemakaian pertamanya gagal
//   preflight di browser.
describe('putaran 16 — regression CORS Expose-Headers + PUT [app penuh]', () => {
  test('GET /api/v1/health (Origin allowlist) -> expose-headers memuat X-Request-Id, Retry-After', async () => {
    const res = await app.handle(new Request(`${BASE}/api/v1/health`, { headers: { origin: ORIGIN } }))
    expect(res.status).toBe(200)
    const expose = res.headers.get('access-control-expose-headers') ?? ''
    expect(expose.toLowerCase()).toContain('x-request-id')
    expect(expose.toLowerCase()).toContain('retry-after')
    // Header-nya sendiri memang dikirim (bukan hanya diekspos).
    expect(res.headers.get('x-request-id')).toMatch(/^req_/)
  })

  test('401 pra-cek (tanpa cookie) juga membawa expose-headers — jalur new Response eksplisit', async () => {
    const res = await app.handle(
      new Request(`${BASE}/api/v1/laporan`, { headers: { origin: ORIGIN } }),
    )
    expect(res.status).toBe(401)
    const expose = res.headers.get('access-control-expose-headers') ?? ''
    expect(expose.toLowerCase()).toContain('x-request-id')
    expect(expose.toLowerCase()).toContain('retry-after')
  })

  test('OPTIONS + access-control-request-method PUT -> 204, allow-methods memuat PUT', async () => {
    const res = await app.handle(
      new Request(`${BASE}/api/v1/peminjaman`, {
        method: 'OPTIONS',
        headers: {
          origin: ORIGIN,
          'access-control-request-method': 'PUT',
          'access-control-request-headers': 'content-type',
        },
      }),
    )
    expect(res.status).toBe(204)
    const methods = res.headers.get('access-control-allow-methods') ?? ''
    expect(methods.toUpperCase()).toContain('PUT')
  })
})
