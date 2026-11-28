// SuperPNJ — src/test/default-deny.test.ts — default-deny (QA lead, Sprint 0).
// Prinsip (security.md P0-02; panduan §5 langkah 9): setiap route di luar
// whitelist MENOLAK request tanpa token dengan 401. Route baru yang lupa
// dipasangi guard akan MERAH di sini secara otomatis — itu gunanya test ini.
// Dijalankan: `bun --filter backend test` / `bun test src/test/`.
// Bun test — JANGAN Jest/Vitest/Mocha. Route test via app.handle (tanpa port).
//
// Whitelist (sesuai penugasan; panduan yang menang bila skill bertentangan):
//   GET  /api/v1/health
//   GET  /api/v1/health/ready
//   POST /api/v1/auth/login
//   GET  /api/v1/status/summary
//   GET  /api/v1/public/events     (daftar event publik, tanpa login)
//   GET  /api/v1/verify/*            (verifikasi sertifikat publik, OpenAPI §10)
// Dikecualikan dari loop 401 dengan alasan TERTULIS (bukan dilupakan):
//   - /openapi, /openapi/json — UI + spek dokumentasi publik.
//   - POST /api/v1/admin/seed/reset dan GET /api/v1/status — SENGAJA 404
//     tanpa key (jangan bocorkan keberadaan route; SEC-09). Perilakunya
//     diasert di security.test.ts skenario 5, bukan di sini.
//   - /api/v1/verify/* dan /api/v1/status/summary BELUM ADA sebagai route
//     (Sprint 1) — entri whitelist di atas bersifat forward-looking; bila
//     route itu dibuat TANPA sengaja terbuka, loop di bawah menangkapnya
//     karena route tersebut tidak ada di whitelist HANYA bila path-nya
//     berbeda — periksa kembali whitelist saat menambah route publik.
//
// STATUS SAAT DITULIS (25 Nov 2026): 5 stub modul (/_stub) BELUM memakai
// guard -> 5 test loop MERAH dengan sengaja. Jangan longgarkan ekspektasi;
// pasang guard-nya (panduan §5 langkah 9).
import { describe, expect, test } from 'bun:test'
import { app } from '../app'

/** Route publik yang BOLEH diakses tanpa token. */
export const WHITELIST = [
  'GET /api/v1/health',
  'GET /api/v1/health/ready',
  'POST /api/v1/auth/login',
  'GET /api/v1/status/summary',
  // GET /api/v1/public/events — daftar event publik (landing page, tanpa
  // login; lihat publicEventRoutes di modules/event). Ditambahkan
  // rekonsiliasi 25 Nov 2026: route ini publik MENURUT DESAIN, jadi
  // whitelist yang benar memuatnya (sebelumnya loop 401 salah menuntut 401
  // untuk route publik).
  'GET /api/v1/public/events',
] as const
const WHITELIST_PREFIXES = ['GET /api/v1/verify/'] as const

/** Route yang SENGAJA 404 tanpa key (bukan 401) — diasert terpisah. */
const INTENTIONAL_404 = new Set(['POST /api/v1/admin/seed/reset', 'GET /api/v1/status'])

/** Dokumentasi publik — bukan permukaan API. */
const DOCS_PREFIXES = ['GET /openapi', 'GET /openapi/json']

function isWhitelisted(method: string, path: string): boolean {
  const key = `${method} ${path}`
  if ((WHITELIST as readonly string[]).includes(key)) return true
  return WHITELIST_PREFIXES.some((p) => key.startsWith(p))
}

function isExcluded(method: string, path: string): boolean {
  const key = `${method} ${path}`
  if (INTENTIONAL_404.has(key)) return true
  return DOCS_PREFIXES.some((p) => key.startsWith(p))
}

/** Ganti :param di path route dengan nilai dummy agar request-nya routable. */
function concretePath(path: string): string {
  return path.replace(/:[A-Za-z0-9_]+/g, 'x')
}

const guardedRoutes = app.routes.filter((r) => {
  const key = `${r.method} ${r.path}`
  // OPTIONS /* adalah preflight CORS (bukan route API) — harus 204, bukan
  // 401; dikecualikan dari loop (rekonsiliasi 25 Nov 2026).
  if (r.method === 'OPTIONS') return false
  return !isWhitelisted(r.method, r.path) && !isExcluded(r.method, r.path)
})

describe('default-deny — semua route non-whitelist tanpa token -> 401', () => {
  test('whitelist berisi tepat 6 entri penugasan (5 eksak + prefix /api/v1/verify/*)', () => {
    expect([...WHITELIST]).toEqual([
      'GET /api/v1/health',
      'GET /api/v1/health/ready',
      'POST /api/v1/auth/login',
      'GET /api/v1/status/summary',
      'GET /api/v1/public/events',
    ])
    expect([...WHITELIST_PREFIXES]).toEqual(['GET /api/v1/verify/'])
  })

  test('loop menemukan route non-whitelist untuk diperiksa (anti-false-green)', () => {
    // Bila loop kosong, test di bawah tidak ada — gerbang jadi diam-diam lolos.
    expect(guardedRoutes.length).toBeGreaterThan(0)
  })

  for (const route of guardedRoutes) {
    test(`${route.method} ${route.path} tanpa token -> 401`, async () => {
      const res = await app.handle(
        new Request(`http://localhost${concretePath(route.path)}`, {
          method: route.method,
          headers: { 'content-type': 'application/json' },
        }),
      )
      expect(res.status).toBe(401)
    })
  }

  test('kontrol whitelist: GET /api/v1/health tanpa token -> 200', async () => {
    const res = await app.handle(new Request('http://localhost/api/v1/health'))
    expect(res.status).toBe(200)
  })

  test('kontrol whitelist: GET /api/v1/health/ready tanpa token -> 200/503 (bukan 401)', async () => {
    // Putaran 15 — isolasi jendela limiter readiness: pakai IP test sendiri
    // (TEST-NET-3) supaya kontrol ini tidak berbagi jendela `ready:unknown`
    // dengan banjir round10 — tanpa ini, kontrol ini bisa 429 bila jalan
    // setelah flood test dalam jendela 60 detik yang sama (CI 46095558937).
    const res = await app.handle(
      new Request('http://localhost/api/v1/health/ready', {
        headers: { 'x-real-ip': '203.0.113.99' },
      }),
    )
    expect([200, 503]).toContain(res.status)
  })

  test('pengecualian 404: POST /api/v1/admin/seed/reset tanpa key -> 404 (bukan 401)', async () => {
    const res = await app.handle(
      new Request('http://localhost/api/v1/admin/seed/reset', { method: 'POST' }),
    )
    expect(res.status).toBe(404)
  })

  test('pengecualian 404: GET /api/v1/status tanpa key -> 404 (bukan 401)', async () => {
    const res = await app.handle(new Request('http://localhost/api/v1/status'))
    expect(res.status).toBe(404)
  })
})
