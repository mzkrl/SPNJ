// SuperPNJ — src/core/auth/auth.test.ts — test auth + session (bun test).
// Dijalankan: `bun --filter backend test src/core/auth/auth.test.ts`
// (atau `bun test` dari apps/backend; env dummy diisi script `test`).
// TIDAK butuh Postgres nyata: service dites lewat fake AuthStore in-memory,
// store Postgres dites lewat mock SQL tag (teks query + parameter dicatat).
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha.

import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'
import type { Sql } from 'postgres'
import { AppError } from '../../errors'
import { sha256Hex } from '../crypto'
import { getSql, pingDb } from '../db'
import { metrics } from '../metrics'
import { createAuthPlugin, pgAuditSink } from './index'
import { createPgStore } from './session'
import { LOCKOUT_MINUTES, MAX_FAILED_LOGINS, login, logout } from './service'
import type { AuditSink, AuthStore, CreateSessionInput, OwnedRole, Role, SessionContext, UserRow } from './types'

// ---------- Fake AuthStore (in-memory, semantik sama dengan Postgres) ----------

interface FakeSession {
  id: string
  userId: string
  tokenHash: string
  activeRole: Role
  ip: string | null
  device: string | null
  expiresAt: Date
  revokedAt: Date | null
}

class FakeStore implements AuthStore {
  users: UserRow[]
  rolesMap = new Map<string, OwnedRole[]>()
  sessions: FakeSession[] = []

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
    // Rotasi: hapus session lama user (A-05).
    this.sessions = this.sessions.filter((s) => s.userId !== input.userId)
    const token = crypto.randomUUID()
    const expiresAt = new Date(Date.now() + (input.maxAgeSeconds ?? 86400) * 1000)
    this.sessions.push({
      id: crypto.randomUUID(),
      userId: input.userId,
      tokenHash: sha256Hex(token),
      activeRole: input.activeRole,
      ip: input.ip,
      device: input.device,
      expiresAt,
      revokedAt: null,
    })
    return { token, expiresAt }
  }

  async createSessionAndRecordSuccess(
    input: { userId: string; activeRole: Role; ip: string | null; device: string | null; maxAgeSeconds?: number },
    email: string,
  ) {
    // Putaran 6 — cermin pgStore: rotasi sesi + reset hitungan gagal + hapus
    // catatan identifier, atomik (in-memory: satu langkah sinkron).
    this.sessions = this.sessions.filter((s) => s.userId !== input.userId)
    const token = crypto.randomUUID()
    const expiresAt = new Date(Date.now() + (input.maxAgeSeconds ?? 86400) * 1000)
    this.sessions.push({
      id: crypto.randomUUID(),
      userId: input.userId,
      tokenHash: sha256Hex(token),
      activeRole: input.activeRole,
      ip: input.ip,
      device: input.device,
      expiresAt,
      revokedAt: null,
    })
    const u = this.users.find((x) => x.id === input.userId)
    if (u) {
      u.failedLoginAttempts = 0
      u.lockedUntil = null
    }
    this.loginAttempts.delete(email.toLowerCase())
    return { token, expiresAt }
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
    // Cermin semantik SQL pgStore (putaran 5): kunci kedaluwarsa -> hitungan
    // mulai dari 1; masih terkunci -> hitungan + kunci tidak berubah.
    if (u.lockedUntil && u.lockedUntil.getTime() > Date.now()) {
      return { justLocked: u.failedLoginAttempts >= MAX_FAILED_LOGINS, lockedUntil: u.lockedUntil }
    }
    if (u.lockedUntil) {
      u.failedLoginAttempts = 1
      u.lockedUntil = null
      return { justLocked: false, lockedUntil: null }
    }
    u.failedLoginAttempts += 1
    const justLocked = u.failedLoginAttempts >= MAX_FAILED_LOGINS
    u.lockedUntil = justLocked ? new Date(Date.now() + 15 * 60 * 1000) : null
    return { justLocked, lockedUntil: u.lockedUntil }
  }

  // Putaran 7 — cermin pgStore: kedua counter gagal dalam satu langkah
  // in-memory (tidak ada await yang bisa gagal di antaranya).
  async recordLoginFailureBoth(userId: string, email: string) {
    const userRes = await this.recordLoginFailure(userId)
    const emailLocked = await this.recordLoginFailureByEmail(email)
    return { userJustLocked: userRes.justLocked, emailJustLocked: emailLocked }
  }

  // ---- Lockout per identifier (A-03) — cermin PgStore, in-memory. ----
  loginAttempts = new Map<string, { count: number; lockedUntil: Date | null }>()

  async checkLoginLock(email: string) {
    const r = this.loginAttempts.get(email.toLowerCase())
    if (r?.lockedUntil && r.lockedUntil.getTime() > Date.now()) {
      return { locked: true, retryAfterSec: Math.ceil((r.lockedUntil.getTime() - Date.now()) / 1000) }
    }
    return { locked: false }
  }

  async recordLoginFailureByEmail(email: string) {
    const key = email.toLowerCase()
    const r = this.loginAttempts.get(key) ?? { count: 0, lockedUntil: null }
    // Cermin semantik SQL pgStore (putaran 5): masih terkunci -> tidak
    // berubah; kunci kedaluwarsa -> hitungan mulai dari 1.
    if (r.lockedUntil && r.lockedUntil.getTime() > Date.now()) {
      this.loginAttempts.set(key, r)
      return true
    }
    if (r.lockedUntil) {
      r.count = 1
      r.lockedUntil = null
      this.loginAttempts.set(key, r)
      return false
    }
    r.count += 1
    const justLocked = r.count >= MAX_FAILED_LOGINS
    r.lockedUntil = justLocked ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000) : null
    this.loginAttempts.set(key, r)
    return justLocked
  }

  async clearLoginFailuresByEmail(email: string) {
    this.loginAttempts.delete(email.toLowerCase())
  }
}

class FakeAudit implements AuditSink {
  entries: Array<{ action: string; actorId: string | null }> = []
  async write(action: string, entry: { actorId: string | null }) {
    this.entries.push({ action, actorId: entry.actorId })
  }
}

// ---------- App test (onError = bentuk OpenAPI §1.4, seperti app.ts) ----------

const APP_ORIGIN = 'https://app.example.test'

