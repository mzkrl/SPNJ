-- SuperPNJ — migrasi 007 — ROLLBACK (DOWN) Modul H Repository.
-- HANYA dijalankan manual saat migrasi 007 perlu dibatalkan (BUKAN bagian
-- dari scripts/migrate.sh). PERINGATAN: menghapus SEMUA data karya_ilmiah.

DROP TABLE IF EXISTS karya_ilmiah;
DROP TYPE IF EXISTS karya_status_enum;
DROP TYPE IF EXISTS karya_jenis_enum;
