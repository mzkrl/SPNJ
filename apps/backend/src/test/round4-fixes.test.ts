// SuperPNJ — src/test/round4-fixes.test.ts — test perbaikan putaran 4 Fase 2.
//  (1) Rate limit login per-IP ter-wire di guard grup login (burst -> 429,
//      login normal -> 200, route lain tidak kena 429).
//  (2) request_id top-level di respons 429 presensi/verifikasi (via helper).
//  (3) request_id top-level di 403/404 (helper + guard RBAC + spot-check HTTP).
//  (4) Seed-reset default MATI (ALLOW_SEED_RESET != '1' -> 404 tanpa key).
//  (5) rateLimitedResponse(requestId) menyertakan request_id top-level.
//  (7) takeFromWindow dibatasi keras (evict entri terlama, cap 5000).
//  (8) Security headers di respons health.
// Route test via app.handle — tanpa buka port. Bun test.
// CATATAN: login sukses TIDAK PERNAH dilakukan terhadap akun demo nyata di
// sini — login sukses merotasi sesi (hapus sesi lama user) dan akan merusak
// cookie harness file test lain yang jalan paralel. Login normal 200 dites
// lewat plugin auth standalone + fake store (pola core/auth/auth.test.ts).
// CATATAN (putaran 25, flake): SEMUA run tes — termasuk subset dan `bun test`
// langsung — HARUS lewat `bash scripts/test-with-fixtures.sh`, yang memegang
// flock mutual-exclusion. Run langsung tanpa flock bisa TRUNCATE DB test di
// tengah run lain (insiden putaran 16: 260 fail 401 palsu) atau membuat cek
// /ready 400 ms timeout di bawah kontensi. Bila tes ini flake lagi, tangkap
// asersi lengkapnya (jangan hanya tail) sebelum mengubah apa pun.

import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'
import { app } from '../app'
import { pingDb } from '../core/db'
import { AppError } from '../errors'
import { sha256Hex } from '../core/crypto'
import { createAuthPlugin } from '../core/auth/index'
import { MAX_FAILED_LOGINS, LOCKOUT_MINUTES } from '../core/auth/service'
import type { AuditSink, AuthStore, OwnedRole, Role, SessionContext, UserRow } from '../core/auth/types'
import {
  forbiddenResponse,
  notFoundResponse,
  rateLimitedResponseBody,
  requestIdOf,
} from '../lib/error-responses'
import { rateLimitedResponse } from '../lib/rate-limit'
import { requirePerm } from '../core/rbac'
import { RATE_WINDOW_MAX_ENTRIES, createRateWindow } from '../lib/rate-window'

const dbAvailable = await pingDb()
const mhsCookie = Bun.env.SUPERPNJ_TEST_COOKIE_MAHASISWA ?? ''
const TEST_MHS_EMAIL = 'mahasiswa@demo.pnj.ac.id'

async function reqJson(path: string, init: RequestInit = {}) {
  const res = await app.handle(new Request(`http://localhost${path}`, init))
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  return { status: res.status, body, headers: res.headers }
}

function asError(body: unknown) {
  return body as { error?: { code?: string; message?: string }; request_id?: string }
}

// ---------- (2)(3) Helper envelope — unit ----------

