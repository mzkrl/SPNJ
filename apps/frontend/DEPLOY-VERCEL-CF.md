# Deploy Frontend — Vercel + Cloudflare Pages

> Dibuat 26 Nov 2026 ~20.35 WIB, buat submit malam ini (tenggat 23.59 WIB).
> Repo: `https://github.com/mzkrl/SPNJ` (private). Frontend di-deploy ke
> **dua** tempat (keputusan Ichika 26 Nov 2026 — penolakan Vercel 25 Nov
> ditarik). Backend **tetap di VPS**, bukan di Vercel/CF.

## Kenapa repo kelihatan "nyampur"

Ini monorepo — sengaja, bukan kecampur. Satu repo, 3 bagian:

| Bagian | Folder | Dipakai siapa |
|---|---|---|
| Frontend (Vite SPA) | `apps/frontend` | Vercel **dan** Cloudflare Pages |
| Backend (Elysia 2 + Bun) | `apps/backend` | VPS saja |
| Kontrak bersama | `packages/shared` (`@superpnj/shared`) | Backend **dan** frontend |

`packages/shared` (enum, kode error, tipe) di-import kedua sisi, jadi
kontraknya nggak bisa drift. Tiap platform tinggal nunjuk foldernya.

## Setting yang sama di kedua dashboard

| Field | Nilai |
|---|---|
| Repository | `mzkrl/SPNJ`, branch `master` |
| **Root Directory** | `apps/frontend` |
| Framework preset | Vite |
| Build command | `npm run build` |
| Output directory | `dist` |
| Env (Production, build-time) | `VITE_API_URL=https://api.<domain-demo>` |

`VITE_API_URL` **wajib** diisi sebelum deploy pertama — build frontend
saat ini masih embed `localhost:3000`. Tanpa ini, demo mati (frontend
nggak bisa ngomong ke backend). Ganti `<domain-demo>` dengan domain asli
setelah VPS + `api.<domain>` jalan. `APP_ORIGIN` di backend harus sama
persis dengan domain frontend.

## Vercel — langkah

1. Vercel → Add New → Project → Import `mzkrl/SPNJ`.
2. Root Directory: `apps/frontend`. Framework Preset: Vite.
3. Build & Development Settings — file `apps/frontend/vercel.json`
   **sudah ada di repo** dan mengisi ini otomatis:
   - Build Command: `npm run build`, Output Directory: `dist`
   - Rewrites SPA: semua route → `/index.html` (React Router)
   - Install Command: `cd ../.. && npm install` (lihat "Jebakan" di bawah)
4. Environment Variables → `VITE_API_URL=https://api.<domain-demo>`
   (Production). Deploy.
5. Hasil pertama: `https://superpnj-*.vercel.app` (atau custom domain
   nanti). Cek login demo + dashboard.

## Cloudflare Pages — langkah

1. Cloudflare Dashboard → Workers & Pages → Create → Pages →
   Connect to Git → pilih `mzkrl/SPNJ`.
2. Project name: `superpnj`. Production branch: `master`.
3. Framework preset: Vite. Build command: `npm run build`.
   Build output directory: `dist`. Root directory: `apps/frontend`.
   (`apps/frontend/wrangler.toml` sudah ada di repo: `name = "superpnj"`,
   `pages_build_output_dir = "dist"`.)
4. Environment variables → `VITE_API_URL=https://api.<domain-demo>`
   (Production). Save and Deploy.
5. Custom domain: `app.<domain-demo>` (Pages → Custom domains) —
   domain dipegang Ichika via Cloudflare.

## Jebakan: `workspace:*`

Frontend import `@superpnj/shared` dengan versi `workspace:*` — artinya
install **harus kena root repo**, bukan cuma `apps/frontend`. Kalau
install cuma di `apps/frontend`, build error
`Cannot find package '@superpnj/shared'`.

- **Vercel:** sudah ditangani `installCommand` di `vercel.json`
  (`cd ../.. && npm install` — install dari root, workspaces ke-link).
- **Cloudflare Pages:** install jalan dari Root Directory; kalau build
  error soal `@superpnj/shared`, ganti Build command jadi
  `cd ../.. && npm install && npm --prefix apps/frontend run build`
  (atau set Root Directory ke `/` dan Build command
  `npm --prefix apps/frontend run build` dengan output
  `apps/frontend/dist`).

## Yang TIDAK boleh

- **Backend jangan di-deploy ke Vercel/CF Pages.** Vercel itu serverless
  Node, CF Pages itu static-only — backend butuh server Bun yang jalan
  terus (`Bun.password`, S3Client, session Postgres). Backend tetap di
  VPS pakai Docker + Caddy, lihat `DEPLOY-VPS-RUNBOOK.md`.
- Jangan pakai prefix `VITE_` untuk secret apa pun (masuk bundle publik).
  Satu-satunya env frontend: `VITE_API_URL`.

## Verifikasi setelah deploy (10 mnt)

1. Buka URL frontend → halaman login muncul.
2. Login akun demo (`mahasiswa@demo.pnj.ac.id`, password demo di
   `scripts/seed.sh`) → dashboard + kalender kebuka.
3. Kalau dashboard blank / API error: cek `VITE_API_URL` di dashboard
   (salah domain = rebuild, env ini build-time, bukan runtime).
