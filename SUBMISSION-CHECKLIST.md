# SuperPNJ — Submission Checklist (26 Nov 2026, ~18.35 WIB)

> **Update 27 Nov 2026 (W1 — sinkronisasi angka saja):** submission 26 Nov sudah lewat (di tangan rekan tim); dokumen ini dipertahankan sebagai arsip + acuan final 28 Nov. Keadaan akhir: repo 49 commit, HEAD `1277107` (final sore 27 Nov: W2 seed CCIT + W3 CodeRunner); **12 modul LIVE** (A–E + F Perpustakaan 11 endpoint, G Academia 14 endpoint, H Repository 6 endpoint, I E-Learning 16 endpoint, Surat 6 endpoint, Beasiswa 6 endpoint, Dokumen 5 endpoint); OpenAPI live **112 paths**; Neon **54 entri (50 tabel + 4 view)**; direktori layanan **33 terintegrasi / 8 sebagian / 33 tautan**; data demo IPK **3,63**, kuis **80**, lab **85**. **Update 27 Nov 2026 malam (audit independen):** 54 commit, HEAD `0a9214e` (audit selesai, 0 kritis terbuka; temuan CodeRunner diperbaiki `520ad70`; Lab 2 JavaScript live; Neon = 54 entri — 50 tabel + 4 view; usulan buku live = 2). Harness 872 pass di bawah adalah angka terakhir terverifikasi 26 Nov 19.35 WIB (sebelum modul F–I) — harness ulang belum dijalankan di W1 (stack lokal sedang mati, RAM VM ~97%). **Update 27 Nov 2026 malam (CI hijau):** harness 999 pass / 2 skip / 0 fail (1001 test, 45 file), GitHub Actions run 46027883831, HEAD `0b38a22`; CI menemukan + memperbaiki bug rate-limit publik yang bocor ke semua modul (`abe49f3`), sudah di-deploy ke VPS + terverifikasi live. **Update 28 Nov 2026 ~02.00 WIB (Fase 1):** 81 commit, HEAD `3e345dd`; 12 modul LIVE (A–I + Surat, Beasiswa, Dokumen); Kunci API per-user (di Profil) + log akses API (migrasi 013) LIVE; direktori 33/8/33; OpenAPI live 128 paths; Neon 60 entri (56 tabel + 4 view); harness 1169 pass / 2 skip / 0 fail (1171 test, 53 file), CI hijau run 46054294338; audit peran baseline 13 ketidaksesuaian — semua diperbaiki + terverifikasi live. **Update 28 Nov 2026 ~02.45 WIB (Fase 2 putaran 1 — fixer dokumen):** 83 commit, HEAD `1679385`; harness 1175 pass / 2 skip / 0 fail (1177 test, 53 file), CI hijau run 46056379228; OpenAPI live 128 paths / 156 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE. **Update 28 Nov 2026 ~03.30 WIB (Fase 2 putaran 2 — fixer dokumen):** 88 commit, HEAD `6268ba2`; harness 1190 tes, 0 fail (CI run 46063718623, HEAD `6268ba2`); OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE. **Update 28 Nov 2026 ~03.30 WIB (Fase 2 putaran 3 — fixer dokumen):** 89 commit, HEAD `c3b7e0c`; harness 1190 tes, 0 fail (CI run 46064292552); OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; zip di-rebuild. **Update 28 Nov 2026 ~04.25 WIB (Fase 2 putaran 4 — fixer dokumen):** 92 commit, HEAD `9bdbb35`; harness 1207 tes (1206 pass / 1 skip / 0 fail), CI hijau run 46067595981; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; zip di-rebuild. **Update 28 Nov 2026 ~04.50 WIB (Fase 2 putaran 5 — fixer dokumen):** 95 commit, HEAD `e1ab4d1`; harness 1221 tes (1220 pass / 1 skip / 0 fail), CI hijau run 46071828010; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; zip di-rebuild. **Update 28 Nov 2026 ~05.10 WIB (Fase 2 putaran 6 — fixer dokumen):** 98 commit, HEAD `bb72c98`; harness 1231 tes (1231 pass / 0 fail / 0 skip, 59 file), CI hijau run 46073932301; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; zip di-rebuild. **Update 28 Nov 2026 ~05.30 WIB (Fase 2 putaran 7 — fixer dokumen):** 101 commit, HEAD `fe7d5ed`; harness 1238 tes (1238 pass / 0 fail / 0 skip, 59 file), CI hijau run 46075958388; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; migrasi 015 (trigger `audit_no_truncate`, tanpa tabel baru); zip di-rebuild. **Update 28 Nov 2026 ~06.00 WIB (Fase 2 putaran 8 — fixer dokumen):** 104 commit, HEAD `738a7f3`; harness 1248 tes (1248 pass / 0 fail / 0 skip, 60 file), CI hijau run 46078898062; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; migrasi 016 (`forbid_audit_mutation` — cabut pengecualian owner TRUNCATE audit, tanpa tabel baru; audit_log live 65–72 baris, append-only); zip di-rebuild. **Update 28 Nov 2026 ~06.35 WIB (Fase 2 putaran 9 — fixer dokumen):** 107 commit, HEAD `70ddd2f`; harness 1253 tes (1253 pass / 0 fail / 0 skip, 60 file), CI hijau run 46081476841; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; migrasi 016 tetap terakhir (tidak ada migrasi 017); `sprint0/CHANGELOG-API.md` dibuat; zip di-rebuild. **Update 28 Nov 2026 ~07.05 WIB (Fase 2 putaran 10 — fixer dokumen):** 112 commit, HEAD `2203f68`; harness 1276 tes (1276 pass / 0 fail / 0 skip, 62 file), CI hijau run 46085721081; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; migrasi 017 (EXCLUDE maintenance + partial-unique satu token QR aktif/event, tanpa tabel baru); zip di-rebuild. **Update 28 Nov 2026 ~07.30 WIB (Fase 2 putaran 11 — fixer dokumen):** 115 commit, HEAD `df8d4e8`; harness 1309 tes (1309 pass / 0 fail / 0 skip, 63 file), CI hijau run 46087988021; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; migrasi 017 tetap terakhir (tidak ada migrasi baru); zip di-rebuild. **Update 28 Nov 2026 ~08.05 WIB (Fase 2 putaran 12 — fixer dokumen):** 118 commit, HEAD `e8f7518`; harness 1334 tes (1333 pass / 1 fail / 0 skip, 64 file), CI GAGAL run 46090872299 (1 fail: race POST qr-token paralel — tes lama putaran 10 `round10-fixes.test.ts:257` menegaskan semua 201, padahal semantik baru putaran 12 mengembalikan 200 bila token aktif sudah ada; perbaikan kode/tes di luar putaran dokumen ini); OpenAPI live 131 paths / 160 operasi (terverifikasi ulang langsung ke `https://api.ajsb.tech/openapi/json`: 0 operasi tanpa summary; endpoint baru putaran 12 — PATCH fasilitas status, POST qr-token rotate/revoke — sudah di kode, belum ter-deploy ke api.ajsb.tech, jadi live tetap 160; setelah deploy menjadi 163 operasi); Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; migrasi 018 (hash SHA-256 token QR + kode verifikasi sertifikat + backfill; kolom plaintext dipertahankan display-only + fallback bila hash NULL; tanpa tabel baru); panduan naik ke v1.13 (sinkronisasi angka saja, pola putaran 3–11); zip di-rebuild. **Update 28 Nov 2026 ~08.45 WIB (Fase 2 putaran 13 — fixer dokumen):** 122 commit, HEAD `dde06d1`; harness 1362 tes (1362 pass / 0 fail, 65 file), CI hijau run 46094186578; OpenAPI live 134 paths / 163 operasi (endpoint putaran 12 — PATCH fasilitas status, POST qr-token rotate/revoke — kini ter-deploy, live naik dari 160 ke 163 operasi); Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; migrasi 018 tetap terakhir (putaran 13 hanya mengisi token_hash seed + komentar hash tanpa salt, tanpa migrasi baru); panduan naik ke v1.14 (sinkronisasi angka saja); zip di-rebuild. **Update 28 Nov 2026 ~09.00 WIB (Fase 2 putaran 14 — fixer backend/frontend/dokumen):** 127 commit, HEAD `eb4ed47`; harness 1368 tes (1368 pass / 0 fail, 66 file), CI hijau run 46095852817; OpenAPI live 134 paths / 163 operasi (deployment saat ini `cff0024` — deploy `eb4ed47` ditahan sampai final selesai; setelah deploy menjadi 133 paths / 162 operasi karena GET `/api/v1/status` disembunyikan dari spec); Neon 60 entri (56 tabel + 4 view); direktori 33/8/33 per-entri — **28 terintegrasi / 7 sebagian / 33 tautan dari 68 fungsi distinct**; 12 modul LIVE; migrasi 018 tetap terakhir (tanpa migrasi baru); perbaikan CORS 1 baris `cff0024` (preflight kini mengizinkan `Idempotency-Key` — POST peminjaman B05 + registrasi event E06 yang gagal di browser kini jalan, terverifikasi live 201); backend `eb4ed47` (/status hide dari OpenAPI, logger status 200→status asli, regression test preflight Idempotency-Key — 6 tes baru); frontend `75d16d5` (label jenis pengajuan, filter unit dokumen, komentar usang, fail-fast VITE_API_URL); docs `699ab8c` (API.md 134/163 + 5 path baru, openapi-integrasi.md, kronologi putaran 13+14, placeholder domain → ajsb.tech); CI run `75d16d5` sempat GAGAL 1 tes (429 di GET /health/ready — rate limit 60/menit/IP di harness tes, flaky, bukan regresi); panduan tetap v1.14; zip di-rebuild. **Update 28 Nov 2026 ~09.10 WIB (Fase 2 putaran 15 — fixer dokumen):** 127 commit, HEAD `eb4ed47` (tanpa commit kode baru — putaran 15 hanya sinkronisasi dokumen); harness 1368 tes (1368 pass / 0 fail, 66 file), CI hijau run 46095852817; OpenAPI live 134 paths / 163 operasi (deployment `cff0024`; pasca-deploy `eb4ed47`: 133/162); dokumen status yang tertinggal satu putaran disinkronkan (SUBMISSION-CHECKLIST, CHANGELOG-API, rantai SUBMIT-TONIGHT); `docs/API.md:757` dikoreksi (/status/summary ternyata muncul di spec live); panduan naik ke v1.15 (sinkronisasi angka saja); zip di-rebuild. **Update 28 Nov 2026 ~09.33 WIB (Fase 2 putaran 16 — fixer backend/frontend/dokumen):** 134 commit, HEAD `d5cda85`; harness 1371 tes (1371 pass / 0 fail, 66 file — +3 regression test CORS putaran 16), CI run 46098198080 — job test HIJAU, job security GAGAL (gitleaks shallow-checkout pada push multi-commit, bukan secret; perbaikan fetch-depth: 0 di `.github/workflows/ci.yml` putaran 17); OpenAPI live 134 paths / 163 operasi (deployment `cff0024`; pasca-deploy `eb4ed47+`: 133/162); direktori 33/8/33 per-entri — **28 terintegrasi / 7 sebagian / 33 tautan dari 68 fungsi distinct**; 12 modul LIVE; migrasi 018 tetap terakhir (tanpa migrasi baru); backend `0953c4f` (flock mutual exclusion harness — dua run bersamaan kini terserialisasi) + `d5cda85` (CORS Expose-Headers + PUT di allow-methods, +3 regression test); frontend `ba90c8b` (komentar usang, literal route → ROUTES, fallback unduh sertifikat dihapus); docs `63c03e0` (deck/QA sinkron 1368/66 + API.md:777 dikualifikasi); panduan naik ke v1.16; zip di-rebuild. **Update 28 Nov 2026 ~09.40 WIB (Fase 2 putaran 17 — fixer CI/dokumen/frontend):** 140 commit, HEAD `fd748a6`; harness 1371 tes (1371 pass / 0 fail, 66 file), CI HIJAU PENUH dua kali — run 46098890596 (HEAD `cbdd7fc`, job test 1371 pass + job security HIJAU; dipicu push multi-commit sehingga mode range gitleaks benar-benar terlatih — perbaikan fetch-depth: 0 terkonfirmasi, bukan teori) dan run 46099207654 (HEAD `fd748a6`, kedua job sukses); CI run 46098198080 yang merah di putaran 16 kini tertutup (bukan secret — gitleaks shallow-checkout); OpenAPI live 134 paths / 163 operasi (deployment `cff0024`; pasca-deploy `eb4ed47+`: 133/162); direktori 33/8/33 per-entri — **28 terintegrasi / 7 sebagian / 33 tautan dari 68 fungsi distinct**; 12 modul LIVE; migrasi 018 tetap terakhir (tanpa migrasi baru); CI `3ae2ee9` (fetch-depth: 0 job security + komentar usang diperbaiki); frontend `abee697` (21 literal route template → ROUTES + 4 helper baru attendEvent/academicJadwalById/dokumenUbah/verifyKode + 3 komentar usang — typecheck 0/0, tes 144/0, build OK); docs `8aeb1e4` (segmen putaran 16 di 5 dokumen status + panduan v1.16 + `demo-final/` dipindah ke `sprint0/demo-final/` dan ter-track) + `fd748a6` (deck/QA sinkron 1371/139 commit/CI 46098890596/~09.40 WIB); panduan naik ke v1.17; zip di-rebuild.

