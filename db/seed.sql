-- SuperPNJ — db/seed.sql — data demo MINIMAL (Sprint 0).
-- Dijalankan SETELAH database-schema.sql + 002-reservations-sessions.sql.
-- ⚠️ PASSWORD: semua password_hash di bawah ini adalah PLACEHOLDER
-- ('REPLACE_ME_IN_SPRINT_0') — BUKAN hash bcrypt asli.
-- Password demo adalah 'Demo1234!' — di-HASH SAAT SEED DIJALANKAN oleh
-- scripts/seed.sh (bun scripts/hash-demo-passwords.ts + UPDATE users),
-- BUKAN ditulis sebagai hash di file ini. JANGAN PERNAH commit hash / password
-- asli ke repo; JANGAN jalankan db/seed.sql mentah bila mau akun demo bisa
-- login — pakai scripts/seed.sh. Akun demo diumumkan ke juri hanya saat demo
-- (dan di-reset via seed/reset setelah demo; ganti password demo sebelum
-- final bila perlu).
--
-- UUID tetap (deterministik) supaya seed idempotent bila dijalankan ulang
-- dengan ON CONFLICT DO NOTHING.

BEGIN;

INSERT INTO users (id, nama, email, password_hash, role_aktif) VALUES
  ('11111111-1111-4111-8111-111111111111', 'Demo Super Admin', 'admin@demo.pnj.ac.id', 'REPLACE_ME_IN_SPRINT_0', 'super_admin'),
  ('22222222-2222-4222-8222-222222222222', 'Demo Mahasiswa', 'mahasiswa@demo.pnj.ac.id', 'REPLACE_ME_IN_SPRINT_0', 'mahasiswa'),
  ('33333333-3333-4333-8333-333333333333', 'Demo Dosen', 'dosen@demo.pnj.ac.id', 'REPLACE_ME_IN_SPRINT_0', 'dosen'),
  ('44444444-4444-4444-8444-444444444444', 'Demo Pengelola Fasilitas', 'fasilitas@demo.pnj.ac.id', 'REPLACE_ME_IN_SPRINT_0', 'pengelola_fasilitas'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Demo Admin Jurusan', 'adminjurusan@demo.pnj.ac.id', 'REPLACE_ME_IN_SPRINT_0', 'admin_jurusan'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Demo Pengurus Ormawa', 'ormawa@demo.pnj.ac.id', 'REPLACE_ME_IN_SPRINT_0', 'pengurus_ormawa'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'Demo Panitia Event', 'panitia@demo.pnj.ac.id', 'REPLACE_ME_IN_SPRINT_0', 'panitia_event'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'Demo Staf Petugas', 'petugas@demo.pnj.ac.id', 'REPLACE_ME_IN_SPRINT_0', 'admin_jurusan')
ON CONFLICT (email) DO NOTHING;

INSERT INTO pengguna_peran (user_id, role, aktif) VALUES
  ('11111111-1111-4111-8111-111111111111', 'super_admin', TRUE),
  ('22222222-2222-4222-8222-222222222222', 'mahasiswa', TRUE),
  ('33333333-3333-4333-8333-333333333333', 'dosen', TRUE),
  ('44444444-4444-4444-8444-444444444444', 'pengelola_fasilitas', TRUE),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin_jurusan', TRUE),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'pengurus_ormawa', TRUE),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'panitia_event', TRUE),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'admin_jurusan', TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO kelas (id, nama, prodi, angkatan) VALUES
  ('55555555-5555-4555-8555-555555555555', 'TI-1A', 'Teknik Informatika', 2026)
ON CONFLICT DO NOTHING;

INSERT INTO fasilitas (id, kode, nama, jenis, gedung, kapasitas, status) VALUES
  ('66666666-6666-4666-8666-666666666666', 'LAB-TI-01', 'Lab Komputer TI 1', 'lab', 'Gedung TI', 30, 'tersedia'),
  ('77777777-7777-4777-8777-777777777777', 'AULA-01', 'Aula Utama', 'aula', 'Gedung Utama', 200, 'tersedia')
ON CONFLICT (kode) DO NOTHING;

INSERT INTO mahasiswa (id, user_id, nim, prodi, kelas_id, angkatan) VALUES
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', '22222222-2222-4222-8222-222222222222', '23010001', 'Teknik Informatika', '55555555-5555-4555-8555-555555555555', 2026)
ON CONFLICT (nim) DO NOTHING;

INSERT INTO dosen (id, user_id, nidn, prodi, bidang) VALUES
  ('ffffffff-ffff-4fff-8fff-ffffffffffff', '33333333-3333-4333-8333-333333333333', '0001018001', 'Teknik Informatika', 'Pemrograman Web')
ON CONFLICT (nidn) DO NOTHING;

