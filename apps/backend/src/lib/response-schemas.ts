// SuperPNJ — Skema respons OpenAPI (Tugas F2, 26 Nov 2026).
//
// Satu sumber skema `response` untuk SEMUA route HTTP, supaya
// `GET /openapi/json` membawa schema respons 200/201 per operasi
// (codegen tidak lagi buta tipe). Dipakai route sebagai:
//   .get('/path', { ..., response: { 200: DataEnvelope(JadwalPola) } }, handler)
//   .post('/path', { ..., response: { 201: DataEnvelope(JadwalDibuat) } }, handler)
//
// ATURAN KEAMANAN (dibuktikan probe Elysia 2.0.0-rc.4, 26 Nov 2026):
// - Validasi respons AKTIF dan ketat: field yang hilang dari skema akan
//   DIHAPUS dari respons HTTP (bukan error) — jadi skema WAJIB memuat
//   SEMUA field yang handler kembalikan, kalau tidak frontend/test yang
//   membaca field itu akan rusak. Field yang salah tipe / null padahal
//   skema bilang string / Date padahal skema bilang string -> 500.
// - Karena itu skema di sini disalin PERSIS dari interface service +
//   mapper snake_case (toSnake*) + handler routes — bukan karangan.
// - Nullable di TS (`X | null`) -> t.Union([..., t.Null()]) di sini.
// - Nilai Date mentah dari postgres.js (created_at baris audit_log) ->
//   t.Date() (bukan t.String() — Date mentah GAGAL t.String() -> 500).
// - `Response` mentah (stream file / CSV / PDF) TIDAK divalidasi Elysia —
//   aman mendeklarasikan skema JSON default-nya (lampiran memakai t.File()).
// - Envelope sukses: { data } / { data, meta } (OpenAPI §1.4); pengecualian
//   yang didokumentasi: auth login/logout/switch-role (flat, tanpa `data`).

import { t, type AnySchema } from 'elysia'

// ---------------------------------------------------------------------------
// Enum bersama (mirror packages/shared/src/enums.ts — JANGAN ubah nilai)
// ---------------------------------------------------------------------------

export const RoleEnum = t.Union([
  t.Literal('mahasiswa'),
  t.Literal('dosen'),
  t.Literal('admin_jurusan'),
  t.Literal('pengelola_fasilitas'),
  t.Literal('pengurus_ormawa'),
  t.Literal('panitia_event'),
  t.Literal('super_admin'),
])

const HariEnum = t.Union([
  t.Literal('Senin'),
  t.Literal('Selasa'),
  t.Literal('Rabu'),
  t.Literal('Kamis'),
  t.Literal('Jumat'),
  t.Literal('Sabtu'),
])

const PekanEnum = t.Union([
  t.Literal('setiap_minggu'),
  t.Literal('ganjil'),
  t.Literal('genap'),
])

const JadwalStatusEnum = t.Union([
  t.Literal('aktif'),
  t.Literal('diganti'),
  t.Literal('diliburkan'),
])

const TugasStatusEnum = t.Union([
  t.Literal('belum'),
  t.Literal('selesai'),
  t.Literal('terlambat'),
])

const SasaranEnum = t.Union([
  t.Literal('kampus'),
  t.Literal('jurusan'),
  t.Literal('kelas'),
  t.Literal('organisasi'),
  t.Literal('fasilitas'),
  t.Literal('event'),
])

const PrioritasEnum = t.Union([t.Literal('biasa'), t.Literal('penting')])

const FasilitasJenisEnum = t.Union([
  t.Literal('lab'),
  t.Literal('ruang_kelas'),
  t.Literal('aula'),
  t.Literal('perangkat'),
])

const FasilitasStatusEnum = t.Union([
  t.Literal('tersedia'),
  t.Literal('maintenance'),
  t.Literal('nonaktif'),
])

const PeminjamanStatusEnum = t.Union([
  t.Literal('menunggu'),
  t.Literal('disetujui'),
  t.Literal('ditolak'),
  t.Literal('dipakai'),
  t.Literal('selesai'),
  t.Literal('batal'),
])

const BukuKategoriEnum = t.Union([
  t.Literal('teknik_informatika'),
  t.Literal('teknik_elektro'),
  t.Literal('teknik_mesin'),
  t.Literal('teknik_sipil'),
  t.Literal('akuntansi'),
  t.Literal('administrasi_niaga'),
  t.Literal('teknik_grafika'),
  t.Literal('umum'),
])

const PeminjamanBukuStatusEnum = t.Union([
  t.Literal('dipinjam'),
  t.Literal('dikembalikan'),
  t.Literal('hilang'),
])

const UsulanBukuStatusEnum = t.Union([t.Literal('diajukan'), t.Literal('disetujui'), t.Literal('ditolak')])

