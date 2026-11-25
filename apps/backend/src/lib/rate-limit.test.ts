// SuperPNJ — lib/rate-limit.test.ts — test rate limiting login + lockout.
// Dijalankan: `bun test src/lib/rate-limit.test.ts` (dari apps/backend).
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha.
//
// STATUS DB: TIDAK ADA Postgres lokal di VM ini (port 5432 ECONNREFUSED,
// tanpa psql) — jadi semua test memakai MockSql di bawah, yang meniru
// perilaku postgres.js (template tag + sql.reserve() + advisory lock) dan
// SEMANTIK SQL yang sama dengan yang ditulis di rate-limit.ts (upsert
// CASE yang sama, dievaluasi di JS). Ini menguji logika + pola reserve() /
// advisory lock, BUKAN sintaks SQL itu sendiri — sintaks SQL WAJIB diuji
// ulang terhadap Postgres asli di VPS (Sprint 0, S-4) sebelum dipakai demo:
// jalankan migrasi 003 lalu `bun test` dengan DATABASE_URL VPS.
// Yang TIDAK di-mock: elysia-rate-limit@5.1.2 (plugin asli, test HTTP
// di bawah) dan Bun.password (bcrypt asli).

import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'
import {
  LOCK_MINUTES,
  MAX_LOGIN_ATTEMPTS,
  checkLoginLock,
  checkSensitiveLimit,
  checkWindowLimit,
  clearLoginFailures,
  createLoginIpLimiter,
  genericLoginFailure,
  getClientIp,
  ipIdentifier,
  loginIdentifier,
  rateLimitedResponse,
  recordLoginFailure,
  verifyLogin,
  windowIdentifier,
  type SqlClient,
} from './rate-limit'

// ---------------------------------------------------------------------------
// MockSql — meniru postgres.js + semantik SQL login_throttle.
// ---------------------------------------------------------------------------

interface MockRow {
  attempts: number
  lockedUntilMs: number | null
  updatedAtMs: number
}

interface LockEvent {
  ev: 'acquire' | 'release'
  key: string
  t: number
}

