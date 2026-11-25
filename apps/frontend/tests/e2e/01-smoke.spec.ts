// 01 — Smoke: aplikasi berhasil dibuka (vite dev/preview, halaman tampil).
// Ini satu-satunya file yang HARUS lolos di shell Sprint 0 (route "/" = Health).
// Kontrak: panduan §4.1 (SPA fallback — server mengembalikan index.html untuk
// path apa pun) + design-system §7.3 (tagline "Satu Portal untuk Semua Urusan Kampus.").

import { expect, test } from '@playwright/test'
import { expectNotBlank } from './helpers'

test.describe('smoke — aplikasi terbuka', () => {
  test('root "/" menampilkan SuperPNJ + tagline, tidak blank', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(String(err)))
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    await expect(page.locator('h1')).toHaveText('SuperPNJ')
    await expect(page.getByText('Satu Portal untuk Semua Urusan Kampus.')).toBeVisible()
    await expectNotBlank(page)
    expect(errors, `tidak boleh ada pageerror: ${errors.join('; ')}`).toHaveLength(0)
  })

  test('root menampilkan status backend (OK atau pesan gagal yang jelas, bukan blank)', async ({ page }) => {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    // Health.tsx: "Backend OK" bila backend hidup, role="alert" bila tidak.
    const ok = page.getByText('Backend OK')
    const gagal = page.getByRole('alert')
    await expect(ok.or(gagal)).toBeVisible()
  })

  test('SPA fallback: path tak dikenal tetap memuat index.html (bukan 404 server)', async ({ page }) => {
    // Vite dev / Cloudflare Pages mengembalikan index.html; React Router yang
    // memutuskan 404 client-side (teks "Halaman tidak ditemukan.").
    const res = await page.goto('/peminjaman/123')
    expect(res?.status(), 'SPA fallback harus 200, bukan 404 server').toBe(200)
    await expect(page.locator('body')).not.toBeEmpty()
  })
})
