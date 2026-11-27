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
import type { TransactionSql } from 'postgres'
import { getSql } from './db'
import { log } from './logger'
import { metrics } from './metrics'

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

/**
 * Klaim kunci Idempotency-Key DI DALAM transaksi pemanggil (putaran 8,
 * C102 — perbaikan double-submit paralel, pendekatan (a)).
 *
 * Pola lama (check-then-act antar-query): `idempotencyGet` -> INSERT
 * laporan -> `idempotencyPutBestEffort`. Dua request paralel dengan key
 * sama sama-sama miss di GET, lalu keduanya INSERT laporan (PUT kedua
 * no-op ON CONFLICT DO NOTHING) -> 2 baris laporan. Kini klaim dilakukan
 * INSERT ... ON CONFLICT DO NOTHING di DALAM transaksi yang sama dengan
 * INSERT laporan (PRIMARY KEY idempotency_keys, migrasi 004) — hanya
 * SATU pemenang yang bisa INSERT laporan.
 *
 * Mengembalikan true bila kunci ini milik transaksi ini (lanjutkan INSERT
 * laporan di tx yang sama, lalu isi body lewat `idempotencyFillTx` sebelum
 * commit); false bila transaksi lain sudah mengklaim kunci ini — pemanggil
 * WAJIB membatalkan tx-nya (throw, supaya klaim + INSERT batal bersama)
 * lalu mem-poll `idempotencyGet` sampai hasil pemenang ter-commit dan
 * mengembalikan hasil itu; bila poll habis tanpa hasil, pemenang rollback
 * -> klaim ulang dari awal.
 *
 * Body placeholder JSON `{}` ("hasil belum terisi") — TIDAK PERNAH
 * terlihat pemanggil lain: baris belum commit tidak terlihat di READ
 * COMMITTED, dan sebelum commit pemenang mengisi body lewat
 * `idempotencyFillTx` di tx yang sama. (Placeholder HARUS JSON valid
 * non-null: `tx.json(null)` mengirim SQL NULL dan melanggar NOT NULL
 * body — postgres.js tidak membedakan null JS dari JSON null.)
 */
export async function idempotencyClaimTx(
  tx: TransactionSql,
  scope: string,
  userId: string,
  resourceId: string,
  key: string,
): Promise<boolean> {
  // Putaran 9, LOW-3 (b): batasi penantian klaim yang kalah. INSERT ...
  // ON CONFLICT DO NOTHING terhadap baris klaim yang masih dipegang tx
  // pemenang (belum commit) akan BLOKIR menunggu tx itu selesai — tanpa
  // batas, pemenang yang stall menggantung pecundang selamanya. SET LOCAL
  // hanya berlaku di tx ini (bukan pool global — migrasi/seed/query panjang
  // yang sah tidak tersentuh): lock_timeout 2 detik untuk penantian kunci,
  // statement_timeout 10 detik untuk statement klaim itu sendiri. Begitu
  // klaim selesai, keduanya di-reset ke 0 (nonaktif) supaya sisa tx
  // (INSERT bisnis + audit + notifikasi) tidak ikut dibatasi. Bila klaim
  // menabrak batas, Postgres melempar 55P03 — pemanggil memperlakukannya
  // seperti kalah klaim (poll + klaim ulang), bukan 500.
  await tx`SET LOCAL lock_timeout = '2s'`
  await tx`SET LOCAL statement_timeout = '10s'`
  const rows = (await tx`
    INSERT INTO idempotency_keys (scope, user_id, resource_id, idempotency_key, status, body, expires_at)
    VALUES (${scope}, ${userId}, ${resourceId}, ${key}, 201, ${tx.json({})}, now() + ${TTL_MS} * INTERVAL '1 millisecond')
    ON CONFLICT (scope, user_id, resource_id, idempotency_key) DO NOTHING
    RETURNING idempotency_key
  `) as Array<{ idempotency_key: string }>
  await tx`SET LOCAL lock_timeout = '0'`
  await tx`SET LOCAL statement_timeout = '0'`
  return rows.length === 1
}

/**
 * Isi body hasil pertama ke baris kunci yang sudah diklaim
 * (`idempotencyClaimTx`), di transaksi YANG SAMA — replay tersimpan
 * atomik bersama INSERT laporan, jadi tidak ada lagi PUT best-effort
 * pasca-tx di jalur klaim ini.
 */
export async function idempotencyFillTx(
  tx: TransactionSql,
  scope: string,
  userId: string,
  resourceId: string,
  key: string,
  res: IdempotentResponse,
): Promise<void> {
  await tx`
    UPDATE idempotency_keys SET status = ${res.status}, body = ${tx.json(res.body as JSONValue)}
    WHERE scope = ${scope} AND user_id = ${userId} AND resource_id = ${resourceId}
      AND idempotency_key = ${key}
  `
}

/**
 * Simpan replay BEST-EFFORT (putaran 7, L-2) — dipakai pemanggil yang
 * mutasinya SUDAH sukses (registrasi event E06, laporan C102): kegagalan
 * PUT tidak boleh mengubah respons sukses menjadi 500 (klien me-retry
 * lalu mendapat 409 padahal mutasi sudah terjadi). Kegagalan hanya
 * dicatat warn: replay hilang, jadi retry berikutnya mengulang mutasi
 * -> 409 DUPLICATE, bukan hasil tersimpan — tetap benar, hanya kurang
 * nyaman. Berbeda dengan DELETE cleanup di atas (sudah `.catch(()=>{})`),
 * PUT replay DULU di-await tanpa pelindung sehingga error DB di sini
 * menjadi 500. `put` bisa di-inject (dipakai test: mock yang throw) —
 * default-nya pemakaian produksi.
 */
export async function idempotencyPutBestEffort(
  scope: string,
  userId: string,
  resourceId: string,
  key: string,
  res: IdempotentResponse,
  put: typeof idempotencyPut = idempotencyPut,
): Promise<void> {
  try {
    await put(scope, userId, resourceId, key, res)
  } catch (err) {
    // Putaran 8 (O-2): kegagalan PUT hanya warn-log TANPA metrik — kini
    // counter `idempotency_put_failed` (core/metrics.ts, pola yang sama
    // dengan `audit_write_failed` putaran 7) naik supaya replay yang hilang
    // terpantau di GET /api/v1/admin/metrics, bukan hanya di log.
    metrics.recordIdempotencyPutFailed()
    log('warn', 'idempotency replay save failed', {
      module: 'idempotency',
      scope,
      error_code: 'IDEMPOTENCY_PUT_FAILED',
      message: err instanceof Error ? err.message : String(err),
    })
  }
}
