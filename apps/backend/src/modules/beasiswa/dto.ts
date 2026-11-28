// SuperPNJ — Modul C2 Beasiswa — skema respons OpenAPI LOKAL.
// Sengaja TIDAK memakai apps/backend/src/lib/response-schemas.ts:
// mengikuti pola Modul G Academia (dto.ts lokal) — modul ini ditulis
// terpisah dan di-wiring pemilik tugas, semua skema respons (termasuk
// amplop DataEnvelope / PagedEnvelope / PageMeta) tinggal di file ini
// supaya routes.ts tidak bergantung pada file shared.
// ATURAN (sama seperti response-schemas.ts): validasi respons Elysia AKTIF
// dan ketat — skema WAJIB memuat SEMUA field yang handler kembalikan,
// kalau tidak field itu DIHAPUS dari respons HTTP. Nullable TS (X | null)
// -> t.Union([..., t.Null()]). Tanggal -> t.String() (service mengembalikan
// string 'YYYY-MM-DD' / ISO, BUKAN Date mentah).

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
const NullableNumber = t.Union([t.Number(), t.Null()])

// ---------------------------------------------------------------------------
// Enum (mirror kolom migrasi 011)
// ---------------------------------------------------------------------------

export const PengajuanBeasiswaStatusEnum = t.Union([
  t.Literal('diajukan'),
  t.Literal('lolos_berkas'),
  t.Literal('diterima'),
  t.Literal('ditolak'),
])

// ---------------------------------------------------------------------------
// C2 — Beasiswa + pengajuan
// ---------------------------------------------------------------------------

export const Beasiswa = t.Object({
  id: t.String(),
  nama: t.String(),
  pemberi: t.String(),
  jenis: t.String(),
  kuota: t.Integer(),
  /** YYYY-MM-DD; null = beasiswa TANPA deadline — boleh diajukan kapan saja. */
  deadline: NullableString, // YYYY-MM-DD; null = tanpa deadline
  deskripsi: NullableString,
  dibuka: t.Boolean(),
  created_at: t.String(), // ISO 8601 UTC
})

export const PengajuanBeasiswa = t.Object({
  id: t.String(),
  beasiswa_id: t.String(),
  beasiswa_nama: NullableString,
  pemohon_id: t.String(),
  pemohon_nama: NullableString,
  status: PengajuanBeasiswaStatusEnum,
  catatan_admin: NullableString,
  created_at: t.String(), // ISO 8601 UTC
  updated_at: t.String(), // ISO 8601 UTC
  // --- Data pelamar untuk keputusan staf (walkthrough 28 Nov 2026,
  // petugas D17 — tombol putusan ada tapi staf tidak bisa melihat
  // berkas/IPK pelamar). Aditif: field lama tidak berubah.
  /** NIM pemohon (tabel mahasiswa) — null bila bukan mahasiswa terdaftar. */
  pemohon_nim: NullableString,
  /** Prodi pemohon (tabel mahasiswa). */
  pemohon_prodi: NullableString,
  /** IPK pemohon, rumus SAMA seperti Modul G Academia (hitungIpk):
   * SUM(nilai_angka * sks) / SUM(sks), dibulatkan 2 desimal — null bila
   * pemohon belum punya satu pun nilai. Dihitung live dari tabel nilai
   * + mata_kuliah (baca saja, L1–L6). */
  ipk: NullableNumber,
  /** Total SKS yang sudah dinilai (penyebut IPK). */
  total_sks: t.Integer(),
  /** Berkas yang diunggah pelamar: SELALU null — TIDAK ADA berkas
   * tersimpan di mana pun (pengajuan_beasiswa tidak punya kolom berkas
   * dan C2-03 tidak menerima unggahan file). Null ini nilai yang jujur,
   * bukan data yang hilang: staf TIDAK BISA memeriksa berkas sampai flow
   * pengajuan dilengkapi unggahan berkas (pekerjaan pasca-final, butuh
   * migrasi + endpoint upload). */
  berkas: t.Null(),
})
