-- SuperPNJ — db/seed-surat.sql — FRAGMEN seed Modul B7 Surat Keterangan.
-- Dijalankan SETELAH db/seed.sql (butuh users dari seed utama). Dipasang ke
-- scripts/migrate.sh / scripts/seed.sh oleh pemilik wiring (file ini
-- sengaja terpisah supaya db/seed.sql tidak disentuh).
-- UUID tetap (deterministik, prefix b5...) + ON CONFLICT DO NOTHING supaya
-- idempotent bila dijalankan ulang.
-- Pemohon: Demo Mahasiswa 22222222-2222-4222-8222-222222222222.
-- Pemutus: Demo Admin Jurusan aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.
-- SUDAH DIGABUNG ke db/seed.sql — jangan jalankan dua kali bila seed.sql sudah dipakai.

BEGIN;

-- 3 surat contoh demo mahasiswa: 1 diajukan, 1 diproses, 1 selesai.
INSERT INTO surat_keterangan (id, pemohon_id, jenis, keperluan, status, diputuskan_oleh, catatan_admin) VALUES
  ('b5000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'aktif', 'Keperluan pendaftaran beasiswa semester genap', 'diajukan', NULL, NULL),
  ('b5000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'beasiswa', 'Keperluan pengajuan Beasiswa Unggulan 2026', 'diproses', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Berkas sedang diperiksa, mohon tunggu.'),
  ('b5000000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'visa', 'Keperluan pengajuan visa kunjungan studi ke luar negeri', 'selesai', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Surat sudah bisa diunduh.')
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- Verifikasi cepat (jalankan manual setelah seed):
--   SELECT jenis, status, count(*) FROM surat_keterangan GROUP BY jenis, status;
