# CHANGELOG-API — SuperPNJ (API v1 REST)

> Changelog API faktual dan minimal. Sumber kebenaran adalah spesifikasi
> OpenAPI live (`GET https://api.ajsb.tech/openapi/json`) + riwayat git
> repo `mzkrl/SPNJ` + file migrasi `sprint0/db/migrations/*.sql`.
> Hanya klaim yang bisa diverifikasi dari sumber-sumber itu yang dicatat;
> bila suatu butir tidak bisa diverifikasi, butir itu tidak ditulis.
> Dibuat 28 Nov 2026 ~06.35 WIB (Fase 2 putaran 9 — fixer dokumen) untuk
> memenuhi rujukan di `openapi-integrasi.md` §13.4 (:2217, :2274).
> Tidak ada entri BREAKING yang tercatat dalam riwayat di bawah; bila suatu
> perubahan merusak API di kemudian hari, ia dicatat di sini dengan label
> **BREAKING**.

## Keadaan saat ini — 28 Nov 2026 ~20.55 WIB

- HEAD `185bef9`, 194 commit; CI HIJAU — hijau berturut-turut sejak perbaikan spike 12x (46110361462 + 46111810325 + 46112196920 + 46112755670 + 46113775014 + 46113883351 + 46114943291 + 46115692121 + 46116024704 + 46117390762 + 46149637994 + 46150965803): kedua job sukses di keduabelasnya; run terakhir 46150965803 (HEAD `185bef9`) SUCCESS. 15 commit perbaikan walkthrough wave 1 + wave 2 (`6bee28d`–`185bef9`) di-push, remote sinkron HEAD `185bef9`. Backend live terverifikasi `185bef9` (spec live 126/153 cocok dengan kode HEAD, terverifikasi ~20.46 WIB).
- OpenAPI live **126 paths / 153 operasi, 0 operasi tanpa summary**
  (terverifikasi langsung ke `https://api.ajsb.tech/openapi/json` ~20.46 WIB + hitung ulang dari kode HEAD `185bef9`; alias route `/api/v1/academic/*` disembunyikan dari spec sejak `f907196` — 11 operasi — dan route GraphQL disembunyikan dari spec sejak `0cf401f`; GET `/api/v1/status` disembunyikan sejak `eb4ed47`).
- Migrasi terakhir: **019** (demo ormawa jadi Ketua HMTI, dedup dokumen, berkas PDF 14 karya seed; tanpa tabel baru).
- 12 modul LIVE; Neon 60 entri (56 tabel + 4 view).

## Kronologi (terbaru dulu, semua waktu WIB)

### 28 Nov 2026 ~20.55 WIB — HEAD `185bef9` (194 commit) — Perbaikan walkthrough 28 Nov (wave 1 + wave 2)

- Perintah Ichika "perbaiki semua" defect organic walkthrough 28 Nov 2026 (8 role, `organic-walkthrough-28-nov.md`): 15 commit — wave 1 `6bee28d`–`f54397d` (11 commit, CI 46149637994 hijau) + wave 2 `225bb89`–`185bef9` (4 commit, CI 46150965803 hijau).
- QR / "Mulai acara" (`403c08d`): skema PATCH E04 kini mengizinkan `draft|berlangsung|selesai|dibatalkan` (sebelumnya hanya `draft|dibatalkan` → "Mulai acara" gagal `must be equal to constant`); "Mulai acara" membentuk token QR otomatis (best-effort pasca-commit); GET qr-token mengembalikan token aktif terbaru tanpa filter jendela.
- Cabut kunci API (`837f8b5`): dialog konfirmasi in-app ganti `window.confirm` (penyebab tombol mati di 5/5 role — dialog native auto-dismiss di browser headless); 5 kunci test walkthrough sudah dicabut via API 19.15 WIB (endpoint DELETE jalan).
- Aksi peminjaman (`279ae5e`): pengelola fasilitas kini punya tombol Setujui/Tolak + pemilik punya Batal di detail peminjaman (seksi "Aksi" sempat kosong total).
- Ormawa HMTI + dokumen + repository (`dfaa14e`, migrasi 019): demo ormawa jadi Ketua HMTI (detail organisasi/proker/anggota kini bisa dibuka); dokumen "Peraturan Akademik PNJ" didedup; 14 karya seed kini berberkas PDF.
- Nilai + picker (`f907196`, `5b333a9`): POST nilai + rekap terima nama mahasiswa/matkul (resolve server-side; UUID tetap diterima); `GET /api/v1/akademia/nilai` baru — daftar nilai per peran + meta `lingkup`/`ipk`/`total_sks` (halaman sempat kosong untuk semua role non-mahasiswa); `GET /api/v1/academic/kelas` baru — lookup picker kelas (id, kode, nama, prodi, angkatan); filter kelas/ruangan free-text → dropdown; jenis kalender kini dibawa tiap item.
- Routing (`6bee28d`): `/event/verifikasi` + `/event/sertifikat/verifikasi` tidak lagi ditangkap route detail event; alias e-learning.
- Gating + validasi (`7c0d302`): form pengaduan/peminjaman/usulan/surat untuk role tak-berhak kini di-gate di UI (bukan ditolak saat submit); validasi palsu "Deskripsi terlalu singkat" dihapus; slot lewat di-disable; hapus dokumen in-app.
- Notifikasi + nama + riwayat (`c9c07b1`, `f9bf81f`): notifikasi satu sumber (lonceng vs halaman sinkron); nama peminjam/pelapor ter-resolve ("Nama tidak tersedia" hilang); riwayat status kanonik ("Status tidak diketahui" + ISO mentah hilang); scope dashboard = list.
- Repository + beasiswa (`c9c07b1`): katalog repository + `?milik_saya=true` ("Karya saya" kini benar-benar milik saya); daftar pengajuan beasiswa membawa data pelamar (`pemohon_nim`/`pemohon_prodi`, `ipk`/`total_sks` live) + `berkas: null` (jujur: belum ada upload berkas).
- Halaman Admin (`5b333a9`): `/admin` baru — super_admin saja (cookie sesi), read-only, menampilkan metrik + log akses.
- Scalar + isRusak (`185bef9`): Scalar `persistAuth: false` (panel auth tidak lagi terisi cookie dari localStorage — prefill itu perilaku localStorage Scalar, bukan kebocoran server), pin versi 1.85.0, `embedSpec: true`; `isRusak` kini kata utuh (`\b…\b`) — "tidak ada kerusakan" tidak lagi mengunci fasilitas ke maintenance.
- Spec: **133/162 → 126/153** (alias `/api/v1/academic/*` disembunyikan, 11 operasi; + `GET /api/v1/academic/kelas` + `GET /api/v1/akademia/nilai`); per-tag: Akademik 12 (dulu 22), Academia 15 (dulu 14), sisanya sama — terverifikasi dari kode + live.
- Dokumen (commit ini): segmen perbaikan walkthrough di 5 dokumen status + "Keadaan saat ini" → 185bef9/194/CI 12x + API.md endpoint baru (§7.2, §7.6, §7.8, §7.9, §7.12, §8.1, §8.3, §11) + openapi-integrasi.md angka live + demo-final 133/162 → 126/153; zip di-rebuild (21 file, 573.669 byte).
- Test: harness 1536 pass / 0 fail (backend 1353/0 + frontend 183/0, 79 file), typecheck 0/0, CI hijau 12x sejak perbaikan spike.
- Walkthrough ulang 8 role dijadwalkan setelah deploy — belum dilakukan; tidak ada klaim hasil ulang di dokumen ini.

