# Outline Deck Final — SuperPNJ, Final CSFEST 2026

> **Final: Sabtu, 28 Nov 2026, 09.00 WIB — 20 menit/tim:** 8–10 menit paparan + live demo, 5–7 menit Q&A, 3 menit transisi. **Target: demo 8 menit, Q&A 6 menit, transisi 3 menit, buffer 3 menit.**
> **10 slide.** Satu orang bicara saat demo (Lead), satu orang mengoperasikan aplikasi. Slide 5 adalah layar aplikasi — bukan slide.
> Sumber angka: `rumusan-awal-akhir.md` §2.1, §15, §19.1; `inventaris-layanan-pnj.md`; `sprint0/` (hasil akhir: harness **1371 tes (1371 pass / 0 fail, 66 file)** (CI run 46103172277, HEAD `c2fd233`), terverifikasi 28 Nov 2026 ~10.35 WIB; **151 commit**, HEAD `c2fd233` per 28 Nov 2026 ~10.35 WIB, repo `mzkrl/SPNJ`; OpenAPI live **133 paths / 162 operasi**, Neon **60 entri (56 tabel + 4 view)**, direktori **28 terintegrasi / 7 sebagian / 33 tautan dari 68 fungsi distinct** (33/8/33 per-entri)).

## Slide 1 — Judul (0:00–0:30, 30 detik)

- **Judul:** SuperPNJ — Satu Portal untuk Semua Urusan Kampus.
- **Subjudul:** Hackathon CSFEST 2026 · Politeknik Negeri Jakarta · Tema: "Innovating Integrated Digital Solutions for Better Campus Life".
- **Isi:** Nama tim + anggota · link demo + QR ke demo · link repo GitHub.
- **Catatan pembicara:** Sapa juri singkat, langsung ke masalah. Jangan membaca subjudul kata per kata.

## Slide 2 — Masalah: satu hari mahasiswa = 6–8 titik sentuh (0:30–1:30, 1 menit)

- **Judul:** "Satu hari mahasiswa = 6–8 titik sentuh."
- **Isi:** Peta portal PNJ yang terverifikasi dari riset publik — **20+ layanan aktif terverifikasi, 63 host di bawah pnj.ac.id terdaftar** (dari 74 layanan yang diinventarisasi).
- **Bukti fragmentasi (pilih 3 yang paling kuat):** presensi = **4 sistem**, wisuda = **4 touchpoint**, cek nilai/marksheet = **3+ sistem** (pernah dieksploitasi insiden phishing marksheet, Jan 2026), surat mahasiswa = 3 pintu, BEM = 4 identitas web.
- **Kutipan persona:** Rani, mahasiswa TI-3A — "cek jadwal, pinjam lab, lapor AC rusak, daftar seminar: empat website, empat login."
- **Fakta pancingan:** Peta Jalan Reformasi Birokrasi PNJ 2017 sudah merencanakan layanan terpadu untuk Okt 2017–Mar 2018 — **tahun 2026 layanan masih terpisah**. SuperPNJ mewujudkan rencana yang tertunda itu.
- **Catatan pembicara:** Tunjukkan peta, bukan daftar panjang. Satu kalimat kunci: "Masalahnya bukan tidak ada sistem — masalahnya terlalu banyak sistem yang tidak bicara satu sama lain."

## Slide 3 — Solusi: satu login, satu dashboard, dua belas modul (1:30–2:30, 1 menit)

- **Judul:** Satu Portal, Dua Belas Modul, Satu Kalender.
- **Isi:** Satu login → satu dashboard "Hari Ini" → 12 modul: **Akademik, Fasilitas, Pengaduan, Organisasi, Event, Perpustakaan, Academia, Repository, E-Learning, Surat Keterangan, Beasiswa, Dokumen** — berbagi satu data dan satu kalender.
- **Diagram:** 1 gambar — Core (auth/RBAC, notifikasi, audit log, kalender terpadu) di tengah, 12 modul di sekelilingnya.
- **Kalimat kunci:** "Satu cerita, dua belas modul — cek jadwal → pinjam lab → lapor AC → daftar event → presensi QR → sertifikat → pinjam buku → cek IPK → kerjakan kuis. Semua dalam satu alur, tanpa login ulang."
- **Bukti cakupan (1 baris):** Direktori `/layanan` memetakan 74 layanan PNJ — **28 terintegrasi / 7 sebagian / 33 tautan dari 68 fungsi distinct** (33/8/33 per-entri; 6 entri duplikat: SIAK, BEM ×3, Wisuda Online + Portal Mahasiswa lama kini via SPIRIT, PUTOI/PUTI).
- **Catatan pembicara:** Jangan menjelaskan tiap modul satu per satu — demo yang akan menunjukkannya. Slide ini hanya peta jalan demo.

