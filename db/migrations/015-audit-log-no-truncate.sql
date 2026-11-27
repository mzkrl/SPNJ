-- SuperPNJ — migrasi 015 — audit_log: blokir TRUNCATE + cabut hak mutasi peran aplikasi.
-- Dijalankan via scripts/migrate.sh (role superpnj_owner) SETELAH 014.
-- Idempotent (CREATE OR REPLACE / DROP TRIGGER IF EXISTS / DO bersyarat)
-- supaya aman dijalankan ulang.
--
-- CATATAN PUTARAN 7 (JANGAN ubah isi SQL di bawah — sudah ter-apply live):
-- pengecualian pemilik tabel di fungsi ini DICABUT oleh migrasi 016
-- (db/migrations/016-audit-log-no-truncate-owner.sql): di Neon backend
-- connect sebagai neondb_owner = tableowner, jadi pengecualian itu membuat
-- TRUNCATE lolos dengan kredensial aplikasi. 016 mengganti fungsi ini
-- dengan versi tanpa pengecualian; file ini dipertahankan apa adanya
-- sebagai riwayat.
--
-- ALASAN (temuan putaran 6 Fase 2, MEDIUM — security):
-- - Trigger append-only yang ada (trg_audit_log_immutable, BEFORE UPDATE OR
--   DELETE) TIDAK mencakup TRUNCATE — TRUNCATE tidak memicu trigger baris.
-- - Peran aplikasi memegang arwdDxt di audit_log (termasuk D = TRUNCATE):
--   kredensial aplikasi yang bocor bisa menghapus SELURUH riwayat audit
--   dalam satu statement. SQL yang dibutuhkan sudah tertulis di header
--   core/audit.ts butir (c); migrasi ini mewujudkannya.
--
-- ISI:
--  1. Fungsi public.forbid_audit_mutation() + trigger audit_no_truncate
--     BEFORE TRUNCATE ON audit_log FOR EACH STATEMENT.
--  2. REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM superpnj_app (+
--     superpnj_test, peran aplikasi di test-DB) + GRANT SELECT, INSERT.
--
-- PENYIMPANGAN DARI SQL HEADER core/audit.ts (DIDOKUMENTASIKAN, BUKAN DIAM-DIAM):
--  (a) Fungsi trigger MENGECUALIKAN PEMILIK TABEL (role owner / DBA migrasi):
--      `IF current_user = tableowner THEN RETURN NULL; END IF;`
--      Tanpa pengecualian ini, migrasi ini MEMATAHKAN harness test
--      (scripts/test-fixtures.ts me-reset test-DB dengan TRUNCATE ... CASCADE
--      termasuk audit_log, sebagai owner, di SETIAP run — dibuktikan empiris
--      28 Nov 2026: trigger literal tanpa pengecualian menolak TRUNCATE owner).
--      Peran aplikasi (superpnj_app / superpnj_test) tetap diblokir — baik
--      oleh trigger ini maupun oleh REVOKE di bawah. Satu-satunya yang bisa
--      me-TRUNCATE audit_log adalah DBA pemilik tabel, yaitu jalur perawatan
--      yang sah (bukan jalur aplikasi).
--  (b) Fungsi dibuat di skema public secara eksplisit
--      (public.forbid_audit_mutation) supaya tidak bergantung pada search_path
--      saat migrasi dijalankan (psql owner: "$user", public).
--  (c) REVOKE/GRANT juga untuk superpnj_test: itu peran aplikasi di test-DB
--      (DATABASE_URL harness), dan ia memegang arwdDxt yang sama dengan
--      superpnj_app. Di Neon, kedua role TIDAK ADA — DO block bersyarat
--      (pola migrasi 013) membuat migrasi tetap jalan.
--  (d) Trigger UPDATE/DELETE yang lama (trg_audit_log_immutable, fungsi
--      superpnj.tolak_ubah_audit) TIDAK disentuh — tetap jalan berdampingan
--      (diverifikasi test security P0-09).

-- 1. Fungsi penolak mutasi audit (dipakai trigger TRUNCATE di bawah).
--    Pesan HARUS mengandung 'tidak boleh diubah' — src/test/security.test.ts
--    (P0-09) mencocokkan regex itu.
CREATE OR REPLACE FUNCTION public.forbid_audit_mutation() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  -- Pemilik tabel dikecualikan: reset harness (TRUNCATE ... CASCADE sebagai
  -- owner) + perawatan DBA. Bukan peran aplikasi — lihat header di atas.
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

-- 2. Cabut hak mutasi peran aplikasi; sisakan SELECT + INSERT (satu-satunya
--    yang dibutuhkan penulis audit). Bersyarat per role (pola migrasi 013):
--    di Neon kedua role tidak ada dan migrasi tidak boleh gagal.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'superpnj_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM superpnj_app;
    GRANT SELECT, INSERT ON audit_log TO superpnj_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'superpnj_test') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM superpnj_test;
    GRANT SELECT, INSERT ON audit_log TO superpnj_test;
  END IF;
END $$;
