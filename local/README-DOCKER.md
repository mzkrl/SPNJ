# SuperPNJ — Stack Dockerized Lokal (VM ini)

> Dibuat 25 Nov 2026 ~22.00–22.20 WIB atas instruksi Lead (dipilih via opsi):
> *"Install Docker, jalanin postgres + minio dockerized."*
>
> ⚠️ **Semua credential di dokumen ini DUMMY LOKAL** — hanya berlaku di VM
> ini. Bukan credential VPS/produksi.

## Status (25 Nov 2026 ~22.20 WIB — semua terverifikasi)

| Komponen | Status | Bukti |
|---|---|---|
| Docker 29.1.3 (apt `docker.io`) | ✅ Terinstal, daemon jalan | `docker info` — Storage Driver vfs; daemon dijalankan manual (`dockerd --iptables=false --bridge=none --storage-driver=vfs`), karena VM ini tanpa systemd dan `policy-rc.d` menolak auto-start |
| Docker Compose v5.8.0 | ✅ Terinstal | `docker compose version` — binary dari GitHub releases (`/usr/local/lib/docker/cli-plugins/docker-compose`) |
| Postgres 16.15 dockerized | ✅ JALAN — `127.0.0.1:5434` | `pg_isready` OK; `SELECT version()` = PostgreSQL 16.15 (Debian); 38 relasi (34 tabel + 4 view); EXCLUDE ada; 8 akun demo ter-seed; `superpnj_app` tidak bisa UPDATE audit_log |
| MinIO 2023-05-04 dockerized | ✅ JALAN — `:9002` + console `:9003` | `/minio/health/ready` 200; console 200; log: `WARNING: Detected default credentials 'minioadmin:minioadmin'` (tanpa env key — terbukti); bucket `public-assets` + `private-docs` + roundtrip per bucket OK |
| Migrasi + seed dockerized | ✅ 34 tabel + 8 akun | `database-schema.sql` + 002 + 003 via role owner; seed.sh selesai |
| `docker compose config` (utama) | ✅ LOLOS (exit 0) | `docker-compose.yml` (backend + Caddy) tervalidasi |
| `docker compose config` (lokal) | ✅ LOLOS (exit 0) | `local/docker-compose.local.yml` tervalidasi |
| `caddy validate` | ✅ LOLOS | `Valid configuration` — dengan `<domain-demo>` diganti `demo.example` (lihat §5: placeholder asli ditolak Caddy di tahap sertifikat, BUKAN salah sintaks) |
| Stack binary lama | ✅ TETAP JALAN | Postgres `:5433` + MinIO `:9000` (38 tabel, bucket ada) — tidak dimatikan |

## 1. Cara menjalankan

```bash
cd ~/workspace/hackathon-csfest-2026/sprint0
bash scripts/docker-local-start.sh   # Postgres :5434 -> MinIO :9002/:9003
bash scripts/docker-local-status.sh  # cek semua (container + tabel + health)
bash scripts/docker-local-stop.sh    # matikan container (data di volume tetap ada)
```

Skrip memakai `podman run` (bukan `docker compose up`) — alasannya di §2.
File `local/docker-compose.local.yml` adalah deklarasi setara compose-nya
(divalidasi `docker compose config`, tapi tidak bisa `up` di VM ini).

## 2. Kenapa Podman, bukan Docker, yang menjalankan container di VM ini

Docker TERINSTAL dan daemon-nya JALAN — tapi **tidak satu pun container
Docker bisa start** di VM ini. Tiga kegagalan berurutan, semua terdiagnosis:

1. **Bridge mati:** dockerd default gagal start — `failed to create NAT
   chain DOCKER: iptables ... Permission denied (you must be root)`.
   VM berjalan di dalam user namespace (`/proc/self/uid_map: 0 131072
   65536`) dan tidak punya izin netfilter. Solusi: `dockerd
   --iptables=false --bridge=none` — daemon jalan, tapi tanpa jaringan
   bridge.
2. **Overlay mati:** `docker run hello-world` gagal — `failed to mount
   /tmp/containerd-mount...: overlay ... invalid argument`. Rootfs VM
   sendiri overlay dan tidak bisa menumpuk overlay kedua. Solusi:
   `--storage-driver=vfs`.
3. **runc mati:** setelah 1+2 diperbaiki, `docker run` tetap gagal —
   `unable to start container process: ... join container mntns: setns:
   operation not permitted`. runc tidak bisa join mount namespace
   container di user namespace ini. `dockerd` tidak punya jalan keluar
   untuk ini.

**Yang BERHASIL: Podman 4.9.3 + crun + cgroupfs + storage vfs +
`--network host`.** Bukti: `podman run alpine echo` → `CRUN-RUN-OK`.
Yang dicoba sebelum berhasil: `podman` default (fuse-overlayfs gagal —
`/dev/fuse` tidak ada, modul fuse tidak bisa di-load), vfs saja
(runc tetap gagal), crun saja (gagal `cannot open sd-bus` — butuh
`--cgroup-manager=cgroupfs`). Konfigurasi yang dipakai ada di
`/etc/containers/storage.conf` (`driver = "vfs"`) dan
`/etc/containers/containers.conf` (`runtime = "crun"`,
`cgroup_manager = "cgroupfs"`); skrip `docker-local-*.sh` juga
menyebutkan flag itu eksplisit supaya tidak tergantung file /etc.

