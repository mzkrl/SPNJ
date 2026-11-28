-- SuperPNJ — migrasi 019 — perbaikan data defect walkthrough organik 28 Nov 2026.
-- Dijalankan MANUAL (bukan via scripts/migrate.sh — skrip itu me-reset +
-- men-seed ulang dan TIDAK idempotent untuk DB live): docker cp file ini ke
-- lab-postgres:/tmp/db/migrations/ lalu psql shim -f (role superpnj_owner).
-- Idempotent: semua INSERT ... ON CONFLICT DO NOTHING, semua UPDATE/DELETE
-- bersyarat (WHERE file_key IS NULL / tautan IS NULL / id <> keep-id) —
-- aman dijalankan 2x tanpa error/duplikat.
--
-- ISI (4 perbaikan data; semuanya juga sudah diterapkan ke db/seed.sql +
-- fragmen db/seed-*.sql supaya seed FRESH menghasilkan data yang sama):
--   §1–§3  Defect #4 (ORMAWA): demo ormawa bukan member/pengurus HMTI.
--   §4     Defect #13: "Peraturan Akademik PNJ" duplikat (2 baris, katalog
--          PERATURAN-AKADEMIK-PNJ yang sama).
--   §5     Defect #13 (tautan sumber): 2 URL resmi terverifikasi.
--   §6     Defect #14 (REPOSITORY): 14 karya seed tanpa berkas (file_key NULL).
--
-- YANG TIDAK ADA DI MIGRASI INI (dicatat jujur, bukan diam-diam):
--   - Typo "(PKL/skripsi" di deskripsi Jurusan TIK (fasilitas D20): string
--     itu TIDAK ADA di database mana pun (grep db/ kosong) — ia hidup di
--     data statis frontend apps/frontend/src/routes/jurusan/data.ts:110
--     (+ routes/directory/services.ts:82). Perbaikannya wewenang fixer
--     frontend, bukan migrasi data.
--   - ISBN buku ("—") + foto fasilitas ("Foto belum tersedia"): kolomnya ADA
--     (buku.isbn, fasilitas.foto_url) tapi seed TIDAK mengisinya — dan TIDAK
--     ADA nilai nyata yang terverifikasi untuk buku/fasilitas demo ini
--     (judul + penulis buku seed adalah data demo fiktif; tidak ada foto
--     resmi fasilitas). Mengarang ISBN/foto = data palsu. Dibiarkan NULL
--     sampai data aslinya tersedia — sisa kosmetik, bukan defect data.
--   - 3 dokumen "[TEST ...] Walkthrough" di live (buatan walkthrough
--     28 Nov) TIDAK dihapus migrasi ini — itu data uji berlabel jelas
--     buatan manusia lewat UI, bukan duplikat seed; penghapusannya
--     keputusan pemilik data, bukan migrasi.
--   - Baris anggota seed lama (Demo Mahasiswa 'Anggota' HMTI,
--     26262626-...) TIDAK dihapus — ia tetap anggota yang sah.

-- ============================================================================
-- §1–§3 — ORMAWA: jadikan demo ormawa Ketua HMTI.
-- ============================================================================
-- AKAR MASALAH (organization/service.ts, dibaca read-only):
--   - isActiveMemberOfOrg: JOIN anggota_organisasi -> mahasiswa -> users,
--     syarat m.user_id = user login. Demo ormawa (bbbbbbbb-...) TIDAK PUNYA
--     baris mahasiswa -> selalu FALSE.
--   - isPengurusOfOrg: syarat pengguna_peran (role='pengurus_ormawa',
--     konteks_type='organisasi', konteks_id=HMTI). Demo ormawa hanya punya
--     peran GLOBAL (konteks NULL) -> selalu FALSE.
--   Akibat: detail organisasi/proker/anggota/dokumentasi HMTI 403 untuk
--   akun yang justru dibuat untuk mengurusnya.
-- PERBAIKAN (3 baris, saling terkait — ketiganya harus ada):
--   §1 baris mahasiswa untuk akun ormawa (NIM 23010002, urutan setelah
--      23010001 milik demo mahasiswa; kelas TI-1A; angkatan 2026).
--   §2 peran pengurus TERIKAT HMTI (konteks_type='organisasi').
--   §3 keanggotaan HMTI jabatan 'Ketua' periode 2026/2027 — konsisten
--      dengan scripts/test-fixtures.ts yang menyebut akun bbbbbbbb-...
--      "Dita (ketua HMJ)"; HMTI kini punya 1 Ketua + 1 Anggota.

