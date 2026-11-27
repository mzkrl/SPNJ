-- SuperPNJ — db/seed-jurusan.sql — FRAGMEN seed Jurusan (F1–F8).
-- BUKAN bagian dari db/seed.sql — dijalankan terpisah SETELAH db/seed.sql,
-- mis. `psql "$DATABASE_URL" -f db/seed-jurusan.sql` (role superpnj_app).
-- Idempotent (ON CONFLICT DO NOTHING) supaya aman dijalankan ulang.
-- Pemasangannya ke scripts/seed.sh atau scripts/migrate.sh adalah tugas
-- pemilik wiring (lihat laporan builder Jurusan).
--
-- PENYIMPANGAN DARI KONTRAK (didokumentasi, bukan diam-diam):
--  1. TIDAK ADA tabel `prodi` di database. Prodi hanya kolom VARCHAR di
--     kelas/mata_kuliah/mahasiswa/dosen (db/database-schema.sql) — jadi "8
--     baris prodi" TIDAK BISA di-insert sebagai baris prodi. Yang di-insert
--     adalah 7 baris `kelas` perdana (satu per jurusan baru); UUID kelas itu
--     sekaligus identitas jurusan dan dipakai sebagai `sasaran_id` pengumuman
--     (pengumuman.sasaran_id UUID polos tanpa FK, jadi UUID kelas sah dipakai).
--  2. Teknik Informatika TIDAK dibuatkan kelas baru: kelas TI-1A SUDAH ADA di
--     db/seed.sql ('55555555-5555-4555-8555-555555555555'). UUID
--     b5300000-...-07 sengaja TIDAK dipakai — memakai dua identitas untuk TI
--     hanya akan membingungkan. Pengumuman TI memakai sasaran_id kelas TI-1A.
--  3. Nilai `prodi` TI di DB adalah 'Teknik Informatika' (bukan nama jurusan
--     'Teknik Informatika dan Komputer') — kelas/matkul seed memakai itu.
--  4. Jadwal kuliah TIDAK dibuat untuk 7 jurusan baru: satu jadwal butuh
--     mata_kuliah_id + dosen_id + ruangan_id per jurusan, yang tidak ada di
--     seed. Halaman detail menampilkan "Belum ada jadwal" untuk jurusan itu
--     sampai seed matkul/dosen ditambah (tugas koordinator, bukan fragmen ini).
--     Pengumuman (8 baris) JALAN untuk semua jurusan — endpoint A09 terlihat
--     semua peran login — jadi halaman tetap berguna saat demo.
--
-- UUID tetap (deterministik, prefix b53...) + ON CONFLICT DO NOTHING.
-- Pembuat pengumuman = Demo Admin Jurusan ('aaaaaaaa-aaaa-...', seed.sql).
-- Tanggal pengumuman 27 Nov 2026 (membantu dashboard demo-day yang kosong).
-- SUDAH DIGABUNG ke db/seed.sql — jangan jalankan dua kali bila seed.sql sudah dipakai.

BEGIN;

-- 7 kelas perdana (TI-1A sudah ada di seed.sql — tidak di-insert lagi).
INSERT INTO kelas (id, nama, prodi, angkatan) VALUES
  ('b5300000-0000-4000-8000-000000000001', 'SIPIL-1A', 'Teknik Sipil', 2026),
  ('b5300000-0000-4000-8000-000000000002', 'MESIN-1A', 'Teknik Mesin', 2026),
  ('b5300000-0000-4000-8000-000000000003', 'ELEKTRO-1A', 'Teknik Elektro', 2026),
  ('b5300000-0000-4000-8000-000000000004', 'AK-1A', 'Akuntansi', 2026),
  ('b5300000-0000-4000-8000-000000000005', 'AN-1A', 'Administrasi Niaga', 2026),
  ('b5300000-0000-4000-8000-000000000006', 'GRAFIKA-1A', 'Teknik Grafika dan Penerbitan', 2026),
  ('b5300000-0000-4000-8000-000000000008', 'PASCA-1A', 'Pascasarjana', 2026)
ON CONFLICT DO NOTHING;

