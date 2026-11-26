# SuperPNJ — Runbook Deploy VPS + Cloudflare Pages

> **Untuk Lead (Ichika). Sekali jalan, copy-paste.**
> Dibuat 26 Nov 2026 (Tugas D, swarm per-task). Repo: `https://github.com/mzkrl/SPNJ`
> (private, branch `master`). Tenggat submission: **Kamis 26 Nov 2026, 23.59 WIB**.
>
> **Aturan emas:** semua secret ditulis `<ISI-DI-VPS>` — JANGAN tulis nilai
> beneran di file ini, di chat, atau di repo. `.env` tidak pernah di-commit
> (sudah di-ignore git). Seed-reset key hanya dipegang Lead, hanya di `.env`
> VPS, `chmod 600`.
>
> Sumber: `tech-stack-v2-diskusi.md` §5.1b (D-01–D-05, V-01–V-04),
> `panduan-implementasi-teknis.md`, `local/README-DOCKER.md`,
> `SUBMISSION-CHECKLIST.md`, `docker-compose.yml`, `Caddyfile`,
> `.env.example`, `scripts/check-vps.sh`, `scripts/migrate.sh`,
> `scripts/seed.sh`, `scripts/smoke-test.sh`, `scripts/endpoint-test.sh`.

---

## 0. Prasyarat VPS — baca dulu, jangan dilewati (~5 mnt)

| Fakta VPS (terukur 25 Nov 2026) | Konsekuensi |
|---|---|
| Total RAM **2 GB**, terpakai **1,1 GB** (~0,9 GB bebas); swap **4 GB**, terpakai **1,3 GB** — tekanan memori sudah terjadi | Tambahan SuperPNJ hanya **~70–160 MB** (backend Elysia 2 + Caddy + frontend statis). Jangan jalankan `vite build` / `tsc` berat di VPS. |
| Ada **kompetisi lain** yang juga jalan di VPS (~200–300 MB) | Bila RAM menekan saat final: matikan/stop kompetisi lain selama final (keputusan Lead). |
| **Postgres + MinIO SUDAH jalan** sebagai shared service | **JANGAN diutak-atik. JANGAN pasang `mem_limit` di container shared. JANGAN ubah `shared_buffers` / `max_connections` / `work_mem` instance bersama.** Yang mengikat hanya `mem_limit` backend 256m + Caddy 64m di `docker-compose.yml`. |
| Firewall hanya buka **22 (SSH, kunci saja), 80, 443** | Postgres (5432) / MinIO (9000) **tidak pernah** diekspos ke internet (V-01). |

**Cek kondisi VPS dulu (hanya membaca, tidak mengubah apa pun):**

```bash
ssh <user>@<host-vps>
bash scripts/check-vps.sh   # dari dalam repo (lihat Langkah 1) — atau jalankan
                             # cek manual: free -m; docker stats --no-stream;
                             # ss -ltn | grep -E ':5432|:9000'  (harus 127.0.0.1 saja)
```

Berhenti bila: swap terpakai > 2 GB, Postgres/MinIO tidak mendengarkan di
127.0.0.1, atau port 5432/9000 terlihat di IP publik → tutup dulu sebelum
lanjut (P0 keamanan, `security.md` I-02).

**Yang harus sudah siap di tangan Lead sebelum mulai:**
- [ ] Domain demo persis (dipegang Lead via Cloudflare) — di runbook ini
      ditulis `<domain-demo>`, **ganti semua kemunculannya** dengan domain
      persis sebelum menjalankan perintah apa pun.
- [ ] Akses repo SPNJ (PAT / SSH key Lead) — repo private.
- [ ] Password DB `superpnj_owner` + `superpnj_app` (bila DB/role belum ada,
      lihat Langkah 2) + kredensial MinIO VPS.
- [ ] `SEED_RESET_API_KEY` (random hex, min. 32 karakter) + `STATUS_KEY`.

---

## 1. Clone repo + install dependensi (~5–10 mnt)

```bash
# Di VPS (bukan di laptop). Repo private — pakai SSH key Lead atau PAT.
git clone git@github.com:mzkrl/SPNJ.git
# — atau via HTTPS + PAT (token JANGAN ditulis di file; pakai prompt):
# git clone https://github.com/mzkrl/SPNJ.git
cd SPNJ
git log --oneline | head -3     # pastikan HEAD terbaru yang sudah di-push

# Bun exact 1.4.4 (Dockerfile mem-pin oven/bun:1.4.4-slim;
# elysia-rate-limit butuh Bun >= 1.4.4)
bun --version                   # harus 1.4.4
bun install                     # workspaces: apps/backend + apps/frontend + packages/shared
```

