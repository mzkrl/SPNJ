// SuperPNJ — Modul API Keys — service.ts.
// Implementasi kontrak `ApiKeysService` di ./routes.ts.
// Satu-satunya penulis tabel `api_keys` dari modul ini.
//
// ATURAN YANG DITEGAKKAN FILE INI:
// - Raw key TIDAK PERNAH disimpan / dikembalikan di luar respons create:
//   yang disimpan hanya key_hash (SHA-256) + key_prefix. list/revoke
//   mengembalikan metadata saja — TIDAK ADA field key/key_hash.
// - Batas: maks 5 key AKTIF per user (revoked_at NULL + belum kedaluwarsa)
//   -> 409 CONFLICT_DETECTED; maks 10 pembuatan per jam per user (hitung
//   baris created_at 1 jam terakhir, termasuk yang sudah dicabut —
//   pembuatanlah yang di-rate-limit) -> 429 RATE_LIMITED. Rate-limit
//   dicek DULU supaya penyalahgunaan pembuatan langsung tertahan.
//   Counter dihitung dari TABEL (bukan in-memory takeFromWindow): selamat
//   dari restart proses dan konsisten di semua instance.
// - Revoke idempotent: mencabut key yang sudah dicabut tetap 200 dengan
//   baris yang sama. Revoke HANYA pemilik atau super_admin; di luar itu
//   null -> 404 (IDOR tidak membocorkan keberadaan key — sama seperti
//   getLoan library).
// - Kedaluwarsa (putaran 10): create menerima expires_at opsional (masa
//   depan, maks 1 tahun — validateExpiresAt); null = tidak pernah
//   kedaluwarsa, dan key lama tanpa expires_at tetap berlaku (keputusan
//   desain yang didokumentasikan di routes detail + OpenAPI).
// - Audit: create + revoke menulis audit_log DALAM transaksi yang sama
//   dengan mutasinya (P0-05) — aksi 'API_KEY_CREATED' / 'API_KEY_REVOKED'
//   + entitas 'api_keys' sudah terdaftar di core/audit.ts.

import { getSql } from '../../core/db'
import { write as writeAudit, type AuditAction, type AuditEntity, type AuditTx } from '../../core/audit'
import { generateApiKey } from '../../core/api-keys-auth'
import { AppError, mapPgError } from '../../errors'
import type { ApiKeyCreatedDTO, ApiKeyMetaDTO, ApiKeysService, ServiceAuth } from './routes'

/** Cast tx postgres.js (punya .savepoint) ke tipe template-tag Core. */
const asAuditTx = (tx: unknown): AuditTx => tx as AuditTx

/** Maksimal key AKTIF (belum dicabut + belum kedaluwarsa) per user. */
export const MAX_KUNCI_AKTIF = 5
/** Maksimal pembuatan key per jam per user (dihitung dari tabel). */
export const MAX_BUAT_PER_JAM = 10
/** Batas daftar: satu user tidak pernah punya lebih dari ini baris (aman). */
const LIST_LIMIT = 100

/** Maksimal masa berlaku key baru: 1 tahun dari sekarang (putaran 10). */
export const MAX_KEY_TTL_MS = 365 * 24 * 3600_000

/**
 * Validasi expires_at opsional (putaran 10, temuan security #3 — kolom
 * expires_at ada + dicek di core/api-keys-auth.ts, tapi create tidak
 * pernah mengisinya; putaran 11, LOW-5 — Date.parse longgar DICABUT).
 * null/undefined = tidak pernah kedaluwarsa (key lama tanpa expires_at
 * tetap berlaku — keputusan desain). Bila diisi: harus ISO 8601 KETAT —
 * `YYYY-MM-DD` (date-only) ATAU datetime lengkap DENGAN zona (`Z` atau
 * `±HH:MM`); format lain (`tomorrow`, `2026/12/31`, `31-12-2026`,
 * datetime tanpa zona) -> 400 VALIDATION_ERROR. Date-only ditafsirkan
 * sebagai AKHIR HARI WIB 23:59:59+07:00 (bukan UTC midnight = 07:00 WIB —
 * perangkap lama Date.parse). Harus di masa depan dan maks 1 tahun dari
 * sekarang — selain itu 400 VALIDATION_ERROR. Kembalikan ISO string
 * (UTC, `Z`) atau null.
 */
const ISO_DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const ISO_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})$/

function isRealCalendarDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] as number
  return d <= daysInMonth
}