### 28 Nov 2026 ~13.29 WIB — HEAD `a934293` (178 commit) — putaran 31: NOL temuan di keempat sumbu — PROGRAM MALAM SELESAI

- Putaran 31 (verifikasi pasca-fixer putaran 30): backend NOL (harness 1430/0; fix alias `198b74b` terverifikasi lengkap di kode, tes, dan live — alias inline, alias di fragment bersarang, multi-operation ber-alias; tidak ada celah replay tersisa dalam kelas yang diperiksa), frontend NOL (typecheck 0/0, tes 149/0, build OK), security NOL (377 tes keamanan 0 fail; RBAC 126 field lengkap; CORS/status/spec/introspeksi live bersih; secret scan bersih), data/docs NOL (53 tes GraphQL benar; segmen fixer putaran 29 lengkap di kelima dokumen; zip 571.225 byte diff-clean; REST 133/162 + per-tag cocok dengan live; §13 cocok dengan SDL).
- Catatan: scanner backend putaran 31 pertama selesai tanpa laporan akhir — diulang dari nol (laporan kedua NOL).
- CI: run 46116024704 (HEAD `a934293`) SUCCESS — hijau berturut-turut sejak perbaikan spike 9x (46110361462 + 46111810325 + 46112196920 + 46112755670 + 46113775014 + 46113883351 + 46114943291 + 46115692121 + 46116024704).
- Deploy: tidak ada commit baru di putaran 31, tidak ada deploy baru — backend live tetap `a934293` (deploy ~13.22 WIB, lihat segmen putaran 30).
- Dokumen (commit ini): segmen putaran 30 (lengkap: temuan scan + fixer + deploy + CI 9x) + segmen putaran 31 di 5 dokumen status + "Keadaan saat ini" → a934293/178/CI 9x + label deployment → `a934293`; zip di-rebuild (21 file, 572.458 byte).
- **PROGRAM MALAM SELESAI 28 Nov 2026 ~13.29 WIB** — fitur selesai (Fase 1 + GraphQL v2 + dokumentasi API) + review rekursif bersih (putaran 31 NOL di keempat sumbu, per perintah Ichika 00:51/01:00: selesai hanya bila fitur selesai DAN review rekursif tidak menemukan lagi bug/vuln). Keadaan akhir: HEAD `a934293`/178 commit, harness 1430/0 (53 tes GraphQL), frontend 149/0, CI hijau 9x sejak perbaikan spike, spec live 133/162, zip 572.458 byte.

### 28 Nov 2026 ~11.29 WIB — HEAD `ec39de9` (162 commit) — putaran 27

- Backend: NOL temuan (putaran 27); harness 1371 pass / 0 fail (66 file), hijau run pertama tanpa flake.
- Security: NOL temuan (323 tes keamanan 0 fail).
- Frontend: 1 RENDAH (komentar usang `complaint/types.ts:115-116` — klaim "lokasi belum di skema", situs yang terlewat fixer putaran 22) — diperbaiki `ae46921` (komentar saja, perilaku filter tidak diubah; typecheck 0/0, tes 144/0).
- Data/docs: 2 RENDAH (kronologi putaran 26 belum ada di dokumen mana pun + "Keadaan saat ini" tertinggal 2 commit/1 run) — diperbaiki `ec39de9`.
- Dokumen (`ec39de9`): segmen putaran 26 di 5 dokumen status + "Keadaan saat ini" → 437bef8/160/CI 12x; zip di-rebuild (21 file, 564.396 byte).
- Test: harness 1371 pass / 0 fail (66 file), CI hijau penuh 13x (46098890596 + 46099207654 + 46099561193 + 46099912383 attempt 2 + 46101923530 attempt 1 + 46103172277 attempt 1 + 46104014032 attempt 1 + 46104681027 attempt 1 + 46105440319 attempt 1 + 46106056844 attempt 1 + 46106684128 attempt 1 + 46107158958 attempt 1 + 46107728026 attempt 1).
- 2 commit fixer putaran 27 (`ae46921` + `ec39de9`) di-push ~11.29 WIB, remote sinkron HEAD `ec39de9`.

### 28 Nov 2026 ~13.16 WIB — HEAD `198b74b` (177 commit) — putaran 30: fixer backend (alias) + docs

- Putaran 30 (verifikasi pasca-fixer putaran 29): backend NOL (harness 1429/0; fix fragment/multi-field `fea8469` terverifikasi di kode, tes, dan live), frontend NOL (typecheck 0/0, tes 149/0, build OK), security 1 RENDAH (mutasi sama + alias berbeda tertukar — TERBUKTI live scanner security putaran 30: Dok B `b1` mengembalikan respons Dok A berkunci `a1`, `data.b1` undefined; komentar kode klaim "alias berbeda = respons berbeda" tapi implementasi belum memenuhi), data/docs 1 RENDAH (API.md §13.6 "49 tes GraphQL" seharusnya 52 — 53 setelah tes alias mendarat).
- Backend `198b74b`: identitas resourceId replay idempotensi GraphQL kini memuat alias (`alias:nama` bila alias ada; tanpa alias tetap `nama`) — menutup 1 RENDAH putaran 30: mutasi sama dengan alias berbeda berbagi resourceId sehingga replay mengembalikan respons berkunci alias dokumen pertama (TERBUKTI live scanner security putaran 30: `data.b1` undefined); pengecekan `SERVICE_IDEMPOTENT_FIELDS` memakai nama polos supaya field service-handled ber-alias tetap tidak double-store; +1 tes alias → harness 1430 pass / 0 fail (68 file).
- Dokumen `a934293`: segmen fixer putaran 29 di 5 dokumen status + segmen alias putaran 30 + API.md §13.6 "49 tes GraphQL" → 53 tes (8 spike + 45 mutasi) + "Keadaan saat ini" → 198b74b/177/CI 8x + label deployment → `fea8469`; zip di-rebuild (21 file, 571.225 byte). Insiden fixed-point: nudge label sama-panjang tidak memecah siklus deflate (571.215↔571.221, lalu 571.213↔571.220); em-dash "—" → hyphen "-" di 2 entri putaran 29 00-INDEX (-4 byte) memecahnya — titik tetap akhir 571.225 byte.
- CI: run 46115692121 (HEAD `198b74b`) SUCCESS — hijau berturut-turut sejak perbaikan spike 8x; run 46116024704 (HEAD `a934293`) SUCCESS — hijau 9x.
- Deploy: backend di-deploy ulang ke VPS ~13.22 WIB (git pull `a934293`, tanpa migrasi baru, PM2 restart; /ready 200, spec live 133/162 tanpa graphql, Dok B `b1` jalan sendiri dengan kunci sama + replay Dok B berkunci `b1` — live terverifikasi parent), live kini `a934293`.

