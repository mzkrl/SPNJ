-- SuperPNJ — migrasi 005 — Modul F Perpustakaan (buku, peminjaman_buku, usulan_buku).
-- Dijalankan via scripts/migrate.sh (role superpnj_owner) SETELAH 004.
-- Idempotent (IF NOT EXISTS / DO-block) supaya aman dijalankan ulang.
-- Aturan bisnis yang ditegakkan DB (service mengulang cek yang sama):
--  - buku.jumlah_tersedia <= jumlah_total, keduanya >= 0.
--  - Satu pinjaman AKTIF per (buku_id, peminjam_id): UNIQUE partial index
--    WHERE status = 'dipinjam' (penentu race dua pinjam bersamaan; service
--    menangkap 23505 -> 409 CONFLICT_DETECTED).
--  - FK semua ON DELETE RESTRICT: buku/peminjam yang masih punya pinjaman
--    aktif tidak bisa dihapus diam-diam.

DO $$ BEGIN
  CREATE TYPE peminjaman_buku_status_enum AS ENUM ('dipinjam', 'dikembalikan', 'hilang');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE usulan_buku_status_enum AS ENUM ('diajukan', 'disetujui', 'ditolak');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS buku (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  isbn            VARCHAR(20) UNIQUE,
  judul           VARCHAR(300) NOT NULL,
  penulis         VARCHAR(200) NOT NULL,
  penerbit        VARCHAR(200),
  tahun_terbit    SMALLINT,
  kategori        VARCHAR(50) NOT NULL CHECK (kategori IN ('teknik_informatika', 'teknik_elektro', 'teknik_mesin', 'teknik_sipil', 'akuntansi', 'administrasi_niaga', 'teknik_grafika', 'umum')),
  jumlah_total    INT NOT NULL DEFAULT 1 CHECK (jumlah_total >= 0),
  jumlah_tersedia INT NOT NULL DEFAULT 1 CHECK (jumlah_tersedia >= 0),
  rak             VARCHAR(50),
  deskripsi       TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (jumlah_tersedia <= jumlah_total)
);

CREATE TABLE IF NOT EXISTS peminjaman_buku (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buku_id             UUID NOT NULL REFERENCES buku (id) ON DELETE RESTRICT,
  peminjam_id         UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  tanggal_pinjam      DATE NOT NULL DEFAULT CURRENT_DATE,
  tanggal_jatuh_tempo DATE NOT NULL,
  tanggal_kembali     DATE,
  status              peminjaman_buku_status_enum NOT NULL DEFAULT 'dipinjam',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS usulan_buku (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pengusul_id    UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  judul          VARCHAR(300) NOT NULL,
  penulis        VARCHAR(200) NOT NULL,
  alasan         TEXT,
  status         usulan_buku_status_enum NOT NULL DEFAULT 'diajukan',
  diputuskan_oleh UUID REFERENCES users (id) ON DELETE RESTRICT,
  catatan_admin  TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_buku_judul ON buku (judul);
CREATE INDEX IF NOT EXISTS idx_buku_kategori ON buku (kategori);

CREATE UNIQUE INDEX IF NOT EXISTS uq_peminjaman_buku_aktif
  ON peminjaman_buku (buku_id, peminjam_id) WHERE status = 'dipinjam';
CREATE INDEX IF NOT EXISTS idx_peminjaman_buku_peminjam
  ON peminjaman_buku (peminjam_id, status);

CREATE INDEX IF NOT EXISTS idx_usulan_buku_pengusul
  ON usulan_buku (pengusul_id, status);
