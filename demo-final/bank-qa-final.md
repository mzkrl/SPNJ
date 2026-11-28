# Bank Q&A Final — SuperPNJ, Final CSFEST 2026

> **Aturan menjawab (rumusan §16):** jawab singkat dulu (1–2 kalimat), baru tambah detail bila juri meminta. Jangan mengarang angka. Kalau tidak tahu, katakan "itu di luar scope prototype ini, dan ini yang kami rencanakan" — lebih baik daripada berbohong. Jangan defensif saat pertanyaan jebakan.
> Sumber: rumusan §16 (18 pertanyaan) — 12 di bawah ini adalah yang paling mungkin muncul di final, diperbarui dengan fakta Sprint 0/1 (1371 tes — 1371 pass / 0 fail, 66 file — Elysia 2 RC, repo private, tim 3 orang, 12 modul, OpenAPI live 133 paths / 162 operasi; per 28 Nov 2026 ~10.35 WIB, HEAD `c2fd233`, CI run 46103172277).

## 1. Kenapa tidak fokus satu track saja? Bukankah 12 modul sekaligus terlalu luas?

Karena akar masalahnya adalah fragmentasi — satu modul saja berarti menambah satu website lagi ke daftar yang sudah 20+ itu. Kami tetap mendalam di track yang dipilih (Academic adalah hero module kami — jadwal + konflik didemo paling dalam), dan 11 modul lain membuktikan integrasinya lewat satu data dan satu kalender. Scope bangunnya memang kedua belas modul; yang membedakan hanyalah kedalaman demonya.

## 2. Kenapa pilih ElysiaJS 2 yang masih Release Candidate — bukan versi stabil?

Karena tiga alasan yang kami ukur, bukan karena hype: (1) tim sudah memakai Elysia/Bun dan VPS + Postgres + MinIO sudah jalan di tangan Lead — stack yang dikuasai; (2) Elysia 2 paling hemat memori di antara opsi TypeScript, penting di VPS 2 GB yang sisa ~0,9 GB; (3) kami memitigasi risiko RC-nya — pin exact `elysia@2.0.0-rc.4` + lockfile, spike test E-01–E-08 lolos sebelum membangun, dan fallback ke Elysia 1.4.32 stabil sudah disiapkan dengan tenggat keras 26 Nov 12.00 WIB. RC-nya diakui, bukan disembunyikan.

## 3. Kenapa bukan Supabase / Firebase / BaaS — kan lebih cepat?

Karena tiga hal: (1) Lead belum pernah memakai Supabase dan tim lebih menguasai bare-metal PostgreSQL yang di-Docker-kan sendiri — stack yang dikuasai menang atas stack yang cepat dipasang tapi tidak dipahami; (2) data kampus sebaiknya tetap di server sendiri (Postgres + MinIO self-hosted di VPS) tanpa tergantung akun SaaS luar saat demo; (3) kebutuhan kami spesifik (EXCLUDE constraint, trigger audit append-only, advisory lock) yang lebih mudah di Postgres langsung daripada lewat abstraksi BaaS. BaaS bukan dilarang — hanya bukan pilihan untuk tim dan kebutuhan ini.

## 4. Bagaimana kalau 10.000 mahasiswa memakai bersamaan? Apakah ini scalable?

Jujur: prototype ini cukup untuk demo dan pilot satu jurusan — Elysia 2 + Postgres/MinIO di VPS 2 GB + frontend di Vercel (app.ajsb.tech; mirror statis Cloudflare Pages). Untuk skala kampus, yang perlu ditambah adalah caching, pagination, dan pembatasan per peran — semuanya sudah disiapkan di arsitektur modular kami (pool koneksi maks. 5, indeks 79 buah — 77 `CREATE INDEX` + 2 `CREATE UNIQUE INDEX` di `database-schema.sql`, dihitung 28 Nov 2026 — rate limit login). Kami tidak mengklaim prototype ini sudah siap untuk 10.000 pengguna serentak; klaim kami adalah arsitekturnya tidak perlu ditulis ulang untuk naik kelas.

## 5. Bagaimana keamanan data mahasiswa dijamin?

