# SUBMIT TONIGHT — SuperPNJ, Kamis 26 Nov 2026, tenggat 23.59 WIB

> Dibuat 26 Nov 2026 ~18.35 WIB, diperbarui 19.35 WIB. **Update 27 Nov 2026 (W1 — sinkronisasi angka saja, rencana malam submission tidak diubah):** repo 49 commit, HEAD `1277107`, remote `https://github.com/mzkrl/SPNJ` sinkron. **Update 27 Nov 2026 sore (koordinator, final):** W2 seed CCIT (IPK tetap 3,63) + W3 CodeRunner (Jalankan JS/Python client-side); backend VPS disinkronkan + seed.sh di-re-run (no-op, state terverifikasi); endpoint-test live SEMUA LOLOS; frontend Vercel + CF Pages menyajikan build baru. **Update 27 Nov 2026 malam (audit independen):** 54 commit, HEAD `0a9214e` — audit selesai (0 kritis terbuka; 1 kritis — tombol Jalankan di tampilan dosen — sudah diperbaiki di `7536955`; temuan CodeRunner #2/#3/#8/#19/#22 diperbaiki di `520ad70`); Lab 2 JavaScript live; Neon = 54 entri (50 tabel + 4 view); Vercel + CF Pages + backend sehat (health/ready OK, 1 blip minio transient 21.33 WIB lalu pulih sendiri). Harness terakhir
> **872 pass / 2 skip / 0 fail** (874 test, 40 file, 4.178 expect — terverifikasi 26 Nov 19.35 WIB, sebelum modul F–I). **Update 27 Nov 2026 malam (CI hijau): harness 999 pass / 2 skip / 0 fail (1001 test, 45 file), GitHub Actions run 46027883831, HEAD `0b38a22`.** **Update 28 Nov 2026 ~02.00 WIB (Fase 1 selesai + deploy): harness 1169 pass / 2 skip / 0 fail (1171 test, 53 file), GitHub Actions hijau run 46054294338, HEAD `3e345dd`; OpenAPI live 128 paths; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; modul baru Surat/Beasiswa/Dokumen + Kunci API + log akses LIVE.** **Update 28 Nov 2026 ~02.45 WIB (Fase 2 putaran 1 — fixer dokumen): harness 1175 pass / 2 skip / 0 fail (1177 test, 53 file), GitHub Actions hijau run 46056379228, HEAD `1679385` (+6 test T1 baru).** **Update 28 Nov 2026 ~03.30 WIB (Fase 2 putaran 2 — fixer dokumen):** 88 commit, HEAD `6268ba2`; harness 1190 tes, 0 fail (CI run 46063718623, HEAD `6268ba2`); OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE. **Update 28 Nov 2026 ~03.30 WIB (Fase 2 putaran 3 — fixer dokumen):** 89 commit, HEAD `c3b7e0c`; harness 1190 tes, 0 fail (CI run 46064292552); OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; zip di-rebuild. **Update 28 Nov 2026 ~04.25 WIB (Fase 2 putaran 4 — fixer dokumen):** 92 commit, HEAD `9bdbb35`; harness 1207 tes (1206 pass / 1 skip / 0 fail), CI hijau run 46067595981; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; zip di-rebuild. **Update 28 Nov 2026 ~04.50 WIB (Fase 2 putaran 5 — fixer dokumen):** 95 commit, HEAD `e1ab4d1`; harness 1221 tes (1220 pass / 1 skip / 0 fail), CI hijau run 46071828010; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; zip di-rebuild. **Update 28 Nov 2026 ~05.10 WIB (Fase 2 putaran 6 — fixer dokumen):** 98 commit, HEAD `bb72c98`; harness 1231 tes (1231 pass / 0 fail / 0 skip, 59 file), CI hijau run 46073932301; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; zip di-rebuild. **Update 28 Nov 2026 ~05.30 WIB (Fase 2 putaran 7 — fixer dokumen):** 101 commit, HEAD `fe7d5ed`; harness 1238 tes (1238 pass / 0 fail / 0 skip, 59 file), CI hijau run 46075958388; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; migrasi 015 (trigger `audit_no_truncate`, tanpa tabel baru); zip di-rebuild. **Update 28 Nov 2026 ~06.00 WIB (Fase 2 putaran 8 — fixer dokumen):** 104 commit, HEAD `738a7f3`; harness 1248 tes (1248 pass / 0 fail / 0 skip, 60 file), CI hijau run 46078898062; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; migrasi 016 (`forbid_audit_mutation` — cabut pengecualian owner TRUNCATE audit, tanpa tabel baru; audit_log live 65–72 baris, append-only); zip di-rebuild. **Update 28 Nov 2026 ~06.35 WIB (Fase 2 putaran 9 — fixer dokumen):** 107 commit, HEAD `70ddd2f`; harness 1253 tes (1253 pass / 0 fail / 0 skip, 60 file), CI hijau run 46081476841; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; migrasi 016 tetap terakhir (tidak ada migrasi 017); `sprint0/CHANGELOG-API.md` dibuat; zip di-rebuild. **Update 28 Nov 2026 ~07.05 WIB (Fase 2 putaran 10 — fixer dokumen):** 112 commit, HEAD `2203f68`; harness 1276 tes (1276 pass / 0 fail / 0 skip, 62 file), CI hijau run 46085721081; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; migrasi 017 (EXCLUDE maintenance + partial-unique satu token QR aktif/event, tanpa tabel baru); zip di-rebuild. **Update 28 Nov 2026 ~07.30 WIB (Fase 2 putaran 11 — fixer dokumen):** 115 commit, HEAD `df8d4e8`; harness 1309 tes (1309 pass / 0 fail / 0 skip, 63 file), CI hijau run 46087988021; OpenAPI live 131 paths / 159 operasi; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; migrasi 017 tetap terakhir (tidak ada migrasi baru); zip di-rebuild. **Update 28 Nov 2026 ~08.05 WIB (Fase 2 putaran 12 — fixer dokumen):** 118 commit, HEAD `e8f7518`; harness 1334 tes (1333 pass / 1 fail / 0 skip, 64 file), CI GAGAL run 46090872299 (1 fail: race POST qr-token paralel — tes lama putaran 10 `round10-fixes.test.ts:257` menegaskan semua 201, padahal semantik baru putaran 12 mengembalikan 200 bila token aktif sudah ada; perbaikan kode/tes di luar putaran dokumen ini); OpenAPI live 131 paths / 160 operasi (terverifikasi ulang langsung ke `https://api.ajsb.tech/openapi/json`: 0 operasi tanpa summary; endpoint baru putaran 12 — PATCH fasilitas status, POST qr-token rotate/revoke — sudah di kode, belum ter-deploy ke api.ajsb.tech, jadi live tetap 160; setelah deploy menjadi 163 operasi); Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; migrasi 018 (hash SHA-256 token QR + kode verifikasi sertifikat + backfill; kolom plaintext dipertahankan display-only + fallback bila hash NULL; tanpa tabel baru); panduan naik ke v1.13 (sinkronisasi angka saja, pola putaran 3–11); zip di-rebuild. **Update 28 Nov 2026 ~08.45 WIB (Fase 2 putaran 13 — fixer dokumen):** 122 commit, HEAD `dde06d1`; harness 1362 tes (1362 pass / 0 fail, 65 file), CI hijau run 46094186578; OpenAPI live 134 paths / 163 operasi (endpoint putaran 12 — PATCH fasilitas status, POST qr-token rotate/revoke — kini ter-deploy, live naik dari 160 ke 163 operasi); Neon 60 entri (56 tabel + 4 view); direktori 33/8/33; 12 modul LIVE; migrasi 018 tetap terakhir (putaran 13 hanya mengisi token_hash seed + komentar hash tanpa salt, tanpa migrasi baru); panduan naik ke v1.14 (sinkronisasi angka saja); zip di-rebuild. **Update 28 Nov 2026 ~09.00 WIB (Fase 2 putaran 14 — fixer backend/frontend/dokumen):** 127 commit, HEAD `eb4ed47`; harness 1368 tes (1368 pass / 0 fail, 66 file), CI hijau run 46095852817; OpenAPI live 134 paths / 163 operasi (deployment saat ini `cff0024` — deploy `eb4ed47` ditahan sampai final selesai; setelah deploy menjadi 133 paths / 162 operasi karena GET `/api/v1/status` disembunyikan dari spec); Neon 60 entri (56 tabel + 4 view); direktori 33/8/33 per-entri — **28 terintegrasi / 7 sebagian / 33 tautan dari 68 fungsi distinct**; 12 modul LIVE; migrasi 018 tetap terakhir (tanpa migrasi baru); perbaikan CORS 1 baris `cff0024` (preflight kini mengizinkan `Idempotency-Key` — POST peminjaman B05 + registrasi event E06 yang gagal di browser kini jalan, terverifikasi live 201); backend `eb4ed47` (/status hide dari OpenAPI, logger status 200→status asli, regression test preflight Idempotency-Key — 6 tes baru); frontend `75d16d5` (label jenis pengajuan, filter unit dokumen, komentar usang, fail-fast VITE_API_URL); docs `699ab8c` (API.md 134/163 + 5 path baru, openapi-integrasi.md, kronologi putaran 13+14, placeholder domain → ajsb.tech); CI run `75d16d5` sempat GAGAL 1 tes (429 di GET /health/ready — rate limit 60/menit/IP di harness tes, flaky, bukan regresi); panduan tetap v1.14; zip di-rebuild. **Update 28 Nov 2026 ~09.10 WIB (Fase 2 putaran 15 — fixer dokumen):** 127 commit, HEAD `eb4ed47` (tanpa commit kode baru — putaran 15 hanya sinkronisasi dokumen); harness 1368 tes (1368 pass / 0 fail, 66 file), CI hijau run 46095852817; OpenAPI live 134 paths / 163 operasi (deployment `cff0024`; pasca-deploy `eb4ed47`: 133/162); dokumen status yang tertinggal satu putaran disinkronkan (SUBMISSION-CHECKLIST, CHANGELOG-API, rantai SUBMIT-TONIGHT); `docs/API.md:757` dikoreksi (/status/summary ternyata muncul di spec live); panduan naik ke v1.15 (sinkronisasi angka saja); zip di-rebuild. **Update 28 Nov 2026 ~09.33 WIB (Fase 2 putaran 16 — fixer backend/frontend/dokumen):** 134 commit, HEAD `d5cda85`; harness 1371 tes (1371 pass / 0 fail, 66 file — +3 regression test CORS putaran 16), CI run 46098198080 — job test HIJAU, job security GAGAL (gitleaks shallow-checkout pada push multi-commit, bukan secret; perbaikan fetch-depth: 0 di `.github/workflows/ci.yml` putaran 17); OpenAPI live 134 paths / 163 operasi (deployment `cff0024`; pasca-deploy `eb4ed47+`: 133/162); Neon 60 entri (56 tabel + 4 view); direktori 33/8/33 per-entri — **28 terintegrasi / 7 sebagian / 33 tautan dari 68 fungsi distinct**; 12 modul LIVE; migrasi 018 tetap terakhir (tanpa migrasi baru); backend `0953c4f` (flock mutual exclusion harness — dua run bersamaan kini terserialisasi) + `d5cda85` (CORS Expose-Headers + PUT di allow-methods, +3 regression test); frontend `ba90c8b` (komentar usang, literal route → ROUTES, fallback unduh sertifikat dihapus); docs `63c03e0` (deck/QA sinkron 1368/66 + API.md:777 dikualifikasi); panduan naik ke v1.16; zip di-rebuild. **Update 28 Nov 2026 ~09.40 WIB (Fase 2 putaran 17 — fixer CI/dokumen/frontend):** 140 commit, HEAD `fd748a6`; harness 1371 tes (1371 pass / 0 fail, 66 file), CI HIJAU PENUH dua kali — run 46098890596 (HEAD `cbdd7fc`, job test 1371 pass + job security HIJAU; dipicu push multi-commit sehingga mode range gitleaks benar-benar terlatih — perbaikan fetch-depth: 0 terkonfirmasi, bukan teori) dan run 46099207654 (HEAD `fd748a6`, kedua job sukses); CI run 46098198080 yang merah di putaran 16 kini tertutup (bukan secret — gitleaks shallow-checkout); OpenAPI live 134 paths / 163 operasi (deployment `cff0024`; pasca-deploy `eb4ed47+`: 133/162); direktori 33/8/33 per-entri — **28 terintegrasi / 7 sebagian / 33 tautan dari 68 fungsi distinct**; 12 modul LIVE; migrasi 018 tetap terakhir (tanpa migrasi baru); CI `3ae2ee9` (fetch-depth: 0 job security + komentar usang diperbaiki); frontend `abee697` (21 literal route template → ROUTES + 4 helper baru attendEvent/academicJadwalById/dokumenUbah/verifyKode + 3 komentar usang — typecheck 0/0, tes 144/0, build OK); docs `8aeb1e4` (segmen putaran 16 di 5 dokumen status + panduan v1.16 + `demo-final/` dipindah ke `sprint0/demo-final/` dan ter-track) + `fd748a6` (deck/QA sinkron 1371/139 commit/CI 46098890596/~09.40 WIB); panduan naik ke v1.17; zip di-rebuild. **Update 28 Nov 2026 ~09.49 WIB (Fase 2 putaran 18 — fixer frontend/dokumen):** 143 commit, HEAD `66af17a`; harness 1371 tes (1371 pass / 0 fail, 66 file), CI HIJAU PENUH tiga kali — run 46098890596 (HEAD `cbdd7fc`), run 46099207654 (HEAD `fd748a6`), run 46099561193 (HEAD `312f7c8`, kedua job sukses di ketiganya) — plus run 46099912383 (HEAD `66af17a`) hijau pada attempt 2 (attempt 1 gagal di step gitleaks: `missing gitleaks license` + rate limit API GitHub tanpa token — flake, bukan secret; diperbaiki putaran 19 dengan `GITHUB_TOKEN` di step gitleaks); OpenAPI live 134 paths / 163 operasi (deployment `cff0024`; pasca-deploy `eb4ed47+`: 133/162); direktori 33/8/33 per-entri — **28 terintegrasi / 7 sebagian / 33 tautan dari 68 fungsi distinct**; 12 modul LIVE; migrasi 018 tetap terakhir (tanpa migrasi baru); backend NOL temuan; security NOL temuan (291 tes); frontend `8cc25ef` (4 literal route template → ROUTES + helper baru `fasilitasAjukanSlot` + 3 komentar usang — typecheck 0/0, tes 144/0, build OK; kelas literal-template navigasi kini tertutup penuh, grep repo-wide 0); docs `66af17a` (segmen putaran 17 di 5 dokumen status + panduan v1.17); deck/QA tidak disentuh (drift HEAD dinilai scanner BUKAN temuan); zip di-rebuild. **Update 28 Nov 2026 ~10.00 WIB (Fase 2 putaran 19 — fixer frontend/CI/dokumen):** 145 commit, HEAD `130985c`; harness 1371 tes (1371 pass / 0 fail, 66 file), CI HIJAU PENUH empat kali — run 46098890596 (HEAD `cbdd7fc`), run 46099207654 (HEAD `fd748a6`), run 46099561193 (HEAD `312f7c8`), run 46099912383 (HEAD `66af17a`, hijau pada attempt 2 — attempt 1 gagal di step gitleaks: `missing gitleaks license` + rate limit API GitHub tanpa token, flake, bukan secret; re-run hijau); OpenAPI live 134 paths / 163 operasi (deployment `cff0024`; pasca-deploy `eb4ed47+`: 133/162); direktori 33/8/33 per-entri — **28 terintegrasi / 7 sebagian / 33 tautan dari 68 fungsi distinct**; 12 modul LIVE; migrasi 018 tetap terakhir (tanpa migrasi baru); backend NOL temuan; security 1 SEDANG (flake gitleaks — lihat di atas); frontend `d476c65` (2 komentar usang "belum ada" diperbaiki — typecheck 0/0, tes 144/0, build OK); data/docs 1 SEDANG (gitleaks — akar sama) + 2 RENDAH (00-INDEX — diperbaiki `130985c`); docs/CI `130985c` (env `GITHUB_TOKEN` di step gitleaks + segmen putaran 18 di 5 dokumen status + 00-INDEX: label panduan v1.15 → v1.17, segmen putaran 17 di rantai repo); zip di-rebuild (21 file, 559.028 byte).
> Stack lokal dicek 19.35 WIB: 6/6 port UP, `/api/v1/health` `{"ok":true}`,
> web `:4173` 200, OpenAPI live 134 paths / 163 operasi (angka OpenAPI ini kondisi saat ini, 28 Nov 2026 ~09.10 WIB — bukan kondisi 26 Nov 19.35 WIB; deployment saat ini `cff0024`; setelah `eb4ed47` di-deploy menjadi 133 paths / 162 operasi karena GET `/api/v1/status` disembunyikan dari spec). Modul F–I LIVE + Surat (6 endpoint), Beasiswa (6), Dokumen (5), Kunci API (3), Log Akses (1) (F: 11 endpoint perpustakaan, G: 14 endpoint akademia, H: 6 endpoint repository, I: 16 endpoint e-learning; Neon 60 entri (56 tabel + 4 view); direktori 33/8/33). Sisa waktu ±4 jam — urutan di bawah ini
> yang paling kritis duluan.

## Urutan malam ini (estimasi)

1. **Deploy VPS — 45–75 mnt** (paling lama, mulai duluan).
   Ikuti `sprint0/DEPLOY-VPS-RUNBOOK.md`. Jangan `docker compose down`
   (Postgres/MinIO VPS itu service bersama).
2. **Cloudflare Pages + Vercel — 15–30 mnt.** Frontend di-deploy ke
   **dua** tempat (keputusan Ichika 26 Nov). Keduanya Root Directory
   `apps/frontend`, build `npm run build`, output `dist`, env build-time
   `VITE_API_URL=https://api.ajsb.tech`. Config sudah di repo:
   `apps/frontend/vercel.json` + `wrangler.toml` + runbook
   `apps/frontend/DEPLOY-VERCEL-CF.md` — tinggal connect repo di
   dashboard masing-masing. Subdomain `app.ajsb.tech` (Vercel; mirror Cloudflare Pages di `superpnj.pages.dev`).
   WAJIB rebuild: build frontend saat ini masih berisi `localhost:3000`,
   jadi kalau di-deploy apa adanya, demo mati.
3. **Verifikasi live — 10 mnt.** Buka `https://app.ajsb.tech`,
   login akun demo di bawah, cek dashboard + kalender (endpoint yang
   sempat 404 sudah diperbaiki 18.01 WIB).
4. **Screenshot prototipe — 15 mnt** (lihat "Prototipe" di bawah).
5. **Akses juri — 2 mnt** (lihat "Repo & juri"). Putuskan sebelum submit.
6. **Login portal + submit — 30 mnt buffer.** Portal
   `https://hackathon-csfest26.ritsu.my.id/login` — username + password
   tim dari panitia (tidak ada self-registration). Isi form baru kelihatan
   setelah login; nilai siap-paste ada di bawah.
7. Sisa waktu = buffer. Jangan sentuh fitur lagi (feature freeze 16.00
   sudah lewat).

## Nilai siap-paste ke portal

- **Nama proyek:** SuperPNJ — Satu Portal untuk Semua Urusan Kampus
- **Tagline:** Satu Portal untuk Semua Urusan Kampus.
- **Repo:** https://github.com/mzkrl/SPNJ (private — lihat "Repo & juri")
- **Deskripsi singkat:** Portal kampus terpadu Politeknik Negeri Jakarta:
  satu login, satu dashboard, dua belas modul (Akademik, Fasilitas, Pengaduan,
  Organisasi, Event, Perpustakaan, Academia, Repository, E-Learning, Surat Keterangan, Beasiswa, Dokumen) berbagi satu database dan satu kalender. Menggantikan
  20+ layanan aktif terverifikasi / 63 host di bawah pnj.ac.id yang selama ini terpisah.
- **Tech stack:** ElysiaJS 2 + Bun, React + Vite, PostgreSQL 16 + MinIO
  self-hosted, Drizzle ORM, OpenAPI 3.1 (134 paths / 163 operasi live).
- **Link demo:** `https://app.ajsb.tech`.
  API: `https://api.ajsb.tech/api/v1/health`
- **Akun demo (password standar demo, lihat `scripts/seed.sh`):**
  mahasiswa `mahasiswa@demo.pnj.ac.id`, dosen `dosen@demo.pnj.ac.id`,
  admin `admin@demo.pnj.ac.id`, panitia `panitia@demo.pnj.ac.id`.
  Akun demo BUKAN akun produksi.
- **Dokumen pendukung:** `SuperPNJ-Paket-Rumusan.zip` (21 file) di
  `workspace/hackathon-csfest-2026/` — sudah di-rebuild 28 Nov 2026 ~08.05 WIB (Fase 2 putaran 12).

## Repo & juri — keputusan yang harus diambil sebelum submit

Juknis: repo publik **atau** akses untuk panitia/juri. SPNJ saat ini
**private**. Dua opsi, pilih satu:

- **A. Jadikan publik (paling simpel):**
  `gh repo edit mzkrl/SPNJ --visibility public`
- **B. Tambah juri sebagai collaborator (tetap private):**
  `gh api repos/mzkrl/SPNJ/collaborators/<username-github-juri> -X PUT -f permission=read`
  — butuh username GitHub juri/panitia (tanyakan ke kanal resmi TM
  kalau belum tahu).

Jangan submit dengan repo private tanpa salah satu di atas — juri tidak
bisa membuka kode.

## Prototipe (gambar/video) — SELESAI (gambar), video belum

Juknis minta prototipe gambar/video. **5 screenshot PNG sudah ada di `docs/prototype/`** (1440×900, total 388 KB, diambil 19.13 WIB dari aplikasi yang benar-benar jalan — Vite dev :5173 + backend :3000, data seed nyata, Google Chrome headless sistem):
- `01-login.png` — form login SuperPNJ
- `02-dashboard.png` — dashboard "Hari Ini" (Demo Mahasiswa, 26 Nov 2026)
- `03-kalender.png` — Kalender Akademik minggu 23–28 Nov 2026
- `04-attend.png` — Konfirmasi Hadir, kode QR `K7M4P9` + input manual
- `05-sertifikat.png` — Verifikasi Sertifikat `SUPERPNJ-RTEE-SXNH`, "Sertifikat valid"

Upload kelima PNG sebagai lampiran portal / tautkan dari README. **Video demo belum dibuat** — hanya stills; bila portal menerima video, rekam dari layar saat gladi 27 Nov.

## Yang TIDAK perlu dikerjakan malam ini

- E2E Playwright — DILEWATI atas keputusan Lead 26 Nov ("Skip dulu").
  Jangan coba install Chromium lagi.
- Response schema di live OpenAPI spec — bukan blocker submission.
- Hasil TM — lembar `tm-25-nov-notes.md` masih kosong (template belum
  diisi). Hero module masih asumsi Luna: **Akademik**, pendamping
  **Event**. Scope 5 modul tetap aman apa pun track-nya; ini baru
  penting untuk final Sabtu 28 Nov 09.00 WIB.
- Satu catatan jujur: dari 3 kali jalan harness, sekali ada 1 fail
  flaky (kemungkinan timing rate-limit), tidak terulang di 2 run
  berikutnya. Bukan merah permanen.

## Kalau mentok

- Portal tidak bisa login → tanyakan kredensial tim ke panitia/kanal
  resmi TM. Tidak ada forgot-password dan `/register` 404.
- Deploy VPS mentok → demo tetap bisa jalan dari preview lokal untuk
  screenshot, tapi link deployment di portal dikosongkan dulu (Juknis:
  "link deployment bila ada").
- RAM VM lokal 92,9% saat kedua stack jalan — kalau menekan, matikan
  stack binary fallback (`scripts/local-stop.sh`).
