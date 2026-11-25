-- SuperPNJ — migrasi 002-reservations-sessions.sql (UP)
-- Dijalankan SETELAH db/database-schema.sql (29 tabel kanonik).
-- Isi: (1) tabel room_reservations + EXCLUDE USING gist, (2) tabel
-- class_sessions, (3) tabel sessions minimal (D-9).
-- Pola migrasi (database-designer skill): setiap migrasi UP punya pasangan
-- DOWN yang reversibel (002-reservations-sessions.down.sql). Uji DOWN di
-- database kosong SEBELUM menjalankan UP di VPS.
-- CATATAN: database-schema.sql TIDAK memuat tabel infra Lampiran A (sessions /
-- accounts / verification_tokens) — sessions dibuat di sini dengan skema
-- minimal yang DIPUTUSKAN (D-9), BUKAN skema Auth.js lama.

-- ============ 0. Ekstensi ============
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ============ 1. class_sessions ============
-- Materialisasi tiap pertemuan kuliah sebagai baris bertanggal (K-02):
-- jadwal_kuliah adalah pola mingguan berulang (hari + jam), sedangkan
-- tstzrange butuh timestamp konkret. Satu jadwal -> 16 pertemuan (atau
-- minimal 4 minggu ke depan di sekitar tanggal demo).
CREATE TABLE IF NOT EXISTS class_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  jadwal_kuliah_id UUID NOT NULL REFERENCES jadwal_kuliah(id) ON DELETE CASCADE ON UPDATE CASCADE,
  tanggal DATE NOT NULL,
  jam_mulai TIME NOT NULL,
  jam_selesai TIME NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'diganti', 'diliburkan', 'batal')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (jam_selesai > jam_mulai),
  UNIQUE (jadwal_kuliah_id, tanggal, jam_mulai)
);
CREATE INDEX IF NOT EXISTS idx_class_sessions_jadwal ON class_sessions(jadwal_kuliah_id);
CREATE INDEX IF NOT EXISTS idx_class_sessions_tanggal ON class_sessions(tanggal);

-- ============ 2. room_reservations (SATU tabel bersama, D-5) ============
-- SATU EXCLUDE constraint menangkap bentrok lintas modul (Fasilitas x Event x
-- Akademik). EXCLUDE hanya bekerja di dalam satu tabel — constraint per modul
-- TIDAK bisa menangkap bentrok antar modul.
-- Desain FK (penyempurnaan Gemini): 3 kolom FK nullable + CHECK
-- num_nonnulls(...) = 1 — lebih aman dari source_type + source_id polimorfik
-- (ON DELETE CASCADE jalan, tidak ada orphan).
CREATE TABLE IF NOT EXISTS room_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES fasilitas(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu', 'disetujui', 'batal')),
  peminjaman_id UUID REFERENCES peminjaman(id) ON DELETE CASCADE ON UPDATE CASCADE,
  event_id UUID REFERENCES event(id) ON DELETE CASCADE ON UPDATE CASCADE,
  class_session_id UUID REFERENCES class_sessions(id) ON DELETE CASCADE ON UPDATE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_at > start_at),
  CHECK (num_nonnulls(peminjaman_id, event_id, class_session_id) = 1),
  EXCLUDE USING gist (
    room_id WITH =,
    tstzrange(start_at, end_at, '[)') WITH &&
  ) WHERE (status IN ('menunggu', 'disetujui'))
);
CREATE INDEX IF NOT EXISTS idx_room_reservations_room ON room_reservations(room_id, start_at);

-- ============ 3. sessions minimal (D-9) ============
-- Skema minimal yang DIPUTUSKAN (Claude + Gemini, 25 Nov 2026):
-- tambah created_at + ip + device. JANGAN kolom JSON `data`, JANGAN
-- refresh_token_hash, TUNDA last_seen_at + device_label (pasca-hackathon).
-- token_hash = SHA-256 hex dari token (64 karakter), UNIQUE = B-tree index
-- cepat di setiap request + cegah token duplikat.
CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  active_role role_enum NOT NULL,
  ip INET,
  device TEXT CHECK (device IS NULL OR char_length(device) <= 255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);

-- ============ 4. login_attempts (rate limiting login, D-3) ============
-- Lock per identifier (email lowercase) — email yang tidak ada pun ikut
-- terkunci (tidak membocorkan apakah akun terdaftar). 5x salah -> kunci 15 menit.
CREATE TABLE IF NOT EXISTS login_attempts (
  identifier TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
