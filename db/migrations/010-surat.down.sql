-- SuperPNJ — migrasi 010 — ROLLBACK (DOWN) Modul B7 Surat Keterangan.
-- HANYA dijalankan manual saat migrasi 010 perlu dibatalkan (BUKAN bagian
-- dari scripts/migrate.sh).
-- PERINGATAN: menghapus SEMUA data surat_keterangan.

DROP TABLE IF EXISTS surat_keterangan;
DROP TYPE IF EXISTS surat_status_enum;
DROP TYPE IF EXISTS surat_jenis_enum;
