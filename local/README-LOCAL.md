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
| Backend Elysia 2 | ❌ BELUM BISA BOOT — blocker macro `role` (lihat §7) | `bun -e import('./src/app.ts')` → `[Elysia] Macro "role" can be only define once` |
| Frontend Vite | ❌ BUILD GAGAL — `@superpnj/shared` tak ter-resolve (lihat §7) | `vite build` → `Rollup failed to resolve import "@superpnj/shared"` dari `UbahJadwalPage.tsx` |
| Spike E-01–E-08 | ⚠️ SEBAGIAN — G2/G3/G4 lolos, G1/G5 terblokir (§8) | Bukti per gate di §8 |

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

## 7. Dua blocker kode — backend & frontend belum bisa jalan

**Blocker 1 — backend tidak bisa boot (macro `role` ganda).**
Boot pertama (~20.52 WIB) gagal: `SyntaxError: Export named 'lastErrors'
not found in module '.../src/core/logger.ts'` — inkonsistensi sementara
di tengah merge rekonsiliasi; **sudah diperbaiki rekonsiliasi** (loop tunggu
mendeteksi mismatch hilang ~20.54 WIB). Boot kedua gagal dengan error baru:

```
error: [Elysia] Macro "role" can be only define once
  at .../apps/backend/src/modules/event/index.ts:15:4
```

Terverifikasi via probe import (25 Nov ~20.56 WIB):
`bun -e "import('./src/app.ts')"` → `APP IMPORT GAGAL: [Elysia] Macro
"role" can be only define once`. Artinya **seluruh** `bun test` backend
juga akan gagal di import (app.ts dipakai semua test).
Penyebab persis: `modules/event/routes.ts` mendefinisikan macro `role`
**dua kali** — di `eventRoutes` (baris 413) dan di `certificateRoutes`
(baris 719) — keduanya di-`.use()` ke `eventModule` (`index.ts:15`).
Elysia 2 rc.4 menolak macro dengan nama sama dari dua plugin berbeda
(kecuali origin-nya sama). **Perbaikan yang diminta ke rekonsiliasi:**
ekstrak macro `role` ke SATU plugin bersama (mis. `eventGuard = new
Elysia({ name: 'event-guard' }).macro({ role... }).as('plugin')`) lalu
`.use(eventGuard)` di kedua route plugin — memakai instance plugin yang
sama dua kali lolos dari cek keunikan (origin sama). Alternatif: pakai
macro `can` Core (`core/rbac.ts`) bila PERMS sudah memuat izin event.
File ini TIDAK saya edit (wewenang rekonsiliasi).

**Blocker 2 — frontend build gagal (`@superpnj/shared` tak ter-resolve).**
`bun --filter frontend build` (25 Nov ~20.57 WIB) →

```
[vite]: Rollup failed to resolve import "@superpnj/shared"
  from ".../apps/frontend/src/routes/academic/UbahJadwalPage.tsx"
```

Penyebab persis: `packages/shared/package.json` bernama `@superpnj/shared`,
tapi **tidak ada** di `dependencies` `apps/frontend/package.json` **maupun**
`apps/backend/package.json` — jadi `bun install` tidak pernah me-link-nya
ke `node_modules/@superpnj/` (dicek: direktori itu tidak ada di root
maupun di `apps/frontend/node_modules/`). Puluhan file mengimpornya
(`api/client.ts`, `lib/auth.tsx`, `routes/*/types.ts`, ...).
**Perbaikan yang diminta ke rekonsiliasi:** tambah
`"@superpnj/shared": "workspace:*"` ke dependencies frontend + backend,
lalu `bun install` ulang.

## 8. Spike test E-01–E-08 (lokal) — HASIL 25 Nov ~20.55 WIB

`scripts/spike-test.sh` utuh **belum bisa jalan** (Gate 1 butuh server boot —
terblokir §7 Blocker 1). Gate yang tidak butuh server dijalankan langsung:

```bash
cd ~/workspace/hackathon-csfest-2026/sprint0
bash scripts/spike-test.sh   # JALANKAN ULANG SETELAH §7 diperbaiki
```

| Gate | Hasil | Bukti |
|---|---|---|
| G1 Boot & plugin matrix (E-01, E-07, S-1, S-2, S-4) | ❌ GAGAL — server tidak bisa boot | `Macro "role" can be only define once` (event/index.ts:15); `/health` HTTP 000 |
| G2 DB + EXCLUDE (E-02, S-7) | ✅ LOLOS (via psql, setara skrip) | 2 INSERT paralel tumpang tindih → 1× `INSERT 0 1` + 1× `ERROR: conflicting key value violates exclusion constraint "room_reservations_room_id_tstzrange_excl"` (23P01); 2 booking bersebelahan 10–11 & 11–12 keduanya `INSERT 0 1`; total 3 baris uji, lalu `DELETE 3` (dibersihkan) |
| G3 Auth + RAM (E-05, S-5) | ✅ LOLOS (parsial — hash saja) | `bcrypt cost 10: 234 ms` (< 300 ms); RAM 5 login paralel belum diukur (butuh server) |
| G4 MinIO upload & read (E-03) | ✅ LOLOS | `bun scripts/spike-minio.ts` → `Upload 1 MB: OK`, `Baca kembali: 1048576 byte (cocok)`, `Presigned GET (300 dtk): http://127.0.0.1:9000/private-docs/spike-test/...`, `Hapus objek uji: OK`, `LOLOS` |
| G5 FE ↔ BE (E-04, E-07) | ❌ GAGAL — 2 penyebab | Preflight OPTIONS belum dites (butuh server); `vite build` gagal — `@superpnj/shared` tak ter-resolve (§7 Blocker 2); Eden smoke belum dites |

