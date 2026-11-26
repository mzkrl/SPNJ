-- SuperPNJ — migrasi 005 — ROLLBACK (DOWN) Modul F Perpustakaan.
-- HANYA dijalankan manual saat migrasi 005 perlu dibatalkan (BUKAN bagian
-- dari scripts/migrate.sh). Urutan hapus mengikuti FK (anak dulu, baru induk).
-- PERINGATAN: menghapus SEMUA data buku / peminjaman_buku / usulan_buku.

DROP TABLE IF EXISTS usulan_buku;
DROP TABLE IF EXISTS peminjaman_buku;
DROP TABLE IF EXISTS buku;
DROP TYPE IF EXISTS usulan_buku_status_enum;
DROP TYPE IF EXISTS peminjaman_buku_status_enum;
