-- SuperPNJ — migrasi 014 — ROLLBACK (DOWN) audit_log nullable actor.
-- HANYA dijalankan manual saat migrasi 014 perlu dibatalkan (BUKAN bagian
-- dari scripts/migrate.sh).
-- PERINGATAN: rollback GAGAL bila sudah ada baris audit_log dengan aktor_id
-- atau entitas_id NULL (LOGIN_FAILED email-tak-dikenal / SEED_RESET yang
-- ditulis setelah 014) — baris-baris itu harus dihapus/diperbaiki manual
-- dulu (dan penghapusan baris audit melanggar append-only — JANGAN lakukan
-- di produksi kecuali disetujui koordinator). Bila belum ada baris NULL,
-- rollback aman: kembalikan NOT NULL + FK seperti skema kanonik semula.

-- 1. Kembalikan NOT NULL — hanya bila tidak ada baris NULL (kalau ada,
--    statement ini gagal dengan jelas, dan TIDAK ADA perubahan setengah jalan
--    karena psql -v ON_ERROR_STOP=1 + transaksi implisit per statement).
ALTER TABLE audit_log ALTER COLUMN aktor_id SET NOT NULL;
ALTER TABLE audit_log ALTER COLUMN entitas_id SET NOT NULL;

-- 2. Kembalikan FK aktor_id -> users(id) ON DELETE RESTRICT ON UPDATE CASCADE.
ALTER TABLE audit_log
  ADD CONSTRAINT audit_log_aktor_id_fkey
  FOREIGN KEY (aktor_id) REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE;
