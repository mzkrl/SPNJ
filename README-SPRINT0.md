# README-SPRINT0 — SuperPNJ Sprint 0 (persiapan eksekusi)

**Status: SCAFFOLD LOKAL SIAP — 25 Nov 2026 ~19.30 WIB.**
Dibuat lokal di `workspace/hackathon-csfest-2026/sprint0/` (bukan di VPS).
**Bukan deploy.** Semua yang butuh VPS dicatat di §4.

> **CATATAN 25 Nov ~19.32 WIB (subagent scaffold):** hasil verifikasi di §3.4
> (test 14/14, typecheck 0 error, build 0 error, boot + curl OK) adalah
> snapshot saat scaffold ini selesai, SEBELUM ada proses lain yang menulis
> ke `sprint0/` secara paralel (file modul/route/test tambahan + rewrite
> `errors.ts`/`env.ts`/`health.ts` mulai ~19.30 WIB — bukan dari subagent
> ini). Bila `bun run test`/`typecheck` sekarang gagal, penyebabnya hampir
> pasti file-file paralel itu (yang sedang dikerjakan), BUKAN scaffold ini.
> Jangan commit/push sebelum kedua alur kerja diselaraskan (lihat laporan
> ke parent). Commit lokal pertama sengaja DIBATALKAN (repo `.git` sudah
> di-init, belum ada commit) karena snapshot-nya tercampur file paralel.

Dasar: `panduan-implementasi-teknis.md` v1.2 (keputusan D-1–D-12),
`tech-stack-v2-diskusi.md` v2.4, `database-schema.sql` (29 tabel),
`openapi-integrasi.md` (71 endpoint), `security.md`, `observabilitas-telemetri.md`.
Skill SWE yang dipakai (dari `~/workspace/custom-skills/`, sudah di-vetting
markdown-only): senior-architect, senior-backend, backend-development,
api-design-wpank, databases-claudekit, database-designer, senior-devops,
devops-claudekit, docker-wpank, ci-cd-pipeline-generator, senior-frontend,
frontend-development. **Catatan jujur:** tidak ada satu pun skill itu yang
menyebut ElysiaJS 2 / Bun — mereka memandu POLA umum; untuk hal spesifik
Elysia 2 yang menang tetap panduan v1.2 + hasil spike test.

---

## 1. Yang sudah dibuat (file lengkap, bukan kerangka kosong)

