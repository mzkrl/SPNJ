// SuperPNJ — lib/rate-limit.ts — rate limiting login per-IP + helper 429
// (panduan §2f, security.md A-03/A-04).
//
// SUMBER KEBENARAN LOCKOUT LOGIN (putaran 5): HANYA `core/auth/session.ts`
// (pgStore) — dua jalur di sana, keduanya di Postgres:
//   (1) baris `users` (failed_login_attempts / locked_until) untuk email
//       yang terdaftar, dan
//   (2) tabel `login_attempts` (migrasi 002) per identifier email lowercase
//       untuk email yang TIDAK terdaftar (supaya lockout tidak membocorkan
//       apakah akun terdaftar).
//   Keduanya: 5 gagal -> kunci 15 menit; kunci kedaluwarsa -> hitungan
//   mulai lagi dari 1; gagal saat terkunci TIDAK memperpanjang kunci.
//   Lihat recordLoginFailure / recordLoginFailureByEmail di session.ts.
//
// YANG DIHAPUS PUTARAN 5 (tiga implementasi lockout paralel = dead code +
// risiko drift — temuan scanner putaran 5):
// - `core/rate-limit.ts` (verifyLogin/checkLoginLock/recordLoginFailure/
//   clearLoginFailures + MAX_ATTEMPTS/LOCK_MINUTES): NOL caller produksi,
//   hanya security.test.ts. Dihapus; konstanta kanonik kini
//   MAX_FAILED_LOGINS / LOCKOUT_MINUTES di core/auth/service.ts.
// - Fungsi DB di file ini (verifyLogin/checkLoginLock/recordLoginFailure/
//   clearLoginFailures/checkWindowLimit/checkSensitiveLimit + tabel
//   `login_throttle` migrasi 003 + SENSITIVE_LIMITS + identifier helpers):
//   NOL caller produksi — B-14 ditegakkan `takeFromWindow` in-memory di
//   modul event (lib/rate-window.ts), bukan fungsi-fungsi ini. Dihapus
//   beserta test mock-SQL-nya (lib/rate-limit.test.ts).
// - CATATAN: tabel `login_throttle` (migrasi 003) kini yatim — tidak ada
//   kode yang membacanya. TIDAK di-drop di putaran ini (butuh migrasi
//   DROP TABLE sendiri + keputusan koordinator); biarkan sampai ada
//   migrasi pembersihan.
//
// YANG TERSISA DI FILE INI (dipakai produksi):
// - `createLoginIpLimiter` — elysia-rate-limit@^5.1.2, penahan banjir
//   per-IP (A-04, 10/menit) di grup login SAJA (core/auth/index.ts,
//   scoping 'plugin'). BUKAN sumber kebenaran lockout — lockout akun
//   tetap di pgStore di atas.
// - `getClientIp` — IP klien di balik proxy (dipakai generator limiter).
// - `rateLimitedResponse` — pembangun 429 bersama (bentuk OpenAPI §1.4).

import { rateLimit } from 'elysia-rate-limit'

/** A-04: maks. percobaan login per IP per menit (plugin elysia-rate-limit). */
export const LOGIN_IP_MAX_PER_MINUTE = 10
export const LOGIN_IP_WINDOW_MS = 60_000

/**
 * IP klien di balik reverse proxy (Caddy) + Cloudflare.
 * Urutan: CF-Connecting-IP (diisi Cloudflare edge — paling tepercaya) ->
 * X-Real-IP (diisi Caddy) -> X-Forwarded-For (entri pertama) -> 'unknown'.
 * JANGAN pakai server.requestIP() di sini: di balik Caddy ia mengembalikan
 * IP reverse-proxy, sehingga semua user berbagi satu limit (panduan §2f
 * butir 5).
 *
 * KEPERCAYAAN HEADER (temuan putaran 5, DIVERIFIKASI 28 Nov 2026;
 * penalaran diperbaiki putaran 7 — komentar lama di sini SALAH):
 * Header-header ini hanya tepercaya KARENA satu-satunya ingress adalah
 * Cloudflare Tunnel -> backend — diverifikasi read-only di VPS:
 * `cloudflared tunnel run` aktif dan config-nya me-route `api.ajsb.tech`
 * -> http://localhost:3000. Backend TIDAK listen 0.0.0.0:3000 — sejak
 * putaran 6 ia bind LOOPBACK SAJA (`app.listen({ hostname: '127.0.0.1',
 * port: env.port })` di src/index.ts), jadi koneksi langsung dari luar
 * ke :3000 DITOLAK di level socket (bukan cuma timeout) — satu-satunya
 * yang bisa mencapai backend adalah proses di localhost itu sendiri
 * (cloudflared). Security group Tencent yang hanya membuka SSH adalah
 * pertahanan kedua, bukan yang utama. Cloudflare menimpa
 * CF-Connecting-IP dengan IP asli klien, jadi header spoofed dari luar
 * tidak pernah sampai ke backend.
 * JANGAN percaya header ini bila backend diekspos langsung ke internet
 * (mis. bind diubah ke 0.0.0.0 DAN security group dibuka untuk :3000):
 * penyerang bisa memalsukan CF-Connecting-IP dan melewati limiter
 * per-IP maupun lockout per-IP.
 * Bila itu terjadi, batasi trust ke IP Cloudflare / hapus kepercayaan
 * header ini — JANGAN diam-diam mengandalkan header dari klien langsung.
 */