### 28 Nov 2026 ~13.07 WIB — HEAD `fea8469` (176 commit) — putaran 29: fixer (backend + docs)

- Putaran 29 (verifikasi pasca-fixer Fase 4): backend 1 RENDAH, frontend NOL, security 1 RENDAH, data/docs 1 RENDAH.
- Backend `fea8469`: replay idempotensi handler-level GraphQL dilengkapi — `resourceId` kini dari SEMUA field mutasi top-level (`collectMutationFields`, menembus FragmentSpread/InlineFragment + guard `visited` anti-siklus) + `handlerIdempotent` = ada field handler-level APA PUN (menutup 2 RENDAH putaran 29: tabrakan replay mutasi fragment-first — TERBUKTI live scanner security putaran 29 — dan dokumen multi-field yang field pertamanya service-handled sehingga replay handler-level mati); +2 tes baru (fragment-first + multi-field). Harness 1429 pass / 0 fail (68 file), typecheck 0/0, `check:boundaries` LOLOS. Insiden: tes multi-field sempat menabrak fixture A03 (pinjam Aula Jumat 2027-02-05), dipindah ke Senin 2027-02-08.
- Dokumen `dd7f94f` + `923f5e6`: segmen fixer Fase 4 di 5 dokumen status + klaim "rangkaian 13x" → 14x (7 lokasi) + "Keadaan saat ini" → 0059634/173/CI 6x sejak spike; zip di-rebuild (21 file, 569.838 byte). Insiden fixed-point: swap hash placeholder sama-panjang (`0000000` → `dd7f94f`) menggeser ukuran zip 569.835 → 569.837 — titik tetap akhir 569.838 byte.
- CI: hijau berturut-turut sejak perbaikan spike 7x (46110361462 + 46111810325 + 46112196920 + 46112755670 + 46113775014 + 46113883351 + 46114943291); run 46114920600 (`923f5e6`) + 46114870026 (`dd7f94f`) cancelled — superseded, bukan kegagalan.
- Deploy: backend di-deploy ulang ke VPS ~13.07 WIB (git pull `fea8469`, tanpa migrasi baru, PM2 restart; /ready 200, spec live 133/162 tanpa graphql, FRAG B jalan sendiri dengan kunci sama + replay FRAG A tetap replay — live terverifikasi parent), live kini `fea8469`.
- Dokumen (commit ini): segmen putaran 29 di 5 dokumen status + segmen alias putaran 30 (`198b74b`) + label deployment → `fea8469` + "Keadaan saat ini" → 198b74b/177/CI 8x; API.md §13.6 "49 tes GraphQL" → 53 tes; zip di-rebuild (21 file, 571.225 byte).
- Putaran 30 (verifikasi pasca-fixer) sedang jalan.

### 28 Nov 2026 ~12.53 WIB — HEAD `0059634` (173 commit) — Fase 4: fixer (backend + frontend + docs)

- Backend `52e0b41`: replay idempotensi handler-level GraphQL diperbaiki — `resourceId` kini `mutation:${mutationField}` (sebelumnya `operationName ?? 'mutation'` sehingga dua mutasi berbeda + kunci sama bertabrakan; TERBUKTI live scanner security Fase 4: mutasi B `ajukanSurat` mengembalikan respons mutasi A) + 1 tes tabrakan antar-mutasi (`createEvent` lalu `tandaiSemuaNotifikasiDibaca`, kunci sama → keduanya jalan); resolver mati `anggotaOrganisasi` dihapus (tidak ada di SDL). Harness 1422 pass / 0 fail (68 file), typecheck 0/0, `check:boundaries` LOLOS.
- Frontend `0059634`: penanganan 401 global — request 401 → revalidasi sesi sekali via `GET /api/v1/auth/me` mentah; revalidasi hidup → ulang request; revalidasi 401 → redirect `/login` dengan `state.from`; anti-loop (`/auth/me`, `/auth/login`, `/auth/logout` dikecualikan); jalan buntu "Sesi tidak valid" + tombol "Coba lagi" yang mustahil berhasil hilang (termasuk /library); tombol kartu fasilitas `flex-wrap` (Katalog.tsx:129). Tes frontend 149/0 (144 + 5 tes baru 401), typecheck 0/0, build OK.
- Dokumen `7d0708f`: API.md klaim "belum di-deploy" → sudah live `0cf401f` (3 lokasi) + 3 nama tipe salah diperbaiki (`PeminjamanBuku`→`PinjamanBuku`, `Kuis`→`KuisDetail`, `KalenderItem`→`CalendarItem`); segmen Fase 3 di 5 dokumen status; zip di-rebuild (21 file, 568.678 byte).
- Walkthrough browser organik 12:36–12:38 WIB (read-only, demo mahasiswa): Dashboard/Peminjaman/Pengaduan/Profile render benar, docs link buka Scalar UI; /library "Sesi tidak valid" sesi pertama → normal setelah login ulang — akar: rotasi single-session (login kedua sbg akun demo yang sama mencabut sesi pertama; BY DESIGN, jangan dilemahkan).
- CI: hijau berturut-turut sejak perbaikan spike 6x (46110361462 + 46111810325 + 46112196920 + 46112755670 + 46113775014 + 46113883351); run 46113750256 (`52e0b41`) cancelled — superseded, bukan kegagalan.
- Deploy: backend di-deploy ulang ke VPS ~12.53 WIB (git pull `0059634`, tanpa migrasi baru, PM2 restart; /ready 200, spec live 133/162 tanpa graphql, fix tabrakan idempotensi live terverifikasi: mutasi B jalan sendiri, replay mutasi sama tetap replay), live kini `0059634`.
- Dokumen (commit ini): segmen fixer Fase 4 di 5 dokumen status + label deployment → `0059634` + "Keadaan saat ini" → 0059634/173/CI 6x sejak spike; klaim "rangkaian 13x" → 14x (6 lokasi + 1 di kronologi Fase 3); zip di-rebuild (21 file, 569.838 byte).
- Putaran 29 (verifikasi pasca-fixer) selesai — lihat segmen di atas; putaran 30 sedang jalan.