const LaporanKategoriEnum = t.Union([
  t.Literal('kerusakan_fasilitas'),
  t.Literal('kebersihan'),
  t.Literal('pelayanan_administrasi'),
  t.Literal('lainnya'),
])

const LaporanStatusEnum = t.Union([
  t.Literal('diajukan'),
  t.Literal('diverifikasi'),
  t.Literal('ditindaklanjuti'),
  t.Literal('selesai'),
  t.Literal('ditolak'),
])

const OrganisasiJenisEnum = t.Union([
  t.Literal('MPM'),
  t.Literal('BEM'),
  t.Literal('HMJ'),
  t.Literal('UKM'),
  t.Literal('KSM'),
  t.Literal('BO'),
  t.Literal('SMPK'),
])

const ProkerStatusEnum = t.Union([
  t.Literal('rencana'),
  t.Literal('berjalan'),
  t.Literal('selesai'),
  t.Literal('dibatalkan'),
])

const ProposalStatusEnum = t.Union([
  t.Literal('draft'),
  t.Literal('menunggu_pembimbing'),
  t.Literal('menunggu_jurusan'),
  t.Literal('disetujui'),
  t.Literal('ditolak'),
])

const ProposalPenanggungEnum = t.Union([
  t.Literal('pembimbing'),
  t.Literal('jurusan'),
  t.Literal('wadirt_iii'),
])

const TugasProkerStatusEnum = t.Union([
  t.Literal('belum'),
  t.Literal('berjalan'),
  t.Literal('selesai'),
])

const DokumentasiJenisEnum = t.Union([
  t.Literal('foto'),
  t.Literal('dokumen'),
  t.Literal('lainnya'),
])

const EventStatusEnum = t.Union([
  t.Literal('draft'),
  t.Literal('publikasi'),
  t.Literal('berlangsung'),
  t.Literal('selesai'),
  t.Literal('dibatalkan'),
])

const RegistrasiStatusEnum = t.Union([
  t.Literal('terdaftar'),
  t.Literal('waiting_list'),
  t.Literal('batal'),
  t.Literal('hadir'),
])

const PresensiMetodeEnum = t.Union([
  t.Literal('qr_scan'),
  t.Literal('kode_manual_demo'),
])

const QrTokenStatusEnum = t.Union([
  t.Literal('aktif'),
  t.Literal('kedaluwarsa'),
  t.Literal('dicabut'),
])

const NotifikasiTipeEnum = t.Union([
  t.Literal('jadwal'),
  t.Literal('tugas'),
  t.Literal('peminjaman'),
  t.Literal('laporan'),
  t.Literal('proker'),
  t.Literal('event'),
  t.Literal('pengumuman'),
  t.Literal('sistem'),
])

// ---------------------------------------------------------------------------
// Envelope
// ---------------------------------------------------------------------------

/** Meta paginasi OpenAPI §1.5: { page, per_page, total, total_pages }. */
export const PageMeta = t.Object({
  page: t.Integer(),
  per_page: t.Integer(),
  total: t.Integer(),
  total_pages: t.Integer(),
})

/** Amplop sukses tunggal: { data }. */
export const DataEnvelope = (data: AnySchema) => t.Object({ data })

/** Amplop sukses daftar: { data: [...], meta: PageMeta }. */
export const PagedEnvelope = (item: AnySchema) =>
  t.Object({ data: t.Array(item), meta: PageMeta })

/** Peran yang dimiliki (core/auth/types.ts OwnedRole). */
export const OwnedRole = t.Object({
  role: RoleEnum,
  konteksType: t.Union([t.String(), t.Null()]),
  konteksId: t.Union([t.String(), t.Null()]),
})

/**
 * Bentuk error OpenAPI §1.4 untuk status error yang dikembalikan LANGSUNG
 * handler via `status(4xx, ...)` (bukan lewat throw/onError — yang itu
 * lolos validasi respons). `request_id` opsional: guard menyertakannya,
 * handler status() tertentu tidak. Dideklarasikan supaya `status(404, ...)`
 * di handler lolos typecheck Elysia (tanpa ini TS2345) — runtime sendiri
 * sudah melewatkan status tak terdeklarasi tanpa validasi (probe 26 Nov).
 */
export const ErrorResponse = t.Object({
  error: t.Object({ code: t.String(), message: t.String() }),
  request_id: t.Optional(t.String()),
})

// ---------------------------------------------------------------------------
// Telemetri — POST /api/v1/telemetry/client-error (Fase 2, putaran 3)
// ---------------------------------------------------------------------------