async function buildApp() {
  const passwordHash = await Bun.password.hash('password-demo-123', { algorithm: 'bcrypt', cost: 10 })
  const user: UserRow = {
    id: '22222222-2222-4222-8222-222222222222',
    nama: 'Demo Mahasiswa',
    email: 'mahasiswa@demo.pnj.ac.id',
    passwordHash,
    roleAktif: 'mahasiswa',
    isActive: true,
    failedLoginAttempts: 0,
    lockedUntil: null,
  }
  const store = new FakeStore([user], {
    [user.id]: [
      { role: 'mahasiswa', konteksType: null, konteksId: null },
      { role: 'pengurus_ormawa', konteksType: 'organisasi', konteksId: '99999999-9999-4999-8999-999999999999' },
    ],
  })
  const audit = new FakeAudit()
  const app = new Elysia()
    .onError(({ error, set }) => {
      // Validasi body Elysia (status 422) dipetakan ke 400 VALIDATION_ERROR —
      // kanonik OpenAPI §1.4 / panduan §4.2 (bukan 422 Elysia).
      const status = error instanceof AppError ? error.status : (error as { status?: number })?.status === 422 ? 400 : 500
      const code = error instanceof AppError ? error.code : status === 400 ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR'
      set.status = status
      return { error: { code, message: error instanceof Error ? error.message : 'Terjadi kesalahan' } }
    })
    .use(createAuthPlugin({ store, audit, appOrigin: APP_ORIGIN }))
  return { app, store, audit, user, passwordHash }
}

const cookieOf = (res: Response) => res.headers.get('set-cookie') ?? ''
const tokenOf = (res: Response) => cookieOf(res).match(/__Host-sid=([^;]+)/)?.[1] ?? ''

// Tipe app hasil buildApp() — helper menerima app plugin-typed (bukan Elysia
// polos: Elysia generik tanpa parameter tidak cocok dengan app yang sudah
// .use(createAuthPlugin(...)) karena ~Volatile.error berbeda).
type BuiltApp = Awaited<ReturnType<typeof buildApp>>['app']

async function loginReq(app: BuiltApp, email: string, password: string, origin?: string, ip?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (origin !== undefined) headers.origin = origin
  if (ip !== undefined) headers['cf-connecting-ip'] = ip
  return app.handle(
    new Request('http://localhost/api/v1/auth/login', {
      method: 'POST',
      headers,
      body: JSON.stringify({ email, password }),
    }),
  )
}

async function authedReq(app: BuiltApp, method: string, path: string, token?: string, body?: unknown) {
  const headers: Record<string, string> = {}
  if (token) headers.cookie = `__Host-sid=${token}`
  if (body !== undefined) {
    headers['content-type'] = 'application/json'
  }
  return app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  )
}

describe('auth: login (C01)', () => {
  test('login benar -> 200, profil + peran, cookie __Host-sid lengkap, TANPA token di body', async () => {
    const { app } = await buildApp()
    const res = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123')
    expect(res.status).toBe(200)
    const body = (await res.json()) as { user: unknown; role_aktif: string; roles: unknown[]; token?: unknown }
    expect(body.user).toMatchObject({ email: 'mahasiswa@demo.pnj.ac.id', nama: 'Demo Mahasiswa' })
    expect(body.role_aktif).toBe('mahasiswa')
    expect(body.roles).toHaveLength(2)
    expect(body.token).toBeUndefined()
    const setCookie = cookieOf(res)
    expect(setCookie).toContain('__Host-sid=')
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('Secure')
    expect(setCookie).toContain('SameSite=Lax')
    expect(setCookie).toContain('Path=/')
    expect(setCookie).toContain('Max-Age=86400')
    expect(setCookie).not.toContain('Domain=')
  })

  test('login password salah dan email tidak ada -> 401 GENERIK yang SAMA', async () => {
    const { app } = await buildApp()
    const wrongPw = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'salah-salah')
    const noEmail = await loginReq(app, 'tidak-ada@demo.pnj.ac.id', 'salah-salah')
    expect(wrongPw.status).toBe(401)
    expect(noEmail.status).toBe(401)
    const b1 = (await wrongPw.json()) as unknown
    const b2 = (await noEmail.json()) as unknown
    expect(b1).toEqual(b2) // kode + pesan identik — tidak membocorkan email terdaftar
    expect(b1).toMatchObject({ error: { code: 'UNAUTHORIZED' } })
  }, 20000)

  test('login body tidak lengkap -> 400 VALIDATION_ERROR', async () => {
    const { app } = await buildApp()
    const res = await app.handle(
      new Request('http://localhost/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'mahasiswa@demo.pnj.ac.id' }),
      }),
    )
    expect(res.status).toBe(400)
  })

  test('audit: LOGIN_SUCCESS saat berhasil, LOGIN_FAILED saat gagal', async () => {
    const { app, audit } = await buildApp()
    await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123')
    await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'salah')
    expect(audit.entries.map((e) => e.action)).toEqual(['LOGIN_SUCCESS', 'LOGIN_FAILED'])
  })

  test('CSRF: Origin di luar allowlist -> 403; tanpa Origin -> lolos', async () => {
    const { app } = await buildApp()
    const evil = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123', 'https://evil.test')
    expect(evil.status).toBe(403)
    const noOrigin = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123')
    expect(noOrigin.status).toBe(200)
    const okOrigin = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123', APP_ORIGIN)
    expect(okOrigin.status).toBe(200)
  }, 20000)

  test('lockout A-03: 5x gagal -> 429 + Retry-After; password benar saat terkunci tetap 429', async () => {
    const { app } = await buildApp()
    for (let i = 0; i < 4; i++) {
      const r = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'salah')
      expect(r.status).toBe(401)
    }
    const fifth = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'salah')
    expect(fifth.status).toBe(429)
    expect((await fifth.json()) as unknown).toMatchObject({ error: { code: 'RATE_LIMITED' } })
    expect(fifth.headers.get('retry-after')).toBe('900')
    const correctWhileLocked = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123')
    expect(correctWhileLocked.status).toBe(429)
  }, 20000)

  test('login sukses mereset hitungan gagal', async () => {
    const { app, user } = await buildApp()
    await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'salah')
    await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'salah')
    expect(user.failedLoginAttempts).toBe(2)
    const ok = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123')
    expect(ok.status).toBe(200)
    expect(user.failedLoginAttempts).toBe(0)
    expect(user.lockedUntil).toBeNull()
  })

  test('lockout kedaluwarsa -> 1 gagal = 401 (bukan 429); 4 gagal lagi baru 429 (putaran 5)', async () => {
    const { app, store, user } = await buildApp()
    const email = 'mahasiswa@demo.pnj.ac.id'
    // Kunci akun: 5x gagal -> 429.
    for (let i = 0; i < 5; i++) {
      const r = await loginReq(app, email, 'salah')
      expect([401, 429]).toContain(r.status)
    }
    expect((await loginReq(app, email, 'salah')).status).toBe(429)
    expect(user.failedLoginAttempts).toBe(5)
    expect(user.lockedUntil).not.toBeNull()
    // Simulasikan kunci kedaluwarsa 16 menit (tanpa menunggu): majukan
    // locked_until ke masa lalu di KEDUA jalur (baris users + identifier).
    const past = new Date(Date.now() - 16 * 60 * 1000)
    user.lockedUntil = past
    const attempt = store.loginAttempts.get(email)
    expect(attempt).toBeDefined()
    if (attempt) attempt.lockedUntil = past
    // 1 gagal setelah kedaluwarsa -> 401, hitungan mulai dari 1.
    // IP BERBEDA untuk fase pasca-kedaluwarsa: test ini total 11 login dari
    // satu plugin — limiter per-IP (10/menit) akan 429 di request ke-11
    // sebelum mencapai service dan mengacaukan hitungan lockout akun.
    const postIp = '203.0.113.50'
    const first = await loginReq(app, email, 'salah', undefined, postIp)
    expect(first.status).toBe(401)
    expect(user.failedLoginAttempts).toBe(1)
    expect(user.lockedUntil).toBeNull()
    expect(store.loginAttempts.get(email)?.count).toBe(1)
    // 3 gagal lagi -> masih 401; gagal ke-5 (hitungan baru) -> 429.
    for (let i = 0; i < 3; i++) {
      expect((await loginReq(app, email, 'salah', undefined, postIp)).status).toBe(401)
    }
    expect(user.failedLoginAttempts).toBe(4)
    const fifth = await loginReq(app, email, 'salah', undefined, postIp)
    expect(fifth.status).toBe(429)
    expect(user.failedLoginAttempts).toBe(5)
  }, 20000)

  test('gagal saat masih terkunci TIDAK memperpanjang kunci (putaran 5)', async () => {
    const { app, store, user } = await buildApp()
    const email = 'mahasiswa@demo.pnj.ac.id'
    for (let i = 0; i < 5; i++) await loginReq(app, email, 'salah')
    const lockedUntil = user.lockedUntil
    expect(lockedUntil).not.toBeNull()
    // Percobaan langsung ke store saat terkunci (service memblokir di
    // checkLoginLock, tapi store-nya sendiri tidak boleh memperpanjang).
    const res = await store.recordLoginFailure(user.id)
    expect(res.justLocked).toBe(true)
    expect(res.lockedUntil?.getTime()).toBe(lockedUntil?.getTime())
    expect(user.failedLoginAttempts).toBe(5)
    // Jalur identifier: sejak putaran 6, gagal ke-5 HTTP SUDAH memanggil
    // recordLoginFailureByEmail sebelum melempar 429 — jadi baris ini
    // SUDAH hitungan 5 dan terkunci (komentar lama "masih hitungan 4"
    // sudah kedaluwarsa). Panggilan langsung di bawah ini memastikan
    // percobaan saat terkunci tidak mengubah hitungan/kunci.
    expect(await store.recordLoginFailureByEmail(email)).toBe(true)
    const emailLockedUntil = store.loginAttempts.get(email)?.lockedUntil
    expect(emailLockedUntil).not.toBeNull()
    expect(await store.recordLoginFailureByEmail(email)).toBe(true)
    expect(store.loginAttempts.get(email)?.count).toBe(5)
    expect(store.loginAttempts.get(email)?.lockedUntil?.getTime()).toBe(emailLockedUntil?.getTime())
  }, 20000)

  test('hash password demo memakai bcrypt cost 10 ($2b$10$)', async () => {
    const { passwordHash } = await buildApp()
    expect(passwordHash.startsWith('$2b$10$')).toBe(true)
  })
})

