-- SuperPNJ — migrasi 014 — audit_log: aktor_id / entitas_id nullable + lepas FK.
-- Dijalankan via scripts/migrate.sh (role superpnj_owner) SETELAH 013.
-- Idempotent (IF EXISTS / pengecekan information_schema) supaya aman dijalankan ulang.
--
-- ALASAN (temuan putaran 5 Fase 2, D5):
-- - Kontrak panduan §2e butir 3: kolom audit_log TANPA FK ke tabel lain —
--   `aktor_id` / `entitas_id` adalah UUID mentah, boleh NULL — supaya
--   LOGIN_FAILED (aktor belum diketahui / email tak dikenal) dan SEED_RESET
--   (aktor sistem) tetap bisa dicatat, dan supaya seed-reset yang
--   me-TRUNCATE tabel bisnis tidak menyentuh audit.
-- - Skema kanonik (database-schema.sql) memberi aktor_id NOT NULL + FK ke
--   users(id) dan entitas_id NOT NULL — melanggar kontrak itu. Akibatnya
--   LOGIN_FAILED email-tak-dikenal TIDAK PERNAH bisa ditulis ke audit_log.
-- - Migrasi ini menyelaraskan tabel ke kontrak: kedua kolom jadi nullable,
--   FK aktor_id -> users dilepas.
--
-- KEAMANAN / APPEND-ONLY — TIDAK BERUBAH:
-- - Trigger trg_audit_log_immutable (BEFORE UPDATE OR DELETE) TIDAK
--   disentuh — baris yang sudah ada tetap tidak bisa diubah/dihapus.
-- - Tidak ada baris yang diubah/dihapus migrasi ini (hanya ALTER kolom).
-- - Tidak ada GRANT baru: tabel sudah ada; peran runtime sudah punya hak
--   SELECT/INSERT. GRANT BERSYARAT ala migrasi 013 TIDAK diperlukan di sini
--   (tidak ada objek baru yang butuh hak).
-- - Peran superpnj_app TIDAK disebut di file ini sama sekali.
-- - Nullable tidak melemahkan riwayat: baris lama semuanya punya aktor_id
--   dan entitas_id terisi (constraint lama menjaminnya); hanya baris BARU
--   untuk aksi tanpa aktor/entitas (LOGIN_FAILED, SEED_RESET) yang boleh NULL.

-- 1. Lepas FK aktor_id -> users(id) (bila masih ada — nama constraint
--    default Postgres dari database-schema.sql; IF EXISTS supaya idempotent).
ALTER TABLE audit_log DROP CONSTRAINT IF EXISTS audit_log_aktor_id_fkey;

-- 2. Longgarkan NOT NULL (IF EXISTS di Postgres tidak berlaku untuk ALTER
--    COLUMN ... DROP NOT NULL — dijaga dengan DO block atas
--    information_schema supaya aman dijalankan ulang).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'audit_log' AND column_name = 'aktor_id' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE audit_log ALTER COLUMN aktor_id DROP NOT NULL;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'audit_log' AND column_name = 'entitas_id' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE audit_log ALTER COLUMN entitas_id DROP NOT NULL;
  END IF;
END $$;