**Catatan:** `docker` CLI tetap dipakai untuk `docker compose config`
(validasi murni client-side, tidak butuh daemon bisa start container)
dan `docker build` (COPY-only berhasil — langkah RUN gagal karena butuh
start container; Dockerfile.minio memang dibuat tanpa RUN).

## 3. MinIO dockerized — image di-build lokal, bukan pull

- Docker Hub **menolak** repo MinIO lama: `skopeo list-tags
  docker.io/minio/minio` → `requested access to the resource is denied`,
  `inspect minio/minio:RELEASE.2023-05-04T21-44-30Z` → error yang sama,
  `minio/mc:latest` → ditolak juga. (MinIO menarik distribusi gratis
  rilis lama — dl.min.io 410 Gone, Docker Hub 2025.)
- Solusi: `local/Dockerfile.minio` — `FROM alpine:3.20` + `COPY` binary
  lokal yang SHA-256-nya sudah terverifikasi
  (`2dce77ce…252de5e8c7`, lihat README-LOCAL.md §3) → image
  `superpnj/minio:RELEASE.2023-05-04T21-44-30Z` (108 MB).
  Tanpa langkah RUN (lihat §2). `wget` dari alpine dipakai healthcheck.
- Tanpa-key TERBUKTI di container: log mencatat `WARNING: Detected
  default credentials 'minioadmin:minioadmin'`; container dijalankan
  tanpa env `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` sama sekali.
- Postgres: `postgres:16.15` (pin exact, digest
  `sha256:07abc3f4…156dd8`) — ditarik skopeo → `docker load` (dockerd
  tidak bisa pull sendiri — lihat §4) → juga di-pull Podman langsung.

## 4. Dua masalah registry — dan solusinya

1. **dockerd tidak bisa pull dari Docker Hub** (`Get
   https://registry-1.docker.io/v2/: EOF`), padahal `curl` dan Python ke
   URL yang sama 200, dan **skopeo (Go) berhasil pull**. Penyebab pasti
   tidak teridentifikasi (bukan HTTP/2 — `GODEBUG=http2client=0` tidak
   membantu; bukan proxy env — dockerd punya proxy env yang benar).
   Solusi: semua image masuk lewat **skopeo** (`skopeo copy … 
   docker-archive:*.tar` + `docker load`, atau `podman pull` langsung).
   Catatan: `skopeo copy … docker-daemon:` gagal — skopeo 1.13.3 (Ubuntu)
   memakai API client 1.41, sedangkan Docker 29.1.3 menuntut minimal
   1.44 ("client version 1.41 is too old").
2. **Bucket tanpa `mc`:** `mc` tidak bisa didapat (Docker Hub menolak,
   GitHub asset 404, apt tidak ada). Solusi:
   `scripts/mk-minio-buckets.py` — SigV4 manual Python stdlib saja
   (tanpa boto3/awscli/mc). Dua bug diperbaiki saat penulisan: urllib
   menambahkan header tak bertanda (ganti ke `http.client` dengan
   `skip_accept_encoding=1` + semua header manual), dan `SignedHeaders`
   wajib huruf kecil semua (bug: join memakai case asli). Setelah itu:
   `mb` 200 + roundtrip put/get/del per bucket lolos — di KEDUA stack
   (:9000 dan :9002).

## 5. Validasi file VPS (alasan utama kerjaan ini)

- `docker compose -f docker-compose.yml config` → **exit 0** (backend +
  Caddy, `network_mode: host`, `mem_limit` 256m/64m, `depends_on`
  service_healthy — semua tampil benar).
- `docker compose -f local/docker-compose.local.yml config` → **exit 0**.
- `caddy validate` (image `caddy:2.11.9-alpine` via Podman):
  - Caddyfile asli → error `subject does not qualify for certificate:
    'api.<domain-demo>'` — **ini BUKAN salah sintaks**: Caddy menolak
    placeholder `<domain-demo>` sebagai nama domain saat tahap
    sertifikat. Sintaksnya sendiri lolos sampai tahap itu.
  - Caddyfile dengan `<domain-demo>` → `demo.example` →
    **`Valid configuration`**.

## 6. Migrasi + seed dockerized (perintah persis, untuk pengulangan)