```
sprint0/
├── package.json            # workspaces apps/*, packages/* + semua script root
├── bun.lock                # lockfile teks Bun 1.4.4 (BUKAN bun.lockb — lihat §3.2)
├── .env.example            # SEMUA variabel, TANPA nilai asli
├── .gitignore              # .env, node_modules, dist (bun.lock DI-COMMIT)
├── docker-compose.yml      # HANYA backend + Caddy (Postgres/MinIO TIDAK masuk)
├── Caddyfile               # :443 -> backend :3000 + TLS; blokir /admin/seed/* dari luar
├── Dockerfile.backend      # multi-stage + non-root user (docker-wpank)
├── .dockerignore
├── README.md               # cara install/jalanin
├── CONTRIBUTING.md         # aturan L1–L6 + contoh route emas + jebakan rc.4
├── .github/workflows/ci.yml # typecheck + boundaries + build + audit + secret scan
├── apps/backend/
│   ├── package.json        # elysia@2.0.0-rc.4 exact + plugin @elysia/* @rc (lihat §3.1)
│   ├── src/
│   │   ├── index.ts        # entry — hanya .listen (definisi app di app.ts)
│   │   ├── app.ts          # definisi app Elysia (tanpa .listen — untuk app.handle test)
│   │   ├── env.ts          # validasi env fail-fast
│   │   ├── errors.ts       # AppError + bentuk error tunggal OpenAPI §1.4
│   │   ├── app.test.ts     # 5 test route emas via app.handle
│   │   ├── core/
│   │   │   ├── db.ts       # pool Postgres LAZY, maks. 5 (Drizzle + postgres.js)
│   │   │   ├── logger.ts   # log JSON Lines + ring buffer 50 error
│   │   │   ├── auth.ts     # derive + macro `can`, cookie __Host-sid, bcrypt cost 10
│   │   │   ├── audit.ts    # SATU-SATUNYA yang INSERT audit_log (dalam transaksi)
│   │   │   ├── upload.ts   # magic bytes manual + Bun S3Client + stream privat
│   │   │   ├── rate-limit.ts # login 5x/15 mnt via Postgres + advisory lock (sql.reserve)
│   │   │   ├── health.ts   # /health, /health/ready, /status (X-Status-Key), metrics
│   │   │   ├── reservations.ts # SATU kontrak cek bentrok (room_reservations + EXCLUDE)
│   │   │   ├── seed.ts     # POST /admin/seed/reset — SEC-09 (404, tanpa schema)
│   │   │   └── upload.test.ts # 6 test unit magic bytes
│   │   └── modules/{academic,facility,complaint,organization,event}/index.ts
│   │       # stub plugin per modul (route diisi Sprint 1 setelah spike lolos)
│   └── test/spike/         # (kosong — hasil spike E-01–E-08 dicatat di sini)
├── apps/frontend/
│   ├── package.json        # React + Vite + Tailwind v4 + shadcn deps + Eden @rc
│   ├── vite.config.ts      # alias @/ -> src/
│   ├── src/
│   │   ├── main.tsx, App.tsx, index.css (token desain #1D4ED8, Inter)
│   │   ├── api/client.ts   # SATU wrapper (Eden utama / fetch cadangan, bentuk sama)
│   │   ├── api/client.test.ts # 3 test unit ApiError
│   │   ├── lib/auth.tsx    # AuthProvider + switch-role + BroadcastChannel
│   │   ├── routes/Health.tsx # layar sementara (FE<->BE check)
│   │   └── components/ui/button.tsx # shadcn/ui Button (Radix Slot + cva)
│   └── .env.example        # hanya VITE_API_URL
├── packages/shared/src/    # enums.ts + error-codes.ts + index.ts (barrel)
├── db/
│   ├── database-schema.sql # SALINAN file kanonik (679 baris — JANGAN ubah aslinya)
│   ├── migrations/002-reservations-sessions.sql      # UP (lihat §2)
│   ├── migrations/002-reservations-sessions.down.sql # DOWN (rollback)
│   └── seed.sql            # data demo minimal (password PLACEHOLDER — lihat §2)
└── scripts/
    ├── check-vps.sh        # cek VPS (hanya baca): RAM/swap, Bun, Docker, port
    ├── spike-test.sh       # gates spike E-01–E-08 (45 mnt)
    ├── spike-exclude.ts    # Gate 2: 2 booking paralel -> 1 ok + 1 23P01
    ├── spike-minio.ts      # Gate 4: upload 1 MB -> MinIO + presigned GET
    ├── smoke-test.sh       # 7 curl check keamanan
    ├── check-boundaries.ts # penegakan L1–L6 (grep statis)
    ├── migrate.sh          # skema + 002 + seed (role superpnj_owner)
    └── hash-demo-passwords.ts # buat hash bcrypt cost 10 untuk akun demo
```

---

## 2. Keputusan yang didokumentasikan di scaffold (dengan alasan)

- **Elysia 2 rc.4, pin exact** + Bun ≥ 1.4.4 (syarat `elysia-rate-limit@^5.1.2`).
- **Hook prefix `on*`** (D-1) — `.onRequest/.onBeforeHandle/.onError`;
  `.setup/.cleanup` dihapus; `.resolve` → `.derive`.
- **Urutan route `(path, hook, handler)`** — rc.4 MENOLAK urutan lama saat
  runtime (`[Elysia] .get(..., handler, hook) is a legacy order`) — terbukti
  saat `bun test` pertama (health.ts sempat salah urutan, diperbaiki).
- **Cookie session `__Host-sid`** (D-2) + `active_role` di `sessions` +
  `POST /auth/switch-role`; CSRF via cek header `Origin`.
