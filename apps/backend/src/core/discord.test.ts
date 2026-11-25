// SuperPNJ — src/core/discord.test.ts — alert Discord webhook (OBS-03).
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha. fetch di-mock.
import { describe, expect, test } from 'bun:test'
import { DiscordNotifier } from './discord'

function mockFetch() {
  const calls: Array<{ url: string; init: RequestInit }> = []
  let signalSeen: AbortSignal | null | undefined
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init: init ?? {} })
    signalSeen = init?.signal as AbortSignal | null | undefined
    return new Response('ok', { status: 204 })
  }) as unknown as typeof fetch
  return { calls, impl, get signalSeen() { return signalSeen } }
}

describe('discord — fire-and-forget + dedup 60 detik', () => {
  test('tanpa webhook URL -> tidak ada fetch (diam saja, bukan error)', async () => {
    const { calls, impl } = mockFetch()
    const n = new DiscordNotifier({ webhookUrl: '', fetchImpl: impl })
    const r = await n.notifyServerError({
      route: '/api/v1/peminjaman', method: 'POST', status: 500,
      errorName: 'Error', errorCode: 'INTERNAL_ERROR', requestId: 'req_abc',
    })
    expect(r).toEqual({ sent: false, reason: 'no-webhook' })
    expect(calls).toHaveLength(0)
  })

  test('status < 500 TIDAK mengirim alert', async () => {
    const { calls, impl } = mockFetch()
    const n = new DiscordNotifier({ webhookUrl: 'https://discord.example/webhook', fetchImpl: impl })
    const r = await n.notifyServerError({
      route: '/api/v1/x', method: 'GET', status: 404,
      errorName: 'NotFoundError', errorCode: 'NOT_FOUND', requestId: 'req_abc',
    })
    expect(r.reason).toBe('not-5xx')
    expect(calls).toHaveLength(0)
  })

  test('status 500 mengirim sekali; yang kedua (path+errName sama, < 60 dtk) di-dedup', async () => {
    const m = mockFetch()
    let now = 1_000_000
    const n = new DiscordNotifier({
      webhookUrl: 'https://discord.example/webhook',
      fetchImpl: m.impl,
      now: () => now,
    })
    const alert = {
      route: '/api/v1/peminjaman', method: 'POST', status: 500,
      errorName: 'PgConnectionError', errorCode: 'INTERNAL_ERROR', requestId: 'req_1',
    }
    expect((await n.notifyServerError(alert)).sent).toBe(true)
    expect((await n.notifyServerError({ ...alert, requestId: 'req_2' })).reason).toBe('deduped')
    expect(m.calls).toHaveLength(1)
    // Setelah 60 detik: boleh kirim lagi.
    now += 61_000
    expect((await n.notifyServerError({ ...alert, requestId: 'req_3' })).sent).toBe(true)
    expect(m.calls).toHaveLength(2)
    // Error BERBEDA di path yang sama: kunci dedup berbeda -> terkirim.
    expect((await n.notifyServerError({ ...alert, errorName: 'ErrorLain', requestId: 'req_4' })).sent).toBe(true)
    expect(m.calls).toHaveLength(3)
  })

  test('isi alert berisi route + kode + request_id, TANPA data sensitif', async () => {
    const m = mockFetch()
    const n = new DiscordNotifier({ webhookUrl: 'https://discord.example/webhook', fetchImpl: m.impl })
    await n.notifyServerError({
      route: '/api/v1/peminjaman/{id}/keputusan', method: 'POST', status: 500,
      errorName: 'PgConnectionError', errorCode: 'INTERNAL_ERROR', requestId: 'req_9f3c2a',
    })
    const body = JSON.parse(m.calls[0]!.init.body as string) as { content: string }
    expect(body.content).toContain('/api/v1/peminjaman/{id}/keputusan')
    expect(body.content).toContain('INTERNAL_ERROR')
    expect(body.content).toContain('req_9f3c2a')
    expect(body.content).not.toMatch(/password|Authorization|nim/i)
  })

  test('fetch memakai AbortSignal.timeout(2000) dan kegagalan fetch TIDAK reject', async () => {
    const m = mockFetch()
    const n = new DiscordNotifier({ webhookUrl: 'https://discord.example/webhook', fetchImpl: m.impl })
    await n.notifyHealthDown({ component: 'db' })
    expect(m.signalSeen).toBeInstanceOf(AbortSignal)
    expect(m.calls[0]!.init.method).toBe('POST')

    const failing = (async () => {
      throw new Error('jaringan mati')
    }) as unknown as typeof fetch
    const n2 = new DiscordNotifier({ webhookUrl: 'https://discord.example/webhook', fetchImpl: failing })
    const r = await n2.notifyHealthDown({ component: 'minio' })
    expect(r).toEqual({ sent: false, reason: 'failed' }) // tidak throw
  })

  test('AL-1 error rate + AL-2 health down terkirim dengan isi yang benar', async () => {
    const m = mockFetch()
    const n = new DiscordNotifier({ webhookUrl: 'https://discord.example/webhook', fetchImpl: m.impl })
    await n.notifyErrorRate({ errorRatePct: 8, errors5m: 12, requests5m: 150, topRoute: 'POST /api/v1/peminjaman', lastRequestId: 'req_9f3c2a' })
    await n.notifyHealthDown({ component: 'minio', detail: 'gagal 3x berturut-turut' })
    expect(m.calls).toHaveLength(2)
    const c1 = JSON.parse(m.calls[0]!.init.body as string).content as string
    const c2 = JSON.parse(m.calls[1]!.init.body as string).content as string
    expect(c1).toContain('8%')
    expect(c1).toContain('POST /api/v1/peminjaman')
    expect(c2).toContain('minio')
  })
})
