-- SuperPNJ — migrasi 007 — Modul H Repository (karya_ilmiah).
-- Dijalankan via scripts/migrate.sh (role superpnj_owner) SETELAH 006.
-- Idempotent (IF NOT EXISTS / DO-block) supaya aman dijalankan ulang.
-- Aturan bisnis yang ditegakkan DB (service mengulang cek yang sama):
--  - karya_ilmiah.tahun CHECK 2000..2100; unduhan >= 0.
--  - FK penulis_id / pembimbing_id -> users(id) ON DELETE RESTRICT.
--  - file_key NULL = karya tanpa berkas (seed demo) — endpoint unduh
--    mengembalikan 404 bila file_key NULL (belum ada berkas di MinIO).

DO $$ BEGIN
  CREATE TYPE karya_jenis_enum AS ENUM ('skripsi', 'tugas_akhir', 'jurnal', 'laporan_pkl', 'laporan', 'tesis');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE karya_status_enum AS ENUM ('diajukan', 'disetujui', 'ditolak', 'dipublikasikan');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS karya_ilmiah (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  judul         VARCHAR(300) NOT NULL,
  penulis_id    UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  pembimbing_id UUID REFERENCES users (id) ON DELETE RESTRICT,
  prodi         VARCHAR(200) NOT NULL,
  tahun         SMALLINT NOT NULL CHECK (tahun >= 2000 AND tahun <= 2100),
  jenis         karya_jenis_enum NOT NULL,
  abstrak       TEXT NOT NULL,
  kata_kunci    TEXT,
  file_key      VARCHAR(500),
  file_nama     VARCHAR(255),
  status        karya_status_enum NOT NULL DEFAULT 'diajukan',
  unduhan       INT NOT NULL DEFAULT 0 CHECK (unduhan >= 0),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_karya_judul ON karya_ilmiah (judul);
CREATE INDEX IF NOT EXISTS idx_karya_prodi_tahun ON karya_ilmiah (prodi, tahun);
CREATE INDEX IF NOT EXISTS idx_karya_status ON karya_ilmiah (status);
CREATE INDEX IF NOT EXISTS idx_karya_penulis ON karya_ilmiah (penulis_id, status);