/**
 * Body laporan error frontend (§2.1.5). Semua field opsional DI SKEMA —
 * validasi "message wajib" tetap di handler (parseClientErrorPayload ->
 * 422 bila message kosong/absen), supaya 422 tetap terjangkau dan
 * terdokumentasi; skema di sini hanya membatasi ukuran + tipe.
 * maxLength = batas yang ditegakkan Elysia (400 bila lewat): message 500,
 * stack 4000, route 200, url 500, user_agent 300. Handler tetap memotong
 * defensif (parseClientErrorPayload) untuk pemakaian di luar route ini.
 */
export const ClientErrorBody = t.Object({
  request_id: t.Optional(t.String({ maxLength: 100 })),
  route: t.Optional(
    t.String({ maxLength: 200, description: 'Route frontend tempat error terjadi' }),
  ),
  message: t.Optional(
    t.String({
      maxLength: 500,
      description: 'Pesan error — wajib diisi (kosong/absen -> 422 VALIDATION_ERROR)',
    }),
  ),
  stack: t.Optional(t.String({ maxLength: 4000 })),
  user_agent: t.Optional(t.String({ maxLength: 300 })),
  url: t.Optional(
    t.String({ maxLength: 500, description: 'URL halaman — query string dibuang sebelum di-log' }),
  ),
})

/** Respons sukses laporan error frontend: 202 + request_id (top-level). */
export const ClientErrorAccepted = t.Object({
  ok: t.Literal(true),
  request_id: t.String(),
})

const NullableString = t.Union([t.String(), t.Null()])
const NullableInteger = t.Union([t.Integer(), t.Null()])

// ---------------------------------------------------------------------------
// Modul A — Akademik (snake_case keluar, mapper toSnake* di service.ts)
// ---------------------------------------------------------------------------

/** A01 — satu baris pola jadwal (BUKAN objek JadwalMingguan). */
export const JadwalPola = t.Object({
  id: t.String(),
  kelas_id: t.String(),
  mata_kuliah_id: t.String(),
  mata_kuliah_kode: t.String(),
  mata_kuliah_nama: t.String(),
  sks: t.Integer(),
  dosen_id: t.String(),
  dosen_nama: t.String(),
  ruangan_id: t.String(),
  hari: HariEnum,
  jam_mulai: t.String(),
  jam_selesai: t.String(),
  pekan: PekanEnum,
  status: JadwalStatusEnum,
  alasan: NullableString,
})

/** A02 — jadwal yang baru dibuat (status selalu 'aktif'). */
export const JadwalDibuat = t.Object({
  id: t.String(),
  kelas_id: t.String(),
  mata_kuliah_id: t.String(),
  dosen_id: t.String(),
  ruangan_id: t.String(),
  hari: HariEnum,
  jam_mulai: t.String(),
  jam_selesai: t.String(),
  pekan: PekanEnum,
  status: t.Literal('aktif'),
  tanggal_pertemuan: t.Array(t.String()),
})

/** A03 — hasil ubah jadwal (satu pertemuan / pola + mendatang). */
export const JadwalDiubah = t.Object({
  id: t.String(),
  kelas_id: t.String(),
  scope: t.Union([
    t.Literal('satu_pertemuan'),
    t.Literal('pola_dan_pertemuan_mendatang'),
  ]),
  tanggal: NullableString,
  status: JadwalStatusEnum,
  jam_mulai: t.String(),
  jam_selesai: t.String(),
  ruangan_id: t.String(),
  pertemuan_diubah: t.Integer(),
})

export const MataKuliah = t.Object({
  id: t.String(),
  kode: t.String(),
  nama: t.String(),
  sks: t.Integer(),
  semester: t.Integer(),
  prodi: t.String(),
})

/** A05 — tugas + status terhitung sistem (terlambat dari deadline). */
export const Tugas = t.Object({
  id: t.String(),
  mata_kuliah_id: t.String(),
  mata_kuliah_kode: t.String(),
  mata_kuliah_nama: t.String(),
  kelas_id: t.String(),
  kelas_nama: t.String(),
  judul: t.String(),
  deskripsi: NullableString,
  deadline: t.String(),
  dibuat_oleh_dosen_id: t.String(),
  tautan_kumpul: NullableString,
  status: TugasStatusEnum,
  status_saya: t.Union([TugasStatusEnum, t.Null()]),
  selesai_at: NullableString,
})

/** A06 — tugas yang baru dibuat (ringkas: tanpa deskripsi/tautan). */
export const TugasDibuat = t.Object({
  id: t.String(),
  mata_kuliah_id: t.String(),
  kelas_id: t.String(),
  judul: t.String(),
  deadline: t.String(),
  jumlah_mahasiswa_sasaran: t.Integer(),
})

/** A07 — tugas yang diubah (ringkas). */
export const TugasDiubah = t.Object({
  id: t.String(),
  mata_kuliah_id: t.String(),
  kelas_id: t.String(),
  judul: t.String(),
  deadline: t.String(),
  deadline_berubah: t.Boolean(),
})