describe('auth: rotasi session + logout (A-05, A-06)', () => {
  test('login kedua membuat token pertama tidak berlaku (rotasi)', async () => {
    const { app } = await buildApp()
    const first = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123')
    const token1 = tokenOf(first)
    const second = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123')
    const token2 = tokenOf(second)
    expect(token1).not.toBe(token2)
    expect((await authedReq(app, 'GET', '/api/v1/auth/me', token1)).status).toBe(401)
    expect((await authedReq(app, 'GET', '/api/v1/auth/me', token2)).status).toBe(200)
  })

  test('logout mencabut session di DB: token lama -> 401, cookie dibersihkan', async () => {
    const { app, store } = await buildApp()
    const logged = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123')
    const token = tokenOf(logged)
    const out = await authedReq(app, 'POST', '/api/v1/auth/logout', token)
    expect(out.status).toBe(200)
    expect(cookieOf(out)).toContain('Max-Age=0')
    expect(store.sessions.filter((s) => !s.revokedAt)).toHaveLength(0)
    expect((await authedReq(app, 'GET', '/api/v1/auth/me', token)).status).toBe(401)
  })

  test('logout tanpa cookie tetap 200 (idempotent)', async () => {
    const { app } = await buildApp()
    const res = await authedReq(app, 'POST', '/api/v1/auth/logout')
    expect(res.status).toBe(200)
  })

  test('logout sesi valid -> 1 baris LOGOUT di audit (putaran 6)', async () => {
    const { app, audit, user } = await buildApp()
    const logged = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123')
    const token = tokenOf(logged)
    const out = await authedReq(app, 'POST', '/api/v1/auth/logout', token)
    expect(out.status).toBe(200)
    const logouts = audit.entries.filter((e) => e.action === 'LOGOUT')
    expect(logouts).toHaveLength(1)
    expect(logouts[0]?.actorId).toBe(user.id)
  })

  test('logout token tak dikenal -> tetap 200 tanpa baris LOGOUT (putaran 6)', async () => {
    const { app, audit } = await buildApp()
    const res = await authedReq(app, 'POST', '/api/v1/auth/logout', 'token-tidak-dikenal')
    expect(res.status).toBe(200)
    expect(audit.entries.filter((e) => e.action === 'LOGOUT')).toHaveLength(0)
  })

  test('logout saat audit sink gagal -> warn tercatat dengan actorId + counter naik, revoke tetap jalan (putaran 7, LOW #3)', async () => {
    const { store, user } = await buildApp()
    // Sesi dibuat langsung di FakeStore (tanpa HTTP login) supaya token
    // mengikat sesi store ini; audit sink yang gagal di-inject ke logout().
    const { token } = await store.createSessionAndRecordSuccess!(
      { userId: user.id, activeRole: 'mahasiswa', ip: null, device: null },
      user.email,
    )
    const failingAudit: AuditSink = {
      async write() {
        throw new Error('audit DB down (simulasi)')
      },
    }
    // Tangkap baris log stdout selama logout (log() singleton menulis ke
    // process.stdout; teruskan semuanya ke writer asli supaya output test
    // lain tidak hilang, dan kembalikan di finally).
    const lines: string[] = []
    const origWrite = process.stdout.write
    const capturing = function (chunk: unknown, ...args: unknown[]) {
      lines.push(String(chunk))
      return (origWrite as unknown as (...a: unknown[]) => boolean).call(process.stdout, chunk, ...args)
    }
    process.stdout.write = capturing as typeof process.stdout.write
    try {
      const before = metrics.snapshot().audit_write_failed
      const revoked = await logout(store, failingAudit, token, null)
      expect(revoked).toBe(true)
      expect(store.sessions.filter((s) => !s.revokedAt)).toHaveLength(0)
      expect(metrics.snapshot().audit_write_failed).toBe(before + 1)
      const warns = lines.filter((l) => l.includes('audit write failed (auth)'))
      expect(warns.length).toBeGreaterThanOrEqual(1)
      expect(warns.some((l) => l.includes(user.id))).toBe(true)
    } finally {
      process.stdout.write = origWrite
    }
  })
})

