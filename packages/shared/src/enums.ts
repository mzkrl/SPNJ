// SuperPNJ — packages/shared/src/enums.ts
// SATU-SATUNYA sumber enum yang dipakai dua sisi (backend + frontend).
// Mirror 1:1 database-schema-lengkap.md §1 (26 CREATE TYPE) + database-schema.sql.
// Menambah nilai enum = keputusan Lead + migrasi tersendiri
// (ALTER TYPE … ADD VALUE tidak bisa di dalam blok transaksi, nilainya tidak bisa dihapus).
//
// KONFLIK YANG DIPERBAIKI di file ini (jangan dikembalikan tanpa keputusan Lead):
// - LAPORAN_STATUS lama ['baru','diproses','selesai','ditolak'] SALAH.
//   Kanonik DB §1 / OpenAPI §2.5: ['diajukan','diverifikasi','ditindaklanjuti','selesai','ditolak'].
// - EVENT_STATUS lama ['draft','published','berlangsung','selesai','batal'] SALAH.
//   Kanonik DB §1 / OpenAPI §2.6: ['draft','publikasi','berlangsung','selesai','dibatalkan'].
//   ('published' tidak muncul di dokumen mana pun; OpenAPI §1.5 memakai ?status=publikasi.)
// - Nama peran di brief tugas (admin_akademik, petugas_fasilitas, admin_org) TIDAK
//   dipakai — kanonik DB §1 adalah admin_jurusan, pengelola_fasilitas,
//   pengurus_ormawa, panitia_event. Lihat laporan ke koordinator.
// - RESERVATION_STATUS BUKAN dari DB §1 — sumbernya migrasi 002
//   (room_reservations, D-5): CHECK (status IN ('menunggu','disetujui','batal')).
// - class_sessions.status di migrasi 002 menambah 'batal' di samping JADWAL_STATUS
//   DB §1 ('aktif','diganti','diliburkan') — TIDAK dimasukkan ke JADWAL_STATUS di sini;
//   butuh keputusan Lead bila mau disatukan (lihat laporan).

// --- Core: role_enum -------------------------------------------------------
export const ROLES = [
  'mahasiswa',
  'dosen',
  'admin_jurusan',
  'pengelola_fasilitas',
  'pengurus_ormawa',
  'panitia_event',
  'super_admin',
] as const
export type Role = (typeof ROLES)[number]

// --- Core: hari_enum / pekan_enum ------------------------------------------
export const HARI = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const
export type Hari = (typeof HARI)[number]

export const PEKAN = ['setiap_minggu', 'ganjil', 'genap'] as const
export type Pekan = (typeof PEKAN)[number]

// --- Modul A — Akademik ----------------------------------------------------
export const JADWAL_STATUS = ['aktif', 'diganti', 'diliburkan'] as const
export type JadwalStatus = (typeof JADWAL_STATUS)[number]

export const TUGAS_STATUS = ['belum', 'selesai', 'terlambat'] as const
export type TugasStatus = (typeof TUGAS_STATUS)[number]

export const KRS_STATUS = ['aktif', 'selesai', 'batal'] as const
export type KrsStatus = (typeof KRS_STATUS)[number]

export const PENGUMUMAN_SASARAN = ['kampus', 'jurusan', 'kelas', 'organisasi', 'fasilitas', 'event'] as const
export type PengumumanSasaran = (typeof PENGUMUMAN_SASARAN)[number]

export const PENGUMUMAN_PRIORITAS = ['biasa', 'penting'] as const
export type PengumumanPrioritas = (typeof PENGUMUMAN_PRIORITAS)[number]

// --- Modul B — Fasilitas ---------------------------------------------------
export const FASILITAS_JENIS = ['lab', 'ruang_kelas', 'aula', 'perangkat'] as const
export type FasilitasJenis = (typeof FASILITAS_JENIS)[number]

export const FASILITAS_STATUS = ['tersedia', 'maintenance', 'nonaktif'] as const
export type FasilitasStatus = (typeof FASILITAS_STATUS)[number]

export const MAINTENANCE_STATUS = ['aktif', 'batal'] as const
export type MaintenanceStatus = (typeof MAINTENANCE_STATUS)[number]

export const PEMINJAMAN_STATUS = ['menunggu', 'disetujui', 'ditolak', 'dipakai', 'selesai', 'batal'] as const
export type PeminjamanStatus = (typeof PEMINJAMAN_STATUS)[number]

// D-5 / migrasi 002 (BUKAN DB §1): status baris room_reservations.
export const RESERVATION_STATUS = ['menunggu', 'disetujui', 'batal'] as const
export type ReservationStatus = (typeof RESERVATION_STATUS)[number]

// --- Modul C — Pengaduan ---------------------------------------------------
export const LAPORAN_KATEGORI = ['kerusakan_fasilitas', 'kebersihan', 'pelayanan_administrasi', 'lainnya'] as const
export type LaporanKategori = (typeof LAPORAN_KATEGORI)[number]

export const LAPORAN_STATUS = ['diajukan', 'diverifikasi', 'ditindaklanjuti', 'selesai', 'ditolak'] as const
export type LaporanStatus = (typeof LAPORAN_STATUS)[number]

// --- Modul D — Organisasi --------------------------------------------------
export const ORGANISASI_JENIS = ['MPM', 'BEM', 'HMJ', 'UKM', 'KSM', 'BO', 'SMPK'] as const
export type OrganisasiJenis = (typeof ORGANISASI_JENIS)[number]

export const PROKER_STATUS = ['rencana', 'berjalan', 'selesai', 'dibatalkan'] as const
export type ProkerStatus = (typeof PROKER_STATUS)[number]

