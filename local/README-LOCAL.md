# SuperPNJ — Stack Lokal Penuh (VM ini)

> Dibuat 25 Nov 2026 ~20.45 WIB atas instruksi Lead: *"kenapa ga build full
> lokalan aja dulu? semua dari postgre, minio, dll. utk minio cari image lama
> yang ga butuh key."*
>
> Tujuan: seluruh stack bisa diuji end-to-end **tanpa menunggu VPS**.
> VPS tetap dibutuhkan nanti untuk: deploy Caddy + TLS + domain demo,
> Cloudflare Pages, dan uji beban/RAM di hardware target (2 GB).
>
> ⚠️ **Semua credential di dokumen ini DUMMY LOKAL** — hanya berlaku di VM
> ini. Bukan credential VPS/produksi. Jangan pernah dipakai di tempat lain.

## Status

| Komponen | Status | Bukti |
|---|---|---|
| Postgres 16.15 lokal | ✅ JALAN — `127.0.0.1:5433` | `pg_isready` OK; `SELECT version()` = PostgreSQL 16.15 (Ubuntu) |
| MinIO 2023-05-04 lokal | ✅ JALAN — `:9000` + console `:9001` | `/minio/health/ready` 200; tanpa env key (default `minioadmin/minioadmin`) |
| Migrasi 001 + 002 + 003 | ✅ 34 tabel | `information_schema` = 34 tabel; EXCLUDE di `room_reservations` ada |
| Peran DB owner/app + grant | ✅ terverifikasi | `superpnj_app` **tidak bisa** `UPDATE audit_log` (permission denied); bisa `SELECT users` |
| Seed demo | ✅ 8 akun + data demo | 8 users (0 placeholder); 2 fasilitas, 1 event, 4 reservasi, 1 laporan |
| Bucket MinIO | ✅ `public-assets` + `private-docs` | roundtrip tulis-baca 1 objek per bucket OK |
| Backend Elysia 2 | ⏳ MENUNGGU rekonsiliasi selesai | Boot pertama gagal: `lastErrors` tidak di-export `core/logger.ts` (lihat §7) |
| Frontend Vite | ⏳ MENUNGGU backend | Belum dicoba sampai backend hijau |
| Spike E-01–E-08 | ⏳ BELUM JALAN | Menunggu backend bisa boot |

## 1. Cara menjalankan (cepat)

```bash
cd ~/workspace/hackathon-csfest-2026/sprint0
bash scripts/local-start.sh   # Postgres -> MinIO -> backend -> frontend
bash scripts/local-status.sh  # cek semua service
bash scripts/local-stop.sh    # matikan semua
```

Log: `local/backend.log`, `local/frontend.log`, `local/minio.log`,
`/var/lib/superpnj-local/pglog/server.log`.

## 2. Postgres 16 lokal

- **Cara:** `apt install postgresql-16` (Ubuntu 24.04, repo resmi — `16.15`).
  `sudo` tersedia (kita `root` di VM ini); cluster default apt (`/var/lib/
  postgresql/16/main`, port 5432) **tidak** dipakai dan **tidak** dijalankan
  (`policy-rc.d` menolak auto-start).
- **Cluster lokal:** `initdb` ke `/var/lib/superpnj-local/pgdata`
  (bukan `sprint0/local/pgdata` — filesystem `/home/hatch` **tidak mendukung
  `chown`**, sedangkan Postgres wajib jalan sebagai user `postgres`;
  `/var/lib` mendukung `chown`). Dijalankan sebagai user `postgres`
  via `su postgres -c "pg_ctl ..."`, port **5433**, `listen_addresses =
  '127.0.0.1'` (tidak terlihat dari luar VM).
- **Setting hemat RAM** (di `postgresql.conf` cluster lokal):
  `shared_buffers=128MB`, `work_mem=4MB`, `max_connections=30`.
- **Database + peran** (sesuai panduan §2b):
  `CREATE DATABASE superpnj;` — `ALTER DATABASE superpnj OWNER TO
  superpnj_owner;` (perlu: di PG 15+ skema `public` tidak lagi memberi
  CREATE ke PUBLIC secara default — owner + `GRANT CREATE ON SCHEMA public`
  diperlukan supaya migrasi sebagai owner bisa jalan).
  `superpnj_owner` = migrasi/seed saja; `superpnj_app` = runtime
  (DML semua tabel; `audit_log` hanya SELECT+INSERT — `REVOKE UPDATE, DELETE,
  TRUNCATE` + trigger `trg_audit_log_immutable`).
  Password keduanya dummy lokal, lihat `.env`.

