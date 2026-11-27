// SuperPNJ — src/core/auth/session.ts — AuthStore di Postgres (D-9).
// Skema minimal tabel `sessions` (migrasi 002-reservations-sessions.sql):
//   id, user_id, token_hash TEXT UNIQUE (SHA-256 hex), active_role role_enum,
//   ip INET, device TEXT (<=255), created_at, expires_at, revoked_at.
// JANGAN kolom JSON `data`, JANGAN refresh_token_hash (D-9).
// Token mentah TIDAK PERNAH disimpan — hanya sha256Hex(token).
//
// Catatan: `createSession` memakai SATU transaksi: DELETE session lama +
// INSERT session baru (rotasi atomik, A-05). Audit TIDAK ditulis di transaksi
// yang sama dari sini — audit ditulis best-effort dari service/index.ts
// (alasan: audit yang gagal tidak boleh membatalkan login; kolom audit sudah
// diselaraskan ke skema kanonik — lihat catatan di index.ts).

import type { Sql } from 'postgres'
import { getSql } from '../db'
import { randomSessionToken, sha256Hex } from '../crypto'
import { MAX_FAILED_LOGINS, LOCKOUT_MINUTES, SESSION_MAX_AGE_SECONDS } from './service'
import type {
  AuthStore,
  CreateSessionInput,
  LoginFailureBothResult,
  LoginFailureResult,
  OwnedRole,
  Role,
  SessionContext,
  UserRow,
} from './types'

function toUserRow(r: Record<string, unknown>): UserRow {
  return {
    id: r.id as string,
    nama: r.nama as string,
    email: r.email as string,
    passwordHash: r.password_hash as string,
    roleAktif: r.role_aktif as Role,
    isActive: r.is_active as boolean,
    failedLoginAttempts: (r.failed_login_attempts as number) ?? 0,
    lockedUntil: r.locked_until ? new Date(r.locked_until as string) : null,
  }
}

function toSessionContext(r: Record<string, unknown>): SessionContext {
  const roles = (r.roles as Array<Record<string, unknown>> | null) ?? []
  return {
    sessionId: r.session_id as string,
    userId: r.user_id as string,
    userNama: r.nama as string,
    userEmail: r.email as string,
    activeRole: r.active_role as Role,
    roles: roles.map((x) => ({
      role: x.role as Role,
      konteksType: (x.konteks_type as string | null) ?? null,
      konteksId: (x.konteks_id as string | null) ?? null,
    })),
    expiresAt: new Date(r.expires_at as string),
  }
}

/**
 * Pencatat gagal per baris users — dipakai recordLoginFailure (langsung)
 * maupun recordLoginFailureBoth (di dalam sql.begin). `db` adalah pool
 * `sql` ATAU client transaksi `tx` (postgres.js: keduanya bisa dipakai
 * sebagai tag template; tx dicast `as unknown as Sql` di pemanggil —
 * pola yang sama dipakai auditWrite/notifications untuk tx).
 * Semantik (putaran 5): kunci kedaluwarsa -> hitungan mulai dari 1;
 * masih terkunci -> hitungan + kunci tidak berubah (tidak diperpanjang).
 */
async function recordFailureUsers(db: Sql, userId: string): Promise<LoginFailureResult> {
  // Putaran 5 — reset hitungan bila kunci LAMA sudah kedaluwarsa: tanpa
  // cabang ini, 1 password salah setelah lockout kedaluwarsa langsung
  // mengunci lagi 15 menit (lockout-DoS murah). Semantik CASE:
  // - masih terkunci (locked_until > now()): hitungan + kunci TIDAK
  //   berubah — percobaan gagal saat terkunci tidak memperpanjang kunci;
  // - kunci sudah kedaluwarsa: hitungan mulai lagi dari 1, kunci dibersihkan;
  // - belum pernah terkunci: +1, kunci bila mencapai MAX_FAILED_LOGINS.
  // Semua ekspresi SET memakai nilai baris LAMA (aturan UPDATE Postgres).
  const rows = (await db`
    UPDATE users
    SET failed_login_attempts = CASE
          WHEN locked_until > now() THEN failed_login_attempts
          WHEN locked_until IS NOT NULL THEN 1
          ELSE failed_login_attempts + 1 END,
        locked_until = CASE
          WHEN locked_until > now() THEN locked_until
          WHEN locked_until IS NOT NULL THEN NULL
          WHEN failed_login_attempts + 1 >= ${MAX_FAILED_LOGINS}
          THEN now() + (${LOCKOUT_MINUTES} || ' minutes')::interval
          ELSE locked_until END,
        updated_at = now()
    WHERE id = ${userId}
    RETURNING failed_login_attempts, locked_until
  `) as Record<string, unknown>[]
  const row = rows[0]
  const failed = (row?.failed_login_attempts as number) ?? 0
  const lockedUntil = row?.locked_until ? new Date(row.locked_until as string) : null
  return { justLocked: failed >= MAX_FAILED_LOGINS && !!lockedUntil, lockedUntil }
}