---

## 2. Database + MinIO di VPS — setup sekali, lalu migrasi + seed (~10 mnt)

Postgres + MinIO **sudah jalan**. Yang perlu dipastikan: database `superpnj`
+ dua role ada. Bila belum ada, buat sebagai superuser `postgres`:

```bash
# Sebagai superuser postgres (psql). Password diganti <ISI-DI-VPS>.
sudo -u postgres psql -c "CREATE ROLE superpnj_owner LOGIN PASSWORD '<ISI-DI-VPS>';"
sudo -u postgres psql -c "CREATE ROLE superpnj_app LOGIN PASSWORD '<ISI-DI-VPS>';"
sudo -u postgres psql -c "CREATE DATABASE superpnj OWNER superpnj_owner;"
sudo -u postgres psql -d superpnj -c "GRANT CREATE ON SCHEMA public TO superpnj_owner;"
# (PG 15+: tanpa GRANT CREATE ini, migrasi sebagai owner gagal
#  "permission denied for schema public".)
```

**Verifikasi port dulu (V-02):** Postgres harus listen di **5432**, MinIO di
**9000** (port default, sudah dikonfirmasi Lead 25 Nov 2026):

```bash
ss -tlnp | grep -E ':5432|:9000'   # keduanya harus 127.0.0.1 (bukan 0.0.0.0)
docker ps                          # lihat container Postgres/MinIO yang jalan
```

**Grant app (WAJIB — skema TIDAK memberi GRANT ke app).** Tanpa langkah
ini, seed + backend gagal `permission denied for table users`. Jalankan
sebagai `superpnj_owner` (ganti `<ISI-DI-VPS>` dengan password owner):

```bash
export MIGRATION_DATABASE_URL="postgres://superpnj_owner:<ISI-DI-VPS>@127.0.0.1:5432/superpnj"
psql "$MIGRATION_DATABASE_URL" <<'SQL'
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO superpnj_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO superpnj_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM superpnj_app;
ALTER DEFAULT PRIVILEGES FOR ROLE superpnj_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO superpnj_app;
ALTER DEFAULT PRIVILEGES FOR ROLE superpnj_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO superpnj_app;
SQL
```

**Migrasi + seed (satu perintah, urutan 001 → 002 → 003 → 004 → seed):**

```bash
# .env harus sudah ada (Langkah 3) — migrate.sh butuh MIGRATION_DATABASE_URL
# (role owner) + DATABASE_URL (role app). psql + bun harus tersedia.
bash scripts/migrate.sh
# Harapan akhir: 35 tabel + 4 view (39 relasi), 8 akun demo, EXCLUDE
# room_reservations ada. Bila gagal di tengah: JANGAN lanjut — baca errornya.
```

Catatan seed: password demo default `Demo1234!` bila `DEMO_PASSWORD` tidak
diisi — **ganti sebelum final** (`DEMO_PASSWORD=<ISI-DI-VPS> bash
scripts/migrate.sh`, min. 8 karakter). Akun demo diumumkan ke juri hanya
saat demo.

---

## 3. File `.env` backend — template lengkap (~5 mnt)

Salin `.env.example` ke `.env` di root repo (VPS), isi semua
`<ISI-DI-VPS>`, lalu `chmod 600 .env`:

```bash
cp .env.example .env
chmod 600 .env
nano .env   # atau editor apa pun — isi semua nilai di bawah ini
```

```ini
# --- Database (Postgres 16 yang SUDAH jalan di VPS) ---
DATABASE_URL=postgres://superpnj_app:<ISI-DI-VPS>@localhost:5432/superpnj
MIGRATION_DATABASE_URL=postgres://superpnj_owner:<ISI-DI-VPS>@localhost:5432/superpnj

# --- MinIO (sudah jalan di VPS, hanya localhost) ---
MINIO_ENDPOINT=http://localhost:9000
MINIO_BUCKET=superpnj
MINIO_ACCESS_KEY=<ISI-DI-VPS>
MINIO_SECRET_KEY=<ISI-DI-VPS>

# --- Backend ---
PORT=3000
NODE_ENV=production
APP_ORIGIN=https://app.<domain-demo>
FRONTEND_ORIGIN=https://app.<domain-demo>

# --- Seed reset demo (SEC-09) — kunci HANYA dipegang Lead ---
SEED_RESET_API_KEY=<ISI-DI-VPS-MIN-32-CHAR-RANDOM-HEX>
ALLOW_SEED_RESET=0

# --- Observability (tanpa Sentry — TIDAK DIPASANG untuk hackathon) ---
DISCORD_WEBHOOK_URL=<ISI-DI-VPS>
STATUS_KEY=<ISI-DI-VPS>
```