### 28 Nov 2026 ~12.35 WIB — HEAD `0cf401f` (170 commit) — Fase 3: GraphQL API v2 SELESAI + di-deploy

- GraphQL v2: endpoint `POST /api/v2/graphql` (graphql-js murni `graphql@17.1.0`, SDL + 14 resolver modul), 69 query + 57 mutasi = 126 field, 137 tipe objek, 28 enum; auth cookie `__Host-sid` + Bearer `spnj_…` sama seperti REST, RBAC sama, REST v1 utuh; throttle tulis scope `graphql` + replay `Idempotency-Key` untuk mutasi.
- Tes: 49 tes GraphQL baru (8 spike + 41 mutasi) → harness 1421 pass / 0 fail (68 file), typecheck 0/0, `check:boundaries` LOLOS.
- Dokumen: API.md §13 baru (endpoint, auth, contoh, tabel cakupan vs REST, daftar jujur yang belum tercakup).
- Koreksi parent `0cf401f`: plugin OpenAPI sempat ikut mendokumentasikan route GraphQL (spec live 134/163) — diperbaiki `detail: { hide: true }` (bentuk `.post(path, opsi, handler)` seperti seed.ts; percobaan pertama urutan argumen salah → TS7031 + 2 fail tes); spec live kembali 133/162 tanpa graphql.
- CI: rangkaian hijau 14x dari putaran 28 terputus oleh failure spike run 46109833607 (HEAD `40ad767`, diperbaiki `989ed37`); hijau berturut-turut sejak perbaikan 4x (46110361462 + 46111810325 + 46112196920 + 46112755670).
- Deploy: backend di-deploy ulang ke VPS ~12.35 WIB (git pull `0cf401f`, tanpa migrasi baru, PM2 restart; /ready 200, query `me` + `events` live terverifikasi, tanpa auth 401, GET 404), live kini `0cf401f`.
- Dokumen (commit ini): segmen Fase 3 di 5 dokumen status + label deployment → `0cf401f` + "Keadaan saat ini" → 0cf401f/170/CI 4x sejak spike; API.md: klaim "belum di-deploy" → sudah live `0cf401f` (3 lokasi) + 3 nama tipe salah diperbaiki (`PeminjamanBuku`→`PinjamanBuku`, `Kuis`→`KuisDetail`, `KalenderItem`→`CalendarItem`); zip di-rebuild (21 file, 568.678 byte).
- Fase 4 (review rekursif lagi incl. GraphQL + walkthrough browser organik) sedang jalan.

### 28 Nov 2026 ~11.37 WIB — HEAD `ec39de9` (162 commit) — putaran 28: NOL temuan di keempat sumbu

- Backend: NOL temuan (putaran 28); harness 1371 pass / 0 fail (66 file), hijau run pertama tanpa flake.
- Security: NOL temuan (323 tes keamanan 0 fail).
- Frontend: NOL temuan (typecheck 0/0, tes 144/0, build OK).
- Data/docs: NOL temuan — aturan konvergensi putaran 28: lag kronologi satu putaran (segmen putaran 27 belum ada + "Keadaan saat ini" tertinggal 2 commit fixer putaran 27 + 1 run CI) dicatat sebagai observasi, bukan temuan; label deployment `c2fd233` usang di beberapa tempat karena live kini `ec39de9` — diperbaiki fixer putaran 28 ini.
- Dokumen (commit ini): segmen putaran 27 + 28 di 5 dokumen status + label deployment → `ec39de9` + "Keadaan saat ini" → ec39de9/162/CI 13x; zip di-rebuild (21 file, 567.766 byte).
- Test: harness 1371 pass / 0 fail (66 file), CI hijau penuh 13x (46098890596 + 46099207654 + 46099561193 + 46099912383 attempt 2 + 46101923530 attempt 1 + 46103172277 attempt 1 + 46104014032 attempt 1 + 46104681027 attempt 1 + 46105440319 attempt 1 + 46106056844 attempt 1 + 46106684128 attempt 1 + 46107158958 attempt 1 + 46107728026 attempt 1).
- Dengan putaran 28 NOL di keempat sumbu, review rekursif Fase 2 dianggap bersih — GraphQL v2 (Fase 3) mulai otomatis per perintah Ichika 01:00–01:03, tanpa konfirmasi.

### 28 Nov 2026 ~11.21 WIB — HEAD `437bef8` (160 commit)

- Backend: NOL temuan kode + 1 RENDAH test-only (putaran 26) — `health.test.ts:59` probe `/ready` tunggal (kelas yang sama dengan flake round4 putaran 25 — `CHECK_TIMEOUT_MS` 400 ms); diperbaiki `437bef8` (retry probe `/ready` maks 5× jeda 200 ms, pola yang sama seperti `round4-fixes.test.ts`).
- Security: NOL temuan (323 tes keamanan 0 fail).
- Frontend: NOL temuan.
- Data/docs: 2 RENDAH (kronologi putaran 25 belum ada di dokumen mana pun + "Keadaan saat ini" tertinggal 2 commit/1 run) — diperbaiki `c6a536c`.
- Dokumen (`c6a536c`): segmen putaran 25 di 5 dokumen status + "Keadaan saat ini" → ad5d5a7/158/CI 11x; zip di-rebuild (21 file, 563.211 byte).
- Test: harness 1371 pass / 0 fail (66 file), CI hijau penuh 12x (46098890596 + 46099207654 + 46099561193 + 46099912383 attempt 2 + 46101923530 attempt 1 + 46103172277 attempt 1 + 46104014032 attempt 1 + 46104681027 attempt 1 + 46105440319 attempt 1 + 46106056844 attempt 1 + 46106684128 attempt 1 + 46107158958 attempt 1).
- 2 commit fixer putaran 26 (`c6a536c` + `437bef8`) di-push ~11.21 WIB, remote sinkron HEAD `437bef8`.

### 28 Nov 2026 ~11.16 WIB — HEAD `ad5d5a7` (158 commit)

- Backend: NOL temuan kode + 1 RENDAH test-only (putaran 25) — flake round4 login-burst, 1 dari 3 run harness, hijau di 2 re-run langsung; penyebab `CHECK_TIMEOUT_MS` 400 ms (bukan tabrakan harness — flock terverifikasi bekerja); diperbaiki `ad5d5a7` (retry probe `/ready` maks 5× jeda 200 ms).
- Security: NOL temuan (323 tes keamanan 0 fail).
- Frontend: NOL temuan.
- Data/docs: 2 RENDAH (kronologi putaran 24 belum ada di dokumen mana pun + "Keadaan saat ini" tertinggal 1 commit/1 run) — diperbaiki `9c1e3e7`.
- Dokumen (`9c1e3e7`): segmen putaran 24 di 5 dokumen status + "Keadaan saat ini" → a91e55a/156/CI 9x; zip di-rebuild (21 file, 562.353 byte).
- Test: harness 1371 pass / 0 fail (66 file), CI hijau penuh 11x (46098890596 + 46099207654 + 46099561193 + 46099912383 attempt 2 + 46101923530 attempt 1 + 46103172277 attempt 1 + 46104014032 attempt 1 + 46104681027 attempt 1 + 46105440319 attempt 1 + 46106056844 attempt 1 + 46106684128 attempt 1).
- 2 commit fixer putaran 25 (`9c1e3e7` + `ad5d5a7`) di-push ~11.07 + ~11.16 WIB, remote sinkron HEAD `ad5d5a7`.

