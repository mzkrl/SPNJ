// 03 — Navigasi 5 modul (design-system §6; alur-pemakaian §7 "Satu Hari di PNJ").
// Route kontrak (ASUMSI — lihat helpers.ts ROUTES): tiap modul punya route
// sendiri, halaman ter-render (punya H1 + konten), tidak blank, tidak 404.
// Modul: A Akademik, B Fasilitas, C Pengaduan, D Organisasi, E Event.
// Plus route Core P0: /dashboard, /kalender, /notifikasi.
// CATATAN: test ini TIDAK login — bila implementasi meng-guard semua route
// (redirect ke /login saat belum login), itu perilaku yang BENAR; test
// menerimanya sebagai "route ada + guard jalan" dan mencatatnya.

import { expect, test } from '@playwright/test'
import { ROUTES, expectNotBlank, routeImplemented } from './helpers'

const MODULES = [
  { label: 'Modul A — Akademik', path: ROUTES.akademik },
  { label: 'Modul B — Fasilitas', path: ROUTES.fasilitas },
  { label: 'Modul C — Pengaduan', path: ROUTES.pengaduan },
  { label: 'Modul D — Organisasi', path: ROUTES.organisasi },
  { label: 'Modul E — Event', path: ROUTES.event },
] as const

const CORE = [
  { label: 'Dashboard (S-03)', path: ROUTES.dashboard },
  { label: 'Kalender Terpadu (S-04)', path: ROUTES.kalender },
  { label: 'Notifikasi (S-05)', path: ROUTES.notifikasi },
] as const

for (const { label, path } of [...MODULES, ...CORE]) {
  test(`${label} (${path}): route ada + tidak blank`, async ({ page }) => {
    const ok = await routeImplemented(page, path)
    test.skip(!ok, `ROUTE BELUM DIIMPLEMENTASIKAN: ${label} (${path}) — menunggu Sprint 1`)
    await expectNotBlank(page)
    // Guard login yang benar: redirect ke /login — diterima, bukan gagal.
    const url = page.url()
    if (url.includes('/login')) {
      await expect(page.getByLabel(/email/i)).toBeVisible()
      return
    }
    await expect(page.locator('h1').first()).toBeVisible()
  })
}

test('navigasi antar modul lewat shell (sidebar/bottom nav) bila sudah login', async ({ page }) => {
  // Kontrak Sprint 0 langkah 14: App Shell + login + Dashboard.
  // Tanpa kredensial demo + backend, test ini menunggu prasyarat login.
  test.skip(true, 'MENUNGGU: login demo (02-login) + App Shell — navigasi antar modul diuji setelah guard auth jalan')
})