describe('auth: login sukses atomik (putaran 6)', () => {
  test('login sukses memakai createSessionAndRecordSuccess (bukan 3 panggilan lama)', async () => {
    const { app, store } = await buildApp()
    // 4× gagal dulu supaya ada hitungan yang harus direset saat sukses.
    for (let i = 0; i < 4; i++) await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'salah')
    expect(store.loginAttempts.get('mahasiswa@demo.pnj.ac.id')?.count).toBe(4)
    let combinedCalls = 0
    let legacyCalls = 0
    const origCombined = store.createSessionAndRecordSuccess!.bind(store)
    store.createSessionAndRecordSuccess = async (input: CreateSessionInput, email: string) => {
      combinedCalls++
      return origCombined(input, email)
    }
    const origSuccess = store.recordLoginSuccess.bind(store)
    store.recordLoginSuccess = async (userId: string) => {
      legacyCalls++
      return origSuccess(userId)
    }
    const origClear = store.clearLoginFailuresByEmail.bind(store)
    store.clearLoginFailuresByEmail = async (email: string) => {
      legacyCalls++
      return origClear(email)
    }
    const res = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123')
    expect(res.status).toBe(200)
    expect(combinedCalls).toBe(1)
    expect(legacyCalls).toBe(0)
    expect(store.loginAttempts.get('mahasiswa@demo.pnj.ac.id')).toBeUndefined()
  })

  test('bila langkah gabungan throw -> login gagal TANPA sesi yatim', async () => {
    const { store, audit, user } = await buildApp()
    store.createSessionAndRecordSuccess = async () => {
      throw new Error('DB hiccup (simulasi)')
    }
    await expect(
      login(store, audit, { email: user.email, password: 'password-demo-123', ip: null, device: null }),
    ).rejects.toThrow('DB hiccup')
    expect(store.sessions).toHaveLength(0)
  })
})

describe('auth: me + switch-role (C04, C05)', () => {
  test('GET /me -> amplop { data: User } datar (kontrak OpenAPI §1.4)', async () => {
    const { app } = await buildApp()
    const logged = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123')
    const res = await authedReq(app, 'GET', '/api/v1/auth/me', tokenOf(logged))
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      data: { id: string; nama: string; email: string; role_aktif: string; peran_dimiliki: string[]; profil: null }
    }
    expect(body.data.role_aktif).toBe('mahasiswa')
    expect(body.data.peran_dimiliki.sort()).toEqual(['mahasiswa', 'pengurus_ormawa'])
    expect(body.data.id).toBeTruthy()
    expect(body.data.nama).toBeTruthy()
    // Bentuk bersarang lama { user, roles } TIDAK BOLEH muncul lagi —
    // normalizeMe frontend membaca id top-level dari data.
    expect(body as unknown as Record<string, unknown>).not.toHaveProperty('user')
    expect(body as unknown as Record<string, unknown>).not.toHaveProperty('roles')
  })

  test('GET /me tanpa cookie -> 401; cookie acak -> 401', async () => {
    const { app } = await buildApp()
    expect((await authedReq(app, 'GET', '/api/v1/auth/me')).status).toBe(401)
    expect((await authedReq(app, 'GET', '/api/v1/auth/me', 'token-acak-yang-tidak-ada')).status).toBe(401)
  })

  test('GET /me session kedaluwarsa -> 401', async () => {
    const { app, store } = await buildApp()
    const logged = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123')
    const token = tokenOf(logged)
    store.sessions[0].expiresAt = new Date(Date.now() - 1000)
    expect((await authedReq(app, 'GET', '/api/v1/auth/me', token)).status).toBe(401)
  })

  test('GET /me active_role tidak lagi dimiliki -> 403 FORBIDDEN', async () => {
    const { app, store } = await buildApp()
    const logged = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123')
    const token = tokenOf(logged)
    store.sessions[0].activeRole = 'dosen' // peran tidak dimiliki user ini
    const res = await authedReq(app, 'GET', '/api/v1/auth/me', token)
    expect(res.status).toBe(403)
    expect((await res.json()) as unknown).toMatchObject({ error: { code: 'FORBIDDEN' } })
  })

  test('switch-role ke peran yang dimiliki -> 200 + /me ikut berubah; audit ROLE_SWITCHED', async () => {
    const { app, audit } = await buildApp()
    const logged = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123')
    const token = tokenOf(logged)
    const res = await authedReq(app, 'POST', '/api/v1/auth/switch-role', token, { role: 'pengurus_ormawa' })
    expect(res.status).toBe(200)
    expect((await res.json()) as unknown).toMatchObject({ role_aktif: 'pengurus_ormawa' })
    const meRes = await authedReq(app, 'GET', '/api/v1/auth/me', token)
    expect(((await meRes.json()) as { data: { role_aktif: string } }).data.role_aktif).toBe('pengurus_ormawa')
    expect(audit.entries.map((e) => e.action)).toContain('ROLE_SWITCHED')
  })

  test('switch-role ke peran yang TIDAK dimiliki -> 403 FORBIDDEN', async () => {
    const { app } = await buildApp()
    const logged = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'password-demo-123')
    const token = tokenOf(logged)
    const res = await authedReq(app, 'POST', '/api/v1/auth/switch-role', token, { role: 'dosen' })
    expect(res.status).toBe(403)
    expect((await res.json()) as unknown).toMatchObject({ error: { code: 'FORBIDDEN' } })
    // Peran aktif tidak berubah.
    const meRes = await authedReq(app, 'GET', '/api/v1/auth/me', token)
    expect(((await meRes.json()) as { data: { role_aktif: string } }).data.role_aktif).toBe('mahasiswa')
  })

  test('switch-role tanpa login -> 401', async () => {
    const { app } = await buildApp()
    const res = await authedReq(app, 'POST', '/api/v1/auth/switch-role', undefined, { role: 'mahasiswa' })
    expect(res.status).toBe(401)
  })
})

// ---------- Store Postgres: SQL yang dihasilkan (mock sql tag) ----------

interface MockCall {
  text: string
  values: unknown[]
}

function makeMockSql(canned: (text: string) => unknown[] = () => []) {
  const calls: MockCall[] = []
  const tag = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?')
    calls.push({ text, values })
    return Promise.resolve(canned(text))
  }) as unknown as Sql
  // begin: mock meniru Sql['begin'] — tx = tag itu sendiri (semua query
  // tercatat di `calls`). Dipasang via Record agar tidak bentrok dengan
  // overload `begin` postgres.js (TransactionSql vs Sql); runtime-lah yang
  // diuji di sini, bukan tipenya.
  ;(tag as unknown as Record<string, unknown>).begin = async (fn: (tx: unknown) => Promise<unknown>) => fn(tag)
  return { tag, calls }
}

