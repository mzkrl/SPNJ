// SuperPNJ — core/seed.ts — endpoint reset data demo (SEC-09).
// POST /api/v1/admin/seed/reset — TIDAK PERNAH publik.
// Lapisan pertahanan (disepakati Claude + Gemini):
//  1. Caddy memblokir path /api/v1/admin/seed/* dari luar (hanya 127.0.0.1).
//  2. X-Api-Key dibandingkan constant-time (SHA-256 + timingSafeEqual).
//  3. Key salah / fitur mati -> 404 yang BYTE-IDENTIK dengan 404 global
//     (403 membocorkan keberadaan route).
//  4. TANPA body schema DAN tanpa headers schema — validasi jalan sebelum
//     onBeforeHandle -> 422 membocorkan keberadaan route.
//  5. Disembunyikan dari OpenAPI (detail: { hide: true } — verifikasi S-2).
//  6. Flag ALLOW_SEED_RESET=1 — matikan setelah demo.
//  7. audit_log TIDAK PERNAH di-truncate saat reset.
//  8. Plugin ini SENGAJA TIDAK .use(auth) — auth normal tidak berlaku di sini.
//  9. Key dibuat: openssl rand -hex 32; .env chmod 600; JANGAN prefix VITE_.

import { Elysia } from 'elysia'
import { timingSafeEqual, createHash } from 'node:crypto'
import { getSql } from './db'
import { env } from '../env'
import { writeAudit } from './audit'

const sha = (s: string) => createHash('sha256').update(s).digest()

// Fail-closed: bila key kosong/pendek, EXPECTED tidak akan pernah cocok.
const EXPECTED = sha(env.seedResetApiKey)

// Daftar TETAP tabel bisnis yang di-reset — audit_log TIDAK termasuk.
// (Sesuaikan dengan database-schema.sql saat Sprint 1.)
const RESET_TABLES = [
  'presensi_event',
  'registrasi_event',
  'sertifikat',
  'qr_token_event',
  'event',
  'dokumentasi',
  'tugas_proker',
  'proker',
  'anggota_organisasi',
  'organisasi',
  'laporan_update',
  'laporan',
  'peminjaman',
  'jadwal_maintenance',
  'pengumuman',
  'tugas_status',
  'tugas',
  'jadwal_kuliah',
  'krs',
  'notifikasi',
  'room_reservations',
  'class_sessions',
]

export const seedAdmin = new Elysia({ name: 'seed-admin', prefix: '/api/v1/admin/seed' })
  // PENTING (bug ditemukan 25 Nov 2026, rekonsiliasi): cek key ini HARUS
  // `beforeHandle` DI ROUTE, BUKAN `.onBeforeHandle` di plugin. Hook
  // plugin-level "bocor" ke semua route parent yang didaftarkan SETELAH
  // `.use(seedAdmin)` (aturan hook Elysia 2 rc.4 — dibuktikan empiris:
  // seedAdmin + authRoutes -> login 404; authRoutes + seedAdmin -> 401) —
  // karena ALLOW_SEED_RESET mati / tanpa x-api-key, hook itu 404 untuk
  // SEMUA route modul + login, bukan hanya /reset. Route-level beforeHandle
  // hanya jalan untuk /reset; urutan .use() di app.ts tidak lagi penting.
  // TANPA schema body/headers — lihat butir 4 di atas.
  .post(
    '/reset',
    {
      detail: { hide: true },
      beforeHandle: ({ headers, status, request }) => {
        // status() TIDAK lewat onError global — request_id top-level
        // (observabilitas §2.3.2) disertakan manual (lihat core/auth.ts).
        const reqId = (request as unknown as { _reqId?: string })._reqId ?? 'req_unknown'
        if (!env.allowSeedReset)
          return status(404, { error: { code: 'NOT_FOUND', message: 'Tidak ditemukan' }, request_id: reqId })
        const got = headers['x-api-key']
        if (!got || !timingSafeEqual(sha(got), EXPECTED)) {
          return status(404, { error: { code: 'NOT_FOUND', message: 'Tidak ditemukan' }, request_id: reqId })
        }
      },
    },
    async ({ status }) =>
      getSql().begin(async (tx) => {
        const [{ ok }] = (await tx`SELECT pg_try_advisory_xact_lock(42) AS ok`) as Array<{ ok: boolean }>
        if (!ok) return status(409, { error: { code: 'CONFLICT_DETECTED', message: 'Reset sedang berjalan' } })
        // TRUNCATE daftar tetap — audit_log TIDAK disentuh.
        await tx.unsafe(`TRUNCATE ${RESET_TABLES.join(', ')} RESTART IDENTITY CASCADE`)
        // TODO(Sprint 1): jalankan runSeed(tx) — isi data demo dari db/seed.sql.
        await writeAudit(tx as never, {
          actorId: null,
          actorName: 'system',
          actorRole: 'system',
          action: 'SEED_RESET',
          entityType: 'system',
          entityId: null,
        })
        return { ok: true }
      }),
  )
  .as('plugin')
