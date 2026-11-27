import { statfsSync } from 'node:fs'

// SuperPNJ — src/core/metrics.ts — 6 metrik minimal, in-memory (observabilitas §2.2).
// TANPA Prometheus / Grafana / exporter / database metrik (ditolak untuk MVP:
// Prometheus + Grafana saja ~200-300 MB, separuh anggaran VPS 2 GB).
// Anggaran memori observabilitas: < 20 MB total; metrik di sini < 5 MB
// (buffer berukuran tetap — sampel lama DIBUANG, bukan disimpan ke disk).
//
// Enam metrik (§2.2.1) — dan HANYA enam, jangan tambah sebelum final:
//   M1 error rate 5 menit | M2 latensi p50/p95 per route | M3 DB pool
//   M4 RSS backend | M5 disk bebas | M6 uptime + restart.
// PLUS dua counter kumulatif di luar M1–M6 (putaran 7, LOW #3 +
// putaran 8, O-2):
// `audit_write_failed` — jumlah kegagalan tulis audit auth (login/logout/
// switch-role) sejak proses start. `idempotency_put_failed` — jumlah
// kegagalan simpan replay Idempotency-Key (idempotencyPutBestEffort) sejak
// proses start. Keduanya BUKAN metrik ketujuh §2.2.1 — mereka kumulatif
// seperti `status_counts` (bukan jendela 5 menit), karena kegagalan audit /
// replay yang hilang harus bisa diaudit kapan pun, bukan hanya 5 menit
// terakhir. Discord hanya alert status >=500, jadi tanpa counter ini
// audit yang hilang / replay yang hilang tidak terpantau sama sekali.
// Dibaca lewat GET /api/v1/admin/metrics — HANYA Super Admin (koordinasi dengan
// agen admin.ts: endpoint itu memanggil `getMetricsSnapshot()` dari sini).
// Metrik hilang saat restart — dan itu tidak apa-apa: metrik adalah cermin
// 5 menit terakhir, bukan arsip. Arsipnya adalah log JSON + audit_log.

export const METRICS_WINDOW_MS = 5 * 60 * 1000
export const MAX_WINDOW_ENTRIES = 300 // ring buffer error rate (§2.2.1 M1)
export const MAX_SAMPLES_PER_ROUTE = 100 // sampel latensi per route (§2.2.1 M2)
export const MAX_RECENT_ERRORS = 50 // ring buffer error terakhir (§2k D-10)
export const RSS_LIMIT_MB = 256 // mem_limit backend di Compose (tech-stack §3.2c)
export const ERROR_RATE_ALERT_PCT = 5 // ambang AL-1 (§5.3)
export const ERROR_COUNT_ALERT = 10 // > 10 error 5xx / 5 mnt juga alert (demo: total request kecil)
export const P95_ALERT_MS = 2000
export const DISK_WARN_PCT = 20
export const DISK_CRITICAL_PCT = 10

export interface DbPoolStats {
  /** Semua koneksi peran+database ini (BUKAN persis pool proses ini —
   *  lihat refreshRuntimeMetrics di core/health.ts: peran runtime hanya
   *  dipakai backend ini, jadi praktis sama — tapi labelnya tidak
   *  mengklaim persis; temuan putaran 3 N5). */
  total: number
  idle: number
  /** Menunggu lock/IO — wait_event_type 'Activity' dikeluarkan (health.ts). */
  waiting: number
  /** Pool maks. aplikasi: 5 (panduan §2b butir 5 — menggantikan angka 20 di observabilitas §2.2 M3). */
  max: number
}

export interface RecentError {
  ts: string
  request_id: string
  method: string
  route: string
  status: number
  error_code: string
  error_name: string
  msg: string
}

export interface RouteLatency {
  route: string
  p50_ms: number
  p95_ms: number
  count: number
}

