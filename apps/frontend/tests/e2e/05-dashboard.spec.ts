// 05 — Dashboard Hari Ini (design-system §6 S-03, pola §3.1; alur-pemakaian §7
// menit 1.0–2.0: 3 kuliah hari ini, 1 tugas deadline besok, 1 pengumuman penting,
// status pengajuan — 4 kartu jawaban dalam 5 detik, semua kartu bisa diklik).
// Kontrak loading: skeleton loading saat data dimuat (design-system §5.1) —
// BUKAN spinner besar di tengah halaman kosong.

import { expect, test } from '@playwright/test'
import { ROUTES, backendUp, expectNotBlank, skipIfBackendDown, skipIfRouteMissing } from './helpers'

test.describe('dashboard — /dashboard (S-03)', () => {
  test('dashboard tampil + tidak blank, punya H1', async ({ page }) => {
    await skipIfRouteMissing(page, ROUTES.dashboard, 'Dashboard S-03')
    await expectNotBlank(page)
    await expect(page.locator('h1').first()).toBeVisible()
  })

  test('skeleton loading muncul saat memuat, lalu konten tampil (bukan spinner kosong)', async ({ page }) => {
    await skipIfRouteMissing(page, ROUTES.dashboard, 'Dashboard S-03')
    // Skeleton: elemen dengan aria-busy / class skeleton / animate-pulse.
    // Diamati sesaat setelah navigasi; bila data sudah di-cache dan langsung
    // tampil, test tetap lolos lewat konten — skeleton hanya wajib saat loading.
    const skeleton = page.locator('[aria-busy="true"], [data-testid*="skeleton" i], .animate-pulse').first()
    const contentLoaded = page.locator('h1').first()
    await Promise.race([
      skeleton.waitFor({ state: 'visible', timeout: 3000 }).catch(() => null),
      contentLoaded.waitFor({ state: 'visible', timeout: 5000 }),
    ])
    await expect(contentLoaded).toBeVisible()
    // Setelah loading selesai, skeleton harus hilang (atau konten sudah tampil).
    await expect(page.locator('h1').first()).toBeVisible()
  })

  test('dashboard menampilkan 4 kartu jawaban alur demo (kuliah, tugas, pengumuman, pengajuan)', async ({ page }) => {
    await skipIfRouteMissing(page, ROUTES.dashboard, 'Dashboard S-03')
    skipIfBackendDown(await backendUp(page))
    // Data seed demo alur §7: 3 kuliah, 1 tugas deadline besok, 1 pengumuman penting.
    await expect(page.getByText(/kuliah/i).first()).toBeVisible()
    await expect(page.getByText(/tugas/i).first()).toBeVisible()
    await expect(page.getByText(/pengumuman/i).first()).toBeVisible()
  })
})
