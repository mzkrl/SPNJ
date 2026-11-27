// SuperPNJ — core/api-keys-auth.ts — verifikasi API key per-user (BARU).
// SATU-SATUNYA tempat key mentah di-hash / diverifikasi. Dipakai koordinator
// di derive core/auth.ts + pra-cek onRequest app.ts (lihat laporan wiring).
// File ini SENGAJA tidak mengubah core/auth* yang sudah ada.
//
// KEPUTUSAN KEAMANAN (mengikat):
// - Key TIDAK PERNAH masuk log: file ini tidak memanggil logger sama sekali,
//   dan TIDAK PERNAH menerima / mengembalikan nilai key lengkap kecuali
//   sesaat di generateApiKey (dipakai service untuk respons create saja).
// - Key TIDAK menyimpan peran: peran aktif = users.role_aktif user itu
//   PADA TIAP REQUEST, divalidasi terhadap pengguna_peran (harus dimiliki —
//   bila tidak, 403, sama seperti resolveSession). users.role_aktif adalah
//   satu-satunya peran "saat ini" yang tersimpan per-user di server:
//   switch-role HANYA mengubah sessions.active_role (sesi web itu), bukan
//   users.role_aktif — jadi key TIDAK BISA dipakai untuk ganti peran, dan
//   TIDAK ADA jalur eskalasi baru lewat key.
// - Key TIDAK berlaku untuk seed-reset: derive core/auth.ts mengembalikan
//   {} untuk path itu SEBELUM cabang Bearer (bypass SEC-09) — key tidak
//   pernah sampai ke handler seed-reset.
// - Semua guard RBAC yang ada (macro role/can) membaca `activeRole` dari
//   derive — key mengisi field yang sama, jadi guard berlaku persis sama
//   untuk key seperti untuk session.
// - Pesan 401 dibedakan seperlunya (tidak valid / dicabut / kedaluwarsa):
//   pemegang key sudah memegang nilainya, jadi pesan itu tidak membocorkan
//   apa pun ke pihak yang belum punya key.
// - last_used_at dicatat best-effort (try/catch, tidak pernah menggagalkan
//   request) — di-await supaya test bisa menegaskan, tapi kegagalan UPDATE
//   ditelan diam-diam.

import { getSql } from './db'
import { AppError } from '../errors'
import type { Role } from './auth/types'

export interface ApiKeyIdentity {
  /** UUID baris api_keys (untuk log audit internal — BUKAN nilai key). */
  keyId: string
  user: { id: string; nama: string }
  /** Peran aktif user SAAT INI (users.role_aktif, tervalidasi ke pengguna_peran). */
  activeRole: Role
}

/** Panjang bagian acak key: 32 byte -> 43 karakter base64url (tanpa padding). */
const KEY_RANDOM_BYTES = 32
/** Prefix key: 'spnj_' (5) + 7 karakter acak = 12 karakter. */
const KEY_PREFIX_LENGTH = 12

/** SHA-256 hex dari key lengkap — SATU-SATUNYA bentuk key yang disimpan di DB. */
export function hashApiKey(key: string): string {
  return new Bun.CryptoHasher('sha256').update(key).digest('hex')
}

/**
 * Bangkitkan satu API key baru. Kembalikan key LENGKAP (hanya untuk respons
 * create — pemanggil WAJIB menampilkannya sekali lalu membuangnya), prefix
 * untuk daftar, dan hash untuk disimpan.
 */
export function generateApiKey(): { key: string; keyPrefix: string; keyHash: string } {
  const bytes = new Uint8Array(KEY_RANDOM_BYTES)
  crypto.getRandomValues(bytes)
  const key = `spnj_${Buffer.from(bytes).toString('base64url')}`
  return { key, keyPrefix: key.slice(0, KEY_PREFIX_LENGTH), keyHash: hashApiKey(key) }
}

/** True bila header Authorization membawa kandidat API key SuperPNJ. */
export function isApiKeyBearer(authorization: string | null | undefined): boolean {
  return !!authorization && authorization.startsWith('Bearer spnj_')
}

/**
 * Verifikasi header `Authorization: Bearer spnj_…`.
 *
 * - null: bukan upaya auth API key (tidak ada header, atau Bearer bukan
 *   spnj_…) — pemanggil (derive) lanjut ke auth session / 401 biasa.
 * - ApiKeyIdentity: key sah, belum dicabut, belum kedaluwarsa, user aktif.
 * - throw AppError 401/403: header membawa spnj_… tapi key tidak dikenal,
 *   sudah dicabut, sudah kedaluwarsa (401), atau peran aktif user sudah
 *   tidak dimiliki lagi (403 — sama seperti resolveSession).
 *
 * TIDAK PERNAH me-log nilai key / header.
 */
export async function verifyApiKey(
  authorization: string | null | undefined,
): Promise<ApiKeyIdentity | null> {
  if (!authorization || !authorization.startsWith('Bearer ')) return null
  const presented = authorization.slice('Bearer '.length).trim()
  if (!presented.startsWith('spnj_')) return null

  const sql = getSql()
  const rows = await sql<Array<{
    key_id: string
    revoked_at: Date | string | null
    expires_at: Date | string | null
    last_used_at: Date | string | null
    user_id: string
    nama: string
    role_aktif: Role
    roles: Role[]
  }>>`
    SELECT k.id AS key_id, k.revoked_at, k.expires_at, k.last_used_at,
           u.id AS user_id, u.nama, u.role_aktif,
           COALESCE(jsonb_agg(pp.role) FILTER (WHERE pp.role IS NOT NULL), '[]') AS roles
    FROM api_keys k
    JOIN users u ON u.id = k.user_id AND u.is_active
    LEFT JOIN pengguna_peran pp ON pp.user_id = u.id AND pp.aktif
    WHERE k.key_hash = ${hashApiKey(presented)}
    GROUP BY k.id, u.id
    LIMIT 1`
  const row = rows[0]
  if (!row) throw new AppError(401, 'UNAUTHORIZED', 'Kunci API tidak valid')
  if (row.revoked_at) throw new AppError(401, 'UNAUTHORIZED', 'Kunci API sudah dicabut')
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
    throw new AppError(401, 'UNAUTHORIZED', 'Kunci API sudah kedaluwarsa')
  }
  // Peran aktif HARUS dimiliki user — sama seperti sesi web (derive core/auth.ts).
  if (!row.roles.includes(row.role_aktif)) {
    throw new AppError(403, 'FORBIDDEN', 'Peran tidak dimiliki')
  }
  // last_used_at: best-effort — kegagalan UPDATE tidak boleh menggagalkan request.
  // Di-throttle (Fase 2, putaran 1): UPDATE hanya bila belum pernah dicatat
  // atau terakhir dicatat > 1 menit lalu — sebelumnya SETIAP request Bearer
  // menunggu satu UPDATE sinkron. Selisih <= 60 detik tidak berharga untuk
  // jejak pemakaian, tapi satu tulis per menit sudah cukup.
  const lastUsedMs = row.last_used_at ? new Date(row.last_used_at).getTime() : 0
  if (!row.last_used_at || Number.isNaN(lastUsedMs) || Date.now() - lastUsedMs > 60_000) {
    try {
      await sql`
        UPDATE api_keys SET last_used_at = now(), updated_at = now()
        WHERE id = ${row.key_id}`
    } catch {
      // Ditelan sengaja: pencatatan pemakaian bukan bagian dari otorisasi.
    }
  }
  return { keyId: row.key_id, user: { id: row.user_id, nama: row.nama }, activeRole: row.role_aktif }
}