Empat lapis: (1) auth session cookie `__Host-sid` + RBAC 7 peran — mahasiswa hanya melihat data kelasnya dan miliknya; (2) database menegakkan sendiri — audit log append-only via trigger + REVOKE, seed-reset terkunci `X-Api-Key` (salah key → 404, bukan 403, supaya keberadaannya tidak bocor); (3) password bcrypt cost 10 dan rate limit login; (4) demo ini memakai data fiktif sepenuhnya — tidak ada data mahasiswa asli dan tidak ada kredensial asli yang diminta. Kelemahan yang kami akui: Sentry tidak dipasang (VPS tidak cukup RAM) — penggantinya log JSON + ring buffer error + alert Discord.

## 6. Bagaimana cara kerja anti-bentroknya — dan apa buktinya?

Tiga lapis: UI menampilkan slot terisi, service pengecekan menolak sebelum simpan, dan `EXCLUDE USING gist` di Postgres yang membuat bentrok mustahil lolos walau dua orang mengajukan bersamaan. Buktinya diuji: dua INSERT paralel yang tumpang tindih menghasilkan tepat 1 sukses + 1 konflik (23P01), sedangkan booking bersebelahan keduanya lolos. Dan di demo tadi, percobaan pinjam di jam kuliah langsung ditolak dengan slot alternatif — bukan sekadar pesan error.

## 7. Ini kan cuma CRUD dengan tampilan bagus?

CRUD-nya memang ada — tapi nilainya ada di aturan di antara CRUD itu: satu kalender yang mencegah bentrok, status pengaduan yang terlacak dengan audit log dan notifikasi, dan RBAC yang membedakan apa yang bisa dilihat tiap peran. Itu yang kami demokan: bukan form-nya, melainkan apa yang terjadi saat aturan dilanggar — penolakan bentrok, jejak audit, dan notifikasi yang sampai ke orang yang tepat.

## 8. Kenapa tidak langsung integrasi dengan SIAK asli?

Karena kami tidak punya akses resmi ke sistem produksi, dan tidak seharusnya punya dalam hackathon. Arsitektur kami API-first: model data kami selaras dengan entitas SIAK (mahasiswa, mata kuliah, jadwal, ruangan), dan OpenAPI 3.1 kami (**133 paths / 162 operasi live**) adalah kontrak integrasinya — sehingga Fase 2 adalah impor data + SSO, bukan tulis ulang. Roadmap Fase 1–3 kami tulis sebagai rencana, bukan klaim — posisi kami pelengkap, bukan pengganti SIAK/e-learning/SPIRIT dalam semalam.

## 9. Tim kalian cuma 3 orang — bagaimana bisa membangun 12 modul dalam 2 hari?

Karena kami tidak membangun 12 aplikasi — kami membangun 1 core (auth, dashboard, kalender terpadu, design system) dan 12 modul di atas data yang sama, dalam 1 repo dengan 151 commit yang kecil dan berpesan jelas (per 28 Nov 2026 ~10.35 WIB, HEAD `c2fd233`). Bukti kerjanya bisa diperiksa: 1371 tes (1371 pass / 0 fail, 66 file; CI run 46103172277, HEAD `c2fd233`), 60 entri Neon (56 tabel + 4 view), OpenAPI live 133 paths / 162 operasi, dan gate typecheck, build, spike test, endpoint test hijau; CI hijau — 1 fail race POST qr-token putaran 12 sudah diperbaiki di putaran 13 (lihat CHANGELOG-API.md). Kecepatan itu datang dari satu core yang dipakai ulang, bukan dari memotong kualitas.

## 10. Apa rencana setelah hackathon — dan bagaimana kalau UPATIK/pimpinan menolak?

Rencana tiga fase: Fase 1 (selesai) prototype 12 modul; Fase 2 pilot di Jurusan TIK dengan jadwal resmi + umpan balik; Fase 3 integrasi SSO/API resmi bila UPATIK mengizinkan — kami tidak menjanjikan adopsi kampus dalam seminggu. Kalau pimpinan menolak, itu risiko nyata dan sudah kami antisipasi: posisi kami pelengkap, bukan pengganti, sehingga prototype ini tetap berguna sebagai bukti konsep dan bahan diskusi — dan semua keputusan arsitektur kami dibuat agar bisa diaudit UPATIK. Penolakan tidak membuat pekerjaan ini sia-sia.

## 11. Modul E-Learning kalian katanya ada VPL — apakah kodenya benar-benar dieksekusi?

