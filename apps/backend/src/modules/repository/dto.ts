// SuperPNJ — Modul H Repository — skema respons OpenAPI LOKAL.
// DTO ini TIDAK masuk lib/response-schemas.ts (file shared — modul ini
// membawa skemanya sendiri supaya wiring tidak menyentuh file bersama).
// Disalin PERSIS dari interface KaryaIlmiahDTO di routes.ts — validasi
// respons Elysia AKTIF dan ketat: field yang hilang dari skema DIHAPUS dari
// respons HTTP, jadi skema WAJIB memuat SEMUA field yang handler kembalikan.
// - `file_key` (kunci objek MinIO) SENGAJA tidak diekspos ke klien —
//   frontend hanya butuh `ada_file` (boolean) + `file_nama` untuk label.
// - `ada_file` = file_key IS NOT NULL (dihitung service).

import { t, type AnySchema } from 'elysia'

export const KaryaJenisEnum = t.Union([
  t.Literal('skripsi'),
  t.Literal('tugas_akhir'),
  t.Literal('jurnal'),
  t.Literal('laporan_pkl'),
  t.Literal('laporan'),
  t.Literal('tesis'),
])

export const KaryaStatusEnum = t.Union([
  t.Literal('diajukan'),
  t.Literal('disetujui'),
  t.Literal('ditolak'),
  t.Literal('dipublikasikan'),
])

const NullableString = t.Union([t.String(), t.Null()])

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

export const KaryaIlmiah = t.Object({
  id: t.String(),
  judul: t.String(),
  penulis_id: t.String(),
  penulis_nama: t.String(),
  pembimbing_id: NullableString,
  pembimbing_nama: NullableString,
  prodi: t.String(),
  tahun: t.Integer(),
  jenis: KaryaJenisEnum,
  abstrak: t.String(),
  kata_kunci: NullableString,
  file_nama: NullableString,
  ada_file: t.Boolean(),
  status: KaryaStatusEnum,
  unduhan: t.Integer(),
  created_at: t.String(),
  updated_at: t.String(),
})

/** H05 — hasil minta tautan unduh: presigned GET privat (300 detik). */
export const UnduhKarya = t.Object({
  unduh_url: t.String(),
  file_nama: NullableString,
  expires_in: t.Integer(),
})
