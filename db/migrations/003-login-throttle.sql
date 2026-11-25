-- SuperPNJ — migrasi 003-login-throttle.sql (UP)
-- Dijalankan SETELAH 002-reservations-sessions.sql.
-- Isi: tabel KANONIK login_throttle (panduan §2f, security.md A-03/A-04 + B-14).
--
-- identifier TEXT PK — satu baris per kunci throttle:
--   'acct:<email-lowercase>'  lockout login per akun (5 gagal -> kunci 15 menit)
--   'ip:<ip>'                 rate limit login per IP (A-04: 10/menit)
--   'rl:<jenis>:<id-...>'     rate limit endpoint sensitif B-14 (presensi,
--                             registrasi event, verifikasi sertifikat,
--                             laporan/peminjaman) — satu mekanisme tabel.
-- attempts INT — hitungan gagal berturut-turut (login) ATAU hitungan dalam
--   jendela berjalan (B-14). Reset ke 0 saat login berhasil.
-- locked_until TIMESTAMPTZ — NULL bila tidak terkunci.
-- updated_at TIMESTAMPTZ — jangkar jendela B-14 + jejak terakhir diubah.
--
-- MENGGANTIKAN login_attempts (002, kolom failed_count): data lama disalin
-- bila tabel itu ada, supaya hitungan tidak hilang saat upgrade. Tabel lama
-- TIDAK di-drop di sini — core/rate-limit.ts masih membacanya; penghapusan
-- diputuskan koordinator setelah semua pemakai pindah ke tabel ini.
-- JANGAN ubah 002 — migrasi ini berdiri sendiri dan idempotent
-- (CREATE TABLE IF NOT EXISTS + INSERT ... ON CONFLICT DO NOTHING).

-- ============ 1. Tabel login_throttle ============
CREATE TABLE IF NOT EXISTS login_throttle (
  identifier TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- SENGAJA tanpa CHECK pada locked_until: baris lama yang disalin dari
-- login_attempts bisa membawa locked_until yang sudah kedaluwarsa — CHECK
-- "locked_until > updated_at" akan menggagalkan salinan itu. Kedaluwarsa
-- ditangani di kode (cek `locked_until > now()`), bukan di constraint.
COMMENT ON TABLE login_throttle IS
  'Throttle login + rate limit endpoint sensitif (panduan §2f, security A-03/A-04/B-14). Satu baris per identifier; lockout login 5 gagal -> 15 menit.';

-- Index untuk pembersihan berkala (hapus baris yang sudah lama tidak terkunci
-- dan hitungannya 0) — lookup per identifier tetap lewat PK.
CREATE INDEX IF NOT EXISTS idx_login_throttle_locked_until
  ON login_throttle (locked_until) WHERE locked_until IS NOT NULL;

-- ============ 2. Salin data lama dari login_attempts (bila ada) ============
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'login_attempts') THEN
    INSERT INTO login_throttle (identifier, attempts, locked_until, updated_at)
    SELECT identifier, failed_count, locked_until, updated_at FROM login_attempts
    ON CONFLICT (identifier) DO NOTHING;
  END IF;
END $$;

-- ============ 3. Verifikasi (jalankan manual pasca-migrasi) ============
-- SELECT count(*) FROM login_throttle;  -- 0 di DB baru (atau = isi login_attempts lama)
-- INSERT INTO login_throttle (identifier) VALUES ('acct:uji@demo.superpnj.id')
--   ON CONFLICT (identifier) DO NOTHING;
-- DELETE FROM login_throttle WHERE identifier = 'acct:uji@demo.superpnj.id';