export interface MetricsSnapshot {
  uptime_s: number
  restart_count: number
  rss_mb: number
  rss_limit_mb: number
  disk_free_pct: number | null
  db_pool: DbPoolStats
  /** Error rate JENDELA 5 menit (capped 300 entri — lihat N2 di bawah). */
  error_rate_5m_pct: number
  /** Jumlah error 5xx dalam JENDELA 5 menit. */
  errors_5m: number
  /** Jumlah request dalam JENDELA 5 menit. */
  requests_5m: number
  /** Latensi p50/p95 per route dari sampel JENDELA (maks. 100/route). */
  slowest_routes_p95_ms: RouteLatency[]
  /**
   * DUA SEMANTIK BERBEDA — DOKUMENTASI (temuan putaran 3 N2; sengaja
   * TIDAK disatukan jendelanya — mengubah bentuk respons H-1 berisiko):
   * - `error_rate_5m_pct` / `errors_5m` / `requests_5m` /
   *   `slowest_routes_p95_ms`: BERJENDELA 5 menit (METRICS_WINDOW_MS),
   *   capped MAX_WINDOW_ENTRIES (300) entri — entri lama DIBUANG, jadi
   *   angka ini adalah "5 menit terakhir", bukan sejak start.
   * - `status_counts`: KUMULATIF sejak proses start (tidak pernah
   *   di-prune / di-reset kecuali restart proses).
   * - `recent_errors`: 50 error terakhir (MAX_RECENT_ERRORS), BUKAN
   *   jendela waktu. Deskripsi yang sama ada di detail OpenAPI
   *   GET /api/v1/admin/metrics (core/health.ts).
   */
  status_counts: Record<string, number>
  recent_errors: RecentError[]
  /**
   * Jumlah kegagalan tulis audit auth sejak proses start (putaran 7,
   * LOW #3) — KUMULATIF, bukan jendela 5 menit (seperti status_counts).
   * Dinaikkan pgAuditSink (core/auth/index.ts) + service.logout saat
   * sink melempar. Discord hanya alert >=500: kegagalan audit dicek
   * lewat angka ini / log warn 'audit write failed (auth)'.
   */
  audit_write_failed: number
  /**
   * Jumlah kegagalan simpan replay Idempotency-Key sejak proses start
   * (putaran 8, O-2) — KUMULATIF, bukan jendela 5 menit (seperti
   * audit_write_failed). Dinaikkan idempotencyPutBestEffort
   * (core/idempotency.ts) saat PUT replay gagal: replay hilang, jadi
   * retry berikutnya mengulang mutasi -> 409 DUPLICATE, bukan hasil
   * tersimpan — tetap benar, hanya kurang nyaman. Dicek lewat angka ini
   * / log warn 'idempotency replay save failed'.
   */
  idempotency_put_failed: number
}

export interface RecordInput {
  status: number
  route: string
  method: string
  durationMs: number
  requestId?: string
  errorCode?: string
  errorName?: string
  msg?: string
}

interface WindowEntry {
  ts: number
  status: number
}

/** Persentil dari sampel yang SUDAH diurutkan (nearest-rank). */
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const rank = Math.ceil((p / 100) * sorted.length)
  return sorted[Math.min(rank, sorted.length) - 1]!
}

export class MetricsStore {
  private readonly startedAt = Date.now()
  private restartCount = 0
  private window: WindowEntry[] = []
  private latencies = new Map<string, number[]>()
  private statusCounts: Record<string, number> = {}
  private errors: RecentError[] = []
  private dbPool: DbPoolStats = { total: 0, idle: 0, waiting: 0, max: 5 }
  private diskFreePct: number | null = null
  /** Kegagalan tulis audit auth sejak start (putaran 7, LOW #3). */
  private auditWriteFailed = 0
  /** Kegagalan simpan replay Idempotency-Key sejak start (putaran 8, O-2). */
  private idempotencyPutFailed = 0

  /**
   * Catat satu request selesai. Dipanggil SATU kali per request — dari
   * onAfterHandle (sukses) ATAU onError (gagal), bukan keduanya.
   */
  record(input: RecordInput, nowMs: number = Date.now()): void {
    this.pruneWindow(nowMs)
    this.window.push({ ts: nowMs, status: input.status })
    if (this.window.length > MAX_WINDOW_ENTRIES) this.window.shift()

    const key = `${input.method} ${input.route}`
    const samples = this.latencies.get(key) ?? []
    samples.push(Math.round(input.durationMs))
    if (samples.length > MAX_SAMPLES_PER_ROUTE) samples.shift()
    this.latencies.set(key, samples)

    const statusKey = String(input.status)
    this.statusCounts[statusKey] = (this.statusCounts[statusKey] ?? 0) + 1

    if (input.status >= 500) {
      this.errors.push({
        ts: new Date(nowMs).toISOString(),
        request_id: input.requestId ?? 'req_unknown',
        method: input.method,
        route: input.route,
        status: input.status,
        error_code: input.errorCode ?? 'INTERNAL_ERROR',
        error_name: input.errorName ?? 'Error',
        msg: (input.msg ?? 'Terjadi kesalahan di server').slice(0, 200),
      })
      if (this.errors.length > MAX_RECENT_ERRORS) this.errors.shift()
    }
  }

  /** Kegagalan tulis audit auth (putaran 7, LOW #3) — counter kumulatif. */
  recordAuditWriteFailed(): void {
    this.auditWriteFailed += 1
  }

  /** Kegagalan simpan replay Idempotency-Key (putaran 8, O-2) — counter kumulatif. */
  recordIdempotencyPutFailed(): void {
    this.idempotencyPutFailed += 1
  }

  /** Statistik pool DB — diisi pemanggil (driver Postgres); default max 5. */
  setDbPool(stats: Partial<DbPoolStats>): void {
    this.dbPool = { ...this.dbPool, ...stats }
  }

  /** Persen disk bebas (0-100) — diisi readiness check / cron; null bila belum diukur. */
  setDiskFreePct(pct: number | null): void {
    this.diskFreePct = pct === null ? null : Math.max(0, Math.min(100, pct))
  }

  /**
   * Jumlah restart proses (M6). Di dalam proses nilainya 0 — Docker
   * RestartCount tidak terlihat dari dalam container; bila agen health/admin
   * membacanya dari luar, teruskan ke sini lewat setter ini.
   */
  setRestartCount(n: number): void {
    this.restartCount = Math.max(0, Math.floor(n))
  }

