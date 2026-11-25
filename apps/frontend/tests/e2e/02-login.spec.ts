// 02 — Alur login (design-system §6 S-01, §3.7; alur-pemakaian §7 menit 1.0–2.0).
// Kontrak layar login: satu layar, dua field (email + password), tombol masuk,
// + kartu akun demo di bawah form (klik kartu mengisi kredensial demo).
// Session: cookie __Host-sid (HttpOnly) — frontend tidak pernah membaca token
// (lib/auth.tsx); login sukses -> redirect ke /dashboard.
// Kredensial HANYA dari env E2E_DEMO_EMAIL / E2E_DEMO_PASSWORD —
// JANGAN pernah menulis password asli di file ini.

import { expect, test } from '@playwright/test'
import {
  ROUTES,
  backendUp,
  demoCredentials,
  skipIfBackendDown,
  skipIfNoDemoCredentials,
  skipIfRouteMissing,
} from './helpers'

test.describe('login — /login (S-01)', () => {
  test('halaman login tampil: 2 field + tombol masuk + kartu akun demo', async ({ page }) => {
    await skipIfRouteMissing(page, ROUTES.login, 'Login S-01')
    await expect(page.getByLabel(/email/i)).toBeVisible()
    await expect(page.getByLabel(/password|kata sandi/i)).toBeVisible()
    await expect(page.getByRole('button', { name: /masuk|login/i })).toBeVisible()
    // Kartu akun demo (design-system §3.7): mis. "Mahasiswa — Rani, TI-3A".
    await expect(page.getByText(/akun demo/i)).toBeVisible()
  })

  test('klik kartu akun demo mengisi kredensial ke form', async ({ page }) => {
    await skipIfRouteMissing(page, ROUTES.login, 'Login S-01')
    const card = page.getByRole('button', { name: /Rani|Mahasiswa/i }).first()
    await expect(card).toBeVisible()
    await card.click()
    await expect(page.getByLabel(/email/i)).not.toBeEmpty()
    await expect(page.getByLabel(/password|kata sandi/i)).not.toBeEmpty()
  })

  test('login dengan kredensial salah menampilkan pesan error (bukan crash)', async ({ page }) => {
    await skipIfRouteMissing(page, ROUTES.login, 'Login S-01')
    skipIfBackendDown(await backendUp(page))
    await page.getByLabel(/email/i).fill('salah@pnj.ac.id')
    await page.getByLabel(/password|kata sandi/i).fill('kredensial-salah-untuk-uji')
    await page.getByRole('button', { name: /masuk|login/i }).click()
    // Kontrak error §4.2: pesan message server tampil apa adanya (Bahasa Indonesia).
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page).toHaveURL(/login/)
  })

  test('login dengan akun demo berhasil -> redirect /dashboard', async ({ page }) => {
    await skipIfRouteMissing(page, ROUTES.login, 'Login S-01')
    skipIfBackendDown(await backendUp(page))
    const creds = demoCredentials()
    skipIfNoDemoCredentials(creds)
    await page.getByLabel(/email/i).fill(creds!.email)
    await page.getByLabel(/password|kata sandi/i).fill(creds!.password)
    await page.getByRole('button', { name: /masuk|login/i }).click()
    await page.waitForURL('**/dashboard', { timeout: 10_000 })
    await expect(page).toHaveURL(/dashboard/)
  })
})
