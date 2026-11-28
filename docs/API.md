# SuperPNJ API — Dokumentasi Lengkap

> **Status dokumen:** 28 Nov 2026, ~08.55 WIB — ditulis dari spesifikasi OpenAPI live + kode backend.
> **API live:** `https://api.ajsb.tech` — spesifikasi mesin: `https://api.ajsb.tech/openapi/json`
> **Versi yang didokumentasikan:** v1 REST — **126 path, 153 operasi** (terverifikasi live 28 Nov 2026 ~20.46 WIB — hitung ulang dari `/openapi/json` live + kode: alias `/api/v1/academic/*` disembunyikan dari spec, 11 operasi; +2 endpoint baru `GET /api/v1/academic/kelas`, `GET /api/v1/akademia/nilai`) — ditambah **GraphQL API v2 (§13): 69 query + 57 mutasi** di `POST /api/v2/graphql` (di-merge ke master HEAD `e5d84b0`, 28 Nov 2026; sudah di-deploy ke VPS — live `a934293`, terverifikasi 28 Nov 2026 ~13.22 WIB).
> Dokumen ini adalah panduan cara memakai API. Spesifikasi formal (skema JSON per endpoint) tetap ada di `/openapi/json`.
> Dokumen strategi integrasi (adapter sistem lama, webhook, Strangler Fig) ada di `openapi-integrasi.md` di paket rumusan.

---

## Daftar isi