/** A08 — hasil tandai selesai (idempotent). */
export const TugasStatus = t.Object({
  id: t.String(),
  mahasiswa_id: t.String(),
  status: t.Literal('selesai'),
  selesai_at: t.String(),
  sudah_selesai_sebelumnya: t.Boolean(),
})

export const Pengumuman = t.Object({
  id: t.String(),
  judul: t.String(),
  isi: t.String(),
  sasaran_type: SasaranEnum,
  sasaran_id: NullableString,
  prioritas: PrioritasEnum,
  dibuat_oleh: t.String(),
  created_at: t.String(),
})

/** A10 — pengumuman yang baru dibuat (ringkas). */
export const PengumumanDibuat = t.Object({
  id: t.String(),
  judul: t.String(),
  sasaran_type: SasaranEnum,
  sasaran_id: NullableString,
  prioritas: PrioritasEnum,
})

/** A11 — detail kelas (wali_kelas objek apa adanya, mahasiswa + matkul). */
export const KelasDetail = t.Object({
  id: t.String(),
  nama: t.String(),
  prodi: t.String(),
  angkatan: t.Integer(),
  wali_kelas_id: NullableString,
  wali_kelas: t.Union([
    t.Object({ id: t.String(), nama: t.String(), nidn: t.String() }),
    t.Null(),
  ]),
  jumlah_mahasiswa: t.Integer(),
  mahasiswa: t.Array(
    t.Object({ id: t.String(), nama: t.String(), nim: t.String() }),
  ),
  mata_kuliah: t.Array(
    t.Object({
      id: t.String(),
      kode: t.String(),
      nama: t.String(),
      sks: t.Integer(),
    }),
  ),
})

// ---------------------------------------------------------------------------
// Modul B — Fasilitas (DTO di routes.ts)
// ---------------------------------------------------------------------------

export const Fasilitas = t.Object({
  id: t.String(),
  kode: t.String(),
  nama: t.String(),
  jenis: FasilitasJenisEnum,
  gedung: NullableString,
  kapasitas: t.Integer(),
  deskripsi: NullableString,
  foto_url: NullableString,
  status: FasilitasStatusEnum,
})

export const Peminjaman = t.Object({
  id: t.String(),
  fasilitas_id: t.String(),
  fasilitas_nama: NullableString,
  peminjam_id: t.String(),
  tanggal: t.String(),
  jam_mulai: t.String(),
  jam_selesai: t.String(),
  keperluan: t.String(),
  jumlah_orang: t.Integer(),
  status: PeminjamanStatusEnum,
  disetujui_oleh: NullableString,
  catatan_pengelola: NullableString,
  kondisi_kembali: NullableString,
  created_at: t.String(),
})

export const Availability = t.Object({
  fasilitas_id: t.String(),
  tanggal: t.String(),
  slot: t.Array(
    t.Object({
      jam_mulai: t.String(),
      jam_selesai: t.String(),
      status: t.Union([t.Literal('kosong'), t.Literal('terisi')]),
      penyebab: NullableString,
    }),
  ),
})

export const Maintenance = t.Object({
  id: t.String(),
  fasilitas_id: t.String(),
  tanggal: t.String(),
  jam_mulai: t.String(),
  jam_selesai: t.String(),
  alasan: t.String(),
  status: t.Union([t.Literal('aktif'), t.Literal('batal')]),
  dibuat_oleh: t.String(),
  created_at: t.String(),
})

// ---------------------------------------------------------------------------
// Modul C — Pengaduan (tipe di routes.ts)
// ---------------------------------------------------------------------------

export const Laporan = t.Object({
  id: t.String(),
  kategori: LaporanKategoriEnum,
  lokasi: t.String(),
  fasilitas_id: NullableString,
  deskripsi: t.String(),
  foto_url: NullableString,
  status: LaporanStatusEnum,
  petugas_id: NullableString,
  eta: NullableString,
  created_at: t.String(),
  updated_at: t.String(),
})

export const LaporanUpdate = t.Object({
  id: t.String(),
  laporan_id: t.String(),
  penulis_id: t.String(),
  status_baru: LaporanStatusEnum,
  pesan: t.String(),
  lampiran_url: NullableString,
  created_at: t.String(),
})

/** C103 — laporan + riwayat update lengkap. */
export const LaporanDetail = t.Object({
  id: t.String(),
  kategori: LaporanKategoriEnum,
  lokasi: t.String(),
  fasilitas_id: NullableString,
  deskripsi: t.String(),
  foto_url: NullableString,
  status: LaporanStatusEnum,
  petugas_id: NullableString,
  eta: NullableString,
  created_at: t.String(),
  updated_at: t.String(),
  riwayat: t.Array(LaporanUpdate),
})

