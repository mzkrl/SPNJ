# Naskah Demo 8 Menit — SuperPNJ, Final CSFEST 2026

> **Final: Sabtu, 28 Nov 2026, 09.00 WIB — 20 menit/tim** (8–10 menit demo + 5–7 menit Q&A + 3 menit transisi). Naskah ini untuk **8 menit** (target aman; sisa 2 menit adalah buffer, bukan untuk diisi).
> **Pembicara:** Lead (Ichika). **Operator:** anggota tim yang paling lancar mengklik — satu orang bicara, satu orang mengoperasikan, jangan berebut mouse.
> Sumber: `rumusan-awal-akhir.md` §6.7, §15.2 (naskah 10 menit) — disusun ulang ke 8 menit dengan hero module Academic.

## Keputusan hero module (baca dulu)

**Hero module: Academic (Smart Academic Management) — deep-dive jadwal + konflik kalender. Pendukung utama: Event (QR check-in + sertifikat).**

Diputuskan Luna atas delegasi Lead ("atur", 26 Nov 2026 — keputusan yang bisa diputuskan tanpa menunggu Ichika). Alasan: konflik jadwal adalah pembuktian integrasi paling kuat (satu kalender, satu service pengecekan, `EXCLUDE` di database) dan paling mudah dipahami juri dalam 2 menit. **Bila hasil TM ternyata menunjuk track lain**, ganti modul deep-dive di segmen 2:00–4:00 ke modul track itu — struktur naskah ini tetap sama, hanya modulnya yang ditukar; segmen lain tidak berubah.

## Akun demo (sudah di-seed — JANGAN mengetik password live)

| Peran | Email | Password | Dipakai di segmen |
|---|---|---|---|
| Mahasiswa (Rani) | `mahasiswa@demo.pnj.ac.id` | `Demo1234!` | Login awal, dashboard, pinjam, lapor, daftar event, check-in |
| Dosen | `dosen@demo.pnj.ac.id` | `Demo1234!` | Ubah jadwal (K-02) — segmen hero |
| Pengelola fasilitas (Andi) | `fasilitas@demo.pnj.ac.id` | `Demo1234!` | Approve peminjaman |
| Panitia event (Fajar) | `panitia@demo.pnj.ac.id` | `Demo1234!` | (opsional) dashboard panitia |
| Admin jurusan | `adminjurusan@demo.pnj.ac.id` | `Demo1234!` | (cadangan) verifikasi laporan |

> Nama tampil di seed adalah "Demo Mahasiswa" (NIM 23010001, Teknik Informatika) — di naskah disebut **Rani, TI-3A** sesuai persona rumusan §3. Jangan bingung bila nama di layar tertulis "Demo Mahasiswa".

## Data demo yang dipakai (seed — jangan diubah sebelum final)

- **Lab Komputer TI 1** (`LAB-TI-01`, Gedung TI, kapasitas 30) dan **Aula Utama** (`AULA-01`, 200).
- **Event seed:** "Workshop Public Speaking", Aula Utama, **Sabtu 28 Nov 2026 16.00–18.00**, kuota 50, status `publikasi`.
- **Event demo check-in (BUAT SAAT GLADI, 27 Nov):** panitia membuat event "Seminar SuperPNJ — Live Demo Final", **Sabtu 28 Nov 09.00–10.00**, Aula Utama, kuota 50, lalu daftarkan Rani sebagai peserta. Alasannya: event seed mulai 16.00, sedangkan final jam 09.00 — check-in live harus memakai event yang sedang berlangsung saat demo.
- **Jadwal kuliah seed:** ada 2 pertemuan kuliah + reservasi ruangan (dipakai segmen hero untuk menunjukkan slot yang terblokir).
- **Data demo modul F–I (27 Nov 2026 malam, terverifikasi live):** Perpustakaan 8 buku + 1 pinjaman aktif demo + 2 usulan; Academia — IPK Rani **3,63** (18 SKS, 6 nilai di 6 mata kuliah CCIT 1 A yang berbeda — Algoritma & Pemrograman, Pancasila, Bahasa Inggris untuk TIK, Pendidikan Agama, Matematika Diskrit, Organisasi & Arsitektur Komputer — tersebar di 6 semester 2024/2025-ganjil s.d. 2026/2027-genap; 8 mata kuliah di-seed, 6 di antaranya bernilai), presensi 4 hadir / 1 izin, EDOM rata-rata 4,6, 1 wisuda diajukan (2026-genap); Repository 12 karya tampil di katalog publik (6 Modul H + 6 Koleksi TIK D4); +1 diajukan +1 ditolak di luar katalog publik; E-Learning kursus `TI-Algoritma & Pemrograman-TI-CCIT 1 A 2026/2027-Ganjil` + 3 materi + kuis 5 soal (nilai demo **80**) + 2 lab (Lab 1 Python dinilai **85** + komentar dosen; Lab 2 JavaScript baru — jalankan instan di browser).
- **Direktori layanan `/layanan`:** 74 layanan — **28 terintegrasi / 7 sebagian / 33 tautan dari 68 fungsi distinct** (33/8/33 per-entri).

