// SuperPNJ — Playwright config (tests e2e).
// Kontrak: panduan-implementasi-teknis.md §4 (satu origin api.<domain-demo>,
// error {error:{code,message}}, SPA fallback) + design-system.md §6 (26 layar P0)
// + alur-pemakaian.md §7 ("Satu Hari di PNJ").
// JANGAN ubah kode aplikasi di sini — hanya konfigurasi test.
//
// Jalankan (setelah @playwright/test terinstal sebagai devDependency):
//   npx playwright test
//   npx playwright test --project=chromium
// Server dev otomatis dijalankan bila belum ada (reuseExistingServer: true).
// Kredensial demo TIDAK ditulis di test — isi lewat env:
//   E2E_DEMO_EMAIL, E2E_DEMO_PASSWORD (lihat tests/e2e/helpers.ts).

import { defineConfig, devices } from '@playwright/test'

const PORT = process.env.PLAYWRIGHT_PORT ?? '5173'
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${PORT}`

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'bun run dev --port 5173 --host 127.0.0.1',
    url: BASE_URL,
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