  getRecentErrors(limit = 10): RecentError[] {
    return this.errors.slice(-limit)
  }

  getStatusCounts(): Record<string, number> {
    return { ...this.statusCounts }
  }

  /** M1: error rate 5 menit — { ratePct, errors5m, requests5m }. */
  errorRate5m(nowMs: number = Date.now()): { ratePct: number; errors5m: number; requests5m: number } {
    this.pruneWindow(nowMs)
    const requests5m = this.window.length
    const errors5m = this.window.filter((e) => e.status >= 500).length
    const ratePct = requests5m === 0 ? 0 : Math.round((errors5m / requests5m) * 1000) / 10
    return { ratePct, errors5m, requests5m }
  }

  /**
   * AL-1: error rate naik (§5.3) — > 10 error 5xx dalam 5 menit, ATAU
   * > 5% dengan sampel yang cukup (>= 10 request). Sampel kecil TIDAK
   * memicu alert berbasis rate: 1 request gagal = 100%, tetapi itu satu
   * error — dan satu error sudah mengirim alert server-error sendiri
   * (discord.ts). Tanpa batas ini, setiap 500 pertama membunyikan 2 alert.
   */
  shouldAlertErrorRate(nowMs: number = Date.now()): boolean {
    const { ratePct, errors5m, requests5m } = this.errorRate5m(nowMs)
    if (requests5m === 0) return false
    if (errors5m > ERROR_COUNT_ALERT) return true
    return requests5m >= 10 && ratePct > ERROR_RATE_ALERT_PCT
  }

  /** M2: p50/p95 per route, diurutkan p95 tertinggi dulu (maks. 5 route). */
  slowestRoutes(limit = 5): RouteLatency[] {
    const rows: RouteLatency[] = []
    for (const [route, samples] of this.latencies) {
      const sorted = [...samples].sort((a, b) => a - b)
      rows.push({ route, p50_ms: percentile(sorted, 50), p95_ms: percentile(sorted, 95), count: samples.length })
    }
    rows.sort((a, b) => b.p95_ms - a.p95_ms)
    return rows.slice(0, limit)
  }

  /** Snapshot lengkap untuk GET /api/v1/admin/metrics (Super Admin saja). */
  snapshot(nowMs: number = Date.now()): MetricsSnapshot {
    const { ratePct, errors5m, requests5m } = this.errorRate5m(nowMs)
    return {
      uptime_s: Math.max(0, Math.floor((nowMs - this.startedAt) / 1000)),
      restart_count: this.restartCount,
      rss_mb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      rss_limit_mb: RSS_LIMIT_MB,
      disk_free_pct: this.diskFreePct,
      db_pool: { ...this.dbPool },
      error_rate_5m_pct: ratePct,
      errors_5m: errors5m,
      requests_5m: requests5m,
      slowest_routes_p95_ms: this.slowestRoutes(),
      status_counts: this.getStatusCounts(),
      recent_errors: this.getRecentErrors(10),
      audit_write_failed: this.auditWriteFailed,
      idempotency_put_failed: this.idempotencyPutFailed,
    }
  }

  /** Hanya untuk test: kosongkan semua buffer. */
  reset(): void {
    this.window = []
    this.latencies.clear()
    this.statusCounts = {}
    this.errors = []
    this.auditWriteFailed = 0
    this.idempotencyPutFailed = 0
  }

  private pruneWindow(nowMs: number): void {
    const cutoff = nowMs - METRICS_WINDOW_MS
    while (this.window.length > 0 && this.window[0]!.ts < cutoff) this.window.shift()
  }
}

/** Singleton proses — SATU backend = SATU store (tidak ada cluster). */
export const metrics = new MetricsStore()

// `recordRequest` (re-export record() singleton) DIHAPUS putaran 3 N6:
// tidak punya caller — pemanggil memakai `metrics`/`metricsStore.record`
// langsung (core/logger.ts, app.ts). Jangan hidupkan lagi tanpa caller.
export const getMetricsSnapshot = (nowMs?: number): MetricsSnapshot => metrics.snapshot(nowMs)
export const getRecentErrors = (limit?: number): RecentError[] => metrics.getRecentErrors(limit)
export const setDbPoolStats = (stats: Partial<DbPoolStats>): void => metrics.setDbPool(stats)
export const setDiskFreePct = (pct: number | null): void => metrics.setDiskFreePct(pct)

/**
 * Baca persen disk bebas dari filesystem root (M5). Dipakai readiness check
 * / cron — BUKAN tiap request (statfs murah, tapi tidak perlu tiap request).
 * Mengembalikan null bila tidak bisa dibaca (bukan error — metrik opsional).
 */
export function readDiskFreePct(): number | null {
  try {
    const s = statfsSync('/')
    if (!s.blocks || s.blocks === 0) return null
    return Math.round((s.bavail / s.blocks) * 1000) / 10
  } catch {
    return null
  }
}