function createMockSql() {
  const store = new Map<string, MockRow>()
  const events: LockEvent[] = []
  const chains = new Map<string, Promise<void>>()

  async function acquire(key: string): Promise<() => void> {
    let release!: () => void
    const p = new Promise<void>((resolve) => {
      release = resolve
    })
    const prev = chains.get(key) ?? Promise.resolve()
    chains.set(key, prev.then(() => p))
    await prev
    events.push({ ev: 'acquire', key, t: Date.now() })
    return () => {
      events.push({ ev: 'release', key, t: Date.now() })
      release()
    }
  }

  type Held = Map<string, () => void>

  async function dispatch(
    held: Held,
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<Array<Record<string, unknown>>> {
    const text = strings.join('\x00')
    const now = Date.now()

    // PENTING: cek 'unlock' DULU — 'pg_advisory_unlock' mengandung 'lock'.
    if (text.includes('pg_advisory_unlock')) {
      const key = String(values[0])
      const rel = held.get(key)
      if (rel) {
        rel()
        held.delete(key)
      }
      return []
    }
    if (text.includes('pg_advisory_lock')) {
      const key = String(values[0])
      const rel = await acquire(key)
      held.set(key, rel)
      return []
    }
    if (text.includes('FROM login_throttle')) {
      const id = String(values[0])
      const row = store.get(id)
      if (row?.lockedUntilMs != null && row.lockedUntilMs > now) {
        return [{ retry_after: Math.ceil((row.lockedUntilMs - now) / 1000) }]
      }
      return []
    }
    // Interval ('15 minutes' / '60 seconds') ada di VALUES, bukan di teks SQL.
    const hasMinutes = values.some((v) => typeof v === 'string' && v.endsWith('minutes'))
    const hasSeconds = values.some((v) => typeof v === 'string' && v.endsWith('seconds'))
    if (text.includes('INSERT INTO login_throttle') && hasMinutes) {
      // recordLoginFailure — values: [identifier, max, '15 minutes']
      const id = String(values[0])
      const max = values[1] as number
      const lockMin = Number.parseInt(String(values[2]), 10)
      const row = store.get(id) ?? { attempts: 0, lockedUntilMs: null as number | null, updatedAtMs: now }
      let attempts: number
      let locked: number | null
      if (row.lockedUntilMs != null && row.lockedUntilMs > now) {
        attempts = row.attempts
        locked = row.lockedUntilMs
      } else if (row.lockedUntilMs != null) {
        attempts = 1
        locked = null
      } else {
        attempts = row.attempts + 1
        locked = attempts >= max ? now + lockMin * 60_000 : null
      }
      store.set(id, { attempts, lockedUntilMs: locked, updatedAtMs: now })
      return [
        {
          attempts,
          locked_until: locked == null ? null : new Date(locked),
          retry_after: locked == null ? null : Math.ceil((locked - now) / 1000),
        },
      ]
    }
    if (text.includes('UPDATE login_throttle') && text.includes('attempts = 0')) {
      const id = String(values[0])
      const row = store.get(id)
      if (row) store.set(id, { attempts: 0, lockedUntilMs: null, updatedAtMs: now })
      return []
    }
    if (text.includes('INSERT INTO login_throttle') && hasSeconds) {
      // checkWindowLimit — values: [id, ws, ws, ws, max, ws]
      const id = String(values[0])
      const windowSec = Number.parseInt(String(values[1]), 10)
      const max = values.find((v) => typeof v === 'number') as number
      const row = store.get(id)
      let attempts: number
      let locked: number | null
      let updatedAt: number
      if (!row || row.updatedAtMs < now - windowSec * 1000) {
        attempts = 1
        locked = null
        updatedAt = now
      } else if (row.attempts + 1 > max) {
        attempts = row.attempts + 1
        locked = row.updatedAtMs + windowSec * 1000
        updatedAt = row.updatedAtMs
      } else {
        attempts = row.attempts + 1
        locked = row.lockedUntilMs
        updatedAt = row.updatedAtMs
      }
      store.set(id, { attempts, lockedUntilMs: locked, updatedAtMs: updatedAt })
      return [
        {
          attempts,
          locked_until: locked == null ? null : new Date(locked),
          retry_after: locked == null ? null : Math.ceil((locked - now) / 1000),
        },
      ]
    }
    throw new Error(`mock SQL: query tak dikenal: ${strings.join('?')}`)
  }

  const sqlFn = Object.assign(
    async (strings: TemplateStringsArray, ...values: unknown[]) =>
      dispatch(new Map(), strings, ...values),
    {
      reserve: async () => {
        const held: Held = new Map()
        const conn = Object.assign(
          async (strings: TemplateStringsArray, ...values: unknown[]) =>
            dispatch(held, strings, ...values),
          {
            release: () => {
              // Lepas semua lock yang masih dipegang koneksi ini.
              for (const [key, rel] of [...held]) {
                rel()
                held.delete(key)
              }
            },
          },
        )
        return conn
      },
    },
  )
  return { sql: sqlFn as unknown as SqlClient, store, events }
}

const ID = loginIdentifier('Mahasiswa@Demo.SuperPNJ.id') // -> acct:mahasiswa@demo.superpnj.id

async function storedHash(): Promise<string> {
  // cost 4 di test (cepat); produksi memakai cost 10 (panduan §2c).
  return Bun.password.hash('benar-123', { algorithm: 'bcrypt', cost: 4 })
}

// ---------------------------------------------------------------------------
// Lockout login (A-03)
// ---------------------------------------------------------------------------

describe('login_throttle — lockout 5 gagal -> 15 menit (mock Postgres)', () => {
  test('5 gagal berturut-turut -> kunci; percobaan ke-6 (password BENAR) tetap ditolak', async () => {
    const { sql, store } = createMockSql()
    const hash = await storedHash()
    const results = []
    for (let i = 0; i < 5; i++) {
      results.push(await verifyLogin({ sql, identifier: ID, password: 'salah', storedHash: hash }))
    }
    expect(results.slice(0, 4).every((r) => r.ok === false && r.locked === false)).toBe(true)
    expect(results[4]).toEqual({ ok: false, locked: true, retryAfterSec: expect.any(Number) })
    expect(results[4]?.retryAfterSec).toBeGreaterThan(0)
    expect(results[4]?.retryAfterSec).toBeLessThanOrEqual(LOCK_MINUTES * 60)

    // Password benar pun ditolak selama terkunci — dan tidak menambah hitungan.
    const sixth = await verifyLogin({ sql, identifier: ID, password: 'benar-123', storedHash: hash })
    expect(sixth.ok).toBe(false)
    expect(sixth.locked).toBe(true)
    expect(store.get(ID)?.attempts).toBe(MAX_LOGIN_ATTEMPTS)
  })

  test('terkunci -> 429 + header Retry-After (bentuk respons route)', async () => {
    const { sql } = createMockSql()
    const hash = await storedHash()
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i++) {
      await verifyLogin({ sql, identifier: ID, password: 'salah', storedHash: hash })
    }
    const check = await checkLoginLock(sql, ID)
    expect(check.locked).toBe(true)
    const res = rateLimitedResponse(check.retryAfterSec ?? LOCK_MINUTES * 60)
    expect(res.status).toBe(429)
    const retryAfter = Number(res.headers.get('retry-after'))
    expect(retryAfter).toBeGreaterThan(0)
    expect(retryAfter).toBeLessThanOrEqual(LOCK_MINUTES * 60)
    const body = (await res.json()) as { error: { code: string } }
    expect(body.error.code).toBe('RATE_LIMITED')
  })

  test('login berhasil reset hitungan ke 0; gagal berikutnya mulai dari 1', async () => {
    const { sql, store } = createMockSql()
    const hash = await storedHash()
    for (let i = 0; i < 3; i++) {
      await verifyLogin({ sql, identifier: ID, password: 'salah', storedHash: hash })
    }
    expect(store.get(ID)?.attempts).toBe(3)
    const ok = await verifyLogin({ sql, identifier: ID, password: 'benar-123', storedHash: hash })
    expect(ok).toEqual({ ok: true, locked: false })
    expect(store.get(ID)?.attempts).toBe(0)
    expect(store.get(ID)?.lockedUntilMs).toBeNull()
    await verifyLogin({ sql, identifier: ID, password: 'salah', storedHash: hash })
    expect(store.get(ID)?.attempts).toBe(1)
  })

  test('pesan login tetap generik 401 — email tidak ada vs password salah tidak dibedakan', async () => {
    const { sql, store } = createMockSql()
    const hash = await storedHash()
    // Email tidak terdaftar (storedHash null -> dummy hash) berperilaku sama.
    const unknown = await verifyLogin({ sql, identifier: loginIdentifier('tidak-ada@x.id'), password: 'apa-saja', storedHash: null })
    const wrong = await verifyLogin({ sql, identifier: ID, password: 'salah', storedHash: hash })
    expect(unknown).toEqual({ ok: false, locked: false, retryAfterSec: undefined })
    expect(wrong).toEqual({ ok: false, locked: false, retryAfterSec: undefined })
    expect(genericLoginFailure()).toEqual({
      error: { code: 'UNAUTHORIZED', message: 'Email atau password salah' },
    })
    // Email yang tidak ada pun ikut terkunci setelah 5 gagal.
    for (let i = 0; i < 4; i++) {
      await verifyLogin({ sql, identifier: loginIdentifier('tidak-ada@x.id'), password: 'apa-saja', storedHash: null })
    }
    expect(store.get(loginIdentifier('tidak-ada@x.id'))?.attempts).toBe(5)
  })

  test('kunci kedaluwarsa -> hitungan mulai lagi dari 1 (tidak langsung terkunci lagi)', async () => {
    const { sql, store } = createMockSql()
    const hash = await storedHash()
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i++) {
      await verifyLogin({ sql, identifier: ID, password: 'salah', storedHash: hash })
    }
    expect(store.get(ID)?.lockedUntilMs).not.toBeNull()
    // Majukan waktu: kunci sudah lewat.
    const row = store.get(ID)
    if (row) row.lockedUntilMs = Date.now() - 1000
    const next = await verifyLogin({ sql, identifier: ID, password: 'salah', storedHash: hash })
    expect(next).toEqual({ ok: false, locked: false, retryAfterSec: undefined })
    expect(store.get(ID)?.attempts).toBe(1)
    expect(store.get(ID)?.lockedUntilMs).toBeNull()
  })

  test('gagal saat terkunci TIDAK memperpanjang kunci', async () => {
    const { sql, store } = createMockSql()
    const hash = await storedHash()
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i++) {
      await verifyLogin({ sql, identifier: ID, password: 'salah', storedHash: hash })
    }
    const lockedUntil = store.get(ID)?.lockedUntilMs
    await recordLoginFailure(sql, ID)
    await recordLoginFailure(sql, ID)
    expect(store.get(ID)?.lockedUntilMs).toBe(lockedUntil)
    expect(store.get(ID)?.attempts).toBe(MAX_LOGIN_ATTEMPTS)
  })

  test('advisory lock serialisasi 10 percobaan paralel: hitungan mentok di 5', async () => {
    const { sql, store, events } = createMockSql()
    const hash = await storedHash()
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        verifyLogin({ sql, identifier: ID, password: 'salah', storedHash: hash }),
      ),
    )
    expect(store.get(ID)?.attempts).toBe(MAX_LOGIN_ATTEMPTS)
    expect(results.filter((r) => r.locked).length).toBe(6) // ke-5 mengunci, ke-6..10 melihat kunci
    expect(results.filter((r) => !r.locked).length).toBe(4)
    // Critical section tidak pernah tumpang tindih: acquire/release selang-seling.
    const keyEvents = events.filter((e) => e.key === ID)
    expect(keyEvents.length).toBe(20) // 10 acquire + 10 release
    for (let i = 0; i < keyEvents.length; i++) {
      expect(keyEvents[i]?.ev).toBe(i % 2 === 0 ? 'acquire' : 'release')
    }
  })

  test('clearLoginFailures tanpa baris tidak error', async () => {
    const { sql } = createMockSql()
    await clearLoginFailures(sql, loginIdentifier('belum-pernah@x.id'))
  })
})