- **bcrypt cost 10** (P0-01 — DIUBAH dari cost 12, Claude + Gemini).
- **Seed reset 404** tanpa body/headers schema, `detail: { hide: true }`,
  Caddy blokir dari luar (SEC-09).
  - Perbedaan 404 Caddy vs backend (dicatat rekonsiliasi 25 Nov 2026,
    Keputusan 11): Caddy mengembalikan **404 KOSONG** (tanpa body) untuk
    `/api/v1/admin/seed*` dari luar localhost — itu lapis luar
    defense-in-depth; backend sendiri tetap menegakkan **404 JSON**
    (envelope OpenAPI §1.4 + `request_id`) bila key salah/tidak ada. Jangan
    andalkan satu lapis saja, dan jangan heran bila `curl` dari luar
    mendapat body kosong sementara `curl` dari localhost mendapat JSON.
- **Satu tabel `room_reservations`** + SATU EXCLUDE (D-5); 3 FK nullable +
  `CHECK (num_nonnulls(...) = 1)`; `class_sessions` materialisasi pertemuan.
- **Sessions minimal** (D-9): tambah `created_at` + `ip` + `device` saja;
  tanpa kolom JSON `data`, tanpa `refresh_token_hash`.
- **Sentry TIDAK DIPASANG** (D-11); observabilitas = log JSON + ring buffer
  50 error + `/status` + Discord webhook ≥500 (dedup 60 dtk).
- **QR hybrid 3 lapis** (D-12): `qrcode` generate + kamera bawaan HP utama +
  `qr-scanner` sekunder (LEBIH BAIK dari `html5-qrcode` — tidak dirawat) +
  kode manual 6 karakter wajib terlihat.
- **Drizzle + postgres.js, pool maks. 5** (D-8); Prisma ditolak (OOM
  `prisma generate`); raw SQL hanya untuk EXCLUDE/trigger/advisory lock.
- **Eden Treaty maks. 10 menit** di spike (D-6); fallback fetch +
  `openapi-typescript`/`openapi-fetch` lewat SATU wrapper `api/client.ts`.
- **Penamaan kanonik menang atas jawaban AI:** skema memakai tabel
  `pengguna_peran` + `role_enum` — BUKAN `user_roles` (nama di jawaban
  Claude/Gemini). Kode scaffold memakai nama kanonik.
- **Konflik skill vs panduan (panduan menang):** backend-development skill
  merekomendasikan Argon2id + Redis — DITOLAK (panduan D-3/D-8: bcrypt
  cost 10, tanpa Redis, VPS 2 GB). frontend-development skill berorientasi
  MUI/TanStack — yang dipakai hanya pola umumnya (alias `@/`, lazy load,
  Suspense, loading/error state); UI tetap shadcn/ui + Tailwind.

---

## 3. Temuan verifikasi (hasil `bun install` + `bun test` + boot lokal)

### 3.1 Koreksi versi plugin — versi dari Claude (rc.3) TIDAK ADA di registry
`bun install` pertama GAGAL karena 4 specifier tidak ada. Dicek langsung ke
registry (`bun pm view`, 25 Nov 2026 ~19.25 WIB):

| Paket | Yang ditulis Claude/panduan v1.2 | Yang ADA di registry | Yang dipakai scaffold |
|---|---|---|---|
| `@elysia/jwt` | `2.0.0-rc.3` | hanya `2.0.0-rc.0` (rc tag) | `2.0.0-rc.0` |
| `@elysia/openapi` | `2.0.0-rc.3` | hanya `2.0.0-rc.1` (rc tag) | `2.0.0-rc.1` |
| `@elysia/eden` | `@rc` (dianggap rc.4) | hanya `2.0.0-rc.1` (rc tag) | `2.0.0-rc.1` |
| `openapi-fetch` | `0.14.2` | tidak ada; latest `0.17.0` | `0.17.0` |
| `elysia` | `2.0.0-rc.4` | ADA (rc.4 ✓); rc tag kini `rc.5` | `2.0.0-rc.4` (keputusan tetap) |
| `elysia-rate-limit` | `^5.1.2` | ADA (`5.1.2` latest) ✓ | `^5.1.2` |

**Tindakan lanjut untuk parent:** panduan v1.2 §2l D-7 + §7 Q-T2 menulis
`@elysia/openapi@2.0.0-rc.3` / `@elysia/jwt@2.0.0-rc.3` — perlu koreksi ke
versi di atas (v1.3). Juga: `elysia@2.0.0-rc.5` sudah terbit — keputusan
tetap rc.4 (sesuai keputusan tim), JANGAN upgrade diam-diam di tengah sprint.

