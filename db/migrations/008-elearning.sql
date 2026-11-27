-- SuperPNJ — migrasi 008 — Modul I E-Learning (kursus, materi, kuis, lab).
-- Dijalankan via scripts/migrate.sh (role superpnj_owner) SETELAH 007.
-- Idempotent (IF NOT EXISTS / DO-block) supaya aman dijalankan ulang.
-- Aturan bisnis yang ditegakkan DB (service mengulang cek yang sama):
--  - Satu percobaan kuis per (kuis_id, mahasiswa_id): UNIQUE.
--  - Satu pengumpulan lab per (lab_id, mahasiswa_id): UNIQUE (submit ulang
--    sebelum dinilai = UPDATE kode, bukan baris baru).
--  - soal_kuis.kunci hanya A/B/C/D; bobot > 0; nilai lab 0..100.
--  - FK semua ON DELETE RESTRICT.
--  - Materi tipe 'file' HANYA menyimpan URL/teks di kolom `isi` — modul ini
--    TIDAK punya upload file biner (lihat header service.ts).

DO $$ BEGIN
  CREATE TYPE kursus_status_enum AS ENUM ('aktif', 'arsip');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE materi_tipe_enum AS ENUM ('teks', 'tautan', 'file', 'video');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE kuis_status_enum AS ENUM ('draft', 'dibuka', 'ditutup');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE percobaan_status_enum AS ENUM ('berlangsung', 'selesai');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE pengumpulan_status_enum AS ENUM ('dikumpulkan', 'dinilai');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS kursus (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mata_kuliah_id UUID NOT NULL REFERENCES mata_kuliah (id) ON DELETE RESTRICT,
  judul          VARCHAR(300) NOT NULL,
  deskripsi      TEXT,
  dosen_id       UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  status         kursus_status_enum NOT NULL DEFAULT 'aktif',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS materi_kursus (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kursus_id  UUID NOT NULL REFERENCES kursus (id) ON DELETE RESTRICT,
  judul      VARCHAR(300) NOT NULL,
  tipe       materi_tipe_enum NOT NULL,
  isi        TEXT NOT NULL,
  urutan     INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kuis (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kursus_id    UUID NOT NULL REFERENCES kursus (id) ON DELETE RESTRICT,
  judul        VARCHAR(300) NOT NULL,
  deskripsi    TEXT,
  durasi_menit INT,
  dibuka_at    TIMESTAMPTZ,
  ditutup_at   TIMESTAMPTZ,
  status       kuis_status_enum NOT NULL DEFAULT 'draft',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS soal_kuis (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kuis_id    UUID NOT NULL REFERENCES kuis (id) ON DELETE RESTRICT,
  pertanyaan TEXT NOT NULL,
  opsi_a     TEXT NOT NULL,
  opsi_b     TEXT NOT NULL,
  opsi_c     TEXT NOT NULL,
  opsi_d     TEXT NOT NULL,
  kunci      CHAR(1) NOT NULL CHECK (kunci IN ('A', 'B', 'C', 'D')),
  bobot      INT NOT NULL DEFAULT 1 CHECK (bobot > 0),
  urutan     INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS percobaan_kuis (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kuis_id      UUID NOT NULL REFERENCES kuis (id) ON DELETE RESTRICT,
  mahasiswa_id UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  jawaban      JSONB NOT NULL DEFAULT '{}',
  nilai        NUMERIC(5,2),
  status       percobaan_status_enum NOT NULL DEFAULT 'berlangsung',
  dimulai_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  selesai_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kuis_id, mahasiswa_id)
);

CREATE TABLE IF NOT EXISTS lab (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kursus_id  UUID NOT NULL REFERENCES kursus (id) ON DELETE RESTRICT,
  judul      VARCHAR(300) NOT NULL,
  deskripsi  TEXT,
  bahasa     VARCHAR(50) NOT NULL,
  deadline   TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pengumpulan_lab (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id        UUID NOT NULL REFERENCES lab (id) ON DELETE RESTRICT,
  mahasiswa_id  UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  kode          TEXT NOT NULL,
  status        pengumpulan_status_enum NOT NULL DEFAULT 'dikumpulkan',
  nilai         NUMERIC(5,2) CHECK (nilai IS NULL OR (nilai >= 0 AND nilai <= 100)),
  komentar_dosen TEXT,
  dinilai_oleh  UUID REFERENCES users (id) ON DELETE RESTRICT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (lab_id, mahasiswa_id)
);

CREATE INDEX IF NOT EXISTS idx_materi_kursus ON materi_kursus (kursus_id, urutan);
CREATE INDEX IF NOT EXISTS idx_kuis_kursus ON kuis (kursus_id, status);
CREATE INDEX IF NOT EXISTS idx_soal_kuis ON soal_kuis (kuis_id, urutan);
CREATE INDEX IF NOT EXISTS idx_percobaan_kuis ON percobaan_kuis (kuis_id, mahasiswa_id);
CREATE INDEX IF NOT EXISTS idx_percobaan_mahasiswa ON percobaan_kuis (mahasiswa_id);
CREATE INDEX IF NOT EXISTS idx_lab_kursus ON lab (kursus_id);
CREATE INDEX IF NOT EXISTS idx_pengumpulan_lab ON pengumpulan_lab (lab_id, status);
CREATE INDEX IF NOT EXISTS idx_pengumpulan_mahasiswa ON pengumpulan_lab (mahasiswa_id);
