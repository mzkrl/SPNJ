// SuperPNJ — src/core/metrics.test.ts — 6 metrik in-memory (§2.2).
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha.
import { describe, expect, test } from 'bun:test'
import { MetricsStore, percentile } from './metrics'

const NOW = Date.now()

function storeWith(n5xx: number, nOk: number, now = NOW): MetricsStore {
  const s = new MetricsStore()
  for (let i = 0; i < nOk; i++) {
    s.record({ status: 200, route: '/api/v1/health', method: 'GET', durationMs: 10 }, now)
  }
  for (let i = 0; i < n5xx; i++) {
    s.record(
      { status: 500, route: '/api/v1/peminjaman', method: 'POST', durationMs: 100, requestId: `req_${i}`, errorCode: 'INTERNAL_ERROR', errorName: 'Error' },
      now,
    )
  }
  return s
}

describe('M1 error rate 5 menit', () => {
  test('10 error dari 100 request -> 10%', () => {
    const s = storeWith(10, 90)
    const r = s.errorRate5m(NOW)
    expect(r.requests5m).toBe(100)
    expect(r.errors5m).toBe(10)
    expect(r.ratePct).toBe(10)
  })

  test('sampel kecil tidak memicu alert rate (1-3 request gagal = satu error, bukan tren)', () => {
    expect(storeWith(3, 0).shouldAlertErrorRate(NOW)).toBe(false)
    expect(storeWith(1, 0).shouldAlertErrorRate(NOW)).toBe(false)
  })

  test('tanpa request -> 0%, tidak alert', () => {
    const s = new MetricsStore()
    expect(s.errorRate5m().ratePct).toBe(0)
    expect(s.shouldAlertErrorRate()).toBe(false)
  })

  test('alert bila > 5% ATAU > 10 error 5xx (demo: total request kecil)', () => {
    expect(storeWith(6, 94).shouldAlertErrorRate(NOW)).toBe(true) // 6%
    expect(storeWith(11, 1000).shouldAlertErrorRate(NOW)).toBe(true) // 11 error, rate ~1%
    expect(storeWith(5, 95).shouldAlertErrorRate(NOW)).toBe(false) // 5% pas — tidak >
    expect(storeWith(10, 1000).shouldAlertErrorRate(NOW)).toBe(false) // 10 pas — tidak >
  })

  test('entri lebih tua dari 5 menit keluar dari window', () => {
    const s = storeWith(10, 90, NOW)
    const r = s.errorRate5m(NOW + 5 * 60 * 1000 + 1)
    expect(r.requests5m).toBe(0)
    expect(r.errors5m).toBe(0)
  })

  test('window dibatasi 300 entri', () => {
    const s = new MetricsStore()
    for (let i = 0; i < 400; i++) {
      s.record({ status: 200, route: '/api/v1/health', method: 'GET', durationMs: 1 }, NOW)
    }
    expect(s.errorRate5m(NOW).requests5m).toBe(300)
  })
})

describe('M2 latensi p50/p95 per route', () => {
  test('persentil dihitung benar; sampel per route dibatasi 100', () => {
    expect(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 50)).toBe(50)
    expect(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 95)).toBe(100)
    expect(percentile([], 95)).toBe(0)
    const s = new MetricsStore()
    for (let i = 0; i < 150; i++) {
      s.record({ status: 200, route: '/api/v1/peminjaman', method: 'GET', durationMs: i }, NOW)
    }
    const rows = s.slowestRoutes()
    expect(rows).toHaveLength(1)
    expect(rows[0]!.count).toBe(100) // 100 sampel terakhir (50..149)
    expect(rows[0]!.p50_ms).toBe(99)
    expect(rows[0]!.p95_ms).toBe(144)
  })

  test('slowestRoutes diurutkan p95 tertinggi dulu', () => {
    const s = new MetricsStore()
    s.record({ status: 200, route: '/api/v1/cepat', method: 'GET', durationMs: 5 }, NOW)
    s.record({ status: 200, route: '/api/v1/lambat', method: 'GET', durationMs: 3000 }, NOW)
    expect(s.slowestRoutes()[0]!.route).toBe('GET /api/v1/lambat')
  })
})

describe('ring buffer error maks. 50 + counters per status', () => {
  test('error ke-51 membuang error pertama', () => {
    const s = new MetricsStore()
    for (let i = 0; i < 55; i++) {
      s.record(
        { status: 500, route: '/api/v1/x', method: 'GET', durationMs: 1, requestId: `req_${i}`, errorCode: 'INTERNAL_ERROR', errorName: 'Error' },
        NOW,
      )
    }
    const recent = s.getRecentErrors(100)
    expect(recent).toHaveLength(50)
    expect(recent[0]!.request_id).toBe('req_5')
    expect(recent[49]!.request_id).toBe('req_54')
  })

  test('4xx tidak masuk ring buffer error, tapi dihitung di counters', () => {
    const s = new MetricsStore()
    s.record({ status: 404, route: '/api/v1/x', method: 'GET', durationMs: 1 }, NOW)
    expect(s.getRecentErrors()).toHaveLength(0)
    expect(s.getStatusCounts()).toEqual({ '404': 1 })
  })

  test('audit_write_failed: counter kumulatif naik per kegagalan audit, reset mengosongkan (putaran 7, LOW #3)', () => {
    const s = new MetricsStore()
    expect(s.snapshot(NOW).audit_write_failed).toBe(0)
    s.recordAuditWriteFailed()
    s.recordAuditWriteFailed()
    expect(s.snapshot(NOW).audit_write_failed).toBe(2)
    s.reset()
    expect(s.snapshot(NOW).audit_write_failed).toBe(0)
  })

  test('idempotency_put_failed: counter kumulatif naik per kegagalan PUT replay, reset mengosongkan (putaran 8, O-2)', () => {
    const s = new MetricsStore()
    expect(s.snapshot(NOW).idempotency_put_failed).toBe(0)
    s.recordIdempotencyPutFailed()
    expect(s.snapshot(NOW).idempotency_put_failed).toBe(1)
    s.reset()
    expect(s.snapshot(NOW).idempotency_put_failed).toBe(0)
  })

  test('snapshot berisi 6 metrik (§2.2.2) dengan bentuk yang diharapkan admin.ts', () => {
    const s = storeWith(2, 8)
    s.setDbPool({ total: 6, idle: 4, waiting: 0, max: 5 })
    s.setDiskFreePct(64)
    const snap = s.snapshot(NOW)
    expect(snap.error_rate_5m_pct).toBe(20)
    expect(snap.errors_5m).toBe(2)
    expect(snap.requests_5m).toBe(10)
    expect(snap.db_pool).toEqual({ total: 6, idle: 4, waiting: 0, max: 5 })
    expect(snap.disk_free_pct).toBe(64)
    expect(snap.rss_limit_mb).toBe(256)
    expect(snap.restart_count).toBe(0)
    expect(snap.uptime_s).toBeGreaterThanOrEqual(0)
    expect(snap.recent_errors).toHaveLength(2)
    expect(snap.slowest_routes_p95_ms.length).toBeGreaterThan(0)
  })
})