Jujur — **sebagian**. Lab kami adalah VPL-lite — mahasiswa submit kode sebagai teks, dosen yang menilai (0–100 + komentar). Yang **baru** sejak 27 Nov 2026 sore: tombol "Jalankan" mengeksekusi kode **di browser** (client-side, bukan di server) — JavaScript via Web Worker (instan), Python via Pyodide yang dimuat malas dari CDN (unduhan pertama ±12,5 MB, sekali saja). Tidak ada runner/sandbox **server-side** — alasannya: runner butuh isolasi proses dan memori yang tidak muat di VPS 2 GB — dan penilaian akhir tetap dosen. Yang **otomatis** selain itu adalah kuis pilihan ganda (auto-grade saat submit; kunci jawaban tidak pernah dikirim ke mahasiswa). Jadi kalau ditanya "apakah ini VPL?", jawabannya: "VPL-lite — submit + dinilai dosen, plus eksekusi di browser untuk JavaScript & Python; bahasa lain dan evaluasi otomatis penuh adalah roadmap." Jalur Python (Pyodide) SUDAH terverifikasi live di browser sungguhan 27 Nov 2026 (klik Jalankan → output 30). Satu hal yang justru menguntungkan kami: kursus Moodle asli PNJ yang kami cek 27 Nov 2026 kebanyakan cuma berisi RPS + forum Announcements — TI-Algoritma & Pemrograman dan TI-Sistem Operasi tidak punya kuis/tugas/VPL sama sekali — sedangkan kursus yang sama di SuperPNJ sudah punya materi terstruktur, kuis auto-grade, dan lab. Kami lebih lengkap dari aslinya.

## 12. Data demo kalian — IPK 3,63 itu dari mana? Apakah datanya nyata?

Semuanya **data demo fiktif** (seed), bukan data mahasiswa asli — tidak ada NIM, nilai, atau nama asli yang dipakai. IPK demo **3,63** (18 SKS) berasal dari 6 nilai yang disebar ke 6 mata kuliah CCIT 1 A yang berbeda (Algoritma & Pemrograman, Pancasila, Bahasa Inggris untuk TIK, Pendidikan Agama, Matematika Diskrit, Organisasi & Arsitektur Komputer — tersebar di 6 semester 2024/2025-ganjil s.d. 2026/2027-genap; 8 mata kuliah di-seed, 6 di antaranya bernilai). Angka lain yang bisa dicek juri di aplikasi: kuis E-Learning nilai **80**, lab dinilai **85**, 8 buku perpustakaan, 12 karya tampil di katalog publik (6 Modul H + 6 Koleksi TIK D4); +1 diajukan +1 ditolak di luar katalog publik, 1 wisuda diajukan. Kalau juri mengubah data demo lewat seed-reset, angka-angka ini berubah — itu wajar, karena ini data seed, bukan data produksi.

---

## Cadangan (bila ditanya di luar 10 di atas)

- **"Fitur X belum jalan, ya?"** → "Betul, [fitur X] ada di P2 dan kami potong demi menjaga alur demo tetap utuh. Daftar potongnya ada di README — kami memilih menyelesaikan alur utama daripada setengah menyelesaikan semuanya."
- **"Apa bukti masalah ini benar ada?"** → "Riset publik: 20+ layanan aktif terverifikasi dan 63 host di bawah pnj.ac.id terdaftar, dari 74 layanan yang kami inventarisasi — plus Peta Jalan Reformasi Birokrasi PNJ 2017 yang sudah merencanakan layanan terpadu dan belum terwujud sampai 2026. Dan kami mahasiswa TIK PNJ sendiri yang mengalami alur itu setiap hari."
- **"Kenapa repo-nya private?"** → "Selama pembangunan kami kunci dulu; Juknis meminta repo publik atau akses untuk panitia/juri — akses itu kami berikan saat submit. Isi repo bisa diperiksa: 151 commit (per 28 Nov 2026 ~10.35 WIB, HEAD `c2fd233`), README lengkap, dan tidak ada data mahasiswa asli di dalamnya."
- **"Apa yang paling sulit / apa yang kalian pelajari?"** → Jawab dengan satu kesulitan nyata dari sprint (mis. macro `role` ganda di Elysia 2 rc.4 yang meruntuhkan semua test backend, atau rotasi sesi yang mencabut cookie fixture saat 75 test complaint dibuka) + apa yang diubah karena itu. Kejujuran di sini justru menaikkan nilai.
