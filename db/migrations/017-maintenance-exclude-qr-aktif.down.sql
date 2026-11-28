-- SuperPNJ — migrasi 017 — ROLLBACK (DOWN).
-- HANYA dijalankan manual saat migrasi 017 perlu dibatalkan (BUKAN bagian
-- dari scripts/migrate.sh).
-- PERINGATAN: rollback MENGEMBALIKAN dua lubang putaran 10 — (a) dua
-- jadwal maintenance aktif bisa tumpang tindih lagi (B11 check-then-act),
-- dan (b) dua token QR 'aktif' bisa ada untuk satu event (race
-- getOrCreate). Jangan jalankan di produksi kecuali disetujui koordinator.
-- Normalisasi token di UP (token aktif lama -> 'kedaluwarsa') TIDAK
-- dibatalkan rollback ini — status yang sudah diubah tidak bisa
-- dikembalikan dengan aman (token mana yang "asli" tidak tercatat).

-- 1. Lepas EXCLUDE tumpang tindih maintenance.
ALTER TABLE jadwal_maintenance DROP CONSTRAINT IF EXISTS ex_maintenance_tidak_bentrok;

-- 2. Lepas partial-unique satu token aktif per event.
DROP INDEX IF EXISTS idx_qr_token_event_aktif;