### 3.2 `bun.lock`, bukan `bun.lockb`
Bun 1.4.4 menulis lockfile teks **`bun.lock`** (68.972 byte), bukan biner
`bun.lockb`. Dockerfile + `.gitignore` + README sudah diperbaiki ke `bun.lock`.
**Tindakan lanjut:** panduan yang menulis `bun.lockb` perlu koreksi ke `bun.lock`.

### 3.3 Temuan runtime Elysia 2 rc.4 (terbukti lewat `bun test`, bukan teori)
1. **Urutan route lama ditolak saat runtime** — `.get(path, handler, hook)`
   melempar `[Elysia] ... is a legacy order, use (path, hook, handler) instead`.
   Route `/status` sempat salah urutan — diperbaiki ke `(path, hook, handler)`.
2. **`code` TIDAK ADA di konteks `onError` rc.4** — typecheck TS2339 bila
   dipakai; probe runtime: `code` = `undefined` untuk route tak dikenal.
   Error-nya `NotFound` dengan properti `.status = 404`. `onError` di `app.ts`
   kini membaca `.status` dari error dulu, lalu `error.name`.
3. **Boot lokal terbukti:** server jalan di port uji, `GET /api/v1/health`
   → 200 `{"ok":true}`, route tak dikenal → 404 bentuk OpenAPI §1.4 dengan
   `request_id` yang sama di header `x-request-id`, seed reset tanpa key → 404,
   `GET /openapi/json` → 200.

### 3.4 Bukti eksekusi (dijalankan lokal, 25 Nov 2026 ~19.30 WIB)
- `bun install` → 190 paket, `bun.lock` terbentuk. Bun 1.4.4 (memenuhi ≥1.4.4).
- `bun run test` → **14 pass, 0 fail** (backend 11 + frontend 3).
- `bun run typecheck` → backend 0 error, frontend 0 error.
- `bun run build` → backend + frontend 0 error (Vite: 45 modul, 6,88 dtk).
- `bun run check:boundaries` → LOLOS (tidak ada pelanggaran L1–L6).
- Boot + curl (port 3101, env dummy): health 200, 404-shape benar, seed 404,
  openapi/json 200 — lihat §3.3.

---

## 4. Yang BELUM bisa dilakukan tanpa akses VPS

- `bash scripts/check-vps.sh` — ukur RAM/swap, `bun --version`, `docker stats`,
  cek Postgres/MinIO jalan, cek port 5432/9000 hanya localhost.