## Checklist pra-demo (30 menit sebelum tampil — JANGAN dilewati)

- [ ] Browser yang dipakai share screen **sudah login** sebagai Rani; tab lain yang tidak perlu ditutup.
- [ ] Tab cadangan terbuka: `/dashboard`, `/academic/jadwal`, `/event`, `/elearning`, `/layanan` (supaya pindah segmen tinggal klik tab, bukan mengetik URL).
- [ ] Timer terlihat oleh pembicara (HP kedua / jam) — patok 8:00, bukan 10:00.
- [ ] Video backup (rekaman demo yang berhasil, 60–90 detik) sudah dites bisa diputar; screenshot tiap segmen tersimpan di folder yang sama.
- [ ] Internet + kamera HP (untuk scan QR) dites; kode manual 6 karakter event demo sudah dicatat di kertas.
- [ ] Mode: jangan login dari nol dengan mengetik password lambat; jangan buka halaman yang belum selesai; jangan debug di depan juri.

---

## Naskah menit-per-menit

### 0:00–1:00 — Pembuka + masalah (slide, bukan aplikasi)

| | |
|---|---|
| **Yang dikatakan** | "Bayangkan Rani, mahasiswa TI-3A. Pagi ini dia harus cek jadwal, pinjam lab, lapor AC rusak, dan daftar seminar. Di PNJ hari ini, itu berarti membuka banyak website dan bertanya di grup. Di SuperPNJ, semuanya dimulai dari satu layar ini." |
| **Yang dilakukan** | Slide 2 (masalah: peta portal) → klik ke aplikasi (tab `/dashboard` sudah login sebagai Rani). |
| **Yang harus terlihat** | Peta portal nyata (20+ layanan terverifikasi, 63 host di bawah pnj.ac.id) + Dashboard Hari Ini + Direktori `/layanan` (28 terintegrasi / 7 sebagian / 33 tautan dari 68 fungsi distinct). |
| **Rencana cadangan** | Slide tidak tampil → ucapkan kalimat masalah tanpa slide, langsung ke dashboard. Aplikasi tidak termuat → putar video backup 60 detik, lanjutkan narasi di atas video. |

### 1:00–2:00 — Satu login, satu dashboard

| | |
|---|---|
| **Yang dikatakan** | "Satu login. Ini dashboard Rani: kuliah hari ini, tugas yang deadline-nya besok, pengumuman penting, dan status pengajuannya — empat jawaban dalam lima detik, tanpa buka empat website." |
| **Yang dilakukan** | Di `/dashboard`: arahkan kursor ke 4 kartu (jadwal hari ini → tugas → pengumuman → status pengajuan). Klik kartu jadwal → masuk `/academic/jadwal`. |
| **Yang harus terlihat** | 4 kartu terisi data; tidak ada loading lama; klik kartu jadwal langsung masuk modul Akademik tanpa login ulang. |
| **Rencana cadangan** | Dashboard kosong/lambat → lanjut ke `/academic/jadwal` langsung (narasi: "dashboard-nya sama dengan yang di slide — ini jadwalnya"). |

### 2:00–4:00 — HERO: Academic deep-dive (jadwal + konflik + K-02)

| | |
|---|---|
| **Yang dikatakan** | "Ini hero kami: Modul Akademik. Jadwal Rani, kalender terpadu, dan satu aturan yang tidak bisa dilanggar — tidak ada dua kegiatan di ruangan yang sama pada jam yang sama. Sekarang saya jadi dosen: beliau tiba-tiba sibuk dan harus memindahkan kuliah. Sistem mencatat perubahan + alasannya, dan mahasiswa langsung diberi tahu." |
| **Yang dilakukan** | (1) `/academic/jadwal` — tunjukkan jadwal minggu ini. (2) `/academic/kalender` — tunjukkan kalender terpadu (kuliah + peminjaman + event satu tampilan). (3) Ganti peran → login dosen → `/academic/jadwal/:id/ubah` — pindahkan satu sesi kuliah, isi alasan. (4) Kembali sebagai Rani — notifikasi perubahan jadwal muncul di lonceng `/notifikasi`. (5) **Momen pembeda:** sebagai Rani, coba ajukan peminjaman Lab di jam yang sudah ada kuliah → sistem **menolak** + menawarkan slot kosong terdekat. |
| **Yang harus terlihat** | Slot kuliah vs slot kosong terlihat beda; perubahan jadwal tercatat + notifikasi; penolakan bentrok dengan pesan jelas + slot alternatif (bukan sekadar "error"). |
| **Rencana cadangan** | Ganti peran gagal/lemot → lewati langkah dosen (3–4), langsung ke momen bentrok (5) — itu inti hero-nya. Penolakan bentrok tidak muncul → ucapkan: "aturan bentroknya ada di database — `EXCLUDE` constraint — dan ini hasil pengujiannya" → tampilkan screenshot hasil test 409 (sudah disiapkan) dan lanjut. **Jangan debug di depan juri.** |