Tenggat penyisihan: **Kamis 26 Nov 2026, 23.59 WIB** (portal
https://hackathon-csfest26.ritsu.my.id/). Juknis mensyaratkan repo
GitHub/GitLab publik (atau akses untuk panitia/juri) berisi README
(deskripsi, tech stack, cara install/jalan) + prototipe (gambar/video)
+ link deployment bila ada.

## Yang SUDAH selesai (terverifikasi langsung, bukan klaim)

| Item | Bukti |
|---|---|
| Harness | **1371 tes (1371 pass / 0 fail, 66 file)** (CI HIJAU PENUH tiga kali — run 46098890596, HEAD `cbdd7fc`; run 46099207654, HEAD `fd748a6`; run 46099561193, HEAD `312f7c8` — kedua job sukses di ketiganya; perbaikan fetch-depth: 0 putaran 17 terkonfirmasi) — `bash scripts/test-with-fixtures.sh` di GitHub Actions (Postgres + MinIO sebagai service) — terakhir terverifikasi 28 Nov 2026 ~09.47 WIB |
| Typecheck backend + frontend | 0 error / 0 error |
| Build backend + frontend | 0 error (frontend ±4,3 dtk) |
| Batas modul L1–L6 | `bun run check:boundaries` LOLOS |
| Spike test E-01–E-08 | SEMUA GATE LOLOS |
| Endpoint test (curl ke server jalan) | SEMUA CHECK LOLOS (login, 4 modul 200, laporan 200, role salah 403, seed-reset tanpa key 404, booking bentrok 409, check-in 200 lalu duplikat 409) |
| Backend 9/9 modul [arsip 26 Nov 2026 — kini 12 modul; rincian tes per-modul ini tidak direkonsiliasi ulang] | Akademik 99, Fasilitas 17, Pengaduan 96 (service beneran, bukan stub), Organisasi 104, Event 116; **+ F Perpustakaan 11 endpoint (migrasi 005), G Academia 14 endpoint (migrasi 006), H Repository 6 endpoint (migrasi 007), I E-Learning 16 endpoint (migrasi 008)** — live API test: F 12/12 LOLOS, G+H 22 cek LOLOS, I 36 cek LOLOS via api.ajsb.tech |
| Frontend | 45 elemen `<Route>` di `App.tsx` (metode: `grep -c '<Route[ />]' apps/frontend/src/App.tsx` — 40 path via `ROUTES.*` + 2 path template `${ROUTES.…}/*` + 2 pembungkus tanpa path + 1 literal `*`), `ROUTES` 82 entri (`apps/frontend/src/lib/routes.ts`), 82 file `.tsx` di `apps/frontend/src/routes/` (rekursif); build ter-deploy memakai `api.ajsb.tech` (dist di repo: 0× `localhost:3000`; placeholder `https://api.<domain-demo>` hanya 1× di bundle JS, fallback `apps/frontend/src/api/client.ts:22` bila `VITE_API_URL` kosong); **+ halaman `/library`, `/akademia` (presensi/nilai/transkrip/edom/wisuda), `/repository`, `/elearning` (kursus/kuis/lab), `/layanan` (direktori 33/8/33)** |
| `/auth/me` | Amplop `{ data: User }` datar — `normalizeMe` jalan (bug lama: bentuk bersarang → me null) |
| Idempotency | Tabel `idempotency_keys` (migrasi 004) — bertahan restart |
| Repo siap push | [arsip 26 Nov 2026] 31 commit lokal (kini 122 commit, HEAD `dde06d1`, per 28 Nov 2026 ~08.45 WIB), `.git` 1,4 MB, **0 blob `local/bin/minio` di histori**, `git status` bersih, `.gitignore` menutup `.env` / `local/bin/` / `local/minio-data/` / `dist/` / `node_modules/` |
| README | Deskripsi + stack + cara install/jalan + Docker VPS + link demo placeholder |
| Lokal jalan penuh [arsip 26 Nov 2026] | Postgres :5433 + :5434, MinIO :9000 + :9002, backend PM2 :3000, preview :4173 — semua UP, health 200 (kondisi kini: stack lokal di `/var/lib/superpnj-local`, Postgres :5434 — lihat `LOCAL-TEST-STACK.md`) |
| PM2 | `bun run start:pm2` (api + web online, 0 restart); script pm2 di package.json |

## Yang BELUM bisa jalan / masih terbuka (jujur)

- **Prototipe gambar: SELESAI** — 5 screenshot PNG di `docs/prototype/` (1440×900, total 388 KB, 26 Nov 19.13 WIB, dari aplikasi jalan + data seed nyata): login, dashboard, kalender, QR check-in (`K7M4P9`), sertifikat valid. Video demo belum dibuat (hanya stills).
- **E2E Playwright (14 test, 5 file) BELUM jalan — DILEWATI ATAS KEPUTUSAN LEAD (26 Nov 2026, "Skip dulu, lanjut tanpa e2e").** Install Chromium gagal
  3× (`Failed to download Chrome for Testing ... Download failure, code=1`)
  + kartu persetujuan habis waktu. Lead memilih lanjut tanpa e2e; jangan coba install Chromium lagi kecuali Lead meminta. Perintah bila mau dicoba lagi suatu saat:
  `cd apps/frontend && VITE_API_URL=http://localhost:3000 PLAYWRIGHT_BASE_URL=http://localhost:5173 PLAYWRIGHT_PORT=5173 E2E_DEMO_EMAIL=mahasiswa@demo.pnj.ac.id E2E_DEMO_PASSWORD=Demo1234! bun x playwright test`
  Walkthrough HARUS lawan Vite dev server **:5173** (bukan preview :4173) —
  CSRF/CORS backend hanya mengizinkan origin `http://localhost:5173`.
  Update 26 Nov 19.35 WIB: Google Chrome 158 kini terinstal di VM
  (`/usr/bin/google-chrome-stable`, dipakai untuk screenshot prototipe) —
  bila suatu saat e2e mau dicoba lagi, pakai executablePath ke Chrome itu
  (bukan `playwright install chromium`). E2e tetap SKIP atas keputusan Lead.
- **Skenario `security.test.ts` yang butuh kondisi live** — didokumentasikan di test, bukan diturunkan standarnya (CI run 46078898062 mencatat 1248 pass / 0 fail / 0 skip — tes audit_log yang sebelumnya 1 skip kini lolos).
- **`/auth/me` di DB live**: `peran_dimiliki` mahasiswa demo hanya
  `["mahasiswa"]` (seed live) — fixture test punya 2 peran; bukan bug.
- **RAM VM 87–90%** saat kedua stack + PM2 jalan — bila menekan, matikan
  stack binary fallback (`scripts/local-stop.sh`).

## Yang masih butuh LEAD (tidak ada yang diarang — nilai persisnya belum ada)

1. **Hasil Technical Meeting 25 Nov 19.30** — track resmi = hero module,
   case study, aturan tambahan, channel resmi + kontak panitia,
   konfirmasi deadline + format submission, status registrasi tim.
   **Hero DEFAULT (asumsi Luna, 26 Nov 2026 — BUKAN hasil TM, diganti
   begitu hasil TM datang): Modul A — Akademik, pendamping Modul E —
   Event.** Alasan: Akademik paling lengkap (99/99 test) + bukti duplikasi
   terkuat (presensi 4 sistem, cek nilai 3+ sistem + insiden phishing
   marksheet) + cek bentrok EXCLUDE paling gampang didemo live; Event
   pendamping karena QR check-in + sertifikat adalah momen demo live
   paling visual.
2. ~~**K-06** (status flow generik vs enum per-modul) dan **K-07** (tahap
   politeknik tetap `menunggu_jurusan`, UI menjelaskan Wakil Direktur III)
   — masing-masing butuh jawaban satu baris.~~ — **DIPUTUSKAN Luna atas
   delegasi Lead, 26 Nov 2026 ("bikin langsung jadi"):** K-06 = enum
   per-modul yang berlaku (§5.3 hanya ringkasan naratif; diverifikasi di
   `packages/shared/src/enums.ts`); K-07 = tahap politeknik tetap
   `menunggu_jurusan`, UI menjelaskan "menunggu Wakil Direktur III",
   tanpa enum baru. Lihat `rumusan-awal-akhir.md` §19.1 baris 13 +
   `fondasi-sistem.md` K-06/K-07.
3. ~~**Nama repo GitHub** (repo belum dibuat — 31 commit masih lokal, tanpa remote).~~ — **SELESAI 26 Nov 2026:** repo private **SPNJ**
   (`https://github.com/mzkrl/SPNJ`), 40 commit di-push, branch master.
4. ~~**GitHub PAT** (di akhir, via Secure Vault — JANGAN lewat chat) untuk push.~~ — **SUDAH DIPAKAI 26 Nov 2026** untuk push pertama
   (token 3 hari dari Lead; Lead cabut setelah selesai — nilai token
   TIDAK dicatat di mana pun). Bila ada commit baru, push ulang dengan
   token yang sama selama masih berlaku.
5. **Domain demo persis** (dipegang Lead via Cloudflare) — dokumen + README
   masih memakai placeholder `<domain-demo>`; begitu ada, ganti di
   `.env` VPS (`APP_ORIGIN`, `VITE_API_URL`) + README + `00-INDEX-PAKET.md`.
6. **Deploy VPS** (urusan Lead sendiri — Luna TIDAK mengakses VPS):
   `docker compose up -d` (backend + Caddy), migrasi 001–004 + seed,
   `VITE_API_URL` + `APP_ORIGIN` = domain demo; verifikasi V-01–V-04
   (panduan §5.1b). Perhatian: Postgres/MinIO sudah jalan di VPS sebagai
   service bersama — JANGAN `mem_limit` dan JANGAN `docker compose down`
   mematikan mereka.
7. **Frontend Cloudflare Pages** (urusan Lead): set env build-time
   `VITE_API_URL=https://api.<domain-demo>` di Pages (build-time!),
   subdomain `app.<domain-demo>` (same-site dengan `api.<domain-demo>`
   supaya cookie `SameSite=Lax` terkirim). JANGAN aktifkan bot-fight
   Cloudflare di domain demo.
8. **Identitas git sebelum push**: commit memakai placeholder
   `Luna (SuperPNJ agent) <luna@superpnj.local>` — ganti ke identitas
   Lead (`git config user.name / user.email`) sebelum push pertama.

## Catatan keamanan (diketahui, bukan disembunyikan)

- Password demo `Demo1234!` tertulis di skrip seed/test (`scripts/seed.sh`,
  `scripts/endpoint-test.sh`, `scripts/test-fixtures.ts`) — SENGAJA, untuk
  akun demo seed saja. Akun demo BUKAN akun produksi; seed-reset
  (`POST /api/v1/admin/seed/reset`) dilindungi `X-Api-Key` + diblokir
  Caddy dari luar + hanya dari `127.0.0.1`. Jangan pernah memakai password
  demo ini di luar demo.
- `SEED_RESET_KEY` / `STATUS_KEY` / password DB di `.env` lokal adalah
  DUMMY LOKAL — `.env` di-ignore git; VPS memakai nilai sendiri.
- Tidak ada secret beneran di repo (grep 26 Nov 2026): yang ada hanya
  placeholder `REPLACE_ME_IN_SPRINT_0` di `db/seed.sql` (diganti hash
  bcrypt saat seed dijalankan).