- [1. Sekilas — apa itu SuperPNJ API](#1-sekilas--apa-itu-superpnj-api)
- [2. Mulai dalam 5 menit (Quickstart)](#2-mulai-dalam-5-menit-quickstart)
- [3. Autentikasi](#3-autentikasi)
  - [3.1 Sesi cookie (untuk manusia — browser & aplikasi)](#31-sesi-cookie-untuk-manusia--browser--aplikasi)
  - [3.2 Kunci API per-user (untuk program, automatisasi & MCP)](#32-kunci-api-per-user-untuk-program-automatisasi--mcp)
  - [3.3 Peran (role) — apa yang boleh dilakukan siapa](#33-peran-role--apa-yang-boleh-dilakukan-siapa)
- [4. Konvensi umum](#4-konvensi-umum)
- [5. Error — daftar kode & artinya](#5-error--daftar-kode--artinya)
- [6. Rate limit](#6-rate-limit)
- [7. Referensi endpoint](#7-referensi-endpoint)
  - [7.1 Core — Auth, Dashboard, Kalender, Pencarian, Notifikasi](#71-core--auth-dashboard-kalender-pencarian-notifikasi)
  - [7.2 Modul A — Akademik](#72-modul-a--akademik)
  - [7.3 Modul B — Fasilitas & Peminjaman](#73-modul-b--fasilitas--peminjaman)
  - [7.4 Modul C — Pengaduan](#74-modul-c--pengaduan)
  - [7.5 Modul D — Organisasi & Proker](#75-modul-d--organisasi--proker)
  - [7.6 Modul E — Event, Presensi & Sertifikat](#76-modul-e--event-presensi--sertifikat)
  - [7.7 Modul F — Perpustakaan](#77-modul-f--perpustakaan)
  - [7.8 Modul G — Academia (Presensi, Nilai, EDOM, Wisuda)](#78-modul-g--academia-presensi-nilai-edom-wisuda)
  - [7.9 Modul H — Repository](#79-modul-h--repository)
  - [7.10 Modul I — E-Learning](#710-modul-i--e-learning)
  - [7.11 Endpoint publik (tanpa login)](#711-endpoint-publik-tanpa-login)
  - [7.12 Admin — audit log, status, metrik](#712-admin--audit-log-status-metrik)
- [8. Modul yang sudah live sejak 28 Nov 2026 (dulu 'segera hadir')](#8-modul-yang-sudah-live-sejak-28-nov-2026-dulu-segera-hadir)
- [9. Automatisasi & MCP — memakai API dari program](#9-automatisasi--mcp--memakai-api-dari-program)
- [10. Generate client / SDK dari spesifikasi OpenAPI](#10-generate-client--sdk-dari-spesifikasi-openapi)
- [11. Changelog](#11-changelog)
- [12. Yang belum bisa diverifikasi di dokumen ini](#12-yang-belum-bisa-diverifikasi-di-dokumen-ini)
- [13. GraphQL API v2](#13-graphql-api-v2)

---

## 1. Sekilas — apa itu SuperPNJ API

SuperPNJ adalah satu portal untuk semua urusan kampus Politeknik Negeri Jakarta (PNJ): akademik, fasilitas, pengaduan, organisasi mahasiswa, event, perpustakaan, academia (presensi/nilai/wisuda), repository karya ilmiah, dan e-learning. API ini adalah **satu-satunya pintu masuk** ke semua itu — frontend web, modul lain, dan sistem luar semuanya berbicara lewat API ini, bukan langsung ke database.

- **Base URL:** `https://api.ajsb.tech`
- **Versi:** semua path diawali `/api/v1/`. Versi baru akan hidup berdampingan di `/api/v2/` — v1 tidak dimatikan mendadak.
- **Gaya:** REST, resource memakai kata benda jamak (`/fasilitas`, `/peminjaman`, `/laporan`, `/events`), field memakai `snake_case` (`jam_mulai`, `fasilitas_id`).
- **Bahasa:** pesan error dan enum memakai Bahasa Indonesia.
- **Waktu:** semua field waktu memakai ISO 8601 UTC (`2026-11-28T06:00:00Z`). Tanggal saja memakai `YYYY-MM-DD`; jam saja memakai `HH:mm` (WIB).
- **Rencana v2:** GraphQL di `/api/v2/graphql` (pasca-final). REST v1 tetap jalan. Kunci API per-user (§3.2) berlaku sama di v2 — otentikasi Bearer tidak peduli endpoint-nya REST atau GraphQL.

### Akun demo (untuk mencoba)

Semua 8 akun demo memakai password yang sama: **`Demo1234!`**

| Akun | Email | Peran |
|---|---|---|
| Demo Mahasiswa | `mahasiswa@demo.pnj.ac.id` | mahasiswa |
| Demo Dosen | `dosen@demo.pnj.ac.id` | dosen |
| Demo Admin Jurusan | `adminjurusan@demo.pnj.ac.id` | admin_jurusan |
| Demo Pengelola Fasilitas | `fasilitas@demo.pnj.ac.id` | pengelola_fasilitas |
| Demo Pengurus Ormawa | `ormawa@demo.pnj.ac.id` | pengurus_ormawa |
| Demo Panitia Event | `panitia@demo.pnj.ac.id` | panitia_event |
| Demo Admin (super admin) | `admin@demo.pnj.ac.id` | super_admin |
| Demo Petugas (admin jurusan) | `petugas@demo.pnj.ac.id` | admin_jurusan |

> Akun demo hanya untuk mencoba dan demo. Jangan pakai akun demo untuk data sungguhan.

---

## 2. Mulai dalam 5 menit (Quickstart)

Semua contoh memakai `curl`. Ganti `mahasiswa@demo.pnj.ac.id` dengan email Anda bila sudah punya akun sendiri.

**Langkah 1 — Login.** Simpan cookie sesi ke file (`-c cookies.txt`):

```bash
curl -s -c cookies.txt -X POST https://api.ajsb.tech/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"mahasiswa@demo.pnj.ac.id","password":"Demo1234!"}'
```

Respons (200):

```json
{
  "user": { "id": "22222222-2222-4222-8222-222222222222", "nama": "Demo Mahasiswa", "email": "mahasiswa@demo.pnj.ac.id" },
  "role_aktif": "mahasiswa",
  "roles": ["mahasiswa"]
}
```

Cookie `__Host-sid` tersimpan di `cookies.txt`. Kirim cookie itu di setiap request berikutnya (`-b cookies.txt`).

**Langkah 2 — Kenali diri Anda:**

```bash
curl -s -b cookies.txt https://api.ajsb.tech/api/v1/auth/me
```

```json
{"data":{"id":"22222222-2222-4222-8222-222222222222","nama":"Demo Mahasiswa","email":"mahasiswa@demo.pnj.ac.id","role_aktif":"mahasiswa","peran_dimiliki":["mahasiswa"],"profil":null}}
```

**Langkah 3 — Lihat dashboard hari ini:**

```bash
curl -s -b cookies.txt https://api.ajsb.tech/api/v1/dashboard
```

```json
{"data":{"tanggal":"2026-11-28","kuliah_hari_ini":[],"tugas_mendesak":[],"pengumuman_terbaru":[],"pengajuan_saya":[{"id":"15151515-1515-4151-8151-151515151515","fasilitas":"Aula Utama","tanggal":"2026-11-28","jam_mulai":"13:00","jam_selesai":"15:00","status":"disetujui","created_at":"2026-11-26T14:24:10.457Z"}],"event_minggu_ini":[{"id":"20202020-2020-4202-8202-020202020202","judul":"Workshop Public Speaking","tanggal":"2026-11-28","jam_mulai":"16:00","jam_selesai":"18:00","kuota":50,"status":"publikasi"}],"notifikasi_terbaru":[{"id":"1954ebe8-fa67-42a8-a220-6c3ac2354f4d","judul":"Buku dikembalikan: Basis Data Relasional","isi":"Buku dikembalikan: Basis Data Relasional — terima kasih."}]}}
```

**Langkah 4 — Cari buku di perpustakaan:**

```bash
curl -s -b cookies.txt "https://api.ajsb.tech/api/v1/perpustakaan/buku?kategori=teknik_informatika&page=1&per_page=5"
```

```json
{"data":[{"id":"b1000000-0000-4000-8000-000000000002","isbn":null,"judul":"Basis Data Relasional","penulis":"Siti Rahma","penerbit":null,"tahun_terbit":2022,"kategori":"teknik_informatika","jumlah_total":4,"jumlah_tersedia":4,"rak":"Rak A-2","deskripsi":null,"created_at":"2026-11-26T15:09:22.351Z"}],"meta":{"page":1,"per_page":5,"total":8,"total_pages":2}}
```

**Langkah 5 — Buat sesuatu (contoh: buat laporan pengaduan):**

```bash
curl -s -b cookies.txt -X POST https://api.ajsb.tech/api/v1/laporan/ \
  -H 'Content-Type: application/json' \
  -d '{"kategori":"kebersihan","lokasi":"Gedung A lantai 2","deskripsi":"Tempat sampah penuh sejak kemarin."}'
```

Respons `201` berisi laporan yang baru dibuat dalam amplop `data` (lihat §4).

**Langkah 6 — Logout (bila selesai):**

```bash
curl -s -b cookies.txt -X POST https://api.ajsb.tech/api/v1/auth/logout
# {"ok":true}
```

---

## 3. Autentikasi

Ada **dua cara** masuk ke API. Keduanya memakai **peran aktif yang sama** — apa yang boleh Anda lakukan ditentukan oleh peran, bukan oleh cara Anda login (§3.3).

| Cara | Untuk siapa | Cara pakai | Cocok untuk |
|---|---|---|---|
| Sesi cookie `__Host-sid` | Manusia (browser, aplikasi HP) | Login → cookie otomatis | Web, aplikasi |
| Kunci API `spnj_…` | Program, script, automatisasi, MCP | Header `Authorization: Bearer spnj_…` | Script, bot, integrasi server-ke-server |

Yang **tidak** ada: login dengan token di URL, API key lewat query string, atau kredensial di header `X-Api-Key` untuk endpoint biasa. (`X-Api-Key` hanya dipakai satu endpoint internal — reset seed demo — dan bukan bagian dari API publik ini.)

### 3.1 Sesi cookie (untuk manusia — browser & aplikasi)

**Login** — `POST /api/v1/auth/login`

```bash
curl -s -c cookies.txt -X POST https://api.ajsb.tech/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"mahasiswa@demo.pnj.ac.id","password":"Demo1234!"}'
```

- Body (JSON, wajib): `email` (maks 254 karakter), `password` (1–128 karakter).
- Sukses (200): `{ "user": { "id", "nama", "email" }, "role_aktif": "mahasiswa", "roles": ["mahasiswa"] }` + cookie `__Host-sid` di header `Set-Cookie`.
- Gagal: email/password salah → `401 UNAUTHORIZED`. Body tidak valid → `400 VALIDATION_ERROR` (Elysia memvalidasi body **sebelum** memeriksa login — jadi POST tanpa login + body salah menghasilkan 422/400, bukan 401; itu perilaku yang diketahui, bukan bug).
- Cookie: `HttpOnly` (JavaScript tidak bisa membacanya — ini sengaja, supaya tidak bisa dicuri lewat XSS), `Secure` (hanya lewat HTTPS), `SameSite=Lax`, dan hanya berlaku untuk host `api.ajsb.tech` (tanpa atribut `Domain`). Simpan cookie-nya (mis. `-c cookies.txt` di curl, atau cookie jar di HTTP client Anda) dan kirim lagi di setiap request.

**Siapa saya** — `GET /api/v1/auth/me` (butuh login)

Mengembalikan `{ "data": { "id", "nama", "email", "role_aktif", "peran_dimiliki": [...], "profil": null } }`. Peran yang Anda miliki bisa lebih dari satu (mis. dosen yang juga pengurus ormawa); `role_aktif` adalah peran yang sedang dipakai — dan peran itulah yang menentukan apa yang boleh Anda lakukan.

**Ganti peran aktif** — `POST /api/v1/auth/switch-role` (butuh login)

```bash
curl -s -b cookies.txt -X POST https://api.ajsb.tech/api/v1/auth/switch-role \
  -H 'Content-Type: application/json' \
  -d '{"role":"pengurus_ormawa"}'
```

- Body: `role` — salah satu dari 7 peran di §3.3.
- Hanya bisa pindah ke peran yang **Anda miliki**. Pindah ke peran yang tidak dimiliki → `403 FORBIDDEN`.
- Pergantian peran dicatat di audit log. Setelah pindah, `/auth/me` ikut berubah — dan semua request berikutnya memakai peran baru itu.
- Catatan: kunci API (§3.2) **tidak** bisa dipakai untuk ganti peran. Ganti peran hanya lewat sesi cookie.

**Logout** — `POST /api/v1/auth/logout` (butuh login)

Menghapus sesi di server. Respons: `{"ok":true}`. Setelah logout, cookie lama menghasilkan `401 UNAUTHORIZED`.

### 3.2 Kunci API per-user (untuk program, automatisasi & MCP)

> **Status: LIVE — 28 Nov 2026.** Modul kunci API sudah live dan endpoint-nya muncul di `/openapi/json` (126 path / 153 operasi, terverifikasi ~20.46 WIB): `GET /api/v1/api-keys`, `POST /api/v1/api-keys`, `DELETE /api/v1/api-keys/:id`. Bagian ini mendokumentasikan perilaku live yang sudah diverifikasi.

**Apa itu kunci API?** Kunci API adalah kata sandi khusus untuk program — supaya script, bot, atau server MCP Anda bisa memanggil API SuperPNJ tanpa login lewat browser. Satu user boleh punya beberapa kunci (mis. satu untuk bot pengingat tugas, satu untuk server MCP), masing-masing bisa dicabut sendiri-sendiri.

**Cara membuat kunci** (sudah live): buka aplikasi web → Profil → Kunci API → "Buat kunci baru" → beri nama (mis. `bot-pengingat-tugas`) → kunci lengkap tampil **sekali saja** di layar. **Salin dan simpan saat itu juga** — setelah Anda menutup halaman itu, kunci lengkap tidak bisa dilihat lagi (server hanya menyimpan hash-nya, bukan kunci aslinya).

**Cara memakai kunci:**

```bash
curl -s https://api.ajsb.tech/api/v1/dashboard \
  -H 'Authorization: Bearer spnj_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
```

- Format kunci: `spnj_` + 43 karakter acak (base64url, dari 32 byte acak). Total 48 karakter.
- Kunci dikirim sebagai header `Authorization: Bearer spnj_…` — sama seperti token pada umumnya.
- **Peran yang berlaku sama dengan sesi web.** Kunci tidak menyimpan peran sendiri: setiap request, server memakai `role_aktif` Anda **saat itu** (yang tersimpan di akun Anda), dan semua penjaga peran (RBAC) berlaku persis sama seperti bila Anda login lewat browser. Jadi kunci milik mahasiswa tidak bisa membuka endpoint dosen, dan sebaliknya. Kunci **tidak bisa dipakai untuk ganti peran** (`POST /auth/switch-role` hanya lewat sesi cookie) — jadi tidak ada jalur menaikkan hak lewat kunci.
- **Yang tidak bisa dilakukan kunci:** membuat kunci baru (pembuatan/pencabutan kunci hanya lewat sesi cookie — kunci yang sudah ada tidak bisa melahirkan kunci lain), dan memakai endpoint reset seed demo (itu memakai kunci khusus yang berbeda dan bukan bagian API ini).

**Mengelola kunci** (semua lewat sesi cookie — bukan lewat kunci itu sendiri):

| Endpoint | Fungsi |
|---|---|
| `POST /api/v1/api-keys` | Buat kunci baru. Body: `{ "nama": "…" }` (1–100 karakter). Respons `201`: metadata + `key` lengkap — **hanya di respons ini**. |
| `GET /api/v1/api-keys` | Daftar kunci saya — metadata saja (nama, prefix, kapan dibuat, terakhir dipakai, dicabut atau belum). Nilai kunci **tidak pernah** muncul di sini. |
| `DELETE /api/v1/api-keys/:id` | Cabut kunci. Langsung tidak bisa dipakai lagi. Mencabut kunci yang sudah dicabut tetap mengembalikan datanya (idempotent). Kunci orang lain → `404` (sama seperti tidak ada — demi privasi). |

**Batasan (ditegakkan server):**

- Maksimal **5 kunci aktif** per user. Membuat yang ke-6 → `409 CONFLICT_DETECTED`.
- Maksimal **10 pembuatan per jam** per user. Lebih dari itu → `429 RATE_LIMITED` + header `retry-after: 3600` (coba lagi 1 jam kemudian).
- Kunci yang dicabut atau kedaluwarsa → `401 UNAUTHORIZED` (pesan dibedakan seperlunya: tidak valid / dicabut / kedaluwarsa).
- `last_used_at` (terakhir dipakai) dicatat untuk setiap kunci — Anda bisa melihat kunci mana yang masih dipakai dan mana yang sudah tidak.

**Keamanan kunci (ringkas):**

- Kunci lengkap hanya ada di dua tempat: di layar Anda saat pembuatan, dan di tangan Anda setelah itu. Server menyimpan **hash SHA-256**-nya saja — jadi kunci yang bocor dari database pun tidak bisa dipakai tanpa nilai aslinya.
- Hanya prefix 12 karakter pertama (`spnj_` + 7 karakter) yang disimpan terpisah, supaya Anda bisa mengenali kunci mana yang mana di daftar.
- Kunci tidak pernah masuk log server.
- Bila kunci bocor (mis. tidak sengaja ter-commit ke repo): cabut kunci itu dari Profil → Kunci API, lalu buat yang baru. Jangan pernah menaruh kunci di kode yang di-commit, di URL, atau di screenshot yang dibagikan.

### 3.3 Peran (role) — apa yang boleh dilakukan siapa

Ada **7 peran**. Satu user bisa memiliki lebih dari satu peran; yang berlaku adalah `role_aktif` (§3.1).

| Peran | Siapa | Singkatan di dokumen |
|---|---|---|
| `mahasiswa` | Mahasiswa aktif | Mhs |
| `dosen` | Dosen | Dsn |
| `admin_jurusan` | Admin jurusan | Adm |
| `pengelola_fasilitas` | Pengelola fasilitas (sarana-prasarana) | Pgl |
| `pengurus_ormawa` | Pengurus organisasi mahasiswa | Org |
| `panitia_event` | Panitia event | Pan |
| `super_admin` | Super admin (demo) | SA |

**Aturan emas:**

1. **Default-deny.** Bila ragu, jawabannya TIDAK BOLEH. Setiap endpoint yang butuh login memeriksa peran — tanpa penjaga peran, endpoint tidak boleh ada.
2. **Peran hanya menentukan *jenis* yang boleh — lingkup menentukan *baris* yang terlihat.** Mahasiswa hanya melihat baris miliknya/kelasnya; dosen hanya kelas yang diampu; admin hanya jurusannya; pengelola hanya fasilitas kelolaannya; pengurus hanya organisasinya; panitia hanya event-nya. Objek orang lain menghasilkan `404 NOT_FOUND` — **bukan** `403` — supaya keberadaan objek itu tidak bocor.
3. **Peran tidak pernah dipercaya dari body/header.** Hanya `active_role` di tabel sesi (server) yang dipercaya.
4. **Perubahan status selalu menulis audit log.**

**Matriks izin (dari `core/rbac.ts` — sumber kanonik):**

| Izin | Peran yang boleh |
|---|---|
| `dashboard.read`, `schedule.read`, `announcement.read`, `facility.read`, `reservation.read`, `event.read`, `notification.read` | Semua peran |
| `schedule.write` | dosen, admin_jurusan, super_admin |
| `task.read` | mahasiswa, dosen, admin_jurusan, super_admin |
| `task.write` | dosen, super_admin |
| `task.complete` | mahasiswa, super_admin |
| `announcement.write` | semua kecuali mahasiswa |
| `facility.write` | pengelola_fasilitas, super_admin |
| `reservation.create` | mahasiswa, super_admin |
| `reservation.decide` | pengelola_fasilitas, super_admin |
| `complaint.read` | semua kecuali panitia_event |
| `complaint.create` | mahasiswa, super_admin |
| `complaint.triage` | admin_jurusan, pengelola_fasilitas, super_admin |
| `organization.read`, `proker.read`, `proposal.read` | mahasiswa, dosen, admin_jurusan, pengurus_ormawa, super_admin (+ panitia_event untuk organization.read) |
| `organization.write`, `proker.write` | pengurus_ormawa, super_admin |
| `proker.task.update` | mahasiswa, pengurus_ormawa, super_admin |
| `proposal.create` | pengurus_ormawa, super_admin |
| `proposal.approve` | dosen, admin_jurusan, super_admin |
| `event.write` | panitia_event, super_admin |
| `event.register` | mahasiswa, super_admin |
| `attendance.read`, `certificate.read` | mahasiswa, admin_jurusan, panitia_event, super_admin |
| `attendance.mark`, `certificate.issue` | panitia_event, super_admin |
| `audit.read` | admin_jurusan, pengelola_fasilitas, super_admin |
| `admin.metrics` | super_admin |

> Peran per endpoint di §7 mengikuti matriks ini **dan** penjaga di kode route. Bila ada perbedaan antara matriks dan penjaga route, yang berlaku adalah **penjaga di kode route** (itu yang benar-benar dieksekusi). Satu perbedaan yang diketahui: `PATCH /laporan/:id/status` di kode hanya boleh `admin_jurusan` (matriks menyebut pengelola juga) — lihat §7.4.

---

## 4. Konvensi umum

### Amplop respons (envelope)

**Sukses — satu objek:**

```json
{ "data": { "id": "...", "judul": "..." } }
```

**Sukses — daftar:**

```json
{
  "data": [ { "...": "..." } ],
  "meta": { "page": 1, "per_page": 20, "total": 87, "total_pages": 5 }
}
```

**Sukses — tanpa data** (mis. logout): `{"ok": true}`.

**Gagal:**

```json
{
  "error": { "code": "NOT_FOUND", "message": "Buku tidak ditemukan" },
  "request_id": "req_9c294d84-c36"
}
```

- `data` — objek atau array hasil. Daftar selalu memakai bentuk `data: [...]` + `meta` (bukan `data: { items, total }`).
- `meta` — hanya ada di respons daftar: `page`, `per_page`, `total`, `total_pages`.
- `error` — hanya ada di respons gagal: `code` (tertutup, lihat §5), `message` (Bahasa Indonesia), kadang `details` (array `{ field, issue }`).
- `request_id` — **selalu ada di tingkat atas** respons error (bentuk `req_xxxxxxxxxxxx`). Sertakan `request_id` bila melaporkan error ke pengelola — dengan kode itu, mereka bisa menemukan jejak error-nya di log dalam hitungan menit.

### Pagination

Semua endpoint daftar menerima:

| Query | Arti | Default |
|---|---|---|
| `page` | Halaman (mulai 1) | `1` |
| `per_page` | Baris per halaman | `20` (maksimal 100 — lebih dari itu dipotong jadi 100, bukan error) |

Filter memakai nama field (`?status=menunggu&kategori=kebersihan`), sort memakai `?sort=deadline` atau `?sort=-created_at` (tanda minus = menurun). Filter yang tidak dikenal diabaikan (bukan error).

### Idempotency

Operasi yang tidak boleh terjadi dua kali (daftar event, presensi, terbit sertifikat, ajukan peminjaman, buat laporan) menerima header opsional:

```
Idempotency-Key: <uuid>
```

Server menyimpan kunci + hasil selama 24 jam. Request ulang dengan kunci yang sama mengembalikan hasil pertama — bukan membuat baris kedua.

### Validasi

- Body yang tidak sesuai skema (field wajib hilang, format salah, angka di luar batas) → `400 VALIDATION_ERROR` dengan `details[]` yang menyebut field-nya. Perhatian: Elysia memvalidasi body **sebelum** auth berjalan — POST tanpa login + body salah menghasilkan 400/422, bukan 401.
- Nilai yang tidak dikenal untuk enum (mis. `status=ngawur`) → `400 VALIDATION_ERROR`.
- Transisi status yang tidak diizinkan (mis. menolak peminjaman yang sudah `selesai`) → `422 INVALID_TRANSITION`, dengan daftar transisi yang diizinkan dari status saat ini.

### Format tanggal & jam

- `tanggal`: `YYYY-MM-DD` (contoh: `2026-11-28`).
- `jam_mulai` / `jam_selesai`: `HH:mm` (contoh: `13:00`).
- `created_at`, `updated_at`, dan semua timestamp: ISO 8601 UTC (`2026-11-26T14:24:10.457Z`).
- Tampilkan ke pengguna dalam WIB (Asia/Jakarta) — API-nya sendiri selalu UTC.

---

## 5. Error — daftar kode & artinya

Satu kode = satu status HTTP. Tidak ada kode bebas di luar daftar ini.

| HTTP | `code` | Artinya & kapan muncul |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Field wajib hilang / format salah / angka di luar batas. `details[]` menyebut field-nya. |
| 401 | `UNAUTHORIZED` | Belum login, sesi tidak valid / kedaluwarsa, atau kunci API tidak valid / dicabut / kedaluwarsa. |
| 403 | `FORBIDDEN` | Login sah, tapi peran aktif tidak berhak. Pesan menyebut izin yang kurang (mis. `Tidak punya izin: event.write`). |
| 404 | `NOT_FOUND` | Resource tidak ada — **atau ada tapi di luar lingkup peran pemanggil** (tidak dibedakan, demi privasi). |
| 409 | `CONFLICT_DETECTED` | Bentrok kalender/jadwal (ruangan dipakai orang lain di jam itu). Biasanya menyertakan `alternatives[]` — slot kosong terdekat. |
| 409 | `QUOTA_FULL` | Kuota event penuh. Pendaftar masuk `waiting_list`, bukan error mentah. |
| 409 | `DUPLICATE` | Unik dilanggar (registrasi ganda, presensi kedua, kunci API ke-6). |
| 422 | `INVALID_TRANSITION` | Transisi status tidak diizinkan. `details` berisi transisi yang diizinkan dari status saat ini. |
| 429 | `RATE_LIMITED` | Melebihi batas (lihat §6). Header `retry-after` / `Retry-After` disertakan. |
| 500 | `INTERNAL_ERROR` | Kesalahan server. Pesan generik ke klien; detail hanya di log server. |
| 503 | `UPSTREAM_UNAVAILABLE` | Sistem lain yang dihubungi sedang tidak bisa dijangkau. |

**Contoh error lengkap:**

```json
{
  "error": {
    "code": "CONFLICT_DETECTED",
    "message": "Bentrok dengan Kuliah Pemrograman Web, TI-3A, 10.00-12.00.",
    "details": [{ "field": "jam_mulai", "issue": "overlap" }],
    "alternatives": [{ "tanggal": "2026-11-26", "jam_mulai": "13:00", "jam_selesai": "15:00" }]
  },
  "request_id": "req_9c294d84-c36"
}
```

**Tiga error yang paling sering ditemui pemula:**

1. **`401 UNAUTHORIZED` padahal sudah login** — cookie tidak terkirim (lupa `-b cookies.txt` di curl, atau cookie jar tidak dipakai di HTTP client). Periksa juga: sesi mati bila server di-restart + seed diulang saat deploy (sesi demo ikut terhapus — login lagi).
2. **`403 FORBIDDEN`** — peran aktif Anda bukan yang dibutuhkan. Cek `/auth/me` → `role_aktif`, lalu ganti peran bila Anda memilikinya (`POST /auth/switch-role`).
3. **`404 NOT_FOUND` untuk objek yang "jelas ada"** — kemungkinan objek itu di luar lingkup peran Anda (IDOR → 404, bukan 403 — lihat §3.3). Coba dengan akun yang perannya sesuai.

---

## 6. Rate limit

Hanya **2 endpoint publik** yang dibatasi: `GET /api/v1/public/events` dan `GET /api/v1/verify/certificate/{kode}` — **60 request per menit per IP**. Lebih dari itu:

```json
{
  "error": { "code": "RATE_LIMITED", "message": "Terlalu banyak permintaan, coba lagi sebentar." },
  "request_id": "req_..."
}
```

Status `429`, dengan header `retry-after` (detik sampai boleh mencoba lagi). Pembatas ini **hanya** berlaku untuk 2 endpoint publik itu — endpoint lain tidak dibatasi dengan cara ini (perbaikan 27 Nov 2026: sebelumnya hook pembatas sempat bocor ke semua modul karena scoping hook Elysia; sudah diperbaiki — hook kini hanya di dalam guard 2 route publik itu).

Pembuatan kunci API (§3.2) punya batas sendiri: maksimal 10 pembuatan per jam per user (429 + `retry-after: 3600`).

Bila Anda membangun integrasi: jangan panggil endpoint publik dalam loop rapat. Cache daftar event (berubah jarang), dan hormati `retry-after` bila mendapat 429.

## 7. Referensi endpoint

Kolom **Peran** memakai peran aktif (§3.3). Singkatan: **Mhs** = mahasiswa, **Dsn** = dosen, **Adm** = admin_jurusan, **Pgl** = pengelola_fasilitas, **Org** = pengurus_ormawa, **Pan** = panitia_event, **SA** = super_admin, **Semua** = semua peran login, **Publik** = tanpa login.

Semua endpoint di bawah memakai base URL `https://api.ajsb.tech` + path yang tercantum. Contoh `curl` memakai cookie dari §2 (`-b cookies.txt`) kecuali bila ditulis lain.

### 7.1 Core — Auth, Dashboard, Kalender, Pencarian, Notifikasi

| Method | Path | Peran | Deskripsi |
|---|---|---|---|
| POST | `/api/v1/auth/login` | Publik | Login. Body `{email, password}` → user + `role_aktif` + cookie `__Host-sid`. |
| POST | `/api/v1/auth/logout` | Login | Hapus sesi. Respons `{"ok":true}`. |
| GET | `/api/v1/auth/me` | Login | Data diri + `role_aktif` + `peran_dimiliki`. |
| POST | `/api/v1/auth/switch-role` | Login | Ganti peran aktif. Body `{role}` — hanya ke peran yang dimiliki. |
| GET | `/api/v1/dashboard` | Semua | Ringkasan hari ini: kuliah, tugas mendesak, pengumuman, pengajuan, event minggu ini, notifikasi. |
| GET | `/api/v1/calendar` | Semua | Kalender terpadu (jadwal + event + peminjaman) dalam rentang tanggal. |
| GET | `/api/v1/calendar/conflicts` | Semua | Cek bentrok untuk tanggal + jam tertentu (dipakai sebelum meminjam ruangan). |
| GET | `/api/v1/search` | Semua | Pencarian lintas modul (`?q=...`). |
| GET | `/api/v1/notifications` | Semua | Daftar notifikasi saya (terbaru dulu). |
| GET | `/api/v1/notifications/unread-count` | Semua | Jumlah notifikasi belum dibaca. |
| PATCH | `/api/v1/notifications/:id/read` | Semua | Tandai satu notifikasi sudah dibaca. |
| POST | `/api/v1/notifications/read-all` | Semua | Tandai semua notifikasi sudah dibaca. |
| GET | `/api/v1/audit-log` | Adm, Pgl, SA | Daftar jejak audit (siapa melakukan apa, kapan). Dibatasi lingkup perannya. |

**Contoh — cek bentrok sebelum meminjam ruangan:**

```bash
curl -s -b cookies.txt "https://api.ajsb.tech/api/v1/calendar/conflicts?tanggal=2026-11-28&jam_mulai=13:00&jam_selesai=15:00"
```

Respons: daftar bentrok (kosong bila tidak ada) — dipakai frontend untuk memberi peringatan dini sebelum `POST /peminjaman`. Keputusan akhir tetap di server (bila bentrok, `POST /peminjaman` mengembalikan `409 CONFLICT_DETECTED` + `alternatives[]`).

### 7.2 Modul A — Akademik

Jadwal kuliah, mata kuliah, tugas kuliah, dan pengumuman akademik. Endpoint tersedia di dua bentuk path yang isinya sama: `/api/v1/academic/...` (kanonik) dan `/api/v1/...` (alias: `/api/v1/jadwal-kuliah`, `/api/v1/jadwal-kuliah/:id`, `/api/v1/kelas/:kelasId`, `/api/v1/mata-kuliah`, `/api/v1/pengumuman`, `/api/v1/tugas`, `/api/v1/tugas/:id`, `/api/v1/tugas/:id/status`). Contoh di bawah memakai bentuk kanonik. **Catatan 28 Nov 2026 (perbaikan walkthrough, `f907196`):** bentuk kanonik `/api/v1/academic/...` tetap jalan, tapi disembunyikan dari `/openapi/json` — Scalar sempat menduplikasi tiap endpoint Akademik (A01–A11 tampil dua kali). Yang muncul di spec hanya alias `/api/v1/...` (11 operasi) + `GET /api/v1/academic/kelas` di bawah ini — tag Akademik di spec kini 12 operasi (dulu 22).

| Method | Path | Peran | Deskripsi |
|---|---|---|---|
| GET | `/api/v1/academic/kelas` | Semua | Daftar kelas — lookup untuk picker filter kelas: `id`, `kode`, `nama`, `prodi`, `angkatan` (paginasi `page`/`per_page`). |
| GET | `/api/v1/academic/jadwal-kuliah` | Semua | Daftar jadwal kuliah (filter `kelas_id`, `hari`, `dari`, `sampai`). Mahasiswa: kelasnya; dosen: yang diampu. |
| POST | `/api/v1/academic/jadwal-kuliah` | Adm, SA | Buat jadwal kuliah. |
| PATCH | `/api/v1/academic/jadwal-kuliah/:id` | Adm, Dsn, SA | Ubah jadwal (dosen boleh mengubah jadwal kelasnya — K-02: dosen boleh mengubah jadwal bila tiba-tiba berhalangan, dengan alasan yang dicatat). |
| GET | `/api/v1/academic/kelas/:kelasId` | Adm, Dsn, SA | Detail satu kelas. |
| GET | `/api/v1/academic/mata-kuliah` | Mhs, Dsn, Adm, SA | Daftar mata kuliah. |
| GET | `/api/v1/academic/tugas` | Mhs, Dsn, Adm, SA | Daftar tugas kuliah kelas pemanggil. |
| POST | `/api/v1/academic/tugas` | Dsn, SA | Buat tugas kuliah. |
| PATCH | `/api/v1/academic/tugas/:id` | Dsn, SA | Ubah tugas. |
| PATCH | `/api/v1/academic/tugas/:id/status` | Mhs, SA | Mahasiswa menandai tugas selesai / belum. |
| GET | `/api/v1/academic/pengumuman` | Semua | Daftar pengumuman (hanya yang sasarannya mencakup pemanggil). |
| POST | `/api/v1/academic/pengumuman` | Semua kecuali Mhs | Buat pengumuman. |

**Contoh — ubah jadwal sebagai dosen (K-02):**

```bash
curl -s -b cookies.txt -X PATCH https://api.ajsb.tech/api/v1/academic/jadwal-kuliah/<id> \
  -H 'Content-Type: application/json' \
  -d '{"jam_mulai":"13:00","jam_selesai":"15:00","alasan":"Rapat jurusan mendadak"}'
```

Alasan wajib diisi — alasan itu diteruskan ke mahasiswa kelas tersebut dan dicatat di jejak audit.

### 7.3 Modul B — Fasilitas & Peminjaman

Katalog fasilitas (ruangan, lab, aula) dan peminjaman ruangan dengan cek bentrok memakai `EXCLUDE` di database — dua peminjaman yang bentrok tidak akan pernah tersimpan, bahkan bila dikirim bersamaan.

| Method | Path | Peran | Deskripsi |
|---|---|---|---|
| GET | `/api/v1/fasilitas` | Semua | Katalog fasilitas (filter `jenis`, `gedung`, `status`). |
| GET | `/api/v1/fasilitas/:id` | Semua | Detail satu fasilitas. |
| GET | `/api/v1/fasilitas/:id/availability` | Semua | Kalender ketersediaan per jam (`?tanggal=&dari=&sampai=`). |
| GET | `/api/v1/fasilitas/:id/riwayat` | Pgl, Adm, SA | Riwayat pemakaian fasilitas itu. |
| POST | `/api/v1/fasilitas/:id/maintenance` | Pgl, SA | Tandai fasilitas maintenance (slot itu langsung memblokir kalender). |
| PATCH | `/api/v1/fasilitas/:id/status` | Pgl, SA | B13 — Pulihkan fasilitas `maintenance` → `tersedia` setelah perbaikan (juga membatalkan jadwal maintenance aktif). Transisi lain → `400`. Throttle tulis 100/menit/user. |
| GET | `/api/v1/peminjaman` | Mhs, Pgl, Adm, SA | Daftar peminjaman (mahasiswa: miliknya; pengelola: fasilitas kelolaannya). |
| GET | `/api/v1/peminjaman/:id` | Mhs, Pgl, Adm, SA | Detail satu peminjaman. |
| POST | `/api/v1/peminjaman` | Mhs, SA | Ajukan peminjaman (peminjam = diri sendiri — body tidak membawa `peminjam_id`). |
| PATCH | `/api/v1/peminjaman/:id/keputusan` | Pgl, SA | Setujui / tolak (`disetujui` mengulang cek bentrok di dalam transaksi yang sama). |
| PATCH | `/api/v1/peminjaman/:id/serah-terima` | Pgl, SA | `disetujui` → `dipakai`. |
| PATCH | `/api/v1/peminjaman/:id/kembalikan` | Pgl, SA | `dipakai` → `selesai` (dengan kondisi kembali). |
| PATCH | `/api/v1/peminjaman/:id/batal` | Mhs, SA | Batalkan (hanya `menunggu`/`disetujui`, hanya oleh peminjam). |

**Contoh — ajukan peminjaman:**

```bash
curl -s -b cookies.txt -X POST https://api.ajsb.tech/api/v1/peminjaman \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: 550e8400-e29b-41d4-a716-446655440000' \
  -d '{"fasilitas_id":"77777777-7777-4777-8777-777777777777","tanggal":"2026-12-01","jam_mulai":"13:00","jam_selesai":"15:00","jumlah_orang":30,"keperluan":"Latihan presentasi"}'
```

- Sukses `201`: peminjaman berstatus `menunggu`.
- Bentrok `409 CONFLICT_DETECTED` + `alternatives[]` (slot kosong terdekat) — baris **tidak** disimpan.
- `jumlah_orang` melebihi kapasitas, tanggal/jam lampau, atau fasilitas bukan `tersedia` → `400 VALIDATION_ERROR`.
- Kirim ulang dengan `Idempotency-Key` yang sama → hasil pertama dikembalikan (tidak membuat peminjaman kedua).

**Siklus status peminjaman:** `menunggu` → `disetujui` → `dipakai` → `selesai` (atau `ditolak` / `batal`). Transisi di luar itu → `422 INVALID_TRANSITION`. Menolak wajib disertai catatan pengelola.

### 7.4 Modul C — Pengaduan

Laporan kerusakan/kebersihan/pelayanan, dengan triase oleh admin jurusan dan pembaruan berkala.

| Method | Path | Peran | Deskripsi |
|---|---|---|---|
| GET | `/api/v1/laporan/` | Mhs, Adm, Pgl | Daftar laporan (filter `kategori`, `status`, `lokasi`, `sort`). Mahasiswa: laporannya sendiri. |
| POST | `/api/v1/laporan/` | Mhs | Buat laporan. Body: `kategori`, `lokasi`, `deskripsi` (wajib); `fasilitas_id`, `foto`/`foto_url` (opsional). |
| GET | `/api/v1/laporan/:id` | Mhs, Adm, Pgl | Detail laporan + riwayat. |
| GET | `/api/v1/laporan/:id/lampiran` | Mhs, Adm, Pgl | Lampiran/foto laporan. |
| POST | `/api/v1/laporan/:id/updates` | Mhs, Adm, Pgl | Tambah pembaruan ke laporan. |
| GET | `/api/v1/laporan/analitik` | Adm | Analitik: total per status & per kategori. |
| PATCH | `/api/v1/laporan/:id/status` | Adm | Ubah status (triase). **Catatan:** di kode saat ini hanya `admin_jurusan` (matriks RBAC menyebut pengelola juga — belum diterapkan di route ini). |

**Nilai `kategori`:** `kerusakan_fasilitas`, `kebersihan`, `pelayanan_administrasi`, `lainnya`.
**Siklus status:** `diajukan` → `diverifikasi` → `ditindaklanjuti` → `selesai` (atau `ditolak`). Transisi ilegal → `422 INVALID_TRANSITION`.

**Contoh — buat laporan (lihat §2 langkah 5):**

```bash
curl -s -b cookies.txt -X POST https://api.ajsb.tech/api/v1/laporan/ \
  -H 'Content-Type: application/json' \
  -d '{"kategori":"kerusakan_fasilitas","lokasi":"Lab TIK 2","deskripsi":"Proyektor mati total, tidak bisa dinyalakan."}'
```

### 7.5 Modul D — Organisasi & Proker

Organisasi mahasiswa (BEM, HIMATIK, UKM), anggota, program kerja (proker), tugas proker, dan proposal kegiatan.

| Method | Path | Peran | Deskripsi |
|---|---|---|---|
| GET | `/api/v1/organisasi` | Semua login | Daftar organisasi (penyaringan lingkup di service). |
| GET | `/api/v1/organisasi/:id` | Semua login | Detail satu organisasi. |
| GET | `/api/v1/organisasi/:id/anggota` | Org, Mhs, SA | Daftar anggota organisasi itu. |
| POST | `/api/v1/organisasi/:id/anggota` | Org, SA | Tambah anggota. |
| PATCH | `/api/v1/organisasi/:id/anggota/:anggotaId` | Org, SA | Ubah / nonaktifkan anggota. |
| GET | `/api/v1/proker` | Org, Mhs, SA | Daftar program kerja. |
| GET | `/api/v1/proker/:id` | Org, Mhs, SA | Detail satu proker. |
| POST | `/api/v1/proker` | Org, SA | Buat proker. |
| PATCH | `/api/v1/proker/:id` | Org, SA | Ubah proker. |
| POST | `/api/v1/proker/:id/tugas` | Org, SA | Tambah tugas ke proker. |
| PATCH | `/api/v1/tugas-proker/:id` | Mhs, Org, SA | Ubah tugas proker (anggota yang ditugasi bisa memperbarui tugasnya). |
| POST | `/api/v1/proker/:id/dokumentasi` | Org, SA | Tambah dokumentasi proker. |
| POST | `/api/v1/proker/:id/proposal/ajukan` | Org, SA | Ajukan proposal kegiatan (tahap: `menunggu_jurusan` — menunggu Wakil Direktur III). |
| POST | `/api/v1/proker/:id/proposal/keputusan` | Dsn, Adm, SA | Putuskan proposal (setujui/tolak). |

**Catatan tahap proposal:** tahap politeknik bernama `menunggu_jurusan` — di UI dijelaskan sebagai "menunggu Wakil Direktur III". Tidak ada enum baru untuk tahap ini (keputusan K-07).

### 7.6 Modul E — Event, Presensi & Sertifikat

Event kampus: panitia membuat event, mahasiswa mendaftar, presensi memakai QR (atau kode manual 6 karakter), dan sertifikat diterbitkan sebagai PDF setelah event selesai.

| Method | Path | Peran | Deskripsi |
|---|---|---|---|
| GET | `/api/v1/events/` | Semua | Daftar event (filter `status`, `tanggal_dari`, `tanggal_sampai`, `page`, `per_page`). |
| POST | `/api/v1/events/` | Pan, SA | Buat event. Body: `judul`, `deskripsi`, `poster_url`, `ruangan_id` (atau `lokasi_teks`), `tanggal`, `jam_mulai`, `jam_selesai`, `kuota` (1–10000). |
| GET | `/api/v1/events/:id` | Semua | Detail satu event. |
| PATCH | `/api/v1/events/:id` | Pan, SA | Ubah event. `status` menerima `draft` \| `berlangsung` \| `selesai` \| `dibatalkan` — `berlangsung` adalah tombol "Mulai acara" (skema E04 sempat hanya mengizinkan `draft` \| `dibatalkan`, sehingga "Mulai acara" gagal `must be equal to constant` — diperbaiki `403c08d`, walkthrough 28 Nov D1). **Saat event mulai (`berlangsung`), token QR dibentuk otomatis** (best-effort pasca-commit) — panitia tidak perlu memanggil POST qr-token dulu; GET qr-token mengembalikan token aktif terbaru. |
| POST | `/api/v1/events/:id/publish` | Pan, SA | `draft` → `publikasi`. |
| POST | `/api/v1/events/:id/registrasi` | Mhs | Daftar ke event. Kuota penuh → `waiting_list`. |
| DELETE | `/api/v1/events/:id/registrasi` | Mhs | Batalkan pendaftaran saya. |
| GET | `/api/v1/events/:id/registrasi` | Pan, Adm, SA | Daftar pendaftar event itu (mahasiswa tidak bisa melihat daftar pendaftar event). |
| POST | `/api/v1/events/:id/presensi` | Mhs, Pan, SA | Presensi — mahasiswa check-in sendiri (QR/kode) atau panitia yang menandai. |
| GET | `/api/v1/events/:id/qr-token` | Pan, Adm, SA | QR + kode manual 6 karakter untuk check-in (ditampilkan di halaman detail panitia). |
| POST | `/api/v1/events/:id/qr-token` | Pan, SA | Buat token QR event (200 bila sudah ada, 201 bila baru). Hanya panitia pembuat (+ super_admin). |
| POST | `/api/v1/events/:id/qr-token/rotate` | Pan, SA | Rotate token QR: token lama kedaluwarsa, token baru dibuat (`201`). Hanya panitia pembuat (+ super_admin). |
| POST | `/api/v1/events/:id/qr-token/revoke` | Pan, SA | Cabut token QR aktif (`200`); GET sesudahnya → `404`. Hanya panitia pembuat (+ super_admin). |
| POST | `/api/v1/events/:id/sertifikat/terbitkan` | Pan, SA | Terbitkan sertifikat PDF untuk peserta yang hadir. |
| GET | `/api/v1/events/:id/rekap` | Pan, Adm, SA | Rekap: terdaftar, hadir, waiting list. |
| GET | `/api/v1/sertifikat/me` | Mhs | Sertifikat saya (yang sudah terbit). |
| GET | `/api/v1/sertifikat/:id/unduh` | Mhs, Pan, SA | Unduh sertifikat — default JSON `{data: Sertifikat}` (berisi `file_url` + `kode_verifikasi`); `?format=pdf` untuk file PDF. Hanya pemilik / panitia pembuat; di luar itu 404 (mahasiswa lain) atau 403 (dosen). |
| POST | `/api/v1/attendance/checkin` | Mhs | Check-in tanpa event id — event dikenali dari kode QR/kode manual-nya. Body sama dengan presensi per-event. Dipakai halaman `/attend`. |

**Siklus status event:** `draft` → `publikasi` → `berlangsung` → `selesai` (atau `dibatalkan`).

**Contoh — daftar ke event, lalu check-in:**

```bash
# 1. Daftar
curl -s -b cookies.txt -X POST https://api.ajsb.tech/api/v1/events/<event_id>/registrasi
# 201 { "data": { "status": "terdaftar", ... } }  — atau "waiting_list" bila penuh

# 2. Check-in dengan kode manual (6 karakter, dari halaman panitia / poster)
curl -s -b cookies.txt -X POST https://api.ajsb.tech/api/v1/events/<event_id>/presensi \
  -H 'Content-Type: application/json' \
  -d '{"kode_manual":"K7M4P9"}'
# 201 { "data": { "status": "hadir", ... } }

# Alternatif: check-in tanpa event id (event dikenali dari kodenya)
curl -s -b cookies.txt -X POST https://api.ajsb.tech/api/v1/attendance/checkin \
  -H 'Content-Type: application/json' \
  -d '{"kode_manual":"K7M4P9"}'
```

**Kode manual / QR:** QR berisi URL pendek `https://<domain>/attend?c=KODE`. Bila kamera tidak bisa membaca QR, ketik 6 karakter kodenya. Check-in kedua untuk peserta yang sama → `409 DUPLICATE`.

### 7.7 Modul F — Perpustakaan

Katalog buku, peminjaman (14 hari, maksimal 3 buku aktif), pengembalian, laporan hilang, dan usulan buku.

| Method | Path | Peran | Deskripsi |
|---|---|---|---|
| GET | `/api/v1/perpustakaan/buku` | Semua | Katalog buku (filter `kategori`, `judul`, `penulis`, `tersedia=true`). |
| GET | `/api/v1/perpustakaan/buku/:id` | Semua | Detail satu buku. |
| POST | `/api/v1/perpustakaan/buku` | Adm, SA | Tambah buku ke katalog. |
| POST | `/api/v1/perpustakaan/pinjam` | Mhs, Dsn | Pinjam buku (maksimal 3 aktif, 14 hari). |
| GET | `/api/v1/perpustakaan/pinjaman` | Semua | Daftar pinjaman (`scope=saya` default: hanya milik pemanggil; `scope=semua`: semua pinjaman, hanya Adm/SA). |
| GET | `/api/v1/perpustakaan/pinjaman/:id` | Semua | Detail satu pinjaman. |
| POST | `/api/v1/perpustakaan/pinjaman/:id/kembali` | Mhs, Dsn, Adm, SA | Kembalikan buku (pinjaman → `dikembalikan`, stok bertambah). |
| POST | `/api/v1/perpustakaan/pinjaman/:id/hilang` | Adm, SA | Tandai buku hilang (stok berkurang, catatan denda dicatat). |
| GET | `/api/v1/perpustakaan/usulan` | Semua | Daftar usulan buku. |
| POST | `/api/v1/perpustakaan/usulan` | Mhs, Dsn | Usulkan buku untuk dibeli. |
| PATCH | `/api/v1/perpustakaan/usulan/:id` | Adm, SA | Putuskan usulan (setujui / tolak). |

**Contoh — pinjam buku:**

```bash
curl -s -b cookies.txt -X POST https://api.ajsb.tech/api/v1/perpustakaan/pinjam \
  -H 'Content-Type: application/json' \
  -d '{"buku_id":"b1000000-0000-4000-8000-000000000002"}'
# 201 { "data": { "buku_id": "...", "jatuh_tempo": "2026-12-12", "status": "dipinjam", ... } }
```

- Sudah pinjam 3 buku aktif → `409 CONFLICT_DETECTED` (batas 3).
- Buku habis → `409 CONFLICT_DETECTED`.
- Sudah pinjam buku yang sama dan belum kembali → `409 DUPLICATE`.

### 7.8 Modul G — Academia (Presensi, Nilai, EDOM, Wisuda)

Data akademik resmi: presensi kuliah, nilai + IPK/transkrip, evaluasi dosen (EDOM), dan pendaftaran wisuda.

| Method | Path | Peran | Deskripsi |
|---|---|---|---|
| POST | `/api/v1/akademia/presensi` | Mhs, Dsn, Adm, SA | Catat presensi kuliah. |
| GET | `/api/v1/akademia/presensi` | Dsn, Adm, SA | Rekap presensi satu sesi kuliah. |
| GET | `/api/v1/akademia/presensi/saya` | Mhs | Riwayat presensi saya + ringkasan. |
| GET | `/api/v1/akademia/nilai/saya` | Mhs | Daftar nilai saya + IPK. |
| GET | `/api/v1/akademia/nilai` | Semua login | Daftar nilai sesuai peran pemanggil (baru 28 Nov 2026, perbaikan walkthrough `f907196` — halaman ini sempat KOSONG untuk semua role non-mahasiswa): mahasiswa → nilainya + IPK; dosen → nilai kelas yang diampu; admin → nilai jurusan; peran lain → 200 + list kosong. Meta: `lingkup`, `ipk`, `total_sks`. |
| GET | `/api/v1/akademia/transkrip` | Mhs | Transkrip: nilai per semester + IPK per semester + IPK kumulatif. |
| POST | `/api/v1/akademia/nilai` | Dsn, Adm, SA | Input / ubah nilai mahasiswa (satu endpoint untuk input dan koreksi; perubahan tercatat di audit log). **Sejak `f907196`, `mahasiswa_id` dan `mata_kuliah_id` menerima NAMA atau UUID** — nama di-resolve server-side (cocok persis, tak peduli kapital; tidak ketemu/ambigu → 400 dengan pesan membantu + contoh, bukan `must match format "uuid"`). |
| GET | `/api/v1/akademia/nilai/kelas` | Dsn, Adm, SA | Rekap nilai satu mata kuliah. `mata_kuliah_id` juga terima nama atau UUID (sama seperti POST di atas). |
| POST | `/api/v1/akademia/edom` | Mhs | Isi EDOM (satu kali per dosen per semester — pengisian kedua → `409 DUPLICATE`). |
| GET | `/api/v1/akademia/edom/saya` | Mhs | EDOM yang sudah saya isi. |
| GET | `/api/v1/akademia/edom/dosen/:dosen_id` | Dsn, Adm, SA | EDOM: **hanya agregat** (rata-rata per aspek + jumlah responden) — jawaban mentah mahasiswa tidak pernah keluar lewat API. |
| POST | `/api/v1/akademia/wisuda/daftar` | Mhs | Daftar wisuda periode aktif. |
| GET | `/api/v1/akademia/wisuda/saya` | Mhs | Status pendaftaran wisuda saya. |
| GET | `/api/v1/akademia/wisuda` | Adm, SA | Daftar semua pendaftar wisuda. |
| PATCH | `/api/v1/akademia/wisuda/:id` | Adm, SA | Putuskan pendaftaran wisuda (`diajukan` → `diverifikasi` → `disetujui` / `ditolak`). |

**Contoh — transkrip (terverifikasi live 28 Nov 2026 01.57 WIB):**

```bash
curl -s -b cookies.txt https://api.ajsb.tech/api/v1/akademia/transkrip
```

```json
{"data":{"semester":[{"semester":"2024/2025-ganjil","items":[{"mata_kuliah_kode":"TI102","mata_kuliah_nama":"Algoritma & Pemrograman","sks":3,"nilai_huruf":"B+","nilai_angka":3.5}],"ipk":3.5,"total_sks":3},{"semester":"2024/2025-genap","items":[{"mata_kuliah_kode":"TI103","mata_kuliah_nama":"Pancasila","sks":3,"nilai_huruf":"A-","nilai_angka":3.75}],"ipk":3.75,"total_sks":3}],"ipk_kumulatif":3.63,"total_sks":18}}
```

Transkrip dikelompokkan per semester (6 semester di seed: 2024/2025-ganjil s.d. 2026/2027-genap), masing-masing dengan IPK semesternya; `ipk_kumulatif` 3.63 dari 18 SKS. Setiap butir nilai membawa `mata_kuliah_kode`, `mata_kuliah_nama`, `sks`, `nilai_huruf`, dan `nilai_angka`.

### 7.9 Modul H — Repository

Repository karya ilmiah: upload PDF, kurasi, unduh.

| Method | Path | Peran | Deskripsi |
|---|---|---|---|
| GET | `/api/v1/repository/karya` | Mhs, Dsn, Adm, SA | Katalog karya ilmiah (filter `status`, `kategori`, `q`). `?milik_saya=true` — hanya karya penulis_id = pemanggil ("Karya saya" di UI memakai ini sejak perbaikan walkthrough `c9c07b1` — sebelumnya menampilkan karya penulis lain). |
| POST | `/api/v1/repository/karya` | Mhs, Dsn | Upload karya (multipart: file PDF ≤ 2 MB + metadata). |
| GET | `/api/v1/repository/karya/saya` | Mhs, Dsn, Adm, SA | Karya milik saya + status kurasi. |
| GET | `/api/v1/repository/karya/:id` | Mhs, Dsn, Adm, SA | Detail satu karya. |
| GET | `/api/v1/repository/karya/:id/unduh` | Mhs, Dsn, Adm, SA | Unduh PDF (URL presigned 300 detik). Karya `diajukan` tanpa file → `404` (jujur — tidak ada file yang bisa diunduh). |
| PATCH | `/api/v1/repository/karya/:id/kurasi` | Adm, SA | Kurasi (`diajukan` → `dipublikasikan` / `ditolak`). |

> Repository hanya bisa diakses mahasiswa, dosen, admin jurusan, dan super admin — pengelola fasilitas, pengurus ormawa, dan panitia event mendapat `403`.

**Upload — aturan keras:**

- File harus PDF sungguhan: dicek magic bytes `%PDF-` — file lain (mis. `.exe` yang diganti nama) → `415 Unsupported Media Type`.
- Ukuran > 2 MB → `413 Payload Too Large`.
- Upload memakai `multipart/form-data` (bukan JSON):

```bash
curl -s -b cookies.txt -X POST https://api.ajsb.tech/api/v1/repository/karya \
  -F 'file=@tugas-akhir.pdf;type=application/pdf' \
  -F 'judul=Tugas Akhir: Portal Kampus Terpadu' \
  -F 'kategori=tugas_akhir' \
  -F 'penulis=Demo Mahasiswa'
```

### 7.10 Modul I — E-Learning

Kursus, materi, kuis (penilaian otomatis), dan lab pemrograman dengan eksekusi kode di browser.

| Method | Path | Peran | Deskripsi |
|---|---|---|---|
| GET | `/api/v1/elearning/kursus` | Mhs, Dsn, Adm, SA | Daftar kursus saya (mahasiswa: yang diikuti; dosen: yang diampu). |
| GET | `/api/v1/elearning/kursus/:id` | Mhs, Dsn, Adm, SA | Detail kursus: materi + kuis + lab. |
| POST | `/api/v1/elearning/kursus` | Dsn, Adm, SA | Buat kursus. |
| GET | `/api/v1/elearning/kursus/:id/materi` | Mhs, Dsn, Adm, SA | Daftar materi kursus. |
| POST | `/api/v1/elearning/kursus/:id/materi` | Dsn, Adm, SA | Tambah materi (tautan / teks / file — materi tipe `file` menyimpan URL/teks saja). |
| GET | `/api/v1/elearning/kursus/:id/kuis` | Mhs, Dsn, Adm, SA | Daftar kuis kursus. |
| POST | `/api/v1/elearning/kursus/:id/kuis` | Dsn, Adm, SA | Buat kuis. |
| GET | `/api/v1/elearning/kuis/:id` | Mhs, Dsn, Adm, SA | Detail kuis — **kunci jawaban tidak pernah dikirim ke mahasiswa**. |
| GET | `/api/v1/elearning/kuis/:id/hasil` | Mhs, Dsn, Adm, SA | Hasil kuis (nilai saya / rekap kelas untuk dosen). |
| POST | `/api/v1/elearning/kuis/:id/jawab` | Mhs | Jawab kuis (satu kali percobaan). Body: `{ "jawaban": { "<soal_id>": "A" } }` — nilai langsung keluar. |
| GET | `/api/v1/elearning/kursus/:id/lab` | Mhs, Dsn, Adm, SA | Daftar lab kursus. |
| POST | `/api/v1/elearning/kursus/:id/lab` | Dsn, Adm, SA | Buat lab. |
| GET | `/api/v1/elearning/lab/:id` | Mhs, Dsn, Adm, SA | Detail satu lab. |
| POST | `/api/v1/elearning/lab/:id/kumpulkan` | Mhs | Kumpulkan kode lab (satu pengumpulan per mahasiswa). Body: `{ "kode": "...", "bahasa": "python" }` — `kode` 1–50000 karakter. |
| GET | `/api/v1/elearning/lab/:id/pengumpulan` | Mhs, Dsn, Adm, SA | Pengumpulan lab (mahasiswa: miliknya; dosen: semua pengumpulan untuk dinilai). |
| PATCH | `/api/v1/elearning/pengumpulan/:id/nilai` | Dsn, Adm, SA | Nilai satu pengumpulan lab. |

**Bentuk respons daftar di modul ini:** `data: [...]` (array langsung) + `meta {page, per_page, total, total_pages}` — sama seperti modul lain.

**Contoh — jawab kuis (terverifikasi live: nilai 80):**

```bash
curl -s -b cookies.txt -X POST https://api.ajsb.tech/api/v1/elearning/kuis/<kuis_id>/jawab \
  -H 'Content-Type: application/json' \
  -d '{"jawaban":{"<soal_1>":"A","<soal_2>":"B","<soal_3>":"C","<soal_4>":"A","<soal_5>":"A"}}'
# 200 { "data": { "nilai": 80, "benar": 4, "total": 5 } }
```

**Contoh — kumpulkan lab:**

```bash
curl -s -b cookies.txt -X POST https://api.ajsb.tech/api/v1/elearning/lab/<lab_id>/kumpulkan \
  -H 'Content-Type: application/json' \
  -d '{"kode":"n = 10\ntotal = 0\nfor i in range(1, n + 1):\n    if i % 2 == 0:\n        total += i\nprint(total)","bahasa":"python"}'
# 201 — pengumpulan tercatat; dosen menilai lewat PATCH /elearning/pengumpulan/:id/nilai
```

**Batasan yang diketahui di modul ini:**

- Satu percobaan kuis dan satu pengumpulan lab per mahasiswa.
- Deadline lab **belum ditegakkan** di service (kuis sudah memeriksa `ditutup_at`; lab belum) — jangan andalkan API untuk menolak pengumpulan telat.
- Tombol "Jalankan" kode ada di frontend (JavaScript langsung di browser, Python lewat Pyodide) — dosen **tidak** menjalankan kode mahasiswa (dosen menilai dengan membaca kode). Menjalankan kode di sesi dosen adalah risiko keamanan — sengaja tidak ada.

### 7.11 Endpoint publik (tanpa login)

| Method | Path | Deskripsi |
|---|---|---|
| GET | `/api/v1/public/events` | Daftar event yang sudah `publikasi` (ini yang tampil di halaman depan untuk tamu). Dibatasi 60/menit/IP (§6). |
| GET | `/api/v1/verify/certificate/:kode` | Verifikasi sertifikat: masukkan kode sertifikat → data peserta + event (atau `404` bila kode tidak ada). Dibatasi 60/menit/IP. |
| GET | `/api/v1/health` | `{"ok":true}` — liveness. |
| GET | `/api/v1/health/ready` | Readiness: `{"ok":true,"db":"ok","minio":"ok"}`. Bila salah satu down, `ok:false` + komponen yang down. |
| GET | `/api/v1/status/summary` | Ringkasan status publik (`{ok, uptimeSec}`). Muncul di `/openapi/json` (tag Kesehatan, publik minimal). |
| GET | `/api/v1/status` | Status internal — butuh header rahasia (`X-Status-Key`). Tanpa header → `404` (sengaja disembunyikan). Bukan untuk pemakaian umum. |

**Contoh — verifikasi sertifikat:**

```bash
curl -s https://api.ajsb.tech/api/v1/verify/certificate/K7M4P9
# 200 { "data": { "nama": "...", "event": "Workshop Public Speaking", "tanggal": "2026-11-28", ... } }
# 404 { "error": { "code": "NOT_FOUND", "message": "Sertifikat tidak ditemukan" }, "request_id": "..." }
```

### 7.12 Admin — audit log, status, metrik

| Method | Path | Peran | Deskripsi |
|---|---|---|---|
| GET | `/api/v1/audit-log` | Adm, Pgl, SA | Jejak audit (lihat §7.1). |
| GET | `/api/v1/status` | — (header rahasia) | Status internal (lihat §7.11). |
| GET | `/api/v1/admin/access-logs` | SA, Adm | Log akses API terbaru dulu (filter `user_id`, `role`, `key_prefix`, `endpoint`, `status`, `from`/`to`). Metadata saja — tanpa secret (hanya `key_prefix` + `key_id`). Untuk deteksi pola (burst per key, 403 berulang, key dari banyak IP), pakai query SQL deteksi di `core/access-log.ts`. |
| GET | `/api/v1/admin/metrics` | SA | Metrik in-memory (6 metrik — lihat observabilitas di `observabilitas-telemetri.md`). |
| POST | `/api/v1/telemetry/client-error` | Semua login | Laporkan error dari frontend. Butuh login (cookie sesi atau Bearer). Rate limit 10/menit/IP. |

Semua endpoint di atas muncul di `/openapi/json` live per deployment saat ini (126 paths / 153 operasi, HEAD `185bef9`, terverifikasi live 28 Nov 2026 ~20.46 WIB), **kecuali** `GET /api/v1/status` — disembunyikan dari spec sejak `eb4ed47` (`hide: true`): endpointnya tetap ada dan perilakunya benar (butuh `X-Status-Key`, 404 tanpa header), tapi tidak muncul di `/openapi/json`. Di luar itu, observabilitas juga memakai log JSON + ring buffer 50 error terakhir + alert Discord bila ada error ≥ 500.

**Halaman Admin (baru 28 Nov 2026, perbaikan walkthrough `5b333a9`):** aplikasi kini punya halaman `/admin` (super_admin saja, cookie sesi — role lain mendapat pesan "Halaman ini hanya untuk Super Admin") yang menampilkan metrik + log akses di atas secara read-only. Sebelumnya metrik/log akses hanya ada sebagai endpoint API di dokumentasi Scalar.

**Dokumentasi interaktif — Scalar UI di `/openapi` (perubahan 28 Nov 2026, `185bef9`):** `persistAuth: false` — panel Authentication Scalar tidak lagi terisi nilai cookie sesi dari localStorage. Prefill sebelumnya adalah perilaku localStorage Scalar sendiri (`scalar-reference-auth`; default bundle `persistAuth ?? true`), **bukan kebocoran server** — server tidak pernah menyuntikkan nilai kredensial (spec tanpa `example`/`default`, cookie `__Host-sid` HttpOnly sehingga JS tidak bisa membacanya). Bundle Scalar di-pin versi `1.85.0` (bukan `latest`, supaya CDN menyajikan bundle yang sama dengan cache immutable), dan `embedSpec: true` menyematkan spec JSON di HTML `/openapi` sehingga Scalar tidak perlu satu fetch `/openapi/json` lagi sebelum render. Blank putih sebelum render didominasi unduh + parse bundle JS ±4,6 MB dari CDN — pin versi mengurangi, bukan menghilangkan, blank itu.

## 8. Modul yang sudah live sejak 28 Nov 2026 (dulu 'segera hadir')

Modul-modul di bawah ini **sudah live** dan terverifikasi di `/openapi/json` (126 path / 153 operasi, 28 Nov 2026 ~20.46 WIB). Tabel endpoint-nya akurat terhadap spesifikasi live; pada revisi berikutnya bagian ini digabungkan ke §7.

### 8.1 Kunci API per-user — `POST/GET/DELETE /api/v1/api-keys`

Live sejak 28 Nov 2026 — didokumentasikan lengkap di **§3.2** (desain, format, batas, keamanan). Ringkasan endpoint:

| Method | Path | Peran | Deskripsi |
|---|---|---|---|
| POST | `/api/v1/api-keys` | Semua login (sesi cookie saja) | Buat kunci. Body `{nama}` (1–100 karakter). `201`: metadata + `key` lengkap (sekali saja). Maks 5 aktif; >10/jam → `429` + `retry-after: 3600`. |
| GET | `/api/v1/api-keys` | Semua login (sesi cookie saja) | Daftar kunci saya (metadata saja). |
| DELETE | `/api/v1/api-keys/:id` | Semua login (sesi cookie saja) | Cabut kunci (langsung tidak berlaku). |

> **Catatan 28 Nov 2026 (perbaikan walkthrough, `837f8b5`):** tombol "Cabut" di UI sempat MATI di 5/5 role yang mencoba — penyebabnya `window.confirm(...)` yang auto-dismiss di browser headless sehingga cabut batal tanpa dialog/error. Kini memakai dialog konfirmasi in-app. Endpoint backend-nya sendiri selalu jalan (5 kunci test walkthrough dicabut via API 19.15 WIB, semua mengembalikan `revoked_at`).

### 8.2 Modul B7 — Surat Keterangan

Pengajuan surat keterangan mahasiswa (aktif kuliah, beasiswa, dll.) ke admin jurusan, dengan unduh PDF. **Live sejak 28 Nov 2026.**

| Method | Path | Peran | Deskripsi |
|---|---|---|---|
| POST | `/api/v1/surat` | Mhs | Ajukan surat keterangan. |
| GET | `/api/v1/surat/me` | Mhs | Surat saya. |
| GET | `/api/v1/surat` | Adm, SA | Daftar semua pengajuan surat. |
| GET | `/api/v1/surat/:id` | Mhs, Adm, SA | Detail satu pengajuan. |
| GET | `/api/v1/surat/:id/unduh` | Mhs, Adm, SA | Unduh PDF surat yang sudah disetujui. |
| PATCH | `/api/v1/surat/:id/putuskan` | Adm, SA | Setujui / tolak. |

### 8.3 Modul C2 — Beasiswa

Katalog beasiswa, pengajuan, dan keputusan oleh admin jurusan. **Live sejak 28 Nov 2026.**

| Method | Path | Peran | Deskripsi |
|---|---|---|---|
| GET | `/api/v1/beasiswa` | Semua | Daftar beasiswa yang sedang dibuka. |
| GET | `/api/v1/beasiswa/:id` | Semua | Detail satu beasiswa (syarat, deadline, kuota). |
| POST | `/api/v1/beasiswa/:id/ajukan` | Mhs | Ajukan beasiswa ini. |
| GET | `/api/v1/beasiswa/pengajuan/me` | Mhs | Pengajuan beasiswa saya. |
| GET | `/api/v1/beasiswa/pengajuan` | Adm, SA | Daftar semua pengajuan. |
| PATCH | `/api/v1/beasiswa/pengajuan/:id/putuskan` | Adm, SA | Setujui / tolak pengajuan. |

> **Data pelamar (baru 28 Nov 2026, perbaikan walkthrough `c9c07b1` — D17):** setiap baris `GET /api/v1/beasiswa/pengajuan` membawa `pemohon_nim`, `pemohon_prodi`, `ipk` + `total_sks` (dihitung live dari nilai), dan `berkas: null` — **jujur: belum ada upload berkas**, tabel pengajuan tidak punya kolom berkas dan pengajuan tidak menerima file, jadi staf belum bisa memeriksa berkas sebelum memutuskan.

### 8.4 Modul Dokumen — Katalog Dokumen (G9/G14/G21/G22)

Katalog dokumen resmi kampus: peraturan, arsip, dokumen penjaminan mutu. **Live sejak 28 Nov 2026.**

| Method | Path | Peran | Deskripsi |
|---|---|---|---|
| GET | `/api/v1/dokumen` | Semua | Katalog dokumen (filter kategori). |
| GET | `/api/v1/dokumen/:id` | Semua | Detail satu dokumen. |
| POST | `/api/v1/dokumen` | Adm, SA | Tambah dokumen. |
| PATCH | `/api/v1/dokumen/:id` | Adm, SA | Ubah dokumen. |
| DELETE | `/api/v1/dokumen/:id` | SA | Hapus dokumen (super admin saja). |

### 8.5 Halaman Jurusan & Koleksi TIK (frontend saja — tanpa endpoint baru)

- **Halaman Jurusan** (`/jurusan`, `/jurusan/:slug`): halaman per jurusan (F1–F8 di direktori layanan) + seed 7 kelas + 8 pengumuman. Memakai data Akademik yang sudah ada — tidak ada endpoint backend baru.
- **Koleksi TIK** (`/repository/tik`): koleksi karya PKL/lab prodi TIK di Repository (seed 6 karya) — memakai endpoint Repository yang sudah ada (§7.9).

### 8.6 Yang masih berupa tautan (bukan endpoint) — batas yang jujur

Tidak semua layanan PNJ bisa diintegrasikan malam ini, dan dokumen ini tidak berpura-pura sebaliknya. Yang **tetap berupa tautan** di direktori layanan (bukan endpoint SuperPNJ):

- **Sistem nasional tanpa API/data yang bisa diakses:** SIMLITABMAS, SISTER Nasional, LAPOR!
- **Sistem kepegawaian/keuangan internal:** SIMPEG, SIMKEU, SISTER lokal, keuangan, kepegawaian.
- Situs milik unit (yang datanya tidak bisa diambil SuperPNJ) dan layanan yang butuh email asli.

Daftar lengkap klasifikasi 41 layanan non-terintegrasi (8 sebagian + 33 tautan, per-entry) ada di direktori layanan aplikasi (`services.ts`) — masing-masing dengan alasan kenapa tetap berupa tautan.

---

## 9. Automatisasi & MCP — memakai API dari program

Bagian ini adalah panduan, bukan implementasi. Bila Anda membangun bot, script pengingat, atau server MCP di atas SuperPNJ API, ikuti pola ini.

### 9.1 Prinsip

1. **Pakai kunci API (§3.2), bukan password.** Password dipakai manusia; program memakai kunci `spnj_…`. Kunci bisa dicabut tanpa mengubah password akun.
2. **Satu kunci per program.** Jangan pakai satu kunci untuk bot pengingat dan server MCP sekaligus — bila satu bocor, yang lain tetap aman.
3. **Simpan kunci di environment variable atau secret store** — jangan di kode, jangan di repo, jangan di URL, jangan di log.
4. **Hormati rate limit** (§6) dan cache data yang jarang berubah (daftar event, katalog buku).
5. **Sertakan `request_id` di log Anda** bila request gagal — itu yang mempercepat bantuan dari pengelola.

### 9.2 Contoh Python — cek tugas mendesak, kirim pengingat

```python
import os, requests

API = "https://api.ajsb.tech"
KEY = os.environ["SPNJ_API_KEY"]          # spnj_...
H = {"Authorization": f"Bearer {KEY}"}

r = requests.get(f"{API}/api/v1/dashboard", headers=H, timeout=10)
r.raise_for_status()
d = r.json()["data"]
for t in d["tugas_mendesak"]:
    print("TUGAS:", t["judul"], "deadline", t.get("deadline"))
```

### 9.3 Contoh curl — buat laporan dari script

```bash
KEY="spnj_..."   # dari environment, bukan ditulis di file
curl -s -X POST https://api.ajsb.tech/api/v1/laporan/ \
  -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: 550e8400-e29b-41d4-a716-446655440001' \
  -d '{"kategori":"kebersihan","lokasi":"Gedung A lantai 2","deskripsi":"Tempat sampah penuh."}'
```

### 9.4 Membungkus API sebagai server MCP

MCP (Model Context Protocol) adalah cara supaya asisten AI bisa memanggil API Anda lewat "tools". Pola yang disarankan:

1. **Satu tool per endpoint yang sering dipakai** (mis. `superpnj_dashboard`, `superpnj_cari_buku`, `superpnj_buat_laporan`, `superpnj_daftar_event`). Jangan mengekspos semua 153 operasi — pilih yang aman dan berguna.
2. **Kunci API disimpan di server MCP** (environment variable), bukan di klien. Klien MCP tidak pernah melihat kunci.
3. **Peran kunci = peran pemiliknya.** Bila server MCP memakai kunci milik mahasiswa, semua tool-nya hanya bisa melakukan hal-hal mahasiswa — otomatis, tanpa kode tambahan.
4. **Tool yang mengubah data** (buat laporan, ajukan peminjaman) harus meminta konfirmasi pengguna sebelum dieksekusi, dan memakai `Idempotency-Key` supaya tidak ganda bila dipanggil dua kali.
5. **Jangan mengekspos tool untuk:** ganti peran, buat/cabut kunci API, reset seed, dan endpoint admin — itu tetap lewat aplikasi web.

Contoh struktur (pseudocode, bukan implementasi jadi):

```
tools:
  - superpnj_dashboard:        GET /api/v1/dashboard
  - superpnj_cari_buku:        GET /api/v1/perpustakaan/buku?q=...
  - superpnj_buat_laporan:     POST /api/v1/laporan/ (konfirmasi dulu)
  - superpnj_daftar_event:     GET /api/v1/public/events
  - superpnj_transkrip:        GET /api/v1/akademia/transkrip
```

### 9.5 Webhook (rencana)

Webhook keluar (SuperPNJ memanggil URL Anda saat ada event: peminjaman disetujui, laporan selesai, event diterbitkan) **belum tersedia** di v1. Strategi lengkapnya ada di `openapi-integrasi.md` §8–§9. Bila Anda butuh notifikasi perubahan hari ini: polling endpoint yang relevan dengan interval wajar (mis. 5 menit) dan simpan `updated_at` terakhir yang Anda lihat.

---

## 10. Generate client / SDK dari spesifikasi OpenAPI

Spesifikasi mesin ada di `https://api.ajsb.tech/openapi/json`. Catatan: spesifikasi live **sudah mendeklarasikan `securitySchemes`** (`cookieAuth` + `bearerAuth`) tetapi **belum punya `components.schemas`** — generator akan membuat client dengan tipe longgar (any) untuk body respons sampai skema itu ditambahkan. Itu tidak menghalangi pemakaian; hanya membuat type-safety-nya lebih lemah.

**TypeScript — Eden (Elysia):**

```bash
# di repo frontend yang memakai Elysia Eden:
bun add -d @elysia/eden
# lalu: import { edenTreaty } from '@elysia/eden'
# const api = edenTreaty<typeof app>('https://api.ajsb.tech')
# await api.api.v1.dashboard.get({ headers: { cookie: ... } })
```

**Bahasa lain — OpenAPI Generator:**

```bash
# install: https://openapi-generator.tech
npx @openapitools/openapi-generator-cli generate \
  -i https://api.ajsb.tech/openapi/json \
  -g python \
  -o ./superpnj-client-python
```

Ganti `-g python` dengan `typescript-fetch`, `go`, `java`, `dart`, atau generator lain yang Anda butuhkan. Setelah generate, periksa apakah generator Anda sudah memakai `securitySchemes` dari spesifikasi (`cookieAuth`/`bearerAuth`); bila belum, tambahkan sendiri header `Authorization: Bearer <redacted>…` (atau cookie `__Host-sid`) di client hasil generate.

---

## 11. Changelog

| Tanggal | Perubahan |
|---|---|
| 28 Nov 2026 | **Perbaikan walkthrough 28 Nov (wave 1 + wave 2, HEAD `185bef9`, 194 commit):** defect organic walkthrough 8 role diperbaiki — "Mulai acara" (PATCH event terima `berlangsung` + token QR otomatis, `403c08d`); cabut kunci API pakai dialog in-app (`837f8b5`); tombol Setujui/Tolak pengelola + Batal pemilik di detail peminjaman (`279ae5e`); demo ormawa jadi Ketua HMTI + dedup dokumen + 14 karya seed berberkas PDF, migrasi 019 (`dfaa14e`); nilai terima nama + `GET /api/v1/akademia/nilai` per peran + `GET /api/v1/academic/kelas` untuk picker (`f907196`, `5b333a9`); rute verifikasi sertifikat + alias e-learning (`6bee28d`); role-gating form + validasi deskripsi basi + slot lewat + hapus dokumen in-app (`7c0d302`); notifikasi satu sumber + nama peminjam/pelapor ter-resolve + riwayat status kanonik (`c9c07b1`, `f9bf81f`); repository `?milik_saya=true` (`c9c07b1`); halaman Admin `/admin` super_admin (`5b333a9`); Scalar `persistAuth: false` + pin 1.85.0 + `embedSpec: true` + `isRusak` kata utuh (`185bef9`). **Spec: 133/162 → 126 path / 153 operasi** (alias `/api/v1/academic/*` disembunyikan dari OpenAPI, 11 operasi; +2 endpoint baru; per-tag: Akademik 12, Academia 15). Harness 1536/0 (backend 1353/0 + frontend 183/0, 79 file), typecheck 0/0, CI hijau 12x sejak perbaikan spike (run 46150965803). Walkthrough ulang 8 role dijadwalkan setelah deploy (belum dilakukan). |
| 28 Nov 2026 | **GraphQL API v2 (§13):** endpoint `POST /api/v2/graphql` — 69 query + 57 mutasi di semua modul, auth + RBAC sama seperti REST (cookie `__Host-sid` / Bearer `spnj_…`), throttle tulis + replay `Idempotency-Key` untuk mutasi. Di-merge ke master (HEAD `e5d84b0`, harness 1421/0, CI hijau) — **sudah di-deploy ke VPS** (live `a934293`, terverifikasi ~13.22 WIB). REST v1 tidak berubah (tetap 133 path / 162 operasi). |
| 28 Nov 2026 | **Sinkronisasi putaran 14:** spesifikasi live **134 path / 163 operasi** (terverifikasi langsung dari `/openapi/json`, ~08.55 WIB); modul §8 (Kunci API, Surat, Beasiswa, Dokumen) sudah live; 5 endpoint yang belum terdokumentasi ditambahkan (§7.3, §7.6, §7.12); spesifikasi live kini mendeklarasikan `securitySchemes`. Perbaikan CORS: preflight kini mengizinkan `Idempotency-Key` (`cff0024`) — POST peminjaman (B05) + registrasi event (E06) yang sempat gagal di browser kini jalan. |
| 28 Nov 2026 | **Dokumen API ini dibuat** — pertama kalinya ada dokumentasi API lengkap (sebelumnya hanya spesifikasi OpenAPI mentah + dokumen strategi integrasi). |
| 28 Nov 2026 | **Kunci API per-user** (LIVE — §3.2, §8.1): `spnj_…`, Bearer, role-scoped, tampil sekali, maks 5 aktif. Spesifikasi OpenAPI kini mendeklarasikan `securitySchemes` (cookie + bearer). |
| 28 Nov 2026 | **Modul baru (LIVE — §8):** Surat Keterangan (B7), Beasiswa (C2), Dokumen (G9/G14/G21/G22), halaman Jurusan (F1–F8), Koleksi TIK (D4). |
| 27 Nov 2026 | Rate limit publik diperbaiki: hook 60/menit/IP yang sempat bocor ke semua modul kini hanya di 2 route publik (`abe49f3`). |
| 27 Nov 2026 | Modul I E-Learning: Lab 2 JavaScript (CodeRunner) + eksekusi kode di browser; perbaikan keamanan eksekusi kode dosen. |
| 26–27 Nov 2026 | Modul F Perpustakaan, G Academia, H Repository, I E-Learning live (11 + 14 + 6 + 16 endpoint). |
| 26 Nov 2026 | API live di `api.ajsb.tech` (Cloudflare Tunnel) + frontend di `app.ajsb.tech`. |

---

## 12. Yang belum bisa diverifikasi di dokumen ini

> **Koreksi sync akhir (28 Nov 2026 ~02.00 WIB):** draft pertama dokumen ini sempat memakai path yang salah untuk Modul E/G/H/I (sertifikat, academia, repository, e-learning) — diambil dari nama route di kode, bukan dari path live. Semua sudah diperbaiki setelah dicocokkan ulang dengan `/openapi/json` live + penjaga peran di kode route + satu panggilan live (`GET /akademia/transkrip`). Bila Anda menemukan path yang tidak jalan, cek `/openapi/json` — itu sumber kebenaran terakhir.

Jujur soal batas dokumen ini — supaya tidak ada yang mengira sesuatu sudah pasti padahal belum:

1. **Modul §8 (dulu 'segera hadir')** — semuanya sudah live dan terverifikasi dari `/openapi/json` (126 path / 153 operasi, 28 Nov 2026 ~20.46 WIB). Yang masih berupa tautan (bukan endpoint) ada di §8.6.
2. **Contoh request untuk endpoint yang hanya bisa dipanggil dengan peran tertentu** (mis. `POST /events/` sebagai panitia) — body-nya diambil dari skema OpenAPI, tetapi tidak semuanya diuji live dengan akun peran tersebut (hanya contoh mahasiswa + beberapa contoh admin yang diuji live). Bila contoh tidak jalan, cek skema di `/openapi/json` — itu sumber kebenaran terakhir.
3. **Peran untuk `POST /peminjaman`** (mahasiswa + super_admin) — disimpulkan dari `reservation.create` di matriks RBAC + komentar kode (peminjam = diri sendiri). Penjaga route-nya tidak berhasil dibaca secara eksplisit saat penulisan dokumen ini.
4. **`GET /organisasi` dan `GET /organisasi/:id`** — di kode tidak ada penjaga peran eksplisit (hanya login); penyaringan dilakukan di service. Bila service ternyata mengembalikan organisasi untuk pengelola fasilitas juga, itu perilaku service, bukan penjaga route.
5. **Spesifikasi OpenAPI live sudah mendeklarasikan `securitySchemes`** (`cookieAuth` + `bearerAuth`) tetapi **belum punya `components.schemas`** — contoh di dokumen ini memakai bentuk respons yang terverifikasi dari live GET / skema route, bukan dari komponen OpenAPI.

---

## 13. GraphQL API v2

> **Status: di-merge ke master (HEAD `e5d84b0`, 28 Nov 2026) — harness 1421/0, typecheck 0/0, `check:boundaries` LOLOS, CI hijau. SUDAH di-deploy ke VPS (live `a934293`, terverifikasi 28 Nov 2026 ~13.22 WIB: `me` → Demo Mahasiswa, `events` → Workshop Public Speaking, tanpa auth → 401, GET → 404).** REST v1 **tidak berubah** dan tetap hidup berdampingan: v2 hanya menambah satu endpoint, tidak mengganti satu pun perilaku v1 (angka REST kini **126 path / 153 operasi** — berubah dari 133/162 oleh perbaikan walkthrough 28 Nov 2026, lihat §11).

Satu endpoint untuk semua modul — klien meminta tepat field yang dibutuhkan, tanpa banyak round-trip REST. Skema lengkap ada di kode (`apps/backend/src/graphql/schema.ts`, SDL via `buildSchema`, library `graphql` murni — tanpa server GraphQL tambahan) dan bisa diintrospeksi lewat POST (`{ __schema { ... } }`).

### 13.1 Endpoint & cara memanggil

- **Endpoint:** `POST https://api.ajsb.tech/api/v2/graphql` (hanya POST — `GET` ke path ini 404, sama seperti route tak dikenal).
- **Body:** JSON `{ "query": "...", "variables": {...}, "operationName": "..." }`. Query dibatasi **10.000 karakter** (lebih dari itu → 400).
- **Respons:** JSON `{ "data": {...}, "errors": [...], "request_id": "req_..." }` — `request_id` selalu top-level, sama seperti REST (§4). Bila ada error tapi sebagian data berhasil, respons tetap **200** dengan `data` parsial + `errors` (standar GraphQL). Bila operasi gagal total dan semua error punya satu status HTTP (mis. semua `FORBIDDEN`), status HTTP-nya mengikuti status itu (mis. 403).

```bash
# Query — dengan cookie sesi (sama seperti REST)
curl -s https://api.ajsb.tech/api/v2/graphql \
  -H 'content-type: application/json' \
  -H "cookie: __Host-sid=$COOKIE" \
  -d '{"query":"{ me { id nama activeRole } }"}'

# Query — dengan kunci API (Bearer, sama seperti REST §3.2)
curl -s https://api.ajsb.tech/api/v2/graphql \
  -H 'content-type: application/json' \
  -H 'authorization: Bearer spnj_...' \
  -d '{"query":"{ ping }"}'
# -> { "data": { "ping": "pong" }, "request_id": "req_..." }
```

### 13.2 Autentikasi & peran — sama persis seperti REST

- **Auth:** cookie sesi `__Host-sid` ATAU Bearer kunci API `spnj_…` — mekanisme yang sama (§3.1–§3.2): kunci API memakai peran aktif user saat ini, **tidak bisa ganti peran**, tidak bisa dipakai untuk seed-reset. Tanpa kredensial → **401** envelope REST (`{ "error": { "code": "UNAUTHORIZED" }, "request_id" }`).
- **RBAC:** setiap query/mutasi menegakkan peran yang sama dengan endpoint REST padanannya (§3.3, §7). Peran salah → error GraphQL dengan `errors[0].extensions.code = "FORBIDDEN"` (+ HTTP 403 bila data null). Scope/kepemilikan (mis. mahasiswa hanya melihat baris miliknya) ditegakkan service yang sama → 404, bukan 403 — sama seperti REST.
- **Kode error** memakai daftar tertutup yang sama seperti REST (§5): `VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT_DETECTED` / `QUOTA_FULL` / `DUPLICATE` (409), `INVALID_TRANSITION` (422), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500), `UPSTREAM_UNAVAILABLE` (503). Error parse → 400 `GRAPHQL_PARSE_FAILED`; error validasi skema (field tidak dikenal, dsb.) → 400 `GRAPHQL_VALIDATION_FAILED`; body tanpa `query` → 400 `VALIDATION_ERROR`.

### 13.3 Contoh

```graphql
# Jadwal kuliah minggu ini (mahasiswa hanya kelasnya — scope di service)
query {
  jadwalKuliah(page: 1, perPage: 20) {
    items { id mataKuliahNama dosenNama ruanganId hari jamMulai jamSelesai }
    meta { page perPage total totalPages }
  }
}

# Detail kelas + anggota (anggota organisasi juga bersarang: organisasiById { anggota { ... } })
query {
  kelas(id: "…") {
    id nama prodi angkatan
    waliKelas { id nama nidn }
    mahasiswa { id nama nim }
  }
}

# Mutasi — pinjam fasilitas (mahasiswa saja; bentrok -> 409 CONFLICT_DETECTED + alternatives)
mutation {
  createPeminjaman(input: {
    fasilitasId: "77777777-7777-4777-8777-777777777777"
    tanggal: "2026-12-01" jamMulai: "13:00" jamSelesai: "15:00"
    keperluan: "Rapat BEM" jumlahOrang: 20
  }) { id status tanggal jamMulai jamSelesai }
}

# Mutasi — buat laporan pengaduan (mahasiswa saja)
mutation {
  createReport(input: {
    kategori: kerusakan_fasilitas lokasi: "Gedung A Lt. 2"
    deskripsi: "AC ruang 201 mati"
  }) { id status createdAt }
}

# Mutasi — daftar event (mahasiswa; penuh -> waiting_list, bukan error)
mutation {
  registerForEvent(eventId: "…") { id status posisiAntrean }
}

# Error — peran salah
# { "data": { "createJadwal": null },
#   "errors": [{ "message": "…", "extensions": { "code": "FORBIDDEN" } }],
#   "request_id": "req_..." }   (HTTP 403)
```

### 13.4 Konvensi

- **Paginasi:** semua query list memakai argumen `page: Int = 1, perPage: Int = 20` dan mengembalikan `{ items: [...], meta: PageMeta! }` dengan `PageMeta { page, perPage, total, totalPages }` — cermin envelope REST `{ data, meta }` (§4).
- **Penamaan:** field GraphQL camelCase (`fasilitasId`, `jamMulai`, `tanggalJatuhTempo`); nilai enum memakai nama persis seperti REST (mis. `LaporanStatus`: `diajukan | diverifikasi | ditindaklanjuti | selesai | ditolak`). Pengecualian: `nilaiHuruf` tetap `String` (nilai mengandung `-`/`+`, mis. `A-`, `B+`); jawaban kuis dikirim sebagai JSON `String` (GraphQL tidak punya map arbitrer).
- **Rate limit mutasi:** setiap mutasi memakai satu slot write-throttle scope `graphql` — maks **100 mutasi/menit/user** (§6), lebih dari itu → 429 `RATE_LIMITED`. Query tidak di-throttle.
- **Idempotensi mutasi:** kirim header `Idempotency-Key: <kunci-unik>` pada mutasi — respons sukses disimpan 24 jam dan pemanggilan ulang dengan kunci sama mengembalikan respons tersimpan tanpa menjalankan mutasi lagi. Untuk `createPeminjaman`, `createReport`, dan `registerForEvent`, kunci diteruskan ke service REST yang sama (satu penyimpanan, tidak ganda).

### 13.5 Cakupan vs REST

**69 query + 57 mutasi** (dihitung dari SDL). Resolver memanggil service yang sama dengan REST — tidak ada logika bisnis baru.

| Modul | Query | Mutasi |
|---|---|---|
| Core | `ping`, `me`, `kalender`, `konflikKalender`, `dashboard`, `search`, `notifikasi`, `notifikasiUnreadCount` | `tandaiNotifikasiDibaca`, `tandaiSemuaNotifikasiDibaca` |
| A — Akademik | `jadwalKuliah`, `kelas`, `mataKuliah`, `tugas`, `pengumuman` | `createJadwal`, `updateJadwal`, `createTugas`, `setTugasStatus`, `createPengumuman` |
| B — Fasilitas | `fasilitas`, `fasilitasById`, `fasilitasAvailability`, `peminjaman`, `peminjamanById` | `createPeminjaman`, `decidePeminjaman`, `handoverPeminjaman`, `returnPeminjaman`, `cancelPeminjaman` |
| C — Pengaduan | `laporan`, `laporanById`, `laporanAnalitik` | `createReport`, `changeLaporanStatus`, `addLaporanUpdate` |
| D — Organisasi | `organisasi`, `organisasiById` (berisi `anggota`), `proker`, `prokerById` | `addMember`, `updateMember`, `createProker`, `updateProker`, `createTugasProker`, `updateTugasProkerStatus`, `submitProposal`, `decideProposal`, `createDokumentasi` |
| E — Event | `events`, `eventById`, `registrasiEvent`, `qrToken`, `rekapEvent`, `sertifikatSaya`, `sertifikatUnduhUrl` | `createEvent`, `updateEvent`, `publishEvent`, `registerForEvent`, `cancelRegistration`, `recordAttendance`, `createQrToken`, `rotateQrToken`, `revokeQrToken`, `issueCertificates` |
| F — Perpustakaan | `buku`, `bukuById`, `pinjamanBuku`, `pinjamanBukuById`, `usulanBuku` | `createBook`, `borrowBook`, `returnBook`, `markLostBook`, `suggestBook`, `decideSuggestion` |
| G — Academia | `presensiSesi`, `presensiSaya`, `nilaiSaya`, `nilaiKelas`, `transkrip`, `edomSaya`, `edomDosen`, `wisudaSaya`, `wisuda` | `recordPresensi`, `inputNilai`, `submitEdom`, `daftarWisuda`, `decideWisuda` |
| H — Repository | `karya`, `karyaSaya`, `karyaById`, `karyaUnduhUrl` (presigned URL) | `kurasiKarya` |
| I — E-Learning | `kursus`, `kursusDetail`, `materiKursus`, `kuisKursus`, `kuisById`, `hasilKuis`, `labKursus`, `labById`, `pengumpulanLab` | `createKursus`, `createMateri`, `jawabKuis`, `kumpulkanLab` |
| Surat (B7) | `suratSaya`, `suratList`, `suratById` | `ajukanSurat`, `putuskanSurat` |
| Beasiswa (C2) | `beasiswa`, `beasiswaById`, `pengajuanBeasiswaSaya`, `pengajuanBeasiswa` | `ajukanBeasiswa`, `putuskanPengajuanBeasiswa` |
| Dokumen | `dokumen`, `dokumenById` | `createDokumen`, `updateDokumen`, `deleteDokumen` |
| Admin | `accessLogs` | — |

**Tipe utama (137 tipe objek, 28 enum di SDL):** `Me`, `PageMeta`, `JadwalPola`, `KelasDetail`, `Tugas`, `Pengumuman`, `Fasilitas`, `Peminjaman`, `Laporan`, `OrganisasiDetail` (+ `AnggotaOrganisasi`, `Proker`), `Event` (+ `Registrasi`, `QrToken`, `Sertifikat`), `Buku`, `PinjamanBuku`, `UsulanBuku`, `Presensi`, `Nilai`, `Transkrip`, `Edom`, `Wisuda`, `Karya`, `KursusDetail`, `KuisDetail`, `Lab`, `PengumpulanLab`, `Surat`, `Beasiswa`, `PengajuanBeasiswa`, `Dokumen`, `Notifikasi`, `AccessLog`, `Dashboard`, `SearchResults`, `CalendarItem`. Enum mengikuti nilai REST, mis. `EventStatus { draft publikasi berlangsung selesai dibatalkan }`, `SuratStatus { diajukan diproses selesai ditolak }`, `OrganisasiJenis { MPM BEM HMJ UKM KSM BO SMPK }`.

### 13.6 Yang BELUM tercakup (jujur)

- **Query publik tanpa auth** (daftar event publik, verifikasi sertifikat): pra-cek `app.ts` mewajibkan auth di route `/api/v2/graphql` — keduanya tetap **REST-only** (`GET /api/v1/public/events`, `GET /api/v1/verify/...`).
- **Mutasi login/logout/switch-role/me dan manajemen kunci API** — tetap REST-only (dan cookie-only, §3.1–§3.2).
- **Upload file** (`createKarya` dengan file, foto pengaduan) dan **stream unduhan** (PDF surat/sertifikat, CSV rekap, lampiran laporan) — tidak ada padanan GraphQL; pengecualian `karyaUnduhUrl` (mengembalikan presigned URL, bukan stream). Laporan hanya membawa `fotoUrl` (key), tanpa field lampiran.
- **E-Learning sebagian:** `createKuis`, `createLab`, dan `nilaiPengumpulan` belum ada di v2 (baru `createKursus`, `createMateri`, `jawabKuis`, `kumpulkanLab`).
- **Jalur throttle 429 mutasi sengaja tidak dites** — menguji 101 mutasi akan menghabiskan kuota write-throttle user tes dan memperlambat harness; logikanya sama dengan scope lain yang sudah teruji.
- **Tes:** 53 tes GraphQL (8 spike transport/auth + 45 mutasi, di `apps/backend/src/graphql/graphql.test.ts` + `graphql-mutations.test.ts`) — query/mutasi per kelompok modul, RBAC 403, Bearer, replay idempotensi. Tes memakai sesi yang dibuat langsung di DB (bukan login HTTP — limiter login 10/menit/IP dipakai bersama semua file test).

---

*Dokumen ini ditulis dari spesifikasi OpenAPI live (126 path / 153 operasi, 28 Nov 2026 ~20.46 WIB) + kode backend di `apps/backend/src/` + dokumen strategi `openapi-integrasi.md`. Bila ada perbedaan antara dokumen ini dan `/openapi/json`, yang berlaku adalah `/openapi/json` + perilaku live.*