### 4:00–5:00 — Fasilitas: pinjam → approve → notifikasi

| | |
|---|---|
| **Yang dikatakan** | "Rani butuh Lab 1 jam 13.00 untuk latihan. Jam 10.00 terblokir karena ada kuliah — dia ajukan jam 13.00. Sekarang saya jadi Andi, pengelola lab: ada pengajuan masuk, saya setujui — dan Rani langsung dapat notifikasi." |
| **Yang dilakukan** | Sebagai Rani: `/facility` → klik Lab Komputer TI 1 → `/facility/:id/ajukan` → isi jam 13.00–14.00 → kirim. Ganti peran → pengelola: `/facility/antrean` → buka pengajuan → Approve. Kembali sebagai Rani → lonceng `/notifikasi` menampilkan "Peminjaman disetujui". |
| **Yang harus terlihat** | Status berubah Menunggu → Disetujui; notifikasi muncul tanpa refresh manual. |
| **Rencana cadangan** | Ganti peran lemot → tunjukkan antrean dari tab pengelola yang sudah dibuka sebelum tampil (tab cadangan). Approve gagal → tunjukkan status pengajuan yang sudah disetujui dari seed (ada contoh status disetujui di data demo) + lanjut. |

### 5:00–6:00 — Pengaduan: lapor → status terlacak

| | |
|---|---|
| **Yang dikatakan** | "Di lab, AC-nya mati. Rani lapor dari HP — kategori, lokasi, foto. Statusnya langsung terlacak, bukan masuk kotak hitam." |
| **Yang dilakukan** | Sebagai Rani: `/pengaduan/baru` → isi kategori + lokasi (Lab Komputer TI 1) + deskripsi singkat → kirim (foto opsional, boleh dilewati). Buka `/pengaduan/:id` → tunjukkan status `Diajukan` + riwayat status. |
| **Yang harus terlihat** | Laporan tersimpan; status + riwayat terlihat; (opsional) ganti peran admin jurusan → verifikasi → status berubah `Diverifikasi` — hanya bila waktu masih longgar, bila tidak, lewati. |
| **Rencana cadangan** | Form gagal kirim → tunjukkan laporan contoh dari seed (ada 1 laporan di data demo) + riwayat statusnya. Jangan mengulang submit berkali-kali di depan juri. |

### 6:00–7:30 — Event: daftar → QR check-in live

| | |
|---|---|
| **Yang dikatakan** | "Sore ini ada seminar. Rani daftar — kuota berkurang. Di pintu masuk, dia tidak antre: scan QR, atau ketik kode 6 huruf bila kamera tidak bisa. Statusnya langsung Hadir." |
| **Yang dilakukan** | Sebagai Rani: `/event` → buka "Seminar SuperPNJ — Live Demo Final" → Daftar → kuota berkurang, status terdaftar. Buka `/attend` → tampilkan QR + kode manual 6 karakter → **scan pakai kamera HP** (atau ketik kode manual) → tombol "Konfirmasi Hadir" → status berubah Hadir, penghitung hadir bertambah. |
| **Yang harus terlihat** | Kuota berkurang setelah daftar; QR tampil besar; setelah check-in: status Hadir + counter bertambah real-time. |
| **Rencana cadangan** | Kamera HP tidak bisa (izin ditolak / in-app browser) → ketik **kode manual 6 karakter** (sudah dicatat di kertas — ini fallback resmi, bukan akal-akalan). Check-in gagal total → tunjukkan `/event/registrasi` dengan satu peserta berstatus Hadir dari gladi + katakan "check-in yang ini sudah kami uji di gladi — ini buktinya", lalu lanjut ke sertifikat. |

### 7:30–8:00 — Penutup: sertifikat + verifikasi publik + audit log

