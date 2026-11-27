-- SuperPNJ — FRAGMEN seed Modul I E-Learning (kursus, materi, kuis, lab).
-- BUKAN bagian dari db/seed.sql — dijalankan terpisah SETELAH migrasi 008,
-- mis. `psql "$DATABASE_URL" -f db/seed-elearning.sql` (role superpnj_app).
-- Idempotent (ON CONFLICT (id) DO NOTHING) supaya aman dijalankan ulang.
--
-- Dosen = demo dosen (33333333-...), mahasiswa = demo mahasiswa (22222222-...),
-- mata kuliah = TI102 Algoritma & Pemrograman (b5010000-...) — diubah
-- 27 Nov 2026, W2 (sebelumnya TI101 Pemrograman Web). UUID yang sama
-- dengan db/seed.sql.
-- 1 kursus 'TI-Algoritma & Pemrograman-TI-CCIT 1 A 2026/2027-Ganjil' (aktif)
-- + 3 materi + 1 kuis 'Kuis 1: Dasar HTML' (dibuka, 5 soal) + 1 percobaan
-- selesai demo mahasiswa nilai 80 (4 dari 5 benar — soal ke-5 dijawab B,
-- kuncinya A) + 1 lab Python + 1 pengumpulan dinilai 85.
-- CATATAN: materi/kuis/lab tetap bertema HTML & Python (tidak diubah, W2) —
-- isinya peninggalan kursus Pemrograman Web lama, judul kursus yang baru
-- yang mencerminkan mata kuliah pengampunya.

-- 1 kursus demo (TI102 Algoritma & Pemrograman, dosen demo, aktif).
INSERT INTO kursus (id, mata_kuliah_id, judul, deskripsi, dosen_id, status) VALUES
  ('b4010000-0000-4000-8000-000000000001', 'b5010000-0000-4000-8000-000000000001', 'TI-Algoritma & Pemrograman-TI-CCIT 1 A 2026/2027-Ganjil', 'Kursus Algoritma & Pemrograman untuk kelas TI-CCIT 1 A: dasar algoritma, logika pemrograman, dan praktik pemrograman.', '33333333-3333-4333-8333-333333333333', 'aktif')
ON CONFLICT (id) DO NOTHING;

-- 3 materi kursus (teks, tautan, video).
INSERT INTO materi_kursus (id, kursus_id, judul, tipe, isi, urutan) VALUES
  ('b4020000-0000-4000-8000-000000000001', 'b4010000-0000-4000-8000-000000000001', 'Pengantar HTML & CSS', 'teks', 'HTML adalah bahasa markup untuk menyusun struktur halaman web, sedangkan CSS mengatur tampilannya. Pada pertemuan ini kita mengenal tag dasar, heading, paragraf, tautan, dan gambar.', 1),
  ('b4020000-0000-4000-8000-000000000002', 'b4010000-0000-4000-8000-000000000001', 'Dokumentasi MDN Web Docs', 'tautan', 'https://developer.mozilla.org', 2),
  ('b4020000-0000-4000-8000-000000000003', 'b4010000-0000-4000-8000-000000000001', 'Tutorial Flexbox', 'video', 'https://www.youtube.com/watch?v=JJSoEo8JSnc', 3)
ON CONFLICT (id) DO NOTHING;

-- 1 kuis demo (dibuka, durasi 30 menit, 5 soal PG HTML dasar).
INSERT INTO kuis (id, kursus_id, judul, deskripsi, durasi_menit, dibuka_at, ditutup_at, status) VALUES
  ('b4030000-0000-4000-8000-000000000001', 'b4010000-0000-4000-8000-000000000001', 'Kuis 1: Dasar HTML', 'Kuis pilihan ganda seputar tag dan atribut dasar HTML.', 30, '2026-11-20 08:00:00+07', '2026-12-31 23:59:00+07', 'dibuka')
ON CONFLICT (id) DO NOTHING;

