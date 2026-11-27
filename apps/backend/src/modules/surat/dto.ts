// SuperPNJ — Modul B7 Surat Keterangan — skema respons OpenAPI LOKAL.
// Sengaja TIDAK memakai apps/backend/src/lib/response-schemas.ts:
// modul ini ditulis terpisah dan di-wiring pemilik tugas — semua skema
// respons (termasuk amplop DataEnvelope / PagedEnvelope / PageMeta) tinggal
// di file ini supaya routes.ts tidak bergantung pada file shared
// (pola yang sama dipakai Modul G Academia di ./dto.ts).
// ATURAN (sama seperti response-schemas.ts): validasi respons Elysia AKTIF
// dan ketat — skema WAJIB memuat SEMUA field yang handler kembalikan,
// kalau tidak field itu DIHAPUS dari respons HTTP. Nullable TS (X | null)
// -> t.Union([..., t.Null()]). Tanggal -> t.String() (service mengembalikan
// string ISO, BUKAN Date mentah).

import { t, type AnySchema } from 'elysia'

// ---------------------------------------------------------------------------
// Amplop (mirror lib/response-schemas.ts)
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
export const PagedEnvelope = (item: AnySchema) => t.Object({ data: t.Array(item), meta: PageMeta })

const NullableString = t.Union([t.String(), t.Null()])

// ---------------------------------------------------------------------------
// Enum (mirror kolom migrasi 010)
// ---------------------------------------------------------------------------

export const SuratJenisEnum = t.Union([
  t.Literal('aktif'),
  t.Literal('beasiswa'),
  t.Literal('visa'),
  t.Literal('lainnya'),
])

export const SuratStatusEnum = t.Union([
  t.Literal('diajukan'),
  t.Literal('diproses'),
  t.Literal('selesai'),
  t.Literal('ditolak'),
])

// ---------------------------------------------------------------------------
// Surat Keterangan
// ---------------------------------------------------------------------------

export const Surat = t.Object({
  id: t.String(),
  pemohon_id: t.String(),
  pemohon_nama: NullableString,
  nim: NullableString,
  jenis: SuratJenisEnum,
  keperluan: t.String(),
  status: SuratStatusEnum,
  diputuskan_oleh: NullableString,
  diputuskan_oleh_nama: NullableString,
  catatan_admin: NullableString,
  created_at: t.String(), // ISO 8601 UTC
  updated_at: t.String(), // ISO 8601 UTC
})
