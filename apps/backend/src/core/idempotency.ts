// Idempotency-Key (P-API-07) — store di TABEL DB `idempotency_keys`
// (migrasi 004, Sprint 1, 26 Nov 2026). Sebelumnya Map in-memory (Sprint 0);
// tabel membuat replay BERTAHAN saat proses backend restart dan berlaku
// bila backend dijalankan multi-proses.
// Kunci mencakup (scope, user, resource, key) supaya kunci yang sama oleh
// user/resource berbeda tidak tertukar. TTL 24 jam (expires_at); baris
// kedaluwarsa dihapus oportunistik saat PUT (tidak ada scheduler di MVP).
// Hanya respons sukses yang disimpan (pemanggil yang memutuskan).
//
// Dipakai: POST /api/v1/events/:id/registrasi (E06) + POST /api/v1/laporan
// (C102). E02/E12 TIDAK memakai store ini (E02 double-create masih membuat
// dua draft; E12 idempotent karena melewati yang sudah terbit).
//
// CATATAN: fungsi-fungsi ini ASYNC (query DB). Pemanggil WAJIB await —
// lupa await membuat replay tidak jalan (Promise selalu truthy).

import type { JSONValue } from 'postgres'
import { getSql } from './db'

export interface IdempotentResponse {
  status: number
  body: unknown
}

const TTL_MS = 24 * 3600_000 // 24 jam

/** Ambil respons tersimpan (null bila belum ada / sudah kedaluwarsa). */
export async function idempotencyGet(
  scope: string,
  userId: string,
  resourceId: string,
  key: string,
): Promise<IdempotentResponse | null> {
  const sql = getSql()
  const rows = (await sql`
    SELECT status, body FROM idempotency_keys
    WHERE scope = ${scope} AND user_id = ${userId} AND resource_id = ${resourceId}
      AND idempotency_key = ${key} AND expires_at > now()
  `) as Array<{ status: number; body: unknown }>
  const hit = rows[0]
  if (!hit) return null
  return { status: hit.status, body: hit.body }
}

/** Simpan respons request pertama (INSERT ... ON CONFLICT DO NOTHING —
// pemenang lomba tulis pertama yang disimpan; replay selalu hasil pertama). */
export async function idempotencyPut(
  scope: string,
  userId: string,
  resourceId: string,
  key: string,
  res: IdempotentResponse,
): Promise<void> {
  const sql = getSql()
  await sql`
    INSERT INTO idempotency_keys (scope, user_id, resource_id, idempotency_key, status, body, expires_at)
    VALUES (${scope}, ${userId}, ${resourceId}, ${key}, ${res.status}, ${sql.json(res.body as JSONValue)}, now() + ${TTL_MS} * INTERVAL '1 millisecond')
    ON CONFLICT (scope, user_id, resource_id, idempotency_key) DO NOTHING
  `
  // Bersihkan baris kedaluwarsa (oportunistik, best-effort — gagal tidak
  // boleh menggagalkan request; tabel kecil, satu DELETE murah).
  await sql`DELETE FROM idempotency_keys WHERE expires_at <= now()`.catch(() => {})
}
