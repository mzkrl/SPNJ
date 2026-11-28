-- ============================================================
-- SuperPNJ — DDL PostgreSQL 16 (Jalur S: self-hosted, Docker)
-- Sumber kebenaran: database-schema-lengkap.md §2–§5
-- Urutan: extension → enum → tabel → FK tertunda → index → trigger → view
-- ============================================================
-- PERBAIKAN SPRINT 0 (hanya di salinan sprint0/db ini — file kanonik di luar
-- sprint0/ TIDAK diubah):
--  R-1: dua baris pagar markdown nyasar ("```" + "```sql", dulu baris 485–486
--       di antara FK tertunda dan Index §4) DIHAPUS — psql gagal syntax error
--       bila pagar itu ada.
--  R-2: "CREATE SCHEMA IF NOT EXISTS superpnj;" DITAMBAHKAN di bawah —
--       fungsi trigger DDL ini memakai awalan "superpnj." (set_updated_at,
--       tolak_ubah_audit, dst.) padahal skema superpnj tidak pernah dibuat
--       di file ini; tanpa baris ini psql gagal "schema superpnj does not
--       exist". Alternatif yang ditolak: menghapus awalan superpnj (diff lebih
--       besar, mengubah maksud DDL).
-- ============================================================

CREATE SCHEMA IF NOT EXISTS superpnj;

CREATE EXTENSION IF NOT EXISTS "citext";   -- untuk users.email (unik tanpa peduli huruf)
-- AKTIF (putaran 10, migrasi 017): EXCLUDE tumpang tindih jadwal_maintenance
-- + EXCLUDE room_reservations (§4.1) butuh GiST atas `=` — ekstensi ini
-- sebelumnya hanya dibuat migrasi 002; skema kanonik kini membuatnya sendiri
-- supaya fresh build dari file ini saja sudah konsisten.
CREATE EXTENSION IF NOT EXISTS "btree_gist";
-- Opsional, hanya bila index trigram §4.4 dipakai (P1):
-- CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- ---------- §1 — Tipe ENUM (disalin utuh dari §1) ----------
CREATE TYPE role_enum AS ENUM (
  'mahasiswa', 'dosen', 'admin_jurusan', 'pengelola_fasilitas',
  'pengurus_ormawa', 'panitia_event', 'super_admin'
);
CREATE TYPE hari_enum AS ENUM ('Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu');
CREATE TYPE pekan_enum AS ENUM ('setiap_minggu', 'ganjil', 'genap');
CREATE TYPE jadwal_status_enum AS ENUM ('aktif', 'diganti', 'diliburkan');
CREATE TYPE tugas_status_enum AS ENUM ('belum', 'selesai', 'terlambat');
CREATE TYPE krs_status_enum AS ENUM ('aktif', 'selesai', 'batal');
CREATE TYPE pengumuman_sasaran_enum AS ENUM ('kampus', 'jurusan', 'kelas', 'organisasi', 'fasilitas', 'event');
CREATE TYPE pengumuman_prioritas_enum AS ENUM ('biasa', 'penting');
CREATE TYPE fasilitas_jenis_enum AS ENUM ('lab', 'ruang_kelas', 'aula', 'perangkat');
CREATE TYPE fasilitas_status_enum AS ENUM ('tersedia', 'maintenance', 'nonaktif');
CREATE TYPE maintenance_status_enum AS ENUM ('aktif', 'batal');
CREATE TYPE peminjaman_status_enum AS ENUM ('menunggu', 'disetujui', 'ditolak', 'dipakai', 'selesai', 'batal');
CREATE TYPE laporan_kategori_enum AS ENUM ('kerusakan_fasilitas', 'kebersihan', 'pelayanan_administrasi', 'lainnya');
CREATE TYPE laporan_status_enum AS ENUM ('diajukan', 'diverifikasi', 'ditindaklanjuti', 'selesai', 'ditolak');
CREATE TYPE organisasi_jenis_enum AS ENUM ('MPM', 'BEM', 'HMJ', 'UKM', 'KSM', 'BO', 'SMPK');
CREATE TYPE proker_status_enum AS ENUM ('rencana', 'berjalan', 'selesai', 'dibatalkan');
CREATE TYPE proposal_status_enum AS ENUM ('draft', 'menunggu_pembimbing', 'menunggu_jurusan', 'disetujui', 'ditolak');
CREATE TYPE tugas_proker_status_enum AS ENUM ('belum', 'berjalan', 'selesai');
CREATE TYPE dokumentasi_jenis_enum AS ENUM ('foto', 'dokumen', 'lainnya');
CREATE TYPE event_status_enum AS ENUM ('draft', 'publikasi', 'berlangsung', 'selesai', 'dibatalkan');
CREATE TYPE registrasi_status_enum AS ENUM ('terdaftar', 'waiting_list', 'batal', 'hadir');
CREATE TYPE presensi_metode_enum AS ENUM ('qr_scan', 'kode_manual_demo');
CREATE TYPE qr_token_status_enum AS ENUM ('aktif', 'kedaluwarsa', 'dicabut');
CREATE TYPE notifikasi_tipe_enum AS ENUM ('jadwal', 'tugas', 'peminjaman', 'laporan', 'proker', 'event', 'pengumuman', 'sistem');
CREATE TYPE notifikasi_modul_enum AS ENUM ('Core', 'A', 'B', 'C', 'D', 'E');
CREATE TYPE notifikasi_kanal_enum AS ENUM ('in_app', 'email');

