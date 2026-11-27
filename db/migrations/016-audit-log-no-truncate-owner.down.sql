-- SuperPNJ — migrasi 016 — ROLLBACK (DOWN) cabut-pengecualian-owner.
-- HANYA dijalankan manual saat migrasi 016 perlu dibatalkan (BUKAN bagian
-- dari scripts/migrate.sh).
-- PERINGATAN: rollback MENGEMBALIKAN lubang keamanan putaran 7 — pemilik
-- tabel (di Neon: neondb_owner = kredensial aplikasi) bisa lagi
-- me-TRUNCATE audit_log. Jangan jalankan di produksi kecuali disetujui
-- koordinator. Trigger UPDATE/DELETE lama (trg_audit_log_immutable) TIDAK
-- disentuh rollback ini (ia sudah ada sebelum 015 dan tetap melindungi
-- dari UPDATE/DELETE).

-- Kembalikan fungsi 015 (DENGAN pengecualian pemilik tabel).
CREATE OR REPLACE FUNCTION public.forbid_audit_mutation() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF current_user = (
    SELECT tableowner FROM pg_tables WHERE tablename = 'audit_log' LIMIT 1
  ) THEN
    RETURN NULL;
  END IF;
  RAISE EXCEPTION 'audit_log is append-only (tidak boleh diubah atau dihapus)';
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS audit_no_truncate ON audit_log;
CREATE TRIGGER audit_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION public.forbid_audit_mutation();
