-- SuperPNJ — migrasi 011 — Modul C2 Beasiswa (beasiswa, pengajuan_beasiswa).
-- Dijalankan via scripts/migrate.sh (role superpnj_owner) SETELAH 009.
-- Idempotent (IF NOT EXISTS / DO-block) supaya aman dijalankan ulang.
-- Mengubah layanan direktori C2 "Beasiswa" dari 'tautan' menjadi
-- 'terintegrasi': daftar beasiswa + pengajuan mahasiswa + putusan admin
-- kini hidup di dalam SuperPNJ (sebelumnya hanya tautan ke situs
-- kemahasiswaan PNJ).
-- Aturan bisnis yang ditegakkan DB (service mengulang cek yang sama):
--  - Satu pengajuan per (beasiswa_id, pemohon_id): UNIQUE (penentu race
--    dua pengajuan bersamaan; service menangkap 23505 -> 409
--    CONFLICT_DETECTED).
--  - kuota >= 0.
--  - FK semua ON DELETE RESTRICT: beasiswa/pemohon yang masih punya
--    pengajuan tidak bisa dihapus diam-diam.

DO $$ BEGIN
  CREATE TYPE pengajuan_beasiswa_status_enum AS ENUM ('diajukan', 'lolos_berkas', 'diterima', 'ditolak');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS beasiswa (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama       VARCHAR(200) NOT NULL,
  pemberi    VARCHAR(200) NOT NULL,
  jenis      VARCHAR(50) NOT NULL,
  kuota      INT NOT NULL DEFAULT 0 CHECK (kuota >= 0),
  deadline   DATE,
  deskripsi  TEXT,
  dibuka     BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pengajuan_beasiswa (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  beasiswa_id   UUID NOT NULL REFERENCES beasiswa (id) ON DELETE RESTRICT,
  pemohon_id    UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  status        pengajuan_beasiswa_status_enum NOT NULL DEFAULT 'diajukan',
  catatan_admin TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (beasiswa_id, pemohon_id)
);

CREATE INDEX IF NOT EXISTS idx_beasiswa_nama ON beasiswa (nama);
CREATE INDEX IF NOT EXISTS idx_beasiswa_dibuka ON beasiswa (dibuka);

CREATE INDEX IF NOT EXISTS idx_pengajuan_beasiswa_pemohon
  ON pengajuan_beasiswa (pemohon_id, status);
CREATE INDEX IF NOT EXISTS idx_pengajuan_beasiswa_beasiswa
  ON pengajuan_beasiswa (beasiswa_id, status);
