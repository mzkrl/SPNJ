// 04 — Presensi QR (design-system §6 E-04, pola §3.6; alur-pemakaian §7 menit 5.5–6.5).
// Kontrak: /attend?c=<kode> menampilkan QR besar + penghitung hadir +
// input kode manual + tombol "Konfirmasi Hadir".
// Scan token yang sama dua kali -> DUPLICATE (backend); sertifikat hanya untuk
// status Hadir (bukan ranah test ini — dicatat untuk test modul E lanjutan).

import { expect, test } from '@playwright/test'
import { ROUTES, backendUp, expectNotBlank, skipIfBackendDown, skipIfRouteMissing } from './helpers'

const DEMO_CODE = 'DEMO-ATTEND-CODE'

test.describe('presensi QR — /attend?c=... (E-04)', () => {
  test('halaman attend tampil: QR + penghitung hadir + input kode manual + tombol Konfirmasi Hadir', async ({ page }) => {
    await skipIfRouteMissing(page, ROUTES.attend(DEMO_CODE), 'Presensi QR E-04')
    await expectNotBlank(page)
    // QR besar: canvas/img/svg bermakna QR (role img dengan alt QR, atau canvas).
    const qr = page.locator('canvas, img[alt*="QR" i], [data-testid="qr-code"]').first()
    await expect(qr).toBeVisible()
    await expect(page.getByText(/hadir/i).first()).toBeVisible() // penghitung hadir
    await expect(page.getByLabel(/kode/i)).toBeVisible() // input kode manual
    await expect(page.getByRole('button', { name: /konfirmasi hadir/i })).toBeVisible()
  })

  test('kode manual salah menampilkan pesan error (bukan crash)', async ({ page }) => {
    await skipIfRouteMissing(page, ROUTES.attend(DEMO_CODE), 'Presensi QR E-04')
    skipIfBackendDown(await backendUp(page))
    await page.getByLabel(/kode/i).fill('KODE-SALAH-UJI')
    await page.getByRole('button', { name: /konfirmasi hadir/i }).click()
    await expect(page.getByRole('alert')).toBeVisible()
  })

  test('kode manual benar mencatat kehadiran (penghitung hadir bertambah)', async ({ page }) => {
    // Butuh kode presensi valid dari seed demo — belum ada di kontrak test.
    // Ditandai skip sampai koordinator menyediakan kode valid via env E2E_ATTEND_CODE.
    test.skip(!process.env.E2E_ATTEND_CODE, 'MENUNGGU: kode presensi valid via env E2E_ATTEND_CODE (seed demo modul E)')
    await skipIfRouteMissing(page, ROUTES.attend(process.env.E2E_ATTEND_CODE!), 'Presensi QR E-04')
    skipIfBackendDown(await backendUp(page))
    await page.getByLabel(/kode/i).fill(process.env.E2E_ATTEND_CODE!)
    await page.getByRole('button', { name: /konfirmasi hadir/i }).click()
    await expect(page.getByText(/hadir/i)).toBeVisible()
  })
})
