-- SuperPNJ — migrasi 011 — ROLLBACK (DOWN) Modul C2 Beasiswa.
-- HANYA dijalankan manual saat migrasi 011 perlu dibatalkan (BUKAN bagian
-- dari scripts/migrate.sh). Urutan hapus mengikuti FK (anak dulu, baru induk).
-- PERINGATAN: menghapus SEMUA data beasiswa / pengajuan_beasiswa.

DROP TABLE IF EXISTS pengajuan_beasiswa;
DROP TABLE IF EXISTS beasiswa;
DROP TYPE IF EXISTS pengajuan_beasiswa_status_enum;
