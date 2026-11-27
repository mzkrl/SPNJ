-- SuperPNJ — migrasi 010 — Modul B7 Surat Keterangan (surat_keterangan).
-- Dijalankan via scripts/migrate.sh (role superpnj_owner) SETELAH 009.
-- Idempotent (IF NOT EXISTS / DO-block) supaya aman dijalankan ulang.
-- Mengubah layanan direktori B7 "Surat Keterangan Online" dari 'tautan'
-- menjadi 'terintegrasi': pengajuan + putusan + unduh PDF di dalam SuperPNJ.
--
-- Aturan bisnis yang ditegakkan DB (service mengulang cek yang sama):
--  - status hanya dari enum (diajukan / diproses / selesai / ditolak);
--    transisi TERTUTUP ditegakkan service: diajukan -> diproses / ditolak;
--    diproses -> selesai / ditolak; selesai / ditolak terminal.
--  - jenis hanya dari enum (aktif / beasiswa / visa / lainnya).
--  - FK semua ON DELETE RESTRICT: pemohon / pemutus yang masih dipakai
--    tidak bisa dihapus diam-diam.
--
-- CATATAN WIRING (pemilik wiring, file ini TIDAK menyentuhnya):
--  - scripts/migrate.sh: tambah langkah "10/10 migrasi 010 (surat)".
--  - db/seed-surat.sql: fragmen seed (3 baris demo) — jalankan setelah
--    seed.sql, sama seperti seed-academia.sql / seed-repository.sql.

DO $$ BEGIN
  CREATE TYPE surat_jenis_enum AS ENUM ('aktif', 'beasiswa', 'visa', 'lainnya');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE surat_status_enum AS ENUM ('diajukan', 'diproses', 'selesai', 'ditolak');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS surat_keterangan (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pemohon_id       UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  jenis            surat_jenis_enum NOT NULL,
  keperluan        TEXT NOT NULL,
  status           surat_status_enum NOT NULL DEFAULT 'diajukan',
  diputuskan_oleh  UUID REFERENCES users (id) ON DELETE RESTRICT,
  catatan_admin    TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_surat_pemohon
  ON surat_keterangan (pemohon_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_surat_status
  ON surat_keterangan (status, created_at DESC);
