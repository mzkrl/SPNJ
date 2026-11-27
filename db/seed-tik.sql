-- SuperPNJ — FRAGMEN seed Koleksi Repository TIK (D4) — karya_ilmiah.
-- BUKAN bagian dari db/seed.sql — dijalankan terpisah SETELAH migrasi 007,
-- mis. `psql "$DATABASE_URL" -f db/seed-tik.sql` (role superpnj_app).
-- Idempotent (ON CONFLICT (id) DO NOTHING) supaya aman dijalankan ulang.
--
-- Penulis = demo mahasiswa (22222222-...), pembimbing = demo dosen
-- (33333333-...) — UUID yang sama dengan db/seed.sql.
-- 6 karya, SEMUA dipublikasikan TANPA berkas (file_key NULL — endpoint
-- unduh mengembalikan 404 yang jujur untuk karya seed, karena tidak ada
-- file PDF di MinIO; sama seperti 6 karya seed yang sudah ada):
--   3 laporan_pkl + 3 laporan, prodi 'Teknik Informatika' (string kanonik —
--   wiring Fase 1 §17: sama seperti seed lama, PRODI_OPTIONS, data users,
--   dan halaman Jurusan; filter prodi backend adalah pencocokan persis,
--   jadi karya lama ikut tampil di koleksi TIK).
-- Dipakai halaman koleksi TIK (apps/frontend/src/routes/repository/
-- TikCollection.tsx): filter prodi=TIK + jenis laporan_pkl/laporan.
-- SUDAH DIGABUNG ke db/seed.sql — jangan jalankan dua kali bila seed.sql sudah dipakai.

INSERT INTO karya_ilmiah (id, judul, penulis_id, pembimbing_id, prodi, tahun, jenis, abstrak, kata_kunci, file_key, file_nama, status) VALUES
  ('b5400000-0000-4000-8000-000000000001', 'Laporan Praktik Kerja Lapangan di PT Telkom Indonesia: Migrasi Layanan IndiHome ke Fiber Optik', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Informatika', 2025, 'laporan_pkl', 'Laporan praktik kerja lapangan ini mendokumentasikan keterlibatan penulis dalam migrasi layanan IndiHome ke jaringan fiber optik di wilayah Jakarta, meliputi pendataan pelanggan, penjadwalan migrasi, instalasi ONT, dan pengujian kualitas layanan setelah migrasi.', 'pkl, telkom, fiber optik, indihome', NULL, NULL, 'dipublikasikan'),
  ('b5400000-0000-4000-8000-000000000002', 'Laporan Praktik Kerja Lapangan di UPATIK PNJ: Pengembangan Sistem Informasi Akademik', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Informatika', 2024, 'laporan_pkl', 'Laporan praktik kerja lapangan ini mendokumentasikan keterlibatan penulis dalam pengembangan sistem informasi akademik di Unit Pengembangan Akademik dan Teknologi Informasi (UPATIK) PNJ, meliputi analisis kebutuhan pengguna, perancangan basis data, dan pengujian modul pengelolaan nilai.', 'pkl, upatik, sistem informasi akademik', NULL, NULL, 'dipublikasikan'),
  ('b5400000-0000-4000-8000-000000000003', 'Laporan Praktik Kerja Lapangan di PT PLN (Persero): Sistem Monitoring Jaringan Distribusi', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Informatika', 2024, 'laporan_pkl', 'Laporan praktik kerja lapangan ini mendokumentasikan keterlibatan penulis dalam pembangunan sistem monitoring jaringan distribusi listrik di PT PLN (Persero), meliputi pencatatan gangguan, visualisasi beban gardu, dan pelaporan berkala kepada tim operasi.', 'pkl, pln, monitoring, jaringan distribusi', NULL, NULL, 'dipublikasikan'),
  ('b5400000-0000-4000-8000-000000000004', 'Laporan Praktikum Jaringan Komputer: Konfigurasi Routing dan Switching di Laboratorium TIK', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Informatika', 2025, 'laporan', 'Laporan praktikum ini mendokumentasikan konfigurasi routing statis dan switching VLAN pada perangkat jaringan di Laboratorium Teknik Informatika dan Komputer, meliputi perancangan topologi, pengujian konektivitas antar-segmen, dan analisis kegagalan saat salah satu jalur diputus.', 'praktikum, jaringan komputer, routing, switching, vlan', NULL, NULL, 'dipublikasikan'),
  ('b5400000-0000-4000-8000-000000000005', 'Laporan Proyek Akhir Sistem Informasi: Aplikasi Manajemen Praktikum Laboratorium TIK', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Informatika', 2025, 'laporan', 'Laporan proyek akhir ini merancang dan membangun aplikasi manajemen praktikum untuk Laboratorium Teknik Informatika dan Komputer, mencakup penjadwalan sesi praktikum, pencatatan kehadiran, dan rekap nilai praktikum yang sebelumnya dicatat secara manual.', 'proyek akhir, sistem informasi, manajemen praktikum, laboratorium', NULL, NULL, 'dipublikasikan'),
  ('b5400000-0000-4000-8000-000000000006', 'Dokumen Panduan Laboratorium Teknik Informatika dan Komputer: Tata Tertib dan Prosedur Penggunaan Peralatan', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Informatika', 2024, 'laporan', 'Dokumen panduan ini merangkum tata tertib, prosedur peminjaman peralatan, dan langkah penanganan gangguan di Laboratorium Teknik Informatika dan Komputer, disusun dari hasil observasi satu semester penggunaan laboratorium oleh mahasiswa dan asisten.', 'panduan, laboratorium, tata tertib, tik', NULL, NULL, 'dipublikasikan')
ON CONFLICT (id) DO NOTHING;