```bash
# 1) Perhatian: POSTGRES_DB=superpnj di container membuat DB otomatis
#    dengan owner postgres (superuser) — owner HARUS dipindah dulu,
#    kalau tidak CREATE EXTENSION di database-schema.sql gagal
#    "permission denied ... Must have CREATE privilege".
PGPASSWORD=local-postgres-dummy-only psql -h 127.0.0.1 -p 5434 -U postgres -d postgres \
  -c "DROP DATABASE superpnj;" \
  -c "CREATE DATABASE superpnj OWNER superpnj_owner;" \
  -c "GRANT CREATE ON SCHEMA public TO superpnj_owner;"
# (Role superpnj_owner/superpnj_app dibuat dulu dengan password dummy
#  yang sama seperti .env binary — lihat README-LOCAL.md §2.)
# 2) Migrasi sebagai owner:
OWNER_URL="postgres://superpnj_owner:local-owner-dummy-only@127.0.0.1:5434/superpnj"
psql "$OWNER_URL" -f db/database-schema.sql
psql "$OWNER_URL" -f db/migrations/002-reservations-sessions.sql
psql "$OWNER_URL" -f db/migrations/003-login-throttle.sql
# 3) Grant app + REVOKE audit_log (SQL persis — dijalankan sebagai owner;
#    skema TIDAK memberi GRANT ke app, jadi tanpa langkah ini seed.sh dan
#    backend gagal "permission denied for table users"):
psql "$OWNER_URL" <<'SQL'
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO superpnj_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO superpnj_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM superpnj_app;
ALTER DEFAULT PRIVILEGES FOR ROLE superpnj_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO superpnj_app;
ALTER DEFAULT PRIVILEGES FOR ROLE superpnj_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO superpnj_app;
SQL
# 4) Seed sebagai app (seed.sh memakai DATABASE_URL = role app):
DATABASE_URL="postgres://superpnj_app:local-app-dummy-only@127.0.0.1:5434/superpnj" \
  bash scripts/seed.sh
# Hasil: 38 relasi, EXCLUDE 1, 8 akun demo.
```

## 7. Insiden: VM me-restart di tengah kerja (±22.05 WIB)

Di tengah tugas ini service me-restart: **semua instalasi di luar
`/home` hilang** — docker, skopeo, postgresql-16, user `postgres`,
cluster `/var/lib/superpnj-local/pgdata` (beserta data seed-nya), dan
dockerd. Yang selamat: semua file `~/workspace` (repo + 10 commit,
`.env`, binary MinIO, `minio-data` + bucket) dan apt cache
(`/var/cache/apt/archives` — .deb docker/postgres/skopeo masih ada).

Yang terjadi sesudahnya (otomatis, bukan oleh agen ini): runtime
menjalankan **os-intent replay** — menginstal ulang paket-paket yang
tercatat (docker.io 29.1.3, postgresql-16 16.15, skopeo, containerd)
dari cache apt. Agen ini lalu membangun ulang: initdb cluster baru +
migrasi + seed di stack binary (dipulihkan penuh: 38 tabel, 8 akun),
start ulang dockerd (vfs), dan melanjutkan kerja dockerized.

**Pelajaran (sudah dicatat Luna di AGENTS.md):** segala yang di luar
`/home` itu ephemeral — skrip start/stop (`local-start.sh`,
`docker-local-start.sh`) HARUS bisa dijalankan ulang dari nol setelah
restart, dan data penting (repo, `.env`, binary, `minio-data`) memang
sudah di `/home` sehingga selamat. Jangan pernah menganggap service
di `/var` akan bertahan.

## 8. Perbandingan stack binary vs dockerized

| | Binary (:5433/:9000) | Dockerized (:5434/:9002) |
|---|---|---|
| Postgres | 16.15 Ubuntu, apt | 16.15 Debian, image pin exact |
| MinIO | binary 2023-05-04, tanpa key | image build lokal dari binary yang sama, tanpa key |
| Migrasi + seed | 38 relasi, 8 akun | 38 relasi, 8 akun (identik) |
| Bucket | public-assets + private-docs | public-assets + private-docs (volume terpisah) |
| Data | `/var/lib/superpnj-local/pgdata` + `local/minio-data` | named volume `superpnj-pgdata-docker` + `superpnj-minio-data-docker` |
| Start | `scripts/local-start.sh` | `scripts/docker-local-start.sh` |
| Kelemahan | bukan mirror deploy target (VPS pakai Docker) | butuh Podman+crun (Docker murni tidak bisa start container di VM ini) |

## 9. Rekomendasi

**Jadikan stack dockerized sebagai stack lokal UTAMA ke depan** — karena
deploy target (VPS) memakai Docker (compose + Caddy), dan stack ini
sekarang terbukti setara dengan binary (migrasi, seed, bucket,
EXCLUDE, grant — semua identik). Backend cukup ganti env:
`DATABASE_URL` → `:5434`, `MINIO_ENDPOINT` → `:9002`, lalu jalankan
ulang spike test terhadap stack dockerized.

**Stack binary JANGAN dimatikan dulu** — biarkan hidup sebagai fallback
sampai (a) backend berhasil boot + spike test G1–G5 hijau terhadap
stack dockerized, dan (b) Lead setuju lewat Luna. Mematikan binary
sekarang tidak menghemat apa-apa yang mendesak (RAM available ±1,1 GB
dengan kedua stack jalan) dan menghilangkan jaring pengaman yang sudah
terbukti lolos G2/G3/G4.

Yang MASIH butuh VPS (tidak berubah): deploy Caddy + TLS + domain demo
persis, Cloudflare Pages, uji RAM/beban di hardware target 2 GB, PAT
GitHub + nama repo, hasil Technical Meeting (track = hero module).