describe('auth: store Postgres — SQL (mock)', () => {
  test('createSession: DELETE session lama DULU, lalu INSERT token_hash SHA-256 hex + ip/device + expires 24 jam', async () => {
    const { tag, calls } = makeMockSql()
    const store = createPgStore(tag)
    const before = Date.now()
    const { token, expiresAt } = await store.createSession({
      userId: 'u-1',
      activeRole: 'mahasiswa',
      ip: '127.0.0.1',
      device: 'Mozilla/5.0 Test',
    })
    expect(calls).toHaveLength(2)
    expect(calls[0].text).toContain('DELETE FROM sessions')
    expect(calls[0].values).toContain('u-1')
    expect(calls[1].text).toContain('INSERT INTO sessions')
    expect(calls[1].text).toContain('token_hash')
    const hash = calls[1].values[1] as string
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hash).toBe(sha256Hex(token)) // yang disimpan = hash token, bukan token
    expect(calls[1].values).toContain('127.0.0.1')
    expect(calls[1].values).toContain('Mozilla/5.0 Test')
    expect(expiresAt.getTime() - before).toBeGreaterThanOrEqual(86400 * 1000 - 1000)
    expect(expiresAt.getTime() - before).toBeLessThanOrEqual(86400 * 1000 + 1000)
    expect(token).not.toBe(hash)
  })

  test('findSessionByTokenHash: JOIN sessions+users+pengguna_peran, tolak expired/revoked', async () => {
    const { tag, calls } = makeMockSql(() => [])
    const store = createPgStore(tag)
    await store.findSessionByTokenHash('abc123')
    expect(calls).toHaveLength(1)
    const q = calls[0].text
    expect(q).toContain('FROM sessions s')
    expect(q).toContain('JOIN users u')
    expect(q).toContain('pengguna_peran')
    expect(q).toContain('expires_at > now()')
    expect(q).toContain('revoked_at IS NULL')
    expect(calls[0].values).toContain('abc123')
  })

  test('recordLoginFailure: +1 percobaan, kunci bila mencapai 5 (A-03)', async () => {
    const { tag, calls } = makeMockSql((text) =>
      text.includes('RETURNING failed_login_attempts')
        ? [{ failed_login_attempts: 5, locked_until: new Date(Date.now() + 900000).toISOString() }]
        : [],
    )
    const store = createPgStore(tag)
    const res = await store.recordLoginFailure('u-1')
    expect(calls[0].text).toContain('failed_login_attempts + 1')
    expect(calls[0].text).toContain('locked_until')
    expect(res.justLocked).toBe(true)
    expect(res.lockedUntil).not.toBeNull()
  })

  test('recordLoginFailure + recordLoginFailureByEmail: kunci kedaluwarsa -> hitungan dari 1 (putaran 5)', async () => {
    const { tag, calls } = makeMockSql(() => [])
    const store = createPgStore(tag)
    await store.recordLoginFailure('u-1')
    const q1 = calls[0].text
    // Cabang reset: kunci lama kedaluwarsa (tidak > now(), tapi masih
    // terisi) -> hitungan 1, kunci dibersihkan.
    expect(q1).toContain('WHEN locked_until IS NOT NULL THEN 1')
    expect(q1).toContain('WHEN locked_until IS NOT NULL THEN NULL')
    // Masih terkunci -> hitungan + kunci tidak berubah (tidak diperpanjang).
    expect(q1).toContain('WHEN locked_until > now() THEN failed_login_attempts')
    expect(q1).toContain('WHEN locked_until > now() THEN locked_until')
    await store.recordLoginFailureByEmail('a@b.id')
    const q2 = calls[1].text
    expect(q2).toContain('WHEN login_attempts.locked_until IS NOT NULL THEN 1')
    expect(q2).toContain('WHEN login_attempts.locked_until IS NOT NULL THEN NULL')
    expect(q2).toContain('WHEN login_attempts.locked_until > now() THEN login_attempts.failed_count')
  })

  test('revokeSessionByTokenHash: UPDATE revoked_at + RETURNING', async () => {
    const { tag, calls } = makeMockSql((text) =>
      text.includes('UPDATE sessions') ? [{ id: 's-1' }] : [],
    )
    const store = createPgStore(tag)
    expect(await store.revokeSessionByTokenHash('h')).toBe(true)
    expect(calls[0].text).toContain('revoked_at = now()')
  })
})

/**
 * Mock SQL dengan `begin` yang meniru transaksi: statement di dalam fn
 * dicatat PENDING dan baru di-commit ke `calls` bila fn resolve; bila fn
 * throw, pending DIBUANG (rollback). Dipakai menguji atomisitas
 * recordLoginFailureBoth (putaran 7, LOW #2).
 */
function makeMockSqlTx(
  canned: (text: string) => unknown[] = () => [],
  failOn?: (text: string) => boolean,
) {
  const calls: MockCall[] = []
  let begins = 0
  let pending: MockCall[] | null = null
  const tag = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?')
    if (failOn?.(text)) return Promise.reject(new Error('DB hiccup (simulasi)'))
    const call = { text, values }
    if (pending) pending.push(call)
    else calls.push(call)
    return Promise.resolve(canned(text))
  }) as unknown as Sql
  ;(tag as unknown as Record<string, unknown>).begin = async (fn: (tx: unknown) => Promise<unknown>) => {
    begins++
    pending = []
    try {
      const out = await fn(tag)
      calls.push(...pending)
      return out
    } finally {
      pending = null
    }
  }
  return { tag, calls, begins: () => begins }
}

describe('auth: recordLoginFailureBoth atomik — SQL (mock, putaran 7, LOW #2)', () => {
  test('sukses -> kedua statement dalam SATU begin, kembalikan justLocked keduanya', async () => {
    const lockedAt = new Date(Date.now() + 900000).toISOString()
    const mock = makeMockSqlTx((text) =>
      text.includes('RETURNING failed_login_attempts')
        ? [{ failed_login_attempts: 5, locked_until: lockedAt }]
        : text.includes('RETURNING locked_until')
          ? [{ locked_until: lockedAt }]
          : [],
    )
    const store = createPgStore(mock.tag)
    const res = await store.recordLoginFailureBoth!('u-1', 'a@b.id')
    expect(res).toEqual({ userJustLocked: true, emailJustLocked: true })
    expect(mock.begins()).toBe(1)
    expect(mock.calls).toHaveLength(2)
    expect(mock.calls[0].text).toContain('UPDATE users')
    expect(mock.calls[1].text).toContain('INSERT INTO login_attempts')
  })

  test('statement kedua gagal -> yang pertama ikut batal (tidak ada yang commit)', async () => {
    const mock = makeMockSqlTx(
      (text) =>
        text.includes('RETURNING failed_login_attempts')
          ? [{ failed_login_attempts: 1, locked_until: null }]
          : [],
      (text) => text.includes('INSERT INTO login_attempts'),
    )
    const store = createPgStore(mock.tag)
    await expect(store.recordLoginFailureBoth!('u-1', 'a@b.id')).rejects.toThrow('DB hiccup')
    expect(mock.begins()).toBe(1)
    // Rollback: statement pertama (UPDATE users) TIDAK TERCATAT commit —
    // counter users tidak maju sendirian.
    expect(mock.calls).toHaveLength(0)
  })
})

