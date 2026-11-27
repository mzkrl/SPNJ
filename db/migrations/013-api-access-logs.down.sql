-- SuperPNJ — migrasi 013 — ROLLBACK (DOWN) log akses API.
-- HANYA dijalankan manual saat migrasi 013 perlu dibatalkan (BUKAN bagian
-- dari scripts/migrate.sh).
-- PERINGATAN: menghapus SEMUA baris api_access_logs — riwayat akses API
-- (termasuk bukti penyalahgunaan / percobaan di luar role) tidak bisa
-- dipulihkan.

DROP TRIGGER IF EXISTS trg_api_access_logs_no_update ON api_access_logs;
DROP FUNCTION IF EXISTS tolak_ubah_api_access_logs();
DROP TABLE IF EXISTS api_access_logs;
