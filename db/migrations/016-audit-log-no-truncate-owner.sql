-- SuperPNJ — migrasi 016 — audit_log: cabut pengecualian pemilik tabel dari
-- penolak TRUNCATE (migrasi 015 masih menyisakan lubang di live Neon).
-- Dijalankan via scripts/migrate.sh (role superpnj_owner) SETELAH 015.
-- Idempotent (CREATE OR REPLACE / DROP TRIGGER IF EXISTS / DO bersyarat)
-- supaya aman dijalankan ulang.
--
-- ALASAN (temuan putaran 7 Fase 2, MEDIUM — security, prioritas 1):
-- - Migrasi 015 mengecualikan pemilik tabel dari fungsi
--   public.forbid_audit_mutation() — TRUNCATE sebagai owner LOLOS.
-- - Di Neon, backend connect sebagai `neondb_owner` = tableowner audit_log,
--   dan REVOKE 015 no-op (role superpnj_app tidak ada di Neon) — jadi
--   TRUNCATE lolos dengan kredensial aplikasi. Dibuktikan scanner putaran 7
--   di test-DB scratch: TRUNCATE sebagai owner -> sukses; sebagai
--   superpnj_app pasca-REVOKE -> permission denied; fungsi tanpa
--   pengecualian -> ERROR append-only.
-- - Migrasi ini MENGGANTI fungsi itu dengan versi TANPA pengecualian:
--   SIAPA PUN (owner, DBA, peran aplikasi) yang me-TRUNCATE audit_log
--   mendapat ERROR 'audit_log is append-only (tidak boleh diubah atau
--   dihapus)'. Perawatan yang butuh mengosongkan audit_log harus
--   DROP TRIGGER audit_no_truncate dulu (jalur DBA sadar, bukan jalur
--   aplikasi) — lihat down file ini untuk rollback.
--
-- RISIKO YANG DITERIMA (keputusan koordinator, putaran 7 — JANGAN kerjakan
-- di sini): pemisahan role least-privilege `superpnj_app` di Neon + ganti
-- DATABASE_URL TIDAK dilakukan malam ini — risiko operasional H-1 (grant
-- 56 tabel + ganti .env VPS) lebih besar dari gain marginalnya, karena
-- kredensial owner memang sudah setara kompromi penuh DB (bisa DROP
-- TABLE/TRIGGER). Trigger ini menutup jalur TRUNCATE trivial via koneksi
-- aplikasi; ia BUKAN pengganti pemisahan role.
--
-- DAMPAK KE HARNESS (putaran 7, bersamaan dengan migrasi ini):
-- - scripts/test-fixtures.ts TIDAK LAGI me-TRUNCATE audit_log saat reset
--   (audit_log dikeluarkan dari RESET_TABLES — tanpa FK pasca-014, CASCADE
--   tabel lain tidak menyentuhnya; asersi audit sudah berbasis delta sejak
--   putaran 6). Tanpa perubahan itu, harness reset sebagai owner akan
--   DITOLAK trigger ini di setiap run.
-- - Seed-reset produksi (core/seed.ts) TIDAK PERNAH me-truncate audit_log
--   (RESET_TABLES di sana tidak memuatnya), jadi tidak terdampak.
--
-- ISI:
--  1. CREATE OR REPLACE FUNCTION public.forbid_audit_mutation() TANPA
--     pengecualian owner (selalu RAISE EXCEPTION) + trigger
--     audit_no_truncate BEFORE TRUNCATE dibuat ulang di atasnya.
--  2. REVOKE/GRANT 015 DIULANG (idempotent, bersyarat per role) supaya
--     migrasi ini mandiri bila 015 terlewat: peran aplikasi tetap hanya
--     SELECT + INSERT di audit_log.

-- 1. Fungsi penolak mutasi audit — TANPA pengecualian siapa pun.
--    Pesan HARUS mengandung 'tidak boleh diubah' — src/test/security.test.ts
--    (P0-09) mencocokkan regex itu.
CREATE OR REPLACE FUNCTION public.forbid_audit_mutation() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  -- Putaran 7: TIDAK ADA pengecualian pemilik tabel. Versi 015
  -- mengecualikan tableowner supaya reset harness (TRUNCATE ... CASCADE
  -- sebagai owner) tetap jalan — pengecualian itu yang membuat TRUNCATE
  -- lolos di Neon (backend = neondb_owner = tableowner). Harness putaran 7
  -- tidak lagi me-TRUNCATE audit_log, jadi pengecualian ini dicabut.
  RAISE EXCEPTION 'audit_log is append-only (tidak boleh diubah atau dihapus)';
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS audit_no_truncate ON audit_log;
CREATE TRIGGER audit_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION public.forbid_audit_mutation();

-- 2. Ulangi cabut hak mutasi peran aplikasi (015); sisakan SELECT + INSERT.
--    Bersyarat per role (pola migrasi 013): di Neon kedua role tidak ada
--    dan migrasi tidak boleh gagal.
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