describe('round4 — helper error-responses', () => {
  test('requestIdOf membaca _reqId, fallback req_unknown', () => {
    const req = new Request('http://localhost/x')
    expect(requestIdOf(req)).toBe('req_unknown')
    ;(req as unknown as { _reqId: string })._reqId = 'req_abc123'
    expect(requestIdOf(req)).toBe('req_abc123')
  })

  test('403/404/429: request_id top-level, TIDAK di dalam error', () => {
    const req = new Request('http://localhost/x')
    ;(req as unknown as { _reqId: string })._reqId = 'req_top1'
    for (const body of [
      forbiddenResponse(req, 'Tidak punya izin'),
      notFoundResponse(req, 'Notifikasi'),
      rateLimitedResponseBody(req, 'Terlalu banyak presensi, coba lagi sebentar.'),
    ]) {
      expect(body.request_id).toBe('req_top1')
      expect(body.error).not.toHaveProperty('request_id')
    }
    expect(forbiddenResponse(req, 'x').error.code).toBe('FORBIDDEN')
    expect(notFoundResponse(req, 'x').error.code).toBe('NOT_FOUND')
    expect(rateLimitedResponseBody(req, 'x').error.code).toBe('RATE_LIMITED')
  })

  test('requirePerm (guard RBAC sentral): 403 membawa request_id top-level', () => {
    const req = new Request('http://localhost/x')
    ;(req as unknown as { _reqId: string })._reqId = 'req_guard9'
    const { beforeHandle } = requirePerm('event.write')
    const returned = (beforeHandle as (ctx: unknown) => unknown)({
      activeRole: 'mahasiswa',
      status: (_code: number, body: unknown) => body,
      request: req,
    })
    const body = returned as { error?: { code?: string }; request_id?: string }
    expect(body.error?.code).toBe('FORBIDDEN')
    expect(body.request_id).toBe('req_guard9')
    expect(body.error).not.toHaveProperty('request_id')
  })
})

// ---------- (5) rateLimitedResponse ----------

describe('round4 — rateLimitedResponse', () => {
  test('dengan requestId: request_id top-level', async () => {
    const res = rateLimitedResponse(60, 'req_rl1')
    expect(res.status).toBe(429)
    expect(res.headers.get('retry-after')).toBe('60')
    const body = (await res.json()) as { error?: { code?: string }; request_id?: string }
    expect(body.error?.code).toBe('RATE_LIMITED')
    expect(body.request_id).toBe('req_rl1')
    expect(body.error).not.toHaveProperty('request_id')
  })

  test('tanpa requestId: tetap 429, tanpa request_id (kompatibel lama)', async () => {
    const res = rateLimitedResponse(30)
    expect(res.status).toBe(429)
    const body = (await res.json()) as { request_id?: string }
    expect(body.request_id).toBeUndefined()
  })
})

// ---------- (7) Cap takeFromWindow ----------
describe('round4 — takeFromWindow dibatasi keras', () => {
  // Putaran 11 (SEDANG-3): evict-oldest DICABUT — entri AKTIF tidak pernah
  // di-evict demi kunci baru. Bila store penuh berisi entri aktif, kunci
  // baru DITOLAK (bukan mengambil alih slot entri lama); kunci lama yang
  // masih dalam jendelanya tetap ter-limit. Evict hanya untuk entri yang
  // sudah kedaluwarsa (diuji di round11-fixes.test.ts).
  //
  // PENTING: test ini memakai store FRESH dari createRateWindow(), BUKAN
  // store modul event/attendance. Store modul dipakai route presensi/check-in
  // yang hidup (30/menit/user) — mengisinya sampai cap 5000 di sini akan
  // mencemari proses test bersama: dengan semantik putaran 11, kunci
  // presensi baru sesudahnya DITOLAK 429 (store penuh tanpa entri
  // kedaluwarsa) dan semua test presensi file lain yang jalan sesudahnya
  // ikut merah. Cap adalah sifat factory-nya, jadi store fresh menguji
  // kode yang sama tanpa polusi.
  test('isi melebihi cap -> jumlah entri == cap, entri aktif TIDAK ter-evict, kunci baru ditolak', () => {
    const store = createRateWindow()
    const { takeFromWindow: take, rateWindowEntryCount: count } = store
    const cap = RATE_WINDOW_MAX_ENTRIES
    expect(cap).toBe(5000)
    const prefix = `r4cap-${Date.now()}-`
    for (let i = 0; i < cap + 200; i++) {
      take(`${prefix}${i}`, 1, 60_000)
    }
    expect(count()).toBe(cap)
    // Kunci pertama MASIH ada (tidak ter-evict): limit 1 -> langsung ditolak.
    expect(take(`${prefix}0`, 1, 60_000).allowed).toBe(false)
    // Kunci baru di luar cap -> ditolak (bukan meng-evict entri aktif).
    expect(take(`${prefix}baru`, 1, 60_000).allowed).toBe(false)
    expect(count()).toBe(cap)
  })
})

