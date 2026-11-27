// SuperPNJ — apps/backend/src/db/schema.ts — mirror Drizzle atas skema Postgres.
// Sumber kebenaran: db/database-schema.sql (29 tabel kanonik) +
// db/migrations/002-reservations-sessions.sql (room_reservations,
// class_sessions, sessions, login_attempts). Total 33 tabel.
// + db/migrations/005-library.sql (buku, peminjaman_buku, usulan_buku).
// + db/migrations/006-academia.sql (presensi, nilai, edom, wisuda).
// + db/migrations/007-repository.sql (karya_ilmiah).
// + db/migrations/008-elearning.sql (kursus, materi_kursus, kuis, soal_kuis,
//   percobaan_kuis, lab, pengumpulan_lab).
// Total 48 tabel.
// + db/migrations/009-api-keys.sql (api_keys).
// + db/migrations/010-surat.sql (surat_keterangan + 2 enum).
// + db/migrations/011-beasiswa.sql (beasiswa + pengajuan_beasiswa + enum status).
// + db/migrations/012-dokumen.sql (dokumen + enum kategori).
// Total 53 tabel.
// + db/migrations/013-api-access-logs.sql (api_access_logs — telemetri request).
// Total 54 tabel.
//
// YANG TIDAK BISA DI-MIRROR DI DRIZZLE (tetap hidup di SQL migrasi):
// - EXCLUDE USING gist di room_reservations (D-5 / panduan §2j butir 2–3):
//   Drizzle tidak mendukung deklarasi EXCLUDE di semua versi — dipasang lewat
//   custom SQL migration 002; backend menangkap 23P01 -> 409 (panduan §2b
//   butir 6). JANGAN mengandalkan Drizzle untuk cek bentrok.
// - Trigger (set_updated_at, audit_log immutable, sertifikat hanya-hadir)
//   dan View (v_kalender_terpadu, v_progres_proker, v_event_kuota,
//   v_laporan_ringkasan): hanya ada di database-schema.sql.
// - Skema minimal sessions (D-9) dibuat di migrasi 002, BUKAN di skema
//   kanonik — karena database-schema.sql tidak memuat tabel infra Lampiran A.
//
// CATATAN PENYIMPANGAN NAMA (kanonik yang menang — lihat laporan Sprint 0):
// - room_reservations memakai peminjaman_id (bukan booking_id): tabel
//   kanonik bernama `peminjaman`, bukan `booking`.
// - room_reservations.status memakai 'menunggu'/'disetujui' (bukan
//   'pending'/'approved'): nilai enum kanonik peminjaman_status_enum.
// - sessions.active_role memakai role_enum kanonik (7 peran), bukan CHECK
//   TEXT 6 peran — nama peran kanonik: admin_jurusan / pengelola_fasilitas /
//   pengurus_ormawa / panitia_event (bukan admin_akademik / petugas_fasilitas
//   / admin_org).
// - login_attempts (migrasi 002) adalah wujud tabel throttle §2f; nama
//   `login_throttle` di panduan tidak dipakai — kode backend
//   (core/auth/session.ts, pgStore) memakai login_attempts.

import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  index,
  inet,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'

// ---------- Tipe kustom ----------
// users.email adalah CITEXT (unik tanpa peduli huruf) — Drizzle tidak punya
// tipe citext bawaan, jadi didefinisikan lewat customType (DDL tetap citext).
const citext = customType<{ data: string }>({
  dataType() {
    return 'citext'
  },
})

// ---------- §1 — Tipe ENUM (disalin utuh dari database-schema.sql §1) ----------
export const roleEnum = pgEnum('role_enum', [
  'mahasiswa',
  'dosen',
  'admin_jurusan',
  'pengelola_fasilitas',
  'pengurus_ormawa',
  'panitia_event',
  'super_admin',
])
export const hariEnum = pgEnum('hari_enum', ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'])
export const pekanEnum = pgEnum('pekan_enum', ['setiap_minggu', 'ganjil', 'genap'])
export const jadwalStatusEnum = pgEnum('jadwal_status_enum', ['aktif', 'diganti', 'diliburkan'])
export const tugasStatusEnum = pgEnum('tugas_status_enum', ['belum', 'selesai', 'terlambat'])
export const krsStatusEnum = pgEnum('krs_status_enum', ['aktif', 'selesai', 'batal'])
export const pengumumanSasaranEnum = pgEnum('pengumuman_sasaran_enum', [
  'kampus',
  'jurusan',
  'kelas',
  'organisasi',
  'fasilitas',
  'event',
])
export const pengumumanPrioritasEnum = pgEnum('pengumuman_prioritas_enum', ['biasa', 'penting'])
export const fasilitasJenisEnum = pgEnum('fasilitas_jenis_enum', ['lab', 'ruang_kelas', 'aula', 'perangkat'])
export const fasilitasStatusEnum = pgEnum('fasilitas_status_enum', ['tersedia', 'maintenance', 'nonaktif'])
export const maintenanceStatusEnum = pgEnum('maintenance_status_enum', ['aktif', 'batal'])
export const peminjamanStatusEnum = pgEnum('peminjaman_status_enum', [
  'menunggu',
  'disetujui',
  'ditolak',
  'dipakai',
  'selesai',
  'batal',
])
export const laporanKategoriEnum = pgEnum('laporan_kategori_enum', [
  'kerusakan_fasilitas',
  'kebersihan',
  'pelayanan_administrasi',
  'lainnya',
])
export const laporanStatusEnum = pgEnum('laporan_status_enum', [
  'diajukan',
  'diverifikasi',
  'ditindaklanjuti',
  'selesai',
  'ditolak',
])
export const organisasiJenisEnum = pgEnum('organisasi_jenis_enum', ['MPM', 'BEM', 'HMJ', 'UKM', 'KSM', 'BO', 'SMPK'])
export const prokerStatusEnum = pgEnum('proker_status_enum', ['rencana', 'berjalan', 'selesai', 'dibatalkan'])
export const proposalStatusEnum = pgEnum('proposal_status_enum', [
  'draft',
  'menunggu_pembimbing',
  'menunggu_jurusan',
  'disetujui',
  'ditolak',
])
export const tugasProkerStatusEnum = pgEnum('tugas_proker_status_enum', ['belum', 'berjalan', 'selesai'])
export const dokumentasiJenisEnum = pgEnum('dokumentasi_jenis_enum', ['foto', 'dokumen', 'lainnya'])
export const eventStatusEnum = pgEnum('event_status_enum', ['draft', 'publikasi', 'berlangsung', 'selesai', 'dibatalkan'])
export const registrasiStatusEnum = pgEnum('registrasi_status_enum', ['terdaftar', 'waiting_list', 'batal', 'hadir'])
export const presensiMetodeEnum = pgEnum('presensi_metode_enum', ['qr_scan', 'kode_manual_demo'])
export const qrTokenStatusEnum = pgEnum('qr_token_status_enum', ['aktif', 'kedaluwarsa', 'dicabut'])
export const notifikasiTipeEnum = pgEnum('notifikasi_tipe_enum', [
  'jadwal',
  'tugas',
  'peminjaman',
  'laporan',
  'proker',
  'event',
  'pengumuman',
  'sistem',
])
export const notifikasiModulEnum = pgEnum('notifikasi_modul_enum', ['Core', 'A', 'B', 'C', 'D', 'E'])
export const notifikasiKanalEnum = pgEnum('notifikasi_kanal_enum', ['in_app', 'email'])

// Kolom audit standar (created_by / updated_by) — dipakai banyak tabel.
const auditCols = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}

