-- SuperPNJ — migrasi 013 — Log akses API (api_access_logs).
-- Dijalankan via scripts/migrate.sh (role superpnj_owner) SETELAH 012.
-- Idempotent (IF NOT EXISTS / DROP TRIGGER IF EXISTS) supaya aman dijalankan ulang.
--
-- KEPUTUSAN DESAIN (koordinator Fase 1, mengikat):
-- - Tabel ini BUKAN perluasan audit_log. Audit log mencatat AKSI BISNIS
--   (siapa mengubah apa); access log mencatat TELEMETRI REQUEST (siapa
--   memanggil endpoint apa, dengan key apa, hasilnya apa). Retensi dan
--   volumenya beda: access log ditulis di SETIAP request /api/v1 dan
--   dihapus setelah 90 hari, audit log dipertahankan.
-- - Append-only: UPDATE diblokir trigger di bawah (tidak ada alasan sah
--   mengubah baris log). DELETE sengaja TIDAK diblokir trigger — SATU-SATUNYA
--   penghapus yang sah adalah job retensi 90 hari (lihat bawah + core/access-log.ts):
--     DELETE FROM api_access_logs WHERE created_at < now() - interval '90 days';
--   Jangan DELETE baris dari tempat lain (seed-reset TIDAK menyentuh tabel ini).
-- - TIDAK ADA FK ke users / api_keys (sengaja, mengikuti audit_log):
--   baris log harus tetap bermakna walau user/key-nya sudah dihapus, dan
--   flush batched TIDAK BOLEH gagal gara-gara FK (key dicabut/dihapus di
--   antara request dan flush).
-- - TIDAK PERNAH ada secret di tabel ini: hanya key_prefix (12 karakter,
--   'spnj_' + 7 acak) + key_id (UUID baris api_keys). Raw key, password,
--   token, cookie session, header Authorization, dan request body TIDAK
--   PERNAH ditulis ke sini (ditegakkan di core/access-log.ts — kolomnya
--   memang tidak ada).
-- - `path` menyimpan POLA route (mis. /api/v1/dokumen/:id), BUKAN URL mentah:
--   query string TIDAK PERNAH disimpan (bisa berisi token/PII).
-- - `ip` INET: hanya IP yang valid (isIP) yang disimpan; header yang
--   bukan IP disimpan sebagai NULL, bukan sebagai teks mentah.
-- - Index dipilih untuk 4 query deteksi di core/access-log.ts
--   (DETECTION_QUERIES): burst per key_prefix per menit, 403 berulang per
--   user/key, endpoint terbanyak per role, key dari banyak IP.

CREATE TABLE IF NOT EXISTS api_access_logs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  request_id   TEXT NOT NULL,
  user_id      UUID,
  active_role  role_enum,
  auth_method  VARCHAR(10) NOT NULL CHECK (auth_method IN ('cookie', 'bearer', 'none')),
  key_id       UUID,
  key_prefix   VARCHAR(20),
  method       VARCHAR(10) NOT NULL,
  path         TEXT NOT NULL,
  status       SMALLINT NOT NULL CHECK (status BETWEEN 100 AND 599),
  ip           INET,
  user_agent   TEXT,
  duration_ms  INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0)
);

CREATE INDEX IF NOT EXISTS idx_api_access_logs_created ON api_access_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_access_logs_key_prefix ON api_access_logs (key_prefix, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_access_logs_user ON api_access_logs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_access_logs_status ON api_access_logs (status, created_at DESC);

-- Append-only (UPDATE saja; DELETE milik retensi 90 hari — lihat header).
CREATE OR REPLACE FUNCTION tolak_ubah_api_access_logs() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'api_access_logs bersifat append-only (tidak boleh diubah)';
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_api_access_logs_no_update ON api_access_logs;
CREATE TRIGGER trg_api_access_logs_no_update
  BEFORE UPDATE ON api_access_logs
  FOR EACH ROW EXECUTE FUNCTION tolak_ubah_api_access_logs();

-- Hak akses peran runtime (eksplisit — JANGAN andalkan default privileges:
-- peran owner TIDAK punya ALTER DEFAULT PRIVILEGES untuk superpnj_app di
-- semua lingkungan, dan migrasi 009–012 tidak membawa GRANT). UPDATE
-- sengaja TIDAK diberikan (append-only: trigger di atas + tanpa hak UPDATE).
-- GRANT BERSYARAT: role superpnj_app hanya ada di Postgres self-hosted
-- (test-DB lokal / lab-postgres VPS). Di Neon, aplikasi terhubung sebagai
-- role owner (pemilik tabel — sudah punya semua hak), dan role
-- superpnj_app TIDAK ADA sehingga GRANT tanpa syarat menggagalkan migrasi
-- (ditemukan saat deploy 28 Nov 2026: ERROR role "superpnj_app" does not
-- exist). Maka: grant hanya bila role-nya ada.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'superpnj_app') THEN
    GRANT SELECT, INSERT, DELETE ON api_access_logs TO superpnj_app;
  END IF;
END $$;

-- RETENSI 90 HARI (dijalankan core/access-log.ts dari jalur flush, sekali
-- sehari, best-effort — JANGAN tiap request):
--   DELETE FROM api_access_logs WHERE created_at < now() - interval '90 days';