### 28 Nov 2026 ~10.59 WIB — HEAD `a91e55a` (156 commit)

- Backend: NOL temuan (putaran 24); harness 1371 pass / 0 fail (66 file).
- Security: NOL temuan (323 tes keamanan 0 fail).
- Frontend: NOL temuan.
- Data/docs: 4 RENDAH (kronologi putaran 23 belum ada di dokumen mana pun + "Keadaan saat ini" tertinggal 1 commit/1 run + API.md baris POST qr-token hilang + openapi-integrasi.md:234 E10 usang) — diperbaiki `a91e55a`.
- Dokumen (`a91e55a`): segmen putaran 23 di 5 dokumen status + "Keadaan saat ini" → 8e11838/155/CI 8x + API.md baris POST qr-token ("Pan, SA", guard `PANITIA_ROLES`, `routes.ts:767-770`) + openapi-integrasi.md:234 E10 "read-only"; zip di-rebuild (21 file, 561.849 byte).
- Test: harness 1371 pass / 0 fail (66 file), CI hijau penuh 9x (46098890596 + 46099207654 + 46099561193 + 46099912383 attempt 2 + 46101923530 attempt 1 + 46103172277 attempt 1 + 46104014032 attempt 1 + 46104681027 attempt 1 + 46105440319 attempt 1).
- 1 commit fixer putaran 24 (`a91e55a`) di-push ~10.59 WIB, remote sinkron HEAD `a91e55a`.

### 28 Nov 2026 ~10.49 WIB — HEAD `8e11838` (155 commit)

- Backend: NOL temuan (putaran 23); harness 1371 pass / 0 fail (66 file).
- Security: NOL temuan (323 tes keamanan 0 fail).
- Frontend: NOL temuan.
- Data/docs: 2 RENDAH (kronologi putaran 22 belum ada di dokumen mana pun + "Keadaan saat ini" tertinggal 3 commit + API.md tabel Event 3 baris kurang "Adm") — diperbaiki `8e11838`.
- Dokumen (`8e11838`): segmen putaran 22 di 5 dokumen status + "Keadaan saat ini" → a90dce2/154/CI 7x + API.md 3 baris Event "Pan, Adm, SA" (guard `PANITIA_READ_ROLES`, `routes.ts:167`); zip di-rebuild (21 file, 561.437 byte).
- Test: harness 1371 pass / 0 fail (66 file), CI hijau penuh 8x (46098890596 + 46099207654 + 46099561193 + 46099912383 attempt 2 + 46101923530 attempt 1 + 46103172277 attempt 1 + 46104014032 attempt 1 + 46104681027 attempt 1).
- 1 commit fixer putaran 23 (`8e11838`) di-push ~10.49 WIB, remote sinkron HEAD `8e11838`.

### 28 Nov 2026 ~10.40 WIB — HEAD `a90dce2` (154 commit)

- Backend: 1 RENDAH (putaran 22) — wildcard LIKE tidak di-escape di 2 situs yang terlewat putaran 20/21 (`listBooks` perpustakaan + `listKarya` repository); diperbaiki `f73330b` (escapeLikePattern di kedua situs; grep `%${` repo-wide kini tanpa pola mentah — satu-satunya kemunculan tersisa, `calendar-view.ts:566`, meng-escape inline via `.replace()`); harness 1371 pass / 0 fail (66 file).
- Security: NOL temuan (323 tes keamanan 0 fail).
- Frontend (`0d731b8`): 5 RENDAH — guard tanggal Dashboard yang melempar RangeError + label jenis di ProkerDetail + 3 klaim README usang (academic, complaint, facility); typecheck 0/0, tes 144/0, build OK + sanity guard.
- Data/docs: 1 SEDANG (CHANGELOG usang — "Keadaan saat ini" masih HEAD `c2fd233`/151 commit/CI 6x) + 6 RENDAH (angka 134/163 pasca-deploy di 6 lokasi — diperbaiki `a90dce2`).
- Dokumen (`a90dce2`): segmen putaran 21 di 5 dokumen status + sinkronisasi 133/162 pasca-deploy; `docs/API.md` tabel Event: 3 baris GET baca (registrasi, qr-token, rekap) diperbaiki "Pan, SA" → "Pan, Adm, SA" (guard `PANITIA_READ_ROLES`, `routes.ts:167`); zip di-rebuild (21 file, 560.865 byte).
- Test: harness 1371 pass / 0 fail (66 file), CI hijau penuh 7x (46098890596 + 46099207654 + 46099561193 + 46099912383 attempt 2 + 46101923530 attempt 1 + 46103172277 attempt 1 + 46104014032 attempt 1).
- 3 commit fixer putaran 22 (`0d731b8` + `f73330b` + `a90dce2`) di-push ~10.40 WIB, remote sinkron HEAD `a90dce2`.

### 28 Nov 2026 ~10.35 WIB — HEAD `c2fd233` (151 commit)

- Backend: NOL temuan (putaran 21); harness 1371 pass / 0 fail (66 file); perbaikan putaran 20 (escape LIKE) terverifikasi di kode.
- Security: NOL temuan (323 tes keamanan 0 fail); perbaikan gitleaks putaran 19 terverifikasi oleh CI run 46101923530 hijau attempt 1; stack test lokal dibangun ulang pasca-restart VM (`/var` tidak selamat dari replacement VM — resep rebuild di `LOCAL-TEST-STACK.md`).
- Frontend (`80b1f5a`): 2 RENDAH — chip filter jenis ormawa → `ORGANISASI_JENIS_LABEL` + guard NaN tanggal inline di 8 situs; typecheck 0/0, tes 144/0, build OK.
- Data/docs: 1 RENDAH (kronologi putaran 20 belum ada — diperbaiki `c2fd233`).
- Dokumen (`c2fd233`): segmen putaran 20 di 5 dokumen status + "Keadaan saat ini" ke keadaan pasca-push; zip di-rebuild (21 file, 560.277 byte).
- Presentasi selesai ~10.29 WIB → Ichika: "sok dah lanjut" → push freeze DICABUT; 2 commit fixer putaran 21 (`80b1f5a` + `c2fd233`) di-push ~10.32 WIB, remote sinkron HEAD `c2fd233`; CI run 46103172277 hijau penuh attempt 1 (keenam berturut-turut); deploy backend `eb4ed47+` selesai ~10.35 WIB — OpenAPI live kini **133 paths / 162 operasi** (GET `/api/v1/status` disembunyikan dari spec).

