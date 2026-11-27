-- SuperPNJ — migrasi 012 — Modul Dokumen (G9 Kearsipan + G14 SPM + G21 Peraturan + G22 Senat).
-- Dijalankan via scripts/migrate.sh (role superpnj_owner) SETELAH 011.
-- Idempotent (IF NOT EXISTS / DO-block) supaya aman dijalankan ulang.
-- SATU tabel generik `dokumen` untuk 4 layanan direktori yang tadinya
-- 'tautan': katalog ini menautkan ke sumber dokumen aslinya (kolom
-- `tautan`), BUKAN meng-host berkasnya. `tautan` NULL = dokumen hanya
-- tercatat di katalog, belum ada sumbernya — endpoint detail
-- mengembalikan tautan NULL dengan jujur (tidak ada endpoint unduh;
-- frontend menampilkan "belum ada tautan sumber" bila NULL).
-- Aturan bisnis yang ditegakkan DB (service mengulang cek yang sama):
--  - dokumen.tahun CHECK 2000..2100 (bila diisi).
--  - dokumen.kategori enum tertutup: peraturan | sop_mutu | arsip |
--    ketetapan_senat | lainnya.

DO $$ BEGIN
  CREATE TYPE dokumen_kategori_enum AS ENUM ('peraturan', 'sop_mutu', 'arsip', 'ketetapan_senat', 'lainnya');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS dokumen (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  judul          VARCHAR(300) NOT NULL,
  kategori       dokumen_kategori_enum NOT NULL,
  unit           VARCHAR(100) NOT NULL,
  deskripsi      TEXT NOT NULL,
  tautan         TEXT,
  nomor_dokumen  VARCHAR(100),
  tahun          SMALLINT CHECK (tahun IS NULL OR (tahun >= 2000 AND tahun <= 2100)),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dokumen_judul ON dokumen (judul);
CREATE INDEX IF NOT EXISTS idx_dokumen_kategori ON dokumen (kategori);
CREATE INDEX IF NOT EXISTS idx_dokumen_unit ON dokumen (unit);
CREATE INDEX IF NOT EXISTS idx_dokumen_tahun ON dokumen (tahun);
