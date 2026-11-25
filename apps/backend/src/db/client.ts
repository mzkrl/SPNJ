// SuperPNJ — apps/backend/src/db/client.ts — koneksi Postgres (LAZY) + Drizzle.
// Pool MAKS. 5 koneksi (D-8, panduan §2b butir 5–6; disepakati Claude + Gemini).
// Satu proses backend saja. JANGAN ubah shared_buffers / max_connections /
// work_mem instance bersama — Postgres di VPS adalah service bersama.
//
// LAZY: pool TIDAK dibuat di top-level modul — baru di dalam getSql()/getDb()
// (panduan §2a butir 5: koneksi DB dibuat lazy, di dalam fungsi getDb() /
// saat onStart). Jangan pernah menjalankan query di top-level saat import.
//
// Advisory lock: JANGAN di dalam sql.begin() — sql.begin() memakai pooled
// connection, BUKAN satu koneksi, sehingga pg_advisory_xact_lock tidak
// bekerja seperti yang dimaksud (panduan §2f butir 2). Pola benar:
//   const conn = await getSql().reserve()
//   try { ... } finally { conn.release() }
// Helper withAdvisoryLock() di bawah sudah membungkus pola itu — pakai helper
// ini untuk throttle login (§2f) dan semua lock per-identifier lainnya.
// Di dalam sql.begin(), advisory lock hanya berlaku dalam scope transaksi itu.

import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { env } from '../env'
import * as schema from './schema'

export type Sql = ReturnType<typeof postgres>
export type Db = ReturnType<typeof drizzle<typeof schema>>

let sqlClient: Sql | null = null
let dbClient: Db | null = null

/** Client postgres.js mentah (template literal SQL). Dibuat lazy, maks. 5 koneksi. */
export function getSql(): Sql {
  if (!sqlClient) {
    sqlClient = postgres(env.databaseUrl, {
      // Peran runtime: superpnj_app (hanya DML; BUKAN superpnj_owner).
      max: 5, // pool maks. 5 — D-8
      idle_timeout: 30,
      connect_timeout: 5,
    })
  }
  return sqlClient
}

/** Client Drizzle (dipakai semua service). Dibuat lazy — jangan panggil di top-level. */
export function getDb(): Db {
  if (!dbClient) dbClient = drizzle(getSql(), { schema })
  return dbClient
}

/** Cek koneksi (dipakai /health/ready). */
export async function pingDb(): Promise<boolean> {
  try {
    await getSql()`SELECT 1`
    return true
  } catch {
    return false
  }
}

/**
 * Advisory lock per kunci (mis. identifier throttle login) pada SATU koneksi
 * yang di-reserve — lock dilepas otomatis saat transaksi commit/rollback
 * (pg_advisory_xact_lock) dan koneksi dikembalikan ke pool di finally.
 * JANGAN memanggil helper ini dari dalam sql.begin() lain.
 */
export async function withAdvisoryLock<T>(
  key: number | bigint,
  fn: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T> {
  const conn = await getSql().reserve()
  try {
    // `key` bigint TIDAK BISA jadi parameter template postgres.js
    // (SerializableParameter tidak memuat bigint — TS2769), jadi dikirim
    // sebagai string + cast ::bigint di SQL.
    const keyText = typeof key === 'bigint' ? key.toString() : String(key)
    const result = await conn.begin(async (tx: postgres.TransactionSql) => {
      await tx`SELECT pg_advisory_xact_lock(${keyText}::bigint)`
      return await fn(tx)
    })
    return result as T
  } finally {
    conn.release()
  }
}