INSERT INTO staf (id, user_id, nip, unit, jabatan) VALUES
  ('99999999-9999-4999-8999-999999999999', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', '198001012010011001', 'Unit Sarana Prasarana', 'Petugas Fasilitas')
ON CONFLICT (nip) DO NOTHING;

INSERT INTO organisasi (id, nama, jenis, jurusan, deskripsi) VALUES
  ('25252525-2525-4252-8252-252525252525', 'Himpunan Mahasiswa Teknik Informatika', 'HMJ', 'Teknik Informatika', 'Himpunan mahasiswa Jurusan Teknik Informatika PNJ')
ON CONFLICT (nama) DO NOTHING;

INSERT INTO anggota_organisasi (id, organisasi_id, mahasiswa_id, jabatan, periode) VALUES
  ('26262626-2626-4262-8262-262626262626', '25252525-2525-4252-8252-252525252525', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'Anggota', '2026/2027')
ON CONFLICT DO NOTHING;

INSERT INTO mata_kuliah (id, kode, nama, sks, semester, prodi) VALUES
  ('88888888-8888-4888-8888-888888888888', 'TI101', 'Pemrograman Web', 3, 1, 'Teknik Informatika')
ON CONFLICT DO NOTHING;

-- Jadwal kuliah (pola mingguan) + materialisasi 2 pertemuan bertanggal.
-- Senin 2026-11-30 dan Senin 2026-12-07, 08.00–10.00 WIB, Lab TI 1.
INSERT INTO jadwal_kuliah (id, kelas_id, mata_kuliah_id, dosen_id, ruangan_id, hari, jam_mulai, jam_selesai, pekan, status) VALUES
  ('12121212-1212-4121-8121-121212121212', '55555555-5555-4555-8555-555555555555', '88888888-8888-4888-8888-888888888888', 'ffffffff-ffff-4fff-8fff-ffffffffffff', '66666666-6666-4666-8666-666666666666', 'Senin', '08:00', '10:00', 'setiap_minggu', 'aktif')
ON CONFLICT DO NOTHING;

INSERT INTO class_sessions (id, jadwal_kuliah_id, tanggal, jam_mulai, jam_selesai, status) VALUES
  ('13131313-1313-4131-8131-131313131313', '12121212-1212-4121-8121-121212121212', '2026-11-30', '08:00', '10:00', 'aktif'),
  ('14141414-1414-4141-8141-141414141414', '12121212-1212-4121-8121-121212121212', '2026-12-07', '08:00', '10:00', 'aktif')
ON CONFLICT DO NOTHING;

-- 1 peminjaman disetujui (Aula, Sabtu 2026-11-28 13.00–15.00 WIB).
INSERT INTO peminjaman (id, fasilitas_id, peminjam_id, tanggal, jam_mulai, jam_selesai, keperluan, jumlah_orang, status, disetujui_oleh, diputuskan_at) VALUES
  ('15151515-1515-4151-8151-151515151515', '77777777-7777-4777-8777-777777777777', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', '2026-11-28', '13:00', '15:00', 'Latihan paduan suara', 25, 'disetujui', '44444444-4444-4444-8444-444444444444', now())
ON CONFLICT DO NOTHING;

-- 1 event publikasi (Aula, Sabtu 2026-11-28 16.00–18.00 WIB) — HARUS sebelum
-- room_reservations di bawah (FK event_id). Sebelumnya event di-insert
-- SETELAH reservasi sehingga seed gagal FK saat dijalankan (diperbaiki 25 Nov 2026, local).
INSERT INTO event (id, judul, deskripsi, penyelenggara_id, ruangan_id, lokasi_teks, tanggal, jam_mulai, jam_selesai, kuota, status) VALUES
  ('20202020-2020-4202-8202-020202020202', 'Workshop Public Speaking', 'Latihan berbicara di depan umum untuk mahasiswa baru.', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', '77777777-7777-4777-8777-777777777777', 'Aula Utama', '2026-11-28', '16:00', '18:00', 50, 'publikasi')
ON CONFLICT DO NOTHING;

-- Reservasi ruangan untuk 2 pertemuan kuliah + peminjaman + event di bawah.
-- Slot tidak tumpang tindih (EXCLUDE 002 menolak bila bentrok).
INSERT INTO room_reservations (id, room_id, start_at, end_at, status, peminjaman_id, event_id, class_session_id) VALUES
  ('16161616-1616-4161-8161-161616161616', '66666666-6666-4666-8666-666666666666', '2026-11-30T08:00:00+07:00', '2026-11-30T10:00:00+07:00', 'disetujui', NULL, NULL, '13131313-1313-4131-8131-131313131313'),
  ('17171717-1717-4171-8171-171717171717', '66666666-6666-4666-8666-666666666666', '2026-12-07T08:00:00+07:00', '2026-12-07T10:00:00+07:00', 'disetujui', NULL, NULL, '14141414-1414-4141-8141-141414141414'),
  ('18181818-1818-4181-8181-181818181818', '77777777-7777-4777-8777-777777777777', '2026-11-28T13:00:00+07:00', '2026-11-28T15:00:00+07:00', 'disetujui', '15151515-1515-4151-8151-151515151515', NULL, NULL),
  ('19191919-1919-4191-8191-191919191919', '77777777-7777-4777-8777-777777777777', '2026-11-28T16:00:00+07:00', '2026-11-28T18:00:00+07:00', 'disetujui', NULL, '20202020-2020-4202-8202-020202020202', NULL)
ON CONFLICT DO NOTHING;

-- 1 registrasi event.
INSERT INTO registrasi_event (id, event_id, mahasiswa_id, status) VALUES
  ('21212121-2121-4212-8212-212121212121', '20202020-2020-4202-8202-020202020202', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'terdaftar')
ON CONFLICT DO NOTHING;

INSERT INTO qr_token_event (id, event_id, token, berlaku_dari, berlaku_sampai, status, dibuat_oleh) VALUES
  ('23232323-2323-4232-8232-232323232323', '20202020-2020-4202-8202-020202020202', 'K7M4P9', '2026-11-28T15:30:00+07:00', '2026-11-28T18:00:00+07:00', 'aktif', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')
ON CONFLICT DO NOTHING;

-- 1 laporan contoh (AC Lab TI 1 mati) + 1 update status.
INSERT INTO laporan (id, pelapor_id, kategori, lokasi, fasilitas_id, deskripsi, status, petugas_id) VALUES
  ('24242424-2424-4242-8242-242424242424', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'kerusakan_fasilitas', 'Lab Komputer TI 1', '66666666-6666-4666-8666-666666666666', 'AC Lab Komputer TI 1 mati total sejak pagi, ruangan panas saat praktikum.', 'diverifikasi', '99999999-9999-4999-8999-999999999999')
ON CONFLICT DO NOTHING;

INSERT INTO laporan_update (id, laporan_id, penulis_id, status_baru, pesan) VALUES
  ('27272727-2727-4272-8272-272727272727', '24242424-2424-4242-8242-242424242424', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'diverifikasi', 'Laporan diterima dan diverifikasi. Teknisi dijadwalkan memeriksa AC besok pagi.')
ON CONFLICT DO NOTHING;

-- Modul F Perpustakaan: 8 buku demo (jumlah_tersedia = jumlah_total di awal).
INSERT INTO buku (id, judul, penulis, penerbit, tahun_terbit, kategori, jumlah_total, jumlah_tersedia, rak) VALUES
  ('b1000000-0000-4000-8000-000000000001', 'Pemrograman Web Modern', 'Andi Wijaya', NULL, 2023, 'teknik_informatika', 5, 5, 'Rak A-1'),
  ('b1000000-0000-4000-8000-000000000002', 'Basis Data Relasional', 'Siti Rahma', NULL, 2022, 'teknik_informatika', 4, 4, 'Rak A-2'),
  ('b1000000-0000-4000-8000-000000000003', 'Jaringan Komputer dan Keamanan', 'Budi Santoso', NULL, 2023, 'teknik_elektro', 3, 3, 'Rak B-1'),
  ('b1000000-0000-4000-8000-000000000004', 'Struktur Data dan Algoritma', 'Dewi Lestari', NULL, 2021, 'teknik_informatika', 4, 4, 'Rak A-3'),
  ('b1000000-0000-4000-8000-000000000005', 'Kalkulus untuk Teknik', 'Agus Prasetyo', NULL, 2020, 'umum', 6, 6, 'Rak C-1'),
  ('b1000000-0000-4000-8000-000000000006', 'Akuntansi Keuangan Dasar', 'Rina Marlina', NULL, 2022, 'akuntansi', 3, 3, 'Rak D-1'),
  ('b1000000-0000-4000-8000-000000000007', 'Manajemen Bisnis Digital', 'Joko Susilo', NULL, 2023, 'administrasi_niaga', 2, 2, 'Rak D-2'),
  ('b1000000-0000-4000-8000-000000000008', 'Desain Grafis dan Publikasi', 'Maya Putri', NULL, 2022, 'teknik_grafika', 3, 3, 'Rak E-1')
ON CONFLICT (id) DO NOTHING;

-- 1 pinjaman aktif demo mahasiswa untuk buku pertama (jatuh tempo +14 hari).
INSERT INTO peminjaman_buku (id, buku_id, peminjam_id, tanggal_pinjam, tanggal_jatuh_tempo, status) VALUES
  ('b2000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', '2026-11-26', '2026-12-10', 'dipinjam')
ON CONFLICT (id) DO NOTHING;

-- Stok buku pertama menyesuaikan pinjaman aktif di atas (5 -> 4).
UPDATE buku SET jumlah_tersedia = 4 WHERE id = 'b1000000-0000-4000-8000-000000000001';

-- 1 usulan diajukan dari mahasiswa demo.
INSERT INTO usulan_buku (id, pengusul_id, judul, penulis, alasan, status) VALUES
  ('b3000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'Clean Architecture', 'Robert C. Martin', 'Referensi tugas akhir', 'diajukan')
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- Verifikasi cepat (jalankan manual setelah seed):
--   SELECT email, role_aktif FROM users;
--   SELECT count(*) FROM fasilitas;