/** C106 — analitik (rata-rata null bila belum ada laporan selesai). */
export const LaporanAnalytics = t.Object({
  total_laporan: t.Integer(),
  per_status: t.Array(
    t.Object({ status: LaporanStatusEnum, jumlah: t.Integer() }),
  ),
  per_kategori: t.Array(
    t.Object({ kategori: LaporanKategoriEnum, jumlah: t.Integer() }),
  ),
  lokasi_terbanyak: t.Array(
    t.Object({ lokasi: t.String(), jumlah: t.Integer() }),
  ),
  rata_rata_waktu_penyelesaian_jam: t.Union([t.Number(), t.Null()]),
})

// ---------------------------------------------------------------------------
// Modul D — Organisasi (snake_case, service.ts)
// ---------------------------------------------------------------------------

export const OrganizationSummary = t.Object({
  id: t.String(),
  nama: t.String(),
  jenis: OrganisasiJenisEnum,
  jurusan: NullableString,
  deskripsi: NullableString,
  logo_url: NullableString,
  anggota_aktif: t.Integer(),
})

export const AnggotaOrganisasi = t.Object({
  id: t.String(),
  organisasi_id: t.String(),
  mahasiswa_id: t.String(),
  nama: t.String(),
  jabatan: t.String(),
  periode: t.String(),
  status_aktif: t.Boolean(),
})

/** D02 — detail organisasi (alias jumlah_anggota* = anggota_aktif). */
export const OrganizationDetail = t.Object({
  id: t.String(),
  nama: t.String(),
  jenis: OrganisasiJenisEnum,
  jurusan: NullableString,
  deskripsi: NullableString,
  logo_url: NullableString,
  anggota_aktif: t.Integer(),
  jumlah_anggota_aktif: t.Integer(),
  jumlah_anggota: t.Integer(),
  anggota: t.Array(AnggotaOrganisasi),
})

/** D05 — ubah anggota (warning opsional: ketua menonaktifkan diri, dsb.). */
export const AnggotaUpdateResponse = t.Object({
  data: AnggotaOrganisasi,
  warning: t.Optional(t.String()),
})

export const ProkerSummary = t.Object({
  id: t.String(),
  organisasi_id: t.String(),
  organisasi_nama: t.String(),
  organisasi_jenis: OrganisasiJenisEnum,
  organisasi_jurusan: NullableString,
  nama: t.String(),
  deskripsi: NullableString,
  tanggal_mulai: t.String(),
  tanggal_selesai: t.String(),
  status: ProkerStatusEnum,
  penanggung_jawab_id: t.String(),
  penanggung_jawab_nama: NullableString,
  proposal_status: ProposalStatusEnum,
  proposal_tahap_label: t.String(),
  proposal_penanggung_tahap: t.Union([ProposalPenanggungEnum, t.Null()]),
  proposal_catatan: NullableString,
  pembimbing_id: NullableString,
  progres_persen: t.Number(),
  progres: t.Number(),
  total_tugas: t.Integer(),
  tugas_selesai: t.Integer(),
})

export const TugasProker = t.Object({
  id: t.String(),
  proker_id: t.String(),
  judul: t.String(),
  penanggung_jawab_id: t.String(),
  penanggung_jawab_nama: NullableString,
  deadline: t.String(),
  status: TugasProkerStatusEnum,
  selesai_at: NullableString,
})

export const Dokumentasi = t.Object({
  id: t.String(),
  proker_id: t.String(),
  judul: t.String(),
  berkas_url: t.String(),
  jenis: DokumentasiJenisEnum,
  ukuran_bytes: t.Union([t.Integer(), t.Null()]),
  mime_type: NullableString,
  diunggah_oleh: t.String(),
  created_at: t.String(),
})

/** D06 — detail proker (ringkasan + tugas + dokumentasi). */
export const ProkerDetail = t.Object({
  id: t.String(),
  organisasi_id: t.String(),
  organisasi_nama: t.String(),
  organisasi_jenis: OrganisasiJenisEnum,
  organisasi_jurusan: NullableString,
  nama: t.String(),
  deskripsi: NullableString,
  tanggal_mulai: t.String(),
  tanggal_selesai: t.String(),
  status: ProkerStatusEnum,
  penanggung_jawab_id: t.String(),
  penanggung_jawab_nama: NullableString,
  proposal_status: ProposalStatusEnum,
  proposal_tahap_label: t.String(),
  proposal_penanggung_tahap: t.Union([ProposalPenanggungEnum, t.Null()]),
  proposal_catatan: NullableString,
  pembimbing_id: NullableString,
  progres_persen: t.Number(),
  progres: t.Number(),
  total_tugas: t.Integer(),
  tugas_selesai: t.Integer(),
  tugas: t.Array(TugasProker),
  dokumentasi: t.Array(Dokumentasi),
})

