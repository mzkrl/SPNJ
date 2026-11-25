// SuperPNJ — src/health.ts — plugin health (liveness vs readiness dipisah,
// panduan §2k butir 5; observabilitas §4.1).
// - GET /api/v1/health — liveness publik, < 50 ms, TANPA cek DB/MinIO/disk.
//   Bila DB down 10 detik, liveness yang mengecek DB akan me-restart backend
//   yang sebenarnya sehat — karena itu liveness TIDAK menyentuh dependensi.
// - GET /api/v1/health/ready — readiness publik, < 500 ms: DB `SELECT 1` +
//   MinIO head bucket (list 1 objek) + disk (statfs). 200 bila semua ok,
//   503 bila ada yang down, dengan `checks` per komponen.
// - GET /api/v1/status/summary — publik, MINIMAL: ok + uptimeSec saja.
//   Tanpa detail internal (tanpa RSS, tanpa error terakhir — itu di
//   /api/v1/status yang terproteksi X-Status-Key, core/health.ts).
//
// Dependensi di-inject lewat HealthDeps supaya test bisa mock tanpa DB/MinIO
// (bun test via app.handle, tanpa buka port). Default LAZY (dynamic import):
// import plugin ini TIDAK membuka koneksi DB dan TIDAK membaca env
// (jebakan J-13: tanpa efek samping di top-level saat import).
// Scope 'plugin' (.as('plugin')) — Elysia 2, bukan 'scoped' (J-07).

import { Elysia } from 'elysia'
import { statfsSync } from 'node:fs'

export type CheckStatus = 'ok' | 'down'

export interface DiskCheck {
  ok: boolean
  freeMB: number
  freePct: number
}

export interface HealthDeps {
  pingDb?: () => Promise<boolean>
  pingMinio?: () => Promise<boolean>
  checkDisk?: () => DiskCheck | Promise<DiskCheck>
}

/** Timeout per cek readiness — total readiness harus < 500 ms (§2k butir 5). */
const CHECK_TIMEOUT_MS = 400

/** Disk down bila ruang bebas < 500 MB ATAU < 10% (ambang alert §2k butir 4). */
const DISK_MIN_FREE_MB = 500
const DISK_MIN_FREE_PCT = 10

async function defaultPingDb(): Promise<boolean> {
  const { pingDb } = await import('./core/db')
  return pingDb()
}

/** Head bucket MinIO: list 1 objek. Gagal (bucket hilang / MinIO down) -> false. */
async function defaultPingMinio(): Promise<boolean> {
  const { s3 } = await import('./core/upload')
  await s3.list({ maxKeys: 1 })
  return true
}

function defaultCheckDisk(): DiskCheck {
  const s = statfsSync('/')
  const freeBytes = s.bavail * s.bsize
  const totalBytes = s.blocks * s.bsize
  const freePct = totalBytes > 0 ? (freeBytes / totalBytes) * 100 : 0
  const freeMB = Math.floor(freeBytes / 1024 / 1024)
  return {
    ok: freeMB >= DISK_MIN_FREE_MB && freePct >= DISK_MIN_FREE_PCT,
    freeMB,
    freePct: Math.round(freePct * 10) / 10,
  }
}

const DOWN_DISK: DiskCheck = { ok: false, freeMB: 0, freePct: 0 }

/** Race janji melawan timeout; bila timeout/error -> fallback (cek = down). */
function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

export function createHealthPlugin(deps: HealthDeps = {}) {
  const startedAt = Date.now()
  const pingDb = deps.pingDb ?? defaultPingDb
  const pingMinio = deps.pingMinio ?? defaultPingMinio
  const checkDisk = deps.checkDisk ?? defaultCheckDisk
  const uptimeSec = () => Math.floor((Date.now() - startedAt) / 1000)

  return new Elysia({ name: 'health' })
    // Liveness: handler sinkron, tanpa await, tanpa dependensi -> < 50 ms.
    .get('/api/v1/health', () => ({ ok: true, uptimeSec: uptimeSec() }))
    .get('/api/v1/health/ready', async ({ status }) => {
      const [dbOk, minioOk, disk] = await Promise.all([
        withTimeout(pingDb().catch(() => false), CHECK_TIMEOUT_MS, false),
        withTimeout(pingMinio().catch(() => false), CHECK_TIMEOUT_MS, false),
        withTimeout(Promise.resolve().then(checkDisk).catch(() => DOWN_DISK), CHECK_TIMEOUT_MS, DOWN_DISK),
      ])
      const checks: Record<'db' | 'minio' | 'disk', CheckStatus> = {
        db: dbOk ? 'ok' : 'down',
        minio: minioOk ? 'ok' : 'down',
        disk: disk.ok ? 'ok' : 'down',
      }
      const body = {
        ok: dbOk && minioOk && disk.ok,
        checks,
        disk: { freeMB: disk.freeMB, freePct: disk.freePct },
        uptimeSec: uptimeSec(),
      }
      if (!body.ok) return status(503, body)
      return body
    })
    // Status publik minimal — tanpa detail internal.
    .get('/api/v1/status/summary', () => ({ ok: true, uptimeSec: uptimeSec() }))
    .as('plugin')
}

/** Plugin default (dependensi nyata, lazy). */
export const health = createHealthPlugin()
