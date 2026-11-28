// SuperPNJ — app.test.ts — test route emas via app.handle (tanpa buka port).
// Dijalankan: `bun --filter backend test` (env dummy diisi script `test`).
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha.
import { describe, expect, test } from 'bun:test'
import { app } from './app'

describe('route emas (E-01)', () => {
  test('GET /api/v1/health -> 200 { ok: true }', async () => {
    const res = await app.handle(new Request('http://localhost/api/v1/health'))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { ok: boolean }
    expect(body.ok).toBe(true)
  })

  test('route tidak dikenal -> 404 bentuk OpenAPI §1.4 + request_id top-level', async () => {
    const res = await app.handle(new Request('http://localhost/api/v1/tidak-ada'))
    expect(res.status).toBe(404)
    // request_id adalah SAUDARA `error` (observabilitas §2.3.2), BUKAN di
    // dalam `error` — rekonsiliasi 25 Nov 2026.
    const body = (await res.json()) as { error: { code: string }; request_id: string }
    expect(body.error.code).toBe('NOT_FOUND')
    expect(body.request_id).toMatch(/^req_/)
    expect(res.headers.get('x-request-id')).toBe(body.request_id)
  })

  test('GET /api/v1/health/ready -> 503 bila DB tidak terjangkau (env test)', async () => {
    // Di env test, DATABASE_URL dummy -> pingDb gagal -> readiness 503.
    // Di VPS (DB jalan), endpoint yang sama harus 200.
    // Putaran 15 — isolasi jendela limiter readiness: IP test sendiri
    // (TEST-NET-3) supaya tidak berbagi jendela `ready:unknown` dengan
    // banjir round10 (tanpa ini, tes ini bisa 429 — cacat yang sama
    // seperti kontrol default-deny di CI 46095558937).
    const res = await app.handle(
      new Request('http://localhost/api/v1/health/ready', {
        headers: { 'x-real-ip': '203.0.113.97' },
      }),
    )
    expect([200, 503]).toContain(res.status)
  })

  test('GET /api/v1/status tanpa key -> 404 (jangan bocorkan keberadaan)', async () => {
    const res = await app.handle(new Request('http://localhost/api/v1/status'))
    expect(res.status).toBe(404)
  })

  test('POST /api/v1/admin/seed/reset tanpa key -> 404 (SEC-09)', async () => {
    const res = await app.handle(
      new Request('http://localhost/api/v1/admin/seed/reset', { method: 'POST' }),
    )
    expect(res.status).toBe(404)
  })
})