// ---------------------------------------------------------------------------
// Modul E — Event (camelCase service -> snake_case toSnake* di routes.ts)
// ---------------------------------------------------------------------------

export const Event = t.Object({
  id: t.String(),
  judul: t.String(),
  deskripsi: NullableString,
  poster_url: NullableString,
  penyelenggara_id: t.String(),
  ruangan_id: NullableString,
  lokasi_teks: NullableString,
  tanggal: t.String(),
  jam_mulai: t.String(),
  jam_selesai: t.String(),
  kuota: t.Integer(),
  status: EventStatusEnum,
  terdaftar: t.Integer(),
  hadir: t.Integer(),
  waiting_list: t.Integer(),
  sisa_kuota: t.Integer(),
  created_at: NullableString,
  updated_at: NullableString,
})

/** E03 — detail event + registrasi saya. */
export const EventDetail = t.Object({
  id: t.String(),
  judul: t.String(),
  deskripsi: NullableString,
  poster_url: NullableString,
  penyelenggara_id: t.String(),
  ruangan_id: NullableString,
  lokasi_teks: NullableString,
  tanggal: t.String(),
  jam_mulai: t.String(),
  jam_selesai: t.String(),
  kuota: t.Integer(),
  status: EventStatusEnum,
  terdaftar: t.Integer(),
  hadir: t.Integer(),
  waiting_list: t.Integer(),
  sisa_kuota: t.Integer(),
  created_at: NullableString,
  updated_at: NullableString,
  registrasi_saya: t.Union([RegistrasiStatusEnum, t.Null()]),
})

export const Registrasi = t.Object({
  id: t.String(),
  event_id: t.String(),
  mahasiswa_id: t.String(),
  nama_peserta: NullableString,
  status: RegistrasiStatusEnum,
  registered_at: NullableString,
  posisi_antrean: t.Union([t.Integer(), t.Null()]),
})

/** E06 — registrasi diratakan + posisi antrean (201). */
export const RegistrasiDibuat = t.Object({
  id: t.String(),
  event_id: t.String(),
  mahasiswa_id: t.String(),
  nama_peserta: NullableString,
  status: RegistrasiStatusEnum,
  registered_at: NullableString,
  posisi_antrean: t.Union([t.Integer(), t.Null()]),
})

/** E07 — batal registrasi diratakan + yang dipromosikan (bila ada). */
export const RegistrasiDibatalkan = t.Object({
  id: t.String(),
  event_id: t.String(),
  mahasiswa_id: t.String(),
  nama_peserta: NullableString,
  status: RegistrasiStatusEnum,
  registered_at: NullableString,
  posisi_antrean: t.Union([t.Integer(), t.Null()]),
  dipromosikan: t.Union([
    t.Object({
      registrasi_id: t.String(),
      mahasiswa_id: t.String(),
      user_id: t.String(),
    }),
    t.Null(),
  ]),
})

export const Presensi = t.Object({
  id: t.String(),
  registrasi_id: t.String(),
  event_id: t.String(),
  mahasiswa_id: t.String(),
  metode: PresensiMetodeEnum,
  waktu_scan: NullableString,
})

export const QrToken = t.Object({
  id: t.String(),
  event_id: t.String(),
  token: t.String(),
  berlaku_dari: NullableString,
  berlaku_sampai: NullableString,
  status: QrTokenStatusEnum,
})

export const Sertifikat = t.Object({
  id: t.String(),
  registrasi_id: t.String(),
  event_id: t.String(),
  kode_verifikasi: t.String(),
  file_url: t.String(),
  nama_peserta: t.String(),
  nama_event: t.String(),
  diterbitkan_at: NullableString,
})

/** E12 — hasil terbitkan sertifikat (alias sertifikat = diterbitkan). */
export const IssueResult = t.Object({
  diterbitkan: t.Array(Sertifikat),
  sertifikat: t.Array(Sertifikat),
  sudah_ada: t.Integer(),
  gagal: t.Array(
    t.Object({ registrasi_id: t.String(), error: t.String() }),
  ),
})

/** E14 — rekap event (JSON; ?format=csv men-stream CSV, tanpa skema). */
export const EventRekap = t.Object({
  event_id: t.String(),
  judul: t.String(),
  kuota: t.Integer(),
  terdaftar: t.Integer(),
  hadir: t.Integer(),
  waiting_list: t.Integer(),
  batal: t.Integer(),
  sisa_kuota: t.Integer(),
  sertifikat_terbit: t.Integer(),
  pendaftar: t.Array(
    t.Object({
      registrasi_id: t.String(),
      nama_peserta: NullableString,
      status: RegistrasiStatusEnum,
      registered_at: NullableString,
    }),
  ),
  sertifikat: t.Array(
    t.Object({
      id: t.String(),
      nama_peserta: t.String(),
      kode_verifikasi: t.String(),
      diterbitkan_at: NullableString,
    }),
  ),
})