/**
 * Pencatat gagal per identifier — dipakai recordLoginFailureByEmail
 * (langsung) maupun recordLoginFailureBoth (di dalam sql.begin).
 * Semantik SAMA dengan recordFailureUsers di atas (putaran 5).
 */
async function recordFailureEmail(db: Sql, email: string): Promise<boolean> {
  const rows = (await db`
    INSERT INTO login_attempts (identifier, failed_count) VALUES (${email}, 1)
    ON CONFLICT (identifier) DO UPDATE SET
      failed_count = CASE
        WHEN login_attempts.locked_until > now() THEN login_attempts.failed_count
        WHEN login_attempts.locked_until IS NOT NULL THEN 1
        ELSE login_attempts.failed_count + 1 END,
      locked_until = CASE
        WHEN login_attempts.locked_until > now() THEN login_attempts.locked_until
        WHEN login_attempts.locked_until IS NOT NULL THEN NULL
        WHEN login_attempts.failed_count + 1 >= ${MAX_FAILED_LOGINS}
        THEN now() + (${LOCKOUT_MINUTES} || ' minutes')::interval
        ELSE NULL END
    RETURNING locked_until
  `) as Record<string, unknown>[]
  return rows[0]?.locked_until != null
}

/** Store Postgres. `sql` bisa di-inject (dipakai test SQL dengan mock tag). */
export function createPgStore(sql: Sql = getSql()): AuthStore {
  return {
    async findUserByEmail(email: string): Promise<UserRow | null> {
      const rows = (await sql`
        SELECT id, nama, email, password_hash, role_aktif, is_active,
               failed_login_attempts, locked_until
        FROM users WHERE email = ${email}
      `) as Record<string, unknown>[]
      return rows[0] ? toUserRow(rows[0]) : null
    },

    async listRoles(userId: string): Promise<OwnedRole[]> {
      const rows = (await sql`
        SELECT role, konteks_type, konteks_id
        FROM pengguna_peran WHERE user_id = ${userId} AND aktif
        ORDER BY created_at
      `) as Record<string, unknown>[]
      return rows.map((r) => ({
        role: r.role as Role,
        konteksType: (r.konteks_type as string | null) ?? null,
        konteksId: (r.konteks_id as string | null) ?? null,
      }))
    },

    async createSession(input: CreateSessionInput): Promise<{ token: string; expiresAt: Date }> {
      const token = randomSessionToken()
      const tokenHash = sha256Hex(token)
      const maxAge = input.maxAgeSeconds ?? SESSION_MAX_AGE_SECONDS
      const expiresAt = new Date(Date.now() + maxAge * 1000)
      // Rotasi atomik: hapus session lama user, lalu buat yang baru.
      await sql.begin(async (tx) => {
        await tx`DELETE FROM sessions WHERE user_id = ${input.userId}`
        await tx`
          INSERT INTO sessions (user_id, token_hash, active_role, ip, device, expires_at)
          VALUES (${input.userId}, ${tokenHash}, ${input.activeRole},
                  ${input.ip}::inet, ${input.device}, ${expiresAt})
        `
      })
      return { token, expiresAt }
    },

    // Putaran 6 — login sukses atomik: rotasi sesi + reset hitungan gagal
    // users + hapus catatan gagal identifier dalam SATU transaksi. Bila
    // salah satu langkah gagal, TIDAK ADA yang commit — tidak ada sesi yatim
    // yang tokennya tidak pernah sampai ke klien (service.ts butir 5).
    async createSessionAndRecordSuccess(
      input: CreateSessionInput,
      email: string,
    ): Promise<{ token: string; expiresAt: Date }> {
      const token = randomSessionToken()
      const tokenHash = sha256Hex(token)
      const maxAge = input.maxAgeSeconds ?? SESSION_MAX_AGE_SECONDS
      const expiresAt = new Date(Date.now() + maxAge * 1000)
      await sql.begin(async (tx) => {
        await tx`DELETE FROM sessions WHERE user_id = ${input.userId}`
        await tx`
          INSERT INTO sessions (user_id, token_hash, active_role, ip, device, expires_at)
          VALUES (${input.userId}, ${tokenHash}, ${input.activeRole},
                  ${input.ip}::inet, ${input.device}, ${expiresAt})
        `
        await tx`
          UPDATE users
          SET failed_login_attempts = 0, locked_until = NULL, last_login_at = now()
          WHERE id = ${input.userId}
        `
        await tx`DELETE FROM login_attempts WHERE identifier = ${email}`
      })
      return { token, expiresAt }
    },

    async findSessionByTokenHash(tokenHash: string): Promise<SessionContext | null> {
      const rows = (await sql`
        SELECT s.id AS session_id, s.user_id, s.active_role, s.expires_at,
               u.nama, u.email,
               COALESCE(jsonb_agg(
                 jsonb_build_object('role', pp.role,
                                    'konteks_type', pp.konteks_type,
                                    'konteks_id', pp.konteks_id)
               ) FILTER (WHERE pp.role IS NOT NULL), '[]') AS roles
        FROM sessions s
        JOIN users u ON u.id = s.user_id AND u.is_active
        LEFT JOIN pengguna_peran pp ON pp.user_id = u.id AND pp.aktif
        WHERE s.token_hash = ${tokenHash}
          AND s.expires_at > now()
          AND s.revoked_at IS NULL
        GROUP BY s.id, s.user_id, s.active_role, s.expires_at, u.nama, u.email
      `) as Record<string, unknown>[]
      return rows[0] ? toSessionContext(rows[0]) : null
    },

    async revokeSessionByTokenHash(tokenHash: string): Promise<boolean> {
      const rows = (await sql`
        UPDATE sessions SET revoked_at = now()
        WHERE token_hash = ${tokenHash} AND revoked_at IS NULL
        RETURNING id
      `) as unknown as unknown[]
      return rows.length > 0
    },

    async updateSessionRole(sessionId: string, role: Role): Promise<void> {
      await sql`
        UPDATE sessions SET active_role = ${role}
        WHERE id = ${sessionId} AND revoked_at IS NULL AND expires_at > now()
      `
    },

    async recordLoginSuccess(userId: string): Promise<void> {
      await sql`
        UPDATE users
        SET failed_login_attempts = 0, locked_until = NULL, last_login_at = now()
        WHERE id = ${userId}
      `
    },

    async recordLoginFailure(userId: string): Promise<LoginFailureResult> {
      return recordFailureUsers(sql, userId)
    },

    // Putaran 7 — kedua counter gagal dalam SATU transaksi: bila statement
    // kedua gagal, statement pertama ikut batal (rollback) — tidak ada
    // counter yang maju sendirian (residual desync putaran 6).
    async recordLoginFailureBoth(userId: string, email: string): Promise<LoginFailureBothResult> {
      return await sql.begin(async (tx) => {
        const db = tx as unknown as Sql
        const userRes = await recordFailureUsers(db, userId)
        const emailLocked = await recordFailureEmail(db, email)
        return { userJustLocked: userRes.justLocked, emailJustLocked: emailLocked }
      })
    },

    // ---- Lockout per identifier (A-03) — SATU-SATUNYA implementasi lockout
    // yang dipakai produksi (putaran 5: core/rate-limit.ts + fungsi DB di
    // lib/rate-limit.ts dihapus — tiga implementasi paralel adalah dead code
    // yang rawan drift). Identifier = email lowercase.
    async checkLoginLock(email: string): Promise<{ locked: boolean; retryAfterSec?: number }> {
      const rows = (await sql`
        SELECT ceil(extract(epoch FROM locked_until - now()))::int AS retry
        FROM login_attempts WHERE identifier = ${email} AND locked_until > now()
      `) as Record<string, unknown>[]
      const row = rows[0]
      if (row) return { locked: true, retryAfterSec: (row.retry as number) ?? undefined }
      return { locked: false }
    },

    async recordLoginFailureByEmail(email: string): Promise<boolean> {
      return recordFailureEmail(sql, email)
    },

    async clearLoginFailuresByEmail(email: string): Promise<void> {
      await sql`DELETE FROM login_attempts WHERE identifier = ${email}`
    },
  }
}

/** Store default (dipakai plugin produksi di index.ts). */
export const pgStore: AuthStore = createPgStore()