// ---------- Store Postgres + sink audit: DB nyata (putaran 5) ----------
// Gate: hanya jalan bila Postgres test-DB terjangkau (harness). Tanpa DB,
// seluruh describe ini di-skip — logika yang sama sudah tercakup fake store
// di atas; yang diuji di sini adalah SINTAKS + SEMANTIK SQL yang sebenarnya.
const dbAvailable = await pingDb()

describe('auth: store Postgres — lockout kedaluwarsa (DB nyata, putaran 5)', () => {
  test.skipIf(!dbAvailable)(
    'users: 5 gagal -> kunci; kunci dimajukan 16 mnt -> 1 gagal = hitungan 1, 4 gagal lagi baru kunci',
    async () => {
      const sql = getSql()
      const userId = '13131313-1313-4131-8131-131313131313'
      const email = 'r5-lockout@demo.pnj.ac.id'
      const hash = await Bun.password.hash('Benar123!', { algorithm: 'bcrypt', cost: 10 })
      const store = createPgStore(sql)
      try {
        // Putaran 7 (L-6): PRE-CLEAN — run yang crash di tengah meninggalkan
        // baris users terkunci (hitungan 5) + login_attempts; tanpa ini,
        // run berikut gagal di asersi hitungan. Hapus dulu, baru INSERT.
        await sql`DELETE FROM sessions WHERE user_id = ${userId}`
        await sql`DELETE FROM pengguna_peran WHERE user_id = ${userId}`
        await sql`DELETE FROM users WHERE id = ${userId}`
        await sql`DELETE FROM login_attempts WHERE identifier = ${email}`
        await sql`
          INSERT INTO users (id, nama, email, password_hash, role_aktif)
          VALUES (${userId}, 'Uji Lockout R5', ${email}, ${hash}, 'mahasiswa')
          ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash`
        for (let i = 0; i < 4; i++) {
          expect((await store.recordLoginFailure(userId)).justLocked).toBe(false)
        }
        expect((await store.recordLoginFailure(userId)).justLocked).toBe(true)
        const [locked] = (await sql`SELECT failed_login_attempts, locked_until FROM users WHERE id = ${userId}`) as Array<{
          failed_login_attempts: number
          locked_until: string | null
        }>
        expect(locked?.failed_login_attempts).toBe(5)
        expect(locked?.locked_until).not.toBeNull()
        // Simulasikan kunci kedaluwarsa 16 menit (UPDATE langsung — test
        // DB, bukan jalur HTTP; service tidak punya "majukan waktu").
        await sql`UPDATE users SET locked_until = now() - interval '16 minutes' WHERE id = ${userId}`
        const after = await store.recordLoginFailure(userId)
        expect(after.justLocked).toBe(false)
        expect(after.lockedUntil).toBeNull()
        const [reset] = (await sql`SELECT failed_login_attempts, locked_until FROM users WHERE id = ${userId}`) as Array<{
          failed_login_attempts: number
          locked_until: string | null
        }>
        expect(reset?.failed_login_attempts).toBe(1)
        expect(reset?.locked_until).toBeNull()
        for (let i = 0; i < 3; i++) {
          expect((await store.recordLoginFailure(userId)).justLocked).toBe(false)
        }
        expect((await store.recordLoginFailure(userId)).justLocked).toBe(true)
      } finally {
        await sql`DELETE FROM sessions WHERE user_id = ${userId}`
        await sql`DELETE FROM pengguna_peran WHERE user_id = ${userId}`
        await sql`DELETE FROM users WHERE id = ${userId}`
      }
    },
  )

  test.skipIf(!dbAvailable)(
    'login_attempts: 5 gagal -> kunci; kunci dimajukan 16 mnt -> 1 gagal = tidak kunci, 4 gagal lagi baru kunci',
    async () => {
      const sql = getSql()
      const email = 'r5-tidak-ada@demo.pnj.ac.id'
      const store = createPgStore(sql)
      try {
        for (let i = 0; i < 4; i++) {
          expect(await store.recordLoginFailureByEmail(email)).toBe(false)
        }
        expect(await store.recordLoginFailureByEmail(email)).toBe(true)
        await sql`UPDATE login_attempts SET locked_until = now() - interval '16 minutes' WHERE identifier = ${email}`
        expect(await store.recordLoginFailureByEmail(email)).toBe(false)
        const [row] = (await sql`SELECT failed_count, locked_until FROM login_attempts WHERE identifier = ${email}`) as Array<{
          failed_count: number
          locked_until: string | null
        }>
        expect(row?.failed_count).toBe(1)
        expect(row?.locked_until).toBeNull()
        for (let i = 0; i < 3; i++) {
          expect(await store.recordLoginFailureByEmail(email)).toBe(false)
        }
        expect(await store.recordLoginFailureByEmail(email)).toBe(true)
      } finally {
        await sql`DELETE FROM login_attempts WHERE identifier = ${email}`
      }
    },
  )
})

describe('auth: recordLoginFailureBoth atomik — DB nyata (putaran 7, LOW #2)', () => {
  test.skipIf(!dbAvailable)(
    '5x recordLoginFailureBoth -> kedua counter terkunci di 5 bersama',
    async () => {
      const sql = getSql()
      const userId = '16161616-1616-4161-8161-161616161616'
      const email = 'r7-both@demo.pnj.ac.id'
      const hash = await Bun.password.hash('Benar123!', { algorithm: 'bcrypt', cost: 10 })
      const store = createPgStore(sql)
      try {
        // Pre-clean (L-6): sisa run yang crash meracuni hitungan.
        await sql`DELETE FROM sessions WHERE user_id = ${userId}`
        await sql`DELETE FROM pengguna_peran WHERE user_id = ${userId}`
        await sql`DELETE FROM users WHERE id = ${userId}`
        await sql`DELETE FROM login_attempts WHERE identifier = ${email}`
        await sql`
          INSERT INTO users (id, nama, email, password_hash, role_aktif)
          VALUES (${userId}, 'Uji Both R7', ${email}, ${hash}, 'mahasiswa')
          ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash`
        for (let i = 0; i < 4; i++) {
          expect(await store.recordLoginFailureBoth!(userId, email)).toEqual({
            userJustLocked: false,
            emailJustLocked: false,
          })
        }
        expect(await store.recordLoginFailureBoth!(userId, email)).toEqual({
          userJustLocked: true,
          emailJustLocked: true,
        })
        const [u] = (await sql`SELECT failed_login_attempts, locked_until FROM users WHERE id = ${userId}`) as Array<{
          failed_login_attempts: number
          locked_until: string | null
        }>
        expect(u?.failed_login_attempts).toBe(5)
        expect(u?.locked_until).not.toBeNull()
        const [a] = (await sql`SELECT failed_count, locked_until FROM login_attempts WHERE identifier = ${email}`) as Array<{
          failed_count: number
          locked_until: string | null
        }>
        expect(a?.failed_count).toBe(5)
        expect(a?.locked_until).not.toBeNull()
      } finally {
        await sql`DELETE FROM sessions WHERE user_id = ${userId}`
        await sql`DELETE FROM pengguna_peran WHERE user_id = ${userId}`
        await sql`DELETE FROM users WHERE id = ${userId}`
        await sql`DELETE FROM login_attempts WHERE identifier = ${email}`
      }
    },
  )
})

