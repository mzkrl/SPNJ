# SuperPNJ — Satu Portal untuk Semua Urusan Kampus

**Hackathon CSFEST 2026 — Politeknik Negeri Jakarta.**
Tema: *"Innovating Integrated Digital Solutions for Better Campus Life"*.

SuperPNJ menggantikan dan memodernisasi layanan PNJ yang tersebar (20+ layanan
aktif terverifikasi, 63 host di bawah pnj.ac.id terdaftar) menjadi **satu portal terpadu**:
1 repo, 1 deploy, 1 login, 1 database logis — Core + 5 modul
(Akademik, Fasilitas, Pengaduan, Organisasi, Event). Satu `bun.lock`
(pin exact semua versi — Bun 1.4.4 menulis lockfile teks `bun.lock`).

Password (semua akun): Demo1234!

Mahasiswa — mahasiswa@demo.pnj.ac.id  
Dosen — dosen@demo.pnj.ac.id  
Super Admin — admin@demo.pnj.ac.id  
Admin Jurusan — adminjurusan@demo.pnj.ac.id  
Pengelola Fasilitas — fasilitas@demo.pnj.ac.id  
Pengurus Ormawa — ormawa@demo.pnj.ac.id  
Panitia Event — panitia@demo.pnj.ac.id  
Petugas — petugas@demo.pnj.ac.id  

## Stack

| Lapisan | Pilihan |
|---|---|
| Backend | **ElysiaJS 2 (2.0.0-rc.4, pin exact)** + Bun |
| Frontend | React + Vite SPA, shadcn/ui + Tailwind, font Inter self-hosted |
| Database | PostgreSQL 16 self-hosted (VPS) (Planned, Demo on PostgreSQL 18 cloud-hosted (neon.com) |
| Storage | MinIO self-hosted (VPS, hanya localhost) |
| Deploy | Frontend: Cloudflare Pages · Backend: VPS + Caddy (TLS) |
| Auth | Credentials + session Postgres + cookie `__Host-sid` (bcrypt cost 10) |

Keputusan lengkap: `../panduan-implementasi-teknis.md` (v1.2 — semua Q-T1–Q-T14
terjawab/diputuskan, 0 pertanyaan terbuka).

## Cara jalanin

```bash
# 1. Install (sekali)
bun install

# 2. Env (salin & isi — JANGAN commit .env)
cp .env.example .env

# 3. Database (di VPS — Postgres/MinIO SUDAH jalan sebagai service bersama)
#    Atau jalankan semua sekaligus: bash scripts/migrate.sh
psql "$MIGRATION_DATABASE_URL" -f db/database-schema.sql
psql "$MIGRATION_DATABASE_URL" -f db/migrations/002-reservations-sessions.sql
psql "$MIGRATION_DATABASE_URL" -f db/migrations/003-login-throttle.sql
psql "$MIGRATION_DATABASE_URL" -f db/migrations/004-idempotency-keys.sql
bash scripts/seed.sh   # 8 akun demo, password demo di-hash saat seed

# 4. Test (harness resmi — fixture DB + seed otomatis)
bash scripts/test-with-fixtures.sh   # 872 pass / 2 skip / 0 fail (874 test, 26 Nov 2026)
bash scripts/spike-test.sh           # gate E-01–E-08 (spike Elysia 2)
bash scripts/endpoint-test.sh        # curl ke endpoint yang sedang jalan

# 5. Dev
bun run dev:backend    # :3000
bun run dev:frontend   # Vite :5173

# 6. Jalanin lokal via PM2 (VM/lokal)
bun run start:pm2      # superpnj-api :3000 + superpnj-web :4173 (preview)
bun run status:pm2

# 7. Smoke test keamanan (7 curl check)
bash scripts/smoke-test.sh
```

## Docker di VPS (Sprint 0, langkah 11)

```bash
# Di VPS, dari root repo (sprint0/):
cp .env.example .env   # isi nilai asli — JANGAN commit .env (chmod 600)
docker compose up -d --build
docker compose ps
curl -fsS https://api.<domain-demo>/api/v1/health
```

- Compose HANYA berisi **backend + Caddy**. Postgres dan MinIO **tidak**
  masuk Compose — keduanya sudah jalan di VPS sebagai service bersama.
  `docker compose down` tidak boleh mematikan database lomba lain.
- Backend mencapai Postgres/MinIO lewat `localhost:5432` / `localhost:9000`
  (`network_mode: host`). Port publik: **hanya 22/80/443** — 5432/9000
  tidak pernah diekspos (V-01).
- `mem_limit`: backend **256m**, Caddy **64m**. Usulan Sprint 0 untuk
  Postgres **384m** + MinIO **256m** adalah **usulan bila memungkinkan,
  BUKAN perintah mengubah instance bersama tanpa izin pemiliknya**.
- **JANGAN PERNAH menjalankan `vite build` / `tsc` berat di dalam VPS**
  (RAM total 2 GB, swap sudah tertekan). Build frontend jalan di
  Cloudflare Pages (atau di laptop), bukan di VPS. Di VPS hanya
  `docker compose up` + `curl` verifikasi.
- Seed-reset (`POST /api/v1/admin/seed/reset`) hanya bisa dari VPS
  sendiri (`127.0.0.1`, diblokir Caddy dari luar) + header `X-Api-Key`
  dari `.env` VPS — tidak pernah dari browser.

## Link demo

- Aplikasi: https://app.<domain-demo>
- API: https://api.<domain-demo>/api/v1/health

## Aturan main

Lihat `CONTRIBUTING.md` — aturan batas modul L1–L6, contoh route emas Elysia 2,
dan daftar jebakan rc.4. Bila contoh di dokumen bertentangan dengan hasil
spike test, **hasil spike test yang menang**.


Halo aku habib sekarang identitasku udah masuk
Halo aku juang a
