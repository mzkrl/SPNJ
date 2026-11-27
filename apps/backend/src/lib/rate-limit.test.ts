// SuperPNJ — lib/rate-limit.test.ts — test rate limiting login per-IP.
// Dijalankan: `bun test src/lib/rate-limit.test.ts` (dari apps/backend).
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha.
//
// PUTARAN 5: fungsi DB lockout (verifyLogin/checkLoginLock/
// recordLoginFailure/clearLoginFailures/checkWindowLimit/
// checkSensitiveLimit + tabel login_throttle) DIHAPUS dari lib/rate-limit.ts
// — NOL caller produksi; satu-satunya sumber kebenaran lockout adalah
// pgStore di core/auth/session.ts (diuji di core/auth/auth.test.ts,
// termasuk kasus kunci-kedaluwarsa). Test mock-SQL untuk fungsi-fungsi itu
// ikut dihapus. Yang tersisa di sini: getClientIp, rateLimitedResponse,
// dan plugin elysia-rate-limit@5.1.2 (asli, in-memory).

import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'
import {
  createLoginIpLimiter,
  getClientIp,
  rateLimitedResponse,
} from './rate-limit'

// ---------------------------------------------------------------------------
// rateLimitedResponse + getClientIp
// ---------------------------------------------------------------------------

describe('rateLimitedResponse', () => {
  test('dengan requestId: request_id top-level', async () => {
    const res = rateLimitedResponse(60, 'req_rl1')
    expect(res.status).toBe(429)
    expect(res.headers.get('retry-after')).toBe('60')
    const body = (await res.json()) as { error?: { code?: string }; request_id?: string }
    expect(body.error?.code).toBe('RATE_LIMITED')
    expect(body.request_id).toBe('req_rl1')
    expect(body.error).not.toHaveProperty('request_id')
  })

  test('tanpa requestId: tetap 429, tanpa request_id', async () => {
    const res = rateLimitedResponse(30)
    expect(res.status).toBe(429)
    const body = (await res.json()) as { request_id?: string }
    expect(body.request_id).toBeUndefined()
  })
})

describe('getClientIp', () => {
  test('CF-Connecting-IP > X-Real-IP > X-Forwarded-For pertama > unknown', () => {
    const req = (headers: Record<string, string>) =>
      new Request('http://localhost/x', { headers })
    expect(getClientIp(req({ 'cf-connecting-ip': '203.0.113.7', 'x-real-ip': '10.0.0.1' }))).toBe('203.0.113.7')
    expect(getClientIp(req({ 'x-real-ip': '10.0.0.1', 'x-forwarded-for': '198.51.100.9, 10.0.0.1' }))).toBe('10.0.0.1')
    expect(getClientIp(req({ 'x-forwarded-for': '198.51.100.9, 10.0.0.1' }))).toBe('198.51.100.9')
    expect(getClientIp(req({}))).toBe('unknown')
  })
})

// ---------------------------------------------------------------------------
// Plugin elysia-rate-limit@5.1.2 — spike S-4 (plugin ASLI, bukan mock)
// ---------------------------------------------------------------------------

describe('elysia-rate-limit@5.1.2 — plugin login per-IP (asli, in-memory)', () => {
  const loginApp = new Elysia()
    .use(createLoginIpLimiter({ max: 5, durationMs: 60_000 }))
    .post('/auth/login', () => ({ ok: true }))

  const post = (ip: string) =>
    loginApp.handle(
      new Request('http://localhost/auth/login', {
        method: 'POST',
        headers: { 'cf-connecting-ip': ip, 'content-type': 'application/json' },
        body: '{}',
      }),
    )

  test('5 request lolos, ke-6 -> 429 + Retry-After + body RATE_LIMITED', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await post('203.0.113.7')).status).toBe(200)
    }
    const blocked = await post('203.0.113.7')
    expect(blocked.status).toBe(429)
    expect(blocked.headers.get('retry-after')).not.toBeNull()
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)
    const body = (await blocked.json()) as { error: { code: string } }
    expect(body.error.code).toBe('RATE_LIMITED')
  })

  test('IP berbeda tidak berbagi limit (generator custom — bukan IP proxy)', async () => {
    // IP 203.0.113.7 sudah habis di test sebelumnya; IP lain tetap lolos.
    expect((await post('198.51.100.9')).status).toBe(200)
  })
})