// ---------- (8) Security headers + (4) seed-reset mati ----------

describe('round4 — security headers & seed-reset', () => {
  test('GET /api/v1/health membawa 5 security header', async () => {
    const res = await app.handle(new Request('http://localhost/api/v1/health'))
    expect(res.status).toBe(200)
    expect(res.headers.get('strict-transport-security')).toBe('max-age=31536000; includeSubDomains')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('x-frame-options')).toBe('DENY')
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('content-security-policy')).toBe("frame-ancestors 'none'")
  })

  test('GET /api/v1/status tanpa key -> 404 + request_id top-level (+ header)', async () => {
    const { status, body, headers } = await reqJson('/api/v1/status')
    expect(status).toBe(404)
    expect(asError(body).error?.code).toBe('NOT_FOUND')
    expect(typeof asError(body).request_id).toBe('string')
    expect(headers.get('x-content-type-options')).toBe('nosniff')
  })

  test('POST seed-reset tanpa key -> 404 (endpoint tidak bisa dipakai tanpa key sah)', async () => {
    // CATATAN: `env.allowSeedReset` TIDAK diasersi di sini — `.env` lokal
    // repo menyetel ALLOW_SEED_RESET=1 (mode dev/demo). Default MATI
    // dibuktikan oleh kodenya (env.ts: `Bun.env.ALLOW_SEED_RESET === '1'`,
    // tanpa nilai -> false) + komentar di core/seed.ts. Yang dites di sini:
    // tanpa X-Api-Key yang sah, endpoint menjawab 404 apa pun flag-nya.
    const { status, body } = await reqJson('/api/v1/admin/seed/reset', { method: 'POST' })
    expect(status).toBe(404)
    expect(asError(body).error?.code).toBe('NOT_FOUND')
    expect(typeof asError(body).request_id).toBe('string')
  })
})

// ---------- (3) Spot-check HTTP 403/404 ----------

describe('round4 — spot-check 403/404 membawa request_id top-level', () => {
  test.skipIf(!dbAvailable || !mhsCookie)('mahasiswa GET /akademia/wisuda (admin-only) -> 403 + request_id', async () => {
    const { status, body } = await reqJson('/api/v1/akademia/wisuda', {
      headers: { cookie: `__Host-sid=${mhsCookie}` },
    })
    expect(status).toBe(403)
    expect(asError(body).error?.code).toBe('FORBIDDEN')
    expect(typeof asError(body).request_id).toBe('string')
    expect(asError(body).error).not.toHaveProperty('request_id')
  })

  test.skipIf(!dbAvailable || !mhsCookie)('PATCH notifikasi tak dikenal -> 404 + request_id', async () => {
    const { status, body } = await reqJson(
      '/api/v1/notifications/11111111-1111-4111-8111-111111111111/read',
      { method: 'PATCH', headers: { cookie: `__Host-sid=${mhsCookie}` } },
    )
    expect(status).toBe(404)
    expect(asError(body).error?.code).toBe('NOT_FOUND')
    expect(typeof asError(body).request_id).toBe('string')
  })
})

// ---------- (1) Rate limit login per-IP ----------

// Fake store minimal (pola core/auth/auth.test.ts) — hanya jalur login.
class FakeLoginStore implements AuthStore {
  users: UserRow[]
  rolesMap = new Map<string, OwnedRole[]>()
  sessions: Array<{ id: string; userId: string; tokenHash: string; activeRole: Role; expiresAt: Date; revokedAt: Date | null }> = []
  attempts = new Map<string, { count: number; lockedUntil: Date | null }>()

  constructor(users: UserRow[], roles: Record<string, OwnedRole[]>) {
    this.users = users
    for (const [k, v] of Object.entries(roles)) this.rolesMap.set(k, v)
  }

  async findUserByEmail(email: string) {
    return this.users.find((u) => u.email.toLowerCase() === email.toLowerCase()) ?? null
  }

  async listRoles(userId: string) {
    return this.rolesMap.get(userId) ?? []
  }

