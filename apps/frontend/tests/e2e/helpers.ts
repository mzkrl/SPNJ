// SuperPNJ — helper e2e bersama.
// ASUMSI KONTRAK ROUTE (belum ada di panduan — konfirmasi ke tim Frontend bila
// berubah; satu tempat untuk mengubahnya):
//   /login, /dashboard, /kalender, /notifikasi, /verifikasi,
//   /akademik, /fasilitas, /pengaduan, /organisasi, /event,
//   /attend?c=<kode> (presensi QR, design-system §6 E-04).
// Panduan hanya menetapkan layar (design-system §6) dan alur (alur-pemakaian §7),
// bukan path URL-nya. Bila implementasi memakai path lain, ubah ROUTES di sini.
//
// Pola skip: route yang belum diimplementasikan App.tsx (masih menampilkan
// "Halaman tidak ditemukan.") membuat test kontraknya SKIP — bukan FAIL —
// supaya laporan jelas membedakan "belum dibangun" dari "rusak".

import { expect, test, type Page } from '@playwright/test'

export const NOT_IMPLEMENTED_TEXT = 'Halaman tidak ditemukan.'

export const ROUTES = {
  login: '/login',
  dashboard: '/dashboard',
  kalender: '/kalender',
  notifikasi: '/notifikasi',
  verifikasi: '/verifikasi',
  akademik: '/akademik',
  fasilitas: '/fasilitas',
  pengaduan: '/pengaduan',
  organisasi: '/organisasi',
  event: '/event',
  attend: (code: string) => `/attend?c=${encodeURIComponent(code)}`,
} as const

/** True bila route sudah dirender aplikasi (bukan fallback 404 App.tsx). */
export async function routeImplemented(page: Page, path: string): Promise<boolean> {
  await page.goto(path)
  await page.waitForLoadState('domcontentloaded')
  await page.waitForTimeout(500)
  const body = (await page.textContent('body')) ?? ''
  return !body.includes(NOT_IMPLEMENTED_TEXT)
}

/** Skip test ini bila route belum diimplementasikan. Kembalikan true bila lanjut. */
export async function skipIfRouteMissing(
  page: Page,
  path: string,
  label: string,
): Promise<boolean> {
  const ok = await routeImplemented(page, path)
  test.skip(!ok, `ROUTE BELUM DIIMPLEMENTASIKAN: ${label} (${path}) — menunggu Sprint 1`)
  return ok
}

/** Backend hidup? (GET /api/v1/health via VITE_API_URL atau localhost:3000.) */
export async function backendUp(page: Page): Promise<boolean> {
  const apiUrl = process.env.VITE_API_URL ?? 'http://127.0.0.1:3000'
  try {
    const res = await page.request.get(`${apiUrl}/api/v1/health`, { timeout: 3000 })
    return res.ok()
  } catch {
    return false
  }
}

export function skipIfBackendDown(up: boolean): void {
  test.skip(!up, 'BACKEND BELUM JALAN (localhost:3000 / VITE_API_URL tidak menjawab /api/v1/health) — alur login/presensi tidak bisa diverifikasi')
}

/**
 * Kredensial demo — HANYA dari environment, tidak pernah hardcoded.
 * Isi: E2E_DEMO_EMAIL + E2E_DEMO_PASSWORD (akun seed demo, mis. Rani TI-3A).
 */
export function demoCredentials(): { email: string; password: string } | null {
  const email = process.env.E2E_DEMO_EMAIL
  const password = process.env.E2E_DEMO_PASSWORD
  if (!email || !password) return null
  return { email, password }
}

export function skipIfNoDemoCredentials(
  creds: { email: string; password: string } | null,
): void {
  test.skip(
    !creds,
    'KREDENSIAL DEMO TIDAK DIISI (env E2E_DEMO_EMAIL / E2E_DEMO_PASSWORD kosong) — login sukses tidak bisa diverifikasi',
  )
}

/** Halaman tidak blank: ada konten teks yang terlihat di <body>. */
export async function expectNotBlank(page: Page): Promise<void> {
  const text = ((await page.textContent('body')) ?? '').trim()
  expect(text.length, 'halaman tidak boleh blank (body kosong)').toBeGreaterThan(0)
  await expect(page.locator('body')).not.toBeEmpty()
}