**Dua baris yang paling sering salah:**
- `APP_ORIGIN` **harus SAMA PERSIS** dengan domain frontend
  (`https://app.<domain-demo>`, tanpa trailing slash). Beda satu karakter
  → login 403 CSRF + CORS memblokir (lihat §6 Troubleshooting).
- `ALLOW_SEED_RESET=0` default. Hanya jadi `1` sesaat saat Lead sendiri
  me-reset seed demo dari SSH VPS — jangan pernah `1` permanen.

---

## 4. Backend + Caddy — `docker compose up` (~10 mnt)

`docker-compose.yml` **sudah tervalidasi** (`docker compose config` exit 0):
hanya backend + Caddy, `network_mode: host` (supaya `localhost:5432` /
`localhost:9000` di dalam container menunjuk service VPS yang sudah jalan),
`mem_limit` backend 256m + Caddy 64m, healthcheck via `bun -e fetch(...)`.

**Ganti domain dulu di `Caddyfile`** (semua kemunculan `<domain-demo>` →
domain persis Lead). `Caddyfile` saat ini hanya melayani `api.<domain-demo>`
(frontend dilayani Cloudflare Pages — Langkah 5):

```bash
sed -i 's/<domain-demo>/DOMAIN_PERSIS/g' Caddyfile   # ganti DOMAIN_PERSIS
grep -n "DOMAIN_PERSIS\|domain-demo" Caddyfile        # pastikan 0 placeholder tersisa
docker compose config                                # harus exit 0
caddy validate --config Caddyfile --adapter caddyfile
# ^ "Valid configuration" bila domain sudah persis. Placeholder <domain-demo>
#   DITOLAK Caddy di tahap sertifikat ("subject does not qualify") — itu
#   BUKAN salah sintaks, tapi bukti domain belum diganti.
```

**Jalankan:**

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f backend      # Ctrl+C untuk keluar dari log
curl -s http://localhost:3000/api/v1/health
# Harapan: {"ok":true,...}
```

Caddy mengambil sertifikat TLS otomatis (Let's Encrypt) begitu DNS
`api.<domain>` mengarah ke VPS (Langkah 5). Tunggu 1–2 menit lalu:

```bash
curl -s https://api.<domain-demo>/api/v1/health   # harus 200 {"ok":true}
```

---

## 5. DNS Cloudflare + Cloudflare Pages (frontend) (~10–15 mnt + propagasi)

### 5a. DNS (di dashboard Cloudflare domain Lead)

| Record | Target | Mode | Alasan |
|---|---|---|---|
| `A  api.<domain>` | IP publik VPS | **DNS-only (grey cloud)** | TLS dipegang **Caddy**, bukan Cloudflare. Bila orange-cloud, TLS dipegang Cloudflare dan Caddy gagal validasi. |
| `A` / `CNAME  app.<domain>` | Cloudflare Pages (`<project>.pages.dev`) | Proxied (orange cloud) | Frontend dilayani Pages. |

**JANGAN nyalakan Cloudflare bot-fight / Bot Fight Mode di domain demo**
— bisa memblokir request demo/juri.

### 5b. Cloudflare Pages — buat proyek (D-01)

1. Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git
   → pilih repo **`mzkrl/SPNJ`** (private — butuh GitHub terhubung).
2. Project name: `superpnj` (atau apa pun — URL default
   `https://<project>.pages.dev`).
3. Framework preset: **Vite**. Build settings:
   - **Root directory:** `apps/frontend`
   - **Build command:** `npm run build`
     (`tsc --noEmit && vite build` — sudah terverifikasi lokal 4–5 dtk, 0 error)
   - **Output directory:** `dist`
4. **Environment variables (WAJIB — build-time):**

   | Variable | Nilai |
   |---|---|
   | `VITE_API_URL` | `https://api.<domain-demo>` |

   **WAJIB diisi.** Bila kosong, frontend default ke placeholder
   `https://api.<domain-demo>` dan **tidak bisa ngomong ke backend sama
   sekali**. `VITE_API_URL` adalah SATU-SATUNYA env yang boleh masuk bundle
   — jangan pernah pakai prefix `VITE_` untuk secret (mis. seed key).
