// SuperPNJ — core/health.ts — liveness vs readiness + /status + metrics.
// - GET /api/v1/health — liveness: proses hidup? (tanpa cek DB/MinIO).
// - GET /api/v1/health/ready — readiness: DB + MinIO OK? (OUT-16, observabilitas).
// - GET /api/v1/status/summary — publik, MINIMAL: ok + uptimeSec saja
//   (dipindah dari src/health.ts yang MATI — file itu tidak diimpor app;
//   Fase 2, putaran 1).
// - GET /api/v1/status — halaman status terproteksi (X-Status-Key, timingSafeEqual):
//   dibaca dari HP kedua tanpa login. Tanpa key -> 404 (jangan bocorkan keberadaan).
// - GET /api/v1/admin/metrics — Super Admin saja: 6 metrik in-memory
//   (core/metrics.ts). Latensi/error 5 menit terisi karena
//   observabilityPlugin ter-wire di app.ts (Fase 2, putaran 2); db_pool +
//   disk_free_pct disegarkan saat dibaca (refreshRuntimeMetrics di bawah).

import { Elysia, t } from 'elysia'
import { timingSafeEqual, createHash } from 'node:crypto'
import { getSql, pingDb } from './db'
import { env } from '../env'
import { auth } from './auth'
import { lastErrors } from './logger'
import { notFoundResponse, rateLimitedResponseBody } from '../lib/error-responses'
import { getClientIp } from '../lib/rate-limit'
import { createRateWindow } from '../lib/rate-window'
import { getMetricsSnapshot, readDiskFreePct, setDbPoolStats, setDiskFreePct } from './metrics'
import {
  ErrorResponse,
  HealthResponse,
  MetricsResponse,
  ReadinessResponse,
  StatusResponse,
} from '../lib/response-schemas'

const startedAt = Date.now()

/**
 * Limiter /health/ready (putaran 10, temuan security #1): readiness check
 * publik TANPA rate limit — tiap hit memakai 1 koneksi pool (maks 5) untuk
 * ping DB + 1 head MinIO, jadi banjir /ready dari satu IP bisa menguras
 * pool dan men-DoS route lain. Batas 60/menit/IP — pola yang sama dengan
 * daftar event publik (lib/rate-window.ts `takeFromWindow`, kunci
 * `ready:<ip>`). Liveness /health (tanpa cek DB/MinIO) TIDAK di-limit:
 * murah dan harus selalu menjawab untuk orchestrator. Limiter dipasang
 * sebagai `beforeHandle` HANYA di route ini (bukan guard plugin — hook
 * guard bocor ke route lain, insiden putaran 1).
 */
const { takeFromWindow: takeReadyWindow } = createRateWindow()
const READY_IP_MAX_PER_MINUTE = 60
const READY_IP_WINDOW_MS = 60_000

export const metrics = {
  requestsTotal: 0,
  errors5xxTotal: 0,
  byStatus: {} as Record<string, number>,
}

export function bumpMetrics(status: number) {
  metrics.requestsTotal++
  metrics.byStatus[String(status)] = (metrics.byStatus[String(status)] ?? 0) + 1
  if (status >= 500) metrics.errors5xxTotal++
}

const sha = (s: string) => createHash('sha256').update(s).digest()

