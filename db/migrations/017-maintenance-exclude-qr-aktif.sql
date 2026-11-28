-- SuperPNJ — migrasi 017 — backstop bentrok maintenance + satu token QR aktif.
-- Dijalankan via scripts/migrate.sh (role superpnj_owner) SETELAH 016.
-- Idempotent (DO bersyarat / CREATE ... IF NOT EXISTS) supaya aman
-- dijalankan ulang, dan aman bila database-schema.sql sudah memuat
-- constraint/index yang sama (fresh build).
--
-- ALASAN (temuan putaran 10 Fase 2):
-- - MEDIUM-3 (B11 check-then-act): createMaintenance hanya pre-check
--   findConflict di LUAR tx — dua create paralel ke slot tumpang tindih
--   bisa sama-sama lolos lalu INSERT. Service kini re-check di dalam tx
--   (facility/service.ts), TAPI re-check READ COMMITTED pun masih bisa
--   lolos bila keduanya commit bersamaan — penentu terakhir harus di DB:
--   EXCLUDE USING gist tumpang tindih untuk jadwal_maintenance.
--   23P01 dari INSERT ditangkap service dan dipetakan ke 409 + alternatives.
-- - LOW-4 (race token QR ganda): getOrCreateQrToken hanya mengandalkan
--   UNIQUE pada token (acak 6 karakter) — dua pemanggil paralel bisa
--   sama-sama tidak menemukan token aktif lalu INSERT dua token 'aktif'
--   untuk satu event. Partial-unique (event_id) WHERE status='aktif'
--   menjamin SATU token aktif per event; 23505 ditangkap service
--   (createQrTokenRow) dengan mengambil token aktif pemenang.
--
-- DESAIN EXCLUDE:
-- - Kolom jadwal_maintenance adalah DATE + TIME (jam WIB, tanpa zona) —
--   dipakai tsrange (bukan tstzrange): (tanggal + jam_mulai) = TIMESTAMP
--   wall-clock WIB di kedua sisi, jadi semantik tumpang tindihnya sama
--   dengan perbandingan TIME di service (findConflict), tanpa fungsi zona
--   waktu (AT TIME ZONE tidak IMMUTABLE — tidak boleh di index EXCLUDE).
-- - Predikat WHERE (status = 'aktif' AND deleted_at IS NULL): maintenance
--   yang dibatalkan/dihapus tidak memblokir — sama seperti predikat index
--   idx_maintenance_fasilitas_tanggal_jam di database-schema.sql.
-- - btree_gist: dibutuhkan untuk `fasilitas_id WITH =` di GiST (pola yang
--   sama dengan room_reservations, migrasi 002).
--
-- PRA-SYARAT DATA (dicek sebelum deploy — seed + test-DB bersih):
-- - jadwal_maintenance: tidak ada dua baris 'aktif' yang tumpang tindih
--   untuk fasilitas yang sama (seed tidak punya baris maintenance; jalur
--   B09-rusak hanya menulis satu baris per pengembalian). Bila ada,
--   ADD CONSTRAINT gagal — bersihkan dulu (batalkan yang lama), jangan
--   paksa migrasi.
-- - qr_token_event: BISA ada >1 'aktif' per event dari riwayat rotate lama
--   (grace 30 detik, kini dicabut) — karena itu migrasi ini DULU
--   menormalisasi: hanya token aktif TERBARU per event yang dipertahankan,
--   sisanya jadi 'kedaluwarsa'. Tanpa ini CREATE UNIQUE INDEX gagal di DB
--   yang sudah punya riwayat rotate.
--
-- TRADE-OFF rotate (dicatat juga di event/service.ts): grace 30 detik
-- token lama saat rotate DICABUT bersamaan dengan index ini — selama
-- grace, dua baris 'aktif' untuk satu event harus ada, dan index ini
-- menolak INSERT token baru. Rotate kini mengedaluarsakan token lama
-- langsung (lebih aman untuk kasus "token diduga bocor").

-- 0. Ekstensi (pola migrasi 002).
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 1. Normalisasi token QR aktif: satu event -> satu 'aktif' (yang terbaru).
UPDATE qr_token_event q
SET status = 'kedaluwarsa', updated_at = now()
WHERE q.status = 'aktif'
  AND q.id NOT IN (
    SELECT DISTINCT ON (event_id) id
    FROM qr_token_event
    WHERE status = 'aktif'
    ORDER BY event_id, created_at DESC
  );

-- 2. Partial-unique: SATU token QR aktif per event.
CREATE UNIQUE INDEX IF NOT EXISTS idx_qr_token_event_aktif
  ON qr_token_event (event_id) WHERE status = 'aktif';

-- 3. EXCLUDE tumpang tindih jadwal_maintenance aktif.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ex_maintenance_tidak_bentrok'
  ) THEN
    ALTER TABLE jadwal_maintenance ADD CONSTRAINT ex_maintenance_tidak_bentrok
      EXCLUDE USING gist (
        fasilitas_id WITH =,
        tsrange(tanggal + jam_mulai, tanggal + jam_selesai, '[)') WITH &&
      ) WHERE (status = 'aktif' AND deleted_at IS NULL);
  END IF;
END $$;
