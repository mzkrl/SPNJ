// SuperPNJ — src/core/observability.test.ts — integrasi plugin Elysia 2:
// SATU middleware global (onRequest/onAfterHandle/onError) + endpoint
// POST /api/v1/telemetry/client-error. Dijalankan via app.handle (tanpa port).
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha.
import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'
import { DiscordNotifier } from './discord'
import { Logger, observabilityPlugin, resetClientErrorRateLimit, telemetryPlugin } from './logger'
import { MetricsStore } from './metrics'

function buildHarness() {
  const lines: string[] = []
  const log = new Logger({ level: 'info', write: (l) => lines.push(l) })
  const store = new MetricsStore()
  const discordCalls: Array<{ url: string; init: RequestInit }> = []
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    discordCalls.push({ url, init: init ?? {} })
    return new Response('ok', { status: 204 })
  }) as unknown as typeof fetch
  const notifier = new DiscordNotifier({ webhookUrl: 'https://discord.example/webhook', fetchImpl })
  const app = new Elysia()
    .use(observabilityPlugin({ log, metricsStore: store, notifier }))
    // onError aplikasi (meniru app.ts): membentuk respons OpenAPI §1.4.
    // Didaftarkan SEBELUM .use(telemetryPlugin) — seperti app.ts (onError
    // global sebelum modul): route plugin yang dipakai sesudah onError-lah
    // yang mendapat envelope ini untuk error derive/validasi (temuan
    // putaran 3 #1, lanjutan — probe P1/P3 vs P2/P4).
    .onError(({ error, set }) => {
      const status = (error as { status?: number })?.status ?? 500
      set.status = status
      return { error: { code: status === 500 ? 'INTERNAL_ERROR' : 'NOT_FOUND', message: 'Terjadi kesalahan' } }
    })
    // Route telemetry TANPA auth di harness ini (uji handler + rate limit
    // tanpa DB — sama seperti sebelum pemisahan plugin putaran 3).
    .use(telemetryPlugin({ log }))
    .get('/api/v1/peminjaman/:id/keputusan', ({ params }) => ({ ok: true, id: params.id }))
    .get('/api/v1/boom', () => {
      const err = new Error('Database mati') as Error & { status?: number }
      err.name = 'PgConnectionError'
      err.status = 500
      throw err
    })
  const parsed = () => lines.map((l) => JSON.parse(l) as Record<string, unknown>)
  return { app, lines, parsed, store, discordCalls, notifier }
}

describe('observabilityPlugin — middleware global', () => {
  test('satu request -> satu baris access log JSON valid + X-Request-Id diteruskan', async () => {
    const h = buildHarness()
    const res = await h.app.handle(
      new Request('http://localhost/api/v1/peminjaman/pmn_9x2k/keputusan', {
        headers: { 'x-request-id': 'req_klien123456' },
      }),
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('x-request-id')).toBe('req_klien123456')
    expect(h.lines).toHaveLength(1)
    const line = h.parsed()[0]!
    expect(line.level).toBe('info')
    expect(line.request_id).toBe('req_klien123456')
    expect(line.method).toBe('GET')
    expect(line.route).toBe('/api/v1/peminjaman/{id}/keputusan') // TEMPLATED, bukan path mentah
    expect(line.status).toBe(200)
    expect(typeof line.duration_ms).toBe('number')
    expect(line.module).toBe('facility')
    expect(line.ts).toMatch(/Z$/)
  })

  test('tanpa header -> backend membuat req_ baru dan mengembalikannya', async () => {
    const h = buildHarness()
    const res = await h.app.handle(new Request('http://localhost/api/v1/peminjaman/pmn_9x2k/keputusan'))
    const rid = res.headers.get('x-request-id')
    expect(rid).toMatch(/^req_[0-9a-f]{12}$/)
    expect(h.parsed()[0]!.request_id).toBe(rid)
  })

  test('error 500 -> baris error + metrik + ring buffer + SATU alert Discord (dedup)', async () => {
    const h = buildHarness()
    const res1 = await h.app.handle(new Request('http://localhost/api/v1/boom'))
    expect(res1.status).toBe(500)
    expect(res1.headers.get('x-request-id')).toMatch(/^req_/)
    const res2 = await h.app.handle(new Request('http://localhost/api/v1/boom'))
    expect(res2.status).toBe(500)

    const errorLines = h.parsed().filter((l) => l.level === 'error')
    expect(errorLines).toHaveLength(2)
    expect(errorLines[0]!.status).toBe(500)
    expect(errorLines[0]!.error_code).toBe('INTERNAL_ERROR')
    expect(errorLines[0]!.error_name).toBe('PgConnectionError')
    expect(typeof errorLines[0]!.stack).toBe('string')
    expect(errorLines[0]!.route).toBe('/api/v1/boom')

    const snap = h.store.snapshot()
    expect(snap.errors_5m).toBe(2)
    expect(snap.requests_5m).toBe(2)
    expect(snap.recent_errors).toHaveLength(2)

    // Dua error identik (path+errName sama, < 60 dtk) -> hanya 1 alert Discord.
    expect(h.discordCalls).toHaveLength(1)
    const body = JSON.parse(h.discordCalls[0]!.init.body as string) as { content: string }
    expect(body.content).toContain('/api/v1/boom')
    expect(body.content).toContain('PgConnectionError')
  })
})

describe('POST /api/v1/telemetry/client-error (§2.1.5)', () => {
  test('payload valid -> 202 + baris log module frontend; isi form dibuang', async () => {
    resetClientErrorRateLimit()
    const h = buildHarness()
    const res = await h.app.handle(
      new Request('http://localhost/api/v1/telemetry/client-error', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-real-ip': '10.0.0.1' },
        body: JSON.stringify({
          request_id: 'req_frontend01',
          route: '/peminjaman/baru',
          message: 'Failed to fetch',
          stack: 'Error: Failed to fetch\n at x',
          password: 'jangan-ikut', // isi form -> dibuang, tidak masuk log
          nim: '12345678',
        }),
      }),
    )
    expect(res.status).toBe(202)
    const body = (await res.json()) as { ok: boolean; request_id: string }
    expect(body.ok).toBe(true)
    expect(body.request_id).toBe('req_frontend01')
    const frontendLines = h.parsed().filter((l) => l.module === 'frontend')
    expect(frontendLines).toHaveLength(1)
    expect(frontendLines[0]!.level).toBe('warn')
    expect(h.lines.join('\n')).not.toContain('jangan-ikut')
    expect(h.lines.join('\n')).not.toContain('12345678')
  })

  test('tanpa message -> 422; laporan ke-11 dari IP yang sama dalam 1 menit -> 429', async () => {
    resetClientErrorRateLimit()
    const h = buildHarness()
    const post = (ip: string, body: unknown) =>
      h.app.handle(
        new Request('http://localhost/api/v1/telemetry/client-error', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-real-ip': ip },
          body: JSON.stringify(body),
        }),
      )
    const bad = await post('10.0.0.2', { route: '/x' })
    expect(bad.status).toBe(422)
    for (let i = 0; i < 10; i++) {
      expect((await post('10.0.0.3', { message: `error ${i}` })).status).toBe(202)
    }
    const limited = await post('10.0.0.3', { message: 'error ke-11' })
    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toBe('60')
  })
})
