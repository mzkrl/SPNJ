-- SuperPNJ — migrasi 009 — API key per-user (otomatisasi / MCP sendiri).
-- Dijalankan via scripts/migrate.sh (role superpnj_owner) SETELAH 008.
-- Idempotent (IF NOT EXISTS) supaya aman dijalankan ulang.
--
-- KEPUTUSAN KEAMANAN (mengikat):
-- - Raw key TIDAK PERNAH disimpan: hanya SHA-256 hex dari key lengkap
--   (key_hash, UNIQUE) + key_prefix (12 karakter pertama, 'spnj_' + 7
--   karakter acak) untuk identifikasi di daftar. Key lengkap hanya
--   ditampilkan SEKALI di respons pembuatan — sesudah itu tidak bisa
--   diambil lagi dari mana pun (bahkan oleh pemiliknya).
-- - Key TIDAK menyimpan peran: peran aktif diambil dari users.role_aktif
--   + pengguna_peran PADA TIAP REQUEST (core/api-keys-auth.ts) — semantik
--   yang sama dengan sesi web. Ganti peran tetap HANYA lewat cookie
--   session (POST /auth/switch-role); key tidak bisa ganti peran.
-- - Key yang dicabut (revoked_at terisi) atau kedaluwarsa (expires_at
--   lewat) langsung ditolak 401 di verifikasi — tanpa masa tenggang.
-- - user_id ON DELETE CASCADE: hapus user -> semua key-nya ikut terhapus.
-- - expires_at sengaja nullable dan TIDAK diisi dari API v1 saat ini
--   (POST /api-keys hanya menerima {nama}); kolom disiapkan untuk
--   kedaluwarsa per-key bila Lead memintanya nanti.
-- - Rate-limit pembuatan (maks 10/jam/user) + batas maks 5 key AKTIF
--   ditegakkan di service (bukan CHECK DB) — lihat
--   apps/backend/src/modules/api-keys/service.ts.

CREATE TABLE IF NOT EXISTS api_keys (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  nama         VARCHAR(100) NOT NULL CHECK (char_length(nama) >= 1),
  key_prefix   VARCHAR(20) NOT NULL CHECK (starts_with(key_prefix, 'spnj_')),
  key_hash     TEXT NOT NULL UNIQUE,
  expires_at   TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_keys_user_active ON api_keys (user_id) WHERE revoked_at IS NULL;
