// SuperPNJ — core/health.ts — liveness vs readiness + /status + metrics.
// - GET /api/v1/health — liveness: proses hidup? (tanpa cek DB/MinIO).
// - GET /api/v1/health/ready — readiness: DB + MinIO OK? (OUT-16, observabilitas).
// - GET /api/v1/status — halaman status terproteksi (X-Status-Key, timingSafeEqual):
//   dibaca dari HP kedua tanpa login. Tanpa key -> 404 (jangan bocorkan keberadaan).
// - GET /api/v1/admin/metrics — Super Admin saja: 6 metrik in-memory.

import { Elysia, t } from 'elysia'
import { timingSafeEqual, createHash } from 'node:crypto'
import { pingDb } from './db'
import { env } from '../env'
import { lastErrors } from './logger'
import {
  ErrorResponse,
  HealthResponse,
  ReadinessResponse,
  StatusResponse,
} from '../lib/response-schemas'

const startedAt = Date.now()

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
  .get('/api/v1/health', { response: { 200: HealthResponse } }, () => ({ ok: true, uptimeSec: Math.floor((Date.now() - startedAt) / 1000) }))
  .get('/api/v1/health/ready', { response: { 200: ReadinessResponse, 503: ReadinessResponse } }, async ({ status }) => {
    const [dbOk, minioOk] = await Promise.all([
      withTimeout(pingDb().catch(() => false), CHECK_TIMEOUT_MS, false),
      withTimeout(pingMinio().catch(() => false), CHECK_TIMEOUT_MS, false),
    ])
    if (!dbOk || !minioOk) return status(503, { ok: false, db: dbOk ? 'ok' : 'down', minio: minioOk ? 'ok' : 'down' })
    return { ok: true, db: 'ok', minio: 'ok' }
  })
  .get(
    '/api/v1/status',
    {
      headers: t.Object({ 'x-status-key': t.Optional(t.String()) }),
      response: { 200: StatusResponse, 404: ErrorResponse },
    },
    ({ headers, status }) => {
      const key = headers['x-status-key']
      const expected = sha(env.statusKey)
      if (!env.statusKey || !key || !timingSafeEqual(sha(key), expected)) {
        return status(404, { error: { code: 'NOT_FOUND', message: 'Tidak ditemukan' } })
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
  .as('plugin')