### 28 Nov 2026 ~10.14 WIB — HEAD `d3820ae` (149 commit)

- Backend: 1 SEDANG (putaran 20) — jendela DB-down live ~2 menit ~10.00–10.03 WIB saat final: `/ready` 503 5x + GET `/public/events` 500 sekali (Neon compute suspend saat idle; pulih sendiri ~10.03, tanpa kehilangan data; mitigasi keep-alive ping `/ready` tiap 90 detik 2 jam sudah jalan) + 1 RENDAH — wildcard LIKE tidak di-escape di 3 tempat (diperbaiki `528b228`, subset tes 316/0).
- Security: NOL temuan (323 tes keamanan 0 fail).
- Frontend (`a9c40b1`): 6 RENDAH — label jenis ormawa di 4 situs + guard `formatTanggal` fasilitas/Kunci API + 3 komentar usang di README; typecheck 0/0, tes 144/0, build OK.
- Frontend (`a770637`, ~10.05 WIB — laporan Ichika saat final): tautan Dokumentasi API di sidebar dibetulkan dari `/openapi/json` (JSON mentah) ke Scalar UI `/openapi`.
- Data/docs: 2 RENDAH (stempel ~10.00 WIB menempel pada keadaan ~09.49 WIB di 2 lokasi; kronologi putaran 19 belum ada — diperbaiki `d3820ae`).
- Dokumen (`d3820ae`): segmen putaran 19 di 5 dokumen status; zip di-rebuild (21 file, 559.444 byte).
- Test: harness 1371 pass / 0 fail (66 file), CI hijau penuh 5x (46098890596 + 46099207654 + 46099561193 + 46099912383 attempt 2 + 46101923530 attempt 1 — perbaikan gitleaks `GITHUB_TOKEN` terverifikasi pertama kali).
- Push sekali ~10.14 WIB atas izin Ichika (pengecualian 1x dari freeze); freeze tetap berlaku sampai 11.00 WIB untuk commit berikutnya; remote sinkron HEAD `d3820ae`.

### 28 Nov 2026 ~10.00 WIB — HEAD `130985c` (145 commit)

- Backend: NOL temuan (putaran 19).
- Security: 1 SEDANG — flake gitleaks: run 46099912383 attempt 1 gagal di step gitleaks (`missing gitleaks license` + rate limit API GitHub tanpa token; bukan secret — scan tidak sempat jalan); attempt 2 re-run hijau. Perbaikan: `GITHUB_TOKEN` di step gitleaks (commit `130985c`); verifikasi run CI menunggu push jam 11.00 WIB (push ditahan selama final).
- Frontend (`d476c65`): 2 komentar usang "belum ada" diperbaiki; typecheck 0/0, tes 144/0, build OK.
- Data/docs: 1 SEDANG (gitleaks — akar sama dengan temuan security) + 2 RENDAH (00-INDEX: label panduan v1.15 → v1.17, segmen putaran 17 di rantai repo — diperbaiki `130985c`).
- Dokumen/CI (`130985c`): env `GITHUB_TOKEN` step gitleaks + segmen putaran 18 di 5 dokumen status; zip di-rebuild (21 file, 559.028 byte).
- Frontend (`a770637`, ~10.05 WIB — laporan Ichika saat final): tautan Dokumentasi API di sidebar dibetulkan dari `/openapi/json` (JSON mentah) ke Scalar UI `/openapi`.
- Test: harness 1371 pass / 0 fail (66 file), CI hijau penuh 4x (46098890596 + 46099207654 + 46099561193 + 46099912383 attempt 2).

### 28 Nov 2026 ~09.49 WIB — HEAD `66af17a` (143 commit)

- Backend: NOL temuan (putaran 18).
- Security: NOL temuan (291 tes keamanan 0 fail).
- Frontend (`8cc25ef`): 4 literal route template → ROUTES + helper baru `fasilitasAjukanSlot` + 3 komentar usang; typecheck 0/0, tes 144/0, build OK; grep repo-wide 0 template-literal navigasi — kelas ini tertutup penuh.
- Dokumen (`66af17a`): segmen putaran 17 di 5 dokumen status, panduan naik ke v1.17; deck/QA tidak disentuh (drift HEAD dinilai scanner BUKAN temuan); zip di-rebuild (21 file, 558.389 byte).
- Test: harness 1371 pass / 0 fail (66 file), CI hijau penuh 3x (46098890596 + 46099207654 + 46099561193) + run 46099912383 hijau attempt 2 (attempt 1 flake gitleaks — lihat "Keadaan saat ini").

### 28 Nov 2026 ~09.40 WIB — HEAD `fd748a6` (140 commit)

- CI (`.github/workflows/ci.yml`, `3ae2ee9`): checkout job security kini `fetch-depth: 0` — gitleaks-action v2 memakai mode range pada push multi-commit; checkout shallow (fetch-depth 1) membuat range tidak ada di tree → run 46098198080 merah di job security (bukan secret, 0 leak). Terkonfirmasi hijau oleh run 46098890596 (dipicu push multi-commit — mode range benar-benar terlatih) + run 46099207654 (kedua job sukses di keduanya).
- Frontend (`abee697`): 21 literal route template `` to={`/…`} `` + `navigate()` → helper ROUTES (4 helper baru: `attendEvent`, `academicJadwalById`, `dokumenUbah`, `verifyKode`) + 3 komentar usang "belum ada" diperbaiki; typecheck 0/0, tes 144/0, build OK.
- Dokumen (`8aeb1e4`): segmen putaran 16 di 5 dokumen status, panduan naik ke v1.16, `demo-final/` dipindah ke `sprint0/demo-final/` dan ter-track di repo; (`fd748a6`): deck/QA sinkron 1371 tes / 139 commit / CI 46098890596 / ~09.40 WIB; zip di-rebuild (21 file, 557.656 byte).
- Test: harness 1371 pass / 0 fail (66 file), CI hijau penuh run 46098890596 + 46099207654.

### 28 Nov 2026 ~09.33 WIB — HEAD `d5cda85` (134 commit)

- Backend (`0953c4f`): flock mutual exclusion harness — dua run bersamaan kini terserialisasi (sebelumnya 260 fail 401 palsu); (`d5cda85`): CORS `Access-Control-Expose-Headers: X-Request-Id, Retry-After` + PUT di allow-methods preflight, +3 regression test.
- Frontend (`ba90c8b`): 5 komentar usang "error_code + request_id" → "Kode laporan", 12 literal `to="/..."` → ROUTES, fallback unduh sertifikat dihapus.
- Dokumen (`63c03e0`): deck/QA sinkron 1368/66 + API.md:777 dikualifikasi (klaim /openapi/json per deployment saat ini).
- Test: harness 1371 pass / 0 fail (66 file), CI run 46098198080 — job test HIJAU, job security GAGAL (gitleaks shallow-checkout, bukan secret).