- `bash scripts/spike-test.sh` — gates E-01–E-08 (90 menit, go/no-go).
  Termasuk verifikasi S-1–S-8: `@elysia/cors@rc` vs hand-roll CORS,
  `detail: { hide: true }`, Eden 10 menit, rate-limit 5.1.2 + generator
  `CF-Connecting-IP`, bcrypt cost 10 <300 ms + 5 login paralel, presigned GET
  MinIO, EXCLUDE paralel, gotcha rc.4 (#2051, #2037).
- `bash scripts/migrate.sh` — buat database `superpnj` + user `superpnj_owner`
  (migrasi) + `superpnj_app` (runtime) + bucket `superpnj`, jalankan skema +
  migrasi 002 + seed. **Perlu:** role owner TIDAK ada di `.env` runtime.
- `bash scripts/smoke-test.sh` — 7 curl check (check 2/6/7 butuh modul
  Sprint 1; check 1 butuh route modul ber-guard — stub `_stub` belum ber-guard).
  - Check 4 (UPDATE audit_log) menguji **HANYA REVOKE**, bukan trigger:
    `UPDATE ... SET aksi='x' WHERE false` tidak menyentuh baris, jadi
    trigger immutable tidak pernah menyala; penolakan harus datang dari
    `REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM superpnj_app` di
    level statement. REVOKE itu saat ini BELUM ADA di skema (celah yang
    dicatat `apps/backend/src/core/audit.ts` butir (c) — pemilik skema,
    Sprint 1), jadi check 4 diharapkan GAGAL sampai REVOKE ditambahkan;
    sampai saat itu trigger adalah satu-satunya lapis pertahanan audit_log.
- Deploy: `docker compose up` (backend + Caddy) + Cloudflare Pages
  (frontend, `VITE_API_URL` build-time) + DNS `app.`/`api.`.
- Ganti password demo: `bun scripts/hash-demo-passwords.ts` lalu UPDATE
  `users.password_hash` (seed.sql masih PLACEHOLDER).

## 5. Yang dibutuhkan dari Lead

1. **IP/host VPS + akses SSH** (atau cara masuk lain) — tanpa ini, semua §4
   tidak bisa jalan.
2. **Nama repo GitHub** — PAT GitHub diberikan Lead di akhir (via Secure Vault,
   bukan chat) untuk push; commit lokal dulu, push di akhir.
3. **Domain demo persisnya** — ganti `<domain-demo>` di `.env.example`,
   `Caddyfile`, `README.md`, `apps/frontend/.env.example`.
4. **Hasil TM 25 Nov 19.30** — track resmi = hero module (paste lembar
   `tm-25-nov-notes.md` yang sudah diisi).

## 6. Daftar script (semua merujuk file yang BENAR-BENAR ADA)

```
# root (bun run <nama>)
build / build:backend / build:frontend
check-vps            -> bash scripts/check-vps.sh
check:boundaries     -> bun scripts/check-boundaries.ts
dev:backend          -> bun --filter backend dev
dev:frontend         -> bun --filter frontend dev
migrate / seed       -> bash scripts/migrate.sh
smoke                -> bash scripts/smoke-test.sh
spike                -> bash scripts/spike-test.sh
test                 -> bun test ./apps/backend ./apps/frontend (env dummy)
typecheck            -> backend + frontend tsc --noEmit

# apps/backend
build / dev / start / test / typecheck
# apps/frontend
build / dev / preview / test / typecheck
# packages/shared — tanpa script (hanya tipe/enum)
```

### Bun test — cara menjalankan
```bash
bun run test              # root: backend + frontend (14 test)
bun --filter backend test # backend saja (11 test)
bun --filter frontend test# frontend saja (3 test)
```
Test colocated (`*.test.ts` di samping file yang diuji). Bun test bawaan Bun —
JANGAN Jest/Vitest/Mocha. Test backend memakai `app.handle()` (tanpa buka
port); env dummy diisi script `test` (tanpa itu, `env.ts` fail-fast).

---

## 7. Tiga risiko terbesar di scaffold ini

1. **Versi plugin `@elysia/*` bergerak di bawah kaki kita.** Bukti: rc.3
   yang ditulis Claude ternyata tidak pernah terbit; `elysia` rc.5 sudah ada
   padahal keputusan tim rc.4. Risiko: di VPS, `bun install` memakai `@rc`
   bisa menarik versi berbeda dari yang diuji lokal. Mitigasi: `bun.lock`
   DI-COMMIT dan install pakai `--frozen-lockfile` (sudah di CI + Dockerfile);
   JANGAN `bun update` selama sprint; verifikasi S-1–S-4 di spike test.
2. **Perilaku rc.4 yang hanya ketahuan saat runtime.** Bukti: urutan route
   lama + `code` di `onError` (keduanya TIDAK ketahuan dari membaca docs —
   ketahuan dari `bun test`). Risiko: masih ada perilaku rc.4 lain yang belum
   ketahuan (macro `can`, `guard` override, Eden). Mitigasi: spike test
   E-01–E-08 adalah gerbang go/no-go (90 menit); bila gagal → Plan B
   (Elysia 1.4.32) sebelum menulis modul; tenggat fallback Kamis 26 Nov 12.00 WIB.
3. **Akses VPS + domain belum ada di tangan tim.** Tanpa SSH + domain,
   semua §4 tidak bisa jalan dan Sprint 0 macet di persiapan lokal.
   Mitigasi: minta ke Lead SEBELUM TM selesai (lihat §5); fallback: lanjutkan
   modul yang tidak butuh VPS (frontend + logika murni) sambil menunggu akses.
