-- SuperPNJ — migrasi 006 — ROLLBACK (DOWN) Modul G Academia.
-- HANYA dijalankan manual saat migrasi 006 perlu dibatalkan (BUKAN bagian
-- dari scripts/migrate.sh). Urutan hapus mengikuti FK (anak dulu, baru induk).
-- PERINGATAN: menghapus SEMUA data presensi / nilai / edom / wisuda.

DROP TABLE IF EXISTS wisuda;
DROP TABLE IF EXISTS edom;
DROP TABLE IF EXISTS nilai;
DROP TABLE IF EXISTS presensi;
DROP TYPE IF EXISTS wisuda_status_enum;
DROP TYPE IF EXISTS presensi_status_enum;