describe('auth: login gagal memakai recordLoginFailureBoth (putaran 7, LOW #2)', () => {
  test('login gagal memakai metode gabungan (bukan dua panggilan legacy)', async () => {
    const { app, store, user } = await buildApp()
    let combined = 0
    let legacyUsers = 0
    let legacyEmail = 0
    // Metode gabungan di test ini TIDAK mendelegasikan ke recordLoginFailure
    // / recordLoginFailureByEmail (implementasi FakeStore mendelegasikan —
    // spy di bawah akan menghitung panggilan internal itu juga). Ia
    // memanipulasi counter langsung, supaya spy legacy HANYA menghitung
    // panggilan LANGSUNG dari service.
    store.recordLoginFailureBoth = async (userId: string, email: string) => {
      combined++
      const u = store.users.find((x) => x.id === userId)!
      u.failedLoginAttempts += 1
      const key = email.toLowerCase()
      const r = store.loginAttempts.get(key) ?? { count: 0, lockedUntil: null }
      r.count += 1
      store.loginAttempts.set(key, r)
      return { userJustLocked: false, emailJustLocked: false }
    }
    const origU = store.recordLoginFailure.bind(store)
    store.recordLoginFailure = async (userId: string) => {
      legacyUsers++
      return origU(userId)
    }
    const origE = store.recordLoginFailureByEmail.bind(store)
    store.recordLoginFailureByEmail = async (email: string) => {
      legacyEmail++
      return origE(email)
    }
    const res = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'salah')
    expect(res.status).toBe(401)
    expect(combined).toBe(1)
    expect(legacyUsers).toBe(0)
    expect(legacyEmail).toBe(0)
    expect(user.failedLoginAttempts).toBe(1)
    expect(store.loginAttempts.get('mahasiswa@demo.pnj.ac.id')?.count).toBe(1)
  })

  test('store tanpa recordLoginFailureBoth -> fallback dua panggilan legacy tetap jalan', async () => {
    const { app, store, user } = await buildApp()
    // Meniru store lama yang tidak punya metode gabungan: FakeStore
    // mendeklarasikannya sebagai metode kelas (wajib di tipe), jadi
    // penugasan undefined langsung ditolak TS2322 — cast eksplisit ini
    // yang menirunya; service memeriksa keberadaan metode, bukan tipenya.
    store.recordLoginFailureBoth = undefined as unknown as typeof store.recordLoginFailureBoth
    const res = await loginReq(app, 'mahasiswa@demo.pnj.ac.id', 'salah')
    expect(res.status).toBe(401)
    expect(user.failedLoginAttempts).toBe(1)
    expect(store.loginAttempts.get('mahasiswa@demo.pnj.ac.id')?.count).toBe(1)
  })

  test('recordLoginFailureBoth throw -> login gagal TANPA counter maju sendirian', async () => {
    const { store, audit, user } = await buildApp()
    store.recordLoginFailureBoth = async () => {
      throw new Error('DB hiccup (simulasi)')
    }
    await expect(
      login(store, audit, { email: user.email, password: 'salah', ip: null, device: null }),
    ).rejects.toThrow('DB hiccup')
    expect(user.failedLoginAttempts).toBe(0)
    expect(store.loginAttempts.get(user.email.toLowerCase())).toBeUndefined()
  })
})

describe('auth: desync dua counter lockout — HTTP DB-nyata (putaran 6)', () => {
  test.skipIf(!dbAvailable)(
    '5x gagal user dikenal -> kedua counter terkunci di 5; majukan HANYA kunci users 16 mnt -> gagal ke-6 tetap 429 dari kunci identifier, hitungan TIDAK berubah',
    async () => {
      const sql = getSql()
      const userId = '15151515-1515-4151-8151-151515151515'
      const email = 'r6-desync@demo.pnj.ac.id'
      const password = 'Benar123!'
      const hash = await Bun.password.hash(password, { algorithm: 'bcrypt', cost: 10 })
      const store = createPgStore(sql)
      const app = new Elysia()
        .onError(({ error, set }) => {
          const status = error instanceof AppError ? error.status : 500
          const code = error instanceof AppError ? error.code : 'INTERNAL_ERROR'
          set.status = status
          return { error: { code, message: error instanceof Error ? error.message : 'Terjadi kesalahan' } }
        })
        .use(createAuthPlugin({ store, audit: pgAuditSink, appOrigin: '' }))
      const login = (pw: string) =>
        app.handle(
          new Request('http://localhost/api/v1/auth/login', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.98' },
            body: JSON.stringify({ email, password: pw }),
          }),
        )
      const counters = async () => {
        const [u] = (await sql`SELECT failed_login_attempts, locked_until FROM users WHERE id = ${userId}`) as Array<{
          failed_login_attempts: number
          locked_until: string | null
        }>
        const [a] = (await sql`SELECT failed_count, locked_until FROM login_attempts WHERE identifier = ${email}`) as Array<{
          failed_count: number
          locked_until: string | null
        }>
        return { users: u, byEmail: a }
      }
      try {
        // Putaran 7 (L-6): PRE-CLEAN — lihat test R5 di atas: tanpa ini,
        // baris users/login_attempts sisa run yang crash meracuni run
        // berikut (hitungan tidak mulai dari 0 -> status bukan
        // [401,401,401,401,429]).
        await sql`DELETE FROM sessions WHERE user_id = ${userId}`
        await sql`DELETE FROM pengguna_peran WHERE user_id = ${userId}`
        await sql`DELETE FROM users WHERE id = ${userId}`
        await sql`DELETE FROM login_attempts WHERE identifier = ${email}`
        await sql`
          INSERT INTO users (id, nama, email, password_hash, role_aktif)
          VALUES (${userId}, 'Uji Desync R6', ${email}, ${hash}, 'mahasiswa')
          ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash`
        await sql`
          INSERT INTO pengguna_peran (user_id, role, aktif)
          VALUES (${userId}, 'mahasiswa', true)
          ON CONFLICT DO NOTHING`
        // Reproduksi scanner putaran 6: 5× gagal -> [401,401,401,401,429].
        const statuses: number[] = []
        for (let i = 0; i < 5; i++) statuses.push((await login('salah')).status)
        expect(statuses).toEqual([401, 401, 401, 401, 429])
        // KEDUA counter harus terkunci di 5 — SEBELUM perbaikan, counter
        // identifier tertinggal di 4 dengan locked_until NULL (desync),
        // dan asersi ini yang gagal (bukti test menangkap bug).
        let c = await counters()
        expect(c.users?.failed_login_attempts).toBe(5)
        expect(c.users?.locked_until).not.toBeNull()
        expect(c.byEmail?.failed_count).toBe(5)
        expect(c.byEmail?.locked_until).not.toBeNull()
        // Majukan HANYA kunci users 16 menit — kunci identifier TIDAK
        // disentuh (test putaran 5 yang lama memajukan keduanya sehingga
        // hijau palsu). Kunci identifier masih berlaku, jadi gagal ke-6
        // TETAP 429 — tapi dari checkLoginLock di awal, BUKAN dari hitungan
        // yang naik lagi: kedua hitungan harus TETAP 5.
        await sql`UPDATE users SET locked_until = now() - interval '16 minutes' WHERE id = ${userId}`
        expect((await login('salah')).status).toBe(429)
        c = await counters()
        expect(c.users?.failed_login_attempts).toBe(5)
        expect(c.byEmail?.failed_count).toBe(5)
        expect(c.byEmail?.locked_until).not.toBeNull()
      } finally {
        await sql`DELETE FROM sessions WHERE user_id = ${userId}`
        await sql`DELETE FROM pengguna_peran WHERE user_id = ${userId}`
        await sql`DELETE FROM users WHERE id = ${userId}`
        await sql`DELETE FROM login_attempts WHERE identifier = ${email}`
      }
    },
  )
})