/**
 * Segarkan metrik runtime SEBELUM snapshot dibaca (temuan putaran 2 #1:
 * `setDbPoolStats`/`setDiskFreePct` tidak pernah dipanggil kode aplikasi,
 * jadi db_pool/disk_free selalu nol/null). Lazy refresh saat dibaca — bukan
 * tiap request (statfs + pg_stat_activity murah, tapi tidak perlu tiap
 * request) dan bukan timer (tidak ada proses latar yang perlu dijaga).
 * - db_pool: koneksi peran ini ke database ini (usename = current_user).
 *   BUKAN persis pool proses ini (temuan putaran 3 N5): total menghitung
 *   SEMUA koneksi dengan peran + database yang sama — termasuk koneksi
 *   psql/manual bila ada yang memakai peran itu. Praktiknya peran runtime
 *   hanya dipakai backend ini (superpnj_app di produksi, superpnj_test di
 *   test), jadi angkanya praktis = pool proses ini; label/komentar di sini
 *   sengaja TIDAK mengklaim "pool proses ini" secara persis.
 *   idle = state 'idle'; waiting = ada wait_event_type SELAIN 'Activity'
 *   (menunggu lock/IO — 'Activity' dikeluarkan karena itu mencakup sesi
 *   yang menunggu aktivitas latar seperti logical replication, bukan
 *   menunggu lock/IO; sebelumnya `IS NOT NULL` ikut menghitungnya).
 * - disk_free_pct: statfs root (core/metrics.ts readDiskFreePct).
 * Best-effort: gagal -> nilai lama dipertahankan, snapshot tetap jalan.
 */
async function refreshRuntimeMetrics(): Promise<void> {
  try {
    setDiskFreePct(readDiskFreePct())
  } catch {
    // Abaikan — metrik opsional, snapshot tetap jalan.
  }
  try {
    const sql = getSql()
    const rows = (await sql`
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE state = 'idle')::int AS idle,
             count(*) FILTER (WHERE wait_event_type IS NOT NULL AND wait_event_type <> 'Activity')::int AS waiting
      FROM pg_stat_activity
      WHERE usename = current_user AND datname = current_database()`) as Array<{
      total: number
      idle: number
      waiting: number
    }>
    const r = rows[0]
    if (r) setDbPoolStats({ total: r.total, idle: r.idle, waiting: r.waiting, max: 5 })
  } catch {
    // Abaikan — metrik opsional, snapshot tetap jalan.
  }
}

/** Timeout per cek readiness — /ready tidak boleh hang bila DB/MinIO macet. */
const CHECK_TIMEOUT_MS = 400

/** Race janji melawan timeout; bila timeout/error -> fallback (cek = down). */
function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/** Head bucket MinIO: list 1 objek. Gagal (bucket hilang / MinIO down) -> false. */
async function pingMinio(): Promise<boolean> {
  const { s3 } = await import('./upload')
  await s3.list({ maxKeys: 1 })
  return true
}