export function getClientIp(request: Request): string {
  const h = request.headers
  const cf = h.get('cf-connecting-ip')?.trim()
  if (cf) return cf
  const real = h.get('x-real-ip')?.trim()
  if (real) return real
  const forwarded = h.get('x-forwarded-for')?.split(',')[0]?.trim()
  if (forwarded) return forwarded
  return 'unknown'
}

// ---------------------------------------------------------------------------
// Respons 429 (bentuk OpenAPI §1.4).
// ---------------------------------------------------------------------------

/**
 * Body error 429 bentuk OpenAPI §1.4 + header Retry-After.
 *
 * CATATAN (temuan putaran 3 N3/N6): helper ini TIDAK PUNYA caller produksi
 * saat ini — respons 429 lockout login dibangun langsung di
 * core/auth/index.ts via `status()`. Helper ini DIPERTAHANKAN (bukan
 * dihapus) sebagai pembangun 429 bersama untuk respons rate-limit
 * berikutnya + dicakup test (lib/rate-limit.test.ts 'terkunci -> 429').
 * Bila suatu route memakainya, ingat: handler yang mengembalikan Response
 * mentah tetap tercatat status aslinya di metrik/log karena requestContext
 * (core/logger.ts) membaca `responseValue` dulu — jangan mengandalkan
 * `set.status` untuk jalur ini.
 * (Putaran 4) `requestId` opsional — bila diisi, `request_id` disertakan
 * top-level (observabilitas §2.3.2), bukan di dalam `error`.
 */
export function rateLimitedResponse(retryAfterSec: number, requestId?: string): Response {
  const body = JSON.stringify({
    error: {
      code: 'RATE_LIMITED',
      message: 'Terlalu banyak percobaan. Coba lagi sebentar lagi.',
    },
    ...(requestId ? { request_id: requestId } : {}),
  })
  return new Response(body, {
    status: 429,
    headers: {
      'content-type': 'application/json',
      'retry-after': String(Math.max(1, Math.ceil(retryAfterSec))),
    },
  })
}

// ---------------------------------------------------------------------------
// Plugin elysia-rate-limit@^5.1.2 — penahan banjir per-IP (lapis 1).
// Dipakai KHUSUS di grup login (core/auth/index.ts), BUKAN global —
// dipasang DI DALAM `.guard()` grup login: `.guard({ schema: 'merge' },
// (app) => app.use(createLoginIpLimiter()).post('/login', ...))`.
// JANGAN `.use()` di level app/plugin auth: hook-nya bocor ke route lain.
// Catatan perilaku 5.1.2 (dicek dari dist/index.mjs):
// - generator DEFAULT memakai server.requestIP() -> IP Caddy (semua user
//   berbagi satu limit). Generator custom di bawah membaca CF-Connecting-IP
//   / X-Real-IP dulu (lihat getClientIp) — WAJIB, jangan pakai default.
// - errorResponse berupa Response -> di-clone + ditambah header
//   RateLimit-* dan Retry-After oleh plugin (headers: true).
// - countFailedRequest: true -> login gagal (401) TETAP dihitung menuju
//   batas per-IP. Default false akan mengembalikan hitungan saat handler
//   error — untuk login itu salah: banjir password salah tidak akan
//   pernah mencapai batas.
// - Store in-memory (@alloc/quick-lru): hilang saat restart. Itu sebabnya
//   lockout akun (5 gagal -> 15 menit) TIDAK boleh bergantung pada plugin
//   ini — sumber kebenarannya pgStore di core/auth/session.ts.
//
// PERINGATAN SCALE-OUT (temuan putaran 5): store limiter ini IN-MEMORY
// PER PROSES. Aman kini: PM2 fork, 1 instance (terverifikasi) — batas
// 10/menit/IP berlaku efektif untuk seluruh trafik. Bila backend di-scale
// ke cluster / multi-instance (PM2 cluster mode, beberapa replica, atau
// lebih dari satu VPS), SETIAP instance membawa hitungannya sendiri dan
// limit efektif menjadi 10×N per IP SECARA DIAM-DIAM — tanpa perubahan
// kode dan tanpa peringatan apa pun. Sebelum scale-out, ganti store ini
// ke store bersama (Redis / tabel Postgres) atau terima limit 10×N itu
// secara eksplisit. JANGAN scale-out tanpa menangani ini.
// ---------------------------------------------------------------------------

export function createLoginIpLimiter(opts?: { max?: number; durationMs?: number }) {
  const max = opts?.max ?? LOGIN_IP_MAX_PER_MINUTE
  const duration = opts?.durationMs ?? LOGIN_IP_WINDOW_MS
  return rateLimit({
    max,
    duration,
    // scoping 'plugin' — WAJIB, bukan 'global': 'global' mendaftarkan hook
    // limiter ke SELURUH aplikasi (insiden putaran 1: semua modul ikut 429).
    // 'plugin' membatasi hook ke instance tempat plugin ini dipasang — yaitu
    // guard grup login di core/auth/index.ts — jadi route lain tidak kena.
    scoping: 'plugin',
    countFailedRequest: true,
    headers: true,
    generator: (request) => getClientIp(request as unknown as Request),
    errorResponse: new Response(
      JSON.stringify({
        error: { code: 'RATE_LIMITED', message: 'Terlalu banyak percobaan login. Coba lagi sebentar lagi.' },
      }),
      { status: 429, headers: { 'content-type': 'application/json' } },
    ),
  })
}
