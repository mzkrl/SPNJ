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

-- Peran pengurus TERIKAT HMTI (konteks_type='organisasi'): isPengurusOfOrg
-- di apps/backend/src/modules/organization/service.ts mensyaratkan baris
-- konteks ini — peran global 'pengurus_ormawa' saja TIDAK cukup untuk
-- membaca/mengelola HMTI (defect walkthrough 28 Nov 2026 #4: detail
-- organisasi gagal load untuk demo ormawa).
INSERT INTO pengguna_peran (user_id, role, konteks_type, konteks_id, aktif) VALUES
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'pengurus_ormawa', 'organisasi', '25252525-2525-4252-8252-252525252525', TRUE)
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

-- Baris mahasiswa untuk Demo Pengurus Ormawa (bbbbbbbb-...): pengurus HMTI
-- adalah mahasiswa — tanpa baris ini ia tidak bisa menjadi anggota_organisasi
-- (FK mahasiswa_id) dan isActiveMemberOfOrg selalu FALSE (defect
-- walkthrough 28 Nov 2026 #4). NIM 23010002 = urutan setelah 23010001.
INSERT INTO mahasiswa (id, user_id, nim, prodi, kelas_id, angkatan) VALUES
  ('b2b2b2b2-b2b2-42b2-82b2-b2b2b2b2b2b2', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '23010002', 'Teknik Informatika', '55555555-5555-4555-8555-555555555555', 2026)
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
  ('26262626-2626-4262-8262-262626262626', '25252525-2525-4252-8252-252525252525', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'Anggota', '2026/2027'),
  -- Demo Pengurus Ormawa sebagai Ketua HMTI (konsisten dengan harness
  -- scripts/test-fixtures.ts yang menyebut akun bbbbbbbb-... "Dita (ketua
  -- HMJ)"): HMTI kini punya 1 Ketua + 1 Anggota. Tanpa baris ini demo
  -- ormawa bukan anggota organisasi mana pun (defect walkthrough #4).
  ('b3b3b3b3-b3b3-43b3-83b3-b3b3b3b3b3b3', '25252525-2525-4252-8252-252525252525', 'b2b2b2b2-b2b2-42b2-82b2-b2b2b2b2b2b2', 'Ketua', '2026/2027')
ON CONFLICT DO NOTHING;

INSERT INTO mata_kuliah (id, kode, nama, sks, semester, prodi) VALUES
  ('88888888-8888-4888-8888-888888888888', 'TI101', 'Pemrograman Web', 3, 1, 'Teknik Informatika'),
  -- 7 mata kuliah CCIT 1 A semester 2026/2027-Ganjil (ditambah 27 Nov 2026,
  -- W2): semua 3 SKS supaya IPK demo tetap 3,63 (IPK tertimbang SKS).
  ('b5010000-0000-4000-8000-000000000001', 'TI102', 'Algoritma & Pemrograman', 3, 1, 'Teknik Informatika'),
  ('b5020000-0000-4000-8000-000000000002', 'TI103', 'Pancasila', 3, 1, 'Teknik Informatika'),
  ('b5030000-0000-4000-8000-000000000003', 'TI104', 'Bahasa Inggris untuk TIK', 3, 1, 'Teknik Informatika'),
  ('b5040000-0000-4000-8000-000000000004', 'TI105', 'Pendidikan Agama', 3, 1, 'Teknik Informatika'),
  ('b5050000-0000-4000-8000-000000000005', 'TI106', 'Matematika Diskrit', 3, 1, 'Teknik Informatika'),
  ('b5060000-0000-4000-8000-000000000006', 'TI107', 'Organisasi & Arsitektur Komputer', 3, 1, 'Teknik Informatika'),
  ('b5070000-0000-4000-8000-000000000007', 'TI108', 'Sistem Operasi', 3, 1, 'Teknik Informatika')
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

INSERT INTO qr_token_event (id, event_id, token, token_hash, berlaku_dari, berlaku_sampai, status, dibuat_oleh) VALUES
  ('23232323-2323-4232-8232-232323232323', '20202020-2020-4202-8202-020202020202', 'K7M4P9', 'ec3171701a64393c4be1fed4f9313742e7a06ef4baf0c090c21a5a8a7d21ba9d', '2026-11-28T15:30:00+07:00', '2026-11-28T18:00:00+07:00', 'aktif', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')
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
  ('b3000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'Clean Architecture', 'Robert C. Martin', 'Referensi tugas akhir', 'diajukan'),
  ('c090542b-2d62-4d2f-90e0-bbc32a3a00f3', '22222222-2222-4222-8222-222222222222', 'Algoritma dan Pemrograman', 'Rinaldi Munir', 'Referensi mata kuliah Struktur Data', 'diajukan')
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- Verifikasi cepat (jalankan manual setelah seed):
--   SELECT email, role_aktif FROM users;
--   SELECT count(*) FROM fasilitas;

-- SuperPNJ — db/seed-academia.sql — FRAGMEN seed Modul G Academia.
-- Dijalankan SETELAH db/seed.sql (butuh users, mata_kuliah, jadwal_kuliah,
-- dan class_sessions dari seed utama). Dipasang ke scripts/migrate.sh oleh
-- pemilik wiring (file ini sengaja terpisah supaya seed.sql tidak disentuh).
-- UUID tetap (deterministik, prefix a2...) + ON CONFLICT DO NOTHING supaya
-- idempotent bila dijalankan ulang.
--
-- PENYIMPANGAN DARI KONTRAK (didokumentasi, bukan diam-diam):
--  1. PRESENSI BUTUH 3 SESI TAMBAHAN. Seed utama hanya punya 2 class_sessions
--     (2026-11-30, 2026-12-07) dan presensi punya UNIQUE (class_session_id,
--     mahasiswa_id) — 5 presensi untuk 1 mahasiswa demo TIDAK MUNGKIN di
--     2 sesi. Fragmen ini menambah 3 sesi materialisasi pola mingguan yang
--     sama (jadwal 12121212..., Senin 08.00-10.00: 2026-11-16, 2026-11-23,
--     2026-12-14) TANPA room_reservations (sesi tambahan tidak butuh
--     reservasi ruangan untuk presensi). Mata kuliah TIDAK dibuat baru.
--  2. NILAI DISEBAR KE 6 SEMESTER DAN 6 MATA KULIAH BERBEDA (diperbaiki
--     27 Nov 2026, W2). Seed utama kini punya 8 mata_kuliah (TI101 + 7
--     matkul CCIT 1 A: TI102–TI108, semua 3 SKS) dan nilai punya UNIQUE
--     (mahasiswa_id, mata_kuliah_id, semester) — 6 nilai memakai matkul
--     berbeda, satu per semester. IPK kumulatif demo tetap:
--     (3.50+3.75+3.00+4.00+4.00+3.50)/6 = 3.625 -> 3.63 (semua SKS = 3,
--     total 18 SKS).
--  3. `semester` di sini memakai format '2025/2026-genap' (15 karakter) —
--     cocok dengan migrasi 006 (VARCHAR(20)).

BEGIN;

-- 3 sesi tambahan (pola mingguan jadwal 12121212..., Senin 08.00-10.00).
INSERT INTO class_sessions (id, jadwal_kuliah_id, tanggal, jam_mulai, jam_selesai, status) VALUES
  ('a2010000-0000-4000-8000-000000000001', '12121212-1212-4121-8121-121212121212', '2026-11-16', '08:00', '10:00', 'aktif'),
  ('a2010000-0000-4000-8000-000000000002', '12121212-1212-4121-8121-121212121212', '2026-11-23', '08:00', '10:00', 'aktif'),
  ('a2010000-0000-4000-8000-000000000003', '12121212-1212-4121-8121-121212121212', '2026-12-14', '08:00', '10:00', 'aktif')
ON CONFLICT DO NOTHING;

-- 5 presensi demo mahasiswa (4 hadir, 1 izin) — dicatat dosen demo.
INSERT INTO presensi (id, class_session_id, mahasiswa_id, status, dicatat_oleh, catatan, waktu_presensi) VALUES
  ('a2020000-0000-4000-8000-000000000001', 'a2010000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'hadir', '33333333-3333-4333-8333-333333333333', NULL, '2026-11-16 08:07:00+07'),
  ('a2020000-0000-4000-8000-000000000002', 'a2010000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'hadir', '33333333-3333-4333-8333-333333333333', NULL, '2026-11-23 08:02:00+07'),
  ('a2020000-0000-4000-8000-000000000003', '13131313-1313-4131-8131-131313131313', '22222222-2222-4222-8222-222222222222', 'hadir', '33333333-3333-4333-8333-333333333333', NULL, '2026-11-30 08:05:00+07'),
  ('a2020000-0000-4000-8000-000000000004', '14141414-1414-4141-8141-141414141414', '22222222-2222-4222-8222-222222222222', 'hadir', '33333333-3333-4333-8333-333333333333', NULL, '2026-12-07 08:03:00+07'),
  ('a2020000-0000-4000-8000-000000000005', 'a2010000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'izin', '33333333-3333-4333-8333-333333333333', 'Izin keperluan keluarga', '2026-12-14 07:50:00+07')
ON CONFLICT (id) DO NOTHING;

-- 6 nilai demo mahasiswa — satu per mata kuliah (TI102–TI107), satu per
-- semester, huruf A s.d. B. TI108 Sistem Operasi belum ada nilainya.
INSERT INTO nilai (id, mahasiswa_id, mata_kuliah_id, semester, nilai_huruf, nilai_angka, diinput_oleh) VALUES
  ('a2030000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'b5010000-0000-4000-8000-000000000001', '2024/2025-ganjil', 'B+', 3.50, '33333333-3333-4333-8333-333333333333'),
  ('a2030000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'b5020000-0000-4000-8000-000000000002', '2024/2025-genap', 'A-', 3.75, '33333333-3333-4333-8333-333333333333'),
  ('a2030000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'b5030000-0000-4000-8000-000000000003', '2025/2026-ganjil', 'B', 3.00, '33333333-3333-4333-8333-333333333333'),
  ('a2030000-0000-4000-8000-000000000004', '22222222-2222-4222-8222-222222222222', 'b5040000-0000-4000-8000-000000000004', '2025/2026-genap', 'A', 4.00, '33333333-3333-4333-8333-333333333333'),
  ('a2030000-0000-4000-8000-000000000005', '22222222-2222-4222-8222-222222222222', 'b5050000-0000-4000-8000-000000000005', '2026/2027-ganjil', 'A', 4.00, '33333333-3333-4333-8333-333333333333'),
  ('a2030000-0000-4000-8000-000000000006', '22222222-2222-4222-8222-222222222222', 'b5060000-0000-4000-8000-000000000006', '2026/2027-genap', 'B+', 3.50, '33333333-3333-4333-8333-333333333333')
ON CONFLICT (id) DO NOTHING;

-- 1 EDOM terisi (demo mahasiswa -> demo dosen, TI101, 2025/2026-genap).
INSERT INTO edom (id, mahasiswa_id, dosen_id, mata_kuliah_id, semester, skor_1, skor_2, skor_3, skor_4, skor_5, komentar) VALUES
  ('a2040000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', '88888888-8888-4888-8888-888888888888', '2025/2026-genap', 5, 5, 4, 5, 4, 'Dosen menjelaskan dengan jelas dan responsif terhadap pertanyaan mahasiswa.')
ON CONFLICT (id) DO NOTHING;

-- 1 pendaftaran wisuda demo mahasiswa (periode 2026-genap, diajukan).
INSERT INTO wisuda (id, mahasiswa_id, periode, status, catatan) VALUES
  ('a2050000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', '2026-genap', 'diajukan', NULL)
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- Verifikasi cepat (jalankan manual setelah seed):
--   SELECT status, count(*) FROM presensi GROUP BY status;
--   SELECT semester, nilai_huruf, nilai_angka FROM nilai ORDER BY semester;
--   SELECT round(avg(nilai_angka), 2) AS ipk_demo FROM nilai WHERE mahasiswa_id = '22222222-2222-4222-8222-222222222222';
--   SELECT status FROM wisuda WHERE mahasiswa_id = '22222222-2222-4222-8222-222222222222';

-- SuperPNJ — FRAGMEN seed Modul H Repository (karya_ilmiah).
-- BUKAN bagian dari db/seed.sql — dijalankan terpisah SETELAH migrasi 007,
-- mis. `psql "$DATABASE_URL" -f db/seed-repository.sql` (role superpnj_app).
-- Idempotent (ON CONFLICT (id) DO NOTHING) supaya aman dijalankan ulang.
--
-- Penulis = demo mahasiswa (22222222-...), pembimbing = demo dosen
-- (33333333-...) — UUID yang sama dengan db/seed.sql.
-- 8 karya: 6 dipublikasikan + 1 diajukan + 1 ditolak — SEMUA dengan berkas
-- PDF (file_key repository/<id>.pdf di bucket private-docs; PDF dibuat +
-- diunggah scripts/attach-repository-files.ts; unduh via
-- GET /api/v1/repository/karya/:id/unduh). 1 diajukan milik demo mahasiswa
-- (judul tentang SuperPNJ — ini yang dikurasi saat demo), 1 ditolak (contoh).

INSERT INTO karya_ilmiah (id, judul, penulis_id, pembimbing_id, prodi, tahun, jenis, abstrak, kata_kunci, file_key, file_nama, status) VALUES
  ('a3000000-0000-4000-8000-000000000001', 'Rancang Bangun Sistem Informasi Akademik Berbasis Web di Politeknik Negeri Jakarta', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Informatika', 2025, 'tugas_akhir', 'Penelitian ini merancang dan membangun sistem informasi akademik berbasis web untuk menggantikan pencatatan manual di jurusan. Sistem mencakup pengelolaan jadwal kuliah, nilai, dan kehadiran mahasiswa, diuji dengan black-box testing dan kuesioner kepuasan pengguna.', 'sistem informasi, akademik, web', 'repository/a3000000-0000-4000-8000-000000000001.pdf', 'Rancang Bangun Sistem Informasi Akademik Berbasis Web di PNJ.pdf', 'dipublikasikan'),
  ('a3000000-0000-4000-8000-000000000002', 'Analisis Keamanan Jaringan Komputer di Laboratorium Teknik Elektro', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Elektro', 2024, 'skripsi', 'Skripsi ini menganalisis celah keamanan jaringan komputer di laboratorium dengan metode penetration testing. Ditemukan tiga kerentanan konfigurasi yang diperbaiki melalui segmentasi jaringan dan pembaruan kebijakan firewall.', 'keamanan jaringan, penetration testing, laboratorium', 'repository/a3000000-0000-4000-8000-000000000002.pdf', 'Analisis Keamanan Jaringan Komputer di Laboratorium Teknik Elektro.pdf', 'dipublikasikan'),
  ('a3000000-0000-4000-8000-000000000003', 'Penerapan Internet of Things untuk Monitoring Suhu Ruangan Laboratorium', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Elektro', 2024, 'jurnal', 'Jurnal ini memaparkan penerapan sensor IoT berbasis ESP32 untuk memantau suhu ruangan laboratorium secara real-time. Data dikirim ke dashboard web dan memberi peringatan otomatis bila suhu melewati ambang batas.', 'iot, esp32, monitoring suhu, laboratorium', 'repository/a3000000-0000-4000-8000-000000000003.pdf', 'Penerapan Internet of Things untuk Monitoring Suhu Ruangan Laboratorium.pdf', 'dipublikasikan'),
  ('a3000000-0000-4000-8000-000000000004', 'Praktik Kerja Lapangan di PT Telekomunikasi Indonesia: Implementasi Jaringan FTTH', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Informatika', 2023, 'laporan_pkl', 'Laporan praktik kerja lapangan ini mendokumentasikan keterlibatan penulis dalam implementasi jaringan Fiber to the Home (FTTH) di wilayah Jakarta, meliputi survei lokasi, instalasi ODP, dan pengujian kualitas sinyal.', 'pkl, ftth, jaringan fiber optik', 'repository/a3000000-0000-4000-8000-000000000004.pdf', 'Praktik Kerja Lapangan di PT Telekomunikasi Indonesia - Implementasi Jaringan FTTH.pdf', 'dipublikasikan'),
  ('a3000000-0000-4000-8000-000000000005', 'Perancangan Sistem Informasi Manajemen Aset Laboratorium Teknik Mesin', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Mesin', 2025, 'tugas_akhir', 'Tugas akhir ini merancang sistem informasi untuk mencatat peminjaman dan perawatan aset laboratorium teknik mesin. Sistem menggantikan buku catatan manual dan dilengkapi pengingat jadwal kalibrasi alat.', 'manajemen aset, laboratorium, sistem informasi', 'repository/a3000000-0000-4000-8000-000000000005.pdf', 'Perancangan Sistem Informasi Manajemen Aset Laboratorium Teknik Mesin.pdf', 'dipublikasikan'),
  ('a3000000-0000-4000-8000-000000000006', 'Analisis Penerapan Akuntansi Biaya pada Usaha Mikro di Jakarta', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Akuntansi', 2023, 'skripsi', 'Skripsi ini menganalisis penerapan akuntansi biaya pada tiga usaha mikro di Jakarta. Hasilnya menunjukkan pencatatan biaya bahan baku yang konsisten menaikkan akurasi penetapan harga jual hingga 18 persen.', 'akuntansi biaya, usaha mikro, harga jual', 'repository/a3000000-0000-4000-8000-000000000006.pdf', 'Analisis Penerapan Akuntansi Biaya pada Usaha Mikro di Jakarta.pdf', 'dipublikasikan'),
  ('a3000000-0000-4000-8000-000000000007', 'SuperPNJ: Satu Portal Terpadu untuk Seluruh Layanan Administrasi Politeknik Negeri Jakarta', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Informatika', 2026, 'tugas_akhir', 'Tugas akhir ini membangun SuperPNJ, satu portal terpadu yang menggantikan puluhan aplikasi administrasi PNJ yang tersebar. Portal ini menyatukan akademik, fasilitas, pengaduan, organisasi, event, perpustakaan, dan repositori karya ilmiah dalam satu login dan satu basis data.', 'portal kampus, sistem terpadu, politeknik negeri jakarta', 'repository/a3000000-0000-4000-8000-000000000007.pdf', 'SuperPNJ - Satu Portal Terpadu untuk Seluruh Layanan Administrasi PNJ.pdf', 'diajukan'),
  ('a3000000-0000-4000-8000-000000000008', 'Studi Kelayakan Pembangkit Listrik Tenaga Surya di Gedung Kuliah', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Elektro', 2024, 'laporan', 'Laporan ini mengkaji kelayakan teknis dan ekonomis pemasangan panel surya di atap gedung kuliah. Kajian menyimpulkan pengembalian investasi 7 tahun, namun data pengukuran iradiasi yang dipakai belum mencakup musim hujan secara penuh.', 'plts, energi surya, studi kelayakan', 'repository/a3000000-0000-4000-8000-000000000008.pdf', 'Studi Kelayakan Pembangkit Listrik Tenaga Surya di Gedung Kuliah.pdf', 'ditolak')
ON CONFLICT (id) DO NOTHING;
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

-- ============================================================================
-- WIRING FASE 1 (28 Nov 2026) — gabungan fragmen seed modul baru.
-- Pola yang sudah mapan: fragmen (db/seed-surat.sql, db/seed-beasiswa.sql,
-- db/seed-dokumen.sql, db/seed-jurusan.sql, db/seed-tik.sql) TETAP ADA sebagai
-- sumber, isinya digabung ke sini supaya scripts/seed.sh + harness test
-- (scripts/test-fixtures.ts) cukup menjalankan db/seed.sql sekali.
-- Semua INSERT ON CONFLICT DO NOTHING (idempotent). Baris seed lama di atas
-- TIDAK diubah. Urutan: surat -> beasiswa -> dokumen -> jurusan -> tik ->
-- aula The Venue (G11, §16 checklist wiring).
-- ============================================================================

-- --- Modul B7 Surat Keterangan (dari db/seed-surat.sql) ---
-- 3 surat contoh demo mahasiswa: 1 diajukan, 1 diproses, 1 selesai.
-- Pemohon: Demo Mahasiswa 22222222-...; pemutus: Demo Admin Jurusan aaaaaaaa-....
INSERT INTO surat_keterangan (id, pemohon_id, jenis, keperluan, status, diputuskan_oleh, catatan_admin) VALUES
  ('b5000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'aktif', 'Keperluan pendaftaran beasiswa semester genap', 'diajukan', NULL, NULL),
  ('b5000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'beasiswa', 'Keperluan pengajuan Beasiswa Unggulan 2026', 'diproses', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Berkas sedang diperiksa, mohon tunggu.'),
  ('b5000000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'visa', 'Keperluan pengajuan visa kunjungan studi ke luar negeri', 'selesai', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Surat sudah bisa diunduh.')
ON CONFLICT (id) DO NOTHING;

-- --- Modul C2 Beasiswa (dari db/seed-beasiswa.sql) ---
-- 5 beasiswa (ADIK, KIP Kuliah, Beasiswa Unggulan, KJMU, IKAPUNIJA)
-- + 1 pengajuan demo (Demo Mahasiswa mengajukan KIP Kuliah, diajukan).
INSERT INTO beasiswa (id, nama, pemberi, jenis, kuota, deadline, deskripsi, dibuka) VALUES
  ('b5100000-0000-4000-8000-000000000001', 'ADIK', 'Kementerian Pendidikan Tinggi, Sains, dan Teknologi', 'pemerintah', 10, '2026-12-31', 'Beasiswa Afirmasi Pendidikan Tinggi untuk mahasiswa dari daerah 3T dan anak pekerja migran.', true),
  ('b5100000-0000-4000-8000-000000000002', 'KIP Kuliah', 'Kementerian Pendidikan Tinggi, Sains, dan Teknologi', 'pemerintah', 50, '2026-12-31', 'Bantuan biaya pendidikan dan biaya hidup untuk mahasiswa dari keluarga kurang mampu.', true),
  ('b5100000-0000-4000-8000-000000000003', 'Beasiswa Unggulan', 'Kementerian Pendidikan Tinggi, Sains, dan Teknologi', 'pemerintah', 20, '2026-12-31', 'Beasiswa prestasi untuk mahasiswa berprestasi akademik dan non-akademik.', true),
  ('b5100000-0000-4000-8000-000000000004', 'KJMU', 'Pemerintah Provinsi DKI Jakarta', 'pemerintah_daerah', 30, '2026-12-31', 'Kartu Jakarta Mahasiswa Unggul — bantuan biaya pendidikan untuk mahasiswa ber-KTP DKI Jakarta.', true),
  ('b5100000-0000-4000-8000-000000000005', 'Beasiswa IKAPUNIJA', 'Ikatan Alumni PNJ (IKAPUNIJA)', 'alumni', 15, '2026-12-31', 'Beasiswa dari ikatan alumni PNJ untuk mahasiswa aktif yang membutuhkan dukungan biaya kuliah.', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO pengajuan_beasiswa (id, beasiswa_id, pemohon_id, status, catatan_admin) VALUES
  ('b5200000-0000-4000-8000-000000000001', 'b5100000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'diajukan', NULL)
ON CONFLICT (id) DO NOTHING;

-- --- Modul Dokumen G9/G14/G21/G22 (dari db/seed-dokumen.sql) ---
-- 8 dokumen: 2 peraturan, 2 SOP mutu, 2 arsip, 2 ketetapan Senat.
-- `tautan` terisi untuk 2 dokumen yang URL resminya terverifikasi langsung
-- 28 Nov 2026 (Peraturan Akademik + Statuta); 6 dokumen lain tetap NULL
-- (belum ada URL terverifikasi — jangan ditebak); admin dapat mengisinya
-- lewat PATCH /api/v1/dokumen/:id.
INSERT INTO dokumen (id, judul, kategori, unit, deskripsi, tautan, nomor_dokumen, tahun) VALUES
  ('b5600000-0000-4000-8000-000000000001', 'Peraturan Akademik Politeknik Negeri Jakarta', 'peraturan', 'Rektorat', 'Peraturan akademik yang mengatur penyelenggaraan pendidikan di Politeknik Negeri Jakarta: kalender akademik, sistem kredit semester, evaluasi hasil belajar, dan ketentuan kelulusan.', 'https://akademik.pnj.ac.id/upload/artikel/files/Peraturan%20Pendidikan%20PNJ%20TA2023-2024-REV20032023_1681111048.pdf', 'PERATURAN-AKADEMIK-PNJ', 2023),
  ('b5200000-0000-4000-8000-000000000002', 'Peraturan Rektor tentang Kode Etik Civitas Academica', 'peraturan', 'Rektorat', 'Kode etik bagi seluruh civitas academica PNJ — dosen, tenaga kependidikan, dan mahasiswa — beserta sanksi atas pelanggarannya.', NULL, 'PER-REKTOR-KODE-ETIK', 2022),
  ('b5200000-0000-4000-8000-000000000003', 'SOP Penyusunan Rencana Pembelajaran Semester (RPS)', 'sop_mutu', 'SPM', 'Prosedur baku penyusunan Rencana Pembelajaran Semester: alur pengajuan, peninjauan oleh ketua program studi, hingga pengesahan dan pengarsipan RPS.', NULL, 'SOP-SPM-RPS-001', 2024),
  ('b5200000-0000-4000-8000-000000000004', 'SOP Penjaminan Mutu Pembelajaran', 'sop_mutu', 'SPM', 'Prosedur penjaminan mutu pembelajaran: monitoring perkuliahan, evaluasi dosen oleh mahasiswa, audit mutu internal, dan tindak lanjut temuan.', NULL, 'SOP-SPM-MUTU-002', 2024),
  ('b5200000-0000-4000-8000-000000000005', 'Arsip Statuta Politeknik Negeri Jakarta', 'arsip', 'UPATIK', 'Statuta Politeknik Negeri Jakarta sebagai dokumen dasar penyelenggaraan institusi: visi, misi, struktur organisasi, dan kewenangan organ kampus.', 'https://spm.pnj.ac.id/upload/artikel/files/STATUTA PNJ tahun 2018.pdf', 'STATUTA-PNJ', 2021),
  ('b5200000-0000-4000-8000-000000000006', 'Arsip Rencana Strategis (Renstra) PNJ', 'arsip', 'UPATIK', 'Rencana strategis Politeknik Negeri Jakarta: arah pengembangan pendidikan, penelitian, dan pengabdian kepada masyarakat untuk periode berjalan.', NULL, 'RENSTRA-PNJ', 2024),
  ('b5200000-0000-4000-8000-000000000007', 'Ketetapan Senat tentang Kurikulum Program Studi', 'ketetapan_senat', 'Senat', 'Ketetapan Senat Politeknik Negeri Jakarta tentang pemberlakuan kurikulum program studi, termasuk struktur mata kuliah dan capaian pembelajaran lulusan.', NULL, 'TAP-SENAT-KURIKULUM', 2023),
  ('b5200000-0000-4000-8000-000000000008', 'Ketetapan Senat tentang Pelaksanaan Wisuda', 'ketetapan_senat', 'Senat', 'Ketetapan Senat Politeknik Negeri Jakarta tentang tata cara pelaksanaan wisuda: syarat peserta, prosesi, dan penetapan lulusan terbaik.', NULL, 'TAP-SENAT-WISUDA', 2025)
ON CONFLICT (id) DO NOTHING;

-- --- Jurusan F1–F8 (dari db/seed-jurusan.sql) ---
-- 7 kelas perdana (TI-1A sudah ada di atas — UUID b5300000-...-07 sengaja
-- TIDAK dipakai) + 8 pengumuman sasaran_type='jurusan' tanggal 27 Nov 2026.
-- TIDAK ADA tabel `prodi`: yang di-insert adalah baris `kelas` perdana;
-- UUID kelas sekaligus identitas jurusan / sasaran_id pengumuman.
INSERT INTO kelas (id, nama, prodi, angkatan) VALUES
  ('b5300000-0000-4000-8000-000000000001', 'SIPIL-1A', 'Teknik Sipil', 2026),
  ('b5300000-0000-4000-8000-000000000002', 'MESIN-1A', 'Teknik Mesin', 2026),
  ('b5300000-0000-4000-8000-000000000003', 'ELEKTRO-1A', 'Teknik Elektro', 2026),
  ('b5300000-0000-4000-8000-000000000004', 'AK-1A', 'Akuntansi', 2026),
  ('b5300000-0000-4000-8000-000000000005', 'AN-1A', 'Administrasi Niaga', 2026),
  ('b5300000-0000-4000-8000-000000000006', 'GRAFIKA-1A', 'Teknik Grafika dan Penerbitan', 2026),
  ('b5300000-0000-4000-8000-000000000008', 'PASCA-1A', 'Pascasarjana', 2026)
ON CONFLICT DO NOTHING;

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

-- --- Koleksi Repository TIK D4 (dari db/seed-tik.sql) ---
-- 6 karya, SEMUA dipublikasikan DENGAN berkas PDF (file_key
-- repository/<id>.pdf di bucket private-docs; lihat
-- scripts/attach-repository-files.ts):
-- 3 laporan_pkl + 3 laporan. Prodi memakai string kanonik 'Teknik
-- Informatika' (wiring Fase 1 §17 — sebelumnya 'Teknik Informatika dan
-- Komputer' di fragmen; diselaraskan supaya karya lama ikut tampil di
-- koleksi dan karya baru bisa ditemukan lewat filter prodi Katalog).
INSERT INTO karya_ilmiah (id, judul, penulis_id, pembimbing_id, prodi, tahun, jenis, abstrak, kata_kunci, file_key, file_nama, status) VALUES
  ('b5400000-0000-4000-8000-000000000001', 'Laporan Praktik Kerja Lapangan di PT Telkom Indonesia: Migrasi Layanan IndiHome ke Fiber Optik', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Informatika', 2025, 'laporan_pkl', 'Laporan praktik kerja lapangan ini mendokumentasikan keterlibatan penulis dalam migrasi layanan IndiHome ke jaringan fiber optik di wilayah Jakarta, meliputi pendataan pelanggan, penjadwalan migrasi, instalasi ONT, dan pengujian kualitas layanan setelah migrasi.', 'pkl, telkom, fiber optik, indihome', 'repository/b5400000-0000-4000-8000-000000000001.pdf', 'Laporan PKL di PT Telkom Indonesia - Migrasi Layanan IndiHome ke Fiber Optik.pdf', 'dipublikasikan'),
  ('b5400000-0000-4000-8000-000000000002', 'Laporan Praktik Kerja Lapangan di UPATIK PNJ: Pengembangan Sistem Informasi Akademik', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Informatika', 2024, 'laporan_pkl', 'Laporan praktik kerja lapangan ini mendokumentasikan keterlibatan penulis dalam pengembangan sistem informasi akademik di Unit Pengembangan Akademik dan Teknologi Informasi (UPATIK) PNJ, meliputi analisis kebutuhan pengguna, perancangan basis data, dan pengujian modul pengelolaan nilai.', 'pkl, upatik, sistem informasi akademik', 'repository/b5400000-0000-4000-8000-000000000002.pdf', 'Laporan PKL di UPATIK PNJ - Pengembangan Sistem Informasi Akademik.pdf', 'dipublikasikan'),
  ('b5400000-0000-4000-8000-000000000003', 'Laporan Praktik Kerja Lapangan di PT PLN (Persero): Sistem Monitoring Jaringan Distribusi', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Informatika', 2024, 'laporan_pkl', 'Laporan praktik kerja lapangan ini mendokumentasikan keterlibatan penulis dalam pembangunan sistem monitoring jaringan distribusi listrik di PT PLN (Persero), meliputi pencatatan gangguan, visualisasi beban gardu, dan pelaporan berkala kepada tim operasi.', 'pkl, pln, monitoring, jaringan distribusi', 'repository/b5400000-0000-4000-8000-000000000003.pdf', 'Laporan PKL di PT PLN - Sistem Monitoring Jaringan Distribusi.pdf', 'dipublikasikan'),
  ('b5400000-0000-4000-8000-000000000004', 'Laporan Praktikum Jaringan Komputer: Konfigurasi Routing dan Switching di Laboratorium TIK', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Informatika', 2025, 'laporan', 'Laporan praktikum ini mendokumentasikan konfigurasi routing statis dan switching VLAN pada perangkat jaringan di Laboratorium Teknik Informatika dan Komputer, meliputi perancangan topologi, pengujian konektivitas antar-segmen, dan analisis kegagalan saat salah satu jalur diputus.', 'praktikum, jaringan komputer, routing, switching, vlan', 'repository/b5400000-0000-4000-8000-000000000004.pdf', 'Laporan Praktikum Jaringan Komputer - Konfigurasi Routing dan Switching di Laboratorium TIK.pdf', 'dipublikasikan'),
  ('b5400000-0000-4000-8000-000000000005', 'Laporan Proyek Akhir Sistem Informasi: Aplikasi Manajemen Praktikum Laboratorium TIK', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Informatika', 2025, 'laporan', 'Laporan proyek akhir ini merancang dan membangun aplikasi manajemen praktikum untuk Laboratorium Teknik Informatika dan Komputer, mencakup penjadwalan sesi praktikum, pencatatan kehadiran, dan rekap nilai praktikum yang sebelumnya dicatat secara manual.', 'proyek akhir, sistem informasi, manajemen praktikum, laboratorium', 'repository/b5400000-0000-4000-8000-000000000005.pdf', 'Laporan Proyek Akhir - Aplikasi Manajemen Praktikum Laboratorium TIK.pdf', 'dipublikasikan'),
  ('b5400000-0000-4000-8000-000000000006', 'Dokumen Panduan Laboratorium Teknik Informatika dan Komputer: Tata Tertib dan Prosedur Penggunaan Peralatan', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'Teknik Informatika', 2024, 'laporan', 'Dokumen panduan ini merangkum tata tertib, prosedur peminjaman peralatan, dan langkah penanganan gangguan di Laboratorium Teknik Informatika dan Komputer, disusun dari hasil observasi satu semester penggunaan laboratorium oleh mahasiswa dan asisten.', 'panduan, laboratorium, tata tertib, tik', 'repository/b5400000-0000-4000-8000-000000000006.pdf', 'Dokumen Panduan Laboratorium TIK - Tata Tertib dan Prosedur Penggunaan Peralatan.pdf', 'dipublikasikan')
ON CONFLICT (id) DO NOTHING;

-- --- G11 The Venue PNJ (wiring Fase 1 §16) ---
-- 1 baris aula "The Venue PNJ" (format sama seperti AULA-01 'Aula Utama'
-- di atas; UUID prefix b5500000-…). Kapasitas 300 adalah angka placeholder
-- yang belum terverifikasi dari sumber resmi — perbaiki bila data aslinya
-- diketahui. Dipakai deep-link direktori G11 (?jenis=aula di /facility).
INSERT INTO fasilitas (id, kode, nama, jenis, gedung, kapasitas, status) VALUES
  ('b5500000-0000-4000-8000-000000000001', 'AULA-VENUE', 'The Venue PNJ', 'aula', 'Gedung Utama', 300, 'tersedia')
ON CONFLICT (kode) DO NOTHING;