5. Save → Deploy. Tunggu build hijau.
6. Custom domain: Pages → Custom domains → sambungkan **`app.<domain-demo>`**
   (same-site dengan `api.<domain-demo>` — satu domain, dua subdomain).
   Bila masih memakai domain default `*.pages.dev` sementara: itu
   **cross-site** terhadap `api.<domain>` — cookie `SameSite=Lax` tidak
   terkirim dan login gagal. Solusinya: pakai subdomain `app.` sendiri
   (D-03), bukan `SameSite=None`.

### 5c. Cadangan bila Pages gagal (D-05)

```bash
# Build lokal (sudah terbukti), lalu rsync dist/ ke VPS dan serve via Caddy.
bun run build:frontend
rsync -avz apps/frontend/dist/ <user>@<host-vps>:/var/www/superpnj/
# Tambahkan blok app.<domain-demo> di Caddyfile (file_root + try_files):
#   app.<domain-demo> {
#       root * /var/www/superpnj
#       try_files {path} /index.html
#       file_server
#   }
# Lalu: docker compose restart caddy
```

---

## 6. Verifikasi akhir — V-01–V-04 + smoke/endpoint test (~10 mnt)

Jalankan **dari VPS** (atau laptop — kecuali yang ditandai "dari luar"):

```bash
# V-01 — port Postgres/MinIO TIDAK terbuka ke publik
# Dari LUAR VPS (laptop/ponsel): harus connection refused / timeout
curl -m 3 http://<IP-VPS>:5432/ ; curl -m 3 http://<IP-VPS>:9000/
# Dari DALAM VPS: hanya 127.0.0.1
ss -ltn | grep -E ':5432|:9000'

# V-02 — port Postgres benar (5432) + backend konek di percobaan pertama
docker compose logs backend | grep -i "ready\|listening\|error" | head

# Smoke test keamanan (7 curl check — harapan: 401, 403, 429, error, 404, 409, 415)
BASE_URL=https://api.<domain-demo> DEMO_PASSWORD=<ISI-DI-VPS> bash scripts/smoke-test.sh
# Endpoint test lengkap (login, 4 modul 200, laporan 200, 403, seed-reset 404,
# bentrok 409, check-in 200 lalu duplikat 409)
BASE_URL=https://api.<domain-demo> bash scripts/endpoint-test.sh

# V-03 — pola proxy end-to-end (dari browser, di https://app.<domain-demo>)
#  1. Upload 1 file dari frontend → file sampai di MinIO (cek lewat backend).
#  2. Unduh file privat lewat endpoint backend (dengan auth) → berhasil.
#  3. Coba buka URL MinIO mentah dari browser → HARUS gagal.
#  4. Login akun demo → dashboard memuat data dari api.<domain-demo>;
#     DevTools: tidak ada error CORS, cookie session terkirim.
# V-04 — fallback backend mati
docker compose stop backend   # tunggu 1 menit
# Buka https://app.<domain-demo>/status → harus menunjukkan backend down.
docker compose start backend  # harus pulih < 1 menit (restart policy)
```

**Checklist verifikasi (D-03/D-04):**
- [ ] `https://app.<domain-demo>` menampilkan SPA, login akun demo berhasil.
- [ ] Dashboard memuat data dari `api.<domain-demo>` (bukan error CORS).
- [ ] Refresh langsung di `/peminjaman/123` dan `/jadwal` → halaman termuat
      (bukan 404 Pages — SPA fallback jalan).
- [ ] Upload file → MinIO via backend; URL MinIO mentah tidak bisa dibuka.
- [ ] QR check-in: buka `/attend`, masukkan kode manual → hadir tercatat,
      sertifikat bisa dibuat (hanya bila status `hadir`).
- [ ] `/status` bereaksi saat backend dimatikan, pulih saat dinyalakan.

---

## 7. Rollback cepat

