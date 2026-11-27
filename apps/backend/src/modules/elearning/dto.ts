// SuperPNJ — Modul I E-Learning — skema respons OpenAPI LOKAL.
// DTO ini TIDAK masuk lib/response-schemas.ts (file shared — modul ini
// membawa skemanya sendiri supaya wiring tidak menyentuh file bersama).
// Disalin PERSIS dari interface DTO di routes.ts — validasi respons Elysia
// AKTIF dan ketat: field yang hilang dari skema DIHAPUS dari respons HTTP,
// jadi skema WAJIB memuat SEMUA field yang handler kembalikan.
// - Soal kuis: `kunci` NULL untuk mahasiswa (kunci tidak dibocorkan);
//   dosen/admin melihat kunci asli.
// - `nilai` NUMERIC(5,2) di DB dibaca postgres.js sebagai string — service
//   mengonversinya ke number|null sebelum DTO (lihat service.ts iso/num).

import { t, type AnySchema } from 'elysia'

export const KursusStatusEnum = t.Union([t.Literal('aktif'), t.Literal('arsip')])

export const MateriTipeEnum = t.Union([
  t.Literal('teks'),
  t.Literal('tautan'),
  t.Literal('file'),
  t.Literal('video'),
])

export const KuisStatusEnum = t.Union([t.Literal('draft'), t.Literal('dibuka'), t.Literal('ditutup')])

export const PercobaanStatusEnum = t.Union([t.Literal('berlangsung'), t.Literal('selesai')])

export const PengumpulanStatusEnum = t.Union([t.Literal('dikumpulkan'), t.Literal('dinilai')])

const NullableString = t.Union([t.String(), t.Null()])
const NullableNumber = t.Union([t.Number(), t.Null()])
const NullableInteger = t.Union([t.Integer(), t.Null()])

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

export const Kursus = t.Object({
  id: t.String(),
  mata_kuliah_id: t.String(),
  mata_kuliah_kode: t.String(),
  mata_kuliah_nama: t.String(),
  judul: t.String(),
  deskripsi: NullableString,
  dosen_id: t.String(),
  dosen_nama: t.String(),
  status: KursusStatusEnum,
  created_at: t.String(),
  updated_at: t.String(),
})

export const MateriKursus = t.Object({
  id: t.String(),
  kursus_id: t.String(),
  judul: t.String(),
  tipe: MateriTipeEnum,
  isi: t.String(),
  urutan: t.Integer(),
  created_at: t.String(),
  updated_at: t.String(),
})

/** Kuis versi ringkas (daftar di dalam detail kursus). */
export const KuisRingkas = t.Object({
  id: t.String(),
  kursus_id: t.String(),
  judul: t.String(),
  deskripsi: NullableString,
  durasi_menit: NullableInteger,
  dibuka_at: NullableString,
  ditutup_at: NullableString,
  status: KuisStatusEnum,
  jumlah_soal: t.Integer(),
})

/** Lab versi ringkas (daftar di dalam detail kursus). */
export const LabRingkas = t.Object({
  id: t.String(),
  kursus_id: t.String(),
  judul: t.String(),
  deskripsi: NullableString,
  bahasa: t.String(),
  deadline: NullableString,
})

export const KursusDetail = t.Object({
  kursus: Kursus,
  materi: t.Array(MateriKursus),
  kuis: t.Array(KuisRingkas),
  lab: t.Array(LabRingkas),
})

/** Satu soal — `kunci` NULL bila pemanggil mahasiswa (lihat routes.ts). */
export const SoalKuis = t.Object({
  id: t.String(),
  kuis_id: t.String(),
  pertanyaan: t.String(),
  opsi_a: t.String(),
  opsi_b: t.String(),
  opsi_c: t.String(),
  opsi_d: t.String(),
  kunci: NullableString,
  bobot: t.Integer(),
  urutan: t.Integer(),
})

export const KuisDetail = t.Object({
  id: t.String(),
  kursus_id: t.String(),
  kursus_judul: t.String(),
  judul: t.String(),
  deskripsi: NullableString,
  durasi_menit: NullableInteger,
  dibuka_at: NullableString,
  ditutup_at: NullableString,
  status: KuisStatusEnum,
  soal: t.Array(SoalKuis),
  created_at: t.String(),
  updated_at: t.String(),
})

export const RincianJawaban = t.Object({
  soal_id: t.String(),
  pertanyaan: t.String(),
  jawaban: NullableString,
  kunci: t.String(),
  benar: t.Boolean(),
  bobot: t.Integer(),
})

export const PercobaanHasil = t.Object({
  id: t.String(),
  kuis_id: t.String(),
  mahasiswa_id: t.String(),
  mahasiswa_nama: t.String(),
  jawaban: t.Record(t.String(), t.String()),
  nilai: NullableNumber,
  status: PercobaanStatusEnum,
  dimulai_at: t.String(),
  selesai_at: NullableString,
  rincian: t.Array(RincianJawaban),
})

export const PesertaHasil = t.Object({
  mahasiswa_id: t.String(),
  mahasiswa_nama: t.String(),
  nilai: NullableNumber,
  status: PercobaanStatusEnum,
  selesai_at: NullableString,
})

export const RekapHasil = t.Object({
  kuis_id: t.String(),
  jumlah_peserta: t.Integer(),
  rata_rata: NullableNumber,
  peserta: t.Array(PesertaHasil),
})

/** I10 — hasil kuis: mode 'saya' (mahasiswa) atau 'rekap' (dosen/admin). */
export const HasilKuis = t.Object({
  kuis_id: t.String(),
  mode: t.Union([t.Literal('saya'), t.Literal('rekap')]),
  percobaan: t.Union([PercobaanHasil, t.Null()]),
  rekap: t.Union([RekapHasil, t.Null()]),
})

export const Lab = t.Object({
  id: t.String(),
  kursus_id: t.String(),
  kursus_judul: t.String(),
  judul: t.String(),
  deskripsi: NullableString,
  bahasa: t.String(),
  deadline: NullableString,
  created_at: t.String(),
  updated_at: t.String(),
})

export const PengumpulanLab = t.Object({
  id: t.String(),
  lab_id: t.String(),
  mahasiswa_id: t.String(),
  mahasiswa_nama: t.String(),
  kode: t.String(),
  status: PengumpulanStatusEnum,
  nilai: NullableNumber,
  komentar_dosen: NullableString,
  dinilai_oleh: NullableString,
  created_at: t.String(),
  updated_at: t.String(),
})