-- §1 — baris mahasiswa untuk Demo Pengurus Ormawa.
INSERT INTO mahasiswa (id, user_id, nim, prodi, kelas_id, angkatan) VALUES
  ('b2b2b2b2-b2b2-42b2-82b2-b2b2b2b2b2b2', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '23010002', 'Teknik Informatika', '55555555-5555-4555-8555-555555555555', 2026)
ON CONFLICT DO NOTHING;

-- §2 — peran pengurus terikat HMTI.
INSERT INTO pengguna_peran (user_id, role, konteks_type, konteks_id, aktif) VALUES
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'pengurus_ormawa', 'organisasi', '25252525-2525-4252-8252-252525252525', TRUE)
ON CONFLICT DO NOTHING;

-- §3 — keanggotaan HMTI sebagai Ketua.
INSERT INTO anggota_organisasi (id, organisasi_id, mahasiswa_id, jabatan, periode) VALUES
  ('b3b3b3b3-b3b3-43b3-83b3-b3b3b3b3b3b3', '25252525-2525-4252-8252-252525252525', 'b2b2b2b2-b2b2-42b2-82b2-b2b2b2b2b2b2', 'Ketua', '2026/2027')
ON CONFLICT DO NOTHING;

-- ============================================================================
-- §4 — DOKUMEN: hapus duplikat "Peraturan Akademik PNJ".
-- ============================================================================
-- FAKTA LIVE (SELECT 28 Nov 2026, sebelum migrasi): 2 baris identik —
-- judul 'Peraturan Akademik Politeknik Negeri Jakarta', nomor_dokumen
-- 'PERATURAN-AKADEMIK-PNJ', tahun 2023:
--   - b5600000-0000-4000-8000-000000000001 (id seed.sql saat ini — DIPERTAHANKAN)
--   - b5200000-0000-4000-8000-000000000001 (id penomoran LAMA fragmen
--     db/seed-dokumen.sql sebelum penggabungan ke seed.sql — DIHAPUS)
-- KRITERIA KEEP (eksplisit): pertahankan SATU baris yang id-nya sama dengan
-- db/seed.sql saat ini (b5600000-...001); hapus SEMUA baris lain dengan
-- nomor_dokumen yang sama. Guard EXISTS: bila baris keep entah bagaimana
-- tidak ada, JANGAN hapus apa pun (lebih baik duplikat bertahan daripada
-- dokumen hilang total). Tidak ada FK yang menunjuk ke dokumen, jadi DELETE
-- aman. (Catatan: laporan walkthrough menyebut tahun 2024 / katalog
-- PNJ-DOK-001 di sebagian role — data live yang sebenarnya: keduanya 2023
-- / PERATURAN-AKADEMIK-PNJ; tahun/katalog laporan itu keliru, duplikatnya
-- sendiri nyata.)
DELETE FROM dokumen
WHERE nomor_dokumen = 'PERATURAN-AKADEMIK-PNJ'
  AND id <> 'b5600000-0000-4000-8000-000000000001'
  AND EXISTS (SELECT 1 FROM dokumen WHERE id = 'b5600000-0000-4000-8000-000000000001');