export function validateExpiresAt(expiresAt: string | null | undefined): string | null {
  if (expiresAt === undefined || expiresAt === null || expiresAt === '') return null
  const input = String(expiresAt)
  let ms: number
  const dateOnly = ISO_DATE_ONLY_RE.exec(input)
  if (dateOnly) {
    // Date-only = akhir hari WIB 23:59:59+07:00 (bukan UTC midnight).
    const y = Number(dateOnly[1])
    const m = Number(dateOnly[2])
    const d = Number(dateOnly[3])
    if (!isRealCalendarDate(y, m, d)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'expires_at harus tanggal ISO 8601 yang valid (YYYY-MM-DD)')
    }
    ms = Date.parse(`${input}T23:59:59+07:00`)
  } else {
    const dt = ISO_DATETIME_RE.exec(input)
    if (!dt) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'expires_at harus ISO 8601: YYYY-MM-DD (diartikan akhir hari WIB 23:59:59) atau datetime lengkap dengan zona (mis. 2026-12-31T23:59:59Z)',
      )
    }
    const y = Number(dt[1])
    const m = Number(dt[2])
    const d = Number(dt[3])
    const hh = Number(dt[4])
    const mm = Number(dt[5])
    const ss = dt[6] === undefined ? 0 : Number(dt[6])
    if (!isRealCalendarDate(y, m, d) || hh > 23 || mm > 59 || ss > 59) {
      throw new AppError(400, 'VALIDATION_ERROR', 'expires_at harus tanggal ISO 8601 yang valid')
    }
    ms = Date.parse(input)
  }
  if (Number.isNaN(ms)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'expires_at harus tanggal ISO 8601 yang valid')
  }
  if (ms <= Date.now()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'expires_at harus tanggal di masa depan')
  }
  if (ms - Date.now() > MAX_KEY_TTL_MS) {
    throw new AppError(400, 'VALIDATION_ERROR', 'expires_at maksimal 1 tahun dari sekarang')
  }
  return new Date(ms).toISOString()
}

function iso(v: unknown): string | null {
  if (v == null) return null
  if (v instanceof Date) return v.toISOString()
  return String(v)
}

interface ApiKeyRow {
  id: string
  nama: string
  key_prefix: string
  expires_at: Date | string | null
  last_used_at: Date | string | null
  revoked_at: Date | string | null
  created_at: Date | string
}

function toMetaDTO(r: ApiKeyRow): ApiKeyMetaDTO {
  return {
    id: r.id,
    nama: r.nama,
    key_prefix: r.key_prefix,
    expires_at: iso(r.expires_at),
    last_used_at: iso(r.last_used_at),
    revoked_at: iso(r.revoked_at),
    created_at: iso(r.created_at) ?? '',
  }
}

const META_COLUMNS = `
  id, nama, key_prefix, expires_at, last_used_at, revoked_at, created_at
`

