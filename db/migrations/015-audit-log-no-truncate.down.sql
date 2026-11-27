-- SuperPNJ — migrasi 015 — ROLLBACK (DOWN) audit_log no-truncate.
-- HANYA dijalankan manual saat migrasi 015 perlu dibatalkan (BUKAN bagian
-- dari scripts/migrate.sh).
-- PERINGATAN: rollback MENGEMBALIKAN lubang keamanan putaran 6 — peran
-- aplikasi bisa lagi me-TRUNCATE audit_log. Jangan jalankan di produksi
-- kecuali disetujui koordinator. Trigger UPDATE/DELETE lama
-- (trg_audit_log_immutable) TIDAK disentuh rollback ini (ia sudah ada
-- sebelum 015 dan tetap melindungi dari UPDATE/DELETE).

DROP TRIGGER IF EXISTS audit_no_truncate ON audit_log;
DROP FUNCTION IF EXISTS public.forbid_audit_mutation();

-- Kembalikan hak mutasi peran aplikasi seperti sebelum 015.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'superpnj_app') THEN
    GRANT UPDATE, DELETE, TRUNCATE ON audit_log TO superpnj_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'superpnj_test') THEN
    GRANT UPDATE, DELETE, TRUNCATE ON audit_log TO superpnj_test;
  END IF;
END $$;