-- ==================== CORE ====================
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama VARCHAR(200) NOT NULL,
  email CITEXT NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role_aktif role_enum NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  email_verified_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$')
);

CREATE TABLE mahasiswa (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  nim VARCHAR(50) NOT NULL UNIQUE,
  prodi VARCHAR(200) NOT NULL,
  kelas_id UUID NOT NULL, -- FK ke kelas(id) ditambahkan di akhir DDL ("FK tertunda"):
  -- kelas dibuat sesudah tabel ini agar urutan baca DDL mengikuti modul (Core dulu).
  angkatan SMALLINT NOT NULL CHECK (angkatan BETWEEN 2000 AND 2100),
  status_aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE dosen (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  nidn VARCHAR(50) NOT NULL UNIQUE,
  prodi VARCHAR(200) NOT NULL,
  bidang VARCHAR(200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE staf (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  nip VARCHAR(50) NOT NULL UNIQUE,
  unit VARCHAR(200) NOT NULL,
  jabatan VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE pengguna_peran (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  role role_enum NOT NULL,
  konteks_type VARCHAR(50) CHECK (konteks_type IN ('organisasi', 'kelas', 'fasilitas', 'jurusan')),
  konteks_id UUID,
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((konteks_id IS NULL) = (konteks_type IS NULL)),
  UNIQUE NULLS NOT DISTINCT (user_id, role, konteks_type, konteks_id)
);

CREATE TABLE kelas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama VARCHAR(50) NOT NULL,
  prodi VARCHAR(200) NOT NULL,
  angkatan SMALLINT NOT NULL CHECK (angkatan BETWEEN 2000 AND 2100),
  wali_kelas_id UUID REFERENCES dosen(id) ON DELETE SET NULL ON UPDATE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
);
-- Keunikan (nama, prodi, angkatan) ditegakkan partial unique index
-- idx_kelas_nama_aktif (WHERE deleted_at IS NULL) di bagian Index — supaya nama
-- kelas yang sudah di-soft-delete boleh dipakai lagi (§2.6).

CREATE TABLE notifikasi (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  judul VARCHAR(300) NOT NULL,
  isi TEXT NOT NULL,
  tipe notifikasi_tipe_enum NOT NULL,
  referensi_modul notifikasi_modul_enum NOT NULL,
  referensi_id UUID NOT NULL,
  kanal notifikasi_kanal_enum NOT NULL DEFAULT 'in_app',
  sudah_dibaca BOOLEAN NOT NULL DEFAULT FALSE,
  dibaca_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (sudah_dibaca = FALSE OR dibaca_at IS NOT NULL)
);

CREATE TABLE audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aktor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  aksi VARCHAR(100) NOT NULL,
  entitas VARCHAR(100) NOT NULL,
  entitas_id UUID NOT NULL,
  modul VARCHAR(10),
  sebelum JSONB,
  sesudah JSONB,
  ip_address INET,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ==================== MODUL A ====================
CREATE TABLE mata_kuliah (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode VARCHAR(50) NOT NULL UNIQUE,
  nama VARCHAR(200) NOT NULL,
  sks SMALLINT NOT NULL CHECK (sks BETWEEN 1 AND 6),
  semester SMALLINT NOT NULL CHECK (semester BETWEEN 1 AND 8),
  prodi VARCHAR(200) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE krs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mahasiswa_id UUID NOT NULL REFERENCES mahasiswa(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  mata_kuliah_id UUID NOT NULL REFERENCES mata_kuliah(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  kelas_id UUID NOT NULL REFERENCES kelas(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  semester SMALLINT NOT NULL CHECK (semester BETWEEN 1 AND 8),
  status krs_status_enum NOT NULL DEFAULT 'aktif',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (mahasiswa_id, mata_kuliah_id, semester)
);

CREATE TABLE jadwal_kuliah (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kelas_id UUID NOT NULL REFERENCES kelas(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  mata_kuliah_id UUID NOT NULL REFERENCES mata_kuliah(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  dosen_id UUID NOT NULL REFERENCES dosen(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ruangan_id UUID NOT NULL, -- FK ke fasilitas(id) ditambahkan di akhir DDL ("FK tertunda")
  hari hari_enum NOT NULL,
  jam_mulai TIME NOT NULL,
  jam_selesai TIME NOT NULL,
  pekan pekan_enum NOT NULL DEFAULT 'setiap_minggu',
  status jadwal_status_enum NOT NULL DEFAULT 'aktif',
  alasan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CHECK (jam_selesai > jam_mulai)
);

CREATE TABLE tugas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mata_kuliah_id UUID NOT NULL REFERENCES mata_kuliah(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  kelas_id UUID NOT NULL REFERENCES kelas(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  judul VARCHAR(300) NOT NULL,
  deskripsi TEXT,
  deadline TIMESTAMPTZ NOT NULL,
  dibuat_oleh UUID NOT NULL REFERENCES dosen(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  tautan_kumpul VARCHAR(500) CHECK (tautan_kumpul IS NULL OR tautan_kumpul ~ '^https?://'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE tugas_status (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tugas_id UUID NOT NULL REFERENCES tugas(id) ON DELETE CASCADE ON UPDATE CASCADE,
  mahasiswa_id UUID NOT NULL REFERENCES mahasiswa(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  status tugas_status_enum NOT NULL DEFAULT 'belum',
  selesai_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tugas_id, mahasiswa_id)
);

CREATE TABLE pengumuman (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  judul VARCHAR(300) NOT NULL,
  isi TEXT NOT NULL,
  sasaran_type pengumuman_sasaran_enum NOT NULL,
  sasaran_id UUID,
  prioritas pengumuman_prioritas_enum NOT NULL DEFAULT 'biasa',
  dibuat_oleh UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CHECK (sasaran_type <> 'kampus' OR sasaran_id IS NULL)
);

-- ==================== MODUL B ====================
CREATE TABLE fasilitas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode VARCHAR(50) NOT NULL UNIQUE,
  nama VARCHAR(200) NOT NULL,
  jenis fasilitas_jenis_enum NOT NULL,
  gedung VARCHAR(200),
  kapasitas INTEGER NOT NULL CHECK (kapasitas >= 1),
  deskripsi TEXT,
  foto_url VARCHAR(500),
  status fasilitas_status_enum NOT NULL DEFAULT 'tersedia',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CHECK (jenis <> 'perangkat' OR kapasitas = 1)
);

CREATE TABLE jadwal_maintenance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fasilitas_id UUID NOT NULL REFERENCES fasilitas(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  tanggal DATE NOT NULL,
  jam_mulai TIME NOT NULL,
  jam_selesai TIME NOT NULL,
  alasan TEXT NOT NULL,
  dibuat_oleh UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  status maintenance_status_enum NOT NULL DEFAULT 'aktif',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  CHECK (jam_selesai > jam_mulai),
  -- EXCLUDE tumpang tindih (putaran 10, migrasi 017 — backstop B11):
  -- dua jadwal maintenance AKTIF untuk fasilitas yang sama tidak boleh
  -- tumpang tindih. tsrange atas DATE+TIME (jam WIB); predikat sama dengan
  -- index idx_maintenance_fasilitas_tanggal_jam di bawah.
  EXCLUDE USING gist (
    fasilitas_id WITH =,
    tsrange(tanggal + jam_mulai, tanggal + jam_selesai, '[)') WITH &&
  ) WHERE (status = 'aktif' AND deleted_at IS NULL)
);

CREATE TABLE peminjaman (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fasilitas_id UUID NOT NULL REFERENCES fasilitas(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  peminjam_id UUID NOT NULL REFERENCES mahasiswa(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  tanggal DATE NOT NULL,
  jam_mulai TIME NOT NULL,
  jam_selesai TIME NOT NULL,
  keperluan TEXT NOT NULL,
  jumlah_orang INTEGER NOT NULL CHECK (jumlah_orang >= 1),
  status peminjaman_status_enum NOT NULL DEFAULT 'menunggu',
  disetujui_oleh UUID REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  diputuskan_at TIMESTAMPTZ,
  catatan_pengelola TEXT,
  kondisi_kembali TEXT,
  alasan_pembatalan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (jam_selesai > jam_mulai),
  CHECK (status NOT IN ('disetujui', 'ditolak') OR disetujui_oleh IS NOT NULL),
  CHECK (status <> 'ditolak' OR catatan_pengelola IS NOT NULL),
  CHECK (status <> 'selesai' OR kondisi_kembali IS NOT NULL)
);

-- ==================== MODUL C ====================
CREATE TABLE laporan (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pelapor_id UUID NOT NULL REFERENCES mahasiswa(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  kategori laporan_kategori_enum NOT NULL,
  lokasi VARCHAR(300) NOT NULL,
  fasilitas_id UUID REFERENCES fasilitas(id) ON DELETE SET NULL ON UPDATE CASCADE,
  deskripsi TEXT NOT NULL,
  foto_url VARCHAR(500),
  foto_sesudah_url VARCHAR(500),
  status laporan_status_enum NOT NULL DEFAULT 'diajukan',
  petugas_id UUID REFERENCES staf(id) ON DELETE SET NULL ON UPDATE CASCADE,
  eta TIMESTAMPTZ,
  alasan_penolakan TEXT,
  selesai_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (status NOT IN ('ditindaklanjuti', 'selesai') OR petugas_id IS NOT NULL),
  CHECK (status <> 'ditolak' OR alasan_penolakan IS NOT NULL)
);

CREATE TABLE laporan_update (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  laporan_id UUID NOT NULL REFERENCES laporan(id) ON DELETE CASCADE ON UPDATE CASCADE,
  penulis_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  status_baru laporan_status_enum NOT NULL,
  pesan TEXT NOT NULL,
  lampiran_url VARCHAR(500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ==================== MODUL D ====================
CREATE TABLE organisasi (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama VARCHAR(200) NOT NULL UNIQUE,
  jenis organisasi_jenis_enum NOT NULL,
  jurusan VARCHAR(200),
  deskripsi TEXT,
  logo_url VARCHAR(500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE anggota_organisasi (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisasi_id UUID NOT NULL REFERENCES organisasi(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  mahasiswa_id UUID NOT NULL REFERENCES mahasiswa(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  jabatan VARCHAR(100) NOT NULL,
  periode VARCHAR(20) NOT NULL CHECK (periode ~ '^[0-9]{4}/[0-9]{4}$'),
  status_aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisasi_id, mahasiswa_id, periode)
);

CREATE TABLE proker (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisasi_id UUID NOT NULL REFERENCES organisasi(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  nama VARCHAR(300) NOT NULL,
  deskripsi TEXT,
  tanggal_mulai DATE NOT NULL,
  tanggal_selesai DATE NOT NULL,
  status proker_status_enum NOT NULL DEFAULT 'rencana',
  penanggung_jawab_id UUID NOT NULL REFERENCES mahasiswa(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  proposal_status proposal_status_enum NOT NULL DEFAULT 'draft',
  pembimbing_id UUID REFERENCES dosen(id) ON DELETE SET NULL ON UPDATE CASCADE,
  proposal_catatan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CHECK (tanggal_selesai >= tanggal_mulai),
  CHECK (proposal_status = 'draft' OR pembimbing_id IS NOT NULL),
  CHECK (proposal_status <> 'ditolak' OR proposal_catatan IS NOT NULL)
);

CREATE TABLE tugas_proker (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proker_id UUID NOT NULL REFERENCES proker(id) ON DELETE CASCADE ON UPDATE CASCADE,
  judul VARCHAR(300) NOT NULL,
  penanggung_jawab_id UUID NOT NULL REFERENCES mahasiswa(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  deadline TIMESTAMPTZ NOT NULL,
  status tugas_proker_status_enum NOT NULL DEFAULT 'belum',
  selesai_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE dokumentasi (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proker_id UUID NOT NULL REFERENCES proker(id) ON DELETE CASCADE ON UPDATE CASCADE,
  judul VARCHAR(300) NOT NULL,
  berkas_url VARCHAR(500) NOT NULL,
  jenis dokumentasi_jenis_enum NOT NULL,
  ukuran_bytes BIGINT CHECK (ukuran_bytes IS NULL OR ukuran_bytes > 0),
  mime_type VARCHAR(100),
  diunggah_oleh UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

-- ==================== MODUL E ====================
CREATE TABLE event (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  judul VARCHAR(300) NOT NULL,
  deskripsi TEXT,
  poster_url VARCHAR(500),
  penyelenggara_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ruangan_id UUID REFERENCES fasilitas(id) ON DELETE SET NULL ON UPDATE CASCADE,
  lokasi_teks VARCHAR(300),
  tanggal DATE NOT NULL,
  jam_mulai TIME NOT NULL,
  jam_selesai TIME NOT NULL,
  kuota INTEGER NOT NULL CHECK (kuota >= 1),
  status event_status_enum NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  CHECK (jam_selesai > jam_mulai)
);

CREATE TABLE registrasi_event (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES event(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  mahasiswa_id UUID NOT NULL REFERENCES mahasiswa(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  status registrasi_status_enum NOT NULL,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, mahasiswa_id)
);

CREATE TABLE presensi_event (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registrasi_id UUID NOT NULL UNIQUE REFERENCES registrasi_event(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  metode presensi_metode_enum NOT NULL,
  waktu_scan TIMESTAMPTZ NOT NULL,
  dicatat_oleh UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  qr_token_id UUID, -- FK ke qr_token_event(id) ditambahkan di akhir DDL ("FK tertunda")
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (metode <> 'qr_scan' OR qr_token_id IS NOT NULL)
);

CREATE TABLE qr_token_event (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES event(id) ON DELETE CASCADE ON UPDATE CASCADE,
  token VARCHAR(100) NOT NULL UNIQUE,
  -- Hash SHA-256 token (putaran 12, migrasi 018): verifikasi memakai hash,
  -- kolom `token` dipertahankan sebagai sumber tampilan GET qr-token (E10).
  token_hash VARCHAR(64),
  berlaku_dari TIMESTAMPTZ NOT NULL,
  berlaku_sampai TIMESTAMPTZ NOT NULL,
  status qr_token_status_enum NOT NULL DEFAULT 'aktif',
  dibuat_oleh UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  dicabut_oleh UUID REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  dicabut_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (berlaku_sampai > berlaku_dari),
  CHECK (status <> 'dicabut' OR (dicabut_oleh IS NOT NULL AND dicabut_at IS NOT NULL))
);

CREATE TABLE sertifikat (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registrasi_id UUID NOT NULL UNIQUE REFERENCES registrasi_event(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  kode_verifikasi VARCHAR(50) NOT NULL UNIQUE,
  -- Hash SHA-256 kode (putaran 12, migrasi 018): verifikasi memakai hash,
  -- kolom `kode_verifikasi` dipertahankan sebagai sumber tampilan E11/E13.
  kode_verifikasi_hash VARCHAR(64),
  file_url VARCHAR(500) NOT NULL,
  nama_peserta_snapshot VARCHAR(200) NOT NULL,
  nama_event_snapshot VARCHAR(300) NOT NULL,
  diterbitkan_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- FK tertunda ----------
-- Tiga FK tidak ditulis inline karena tabel tujuannya dibuat sesudah tabel ini
-- (urutan DDL mengikuti modul, bukan urutan dependensi). Semuanya ditambahkan
-- di sini, setelah semua tabel ada — hasilnya sama dengan FK inline.
ALTER TABLE mahasiswa
  ADD CONSTRAINT fk_mahasiswa_kelas
  FOREIGN KEY (kelas_id) REFERENCES kelas(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE jadwal_kuliah
  ADD CONSTRAINT fk_jadwal_ruangan
  FOREIGN KEY (ruangan_id) REFERENCES fasilitas(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE presensi_event
  ADD CONSTRAINT fk_presensi_qr_token
  FOREIGN KEY (qr_token_id) REFERENCES qr_token_event(id) ON DELETE RESTRICT ON UPDATE CASCADE;
-- ---------- Index (§4) ----------
-- 4.1 Cek bentrok kalender (P0 — wajib)
CREATE INDEX idx_jadwal_kuliah_ruangan_hari_jam ON jadwal_kuliah (ruangan_id, hari, jam_mulai, jam_selesai) WHERE status = 'aktif' AND deleted_at IS NULL;
CREATE INDEX idx_peminjaman_fasilitas_tanggal_jam ON peminjaman (fasilitas_id, tanggal, jam_mulai, jam_selesai) WHERE status IN ('disetujui', 'dipakai');
CREATE INDEX idx_event_ruangan_tanggal_jam ON event (ruangan_id, tanggal, jam_mulai, jam_selesai) WHERE status IN ('publikasi', 'berlangsung') AND ruangan_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX idx_maintenance_fasilitas_tanggal_jam ON jadwal_maintenance (fasilitas_id, tanggal, jam_mulai, jam_selesai) WHERE status = 'aktif' AND deleted_at IS NULL;
CREATE INDEX idx_peminjaman_antean ON peminjaman (fasilitas_id, status, tanggal, jam_mulai);
CREATE INDEX idx_jadwal_kuliah_kelas_hari ON jadwal_kuliah (kelas_id, hari, jam_mulai) WHERE deleted_at IS NULL;
-- 4.2 Rantai event (P0)
CREATE INDEX idx_registrasi_terdaftar ON registrasi_event (event_id) WHERE status IN ('terdaftar', 'hadir');
CREATE INDEX idx_registrasi_waiting ON registrasi_event (event_id, registered_at) WHERE status = 'waiting_list';
CREATE INDEX idx_registrasi_mahasiswa ON registrasi_event (mahasiswa_id, status);
CREATE INDEX idx_presensi_registrasi ON presensi_event (registrasi_id);
CREATE INDEX idx_qr_token_token ON qr_token_event (token) WHERE status = 'aktif';
-- Hash SHA-256 token QR (putaran 12, migrasi 018 — lookup verifikasi E09).
CREATE INDEX idx_qr_token_event_hash ON qr_token_event (token_hash);
-- SATU token QR aktif per event (putaran 10, migrasi 017 — race getOrCreate).
CREATE UNIQUE INDEX idx_qr_token_event_aktif ON qr_token_event (event_id) WHERE status = 'aktif';
CREATE INDEX idx_sertifikat_kode ON sertifikat (kode_verifikasi);
-- Hash SHA-256 kode verifikasi (putaran 12, migrasi 018 — lookup verifikasi UC-06).
CREATE INDEX idx_sertifikat_kode_hash ON sertifikat (kode_verifikasi_hash);
CREATE INDEX idx_event_tanggal_status ON event (tanggal, status) WHERE deleted_at IS NULL;
-- 4.3 Tracking, antrean & dashboard (P0)
CREATE INDEX idx_laporan_pelapor ON laporan (pelapor_id, created_at DESC);
CREATE INDEX idx_laporan_antrean ON laporan (status, created_at DESC);
CREATE INDEX idx_laporan_update_laporan ON laporan_update (laporan_id, created_at);
CREATE INDEX idx_tugas_deadline ON tugas (deadline) WHERE deleted_at IS NULL;
CREATE INDEX idx_tugas_status_mahasiswa ON tugas_status (mahasiswa_id, status);
CREATE INDEX idx_notifikasi_user_unread ON notifikasi (user_id, created_at DESC) WHERE sudah_dibaca = FALSE;
CREATE INDEX idx_notifikasi_user ON notifikasi (user_id, created_at DESC);
CREATE INDEX idx_pengumuman_sasaran ON pengumuman (sasaran_type, sasaran_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_peminjaman_peminjam ON peminjaman (peminjam_id, created_at DESC);
CREATE INDEX idx_audit_entitas ON audit_log (entitas, entitas_id, created_at DESC);
CREATE INDEX idx_audit_aktor ON audit_log (aktor_id, created_at DESC);
CREATE INDEX idx_audit_created ON audit_log (created_at DESC);
-- Keunikan partial kelas (§2.6 / U-09)
CREATE UNIQUE INDEX idx_kelas_nama_aktif ON kelas (nama, prodi, angkatan) WHERE deleted_at IS NULL;
-- 4.4 FK & pencarian (P1 — ditambahkan bila EXPLAIN menunjukkan sequential scan;
--      ditulis di sini supaya tidak lupa, tapi BOLEH dikomentari saat Sprint 0 bila
--      tim mau daftar index seminimal mungkin. Default dokumen ini: AKTIF.)
CREATE INDEX idx_mahasiswa_kelas ON mahasiswa (kelas_id);
CREATE INDEX idx_mahasiswa_user ON mahasiswa (user_id);
CREATE INDEX idx_dosen_user ON dosen (user_id);
CREATE INDEX idx_staf_user ON staf (user_id);
CREATE INDEX idx_pengguna_peran_user ON pengguna_peran (user_id);
CREATE INDEX idx_krs_mahasiswa ON krs (mahasiswa_id);
CREATE INDEX idx_krs_matkul ON krs (mata_kuliah_id);
CREATE INDEX idx_tugas_matkul ON tugas (mata_kuliah_id);
CREATE INDEX idx_tugas_kelas ON tugas (kelas_id);
CREATE INDEX idx_tugas_status_tugas ON tugas_status (tugas_id);
CREATE INDEX idx_peminjaman_fasilitas ON peminjaman (fasilitas_id);
CREATE INDEX idx_laporan_fasilitas ON laporan (fasilitas_id);
CREATE INDEX idx_laporan_petugas ON laporan (petugas_id);
CREATE INDEX idx_anggota_organisasi ON anggota_organisasi (organisasi_id);
CREATE INDEX idx_anggota_mahasiswa ON anggota_organisasi (mahasiswa_id);
CREATE INDEX idx_proker_organisasi ON proker (organisasi_id);
CREATE INDEX idx_tugas_proker_proker ON tugas_proker (proker_id);
CREATE INDEX idx_dokumentasi_proker ON dokumentasi (proker_id);
CREATE INDEX idx_event_penyelenggara ON event (penyelenggara_id);
CREATE INDEX idx_registrasi_event_id ON registrasi_event (event_id);
CREATE INDEX idx_qr_token_event_id ON qr_token_event (event_id);
-- Opsional (§4.1): EXCLUDE bentrok peminjaman saja (butuh btree_gist; lihat §4.1).
-- AKTIFKAN hanya bila Backend menguasainya; service tetap yang memberi pesan + alternatif.
-- ALTER TABLE peminjaman ADD CONSTRAINT ex_peminjaman_tidak_bentrok
--   EXCLUDE USING gist (
--     fasilitas_id WITH =,
--     tstzrange((tanggal + jam_mulai)::timestamptz, (tanggal + jam_selesai)::timestamptz, '[)') WITH &&
--   ) WHERE (status IN ('disetujui', 'dipakai'));

-- ---------- Trigger (§5.1–§5.2) ----------
CREATE OR REPLACE FUNCTION superpnj.set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
-- Skema kerja dipakai: superpnj. Bila tim memakai skema public saja, hapus
-- awalan "superpnj." di sini dan di bawah, dan jalankan CREATE SCHEMA bila perlu.
-- (DDL ini mengasumsikan skema superpnj SUDAH dibuat: CREATE SCHEMA IF NOT EXISTS superpnj;
--  bila tidak, ganti search_path atau hapus awalan skema. Keputusan dicatat di Sprint 0.)
CREATE OR REPLACE FUNCTION superpnj.tolak_ubah_audit()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log tidak boleh diubah atau dihapus (baris immutable)';
END;
$$;
CREATE OR REPLACE FUNCTION superpnj.tolak_ubah_riwayat()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'riwayat/bukti tidak boleh diubah atau dihapus (baris immutable)';
END;
$$;
CREATE OR REPLACE FUNCTION superpnj.cek_sertifikat_hadir()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_status registrasi_status_enum;
BEGIN
  SELECT status INTO v_status FROM registrasi_event WHERE id = NEW.registrasi_id;
  IF v_status IS DISTINCT FROM 'hadir' THEN
    RAISE EXCEPTION 'sertifikat hanya boleh diterbitkan bila registrasi berstatus hadir (status saat ini: %)', v_status;
  END IF;
  IF NEW.nama_peserta_snapshot IS NULL OR NEW.nama_peserta_snapshot = '' THEN
    SELECT u.nama INTO NEW.nama_peserta_snapshot
    FROM registrasi_event r
    JOIN mahasiswa m ON m.id = r.mahasiswa_id
    JOIN users u ON u.id = m.user_id
    WHERE r.id = NEW.registrasi_id;
  END IF;
  IF NEW.nama_event_snapshot IS NULL OR NEW.nama_event_snapshot = '' THEN
    SELECT e.judul INTO NEW.nama_event_snapshot
    FROM registrasi_event r JOIN event e ON e.id = r.event_id
    WHERE r.id = NEW.registrasi_id;
  END IF;
  RETURN NEW;
END;
$$;

-- Trigger updated_at (25 tabel — §5.1)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users','mahasiswa','dosen','staf','pengguna_peran','kelas','notifikasi',
    'mata_kuliah','krs','jadwal_kuliah','tugas','tugas_status','pengumuman',
    'fasilitas','jadwal_maintenance','peminjaman','laporan','organisasi',
    'anggota_organisasi','proker','tugas_proker','dokumentasi','event',
    'registrasi_event','qr_token_event'] LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_%s_updated_at ON %I; ' ||
      'CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON %I ' ||
      'FOR EACH ROW EXECUTE FUNCTION superpnj.set_updated_at();', t, t, t, t);
  END LOOP;
END $$;

-- Trigger immutable (T-01–T-03)
CREATE TRIGGER trg_audit_log_immutable
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION superpnj.tolak_ubah_audit();
CREATE TRIGGER trg_laporan_update_immutable
  BEFORE UPDATE OR DELETE ON laporan_update
  FOR EACH ROW EXECUTE FUNCTION superpnj.tolak_ubah_riwayat();
CREATE TRIGGER trg_presensi_immutable
  BEFORE UPDATE OR DELETE ON presensi_event
  FOR EACH ROW EXECUTE FUNCTION superpnj.tolak_ubah_riwayat();

-- Trigger sertifikat (T-04 + T-05)
CREATE TRIGGER trg_sertifikat_hanya_hadir
  BEFORE INSERT ON sertifikat
  FOR EACH ROW EXECUTE FUNCTION superpnj.cek_sertifikat_hadir();

-- ---------- View (§5.5) ----------
CREATE OR REPLACE VIEW v_kalender_terpadu AS
SELECT 'jadwal'::text AS sumber, j.id AS sumber_id, j.ruangan_id AS fasilitas_id,
       NULL::date AS tanggal, j.hari AS hari, j.jam_mulai, j.jam_selesai,
       mk.nama AS judul, j.status::text AS status
  FROM jadwal_kuliah j JOIN mata_kuliah mk ON mk.id = j.mata_kuliah_id
 WHERE j.status = 'aktif' AND j.deleted_at IS NULL
UNION ALL
SELECT 'peminjaman', p.id, p.fasilitas_id, p.tanggal, NULL, p.jam_mulai, p.jam_selesai,
       p.keperluan, p.status::text
  FROM peminjaman p WHERE p.status IN ('disetujui', 'dipakai')
UNION ALL
SELECT 'event', e.id, e.ruangan_id, e.tanggal, NULL, e.jam_mulai, e.jam_selesai,
       e.judul, e.status::text
  FROM event e WHERE e.status IN ('publikasi', 'berlangsung') AND e.deleted_at IS NULL
UNION ALL
SELECT 'maintenance', m.id, m.fasilitas_id, m.tanggal, NULL, m.jam_mulai, m.jam_selesai,
       m.alasan, m.status::text
  FROM jadwal_maintenance m WHERE m.status = 'aktif' AND m.deleted_at IS NULL;

CREATE OR REPLACE VIEW v_progres_proker AS
SELECT p.id AS proker_id,
       COUNT(t.id) AS total_tugas,
       COUNT(t.id) FILTER (WHERE t.status = 'selesai') AS tugas_selesai,
       CASE WHEN COUNT(t.id) = 0 THEN 0
            ELSE ROUND(100.0 * COUNT(t.id) FILTER (WHERE t.status = 'selesai') / COUNT(t.id), 1)
       END AS progres_persen
  FROM proker p LEFT JOIN tugas_proker t ON t.proker_id = p.id
 GROUP BY p.id;

CREATE OR REPLACE VIEW v_event_kuota AS
SELECT e.id AS event_id, e.kuota,
       COUNT(r.id) FILTER (WHERE r.status = 'terdaftar') AS terdaftar,
       COUNT(r.id) FILTER (WHERE r.status = 'hadir') AS hadir,
       COUNT(r.id) FILTER (WHERE r.status = 'waiting_list') AS waiting_list,
       COUNT(r.id) FILTER (WHERE r.status = 'batal') AS batal,
       e.kuota - COUNT(r.id) FILTER (WHERE r.status IN ('terdaftar', 'hadir')) AS sisa_kuota
  FROM event e LEFT JOIN registrasi_event r ON r.event_id = e.id
 GROUP BY e.id, e.kuota;

CREATE OR REPLACE VIEW v_laporan_ringkasan AS
SELECT l.id AS laporan_id,
       COUNT(u.id) AS jumlah_update,
       MAX(u.created_at) AS update_terakhir_at,
       l.status AS status_terakhir,
       EXTRACT(EPOCH FROM (l.selesai_at - l.created_at)) / 3600.0 AS waktu_penyelesaian_jam
  FROM laporan l LEFT JOIN laporan_update u ON u.laporan_id = l.id
 GROUP BY l.id, l.status, l.selesai_at, l.created_at;