// ==================== CORE ====================
export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    nama: varchar('nama', { length: 200 }).notNull(),
    email: citext('email').notNull().unique(),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    roleAktif: roleEnum('role_aktif').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    ...auditCols,
  },
  (t) => [check('users_failed_login_attempts_chk', sql`${t.failedLoginAttempts} >= 0`)],
)

export const mahasiswa = pgTable('mahasiswa', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  nim: varchar('nim', { length: 50 }).notNull().unique(),
  prodi: varchar('prodi', { length: 200 }).notNull(),
  // FK ke kelas(id) — di DDL kanonik ditambahkan tertunda (kelas dibuat sesudah tabel ini).
  kelasId: uuid('kelas_id')
    .notNull()
    .references(() => kelas.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  angkatan: smallint('angkatan').notNull(),
  statusAktif: boolean('status_aktif').notNull().default(true),
  ...auditCols,
})

export const dosen = pgTable('dosen', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  nidn: varchar('nidn', { length: 50 }).notNull().unique(),
  prodi: varchar('prodi', { length: 200 }).notNull(),
  bidang: varchar('bidang', { length: 200 }),
  ...auditCols,
})

export const staf = pgTable('staf', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  nip: varchar('nip', { length: 50 }).notNull().unique(),
  unit: varchar('unit', { length: 200 }).notNull(),
  jabatan: varchar('jabatan', { length: 100 }),
  ...auditCols,
})

export const penggunaPeran = pgTable(
  'pengguna_peran',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    role: roleEnum('role').notNull(),
    konteksType: varchar('konteks_type', { length: 50 }),
    konteksId: uuid('konteks_id'),
    aktif: boolean('aktif').notNull().default(true),
    ...auditCols,
  },
  (t) => [
    check(
      'pengguna_peran_konteks_chk',
      sql`(${t.konteksId} IS NULL) = (${t.konteksType} IS NULL)`,
    ),
    unique('pengguna_peran_user_role_ctx_unique')
      .on(t.userId, t.role, t.konteksType, t.konteksId)
      .nullsNotDistinct(),
  ],
)

export const kelas = pgTable(
  'kelas',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    nama: varchar('nama', { length: 50 }).notNull(),
    prodi: varchar('prodi', { length: 200 }).notNull(),
    angkatan: smallint('angkatan').notNull(),
    waliKelasId: uuid('wali_kelas_id').references(() => dosen.id, { onDelete: 'set null', onUpdate: 'cascade' }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null', onUpdate: 'cascade' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null', onUpdate: 'cascade' }),
    ...auditCols,
  },
  (t) => [
    // Keunikan (nama, prodi, angkatan) hanya untuk baris aktif (partial unique index).
    uniqueIndex('idx_kelas_nama_aktif').on(t.nama, t.prodi, t.angkatan).where(sql`deleted_at IS NULL`),
  ],
)

export const notifikasi = pgTable(
  'notifikasi',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    judul: varchar('judul', { length: 300 }).notNull(),
    isi: text('isi').notNull(),
    tipe: notifikasiTipeEnum('tipe').notNull(),
    referensiModul: notifikasiModulEnum('referensi_modul').notNull(),
    referensiId: uuid('referensi_id').notNull(),
    kanal: notifikasiKanalEnum('kanal').notNull().default('in_app'),
    sudahDibaca: boolean('sudah_dibaca').notNull().default(false),
    dibacaAt: timestamp('dibaca_at', { withTimezone: true }),
    ...auditCols,
  },
  (t) => [
    check('notifikasi_dibaca_chk', sql`${t.sudahDibaca} = FALSE OR ${t.dibacaAt} IS NOT NULL`),
    index('idx_notifikasi_user_unread').on(t.userId, t.createdAt).where(sql`sudah_dibaca = FALSE`),
    index('idx_notifikasi_user').on(t.userId, t.createdAt),
  ],
)

export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    // Putaran 5 (migrasi 014): aktor_id / entitas_id NULLABLE dan TANPA FK,
    // sesuai kontrak panduan §2e butir 3 (UUID mentah, boleh NULL — supaya
    // LOGIN_FAILED aktor-tak-dikenal dan SEED_RESET tetap bisa dicatat, dan
    // seed-reset yang me-TRUNCATE tabel bisnis tidak menyentuh audit).
    // Dulu: NOT NULL + FK -> users(id) (DDL kanonik) — melanggar kontrak.
    aktorId: uuid('aktor_id'),
    aksi: varchar('aksi', { length: 100 }).notNull(),
    entitas: varchar('entitas', { length: 100 }).notNull(),
    entitasId: uuid('entitas_id'),
    modul: varchar('modul', { length: 10 }),
    sebelum: jsonb('sebelum'),
    sesudah: jsonb('sesudah'),
    ipAddress: inet('ip_address'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_audit_entitas').on(t.entitas, t.entitasId, t.createdAt),
    index('idx_audit_aktor').on(t.aktorId, t.createdAt),
    index('idx_audit_created').on(t.createdAt),
  ],
)

// ==================== MODUL A — Akademik ====================
export const mataKuliah = pgTable('mata_kuliah', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: varchar('kode', { length: 50 }).notNull().unique(),
  nama: varchar('nama', { length: 200 }).notNull(),
  sks: smallint('sks').notNull(),
  semester: smallint('semester').notNull(),
  prodi: varchar('prodi', { length: 200 }).notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null', onUpdate: 'cascade' }),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null', onUpdate: 'cascade' }),
  ...auditCols,
})