  async createSession(input: { userId: string; activeRole: Role; ip: string | null; device: string | null; maxAgeSeconds?: number }) {
    this.sessions = this.sessions.filter((s) => s.userId !== input.userId)
    const token = crypto.randomUUID()
    this.sessions.push({
      id: crypto.randomUUID(),
      userId: input.userId,
      tokenHash: sha256Hex(token),
      activeRole: input.activeRole,
      expiresAt: new Date(Date.now() + (input.maxAgeSeconds ?? 86400) * 1000),
      revokedAt: null,
    })
    return { token, expiresAt: new Date(Date.now() + 86400 * 1000) }
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionContext | null> {
    const s = this.sessions.find((x) => x.tokenHash === tokenHash)
    if (!s || s.revokedAt || s.expiresAt.getTime() <= Date.now()) return null
    const user = this.users.find((u) => u.id === s.userId)
    if (!user || !user.isActive) return null
    return {
      sessionId: s.id,
      userId: s.userId,
      userNama: user.nama,
      userEmail: user.email,
      activeRole: s.activeRole,
      roles: this.rolesMap.get(s.userId) ?? [],
      expiresAt: s.expiresAt,
    }
  }

  async revokeSessionByTokenHash(tokenHash: string) {
    const s = this.sessions.find((x) => x.tokenHash === tokenHash && !x.revokedAt)
    if (!s) return false
    s.revokedAt = new Date()
    return true
  }

  async updateSessionRole(sessionId: string, role: Role) {
    const s = this.sessions.find((x) => x.id === sessionId)
    if (s) s.activeRole = role
  }

  async recordLoginSuccess(userId: string) {
    const u = this.users.find((x) => x.id === userId)
    if (u) {
      u.failedLoginAttempts = 0
      u.lockedUntil = null
    }
  }

  async recordLoginFailure(userId: string) {
    const u = this.users.find((x) => x.id === userId)!
    u.failedLoginAttempts += 1
    const justLocked = u.failedLoginAttempts >= MAX_FAILED_LOGINS
    u.lockedUntil = justLocked ? new Date(Date.now() + 15 * 60 * 1000) : null
    return { justLocked, lockedUntil: u.lockedUntil }
  }

  async checkLoginLock(email: string) {
    const r = this.attempts.get(email.toLowerCase())
    if (r?.lockedUntil && r.lockedUntil.getTime() > Date.now()) {
      return { locked: true, retryAfterSec: Math.ceil((r.lockedUntil.getTime() - Date.now()) / 1000) }
    }
    return { locked: false }
  }

  async recordLoginFailureByEmail(email: string) {
    const key = email.toLowerCase()
    const r = this.attempts.get(key) ?? { count: 0, lockedUntil: null }
    r.count += 1
    const justLocked = r.count >= MAX_FAILED_LOGINS
    r.lockedUntil = justLocked ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000) : null
    this.attempts.set(key, r)
    return justLocked
  }

  async clearLoginFailuresByEmail(email: string) {
    this.attempts.delete(email.toLowerCase())
  }
}

const noopAudit: AuditSink = {
  async write() {},
}

