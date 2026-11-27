-- SuperPNJ — db/seed-beasiswa.sql — FRAGMEN seed Modul C2 Beasiswa.
-- Dijalankan SETELAH db/seed.sql (butuh users dari seed utama). Dipasang
-- ke scripts/migrate.sh / scripts/seed.sh oleh pemilik wiring (file ini
-- sengaja terpisah supaya seed.sql tidak disentuh).
-- UUID tetap (deterministik, prefix b51.../b52...) + ON CONFLICT DO NOTHING
-- supaya idempotent bila dijalankan ulang.
--
-- Isi: 5 beasiswa yang selama ini hanya tercantum sebagai tautan di
-- direktori layanan C2 (ADIK, KIP Kuliah, Beasiswa Unggulan, KJMU,
-- IKAPUNIJA) + 1 pengajuan demo (Demo Mahasiswa mengajukan KIP Kuliah,
-- status diajukan — dipakai saat demo alur ajukan -> putuskan).

BEGIN;

INSERT INTO beasiswa (id, nama, pemberi, jenis, kuota, deadline, deskripsi, dibuka) VALUES
  ('b5100000-0000-4000-8000-000000000001', 'ADIK', 'Kementerian Pendidikan Tinggi, Sains, dan Teknologi', 'pemerintah', 10, '2026-12-31', 'Beasiswa Afirmasi Pendidikan Tinggi untuk mahasiswa dari daerah 3T dan anak pekerja migran.', true),
  ('b5100000-0000-4000-8000-000000000002', 'KIP Kuliah', 'Kementerian Pendidikan Tinggi, Sains, dan Teknologi', 'pemerintah', 50, '2026-12-31', 'Bantuan biaya pendidikan dan biaya hidup untuk mahasiswa dari keluarga kurang mampu.', true),
  ('b5100000-0000-4000-8000-000000000003', 'Beasiswa Unggulan', 'Kementerian Pendidikan Tinggi, Sains, dan Teknologi', 'pemerintah', 20, '2026-12-31', 'Beasiswa prestasi untuk mahasiswa berprestasi akademik dan non-akademik.', true),
  ('b5100000-0000-4000-8000-000000000004', 'KJMU', 'Pemerintah Provinsi DKI Jakarta', 'pemerintah_daerah', 30, '2026-12-31', 'Kartu Jakarta Mahasiswa Unggul — bantuan biaya pendidikan untuk mahasiswa ber-KTP DKI Jakarta.', true),
  ('b5100000-0000-4000-8000-000000000005', 'Beasiswa IKAPUNIJA', 'Ikatan Alumni PNJ (IKAPUNIJA)', 'alumni', 15, '2026-12-31', 'Beasiswa dari ikatan alumni PNJ untuk mahasiswa aktif yang membutuhkan dukungan biaya kuliah.', true)
ON CONFLICT (id) DO NOTHING;

-- 1 pengajuan demo: Demo Mahasiswa mengajukan KIP Kuliah, status diajukan.
INSERT INTO pengajuan_beasiswa (id, beasiswa_id, pemohon_id, status, catatan_admin) VALUES
  ('b5200000-0000-4000-8000-000000000001', 'b5100000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'diajukan', NULL)
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- Verifikasi cepat (jalankan manual setelah seed):
--   SELECT nama, dibuka, deadline FROM beasiswa ORDER BY nama;
--   SELECT b.nama, u.nama AS pemohon, pb.status
--   FROM pengajuan_beasiswa pb
--   JOIN beasiswa b ON b.id = pb.beasiswa_id
--   JOIN users u ON u.id = pb.pemohon_id;