-- 8 pengumuman (1 per jurusan, sasaran jurusan masing-masing, 27 Nov 2026).
-- sasaran_id = UUID kelas perdana jurusan itu (TI = kelas TI-1A yang lama).
INSERT INTO pengumuman (id, judul, isi, sasaran_type, sasaran_id, prioritas, dibuat_oleh, created_at) VALUES
  ('b5300000-0000-4000-8000-000000000011', 'Selamat Datang Mahasiswa Baru Jurusan Teknik Sipil',
   'Selamat datang di Jurusan Teknik Sipil PNJ tahun akademik 2026/2027. Perkuliahan semester ganjil dimulai Senin, 30 November 2026. Silakan cek jadwal kuliah kelas Anda di halaman jurusan ini.',
   'jurusan', 'b5300000-0000-4000-8000-000000000001', 'penting', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-11-27 09:00:00+07'),
  ('b5300000-0000-4000-8000-000000000012', 'Praktikum Bengkel Mesin Dimulai Pekan Depan',
   'Praktikum bengkel Jurusan Teknik Mesin dimulai pekan depan. Mahasiswa wajib membawa perlengkapan keselamatan (helm, sarung tangan, dan sepatu safety) saat praktikum.',
   'jurusan', 'b5300000-0000-4000-8000-000000000002', 'biasa', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-11-27 09:05:00+07'),
  ('b5300000-0000-4000-8000-000000000013', 'Jadwal Perkuliahan Jurusan Teknik Elektro Semester Ganjil',
   'Jadwal perkuliahan Jurusan Teknik Elektro semester ganjil 2026/2027 sudah dapat dilihat di halaman jurusan ini. Periksa ruang dan jam kuliah Anda sebelum hari pertama perkuliahan.',
   'jurusan', 'b5300000-0000-4000-8000-000000000003', 'biasa', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-11-27 09:10:00+07'),
  ('b5300000-0000-4000-8000-000000000014', 'Pengumpulan Berkas Magang Jurusan Akuntansi',
   'Mahasiswa Jurusan Akuntansi yang akan magang semester ini dimohon mengumpulkan berkas pengajuan magang ke sekretariat jurusan paling lambat Jumat, 4 Desember 2026.',
   'jurusan', 'b5300000-0000-4000-8000-000000000004', 'biasa', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-11-27 09:15:00+07'),
  ('b5300000-0000-4000-8000-000000000015', 'Seminar Kewirausahaan Administrasi Niaga',
   'Jurusan Administrasi Niaga mengadakan seminar kewirausahaan untuk mahasiswa baru pada Sabtu, 28 November 2026 pukul 09.00 di Aula Utama. Pendaftaran dibuka di halaman event.',
   'jurusan', 'b5300000-0000-4000-8000-000000000005', 'biasa', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-11-27 09:20:00+07'),
  ('b5300000-0000-4000-8000-000000000016', 'Pameran Karya Grafika Akhir Semester',
   'Pameran karya mahasiswa Jurusan Teknik Grafika dan Penerbitan akan digelar akhir semester ini. Kumpulkan karya terbaik Anda ke dosen pembimbing paling lambat 11 Desember 2026.',
   'jurusan', 'b5300000-0000-4000-8000-000000000006', 'biasa', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-11-27 09:25:00+07'),
  ('b5300000-0000-4000-8000-000000000017', 'Perkuliahan Semester Ganjil Dimulai 30 November 2026',
   'Perkuliahan Jurusan Teknik Informatika dan Komputer semester ganjil 2026/2027 dimulai Senin, 30 November 2026 pukul 08.00 di Lab Komputer TI 1. Mata kuliah pertama: Pemrograman Web.',
   'jurusan', '55555555-5555-4555-8555-555555555555', 'penting', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-11-27 09:30:00+07'),
  ('b5300000-0000-4000-8000-000000000018', 'Pendaftaran Program Magister Gelombang 2 Dibuka',
   'Pendaftaran program magister Pascasarjana PNJ gelombang 2 dibuka sampai 15 Desember 2026. Informasi syarat dan jadwal seleksi dapat dilihat di situs Pascasarjana.',
   'jurusan', 'b5300000-0000-4000-8000-000000000008', 'biasa', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-11-27 09:35:00+07')
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- Verifikasi cepat (jalankan manual setelah seed):
--   SELECT nama, prodi FROM kelas WHERE id LIKE 'b5300000-%' ORDER BY nama;
--   SELECT count(*) FROM pengumuman WHERE id LIKE 'b5300000-%';  -- harus 8
--   SELECT judul, sasaran_id FROM pengumuman WHERE sasaran_type = 'jurusan' ORDER BY created_at;