describe('auth: sink audit pgAuditSink — LOGIN_FAILED + LOGIN_SUCCESS mendarat di audit_log (DB nyata, putaran 5)', () => {
  test.skipIf(!dbAvailable)(
    'login gagal (user dikenal + email tak dikenal) + login sukses -> 3 baris audit_log',
    async () => {
      const sql = getSql()
      const userId = '14141414-1414-4141-8141-141414141414'
      const email = 'r5-audit@demo.pnj.ac.id'
      const password = 'Benar123!'
      const hash = await Bun.password.hash(password, { algorithm: 'bcrypt', cost: 10 })
      // IP khas TEST-NET-3 — unik per run (putaran 6) supaya baris audit
      // LOGIN_FAILED email-tak-dikenal bisa diidentifikasi pasti dan tidak
      // menumpuk antar re-run (audit_log append-only; asersi exact-count
      // lama `toBe(1)` gagal `Received: 4` pada run ulang).
      const probeIp = `203.0.113.${150 + Math.floor(Math.random() * 90)}`
      const store = createPgStore(sql)
      const app = new Elysia()
        .onError(({ error, set }) => {
          const status = error instanceof AppError ? error.status : 500
          const code = error instanceof AppError ? error.code : 'INTERNAL_ERROR'
          set.status = status
          return { error: { code, message: error instanceof Error ? error.message : 'Terjadi kesalahan' } }
        })
        .use(createAuthPlugin({ store, audit: pgAuditSink, appOrigin: '' }))
      const login = (em: string, pw: string) =>
        app.handle(
          new Request('http://localhost/api/v1/auth/login', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'cf-connecting-ip': probeIp },
            body: JSON.stringify({ email: em, password: pw }),
          }),
        )
      try {
        // Putaran 7 (L-6): PRE-CLEAN — lihat test R5 di atas. Email kedua
        // (tak dikenal) ikut dibersihkan supaya hitungan identifier-nya
        // mulai dari 0.
        await sql`DELETE FROM sessions WHERE user_id = ${userId}`
        await sql`DELETE FROM pengguna_peran WHERE user_id = ${userId}`
        await sql`DELETE FROM users WHERE id = ${userId}`
        await sql`DELETE FROM login_attempts WHERE identifier = ${email}`
        await sql`DELETE FROM login_attempts WHERE identifier = 'r5-tidak-ada@demo.pnj.ac.id'`
        await sql`
          INSERT INTO users (id, nama, email, password_hash, role_aktif)
          VALUES (${userId}, 'Uji Audit R5', ${email}, ${hash}, 'mahasiswa')
          ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash`
        await sql`
          INSERT INTO pengguna_peran (user_id, role, aktif)
          VALUES (${userId}, 'mahasiswa', true)
          ON CONFLICT DO NOTHING`
        // Delta sebelum/sesudah (putaran 6): audit_log append-only dan
        // harness berjalan bersamaan — exact-count rapuh terhadap baris
        // dari run lain; yang dipin adalah TEPAT SATU baris baru dari
        // percobaan di test ini.
        const countUnknown = async () =>
          (
            (await sql`
              SELECT COUNT(*)::int AS n FROM audit_log
              WHERE aksi = 'LOGIN_FAILED' AND entitas = 'auth'
                AND aktor_id IS NULL AND entitas_id IS NULL AND ip_address = ${probeIp}::inet
            `) as Array<{ n: number }>
          )[0]?.n ?? 0
        const beforeUnknown = await countUnknown()
        expect((await login(email, 'salah')).status).toBe(401)
        expect((await login('r5-tidak-ada@demo.pnj.ac.id', 'salah')).status).toBe(401)
        expect((await login(email, password)).status).toBe(200)
        // LOGIN_FAILED user dikenal — terikat entitas_id = user ini.
        const [failedKnown] = (await sql`
          SELECT COUNT(*)::int AS n FROM audit_log
          WHERE aksi = 'LOGIN_FAILED' AND entitas = 'auth' AND entitas_id = ${userId}::uuid
        `) as Array<{ n: number }>
        expect(failedKnown?.n).toBeGreaterThanOrEqual(1)
        // LOGIN_FAILED email tak dikenal — aktor NULL (butuh migrasi 014);
        // diidentifikasi pasti lewat IP probe yang khas + delta.
        expect((await countUnknown()) - beforeUnknown).toBe(1)
        // LOGIN_SUCCESS — terikat entitas_id = user ini.
        const [success] = (await sql`
          SELECT COUNT(*)::int AS n FROM audit_log
          WHERE aksi = 'LOGIN_SUCCESS' AND entitas = 'auth' AND entitas_id = ${userId}::uuid
        `) as Array<{ n: number }>
        expect(success?.n).toBeGreaterThanOrEqual(1)
      } finally {
        await sql`DELETE FROM sessions WHERE user_id = ${userId}`
        await sql`DELETE FROM pengguna_peran WHERE user_id = ${userId}`
        await sql`DELETE FROM users WHERE id = ${userId}`
        await sql`DELETE FROM login_attempts WHERE identifier = ${email}`
        await sql`DELETE FROM login_attempts WHERE identifier = 'r5-tidak-ada@demo.pnj.ac.id'`
      }
    },
  )
})
