-- SuperPNJ — migrasi 018 — hash SHA-256 token QR + kode verifikasi sertifikat.
-- Dijalankan via scripts/migrate.sh (role superpnj_owner) SETELAH 017.
-- Idempotent (DO bersyarat / ADD COLUMN IF NOT EXISTS) supaya aman
-- dijalankan ulang, dan aman bila database-schema.sql sudah memuat
-- kolom yang sama (fresh build).
--
-- ALASAN (temuan putaran 12 Fase 2, RENDAH-1/RENDAH-5):
-- - Token QR (6 karakter) + kode verifikasi sertifikat disimpan PLAINTEXT
--   di DB (qr_token_event.token, sertifikat.kode_verifikasi). Bocornya DB
--   (dump/backup/log) langsung memberi penyerang kredensial presensi +
--   kode verifikasi sertifikat. Pola repo (session/api-key: sha256Hex)
--   menyimpan HANYA hash — verifikasi membandingkan hash, bukan plaintext.
--
-- DESAIN TRANSISI (dipilih yang paling aman — lihat event/service.ts):
-- - Kolom BARU token_hash / kode_verifikasi_hash (VARCHAR(64), hex SHA-256)
--   + backfill hash dari nilai plaintext yang ada (pgcrypto digest).
--   Kode BARU menulis hash di setiap INSERT, dan verifikasi (presensi E09
--   + verifikasi sertifikat publik UC-06) memakai lookup HASH dulu.
-- - Kolom PLAINTEXT TIDAK DIHAPUS di migrasi ini. Alasannya: dua kontrak
--   baca masih butuh nilai aslinya — GET /:id/qr-token menampilkan token
--   ke panitia untuk dibuat QR (E10, test menegaskan GET = token yang
--   dibuat POST), dan E11/E13 menampilkan kode_verifikasi ke pemilik
--   sertifikat (test menegaskan format kode). Hash satu arah tidak bisa
--   dibalik untuk tampilan itu. Jadi plaintext dipertahankan sebagai
--   SUMBER TAMPILAN saja dan TIDAK LAGI dipakai untuk verifikasi — kecuali
--   fallback baris yang token_hash-nya NULL (DB yang belum di-backfill /
--   seed lama yang lolos migrasi): fallback itu HANYA bila hash NULL,
--   bukan bila hash tidak cocok. Penghapusan kolom plaintext adalah
--   pekerjaan lanjutan yang butuh perubahan kontrak tampil (mis. token
--   hanya dikembalikan sekali saat POST create) — dicatat di laporan
--   putaran 12, bukan dikerjakan diam-diam di sini.
-- - Sisa risiko yang diakui: selama kolom plaintext masih ada, bocornya DB
--   masih membocorkan token/kode — hash di sini adalah defense-in-depth
--   untuk jalur VERIFIKASI (tidak ada lagi SELECT ... WHERE token = <input>
--   / kode_verifikasi = <input>), bukan penghapusan total rahasia dari DB.
--
-- RENDAH-4 (putaran 13 — JUJUR, bukan janji): hash di atas TIDAK diberi
-- salt — dan itu SENGAJA, bukan kelalaian. Selama kolom plaintext masih
-- dipertahankan untuk kontrak tampil (GET token/kode), salt tidak menambah
-- perlindungan bagi pembaca DB: penyerang yang membaca DB sudah memegang
-- plaintext-nya langsung, jadi salt atas hash 31^6/31^8 bukan batas
-- keamanan. Menambah salt sekarang hanya teater keamanan. Hash penuh
-- (tanpa plaintext sama sekali) adalah pekerjaan pasca-final yang butuh
-- perubahan kontrak tampil (mis. token hanya dikembalikan sekali saat POST
-- create). Risiko residual ini DITERIMA dan dicatat di laporan putaran 13.
--
-- PRA-SYARAT DATA: tidak ada — backfill menghitung hash untuk semua baris
-- yang ada; baris baru wajib mengisi hash di service (bukan CHECK DB,
-- supaya seed/test lama yang INSERT langsung tetap jalan — fallback
-- token_hash IS NULL di service menutupinya).

-- 0. pgcrypto untuk digest() (SHA-256) saat backfill.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Kolom hash token QR.
ALTER TABLE qr_token_event ADD COLUMN IF NOT EXISTS token_hash VARCHAR(64);
CREATE INDEX IF NOT EXISTS idx_qr_token_event_hash ON qr_token_event (token_hash);

-- 2. Backfill hash token QR dari plaintext yang ada.
UPDATE qr_token_event
SET token_hash = encode(digest(token, 'sha256'), 'hex')
WHERE token_hash IS NULL AND token IS NOT NULL;

-- 3. Kolom hash kode verifikasi sertifikat.
ALTER TABLE sertifikat ADD COLUMN IF NOT EXISTS kode_verifikasi_hash VARCHAR(64);
CREATE INDEX IF NOT EXISTS idx_sertifikat_kode_hash ON sertifikat (kode_verifikasi_hash);

-- 4. Backfill hash kode verifikasi dari plaintext yang ada.
UPDATE sertifikat
SET kode_verifikasi_hash = encode(digest(kode_verifikasi, 'sha256'), 'hex')
WHERE kode_verifikasi_hash IS NULL AND kode_verifikasi IS NOT NULL;