**Catatan Gate 2 — dua bug skrip yang ditemukan:**
- `scripts/spike-exclude.ts` **tidak bisa jalan dari root**: `Cannot find
  package 'postgres'` — paket `postgres` hanya ada di
  `apps/backend/node_modules/`, tidak di-hoist ke root. Perbaikan yang
  diminta: tambah `postgres` ke devDependencies root, atau jalankan skrip
  lewat workspace backend.
- `spike-exclude.ts` (dan uji psql pertama saya) INSERT tanpa FK apa pun —
  itu melanggar `CHECK (num_nonnulls(peminjaman_id, event_id,
  class_session_id) = 1)` di 002, sehingga gagal CHECK duluan, bukan
  23P01. Uji psql yang lolos memakai `class_session_id` seed
  (`13131313-...`). Perbaikan yang diminta: skrip harus mengisi satu FK
  (mis. `class_session_id` dari seed) di tiap INSERT uji.

## 9. Yang masih butuh VPS (setelah stack lokal ini)

- **Perbaiki §7 dulu (di VM ini, oleh rekonsiliasi):** macro `role` ganda +
  `@superpnj/shared` belum di-link. Setelah itu jalankan ulang
  `bash scripts/spike-test.sh` sampai G1 + G5 hijau — baru verdict
  go/no-go Elysia 2 bisa diputuskan.
- **Git — PERINGATAN:** agen rekonsiliasi sudah membuat 4 commit WIP
  (25 Nov 20.40–20.47 WIB, terbaru `448cde9`). Binari MinIO
  `local/bin/minio` (100 MB) **sempat ter-commit** (commit pertama korup
  karena di-add saat unduhan belum selesai; diperbaiki di `331c814`).
  Sebelum push: hapus binari dari tracking (`git rm --cached
  local/bin/minio` + pastikan `.gitignore` menutup `local/bin/`),
  karena 100 MB blob akan memberatkan push — atau biarkan bila Lead
  memutuskan binari ikut repo. `.env` sudah aman (di-ignore).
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

## 10. Database test `superpnj_test` (untuk harness `scripts/test-fixtures.ts`)

- **BUKAN bagian dari setup §2–§4 di atas** — dibuat rekonsiliasi 25 Nov 2026
  khusus untuk test HTTP kontrak (academic/event/organization/complaint).
  Harness me-reset-nya tiap run (TRUNCATE 34 tabel + seed.sql + fixture),
  jadi isinya selalu segar — JANGAN seed manual ke DB ini.
- **PERINGATAN:** rebuild cluster (`initdb` ulang, 25 Nov 2026 ~22.09 WIB)
  MENGHAPUS DB ini beserta role-nya (bukan bagian prosedur rebuild).
  Bila harness gagal `database "superpnj_test" does not exist`, buat ulang:
  ```bash
  psql "postgres://postgres@127.0.0.1:5433/postgres" \
    -c "CREATE ROLE superpnj_test LOGIN PASSWORD 'superpnj_test';" \
    -c "CREATE DATABASE superpnj_test OWNER superpnj_owner;"
  export PGPASSWORD='<redacted>'
  for f in db/database-schema.sql db/migrations/002-reservations-sessions.sql db/migrations/003-login-throttle.sql db/migrations/004-idempotency-keys.sql; do
    psql -h 127.0.0.1 -p 5433 -U superpnj_owner -d superpnj_test -f "$f"
  done
  psql -h 127.0.0.1 -p 5433 -U superpnj_owner -d superpnj_test -c \
    "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO superpnj_test;
     GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO superpnj_test;
     REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM superpnj_test;
     ALTER DEFAULT PRIVILEGES FOR ROLE superpnj_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO superpnj_test;
     ALTER DEFAULT PRIVILEGES FOR ROLE superpnj_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO superpnj_test;"
  ```
  **UPDATE 26 Nov 2026:** stack dockerized jadi stack lokal UTAMA — perintah
  di atas sekarang dijalankan terhadap **:5434** (ganti `-p 5433` → `-p 5434`
  dan host superuser `postgres@127.0.0.1:5434`), dan harness
  (`test-with-fixtures.sh` + `test-fixtures.ts`) sudah diubah default-nya
  dari :5433 ke :5434. Prosedur :5433 di atas tetap berlaku untuk stack
  binary (fallback) dengan port lama.
  **PERINGATAN GRANT (26 Nov 2026):** `GRANT ... ON ALL TABLES` hanya
  mencakup tabel yang SUDAH ADA saat grant dijalankan — tabel dari migrasi
  baru (mis. `idempotency_keys` dari 004) TIDAK ikut bila dibuat setelah
  grant. Selalu jalankan juga `ALTER DEFAULT PRIVILEGES ... TO
  superpnj_test` (sudah di blok di atas) + grant eksplisit per tabel baru
  bila perlu, kalau tidak harness gagal `permission denied for table
  <tabel-baru>`.
  Semua kredensial di atas DUMMY LOKAL. Verifikasi: 34 tabel +
  `bash scripts/test-with-fixtures.sh apps/backend/src/modules/organization/`
  harus 104 pass / 0 fail.