export const apiKeysService: ApiKeysService = {
  // --- POST /api/v1/api-keys — buat key (key lengkap hanya di sini) ---
  async createApiKey(auth, input) {
    const nama = input.nama.trim()
    if (nama.length < 1 || nama.length > 100) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Nama kunci API harus 1–100 karakter')
    }
    // Kedaluwarsa opsional — validasi SEBELUM transaksi (tidak butuh lock).
    const expiresAtIso = validateExpiresAt(input.expiresAt ?? null)
    const sql = getSql()
    // Cek batas + INSERT + audit dalam SATU transaksi dengan lock per-user
    // (Fase 2, putaran 1): `SELECT ... FOR UPDATE` pada baris users
    // menyeragamkan pembuatan key satu user — dua request bersamaan tidak
    // bisa sama-sama lolos cek "maks 5 aktif / 10 per jam" lalu INSERT.
    // Key DIBANGKITKAN DI DALAM transaksi, SETELAH cek batas (Fase 2,
    // putaran 2): key yang dibangkitkan sebelum transaksi terbuang sia-sia
    // bila cek batas melempar. Kegagalan DB dibungkus mapPgError (kode
    // Postgres -> AppError); AppError dari cek batas (429/409) diteruskan
    // apa adanya oleh mapPgError.
    const { created: row, key } = await sql
      .begin(async (tx) => {
        // Lock baris user (harus ada — FK api_keys.user_id). Bila user tidak
        // ada, INSERT di bawah gagal FK seperti sebelumnya.
        await tx`SELECT id FROM users WHERE id = ${auth.userId} FOR UPDATE`
        // 1. Rate-limit pembuatan (dihitung dari tabel — selamat dari restart).
        const dibuat = (await tx`
          SELECT count(*)::int AS n FROM api_keys
          WHERE user_id = ${auth.userId} AND created_at > now() - interval '1 hour'`) as Array<{ n: number }>
        if ((dibuat[0]?.n ?? 0) >= MAX_BUAT_PER_JAM) {
          throw new AppError(
            429,
            'RATE_LIMITED',
            'Terlalu banyak pembuatan kunci API. Coba lagi nanti.',
          )
        }
        // 2. Batas key aktif (revoked_at NULL + belum kedaluwarsa).
        const aktif = (await tx`
          SELECT count(*)::int AS n FROM api_keys
          WHERE user_id = ${auth.userId} AND revoked_at IS NULL
            AND (expires_at IS NULL OR expires_at > now())`) as Array<{ n: number }>
        if ((aktif[0]?.n ?? 0) >= MAX_KUNCI_AKTIF) {
          throw new AppError(
            409,
            'CONFLICT_DETECTED',
            `Maksimal ${MAX_KUNCI_AKTIF} kunci API aktif. Cabut kunci yang tidak dipakai dulu.`,
          )
        }
        // 3. Bangkitkan + simpan hash saja (raw key tidak pernah masuk DB).
        const { key, keyPrefix, keyHash } = generateApiKey()
        const rows = (await tx`
          INSERT INTO api_keys (user_id, nama, key_prefix, key_hash, expires_at)
          VALUES (${auth.userId}, ${nama}, ${keyPrefix}, ${keyHash}, ${expiresAtIso})
          RETURNING ${tx.unsafe(META_COLUMNS)}`) as Array<ApiKeyRow>
        const created = rows[0]
        if (!created) throw new Error('INSERT api_keys tidak mengembalikan baris')
        await writeAudit(asAuditTx(tx), {
          actor: auth.userId,
          role: auth.activeRole,
          action: 'API_KEY_CREATED' as AuditAction,
          entity: 'api_keys' as AuditEntity,
          entityId: created.id,
          meta: { nama, key_prefix: keyPrefix },
        })
        return { created, key }
      })
      .catch((e: unknown) => {
        throw mapPgError(e)
      })
    return { ...toMetaDTO(row), key }
  },

  // --- GET /api/v1/api-keys — daftar metadata milik sendiri saja ---
  async listApiKeys(auth) {
    const sql = getSql()
    const rows = await sql<Array<ApiKeyRow>>`
      SELECT ${sql.unsafe(META_COLUMNS)} FROM api_keys
      WHERE user_id = ${auth.userId}
      ORDER BY created_at DESC
      LIMIT ${LIST_LIMIT}`
    return rows.map(toMetaDTO)
  },

  // --- DELETE /api/v1/api-keys/:id — cabut (langsung efektif) ---
  async revokeApiKey(auth, id) {
    const sql = getSql()
    // SELECT + UPDATE + audit dalam SATU transaksi (row lock: dua revoke
    // bersamaan tidak bisa sama-sama menulis audit / mengembalikan state
    // berbeda).
    const done = await sql.begin(async (tx) => {
      const rows = (await tx`
        SELECT ${tx.unsafe(META_COLUMNS)}, user_id FROM api_keys
        WHERE id = ${id} FOR UPDATE LIMIT 1`) as Array<ApiKeyRow & { user_id: string }>
      const row = rows[0]
      if (!row) return null
      // Hanya pemilik atau super_admin — di luar itu null -> 404 (IDOR).
      if (row.user_id !== auth.userId && auth.activeRole !== 'super_admin') return null
      if (row.revoked_at) return toMetaDTO(row) // sudah dicabut — idempotent
      const updated = (await tx`
        UPDATE api_keys
        SET revoked_at = now(), updated_at = now()
        WHERE id = ${id} AND revoked_at IS NULL
        RETURNING ${tx.unsafe(META_COLUMNS)}`) as Array<ApiKeyRow>
      const updatedRow = updated[0]
      if (!updatedRow) return toMetaDTO(row) // balapan revoke bersamaan — sudah dicabut
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: 'API_KEY_REVOKED' as AuditAction,
        entity: 'api_keys' as AuditEntity,
        entityId: id,
        meta: { nama: updatedRow.nama, key_prefix: updatedRow.key_prefix },
      })
      return toMetaDTO(updatedRow)
    })
    return done
  },
}

export type { ApiKeysService, ServiceAuth }
export type { ApiKeyCreatedDTO, ApiKeyMetaDTO }