## Slide 4 — Arsitektur: modular monolith yang bisa dijelaskan (2:30–3:30, 1 menit)

- **Judul:** Satu Repo, Satu Deploy, Satu Database — Modular Monolith.
- **Isi:** Backend **ElysiaJS 2 (2.0.0-rc.4, pin exact) + Bun** · Frontend **React + Vite SPA di Vercel (app.ajsb.tech) + mirror Cloudflare Pages (statis saja)** · **PostgreSQL + MinIO self-hosted di VPS** (2 GB) · ORM **Drizzle** (pool maks. 5) · OpenAPI 3.1 (**133 paths / 162 operasi live**) sebagai kontrak integrasi.
- **Aturan batas modul L1–L6 (sebut 1 baris):** tidak ada akses tabel lintas modul langsung; efek samping hanya lewat service publik / domain event.
- **Aturan bentrok (1 baris):** satu service pengecekan + `EXCLUDE USING gist` di database — bentrok ditolak di DB, bukan hanya di UI.
- **Catatan pembicara:** Satu slide, satu diagram + 4 poin. Jangan masuk ke detail kode — detail ada untuk Q&A.

## Slide 5 — LIVE DEMO (3:30–11:30, 8 menit — BUKAN slide)

- **Isi:** Layar aplikasi. Ikuti `naskah-demo-8-menit.md` menit-per-menit (login Rani → dashboard → **hero Academic**: jadwal + ubah jadwal dosen + penolakan bentrok → pinjam lab + approve → lapor AC → daftar event → QR check-in live → sertifikat + verifikasi publik → audit log + notifikasi).
- **Catatan pembicara:** Pembicara bicara, operator mengklik. Kalau satu langkah gagal: jangan debug — lanjut ke langkah berikutnya, "bagian ini ada di video backup".

## Slide 6 — Hero deep-dive: kenapa Academic (11:30–12:30, 1 menit — setelah demo)

- **Judul:** Momen Pembeda: Kalender yang Menolak Bentrok.
- **Isi:** Ulangi momen bentrok dari demo dalam 1 gambar (percobaan pinjam di jam kuliah → ditolak + slot alternatif). Tiga lapis perlindungan: (1) UI menampilkan slot terisi, (2) service pengecekan sebelum simpan, (3) `EXCLUDE` constraint di Postgres — bentrok tidak mungkin lolos walau dua orang mengajukan bersamaan (uji paralel: 1 sukses + 1 konflik 23P01).
- **K-02 (1 baris):** Dosen boleh mengubah jadwal — sistem mencatat perubahan + alasan dan memberi tahu mahasiswa (bukan melarang, tapi mempertanggungjawabkan).
- **Catatan pembicara:** Ini jawaban untuk "apa bedanya dengan CRUD biasa" — nilainya ada di aturan di antara CRUD itu.

## Slide 7 — Bukti kualitas: angka yang bisa diperiksa (12:30–13:30, 1 menit)

- **Judul:** Bukan Klaim — Ini Buktinya.
- **Isi (angka dari repo, semua terverifikasi):**
  - **1371 tes (1371 pass / 0 fail, 66 file)** (CI run 46103172277, HEAD `c2fd233`) — `bun test` dengan fixture harness di GitHub Actions (Postgres + MinIO sebagai service), terverifikasi 28 Nov 2026 ~10.35 WIB. 0 fail — race POST qr-token putaran 12 sudah diperbaiki di putaran 13 (semantik 200/201 ditegaskan di tes).
  - **60 entri Neon** (56 tabel live — 50 di `database-schema.sql` paket + 6 dari migrasi 009–018 (015 tanpa tabel baru: trigger `audit_no_truncate` — blokir TRUNCATE audit; 016 tanpa tabel baru: `forbid_audit_mutation` — cabut pengecualian owner TRUNCATE audit; 017 tanpa tabel baru: EXCLUDE maintenance + partial-unique satu token QR aktif/event; 018 tanpa tabel baru: kolom `token_hash` + `kode_verifikasi_hash` + backfill, plaintext display-only + fallback bila hash NULL) — + 4 view), 12 modul, **133 paths / 162 operasi OpenAPI live**.
  - **151 commit** di repo `mzkrl/SPNJ` (HEAD `c2fd233` per 28 Nov 2026 ~10.35 WIB, riwayat kecil dan berpesan jelas — bukan satu commit raksasa).
  - Data demo yang bisa dicek juri: IPK **3,63** (18 SKS), kuis E-Learning nilai **80**, lab dinilai **85**, 8 buku, 12 karya tampil di katalog publik (6 Modul H + 6 Koleksi TIK D4); +1 diajukan +1 ditolak di luar katalog publik, 1 wisuda diajukan.
  - Keamanan: RBAC 7 peran, audit log append-only (trigger + REVOKE), seed-reset terkunci `X-Api-Key` (salah key → 404), bcrypt cost 10, rate limit login.
  - Observabilitas: log JSON + `request_id` di halaman error, 6 metrik, alert Discord untuk error 500.
  - **Poin pitch E-Learning (temuan 27 Nov 2026):** kursus Moodle asli PNJ yang dicek kebanyakan cuma berisi RPS + forum Announcements — TI-Algoritma & Pemrograman dan TI-Sistem Operasi tanpa kuis/tugas/VPL sama sekali — sedangkan kursus yang sama di SuperPNJ sudah punya materi terstruktur + kuis auto-grade + lab. Modul kami lebih lengkap dari aslinya.