-- 5 soal kuis (kunci: A, B, C, A, A).
INSERT INTO soal_kuis (id, kuis_id, pertanyaan, opsi_a, opsi_b, opsi_c, opsi_d, kunci, bobot, urutan) VALUES
  ('b4040000-0000-4000-8000-000000000001', 'b4030000-0000-4000-8000-000000000001', 'Tag HTML yang dipakai untuk judul terbesar adalah?', '<h1>', '<h6>', '<title>', '<head>', 'A', 1, 1),
  ('b4040000-0000-4000-8000-000000000002', 'b4030000-0000-4000-8000-000000000001', 'Atribut HTML untuk membuat tautan (link) adalah?', 'src', 'href', 'link', 'url', 'B', 1, 2),
  ('b4040000-0000-4000-8000-000000000003', 'b4030000-0000-4000-8000-000000000001', 'Tag HTML untuk daftar bernomor (ordered list) adalah?', '<ul>', '<li>', '<ol>', '<dl>', 'C', 1, 3),
  ('b4040000-0000-4000-8000-000000000004', 'b4030000-0000-4000-8000-000000000001', 'Elemen HTML untuk menampilkan gambar adalah?', '<img>', '<picture>', '<image>', '<src>', 'A', 1, 4),
  ('b4040000-0000-4000-8000-000000000005', 'b4030000-0000-4000-8000-000000000001', 'Tag penutup yang benar untuk sebuah paragraf adalah?', '</p>', '<p/>', '</para>', '<endp>', 'A', 1, 5)
ON CONFLICT (id) DO NOTHING;

-- 1 percobaan selesai demo mahasiswa: jawaban A, B, C, A, B — soal ke-5
-- salah (kunci A) → 4 dari 5 benar → nilai 80.
INSERT INTO percobaan_kuis (id, kuis_id, mahasiswa_id, jawaban, nilai, status, dimulai_at, selesai_at) VALUES
  ('b4050000-0000-4000-8000-000000000001', 'b4030000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222',
   '{"b4040000-0000-4000-8000-000000000001": "A", "b4040000-0000-4000-8000-000000000002": "B", "b4040000-0000-4000-8000-000000000003": "C", "b4040000-0000-4000-8000-000000000004": "A", "b4040000-0000-4000-8000-000000000005": "B"}'::jsonb,
   80, 'selesai', '2026-11-26 09:00:00+07', '2026-11-26 09:12:00+07')
ON CONFLICT (id) DO NOTHING;

-- 2 lab demo (Python + JavaScript, deadline 15 Des 2026).
INSERT INTO lab (id, kursus_id, judul, deskripsi, bahasa, deadline) VALUES
  ('b4060000-0000-4000-8000-000000000001', 'b4010000-0000-4000-8000-000000000001', 'Lab 1: Fungsi dan Perulangan Python', 'Buat fungsi jumlah_genap(n) yang mengembalikan jumlah semua bilangan genap dari 1 sampai n. Uji dengan n = 10 (jawaban 30).', 'python', '2026-12-15 23:59:00+07'),
  ('b4060000-0000-4000-8000-000000000002', 'b4010000-0000-4000-8000-000000000001', 'Lab 2: Fungsi dan Perulangan JavaScript', 'Buat fungsi jumlah_genap(n) yang mengembalikan jumlah semua bilangan genap dari 1 sampai n. Uji dengan n = 10 (jawaban 30).', 'javascript', '2026-12-15 23:59:00+07')
ON CONFLICT (id) DO NOTHING;

-- 1 pengumpulan demo mahasiswa (dinilai 85 oleh dosen demo).
INSERT INTO pengumpulan_lab (id, lab_id, mahasiswa_id, kode, status, nilai, komentar_dosen, dinilai_oleh) VALUES
  ('b4070000-0000-4000-8000-000000000001', 'b4060000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222',
   'def jumlah_genap(n):
    total = 0
    for i in range(1, n + 1):
        if i % 2 == 0:
            total += i
    return total

print(jumlah_genap(10))  # 30',
   'dinilai', 85, 'Bagus, perulangan sudah efisien.', '33333333-3333-4333-8333-333333333333')
ON CONFLICT (id) DO NOTHING;
