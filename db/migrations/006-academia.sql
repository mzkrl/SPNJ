-- SuperPNJ — migrasi 006 — Modul G Academia (presensi, nilai, edom, wisuda).
-- Dijalankan via scripts/migrate.sh (role superpnj_owner) SETELAH 005.
-- Idempotent (IF NOT EXISTS / DO-block) supaya aman dijalankan ulang.
--
-- PENYIMPANGAN DARI KONTRAK (didokumentasi, bukan diam-diam):
--  - `semester` di tabel nilai/edom memakai VARCHAR(20), BUKAN VARCHAR(10):
--    contoh kontrak '2025/2026-genap' panjangnya 15 karakter dan TIDAK MUAT
--    di VARCHAR(10) (Postgres menolak INSERT). VARCHAR(20) menampung format
--    itu + '2026/2027-ganjil' (16 karakter).
--  - `presensi.dicatat_oleh` dan `nilai.diinput_oleh` dibuat NOT NULL:
--    service selalu mengisi keduanya (check-in mahasiswa = dirinya sendiri).
-- Aturan bisnis yang ditegakkan DB (service mengulang cek yang sama):
--  - Satu presensi per (class_session_id, mahasiswa_id): UNIQUE (penentu
--    race dua pencatatan bersamaan; service menangkap 23505 -> 409).
--  - Satu nilai per (mahasiswa_id, mata_kuliah_id, semester): UNIQUE.
--    Input nilai memakai INSERT ... ON CONFLICT DO UPDATE (upsert).
--  - Satu EDOM per (mahasiswa_id, dosen_id, mata_kuliah_id, semester):
--    UNIQUE (duplikat -> 23505 -> 409).
--  - Satu pendaftaran wisuda per (mahasiswa_id, periode): UNIQUE.
--  - nilai_huruf hanya A/A-/B+/B/B-/C+/C/D/E; nilai_angka 0..4;
--    skor EDOM 1..5.
--  - FK semua ON DELETE RESTRICT: sesi/mahasiswa/matkul yang masih dipakai
--    tidak bisa dihapus diam-diam.

DO $$ BEGIN
  CREATE TYPE presensi_status_enum AS ENUM ('hadir', 'izin', 'sakit', 'alpa');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE wisuda_status_enum AS ENUM ('diajukan', 'diverifikasi', 'disetujui', 'ditolak');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS presensi (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_session_id UUID NOT NULL REFERENCES class_sessions (id) ON DELETE RESTRICT,
  mahasiswa_id     UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  status           presensi_status_enum NOT NULL DEFAULT 'hadir',
  dicatat_oleh     UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  catatan          TEXT,
  waktu_presensi   TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (class_session_id, mahasiswa_id)
);

CREATE TABLE IF NOT EXISTS nilai (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mahasiswa_id   UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  mata_kuliah_id UUID NOT NULL REFERENCES mata_kuliah (id) ON DELETE RESTRICT,
  semester       VARCHAR(20) NOT NULL,
  nilai_huruf    VARCHAR(2) NOT NULL CHECK (nilai_huruf IN ('A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'D', 'E')),
  nilai_angka    NUMERIC(4,2) NOT NULL CHECK (nilai_angka >= 0 AND nilai_angka <= 4),
  diinput_oleh   UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (mahasiswa_id, mata_kuliah_id, semester)
);

CREATE TABLE IF NOT EXISTS edom (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mahasiswa_id   UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  dosen_id       UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  mata_kuliah_id UUID NOT NULL REFERENCES mata_kuliah (id) ON DELETE RESTRICT,
  semester       VARCHAR(20) NOT NULL,
  skor_1         SMALLINT NOT NULL CHECK (skor_1 BETWEEN 1 AND 5),
  skor_2         SMALLINT NOT NULL CHECK (skor_2 BETWEEN 1 AND 5),
  skor_3         SMALLINT NOT NULL CHECK (skor_3 BETWEEN 1 AND 5),
  skor_4         SMALLINT NOT NULL CHECK (skor_4 BETWEEN 1 AND 5),
  skor_5         SMALLINT NOT NULL CHECK (skor_5 BETWEEN 1 AND 5),
  komentar       TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (mahasiswa_id, dosen_id, mata_kuliah_id, semester)
);

CREATE TABLE IF NOT EXISTS wisuda (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mahasiswa_id UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  periode      VARCHAR(20) NOT NULL,
  status       wisuda_status_enum NOT NULL DEFAULT 'diajukan',
  catatan      TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (mahasiswa_id, periode)
);

CREATE INDEX IF NOT EXISTS idx_presensi_mahasiswa
  ON presensi (mahasiswa_id, class_session_id);
CREATE INDEX IF NOT EXISTS idx_presensi_sesi
  ON presensi (class_session_id, status);

CREATE INDEX IF NOT EXISTS idx_nilai_mahasiswa
  ON nilai (mahasiswa_id, semester);
CREATE INDEX IF NOT EXISTS idx_nilai_matkul
  ON nilai (mata_kuliah_id, semester);

CREATE INDEX IF NOT EXISTS idx_edom_dosen
  ON edom (dosen_id, semester);
CREATE INDEX IF NOT EXISTS idx_edom_mahasiswa
  ON edom (mahasiswa_id, semester);

CREATE INDEX IF NOT EXISTS idx_wisuda_mahasiswa
  ON wisuda (mahasiswa_id, periode);
CREATE INDEX IF NOT EXISTS idx_wisuda_status
  ON wisuda (status);