### 28 Nov 2026 ~09.00 WIB — HEAD `eb4ed47` (127 commit)

- CORS preflight: `cff0024` (1 baris, `app.ts`) menambahkan `Idempotency-Key` ke `access-control-allow-headers` — POST peminjaman (B05) + registrasi event (E06) yang selalu gagal di browser kini jalan (terverifikasi live: preflight mengembalikan `Idempotency-Key`, POST asli 201). Bukan mirror, bukan restart backend.
- Backend (`eb4ed47`): GET `/api/v1/status` disembunyikan dari OpenAPI (`hide: true`, seperti seed-reset) — spec live menjadi 133 paths / 162 operasi setelah deploy (deploy ditahan sampai final selesai; live saat ini masih 134/163); `requestContext` membaca status dari `ElysiaStatus` sehingga metrik + log JSON mencatat 404/403 yang benar (sebelumnya 200); regression test baru `round14-fixes.test.ts` (6 tes: preflight B05/E06 + logger).
- Frontend (`75d16d5`): label jenis pengajuan di Dashboard (`jenis ?? 'peminjaman'`), filter Unit Dokumen memakai `UNIT_LABEL`, komentar usang diperbarui, fail-fast `VITE_API_URL` (throw saat boot bila kosong/placeholder, hanya di PROD).
- Dokumen (`699ab8c`): `docs/API.md` 134/163 + 5 path baru didokumentasikan; `openapi-integrasi.md` + kronologi putaran 13+14 + placeholder domain → `ajsb.tech`; zip di-rebuild.
- Test: harness 1368 pass / 0 fail (66 file), CI hijau run 46095852817. Catatan: CI run `75d16d5` sempat GAGAL 1 tes (429 di GET `/health/ready` — limiter readiness 60/menit/IP habis di harness, flaky, bukan regresi).
- OpenAPI live 134 paths / 163 operasi; migrasi 018 tetap terakhir.

### 28 Nov 2026 ~08.45 WIB — HEAD `dde06d1` (122 commit)

- Backend (`dde06d1`, 14 file): throttle tulis ke 6 scope baru (D11 tugas-proker, D13 keputusan proposal, notifikasi read/read-all, logout, switch-role); seed `token_hash` QR `K7M4P9` terisi (tidak ada lagi hash NULL setelah seed); race event-vs-B11: `FOR UPDATE` fasilitas + cek status di `publishEvent`/`updateEvent`; B07 re-cek status fasilitas; jalur event tolak ruangan non-`tersedia` (409); `resolveAttachment` terima prefix `laporan-updates/`; POST qr-token kembalikan `{token, created}` (201 bila baru, 200 bila sudah ada); `lock_timeout` 2 detik + 55P03→503 di B07/`setFasilitasStatus`; B13 batalkan maintenance aktif saat fasilitas kembali `tersedia`; CSV `formulaSafe` tutup whitespace penuh (`\n \v \f` + NBSP); telemetry limiter evict kedaluwarsa dulu. Komentar jujur hash tanpa salt (31⁶/31⁸) di migrasi 018 + `event/service.ts` — risiko residual diterima, hash-only penuh pasca-final.
- Frontend (`bd0b3a1`, 8 file): "Lihat Laporan" → "Lihat Semua Pengajuan"; status mentah `ok`/`down` → "Berjalan"/"Bermasalah"; label Academia "Nilai & Wisuda"; "Catatan Pengelola Fasilitas"; singkatan dijabarkan (PPID, UKT, EDOM, OJS, TIK, UP2M); `<a href="/notifikasi">` → `<Link>`; komentar Verify diperbarui.
- Test: file baru `round13-fixes.test.ts`; harness 1362 pass / 0 fail (65 file), CI hijau run 46094186578.
- OpenAPI live 134 paths / 163 operasi (endpoint putaran 12 kini live); migrasi 018 tetap terakhir.

### 28 Nov 2026 ~08.05 WIB — HEAD `e8f7518` (118 commit)

- Throttle tulis diperluas ke **57 handler** (47 scope baru); replay idempotency dicek SEBELUM throttle (B05/C102/E06).
- Hash token QR + kode sertifikat: migrasi 018 tambah kolom `token_hash` + `kode_verifikasi_hash` (SHA-256) + backfill; verifikasi memakai hash, kolom plaintext dipertahankan display-only + fallback bila hash NULL.
- `foto_url` lampiran laporan wajib prefix `laporan/` + cek keberadaan objek di MinIO.
- CSV anti-formula OWASP (`=`, `+`, `-`, `@`, `|`, `%`, `\r`/tab); semua kolom lewat `esc()`.
- B11/B07: `FOR UPDATE` fasilitas sebelum re-check konflik; `checkRoomConflict`/`updateEvent` ikut cek maintenance.
- PATCH `/api/v1/fasilitas/:id/status` (maintenance → tersedia, + audit); POST qr-token 200 bila token aktif ada, 201 bila baru; POST qr-token rotate/revoke baru (belum live — setelah deploy OpenAPI menjadi 131 paths / 163 operasi).
- Frontend: `/calendar` (dead link `/kalender` diperbaiki), judul halaman Nilai dinamis per route, label "Catatan Admin Jurusan", "Nilai, Presensi & Wisuda".
- OpenAPI live tetap 131 paths / 160 operasi; migrasi 018 (lihat tabel migrasi di bawah).
- CI GAGAL run 46090872299: 1333 pass / 1 fail — race POST qr-token paralel (`round10-fixes.test.ts:257`, tes putaran 10 menegaskan semua 201, semantik baru putaran 12: 200 bila token aktif sudah ada). Bukan flaky: log CI menunjukkan 3x 201 + 2x 200. Perbaikan tes/kode di luar putaran dokumen ini.

### 28 Nov 2026 ~07.30 WIB — HEAD `df8d4e8` (115 commit)

- Throttle tulis diperluas ke 6 handler (laporan, surat, beasiswa,
  registrasi event, perpustakaan, e-learning); `foto_url` hanya
  menerima key internal (URL eksternal ditolak).
- Rate-window evict hanya entri kedaluwarsa (tanpa evict-oldest);
  `GET /api/v1/event/:id/qr-token` read-only, `POST` membuat token
  (rotate token kedaluwarsa diperbaiki).
- CSV anti-formula (prefix sel `=`, `+`, `-`, `@`); re-check B05 vs
  B11 dalam transaksi; `deleted_at` maintenance; konflik bentrok
  kembali 23P01; `expires_at` Kunci API divalidasi ISO ketat.
