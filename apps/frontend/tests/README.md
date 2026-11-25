# SuperPNJ — Playwright E2E (frontend)

Kontrak: `panduan-implementasi-teknis.md` §4 + `design-system.md` §6 (26 layar P0)
+ `alur-pemakaian.md` §7 ("Satu Hari di PNJ").

## Prasyarat (koordinator)

```bash
# @playwright/test BELUM terinstal — tambahkan sebagai devDependency frontend:
bun add -d @playwright/test
npx playwright install chromium
```

## Jalankan

```bash
bunx playwright test            # semua spec (dari folder tests/)
bunx playwright test 01-smoke   # satu file
bunx playwright show-report     # laporan HTML
```

`webServer` di `playwright.config.ts` menjalankan `bun run dev` otomatis
bila port 5173 belum dipakai.

## Environment (tidak ada secret di repo)

| Var | Isi |
|---|---|
| `E2E_DEMO_EMAIL` / `E2E_DEMO_PASSWORD` | Akun demo seed (mis. Rani, TI-3A) — untuk test login sukses |
| `E2E_ATTEND_CODE` | Kode presensi valid seed demo — untuk test konfirmasi hadir |
| `VITE_API_URL` | Base URL backend (default `http://127.0.0.1:3000`) |
| `PLAYWRIGHT_BASE_URL` | Base URL frontend (default `http://127.0.0.1:5173`) |

## Status (25 Nov 2026, 19.3x WIB)

- Frontend masih shell Sprint 0: hanya route `/` (Health) + fallback 404.
  Semua test kontrak (`02-login`, `03-modules`, `04-attendance`, `05-dashboard`)
  dirancang **SKIP dengan alasan** bila route belum diimplementasikan —
  bukan FAIL — supaya laporan membedakan "belum dibangun" dari "rusak".
- Route path (`/login`, `/dashboard`, `/akademik`, …) adalah ASUMSI
  (lihat `e2e/helpers.ts` `ROUTES`); panduan tidak menetapkan path URL.
  Bila implementasi memakai path lain, ubah satu tempat itu.
- Playwright belum bisa dijalankan di mesin ini (belum terinstal, dan
  instalasi dilarang untuk pekerja ini) — verifikasi dijalankan setelah
  koordinator menambahkan devDependency.