/** UC-06 — verifikasi sertifikat publik (tanpa NIM/email). */
export const PublicVerification = t.Object({
  nama_peserta: t.String(),
  nama_event: t.String(),
  valid: t.Literal(true),
  kode_verifikasi: t.String(),
})

// ---------------------------------------------------------------------------
// Core — auth, notifikasi, kalender, kesehatan, audit
// ---------------------------------------------------------------------------

/** C01 — login (FLAT, tanpa amplop `data`; token hanya di cookie). */
export const LoginResponse = t.Object({
  user: t.Object({
    id: t.String(),
    nama: t.String(),
    email: t.String(),
  }),
  role_aktif: RoleEnum,
  roles: t.Array(OwnedRole),
})

/** C02 — logout. */
export const LogoutResponse = t.Object({ ok: t.Literal(true) })

/** C04 — /auth/me (amplop `data`; profil selalu null di MVP). */
export const MeResponse = t.Object({
  data: t.Object({
    id: t.String(),
    nama: t.String(),
    email: t.String(),
    role_aktif: RoleEnum,
    peran_dimiliki: t.Array(RoleEnum),
    profil: t.Null(),
  }),
})

/** C05 — switch-role (flat). */
export const SwitchRoleResponse = t.Object({
  role_aktif: RoleEnum,
  roles: t.Array(OwnedRole),
})

/** C09 — satu notifikasi (dibaca_at/created_at sudah ISO string | null). */
export const NotificationRow = t.Object({
  id: t.String(),
  judul: t.String(),
  isi: t.String(),
  tipe: NotifikasiTipeEnum,
  referensi_modul: NullableString,
  referensi_id: NullableString,
  sudah_dibaca: t.Boolean(),
  dibaca_at: NullableString,
  created_at: NullableString,
})

/** C06 — dashboard (enam widget, masing-masing array baris bebas). */
export const Dashboard = t.Object({
  tanggal: t.String(),
  kuliah_hari_ini: t.Array(t.Record(t.String(), t.Any())),
  tugas_mendesak: t.Array(t.Record(t.String(), t.Any())),
  pengumuman_terbaru: t.Array(t.Record(t.String(), t.Any())),
  pengajuan_saya: t.Array(t.Record(t.String(), t.Any())),
  event_minggu_ini: t.Array(t.Record(t.String(), t.Any())),
  notifikasi_terbaru: t.Array(t.Record(t.String(), t.Any())),
  unread_count: t.Integer(),
})

/** C07 — satu butir kalender terpadu. */
export const CalendarItem = t.Object({
  sumber: t.String(),
  id: t.String(),
  judul: NullableString,
  tanggal: NullableString,
  jam_mulai: NullableString,
  jam_selesai: NullableString,
  fasilitas_id: NullableString,
  fasilitas_nama: NullableString,
  kelas_id: NullableString,
  kelas_nama: NullableString,
  status: NullableString,
  referensi_id: NullableString,
})

/** C07 — respons kalender (meta BUKAN PageMeta: dari/sampai/total). */
export const CalendarResponse = t.Object({
  data: t.Array(CalendarItem),
  meta: t.Object({
    dari: t.String(),
    sampai: t.String(),
    total: t.Integer(),
  }),
})

/** C08 — cek bentrok (pre-check; penentu tetap EXCLUDE). */
export const ConflictsResponse = t.Object({
  data: t.Object({
    bentrok: t.Boolean(),
    penabrak: t.Array(
      t.Object({
        sumber: t.Union([
          t.Literal('peminjaman'),
          t.Literal('event'),
          t.Literal('jadwal'),
        ]),
        label: t.String(),
        jam_mulai: NullableString,
        jam_selesai: NullableString,
      }),
    ),
    alternatives: t.Array(
      t.Object({
        tanggal: t.String(),
        jam_mulai: t.String(),
        jam_selesai: t.String(),
      }),
    ),
  }),
})

/** C12 — pencarian global (enam sumber, masing-masing maks. 5 baris). */
export const SearchResponse = t.Object({
  data: t.Object({
    q: t.String(),
    jadwal: t.Array(t.Record(t.String(), t.Any())),
    tugas: t.Array(t.Record(t.String(), t.Any())),
    pengumuman: t.Array(t.Record(t.String(), t.Any())),
    fasilitas: t.Array(t.Record(t.String(), t.Any())),
    event: t.Array(t.Record(t.String(), t.Any())),
    organisasi: t.Array(t.Record(t.String(), t.Any())),
  }),
})