// ---------------------------------------------------------------------------
// Rate limit jendela B-14 — mekanisme tabel yang sama
// ---------------------------------------------------------------------------

describe('login_throttle — rate limit jendela B-14 (mock Postgres)', () => {
  test('registrasi event: 10/menit per user — ke-11 diblokir + Retry-After', async () => {
    const { sql } = createMockSql()
    const id = windowIdentifier('eventRegister', 'user-1')
    let last: Awaited<ReturnType<typeof checkWindowLimit>> | undefined
    for (let i = 0; i < 10; i++) {
      last = await checkWindowLimit(sql, id, 10, 60)
      expect(last.blocked).toBe(false)
    }
    expect(last?.attempts).toBe(10)
    const blocked = await checkWindowLimit(sql, id, 10, 60)
    expect(blocked.blocked).toBe(true)
    expect(blocked.retryAfterSec).toBeGreaterThan(0)
    expect(blocked.retryAfterSec).toBeLessThanOrEqual(60)
    // User lain tidak kena.
    const other = await checkWindowLimit(sql, windowIdentifier('eventRegister', 'user-2'), 10, 60)
    expect(other).toEqual({ blocked: false, attempts: 1, retryAfterSec: undefined })
  })

  test('preset B-14: presensi 30, sertifikat 60, laporan 20 — via checkSensitiveLimit', async () => {
    const { sql } = createMockSql()
    for (let i = 0; i < 30; i++) {
      expect((await checkSensitiveLimit(sql, 'attendance', 'panitia-1', 'event-9')).blocked).toBe(false)
    }
    expect((await checkSensitiveLimit(sql, 'attendance', 'panitia-1', 'event-9')).blocked).toBe(true)
    for (let i = 0; i < 20; i++) {
      expect((await checkSensitiveLimit(sql, 'reportCreate', 'user-1')).blocked).toBe(false)
    }
    expect((await checkSensitiveLimit(sql, 'reportCreate', 'user-1')).blocked).toBe(true)
  })

  test('jendela lewat -> hitungan mulai lagi dari 1', async () => {
    const { sql, store } = createMockSql()
    const id = windowIdentifier('certificateVerify', '203.0.113.7')
    for (let i = 0; i < 60; i++) await checkSensitiveLimit(sql, 'certificateVerify', '203.0.113.7')
    expect((await checkSensitiveLimit(sql, 'certificateVerify', '203.0.113.7')).blocked).toBe(true)
    const row = store.get(id)
    if (row) {
      row.updatedAtMs = Date.now() - 61_000
      row.lockedUntilMs = null
    }
    const fresh = await checkSensitiveLimit(sql, 'certificateVerify', '203.0.113.7')
    expect(fresh).toEqual({ blocked: false, attempts: 1, retryAfterSec: undefined })
  })
})

// ---------------------------------------------------------------------------
// Identifier + IP klien
// ---------------------------------------------------------------------------

describe('identifier + getClientIp', () => {
  test('loginIdentifier lowercase + trim; ipIdentifier apa adanya', () => {
    expect(loginIdentifier('  Mahasiswa@Demo.SuperPNJ.id ')).toBe('acct:mahasiswa@demo.superpnj.id')
    expect(ipIdentifier('203.0.113.7')).toBe('ip:203.0.113.7')
    expect(windowIdentifier('attendance', 'panitia-1', 'event-9')).toBe('rl:attendance:panitia-1:event-9')
  })

  test('getClientIp: CF-Connecting-IP > X-Real-IP > X-Forwarded-For pertama > unknown', () => {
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
