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
// - Audit: SENGAJA TIDAK menulis audit_log — aksi API_KEY_CREATED /
//   API_KEY_REVOKED belum ada di daftar tertutup AUDIT_ACTIONS
//   (core/audit.ts) dan entitas 'api_keys' belum ada di AUDIT_ENTITIES;
//   writeAudit menolak aksi di luar daftar. Koordinator menambahkan
//   keduanya (lihat laporan wiring), lalu service ini bisa menulis audit
//   best-effort. Sampai saat itu, jejaknya adalah baris api_keys sendiri
//   (created_at / revoked_at / last_used_at).

import { getSql } from '../../core/db'
import { generateApiKey } from '../../core/api-keys-auth'
import { AppError } from '../../errors'
import type { ApiKeyCreatedDTO, ApiKeyMetaDTO, ApiKeysService, ServiceAuth } from './routes'

/** Maksimal key AKTIF (belum dicabut + belum kedaluwarsa) per user. */
export const MAX_KUNCI_AKTIF = 5
/** Maksimal pembuatan key per jam per user (dihitung dari tabel). */
export const MAX_BUAT_PER_JAM = 10
/** Batas daftar: satu user tidak pernah punya lebih dari ini baris (aman). */
const LIST_LIMIT = 100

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
    const sql = getSql()
    // 1. Rate-limit pembuatan (dihitung dari tabel — selamat dari restart).
    const dibuat = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM api_keys
      WHERE user_id = ${auth.userId} AND created_at > now() - interval '1 hour'`
    if ((dibuat[0]?.n ?? 0) >= MAX_BUAT_PER_JAM) {
      throw new AppError(
        429,
        'RATE_LIMITED',
        'Terlalu banyak pembuatan kunci API. Coba lagi nanti.',
      )
    }
    // 2. Batas key aktif (revoked_at NULL + belum kedaluwarsa).
    const aktif = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM api_keys
      WHERE user_id = ${auth.userId} AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > now())`
    if ((aktif[0]?.n ?? 0) >= MAX_KUNCI_AKTIF) {
      throw new AppError(
        409,
        'CONFLICT_DETECTED',
        `Maksimal ${MAX_KUNCI_AKTIF} kunci API aktif. Cabut kunci yang tidak dipakai dulu.`,
      )
    }
    // 3. Bangkitkan + simpan hash saja (raw key tidak pernah masuk DB).
    const { key, keyPrefix, keyHash } = generateApiKey()
    const rows = await sql<Array<ApiKeyRow>>`
      INSERT INTO api_keys (user_id, nama, key_prefix, key_hash)
      VALUES (${auth.userId}, ${nama}, ${keyPrefix}, ${keyHash})
      RETURNING ${sql.unsafe(META_COLUMNS)}`
    const row = rows[0]
    if (!row) throw new Error('INSERT api_keys tidak mengembalikan baris')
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
    const rows = await sql<Array<ApiKeyRow & { user_id: string }>>`
      SELECT ${sql.unsafe(META_COLUMNS)}, user_id FROM api_keys
      WHERE id = ${id} LIMIT 1`
    const row = rows[0]
    if (!row) return null
    // Hanya pemilik atau super_admin — di luar itu null -> 404 (IDOR).
    if (row.user_id !== auth.userId && auth.activeRole !== 'super_admin') return null
    if (row.revoked_at) return toMetaDTO(row) // sudah dicabut — idempotent
    const updated = await sql<Array<ApiKeyRow>>`
      UPDATE api_keys
      SET revoked_at = now(), updated_at = now()
      WHERE id = ${id} AND revoked_at IS NULL
      RETURNING ${sql.unsafe(META_COLUMNS)}`
    const done = updated[0]
    if (!done) return toMetaDTO(row) // balapan revoke bersamaan — sudah dicabut
    return toMetaDTO(done)
  },
}

export type { ApiKeysService, ServiceAuth }
export type { ApiKeyCreatedDTO, ApiKeyMetaDTO }