describe('round4 — rate limit login per-IP (plugin standalone)', () => {
  test('login normal -> 200; burst 12x dari satu IP -> 429 mulai percobaan ke-11; logout IP itu tetap 200', async () => {
    const passwordHash = await Bun.password.hash('Benar123!', { algorithm: 'bcrypt', cost: 10 })
    const user: UserRow = {
      id: '22222222-2222-4222-8222-222222222222',
      nama: 'Demo Mahasiswa',
      email: TEST_MHS_EMAIL,
      passwordHash,
      roleAktif: 'mahasiswa',
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
    }
    const store = new FakeLoginStore([user], {
      [user.id]: [{ role: 'mahasiswa', konteksType: null, konteksId: null }],
    })
    const pluginApp = new Elysia()
      .onError(({ error, set }) => {
        const status = error instanceof AppError ? error.status : (error as { status?: number })?.status === 422 ? 400 : 500
        const code = error instanceof AppError ? error.code : status === 400 ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR'
        set.status = status
        return { error: { code, message: error instanceof Error ? error.message : 'Terjadi kesalahan' } }
      })
      .use(createAuthPlugin({ store, audit: noopAudit, appOrigin: '' }))

    const login = (email: string, password: string, ip: string) =>
      pluginApp.handle(
        new Request('http://localhost/api/v1/auth/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-real-ip': ip },
          body: JSON.stringify({ email, password }),
        }),
      )

    // Login normal (IP lain) -> 200 + cookie sesi.
    const ok = await login(TEST_MHS_EMAIL, 'Benar123!', '203.0.113.100')
    expect(ok.status).toBe(200)
    expect(ok.headers.get('set-cookie') ?? '').toContain('__Host-sid=')

    // Burst: 12 email BERBEDA (lockout per-akun tidak ikut campur) dari 1 IP.
    const burstIp = '203.0.113.101'
    const statuses: number[] = []
    for (let i = 0; i < 12; i++) {
      const res = await login(`r4burst${i}@example.invalid`, 'Salah123!', burstIp)
      statuses.push(res.status)
    }
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401))
    expect(statuses.slice(10)).toEqual([429, 429])

    // Route lain di plugin yang sama, IP yang sama -> TIDAK kena 429.
    const logout = await pluginApp.handle(
      new Request('http://localhost/api/v1/auth/logout', {
        method: 'POST',
        headers: { 'x-real-ip': burstIp },
      }),
    )
    expect(logout.status).toBe(200)
  })
})

describe('round4 — rate limit login per-IP (full app, isolasi route)', () => {
  test.skipIf(!dbAvailable)('burst login -> 429; /health/ready + /auth/me dari IP sama tidak 429', async () => {
    const burstIp = '203.0.113.102'
    const login = (email: string) =>
      app.handle(
        new Request('http://localhost/api/v1/auth/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-real-ip': burstIp },
          body: JSON.stringify({ email, password: 'Salah123!' }),
        }),
      )
    const statuses: number[] = []
    for (let i = 0; i < 12; i++) {
      statuses.push((await login(`r4full${i}@example.invalid`)).status)
    }
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401))
    expect(statuses.slice(10)).toEqual([429, 429])

    // Route lain, IP yang sama -> tidak 429.
    // /ready memakai timeout cek DB 400 ms di sisi server (core/health.ts
    // CHECK_TIMEOUT_MS) — di VM berbagi 1,5 CPU yang sedang menjalankan
    // build/test paralel, satu probe bisa transient 503 padahal DB sehat
    // (flake putaran 25: tes ini gagal 1 dari 3 run harness, hijau di
    // 2 re-run langsung tanpa perubahan kode). Readiness memang transient:
    // retry terbatas membedakan "lambat sesaat" dari "benar-benar down"
    // tanpa mengubah perilaku produk. Limiter /ready 60/menit/IP — 5 probe
    // dari IP test ini jauh di bawah batas.
    let readyStatus = 0
    for (let attempt = 0; attempt < 5; attempt++) {
      const ready = await app.handle(
        new Request('http://localhost/api/v1/health/ready', { headers: { 'x-real-ip': burstIp } }),
      )
      readyStatus = ready.status
      if (readyStatus === 200) break
      await Bun.sleep(200)
    }
    expect(readyStatus).toBe(200)
    const me = await app.handle(
      new Request('http://localhost/api/v1/auth/me', { headers: { 'x-real-ip': burstIp } }),
    )
    expect(me.status).toBe(401)
    // Logout tanpa cookie di full app = 401 pra-cek auth (bukan 429) — yang
    // dibuktikan di sini justru itu: limiter TIDAK membajak route ini.
    // (Di plugin standalone tanpa pra-cek, logout yang sama -> 200; lihat
    // test di atas.)
    const logout = await app.handle(
      new Request('http://localhost/api/v1/auth/logout', {
        method: 'POST',
        headers: { 'x-real-ip': burstIp },
      }),
    )
    expect(logout.status).toBe(401)
  })
})