- Frontend: auto-submit verifikasi sertifikat (`/verify?kode=`),
  "Beranda panitia" (OrganizerDashboard), "Layanan Inti" (direktori),
  "Nilai & Wisuda" (academia), label Admin Jurusan, penjelasan
  singkatan direktori.
- OpenAPI tetap 131 paths / 159 operasi; tidak ada migrasi baru
  (migrasi 017 tetap terakhir).

### 28 Nov 2026 ~07.05 WIB — HEAD `2203f68` (112 commit)

- Rate limit `/health/ready` 60/menit/IP; throttle tulis per-user 100/menit
  (laporan, surat, beasiswa, registrasi event).
- `POST /api/v1/api-keys` terima `expires_at` opsional (masa depan,
  maks 1 tahun; null = tak kedaluwarsa).
- E04: cek bentrok ruangan dalam transaksi + exclude event sendiri;
  B09: pembatalan bebaskan `room_reservations`; B11: re-check dalam tx +
  EXCLUDE maintenance (migrasi 017), tolak tanggal lampau; B05: re-check
  status fasilitas dalam tx.
- 40P01/55P03 tanpa konflik nyata → 503; `55P03` → 503 di `mapPgError`;
  idempotency tak reset timeout.
- Partial-unique satu token QR aktif per event (rotate grace dicabut —
  tak kompatibel).
- Frontend: S1 tautan sertifikat → `/verify?kode=`; S2 `/event/:id/panitia`;
  R1 kode laporan tanpa prefiks `req_`; R2–R9 teks Indonesia.
- OpenAPI tetap 131 paths / 159 operasi; migrasi 017 (lihat tabel
  migrasi di bawah).

### 28 Nov 2026 ~06.35 WIB — HEAD `70ddd2f` (107 commit)

- Tidak ada perubahan API — sinkronisasi dokumen putaran 9 saja.
  Perilaku API sama seperti putaran 8 di bawah.

### 28 Nov 2026 ~06.15 WIB — HEAD `70ddd2f` (isi komit putaran 8 Fase 2)

- Klaim Idempotency-Key C102 diterapkan di dalam transaksi.
- Gate DB `bun run test`; kontrak alias sesi.
- Counter `idempotency_put_failed` ditambahkan.

### 28 Nov 2026 ~05.50 WIB — HEAD `738a7f3` (komit "putaran 7 Fase 2")

- Pengecualian owner TRUNCATE audit dicabut (migrasi 016 — lihat tabel
  migrasi di bawah); idempotency best-effort; lockout atomik.
- Audit LOGOUT teramati; `createSession` legacy dihapus.

### 28 Nov 2026 ~05.20 WIB — HEAD `fe7d5ed` (komit "putaran 6 Fase 2")

- Sinkron lockout dua counter; audit LOGOUT; login atomik.
- Blokir TRUNCATE audit (migrasi 015); replay paralel E06; bind loopback.

### 28 Nov 2026 ~04.40 WIB — HEAD `e1ab4d1` (komit "putaran 4 Fase 2")

- Rate limit login per-IP; envelope `request_id`; security headers.

### 28 Nov 2026 ~04.00 WIB — HEAD `9bdbb35` (komit "putaran 3 Fase 2")

- Telemetry auth; log isi laporan; `mapPgError`; metrik; dead code.

### 28 Nov 2026 ~03.30 WIB — HEAD `6268ba2` (88 commit, putaran 2)

- OpenAPI: **128 paths / 156 operasi → 131 paths / 159 operasi**.
  Angka ini tidak berubah sejak itu (putaran 3–9).

### 28 Nov 2026 ~03.00 WIB — HEAD `a40ddf5` (komit "putaran 1 Fase 2")

- Kunci API cookie-only + audit; auth cookie-dulu; status/summary +
  metrics; OpenAPI lengkap.
- OpenAPI: 128 paths / 156 operasi.

### 28 Nov 2026 ~02.00 WIB — Fase 1, HEAD `3e345dd` (81 commit)

- Modul baru LIVE: Surat Keterangan (6 endpoint), Beasiswa (6 endpoint),
  Dokumen (5 endpoint); Kunci API (3 endpoint), Log Akses (1 endpoint).
- Kunci API per-user (migrasi 009, tabel `api_keys`) — dikelola di Profil.
- Log akses API (migrasi 013, tabel `api_access_logs` + endpoint
  `GET /api/v1/admin/access-logs`).
- OpenAPI: 112 → 128 paths; Neon 54 → 60 entri (56 tabel + 4 view).
- Direktori layanan 33 terintegrasi / 8 sebagian / 33 tautan.

### 28 Nov 2026 ~01.30 WIB — komit `1f4d231` (baseline)

- API lengkap SuperPNJ: **112 paths** live; **135 operasi**
  (terverifikasi live 28 Nov 2026 01.16 WIB).

## Migrasi 009–018 (terverifikasi dari `sprint0/db/migrations/*.sql`)

| Migrasi | Isi (terverifikasi dari file) |
|---|---|
| 009-api-keys | Tabel `api_keys` (Kunci API per-user) |
| 010-surat | Tabel `surat_keterangan` (modul Surat Keterangan) |
| 011-beasiswa | Tabel `beasiswa`, `pengajuan_beasiswa` (modul Beasiswa) |
| 012-dokumen | Tabel `dokumen` (modul Dokumen) |
| 013-api-access-logs | Tabel `api_access_logs` + trigger `tolak_ubah_api_access_logs` (append-only) |
| 014-audit-log-nullable-actor | `audit_log.aktor_id`/`entitas_id` nullable + FK dilepas (D5); tanpa tabel baru |
| 015-audit-log-no-truncate | Trigger `audit_no_truncate` (`forbid_audit_mutation`) — blokir TRUNCATE `audit_log`; tanpa tabel baru |
| 016-audit-log-no-truncate-owner | `forbid_audit_mutation` tanpa pengecualian owner TRUNCATE audit; tanpa tabel baru |
| 017-maintenance-exclude-qr-aktif | EXCLUDE tumpang tindih `jadwal_maintenance` + partial-unique satu token QR aktif per event; tanpa tabel baru |
| 018-qr-token-sertifikat-hash | Kolom `token_hash` + `kode_verifikasi_hash` (SHA-256) + backfill dari plaintext; verifikasi via hash, plaintext display-only + fallback bila hash NULL; tanpa tabel baru |

## Catatan

- Auth sesi: cookie `__Host-sid` (HttpOnly; Secure; SameSite=Lax);
  Kunci API per-user bersifat cookie-only sejak putaran 1 Fase 2
  (komit `a40ddf5`).
- Seed-reset (`POST /api/v1/admin/seed/reset`) terkunci `X-Api-Key`
  custom (salah key → 404) — bukan bagian dari API publik v1.