export const krs = pgTable(
  'krs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    mahasiswaId: uuid('mahasiswa_id')
      .notNull()
      .references(() => mahasiswa.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    mataKuliahId: uuid('mata_kuliah_id')
      .notNull()
      .references(() => mataKuliah.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    kelasId: uuid('kelas_id')
      .notNull()
      .references(() => kelas.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    semester: smallint('semester').notNull(),
    status: krsStatusEnum('status').notNull().default('aktif'),
    ...auditCols,
  },
  (t) => [unique('krs_mahasiswa_matkul_semester_unique').on(t.mahasiswaId, t.mataKuliahId, t.semester)],
)

export const jadwalKuliah = pgTable(
  'jadwal_kuliah',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    kelasId: uuid('kelas_id')
      .notNull()
      .references(() => kelas.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    mataKuliahId: uuid('mata_kuliah_id')
      .notNull()
      .references(() => mataKuliah.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    dosenId: uuid('dosen_id')
      .notNull()
      .references(() => dosen.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    // FK ke fasilitas(id) — di DDL kanonik ditambahkan tertunda.
    ruanganId: uuid('ruangan_id')
      .notNull()
      .references(() => fasilitas.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    hari: hariEnum('hari').notNull(),
    jamMulai: time('jam_mulai').notNull(),
    jamSelesai: time('jam_selesai').notNull(),
    pekan: pekanEnum('pekan').notNull().default('setiap_minggu'),
    status: jadwalStatusEnum('status').notNull().default('aktif'),
    alasan: text('alasan'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null', onUpdate: 'cascade' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null', onUpdate: 'cascade' }),
    ...auditCols,
  },
  (t) => [
    check('jadwal_kuliah_jam_chk', sql`${t.jamSelesai} > ${t.jamMulai}`),
    index('idx_jadwal_kuliah_ruangan_hari_jam')
      .on(t.ruanganId, t.hari, t.jamMulai, t.jamSelesai)
      .where(sql`status = 'aktif' AND deleted_at IS NULL`),
    index('idx_jadwal_kuliah_kelas_hari').on(t.kelasId, t.hari, t.jamMulai).where(sql`deleted_at IS NULL`),
  ],
)

export const tugas = pgTable(
  'tugas',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    mataKuliahId: uuid('mata_kuliah_id')
      .notNull()
      .references(() => mataKuliah.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    kelasId: uuid('kelas_id')
      .notNull()
      .references(() => kelas.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    judul: varchar('judul', { length: 300 }).notNull(),
    deskripsi: text('deskripsi'),
    deadline: timestamp('deadline', { withTimezone: true }).notNull(),
    dibuatOleh: uuid('dibuat_oleh')
      .notNull()
      .references(() => dosen.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    tautanKumpul: varchar('tautan_kumpul', { length: 500 }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null', onUpdate: 'cascade' }),
    ...auditCols,
  },
  (t) => [index('idx_tugas_deadline').on(t.deadline).where(sql`deleted_at IS NULL`)],
)

export const tugasStatus = pgTable(
  'tugas_status',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tugasId: uuid('tugas_id')
      .notNull()
      .references(() => tugas.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    mahasiswaId: uuid('mahasiswa_id')
      .notNull()
      .references(() => mahasiswa.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    status: tugasStatusEnum('status').notNull().default('belum'),
    selesaiAt: timestamp('selesai_at', { withTimezone: true }),
    ...auditCols,
  },
  (t) => [
    unique('tugas_status_tugas_mahasiswa_unique').on(t.tugasId, t.mahasiswaId),
    index('idx_tugas_status_mahasiswa').on(t.mahasiswaId, t.status),
  ],
)

export const pengumuman = pgTable(
  'pengumuman',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    judul: varchar('judul', { length: 300 }).notNull(),
    isi: text('isi').notNull(),
    sasaranType: pengumumanSasaranEnum('sasaran_type').notNull(),
    sasaranId: uuid('sasaran_id'),
    prioritas: pengumumanPrioritasEnum('prioritas').notNull().default('biasa'),
    dibuatOleh: uuid('dibuat_oleh')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null', onUpdate: 'cascade' }),
    ...auditCols,
  },
  (t) => [
    check('pengumuman_sasaran_chk', sql`${t.sasaranType} <> 'kampus' OR ${t.sasaranId} IS NULL`),
    index('idx_pengumuman_sasaran')
      .on(t.sasaranType, t.sasaranId, t.createdAt)
      .where(sql`deleted_at IS NULL`),
  ],
)

// ==================== MODUL B — Fasilitas ====================
export const fasilitas = pgTable(
  'fasilitas',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    kode: varchar('kode', { length: 50 }).notNull().unique(),
    nama: varchar('nama', { length: 200 }).notNull(),
    jenis: fasilitasJenisEnum('jenis').notNull(),
    gedung: varchar('gedung', { length: 200 }),
    kapasitas: integer('kapasitas').notNull(),
    deskripsi: text('deskripsi'),
    fotoUrl: varchar('foto_url', { length: 500 }),
    status: fasilitasStatusEnum('status').notNull().default('tersedia'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null', onUpdate: 'cascade' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null', onUpdate: 'cascade' }),
    ...auditCols,
  },
  (t) => [check('fasilitas_kapasitas_chk', sql`${t.kapasitas} >= 1 AND (${t.jenis} <> 'perangkat' OR ${t.kapasitas} = 1)`)],
)

export const jadwalMaintenance = pgTable(
  'jadwal_maintenance',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    fasilitasId: uuid('fasilitas_id')
      .notNull()
      .references(() => fasilitas.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    tanggal: date('tanggal').notNull(),
    jamMulai: time('jam_mulai').notNull(),
    jamSelesai: time('jam_selesai').notNull(),
    alasan: text('alasan').notNull(),
    dibuatOleh: uuid('dibuat_oleh')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    status: maintenanceStatusEnum('status').notNull().default('aktif'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    ...auditCols,
  },
  (t) => [
    check('jadwal_maintenance_jam_chk', sql`${t.jamSelesai} > ${t.jamMulai}`),
    index('idx_maintenance_fasilitas_tanggal_jam')
      .on(t.fasilitasId, t.tanggal, t.jamMulai, t.jamSelesai)
      .where(sql`status = 'aktif' AND deleted_at IS NULL`),
  ],
)

export const peminjaman = pgTable(
  'peminjaman',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    fasilitasId: uuid('fasilitas_id')
      .notNull()
      .references(() => fasilitas.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    peminjamId: uuid('peminjam_id')
      .notNull()
      .references(() => mahasiswa.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    tanggal: date('tanggal').notNull(),
    jamMulai: time('jam_mulai').notNull(),
    jamSelesai: time('jam_selesai').notNull(),
    keperluan: text('keperluan').notNull(),
    jumlahOrang: integer('jumlah_orang').notNull(),
    status: peminjamanStatusEnum('status').notNull().default('menunggu'),
    disetujuiOleh: uuid('disetujui_oleh').references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    diputuskanAt: timestamp('diputuskan_at', { withTimezone: true }),
    catatanPengelola: text('catatan_pengelola'),
    kondisiKembali: text('kondisi_kembali'),
    alasanPembatalan: text('alasan_pembatalan'),
    ...auditCols,
  },
  (t) => [
    check('peminjaman_jam_chk', sql`${t.jamSelesai} > ${t.jamMulai}`),
    check(
      'peminjaman_keputusan_chk',
      sql`${t.status} NOT IN ('disetujui', 'ditolak') OR ${t.disetujuiOleh} IS NOT NULL`,
    ),
    check('peminjaman_ditolak_chk', sql`${t.status} <> 'ditolak' OR ${t.catatanPengelola} IS NOT NULL`),
    check('peminjaman_selesai_chk', sql`${t.status} <> 'selesai' OR ${t.kondisiKembali} IS NOT NULL`),
    index('idx_peminjaman_fasilitas_tanggal_jam')
      .on(t.fasilitasId, t.tanggal, t.jamMulai, t.jamSelesai)
      .where(sql`status IN ('disetujui', 'dipakai')`),
    index('idx_peminjaman_antean').on(t.fasilitasId, t.status, t.tanggal, t.jamMulai),
    index('idx_peminjaman_peminjam').on(t.peminjamId, t.createdAt),
  ],
)

// ==================== MODUL C — Pengaduan ====================
export const laporan = pgTable(
  'laporan',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    pelaporId: uuid('pelapor_id')
      .notNull()
      .references(() => mahasiswa.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    kategori: laporanKategoriEnum('kategori').notNull(),
    lokasi: varchar('lokasi', { length: 300 }).notNull(),
    fasilitasId: uuid('fasilitas_id').references(() => fasilitas.id, { onDelete: 'set null', onUpdate: 'cascade' }),
    deskripsi: text('deskripsi').notNull(),
    fotoUrl: varchar('foto_url', { length: 500 }),
    fotoSesudahUrl: varchar('foto_sesudah_url', { length: 500 }),
    status: laporanStatusEnum('status').notNull().default('diajukan'),
    petugasId: uuid('petugas_id').references(() => staf.id, { onDelete: 'set null', onUpdate: 'cascade' }),
    eta: timestamp('eta', { withTimezone: true }),
    alasanPenolakan: text('alasan_penolakan'),
    selesaiAt: timestamp('selesai_at', { withTimezone: true }),
    ...auditCols,
  },
  (t) => [
    check(
      'laporan_petugas_chk',
      sql`${t.status} NOT IN ('ditindaklanjuti', 'selesai') OR ${t.petugasId} IS NOT NULL`,
    ),
    check('laporan_ditolak_chk', sql`${t.status} <> 'ditolak' OR ${t.alasanPenolakan} IS NOT NULL`),
    index('idx_laporan_pelapor').on(t.pelaporId, t.createdAt),
    index('idx_laporan_antrean').on(t.status, t.createdAt),
  ],
)

export const laporanUpdate = pgTable(
  'laporan_update',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    laporanId: uuid('laporan_id')
      .notNull()
      .references(() => laporan.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    penulisId: uuid('penulis_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    statusBaru: laporanStatusEnum('status_baru').notNull(),
    pesan: text('pesan').notNull(),
    lampiranUrl: varchar('lampiran_url', { length: 500 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_laporan_update_laporan').on(t.laporanId, t.createdAt)],
)

// ==================== MODUL D — Organisasi ====================
export const organisasi = pgTable('organisasi', {
  id: uuid('id').defaultRandom().primaryKey(),
  nama: varchar('nama', { length: 200 }).notNull().unique(),
  jenis: organisasiJenisEnum('jenis').notNull(),
  jurusan: varchar('jurusan', { length: 200 }),
  deskripsi: text('deskripsi'),
  logoUrl: varchar('logo_url', { length: 500 }),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null', onUpdate: 'cascade' }),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null', onUpdate: 'cascade' }),
  ...auditCols,
})

export const anggotaOrganisasi = pgTable(
  'anggota_organisasi',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organisasiId: uuid('organisasi_id')
      .notNull()
      .references(() => organisasi.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    mahasiswaId: uuid('mahasiswa_id')
      .notNull()
      .references(() => mahasiswa.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    jabatan: varchar('jabatan', { length: 100 }).notNull(),
    periode: varchar('periode', { length: 20 }).notNull(),
    statusAktif: boolean('status_aktif').notNull().default(true),
    ...auditCols,
  },
  (t) => [unique('anggota_organisasi_org_mhs_periode_unique').on(t.organisasiId, t.mahasiswaId, t.periode)],
)

export const proker = pgTable(
  'proker',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organisasiId: uuid('organisasi_id')
      .notNull()
      .references(() => organisasi.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    nama: varchar('nama', { length: 300 }).notNull(),
    deskripsi: text('deskripsi'),
    tanggalMulai: date('tanggal_mulai').notNull(),
    tanggalSelesai: date('tanggal_selesai').notNull(),
    status: prokerStatusEnum('status').notNull().default('rencana'),
    penanggungJawabId: uuid('penanggung_jawab_id')
      .notNull()
      .references(() => mahasiswa.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    proposalStatus: proposalStatusEnum('proposal_status').notNull().default('draft'),
    pembimbingId: uuid('pembimbing_id').references(() => dosen.id, { onDelete: 'set null', onUpdate: 'cascade' }),
    proposalCatatan: text('proposal_catatan'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null', onUpdate: 'cascade' }),
    ...auditCols,
  },
  (t) => [
    check('proker_tanggal_chk', sql`${t.tanggalSelesai} >= ${t.tanggalMulai}`),
    check('proker_pembimbing_chk', sql`${t.proposalStatus} = 'draft' OR ${t.pembimbingId} IS NOT NULL`),
    check(
      'proker_ditolak_chk',
      sql`${t.proposalStatus} <> 'ditolak' OR ${t.proposalCatatan} IS NOT NULL`,
    ),
  ],
)

export const tugasProker = pgTable('tugas_proker', {
  id: uuid('id').defaultRandom().primaryKey(),
  prokerId: uuid('proker_id')
    .notNull()
    .references(() => proker.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
  judul: varchar('judul', { length: 300 }).notNull(),
  penanggungJawabId: uuid('penanggung_jawab_id')
    .notNull()
    .references(() => mahasiswa.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  deadline: timestamp('deadline', { withTimezone: true }).notNull(),
  status: tugasProkerStatusEnum('status').notNull().default('belum'),
  selesaiAt: timestamp('selesai_at', { withTimezone: true }),
  ...auditCols,
})

export const dokumentasi = pgTable('dokumentasi', {
  id: uuid('id').defaultRandom().primaryKey(),
  prokerId: uuid('proker_id')
    .notNull()
    .references(() => proker.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
  judul: varchar('judul', { length: 300 }).notNull(),
  berkasUrl: varchar('berkas_url', { length: 500 }).notNull(),
  jenis: dokumentasiJenisEnum('jenis').notNull(),
  ukuranBytes: bigint('ukuran_bytes', { mode: 'number' }),
  mimeType: varchar('mime_type', { length: 100 }),
  diunggahOleh: uuid('diunggah_oleh')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  ...auditCols,
})

// ==================== MODUL E — Event ====================
export const event = pgTable(
  'event',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    judul: varchar('judul', { length: 300 }).notNull(),
    deskripsi: text('deskripsi'),
    posterUrl: varchar('poster_url', { length: 500 }),
    penyelenggaraId: uuid('penyelenggara_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    ruanganId: uuid('ruangan_id').references(() => fasilitas.id, { onDelete: 'set null', onUpdate: 'cascade' }),
    lokasiTeks: varchar('lokasi_teks', { length: 300 }),
    tanggal: date('tanggal').notNull(),
    jamMulai: time('jam_mulai').notNull(),
    jamSelesai: time('jam_selesai').notNull(),
    kuota: integer('kuota').notNull(),
    status: eventStatusEnum('status').notNull().default('draft'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    ...auditCols,
  },
  (t) => [
    check('event_jam_chk', sql`${t.jamSelesai} > ${t.jamMulai}`),
    index('idx_event_ruangan_tanggal_jam')
      .on(t.ruanganId, t.tanggal, t.jamMulai, t.jamSelesai)
      .where(sql`status IN ('publikasi', 'berlangsung') AND ruangan_id IS NOT NULL AND deleted_at IS NULL`),
    index('idx_event_tanggal_status').on(t.tanggal, t.status).where(sql`deleted_at IS NULL`),
  ],
)

export const registrasiEvent = pgTable(
  'registrasi_event',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => event.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    mahasiswaId: uuid('mahasiswa_id')
      .notNull()
      .references(() => mahasiswa.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    status: registrasiStatusEnum('status').notNull(),
    registeredAt: timestamp('registered_at', { withTimezone: true }).notNull().defaultNow(),
    ...auditCols,
  },
  (t) => [
    unique('registrasi_event_event_mahasiswa_unique').on(t.eventId, t.mahasiswaId),
    index('idx_registrasi_terdaftar').on(t.eventId).where(sql`status IN ('terdaftar', 'hadir')`),
    index('idx_registrasi_waiting').on(t.eventId, t.registeredAt).where(sql`status = 'waiting_list'`),
    index('idx_registrasi_mahasiswa').on(t.mahasiswaId, t.status),
  ],
)

export const presensiEvent = pgTable('presensi_event', {
  id: uuid('id').defaultRandom().primaryKey(),
  registrasiId: uuid('registrasi_id')
    .notNull()
    .unique()
    .references(() => registrasiEvent.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  metode: presensiMetodeEnum('metode').notNull(),
  waktuScan: timestamp('waktu_scan', { withTimezone: true }).notNull(),
  dicatatOleh: uuid('dicatat_oleh')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  // FK ke qr_token_event(id) — di DDL kanonik ditambahkan tertunda.
  qrTokenId: uuid('qr_token_id').references(() => qrTokenEvent.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const qrTokenEvent = pgTable(
  'qr_token_event',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => event.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    token: varchar('token', { length: 100 }).notNull().unique(),
    berlakuDari: timestamp('berlaku_dari', { withTimezone: true }).notNull(),
    berlakuSampai: timestamp('berlaku_sampai', { withTimezone: true }).notNull(),
    status: qrTokenStatusEnum('status').notNull().default('aktif'),
    dibuatOleh: uuid('dibuat_oleh')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    dicabutOleh: uuid('dicabut_oleh').references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    dicabutAt: timestamp('dicabut_at', { withTimezone: true }),
    ...auditCols,
  },
  (t) => [
    check('qr_token_berlaku_chk', sql`${t.berlakuSampai} > ${t.berlakuDari}`),
    check(
      'qr_token_dicabut_chk',
      sql`${t.status} <> 'dicabut' OR (${t.dicabutOleh} IS NOT NULL AND ${t.dicabutAt} IS NOT NULL)`,
    ),
    index('idx_qr_token_token').on(t.token).where(sql`status = 'aktif'`),
  ],
)

export const sertifikat = pgTable(
  'sertifikat',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    registrasiId: uuid('registrasi_id')
      .notNull()
      .unique()
      .references(() => registrasiEvent.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    kodeVerifikasi: varchar('kode_verifikasi', { length: 50 }).notNull().unique(),
    fileUrl: varchar('file_url', { length: 500 }).notNull(),
    namaPesertaSnapshot: varchar('nama_peserta_snapshot', { length: 200 }).notNull(),
    namaEventSnapshot: varchar('nama_event_snapshot', { length: 300 }).notNull(),
    diterbitkanAt: timestamp('diterbitkan_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_sertifikat_kode').on(t.kodeVerifikasi)],
)

// ==================== MIGRASI 002 — reservasi / sesi ====================
// class_sessions: materialisasi tiap pertemuan kuliah sebagai baris
// bertanggal (K-02, panduan §2j butir 3). Satu jadwal_kuliah (pola mingguan)
// -> N baris class_sessions (16 pertemuan / min. 4 minggu ke depan).
// Kelas + ruangan didapat lewat jadwal_kuliah (kelas_id + ruangan_id);
// hapus jadwal -> hapus pertemuannya (CASCADE). Hapus satu pertemuan ->
// hapus room_reservations-nya (CASCADE di room_reservations.class_session_id).
export const classSessions = pgTable(
  'class_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    jadwalKuliahId: uuid('jadwal_kuliah_id')
      .notNull()
      .references(() => jadwalKuliah.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    tanggal: date('tanggal').notNull(),
    jamMulai: time('jam_mulai').notNull(),
    jamSelesai: time('jam_selesai').notNull(),
    status: varchar('status', { length: 20 }).notNull().default('aktif'),
    ...auditCols,
  },
  (t) => [
    check('class_sessions_jam_chk', sql`${t.jamSelesai} > ${t.jamMulai}`),
    check('class_sessions_status_chk', sql`${t.status} IN ('aktif', 'diganti', 'diliburkan', 'batal')`),
    unique('class_sessions_jadwal_tanggal_jam_unique').on(t.jadwalKuliahId, t.tanggal, t.jamMulai),
    index('idx_class_sessions_jadwal').on(t.jadwalKuliahId),
    index('idx_class_sessions_tanggal').on(t.tanggal),
  ],
)

// room_reservations: SATU tabel bersama + SATU EXCLUDE constraint (D-5).
// 3 kolom FK nullable + CHECK num_nonnulls(...) = 1: satu baris reservasi
// selalu menunjuk tepat satu sumber (peminjaman / event / class_session),
// dan hapus sumber otomatis menghapus reservasinya (ON DELETE CASCADE).
// Status memakai nilai kanonik Indonesia ('menunggu'/'disetujui') — sama
// dengan peminjaman_status_enum — BUKAN 'pending'/'approved'.
// EXCLUDE TIDAK ADA di mirror Drizzle ini (lihat catatan di header file):
// ia hidup di db/migrations/002-reservations-sessions.sql sebagai
//   EXCLUDE USING gist (room_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&)
//   WHERE (status IN ('menunggu', 'disetujui'))
export const roomReservations = pgTable(
  'room_reservations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => fasilitas.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    startAt: timestamp('start_at', { withTimezone: true }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true }).notNull(),
    status: text('status').notNull().default('menunggu'),
    peminjamanId: uuid('peminjaman_id').references(() => peminjaman.id, {
      onDelete: 'cascade',
      onUpdate: 'cascade',
    }),
    eventId: uuid('event_id').references(() => event.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    classSessionId: uuid('class_session_id').references(() => classSessions.id, {
      onDelete: 'cascade',
      onUpdate: 'cascade',
    }),
    ...auditCols,
  },
  (t) => [
    check('room_reservations_end_chk', sql`${t.endAt} > ${t.startAt}`),
    check(
      'room_reservations_satu_sumber_chk',
      sql`num_nonnulls(${t.peminjamanId}, ${t.eventId}, ${t.classSessionId}) = 1`,
    ),
    check('room_reservations_status_chk', sql`${t.status} IN ('menunggu', 'disetujui', 'batal')`),
    index('idx_room_reservations_room').on(t.roomId, t.startAt),
  ],
)

// sessions: skema minimal DIPUTUSKAN (D-9, panduan §2c butir 1 / §2l D-9).
// Dibuat di migrasi 002 karena database-schema.sql tidak memuat tabel infra.
// - token_hash TEXT NOT NULL UNIQUE (SHA-256 hex) — B-tree index cepat.
// - active_role role_enum NOT NULL (kolom eksplisit tervalidasi; JANGAN JSON).
// - created_at wajib (umur absolut sesi / force re-login 7 hari + urutan).
// - ip (INET) + device (TEXT, maks. 255) ditulis sekali saat login.
// - TIDAK ADA: refresh_token_hash (rotasi token_hash saja), last_seen_at +
//   device_label (TUNDA pasca-hackathon), kolom JSON `data`.
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    activeRole: roleEnum('active_role').notNull(),
    ip: inet('ip'),
    device: text('device'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [
    check('sessions_device_chk', sql`${t.device} IS NULL OR char_length(${t.device}) <= 255`),
    check('sessions_expires_chk', sql`${t.expiresAt} > ${t.createdAt}`),
    index('idx_sessions_user').on(t.userId),
    index('idx_sessions_token').on(t.tokenHash),
  ],
)

// login_attempts: throttle login di Postgres (panduan §2f — tabel throttle;
// nama di migrasi 002: login_attempts; satu-satunya penulisnya
// core/auth/session.ts, pgStore — putaran 5 menghapus core/rate-limit.ts
// + fungsi DB lib/rate-limit.ts).
// identifier = email lowercase (BUKAN `acct:<email>` — prefix itu milik
// fungsi DB lib/rate-limit.ts yang sudah dihapus); 5x gagal -> kunci
// 15 menit; kunci kedaluwarsa -> hitungan mulai dari 1.
// (users.failed_login_attempts + users.locked_until di skema kanonik adalah
// penanda per-akun yang terpisah — keduanya dipakai bersama.)
export const loginAttempts = pgTable('login_attempts', {
  identifier: text('identifier').primaryKey(),
  failedCount: integer('failed_count').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// ==================== MODUL F — Perpustakaan ====================
// Mirror migrasi 005-library.sql. Kategori buku BUKAN enum Postgres
// (kontrak: varchar(50) + CHECK) — nilai kanonik di packages/shared
// BUKU_KATEGORI. Status peminjaman/usulan adalah enum Postgres.

export const peminjamanBukuStatusEnum = pgEnum('peminjaman_buku_status_enum', [
  'dipinjam',
  'dikembalikan',
  'hilang',
])
export const usulanBukuStatusEnum = pgEnum('usulan_buku_status_enum', ['diajukan', 'disetujui', 'ditolak'])

export const buku = pgTable(
  'buku',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    isbn: varchar('isbn', { length: 20 }).unique(),
    judul: varchar('judul', { length: 300 }).notNull(),
    penulis: varchar('penulis', { length: 200 }).notNull(),
    penerbit: varchar('penerbit', { length: 200 }),
    tahunTerbit: smallint('tahun_terbit'),
    kategori: varchar('kategori', { length: 50 }).notNull(),
    jumlahTotal: integer('jumlah_total').notNull().default(1),
    jumlahTersedia: integer('jumlah_tersedia').notNull().default(1),
    rak: varchar('rak', { length: 50 }),
    deskripsi: text('deskripsi'),
    ...auditCols,
  },
  (t) => [
    check('buku_kategori_chk', sql`${t.kategori} IN ('teknik_informatika', 'teknik_elektro', 'teknik_mesin', 'teknik_sipil', 'akuntansi', 'administrasi_niaga', 'teknik_grafika', 'umum')`),
    check('buku_jumlah_total_chk', sql`${t.jumlahTotal} >= 0`),
    check('buku_jumlah_tersedia_chk', sql`${t.jumlahTersedia} >= 0`),
    check('buku_tersedia_le_total_chk', sql`${t.jumlahTersedia} <= ${t.jumlahTotal}`),
    index('idx_buku_judul').on(t.judul),
    index('idx_buku_kategori').on(t.kategori),
  ],
)

export const peminjamanBuku = pgTable(
  'peminjaman_buku',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bukuId: uuid('buku_id')
      .notNull()
      .references(() => buku.id, { onDelete: 'restrict' }),
    peminjamId: uuid('peminjam_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    tanggalPinjam: date('tanggal_pinjam').notNull().default(sql`CURRENT_DATE`),
    tanggalJatuhTempo: date('tanggal_jatuh_tempo').notNull(),
    tanggalKembali: date('tanggal_kembali'),
    status: peminjamanBukuStatusEnum('status').notNull().default('dipinjam'),
    ...auditCols,
  },
  (t) => [
    uniqueIndex('uq_peminjaman_buku_aktif')
      .on(t.bukuId, t.peminjamId)
      .where(sql`status = 'dipinjam'`),
    index('idx_peminjaman_buku_peminjam').on(t.peminjamId, t.status),
  ],
)

export const usulanBuku = pgTable(
  'usulan_buku',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    pengusulId: uuid('pengusul_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    judul: varchar('judul', { length: 300 }).notNull(),
    penulis: varchar('penulis', { length: 200 }).notNull(),
    alasan: text('alasan'),
    status: usulanBukuStatusEnum('status').notNull().default('diajukan'),
    diputuskanOleh: uuid('diputuskan_oleh').references(() => users.id, { onDelete: 'restrict' }),
    catatanAdmin: text('catatan_admin'),
    ...auditCols,
  },
  (t) => [index('idx_usulan_buku_pengusul').on(t.pengusulId, t.status)],
)

// ==================== MODUL G — Academia ====================
// Mirror migrasi 006-academia.sql (presensi, nilai, edom, wisuda).
// class_sessions TIDAK di-mirror di schema.ts (migrasi 002) —
// presensi.classSessionId sengaja tanpa .references() ke tabel itu.

export const presensiStatusEnum = pgEnum('presensi_status_enum', ['hadir', 'izin', 'sakit', 'alpa'])
export const wisudaStatusEnum = pgEnum('wisuda_status_enum', ['diajukan', 'diverifikasi', 'disetujui', 'ditolak'])

export const presensi = pgTable(
  'presensi',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    classSessionId: uuid('class_session_id').notNull(),
    mahasiswaId: uuid('mahasiswa_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: presensiStatusEnum('status').notNull().default('hadir'),
    dicatatOleh: uuid('dicatat_oleh')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    catatan: text('catatan'),
    waktuPresensi: timestamp('waktu_presensi', { withTimezone: true }).notNull().defaultNow(),
    ...auditCols,
  },
  (t) => [
    uniqueIndex('uq_presensi_sesi_mahasiswa').on(t.classSessionId, t.mahasiswaId),
    index('idx_presensi_mahasiswa').on(t.mahasiswaId, t.classSessionId),
    index('idx_presensi_sesi').on(t.classSessionId, t.status),
  ],
)

export const nilai = pgTable(
  'nilai',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    mahasiswaId: uuid('mahasiswa_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    mataKuliahId: uuid('mata_kuliah_id')
      .notNull()
      .references(() => mataKuliah.id, { onDelete: 'restrict' }),
    semester: varchar('semester', { length: 20 }).notNull(),
    nilaiHuruf: varchar('nilai_huruf', { length: 2 }).notNull(),
    nilaiAngka: numeric('nilai_angka', { precision: 4, scale: 2 }).notNull(),
    diinputOleh: uuid('diinput_oleh')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    ...auditCols,
  },
  (t) => [
    check('nilai_huruf_chk', sql`${t.nilaiHuruf} IN ('A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'D', 'E')`),
    check('nilai_angka_chk', sql`${t.nilaiAngka} >= 0 AND ${t.nilaiAngka} <= 4`),
    uniqueIndex('uq_nilai_mahasiswa_matkul_semester').on(t.mahasiswaId, t.mataKuliahId, t.semester),
    index('idx_nilai_mahasiswa').on(t.mahasiswaId, t.semester),
    index('idx_nilai_matkul').on(t.mataKuliahId, t.semester),
  ],
)

export const edom = pgTable(
  'edom',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    mahasiswaId: uuid('mahasiswa_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    dosenId: uuid('dosen_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    mataKuliahId: uuid('mata_kuliah_id')
      .notNull()
      .references(() => mataKuliah.id, { onDelete: 'restrict' }),
    semester: varchar('semester', { length: 20 }).notNull(),
    skor1: smallint('skor_1').notNull(),
    skor2: smallint('skor_2').notNull(),
    skor3: smallint('skor_3').notNull(),
    skor4: smallint('skor_4').notNull(),
    skor5: smallint('skor_5').notNull(),
    komentar: text('komentar'),
    ...auditCols,
  },
  (t) => [
    check('edom_skor_chk', sql`${t.skor1} BETWEEN 1 AND 5 AND ${t.skor2} BETWEEN 1 AND 5 AND ${t.skor3} BETWEEN 1 AND 5 AND ${t.skor4} BETWEEN 1 AND 5 AND ${t.skor5} BETWEEN 1 AND 5`),
    uniqueIndex('uq_edom_mahasiswa_dosen_matkul_semester').on(t.mahasiswaId, t.dosenId, t.mataKuliahId, t.semester),
    index('idx_edom_dosen').on(t.dosenId, t.semester),
    index('idx_edom_mahasiswa').on(t.mahasiswaId, t.semester),
  ],
)

export const wisuda = pgTable(
  'wisuda',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    mahasiswaId: uuid('mahasiswa_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    periode: varchar('periode', { length: 20 }).notNull(),
    status: wisudaStatusEnum('status').notNull().default('diajukan'),
    catatan: text('catatan'),
    ...auditCols,
  },
  (t) => [
    uniqueIndex('uq_wisuda_mahasiswa_periode').on(t.mahasiswaId, t.periode),
    index('idx_wisuda_mahasiswa').on(t.mahasiswaId, t.periode),
    index('idx_wisuda_status').on(t.status),
  ],
)

// ==================== MODUL H — Repository ====================
// Mirror migrasi 007-repository.sql (karya_ilmiah).

export const karyaJenisEnum = pgEnum('karya_jenis_enum', ['skripsi', 'tugas_akhir', 'jurnal', 'laporan_pkl', 'laporan', 'tesis'])
export const karyaStatusEnum = pgEnum('karya_status_enum', ['diajukan', 'disetujui', 'ditolak', 'dipublikasikan'])

export const karyaIlmiah = pgTable(
  'karya_ilmiah',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    judul: varchar('judul', { length: 300 }).notNull(),
    penulisId: uuid('penulis_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    pembimbingId: uuid('pembimbing_id').references(() => users.id, { onDelete: 'restrict' }),
    prodi: varchar('prodi', { length: 200 }).notNull(),
    tahun: smallint('tahun').notNull(),
    jenis: karyaJenisEnum('jenis').notNull(),
    abstrak: text('abstrak').notNull(),
    kataKunci: text('kata_kunci'),
    fileKey: varchar('file_key', { length: 500 }),
    fileNama: varchar('file_nama', { length: 255 }),
    status: karyaStatusEnum('status').notNull().default('diajukan'),
    unduhan: integer('unduhan').notNull().default(0),
    ...auditCols,
  },
  (t) => [
    check('karya_tahun_chk', sql`${t.tahun} BETWEEN 2000 AND 2100`),
    check('karya_unduhan_chk', sql`${t.unduhan} >= 0`),
    index('idx_karya_judul').on(t.judul),
    index('idx_karya_prodi_tahun').on(t.prodi, t.tahun),
    index('idx_karya_status').on(t.status),
    index('idx_karya_penulis_status').on(t.penulisId, t.status),
  ],
)

// ==================== MODUL I — E-Learning ====================
// Mirror migrasi 008-elearning.sql (kursus, materi_kursus, kuis, soal_kuis,
// percobaan_kuis, lab, pengumpulan_lab).

export const kursusStatusEnum = pgEnum('kursus_status_enum', ['aktif', 'arsip'])
export const materiTipeEnum = pgEnum('materi_tipe_enum', ['teks', 'tautan', 'file', 'video'])
export const kuisStatusEnum = pgEnum('kuis_status_enum', ['draft', 'dibuka', 'ditutup'])
export const percobaanStatusEnum = pgEnum('percobaan_status_enum', ['berlangsung', 'selesai'])
export const pengumpulanStatusEnum = pgEnum('pengumpulan_status_enum', ['dikumpulkan', 'dinilai'])

export const kursus = pgTable(
  'kursus',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    mataKuliahId: uuid('mata_kuliah_id')
      .notNull()
      .references(() => mataKuliah.id, { onDelete: 'restrict' }),
    judul: varchar('judul', { length: 300 }).notNull(),
    deskripsi: text('deskripsi'),
    dosenId: uuid('dosen_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: kursusStatusEnum('status').notNull().default('aktif'),
    ...auditCols,
  },
  (t) => [index('idx_kursus_dosen').on(t.dosenId, t.status)],
)

export const materiKursus = pgTable(
  'materi_kursus',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    kursusId: uuid('kursus_id')
      .notNull()
      .references(() => kursus.id, { onDelete: 'restrict' }),
    judul: varchar('judul', { length: 300 }).notNull(),
    tipe: materiTipeEnum('tipe').notNull(),
    isi: text('isi').notNull(),
    urutan: integer('urutan').notNull().default(0),
    ...auditCols,
  },
  (t) => [index('idx_materi_kursus').on(t.kursusId, t.urutan)],
)

export const kuis = pgTable(
  'kuis',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    kursusId: uuid('kursus_id')
      .notNull()
      .references(() => kursus.id, { onDelete: 'restrict' }),
    judul: varchar('judul', { length: 300 }).notNull(),
    deskripsi: text('deskripsi'),
    durasiMenit: integer('durasi_menit'),
    dibukaAt: timestamp('dibuka_at', { withTimezone: true }),
    ditutupAt: timestamp('ditutup_at', { withTimezone: true }),
    status: kuisStatusEnum('status').notNull().default('draft'),
    ...auditCols,
  },
  (t) => [index('idx_kuis_kursus').on(t.kursusId, t.status)],
)

export const soalKuis = pgTable(
  'soal_kuis',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    kuisId: uuid('kuis_id')
      .notNull()
      .references(() => kuis.id, { onDelete: 'restrict' }),
    pertanyaan: text('pertanyaan').notNull(),
    opsiA: text('opsi_a').notNull(),
    opsiB: text('opsi_b').notNull(),
    opsiC: text('opsi_c').notNull(),
    opsiD: text('opsi_d').notNull(),
    kunci: varchar('kunci', { length: 1 }).notNull(),
    bobot: integer('bobot').notNull().default(1),
    urutan: integer('urutan').notNull().default(0),
    ...auditCols,
  },
  (t) => [
    check('soal_kunci_chk', sql`${t.kunci} IN ('A', 'B', 'C', 'D')`),
    check('soal_bobot_chk', sql`${t.bobot} > 0`),
    index('idx_soal_kuis').on(t.kuisId, t.urutan),
  ],
)

export const percobaanKuis = pgTable(
  'percobaan_kuis',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    kuisId: uuid('kuis_id')
      .notNull()
      .references(() => kuis.id, { onDelete: 'restrict' }),
    mahasiswaId: uuid('mahasiswa_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    jawaban: jsonb('jawaban').notNull().default({}),
    nilai: numeric('nilai', { precision: 5, scale: 2 }),
    status: percobaanStatusEnum('status').notNull().default('berlangsung'),
    dimulaiAt: timestamp('dimulai_at', { withTimezone: true }).notNull().defaultNow(),
    selesaiAt: timestamp('selesai_at', { withTimezone: true }),
    ...auditCols,
  },
  (t) => [
    uniqueIndex('uq_percobaan_kuis_mahasiswa').on(t.kuisId, t.mahasiswaId),
    index('idx_percobaan_mahasiswa').on(t.mahasiswaId),
  ],
)

export const lab = pgTable(
  'lab',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    kursusId: uuid('kursus_id')
      .notNull()
      .references(() => kursus.id, { onDelete: 'restrict' }),
    judul: varchar('judul', { length: 300 }).notNull(),
    deskripsi: text('deskripsi'),
    bahasa: varchar('bahasa', { length: 50 }).notNull(),
    deadline: timestamp('deadline', { withTimezone: true }),
    ...auditCols,
  },
  (t) => [index('idx_lab_kursus').on(t.kursusId)],
)

export const pengumpulanLab = pgTable(
  'pengumpulan_lab',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    labId: uuid('lab_id')
      .notNull()
      .references(() => lab.id, { onDelete: 'restrict' }),
    mahasiswaId: uuid('mahasiswa_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    kode: text('kode').notNull(),
    status: pengumpulanStatusEnum('status').notNull().default('dikumpulkan'),
    nilai: numeric('nilai', { precision: 5, scale: 2 }),
    komentarDosen: text('komentar_dosen'),
    dinilaiOleh: uuid('dinilai_oleh').references(() => users.id, { onDelete: 'restrict' }),
    ...auditCols,
  },
  (t) => [
    check('pengumpulan_nilai_chk', sql`${t.nilai} IS NULL OR (${t.nilai} >= 0 AND ${t.nilai} <= 100)`),
    uniqueIndex('uq_pengumpulan_lab_mahasiswa').on(t.labId, t.mahasiswaId),
    index('idx_pengumpulan_lab').on(t.labId, t.status),
    index('idx_pengumpulan_mahasiswa').on(t.mahasiswaId),
  ],
)

// ==================== WIRING FASE 1 — Modul baru ====================
// Mirror migrasi 009 (api_keys), 010 (surat_keterangan), 011 (beasiswa +
// pengajuan_beasiswa), 012 (dokumen). Pola sama seperti modul lain:
// ...auditCols, index, check.

// --- Kunci API per-user (migrasi 009) ---------------------------------------
export const apiKeys = pgTable(
  'api_keys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    nama: varchar('nama', { length: 100 }).notNull(),
    keyPrefix: varchar('key_prefix', { length: 20 }).notNull(),
    keyHash: text('key_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    ...auditCols,
  },
  (t) => [
    check('api_keys_nama_chk', sql`char_length(${t.nama}) >= 1`),
    check('api_keys_key_prefix_chk', sql`starts_with(${t.keyPrefix}, 'spnj_')`),
    index('idx_api_keys_user').on(t.userId, t.createdAt),
    index('idx_api_keys_user_active').on(t.userId).where(sql`revoked_at IS NULL`),
  ],
)

// --- Modul B7 — Surat Keterangan (migrasi 010) ------------------------------
export const suratJenisEnum = pgEnum('surat_jenis_enum', ['aktif', 'beasiswa', 'visa', 'lainnya'])
export const suratStatusEnum = pgEnum('surat_status_enum', ['diajukan', 'diproses', 'selesai', 'ditolak'])

export const suratKeterangan = pgTable(
  'surat_keterangan',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    pemohonId: uuid('pemohon_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    jenis: suratJenisEnum('jenis').notNull(),
    keperluan: text('keperluan').notNull(),
    status: suratStatusEnum('status').notNull().default('diajukan'),
    diputuskanOleh: uuid('diputuskan_oleh').references(() => users.id, { onDelete: 'restrict' }),
    catatanAdmin: text('catatan_admin'),
    ...auditCols,
  },
  (t) => [
    index('idx_surat_pemohon').on(t.pemohonId, t.createdAt),
    index('idx_surat_status').on(t.status, t.createdAt),
  ],
)

// --- Modul C2 — Beasiswa (migrasi 011) --------------------------------------
export const pengajuanBeasiswaStatusEnum = pgEnum('pengajuan_beasiswa_status_enum', [
  'diajukan',
  'lolos_berkas',
  'diterima',
  'ditolak',
])

export const beasiswa = pgTable(
  'beasiswa',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    nama: varchar('nama', { length: 200 }).notNull(),
    pemberi: varchar('pemberi', { length: 200 }).notNull(),
    jenis: varchar('jenis', { length: 50 }).notNull(),
    kuota: integer('kuota').notNull().default(0),
    deadline: date('deadline'),
    deskripsi: text('deskripsi'),
    dibuka: boolean('dibuka').notNull().default(true),
    ...auditCols,
  },
  (t) => [
    check('beasiswa_kuota_chk', sql`${t.kuota} >= 0`),
    index('idx_beasiswa_nama').on(t.nama),
    index('idx_beasiswa_dibuka').on(t.dibuka),
  ],
)

export const pengajuanBeasiswa = pgTable(
  'pengajuan_beasiswa',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    beasiswaId: uuid('beasiswa_id')
      .notNull()
      .references(() => beasiswa.id, { onDelete: 'restrict' }),
    pemohonId: uuid('pemohon_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: pengajuanBeasiswaStatusEnum('status').notNull().default('diajukan'),
    catatanAdmin: text('catatan_admin'),
    ...auditCols,
  },
  (t) => [
    uniqueIndex('uq_pengajuan_beasiswa').on(t.beasiswaId, t.pemohonId),
    index('idx_pengajuan_beasiswa_pemohon').on(t.pemohonId, t.status),
    index('idx_pengajuan_beasiswa_beasiswa').on(t.beasiswaId, t.status),
  ],
)

// --- Modul Dokumen — G9/G14/G21/G22 (migrasi 012) ---------------------------
export const dokumenKategoriEnum = pgEnum('dokumen_kategori_enum', [
  'peraturan',
  'sop_mutu',
  'arsip',
  'ketetapan_senat',
  'lainnya',
])

export const dokumen = pgTable(
  'dokumen',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    judul: varchar('judul', { length: 300 }).notNull(),
    kategori: dokumenKategoriEnum('kategori').notNull(),
    unit: varchar('unit', { length: 100 }).notNull(),
    deskripsi: text('deskripsi').notNull(),
    tautan: text('tautan'),
    nomorDokumen: varchar('nomor_dokumen', { length: 100 }),
    tahun: smallint('tahun'),
    ...auditCols,
  },
  (t) => [
    check('dokumen_tahun_chk', sql`${t.tahun} IS NULL OR (${t.tahun} >= 2000 AND ${t.tahun} <= 2100)`),
    index('idx_dokumen_judul').on(t.judul),
    index('idx_dokumen_kategori').on(t.kategori),
    index('idx_dokumen_unit').on(t.unit),
    index('idx_dokumen_tahun').on(t.tahun),
  ],
)

// --- Log akses API (migrasi 013) --------------------------------------------
// Mirror db/migrations/013-api-access-logs.sql. Append-only (trigger blokir
// UPDATE di SQL); TIDAK ADA FK ke users/api_keys (sengaja — baris log harus
// tetap bermakna walau user/key-nya dihapus, dan flush batched tidak boleh
// gagal gara-gara FK). TIDAK ADA secret di tabel ini: hanya key_prefix +
// key_id. active_role memakai roleEnum kanonik; auth_method CHECK
// ('cookie' | 'bearer' | 'none') hidup di SQL (bukan enum Drizzle).
export const apiAccessLogs = pgTable(
  'api_access_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    requestId: text('request_id').notNull(),
    userId: uuid('user_id'),
    activeRole: roleEnum('active_role'),
    authMethod: varchar('auth_method', { length: 10 }).notNull(),
    keyId: uuid('key_id'),
    keyPrefix: varchar('key_prefix', { length: 20 }),
    method: varchar('method', { length: 10 }).notNull(),
    path: text('path').notNull(),
    status: smallint('status').notNull(),
    ip: inet('ip'),
    userAgent: text('user_agent'),
    durationMs: integer('duration_ms').notNull().default(0),
  },
  (t) => [
    check('api_access_logs_auth_method_chk', sql`${t.authMethod} IN ('cookie', 'bearer', 'none')`),
    check('api_access_logs_status_chk', sql`${t.status} BETWEEN 100 AND 599`),
    check('api_access_logs_duration_chk', sql`${t.durationMs} >= 0`),
    index('idx_api_access_logs_created').on(t.createdAt),
    index('idx_api_access_logs_key_prefix').on(t.keyPrefix, t.createdAt),
    index('idx_api_access_logs_user').on(t.userId, t.createdAt),
    index('idx_api_access_logs_status').on(t.status, t.createdAt),
  ],
)