export const health = new Elysia({ name: 'health' })
  .get(
    '/api/v1/health',
    {
      detail: { tags: ['Kesehatan'], summary: 'Liveness publik (tanpa cek DB/MinIO)', security: [] },
      response: { 200: HealthResponse },
    },
    () => ({ ok: true, uptimeSec: Math.floor((Date.now() - startedAt) / 1000) }),
  )
  .get(
    '/api/v1/health/ready',
    {
      detail: {
        tags: ['Kesehatan'],
        summary: 'Readiness publik (DB + MinIO)',
        description:
          'Readiness check publik (DB + MinIO, timeout 400 ms per cek). Dibatasi 60 permintaan/menit/IP ' +
          '(429 RATE_LIMITED bila lewat) supaya banjir /ready tidak menguras pool DB (maks 5 koneksi).',
        security: [],
      },
      response: { 200: ReadinessResponse, 503: ReadinessResponse, 429: ErrorResponse },
      beforeHandle({ request, set, status }) {
        const check = takeReadyWindow(`ready:${getClientIp(request)}`, READY_IP_MAX_PER_MINUTE, READY_IP_WINDOW_MS)
        if (!check.allowed) {
          set.headers['retry-after'] = String(check.retryAfterSec)
          return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pemeriksaan readiness, coba lagi sebentar.'))
        }
      },
    },
    async ({ status }) => {
      const [dbOk, minioOk] = await Promise.all([
        withTimeout(pingDb().catch(() => false), CHECK_TIMEOUT_MS, false),
        withTimeout(pingMinio().catch(() => false), CHECK_TIMEOUT_MS, false),
      ])
      if (!dbOk || !minioOk) return status(503, { ok: false, db: dbOk ? 'ok' : 'down', minio: minioOk ? 'ok' : 'down' })
      return { ok: true, db: 'ok', minio: 'ok' }
    },
  )
  // Status publik minimal — tanpa detail internal (tanpa RSS, tanpa error
  // terakhir — itu di /api/v1/status yang terproteksi X-Status-Key).
  .get(
    '/api/v1/status/summary',
    {
      detail: { tags: ['Kesehatan'], summary: 'Status publik minimal (ok + uptimeSec)', security: [] },
      response: { 200: HealthResponse },
    },
    () => ({ ok: true, uptimeSec: Math.floor((Date.now() - startedAt) / 1000) }),
  )
  .get(
    '/api/v1/status',
    {
      detail: { tags: ['Kesehatan'], summary: 'Status terproteksi (X-Status-Key)', security: [], hide: true },
      headers: t.Object({ 'x-status-key': t.Optional(t.String()) }),
      response: { 200: StatusResponse, 404: ErrorResponse },
    },
    ({ headers, status, request }) => {
      const key = headers['x-status-key']
      const expected = sha(env.statusKey)
      if (!env.statusKey || !key || !timingSafeEqual(sha(key), expected)) {
        return status(404, notFoundResponse(request, 'Tidak ditemukan'))
      }
      const rssMB = Math.round(process.memoryUsage().rss / 1024 / 1024)
      return {
        ok: true,
        uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
        rssMB,
        heapUsedMB: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        requestsTotal: metrics.requestsTotal,
        errors5xxTotal: metrics.errors5xxTotal,
        lastErrors: lastErrors.slice(-10),
      }
    },
  )
  // GET /api/v1/admin/metrics — Super Admin saja (Fase 2, putaran 1:
  // sebelumnya hanya library core/metrics.ts tanpa route). Derive `auth`
  // di-scoped ke grup ini saja supaya /health, /ready, /status/summary,
  // dan /status di atas TETAP publik (tanpa cookie).
  .group('/api/v1/admin', (group) =>
    group.use(auth).get(
      '/metrics',
      {
        detail: {
          tags: ['Admin'],
          summary: 'Metrik in-memory (Super Admin saja)',
          // Dua sistem metrik berbeda semantik — DOKUMENTASI, bukan
          // penyatuan (temuan putaran 3 N2; menyatukan jendela berisiko
          // mengubah bentuk respons H-1):
          // - BERJENDELA 5 menit (capped 300 entri, entri lama dibuang):
          //   error_rate_5m_pct, errors_5m, requests_5m, slowest_routes_p95_ms.
          // - KUMULATIF sejak proses start (tidak pernah di-reset kecuali
          //   restart): status_counts + audit_write_failed (putaran 7:
          //   kegagalan tulis audit auth) + idempotency_put_failed
          //   (putaran 8: kegagalan simpan replay Idempotency-Key).
          //   recent_errors = 50 error terakhir
          //   (bukan jendela waktu). db_pool/disk_free_pct disegarkan saat
          //   dibaca (lihat refreshRuntimeMetrics); db_pool.total menghitung
          //   semua koneksi peran+DB ini, bukan persis pool proses ini.
          description:
            'Snapshot metrik in-memory. Perhatian semantik: error_rate_5m_pct / errors_5m / requests_5m / ' +
            'slowest_routes_p95_ms adalah JENDELA 5 menit terakhir (maks. 300 entri, entri lama dibuang); ' +
            'status_counts + audit_write_failed + idempotency_put_failed KUMULATIF sejak proses start; recent_errors = 50 error terakhir. ' +
            'db_pool.total menghitung semua koneksi peran+database ini (bukan persis pool proses ini).',
          security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        },
        role: ['super_admin'],
        response: { 200: MetricsResponse },
      },
      async () => {
        await refreshRuntimeMetrics()
        return getMetricsSnapshot()
      },
    ),
  )
  .as('plugin')