-- ============================================================================
-- §5 — DOKUMEN: tautan sumber resmi yang TERVERIFIKASI (2 dokumen).
-- ============================================================================
-- Diverifikasi 28 Nov 2026 dengan membuka langsung URL-nya (fetch +
-- baca isi PDF):
--   - Peraturan Akademik (b5600000-...001, tahun 2023): PDF "Peraturan
--     Pendidikan PNJ TA2023-2024" di akademik.pnj.ac.id — Keputusan Senat
--     No. 004/PL3.1/OT/2018 tentang Peraturan Pendidikan PNJ. Nama file
--     TA2023-2024 konsisten dengan tahun 2023 di seed.
--   - Statuta (b5200000-...005, tahun 2021): PDF "STATUTA PNJ tahun 2018"
--     di spm.pnj.ac.id — Permenristekdikti No. 35 Tahun 2018 tentang
--     Statuta PNJ. (URL mengandung spasi apa adanya sesuai sumber.)
-- 6 dokumen lain tetap tautan NULL: tidak ada URL yang bisa diverifikasi
-- untuk Kode Etik, 2 SOP, Renstra, dan 2 Ketetapan Senat — mengarang URL
-- akan membuat tautan mati. Hanya diisi bila tautan IS NULL (idempotent;
-- tidak menimpa tautan yang sudah diisi admin lewat PATCH).
UPDATE dokumen
SET tautan = 'https://akademik.pnj.ac.id/upload/artikel/files/Peraturan%20Pendidikan%20PNJ%20TA2023-2024-REV20032023_1681111048.pdf'
WHERE id = 'b5600000-0000-4000-8000-000000000001' AND tautan IS NULL;

UPDATE dokumen
SET tautan = 'https://spm.pnj.ac.id/upload/artikel/files/STATUTA PNJ tahun 2018.pdf'
WHERE id = 'b5200000-0000-4000-8000-000000000005' AND tautan IS NULL;

