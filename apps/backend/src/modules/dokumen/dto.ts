// SuperPNJ — Modul Dokumen — skema respons OpenAPI LOKAL.
// DTO ini TIDAK masuk lib/response-schemas.ts (file shared — modul ini
// membawa skemanya sendiri supaya wiring tidak menyentuh file bersama).
// Disalin PERSIS dari interface DokumenDTO di routes.ts — validasi respons
// Elysia AKTIF dan ketat: field yang hilang dari skema DIHAPUS dari
// respons HTTP, jadi skema WAJIB memuat SEMUA field yang handler kembalikan.
// - `tautan` NULL = dokumen hanya tercatat di katalog, belum ada sumbernya
//   (jujur: tidak ada endpoint unduh; frontend menampilkan pesan itu).

import { t, type AnySchema } from 'elysia'

export const DokumenKategoriEnum = t.Union([
  t.Literal('peraturan'),
  t.Literal('sop_mutu'),
  t.Literal('arsip'),
  t.Literal('ketetapan_senat'),
  t.Literal('lainnya'),
])

const NullableString = t.Union([t.String(), t.Null()])
const NullableInt = t.Union([t.Integer(), t.Null()])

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

export const Dokumen = t.Object({
  id: t.String(),
  judul: t.String(),
  kategori: DokumenKategoriEnum,
  unit: t.String(),
  deskripsi: t.String(),
  tautan: NullableString,
  nomor_dokumen: NullableString,
  tahun: NullableInt,
  created_at: t.String(),
  updated_at: t.String(),
})