## 3. MinIO lokal TANPA KEY (rilis lama)

- **Yang dicoba & gagal:**
  - `dl.min.io` (latest + `archive/`) → **HTTP 410 Gone** — MinIO menarik
    distribusi binary gratis dari dl.min.io (2025). Semua URL lama mati.
  - GitHub API `api.github.com` → **403 rate limit** (IP egress bersama).
  - Tebakan nama asset `minio.RELEASE.<tag>` / `minio` polos → **404**.
  - `mc` dari GitHub (3 varian nama asset) → **404 semua**.
  - `apt install awscli` → tidak ada kandidat di Ubuntu 24.04.
- **Yang berhasil:** GitHub release assets dengan nama
  `minio.linux-amd64.<RELEASE>` — pola ini ditemukan lewat pencarian web
  (commit hypha: *"Every pinned version publishes
  `minio.<os>-<arch>.<RELEASE>` assets"*).
  - URL: `https://github.com/minio/minio/releases/download/
    RELEASE.2023-05-04T21-44-30Z/minio.linux-amd64.RELEASE.2023-05-04T21-44-30Z`
  - Binary: `sprint0/local/bin/minio`, 100 MB, ELF Go 1.20.3.
  - **SHA-256 terverifikasi cocok** dengan sidecar resmi:
    `2dce77cec0e4536c5736dee064e478a59dc063fe2e40e3f5fed275252de5e8c7`.
  - `minio --version` → `RELEASE.2023-05-04T21-44-30Z (commit-id=5569acd...)`.
- **Tanpa key — TERBUKTI:** dijalankan dengan `env -i` (tanpa env apa pun):
  `minio server --address 127.0.0.1:9000 --console-address 127.0.0.1:9001
  local/minio-data`. Log mencatat `WARNING: Detected default credentials
  'minioadmin:minioadmin'` — rilis lama ini **tidak butuh**
  `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD`. Data di `local/minio-data`.
- **Bucket:** dibuat via boto3 (pip) karena `mc` tidak berhasil diunduh dan
  `awscli` tidak ada di repo: `public-assets` + `private-docs`,
  roundtrip tulis-baca 1 objek per bucket OK. (Catatan: `mc` bukan kebutuhan
  produksi — backend memakai Bun `S3Client`; boto3 hanya alat setup lokal.)

## 4. Migrasi + seed lokal

```bash
# (sudah dijalankan 25 Nov 2026 — perintah persis, untuk pengulangan)
export PGPASSWORD='local-owner-dummy-only'
psql -h 127.0.0.1 -p 5433 -U superpnj_owner -d superpnj -f db/database-schema.sql
psql -h 127.0.0.1 -p 5433 -U superpnj_owner -d superpnj -f db/migrations/002-reservations-sessions.sql
psql -h 127.0.0.1 -p 5433 -U superpnj_owner -d superpnj -f db/migrations/003-login-throttle.sql
# grant app (lihat §2) lalu:
DATABASE_URL=postgres://superpnj_app:local-app-dummy-only@127.0.0.1:5433/superpnj ./scripts/seed.sh
```

Hasil: 34 tabel; EXCLUDE
`room_reservations_room_id_tstzrange_excl` ada (gist, `[)` + status
menunggu/disetujui); 8 akun demo (`admin@`, `mahasiswa@`, `dosen@`,
`fasilitas@`, `adminjurusan@`, `ormawa@`, `panitia@`, `petugas@` —
domain `@demo.pnj.ac.id`), password demo `Demo1234!` di-hash bcrypt
cost 10 **saat seed** (0 placeholder tersisa).

## 5. Env lokal

`.env` (root sprint0, di-ignore git) menunjuk semua service lokal:
`DATABASE_URL` → `:5433` (app), `MIGRATION_DATABASE_URL` → `:5433`
(owner), `MINIO_ENDPOINT=http://127.0.0.1:9000`, `MINIO_BUCKET=private-docs`
(bucket default sensitif), `APP_ORIGIN=http://localhost:5173`,
`SEED_RESET_API_KEY` dummy 64-hex + `ALLOW_SEED_RESET=1` (lokal saja),
`STATUS_KEY=local-status-dummy-key-only`, `DISCORD_WEBHOOK_URL` kosong
(alert mati di lokal). Template: `.env.local.example`.

## 6. Dua bug yang ditemukan saat setup lokal

1. **`db/seed.sql` — urutan insert salah (SUDAH DIPERBAIKI 25 Nov 2026).**
   `room_reservations` mereferensi `event_id 20202020-...`, tapi `INSERT
   INTO event` ada **setelah** insert reservasi → seed gagal FK
   (`room_reservations_event_id_fkey`). Perbaikan: blok `INSERT INTO event`
   dipindah ke **sebelum** blok `room_reservations` (satu-satunya file
   yang diedit; `seed.sql` bukan file yang sedang dikerjakan agen
   rekonsiliasi). Setelah perbaikan, seed COMMIT penuh.
2. **`scripts/seed.sh` langkah 3/3 — `psql -c` tidak menginterpolasi
   variabel `:hash` (BELUM DIPERBAIKI — butuh agen rekonsiliasi).**
   Bukti: `psql -v hash=test123 -c "SELECT :'hash'"` → `ERROR: syntax
   error at or near ":"` (termasuk nilai sederhana; psql 16.15 Ubuntu).
   Via stdin/heredoc interpolasi **jalan** (`SELECT :'hash'` → `test123`).
   Akibat: `UPDATE users SET password_hash = :'hash'` di seed.sh gagal.
   **Workaround lokal (sudah dilakukan):** hash dibuat via
   `bun scripts/hash-demo-passwords.ts 'Demo1234!'` lalu UPDATE dijalankan
   via heredoc stdin — 8 user ter-update (`UPDATE 8`), 0 placeholder.
   **Perbaikan yang diminta ke rekonsiliasi:** ubah langkah 3/3 seed.sh
   dari `psql ... -c "UPDATE ... :'hash'"` menjadi heredoc stdin
   (atau `psql --set` + file SQL).

## 7. Backend belum bisa boot — menunggu rekonsiliasi

Boot pertama (25 Nov ~20.52 WIB) gagal di import:

```
SyntaxError: Export named 'lastErrors' not found in module
  '.../apps/backend/src/core/logger.ts'
```

Penyebab: `core/health.ts:12` mengimpor `lastErrors` dari `./logger`,
tapi `core/logger.ts` hasil rewrite rekonsiliasi (18,7 KB, 20.49 WIB)
tidak lagi mengekspornya (hanya `Logger`/`logger` + re-export
`metrics`/`discord`). Ini **inkonsistensi sementara di tengah merge**
rekonsiliasi — agen rekonsiliasi masih berjalan saat boot dicoba.
**Jangan perbaiki dari sini** (itu wewenang rekonsiliasi; mengedit
bersamaan = tabrakan kedua). Loop tunggu otomatis (`/tmp/wait-boot.sh`)
memeriksa tiap 30 detik sampai mismatch hilang, lalu boot ulang +
cek `/api/v1/health`, `/openapi/json`, 404, seed-reset tanpa key, `/status`.

## 8. Spike test E-01–E-08 (lokal)

Dijalankan setelah backend bisa boot:

```bash
cd ~/workspace/hackathon-csfest-2026/sprint0
bash scripts/spike-test.sh   # butuh .env + backend bisa boot + DB/seed + MinIO
```

Hasil per gate dicatat di bawah setelah jalan (status saat dokumen ini
ditulis: BELUM JALAN — menunggu §7).

| Gate | Hasil | Bukti |
|---|---|---|
| G1 Boot & plugin matrix | ⏳ menunggu §7 | — |
| G2 DB + EXCLUDE | ⏳ menunggu §7 | (EXCLUDE sudah terbukti ada di DB, §4) |
| G3 Auth + RAM | ⏳ menunggu §7 | (bcrypt cost 10 sudah dipakai seed — hash jalan) |
| G4 MinIO upload & read | ⏳ menunggu §7 | (roundtrip boto3 OK; spike-minio.ts belum jalan) |
| G5 FE ↔ BE | ⏳ menunggu §7 | — |

## 9. Yang masih butuh VPS (setelah stack lokal ini)

- Deploy: Caddy + TLS + domain demo persis (`app.`/`api.`), Cloudflare
  Pages (frontend), `docker` tidak ada di VM — compose belum tervalidasi
  (`compose config`/`build`/`caddy validate` butuh VPS).
- Uji RAM/beban di hardware target 2 GB (VM ini 8 GB — angka spike RAM
  lokal tidak mewakili VPS; swap VPS sudah terpakai 1,3 GB).
- `mc` (bila mau dipakai di VPS) — unduh dari GitHub asset
  `mc.linux-amd64.<RELEASE>` (pola yang sama; 3 varian nama yang dicoba
  di sini 404 — perlu verifikasi nama asset mc yang benar).
- PAT GitHub Lead (di akhir, via Secure Vault) untuk push + nama repo.
- Hasil Technical Meeting 25 Nov 19.30 (track = hero module).