/** Metrik in-memory (GET /api/v1/admin/metrics, Super Admin saja). */
export const MetricsResponse = t.Object({
  uptime_s: t.Integer(),
  restart_count: t.Integer(),
  rss_mb: t.Integer(),
  rss_limit_mb: t.Integer(),
  disk_free_pct: t.Union([t.Number(), t.Null()]),
  db_pool: t.Object({
    total: t.Integer(),
    idle: t.Integer(),
    waiting: t.Integer(),
    max: t.Integer(),
  }),
  error_rate_5m_pct: t.Number(),
  errors_5m: t.Integer(),
  requests_5m: t.Integer(),
  slowest_routes_p95_ms: t.Array(
    t.Object({
      route: t.String(),
      p50_ms: t.Number(),
      p95_ms: t.Number(),
      count: t.Integer(),
    }),
  ),
  status_counts: t.Record(t.String(), t.Integer()),
  recent_errors: t.Array(
    t.Object({
      ts: t.String(),
      request_id: t.String(),
      method: t.String(),
      route: t.String(),
      status: t.Integer(),
      error_code: t.String(),
      error_name: t.String(),
      msg: t.String(),
    }),
  ),
  // Putaran 7 (LOW #3): kegagalan tulis audit auth, KUMULATIF sejak start.
  audit_write_failed: t.Integer(),
  // Putaran 8 (O-2): kegagalan simpan replay Idempotency-Key, KUMULATIF sejak start.
  idempotency_put_failed: t.Integer(),
})

/** Liveness (tanpa cek DB/MinIO). */
export const HealthResponse = t.Object({
  ok: t.Literal(true),
  uptimeSec: t.Integer(),
})

/** Readiness (200 sehat / 503 ada komponen down). */
export const ReadinessResponse = t.Object({
  ok: t.Boolean(),
  db: t.Union([t.Literal('ok'), t.Literal('down')]),
  minio: t.Union([t.Literal('ok'), t.Literal('down')]),
})

/** /status terproteksi (X-Status-Key; tanpa key -> 404). */
export const StatusResponse = t.Object({
  ok: t.Literal(true),
  uptimeSec: t.Integer(),
  rssMB: t.Integer(),
  heapUsedMB: t.Integer(),
  requestsTotal: t.Integer(),
  errors5xxTotal: t.Integer(),
  lastErrors: t.Array(
    t.Object({
      ts: t.String(),
      path: t.String(),
      code: t.String(),
      message: t.String(),
    }),
  ),
})

/**
 * S02 — baris audit_log apa adanya. `created_at` Date mentah -> t.Date();
 * `sebelum`/`sesudah` JSONB apa saja -> t.Any(); modul/ip/user_agent
 * boleh null.
 */
export const AuditRow = t.Object({
  id: t.String(),
  // aktor_id/entitas_id BOLEH NULL (audit.ts kontrak butir 3: LOGIN_FAILED
  // tanpa aktor + SEED_RESET sistem tetap dicatat) — skema longgar di sini
  // aman: nilai non-null tetap lolos, null tidak meledak jadi 500.
  aktor_id: NullableString,
  aksi: t.String(),
  entitas: t.String(),
  entitas_id: NullableString,
  modul: NullableString,
  sebelum: t.Any(),
  sesudah: t.Any(),
  ip_address: NullableString,
  user_agent: NullableString,
  created_at: t.Date(),
})

// ---------------------------------------------------------------------------
// Modul F — Perpustakaan (DTO di modules/library/routes.ts)
// ---------------------------------------------------------------------------

export const Buku = t.Object({
  id: t.String(),
  isbn: NullableString,
  judul: t.String(),
  penulis: t.String(),
  penerbit: NullableString,
  tahun_terbit: NullableInteger,
  kategori: BukuKategoriEnum,
  jumlah_total: t.Integer(),
  jumlah_tersedia: t.Integer(),
  rak: NullableString,
  deskripsi: NullableString,
  created_at: t.String(),
})

export const PeminjamanBuku = t.Object({
  id: t.String(),
  buku_id: t.String(),
  buku_judul: t.String(),
  peminjam_id: t.String(),
  peminjam_nama: t.String(),
  tanggal_pinjam: t.String(),
  tanggal_jatuh_tempo: t.String(),
  tanggal_kembali: NullableString,
  status: PeminjamanBukuStatusEnum,
  terlambat: t.Boolean(),
  created_at: t.String(),
})

export const UsulanBuku = t.Object({
  id: t.String(),
  pengusul_id: t.String(),
  pengusul_nama: t.String(),
  judul: t.String(),
  penulis: t.String(),
  alasan: NullableString,
  status: UsulanBukuStatusEnum,
  diputuskan_oleh: NullableString,
  catatan_admin: NullableString,
  created_at: t.String(),
})
