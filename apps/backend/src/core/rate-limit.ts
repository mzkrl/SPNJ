// SuperPNJ — core/rate-limit.ts — rate limiting LOGIN manual via Postgres (D-3).
// elysia-rate-limit@^5.1.2 adalah pilihan utama (spike S-4) — file ini adalah
// FALLBACK bila 5.1.2 gagal di spike E-07 (middleware onBeforeHandle ±40 baris).
// Aturan:
// - Simpan di Postgres, BUKAN memory — lock harus selamat dari restart proses.
// - Lock per identifier (email, lowercase), BUKAN per baris users — email yang
//   tidak ada pun ikut terkunci (tidak membocorkan apakah akun terdaftar).
// - 5x salah -> kunci 15 menit. Pesan gagal GENERIK ("Email atau password salah").
// - Dummy hash untuk email yang tidak ada (samakan waktu respons).
// - Advisory lock per identifier — PENTING: pakai sql.reserve() (satu koneksi),
//   BUKAN sql.begin() (pooled — advisory lock tidak bekerja seperti dimaksud).
//   Koreksi Claude atas jawaban pertamanya, 25 Nov 2026.

import { getSql } from './db'
import { verifyPassword } from './auth'

export const MAX_ATTEMPTS = 5
export const LOCK_MINUTES = 15

// Dibuat sekali di Sprint 0 (bukan di tiap request):
// const DUMMY_HASH = await Bun.password.hash('dummy-panjang-acak', { algorithm: 'bcrypt', cost: 10 })
let dummyHash: string | null = null
export async function getDummyHash(): Promise<string> {
  if (!dummyHash) dummyHash = await Bun.password.hash('dummy-panjang-acak', { algorithm: 'bcrypt', cost: 10 })
  return dummyHash
}

export interface LoginCheck {
  locked: boolean
  retryAfterSec?: number
}

/** Cek apakah identifier sedang terkunci. */
export async function checkLoginLock(identifier: string): Promise<LoginCheck> {
  const sql = getSql()
  const [row] = await sql`
    SELECT ceil(extract(epoch FROM locked_until - now()))::int AS retry
    FROM login_attempts WHERE identifier = ${identifier} AND locked_until > now()`
  if (row) return { locked: true, retryAfterSec: row.retry as number }
  return { locked: false }
}

/** Catat kegagalan; kunci bila mencapai MAX_ATTEMPTS. Return true bila baru terkunci. */
export async function recordLoginFailure(identifier: string): Promise<boolean> {
  const sql = getSql()
  const [r] = await sql`
    INSERT INTO login_attempts (identifier, failed_count) VALUES (${identifier}, 1)
    ON CONFLICT (identifier) DO UPDATE SET
      failed_count = login_attempts.failed_count + 1,
      locked_until = CASE WHEN login_attempts.failed_count + 1 >= ${MAX_ATTEMPTS}
                          THEN now() + make_interval(mins => ${LOCK_MINUTES}) END
    RETURNING locked_until`
  return r?.locked_until != null
}

/** Bersihkan catatan gagal setelah login sukses. */
export async function clearLoginFailures(identifier: string): Promise<void> {
  await getSql()`DELETE FROM login_attempts WHERE identifier = ${identifier}`
}

/**
 * Verifikasi login dengan advisory lock per identifier (serialisasi percobaan
 * paralel untuk email yang sama). Pola benar: sql.reserve(), BUKAN sql.begin().
 */
export async function verifyLogin(
  identifier: string,
  password: string,
  storedHash: string | null,
): Promise<{ ok: boolean; locked: boolean }> {
  const sql = getSql()
  const conn = await sql.reserve()
  try {
    await conn`SELECT pg_advisory_xact_lock(hashtext(${identifier}))`
    const lock = await checkLoginLock(identifier)
    if (lock.locked) return { ok: false, locked: true }
    const ok = await verifyPassword(password, storedHash ?? (await getDummyHash()))
    if (!ok) {
      const justLocked = await recordLoginFailure(identifier)
      return { ok: false, locked: justLocked }
    }
    await clearLoginFailures(identifier)
    return { ok: true, locked: false }
  } finally {
    conn.release()
  }
}
