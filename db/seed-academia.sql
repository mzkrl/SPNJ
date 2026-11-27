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
--  2. NILAI DISEBAR KE 6 SEMESTER. Seed utama hanya punya 1 mata_kuliah
--     (TI101) dan nilai punya UNIQUE (mahasiswa_id, mata_kuliah_id,
--     semester) — 6 nilai untuk matkul yang sama di semester yang sama
--     TIDAK MUNGKIN. Keenam nilai memakai semester berbeda, salah satunya
--     '2025/2026-genap' (semester kontrak). IPK kumulatif demo:
--     (3.50+3.75+3.00+4.00+4.00+3.50)/6 = 3.625 -> 3.63 (SKS TI101 = 3).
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

-- 6 nilai demo mahasiswa (TI101, sks 3) — huruf A s.d. B.
INSERT INTO nilai (id, mahasiswa_id, mata_kuliah_id, semester, nilai_huruf, nilai_angka, diinput_oleh) VALUES
  ('a2030000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', '88888888-8888-4888-8888-888888888888', '2024/2025-ganjil', 'B+', 3.50, '33333333-3333-4333-8333-333333333333'),
  ('a2030000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', '88888888-8888-4888-8888-888888888888', '2024/2025-genap', 'A-', 3.75, '33333333-3333-4333-8333-333333333333'),
  ('a2030000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', '88888888-8888-4888-8888-888888888888', '2025/2026-ganjil', 'B', 3.00, '33333333-3333-4333-8333-333333333333'),
  ('a2030000-0000-4000-8000-000000000004', '22222222-2222-4222-8222-222222222222', '88888888-8888-4888-8888-888888888888', '2025/2026-genap', 'A', 4.00, '33333333-3333-4333-8333-333333333333'),
  ('a2030000-0000-4000-8000-000000000005', '22222222-2222-4222-8222-222222222222', '88888888-8888-4888-8888-888888888888', '2026/2027-ganjil', 'A', 4.00, '33333333-3333-4333-8333-333333333333'),
  ('a2030000-0000-4000-8000-000000000006', '22222222-2222-4222-8222-222222222222', '88888888-8888-4888-8888-888888888888', '2026/2027-genap', 'B+', 3.50, '33333333-3333-4333-8333-333333333333')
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
