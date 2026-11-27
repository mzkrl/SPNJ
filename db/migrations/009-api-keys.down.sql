-- SuperPNJ — migrasi 009 — ROLLBACK (DOWN) API key per-user.
-- HANYA dijalankan manual saat migrasi 009 perlu dibatalkan (BUKAN bagian
-- dari scripts/migrate.sh).
-- PERINGATAN: menghapus SEMUA API key pengguna — key yang sudah dibuat
-- tidak bisa dipulihkan (raw key tidak pernah disimpan di mana pun).

DROP TABLE IF EXISTS api_keys;