export const PROPOSAL_STATUS = ['draft', 'menunggu_pembimbing', 'menunggu_jurusan', 'disetujui', 'ditolak'] as const
export type ProposalStatus = (typeof PROPOSAL_STATUS)[number]

export const TUGAS_PROKER_STATUS = ['belum', 'berjalan', 'selesai'] as const
export type TugasProkerStatus = (typeof TUGAS_PROKER_STATUS)[number]

export const DOKUMENTASI_JENIS = ['foto', 'dokumen', 'lainnya'] as const
export type DokumentasiJenis = (typeof DOKUMENTASI_JENIS)[number]

// --- Modul E — Event -------------------------------------------------------
export const EVENT_STATUS = ['draft', 'publikasi', 'berlangsung', 'selesai', 'dibatalkan'] as const
export type EventStatus = (typeof EVENT_STATUS)[number]

export const REGISTRASI_STATUS = ['terdaftar', 'waiting_list', 'batal', 'hadir'] as const
export type RegistrasiStatus = (typeof REGISTRASI_STATUS)[number]

export const PRESENSI_METODE = ['qr_scan', 'kode_manual_demo'] as const
export type PresensiMetode = (typeof PRESENSI_METODE)[number]

export const QR_TOKEN_STATUS = ['aktif', 'kedaluwarsa', 'dicabut'] as const
export type QrTokenStatus = (typeof QR_TOKEN_STATUS)[number]

// --- Modul F — Perpustakaan ------------------------------------------------
export const BUKU_KATEGORI = [
  'teknik_informatika',
  'teknik_elektro',
  'teknik_mesin',
  'teknik_sipil',
  'akuntansi',
  'administrasi_niaga',
  'teknik_grafika',
  'umum',
] as const
export type BukuKategori = (typeof BUKU_KATEGORI)[number]

export const PEMINJAMAN_BUKU_STATUS = ['dipinjam', 'dikembalikan', 'hilang'] as const
export type PeminjamanBukuStatus = (typeof PEMINJAMAN_BUKU_STATUS)[number]

export const USULAN_BUKU_STATUS = ['diajukan', 'disetujui', 'ditolak'] as const
export type UsulanBukuStatus = (typeof USULAN_BUKU_STATUS)[number]

// --- Modul G — Academia ----------------------------------------------------
export const PRESENSI_STATUS = ['hadir', 'izin', 'sakit', 'alpa'] as const
export type PresensiStatus = (typeof PRESENSI_STATUS)[number]

export const WISUDA_STATUS = ['diajukan', 'diverifikasi', 'disetujui', 'ditolak'] as const
export type WisudaStatus = (typeof WISUDA_STATUS)[number]

// --- Modul H — Repository --------------------------------------------------
export const KARYA_JENIS = ['skripsi', 'tugas_akhir', 'jurnal', 'laporan_pkl', 'laporan', 'tesis'] as const
export type KaryaJenis = (typeof KARYA_JENIS)[number]

export const KARYA_STATUS = ['diajukan', 'disetujui', 'ditolak', 'dipublikasikan'] as const
export type KaryaStatus = (typeof KARYA_STATUS)[number]

// --- Modul I — E-Learning --------------------------------------------------
export const KURSUS_STATUS = ['aktif', 'arsip'] as const
export type KursusStatus = (typeof KURSUS_STATUS)[number]

export const MATERI_TIPE = ['teks', 'tautan', 'file', 'video'] as const
export type MateriTipe = (typeof MATERI_TIPE)[number]

export const KUIS_STATUS = ['draft', 'dibuka', 'ditutup'] as const
export type KuisStatus = (typeof KUIS_STATUS)[number]

export const PERCOBAAN_STATUS = ['berlangsung', 'selesai'] as const
export type PercobaanStatus = (typeof PERCOBAAN_STATUS)[number]

export const PENGUMPULAN_STATUS = ['dikumpulkan', 'dinilai'] as const
export type PengumpulanStatus = (typeof PENGUMPULAN_STATUS)[number]

// --- Core: notifikasi ------------------------------------------------------
export const NOTIFIKASI_TIPE = ['jadwal', 'tugas', 'peminjaman', 'laporan', 'proker', 'event', 'pengumuman', 'sistem'] as const
export type NotifikasiTipe = (typeof NOTIFIKASI_TIPE)[number]

export const NOTIFIKASI_MODUL = ['Core', 'A', 'B', 'C', 'D', 'E'] as const
export type NotifikasiModul = (typeof NOTIFIKASI_MODUL)[number]

export const NOTIFIKASI_KANAL = ['in_app', 'email'] as const
export type NotifikasiKanal = (typeof NOTIFIKASI_KANAL)[number]

// --- Wiring Fase 1 — modul baru (migrasi 009–012) ---------------------------
// Kunci API tidak punya enum (key_hash/key_prefix bebas).
// Surat B7 (migrasi 010).
export const SURAT_JENIS = ['aktif', 'beasiswa', 'visa', 'lainnya'] as const
export type SuratJenis = (typeof SURAT_JENIS)[number]

export const SURAT_STATUS = ['diajukan', 'diproses', 'selesai', 'ditolak'] as const
export type SuratStatus = (typeof SURAT_STATUS)[number]

// Beasiswa C2 (migrasi 011).
export const PENGAJUAN_BEASISWA_STATUS = ['diajukan', 'lolos_berkas', 'diterima', 'ditolak'] as const
export type PengajuanBeasiswaStatus = (typeof PENGAJUAN_BEASISWA_STATUS)[number]

// Dokumen G9/G14/G21/G22 (migrasi 012).
export const DOKUMEN_KATEGORI = ['peraturan', 'sop_mutu', 'arsip', 'ketetapan_senat', 'lainnya'] as const
export type DokumenKategori = (typeof DOKUMEN_KATEGORI)[number]