```bash
# Backend bermasalah setelah deploy baru:
docker compose restart backend          # restart saja (paling sering cukup)
docker compose logs backend --tail 100  # baca error dulu sebelum panik

# Deploy baru ternyata rusak — kembali ke commit terakhir yang jalan:
git log --oneline | head -5
git checkout <commit-yang-jalan>         # atau: git revert <commit-rusak>
docker compose up -d --build

# Caddyfile rusak (Caddy tidak mau start):
cp Caddyfile.bak Caddyfile               # simpan backup SEBELUM edit: cp Caddyfile Caddyfile.bak
docker compose restart caddy

# Matikan semuanya (darurat):
docker compose down                      # HANYA mematikan backend + Caddy —
                                         # Postgres/MinIO shared TIDAK tersentuh
```

---

## 8. Troubleshooting singkat

| Gejala | Penyebab paling mungkin | Perintah / perbaikan |
|---|---|---|
| `docker compose up` gagal: port 3000/80/443 sudah dipakai | Service lain memakai port | `ss -tlnp \| grep -E ':3000\|:80\|:443'` → hentikan service yang bentrok |
| Backend tidak bisa konek DB: `connection refused` / salah port | Port Postgres bukan 5432, atau `DATABASE_URL` salah | `ss -tlnp \| grep 5432`; cek `.env`; jalankan V-02 |
| Backend OOM / VPS lemot, swap naik | RAM 2 GB penuh (kompetisi lain + kedua stack) | `free -m; docker stats --no-stream` → stop kompetisi lain selama final; jangan naikkan `mem_limit` backend di atas 256m tanpa ukur |
| Login 403 `Origin tidak diizinkan` / error CORS di DevTools | `APP_ORIGIN` ≠ domain frontend persis (termasuk `https://` dan tanpa trailing slash) | Samakan `APP_ORIGIN` + `FRONTEND_ORIGIN` dengan `https://app.<domain-demo>` di `.env`, lalu `docker compose restart backend` |
| Login berhasil tapi request API 401 terus | Cookie cross-site (frontend masih `*.pages.dev`) | Pindah ke subdomain `app.<domain-demo>` (same-site) — lihat §5b langkah 6 |
| Upload gagal / MinIO 403 | `MINIO_ACCESS_KEY`/`SECRET_KEY` salah, atau bucket `superpnj` belum ada | Cek kredensial MinIO VPS; buat bucket bila belum ada; `docker compose logs backend` |
| Seed-reset 404 | **By design** tanpa key, atau Caddy memblokir dari luar | Reset HANYA dari SSH VPS: `curl -X POST http://127.0.0.1:3000/api/v1/admin/seed/reset -H "X-Api-Key: <ISI-DI-VPS>"` |
| `caddy validate` gagal: `subject does not qualify` | `<domain-demo>` belum diganti domain persis | Ganti semua `<domain-demo>` di `Caddyfile` (Langkah 4) |
| Build Pages gagal: `Failed to resolve @superpnj/shared` | Workspace tidak ter-resolve dari `apps/frontend` saja | Root directory → repo root, Build command `bun run build:frontend`, Output `apps/frontend/dist`; bila Pages tidak menyediakan bun → pakai D-05 (§5c) |
| `vite build` di VPS lambat / OOM | Jangan build berat di VPS (RAM 2 GB) | Build di laptop / Cloudflare Pages saja; VPS hanya menjalankan hasil build |

---

## 9. Estimasi waktu

| Langkah | Estimasi |
|---|---|
| 0. Prasyarat + `check-vps.sh` | ~5 mnt |
| 1. Clone + `bun install` | ~5–10 mnt |
| 2. DB/role + grant + migrasi + seed | ~10 mnt |
| 3. `.env` | ~5 mnt |
| 4. `docker compose up` + Caddy/TLS | ~10 mnt |
| 5. DNS + Cloudflare Pages | ~10–15 mnt (+ propagasi DNS 5–15 mnt) |
| 6. Verifikasi V-01–V-04 + smoke/endpoint | ~10 mnt |
| **Total** | **~45–75 mnt** |

---

## 10. Setelah deploy jalan — jangan lupa

- [ ] Link demo (`https://app.<domain-demo>`) dicatat untuk submission portal.
- [ ] Repo SPNJ: juri butuh akses (repo private — beri akses collaborator,
      atau jadikan publik saat submit; Juknis minta repo publik **atau**
      akses untuk komite/juri).
- [ ] Password demo diganti dari default sebelum final.
- [ ] `ALLOW_SEED_RESET` kembali `0` setelah seed demo selesai.
- [ ] Token/secret apa pun yang sempat tertulis di terminal history dibersihkan
      (`history -c` bila perlu) — secret hanya hidup di `.env` VPS.