-- ============================================================================
-- §6 — REPOSITORY: lampirkan file_key + file_nama ke 14 karya seed.
-- ============================================================================
-- Pola key SAMA seperti service unggah (repository/service.ts):
-- file_key = 'repository/<id>.pdf', bucket private-docs. file_nama =
-- judul karya yang dipadatkan + '.pdf' (<= 100 karakter, sama dengan
-- db/seed.sql + fragmen seed-repository/seed-tik). PDF-nya sendiri dibuat
-- + diunggah scripts/attach-repository-files.ts (sekali jalan, baca
-- file_key dari DB) — migrasi ini HANYA menautkan metadata, TIDAK
-- mengunggah berkas.
-- HANYA 14 id seed (a3000000-... + b5400000-...) dan HANYA bila file_key
-- masih NULL: karya yang diunggah user lewat API (UUID acak) TIDAK
-- disentuh, dan file_key yang sudah terisi TIDAK ditimpa. 12 karya
-- 'dipublikasikan' + 1 'diajukan' (SuperPNJ — bahan kurasi demo) +
-- 1 'ditolak' (contoh) semuanya dapat berkas; visibilitas unduh tetap
-- diatur service (canView) — berkas tidak mengubah siapa boleh unduh.
UPDATE karya_ilmiah SET file_key = 'repository/a3000000-0000-4000-8000-000000000001.pdf', file_nama = 'Rancang Bangun Sistem Informasi Akademik Berbasis Web di PNJ.pdf' WHERE id = 'a3000000-0000-4000-8000-000000000001' AND file_key IS NULL;
UPDATE karya_ilmiah SET file_key = 'repository/a3000000-0000-4000-8000-000000000002.pdf', file_nama = 'Analisis Keamanan Jaringan Komputer di Laboratorium Teknik Elektro.pdf' WHERE id = 'a3000000-0000-4000-8000-000000000002' AND file_key IS NULL;
UPDATE karya_ilmiah SET file_key = 'repository/a3000000-0000-4000-8000-000000000003.pdf', file_nama = 'Penerapan Internet of Things untuk Monitoring Suhu Ruangan Laboratorium.pdf' WHERE id = 'a3000000-0000-4000-8000-000000000003' AND file_key IS NULL;
UPDATE karya_ilmiah SET file_key = 'repository/a3000000-0000-4000-8000-000000000004.pdf', file_nama = 'Praktik Kerja Lapangan di PT Telekomunikasi Indonesia - Implementasi Jaringan FTTH.pdf' WHERE id = 'a3000000-0000-4000-8000-000000000004' AND file_key IS NULL;
UPDATE karya_ilmiah SET file_key = 'repository/a3000000-0000-4000-8000-000000000005.pdf', file_nama = 'Perancangan Sistem Informasi Manajemen Aset Laboratorium Teknik Mesin.pdf' WHERE id = 'a3000000-0000-4000-8000-000000000005' AND file_key IS NULL;
UPDATE karya_ilmiah SET file_key = 'repository/a3000000-0000-4000-8000-000000000006.pdf', file_nama = 'Analisis Penerapan Akuntansi Biaya pada Usaha Mikro di Jakarta.pdf' WHERE id = 'a3000000-0000-4000-8000-000000000006' AND file_key IS NULL;
UPDATE karya_ilmiah SET file_key = 'repository/a3000000-0000-4000-8000-000000000007.pdf', file_nama = 'SuperPNJ - Satu Portal Terpadu untuk Seluruh Layanan Administrasi PNJ.pdf' WHERE id = 'a3000000-0000-4000-8000-000000000007' AND file_key IS NULL;
UPDATE karya_ilmiah SET file_key = 'repository/a3000000-0000-4000-8000-000000000008.pdf', file_nama = 'Studi Kelayakan Pembangkit Listrik Tenaga Surya di Gedung Kuliah.pdf' WHERE id = 'a3000000-0000-4000-8000-000000000008' AND file_key IS NULL;
UPDATE karya_ilmiah SET file_key = 'repository/b5400000-0000-4000-8000-000000000001.pdf', file_nama = 'Laporan PKL di PT Telkom Indonesia - Migrasi Layanan IndiHome ke Fiber Optik.pdf' WHERE id = 'b5400000-0000-4000-8000-000000000001' AND file_key IS NULL;
UPDATE karya_ilmiah SET file_key = 'repository/b5400000-0000-4000-8000-000000000002.pdf', file_nama = 'Laporan PKL di UPATIK PNJ - Pengembangan Sistem Informasi Akademik.pdf' WHERE id = 'b5400000-0000-4000-8000-000000000002' AND file_key IS NULL;
UPDATE karya_ilmiah SET file_key = 'repository/b5400000-0000-4000-8000-000000000003.pdf', file_nama = 'Laporan PKL di PT PLN - Sistem Monitoring Jaringan Distribusi.pdf' WHERE id = 'b5400000-0000-4000-8000-000000000003' AND file_key IS NULL;
UPDATE karya_ilmiah SET file_key = 'repository/b5400000-0000-4000-8000-000000000004.pdf', file_nama = 'Laporan Praktikum Jaringan Komputer - Konfigurasi Routing dan Switching di Laboratorium TIK.pdf' WHERE id = 'b5400000-0000-4000-8000-000000000004' AND file_key IS NULL;
UPDATE karya_ilmiah SET file_key = 'repository/b5400000-0000-4000-8000-000000000005.pdf', file_nama = 'Laporan Proyek Akhir - Aplikasi Manajemen Praktikum Laboratorium TIK.pdf' WHERE id = 'b5400000-0000-4000-8000-000000000005' AND file_key IS NULL;
UPDATE karya_ilmiah SET file_key = 'repository/b5400000-0000-4000-8000-000000000006.pdf', file_nama = 'Dokumen Panduan Laboratorium TIK - Tata Tertib dan Prosedur Penggunaan Peralatan.pdf' WHERE id = 'b5400000-0000-4000-8000-000000000006' AND file_key IS NULL;

-- Verifikasi cepat (jalankan manual setelah migrasi):
--   SELECT count(*) FROM mahasiswa WHERE user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';  -- harus 1
--   SELECT jabatan FROM anggota_organisasi WHERE mahasiswa_id = 'b2b2b2b2-b2b2-42b2-82b2-b2b2b2b2b2b2';  -- 'Ketua'
--   SELECT count(*) FROM dokumen WHERE nomor_dokumen = 'PERATURAN-AKADEMIK-PNJ';  -- harus 1
--   SELECT count(*) FROM dokumen WHERE tautan IS NOT NULL;  -- harus 2
--   SELECT count(*) FROM karya_ilmiah WHERE file_key IS NOT NULL;  -- harus 14 (seed saja)
--   SELECT count(*) FROM karya_ilmiah WHERE status = 'dipublikasikan' AND file_key IS NULL;  -- harus 0
