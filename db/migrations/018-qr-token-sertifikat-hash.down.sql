-- SuperPNJ — migrasi 018 — ROLLBACK (DOWN).
-- HANYA dijalankan manual saat migrasi 018 perlu dibatalkan (BUKAN bagian
-- dari scripts/migrate.sh).
-- PERINGATAN: rollback MENGEMBALIKAN lubang putaran 12 — verifikasi token QR
-- (E09) + verifikasi sertifikat (UC-06) kembali memakai plaintext. Service
-- putaran 12 memakai lookup hash DENGAN fallback token_hash IS NULL, jadi
-- service tetap jalan setelah rollback ini (fallback plaintext aktif untuk
-- semua baris) — rollback aman secara fungsional, hanya melemahkan keamanan.
-- Backfill hash yang sudah dihitung TIDAK bisa dikembalikan dari DOWN ini
-- (nilainya hilang bersama kolom); jalankan ulang migrasi 018 UP untuk
-- menghitungnya kembali.

-- 1. Lepas indeks + kolom hash kode verifikasi sertifikat.
DROP INDEX IF EXISTS idx_sertifikat_kode_hash;
ALTER TABLE sertifikat DROP COLUMN IF EXISTS kode_verifikasi_hash;

-- 2. Lepas indeks + kolom hash token QR.
DROP INDEX IF EXISTS idx_qr_token_event_hash;
ALTER TABLE qr_token_event DROP COLUMN IF EXISTS token_hash;

-- 3. pgcrypto DIBIARKAN terpasang (ekstensi dipakai umum; mencabutnya bisa
--    merusak objek lain yang bergantung padanya).