| | |
|---|---|
| **Yang dikatakan** | "Dan ini yang biasanya memakan waktu berminggu-minggu: sertifikatnya langsung terbit. Ada kode verifikasinya — siapa pun bisa memeriksa keasliannya tanpa login. Dan semua yang terjadi tadi — ubah jadwal, approve, laporan, check-in — tercatat di audit log yang tidak bisa diubah." |
| **Yang dilakukan** | `/event/sertifikat` → buka sertifikat Rani (PDF/JSON) → salin kode verifikasi → buka `/verify/:code` (tab publik, tanpa login) → hasil **Valid**. Terakhir: tunjukkan audit log (riwayat perubahan dari segmen-segmen tadi) + lonceng `/notifikasi` sebagai bukti satu data. |
| **Yang harus terlihat** | Sertifikat + kode `SUPERPNJ-XXXX`; halaman verifikasi publik menampilkan Valid tanpa login; audit log berisi jejak perubahan tadi. |
| **Rencana cadangan** | Sertifikat belum terbit (check-in tadi gagal) → tampilkan sertifikat contoh dari gladi + verifikasi kodenya (itu tetap membuktikan alur verifikasi). Audit log tidak sempat dibuka → sebutkan satu kalimat ("semua tercatat di audit log yang append-only") dan lanjut ke slide penutup. |

> **Poin pitch E-Learning — "Moodle asli kosong, SuperPNJ lebih lengkap" (opsional, ~20 detik; selipkan di 7:30–8:00 bila waktu longgar, atau pakai sebagai jawaban Q&A):**
> "Satu hal lagi — kami kemarin membuka Moodle asli PNJ. Kursus Algoritma & Pemrograman dan Sistem Operasi di sana isinya cuma RPS dan forum pengumuman — tidak ada kuis, tidak ada tugas, tidak ada VPL. Di SuperPNJ, kursus yang sama sudah punya materi terstruktur, kuis yang langsung dinilai — Rani tadi dapat 80 — dan lab yang dinilai dosen, 85. Kami tidak mengklaim menggantikan Moodle dalam semalam; kami menunjukkan kursus di SuperPNJ bisa lebih lengkap dari kursus aslinya yang kami cek."
> **Yang dilakukan bila memakai poin ini:** buka tab cadangan `/elearning` → kursus `TI-Algoritma & Pemrograman-TI-CCIT 1 A 2026/2027-Ganjil` → tunjukkan 3 materi + kuis (nilai 80) + lab (nilai 85). **Bila sempat:** klik "Jalankan" pada kode JavaScript (instan, tanpa unduhan) — untuk Python, unduhan pertama Pyodide ±12,5 MB, jadi hanya demo-kan bila jaringan memungkinkan. **Batasan yang harus disebut bila ditanya:** lab kami VPL-lite — submit kode + dinilai dosen, eksekusi hanya di browser untuk JavaScript & Python (lihat bank QA Q11); tidak ada runner server-side.

### 8:00–8:30 (buffer, BUKAN bagian naskah) — Slide penutup

| | |
|---|---|
| **Yang dikatakan** | "Itu SuperPNJ — satu portal, dua belas modul, satu data. Coba sendiri: link dan akun demonya ada di slide ini dan di README. Kami siap menjawab pertanyaan." |
| **Yang dilakukan** | Slide penutup: link demo + akun demo + repo (huruf besar, terbaca dari Zoom). Berhenti bicara. Serahkan ke Q&A. |
| **Yang harus terlihat** | Link + akun demo + repo terbaca jelas. |

> **Aturan keras (rumusan §15.2):** jangan membuka halaman yang belum selesai ("ini nanti akan…"), jangan mengklik menu acak tanpa cerita, jangan membaca slide kata per kata, jangan login dari nol dengan mengetik password lambat, jangan meminta juri menunggu loading. Kalau satu langkah gagal: **jangan panik, jangan debug — lanjut ke langkah berikutnya** dan katakan "bagian ini ada di video backup".

---

## Pembagian peran saat demo (tim 3 orang)

| Peran | Siapa | Tugas |
|---|---|---|
| Pembicara | Lead (Ichika) | Mengucapkan naskah; satu-satunya yang bicara saat demo. |
| Operator | Anggota tim paling lancar mengklik | Mengoperasikan aplikasi + slide mengikuti isyarat pembicara; menyiapkan tab cadangan. |
| Penjaga Q&A | Anggota tim ketiga | Mencatat pertanyaan juri; menyiapkan jawaban bagian teknis (stack/keamanan) dan memutar video backup bila diminta. |

## Gladi (Jumat 27 Nov 2026 — wajib)

- [ ] Demo penuh 2× dengan timer — potong apa pun yang membuat total > 8:30.
- [ ] Buat event demo check-in (28 Nov 09.00–10.00) + daftarkan Rani; catat kode manual 6 karakternya.
- [ ] Rekam video backup dari demo yang **berhasil** (60–90 detik); screenshot tiap segmen.
- [ ] Akun demo sudah login di browser yang dipakai share screen; tab cadangan sudah dibuka.
- [ ] Latihan skenario gagal 1× (matikan WiFi 10 detik / tolak izin kamera) — pastikan operator hafal jalur cadangan.