- **Catatan pembicara:** Sebutkan 3 angka terkuat saja (1371 tes, 60 entri — 56 tabel + 4 view, audit log) — sisanya untuk Q&A. Jangan mengarang angka.

## Slide 8 — Dampak: siapa yang terbantu (13:30–14:30, 1 menit)

- **Judul:** Siapa yang Paling Diuntungkan?
- **Isi:** Mahasiswa (4 jawaban dalam 5 detik, tanpa login berulang) · Pengelola fasilitas (tidak ada lagi bentrok ruangan) · Admin jurusan (pengajuan terlacak, bukan kotak hitam) · Panitia event (presensi + sertifikat tanpa antrean berminggu-minggu).
- **Metrik yang dijanjikan (jujur — target pilot, bukan klaim tercapai):** uji usability 10 mahasiswa · pilot 1 jurusan (TIK) · tinjauan UPATIK.
- **Catatan pembicara:** Bedakan "yang sudah terbukti di demo" vs "yang masih target pilot" — kejujuran ini justru menaikkan kredibilitas.

## Slide 9 — Roadmap: Fase 1–3 (14:30–15:30, 1 menit)

- **Judul:** Setelah Hackathon — Fase 1, 2, 3.
- **Isi:** **Fase 1 (selesai):** prototype 12 modul, data demo, auth demo. **Fase 2 (pilot):** 1 jurusan (TIK) dengan jadwal resmi + umpan balik + SSO kampus bila UPATIK mengizinkan. **Fase 3 (integrasi resmi):** impor SIAK + tulis kembali lewat API resmi; adaptor legacy Strangler Fig (baca live + dual write → ganti).
- **Posisi yang jujur (1 baris):** SuperPNJ adalah pelengkap, bukan pengganti SIAK/e-learning/SPIRIT dalam semalam — kami tidak punya akses resmi ke sistem produksi, dan tidak mengklaim sebaliknya.
- **Catatan pembicara:** Roadmap ini adalah jawaban untuk "apa rencana setelah hackathon" — jangan menjanjikan adopsi kampus dalam seminggu.

## Slide 10 — Penutup + Q&A (15:30–16:00, 30 detik + 5–7 menit Q&A)

- **Judul:** Coba Sendiri Sekarang.
- **Isi (huruf besar, terbaca dari Zoom):** link demo + akun demo (`mahasiswa@demo.pnj.ac.id` / `Demo1234!`) + repo `mzkrl/SPNJ` + "Terima kasih — kami siap menjawab pertanyaan."
- **Catatan pembicara:** Berhenti bicara setelah kalimat penutup. Serahkan ke Q&A. Penjaga Q&A mencatat pertanyaan; jawaban mengikuti `bank-qa-final.md` — jawab singkat dulu (1–2 kalimat), tambah detail bila diminta.

---

## Alokasi waktu total (20 menit)

| Segmen | Durasi | Slide |
|---|---|---|
| Pembuka + masalah + solusi + arsitektur | 3,5 menit | 1–4 |
| Live demo | 8 menit | 5 (aplikasi) |
| Hero deep-dive + bukti + dampak + roadmap + penutup | 4,5 menit | 6–10 |
| Q&A | 5–7 menit | — |
| Transisi / buffer | 3 menit | — |
| **Total** | **~20 menit** | |

> Bila waktu terpotong: potong Slide 8 (dampak) dulu, lalu Slide 9 — **jangan pernah memotong demo**. Bila demo terpotong: lanjutkan dari segmen check-in (6:00) langsung ke penutup.
