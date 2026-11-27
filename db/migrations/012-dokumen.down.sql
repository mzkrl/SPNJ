-- SuperPNJ — migrasi 012 — ROLLBACK (DOWN) Modul Dokumen.
-- HANYA dijalankan manual saat migrasi 012 perlu dibatalkan (BUKAN bagian
-- dari scripts/migrate.sh). PERINGATAN: menghapus SEMUA data dokumen.

DROP TABLE IF EXISTS dokumen;
DROP TYPE IF EXISTS dokumen_kategori_enum;
