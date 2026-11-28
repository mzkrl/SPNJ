// SuperPNJ — Modul G Academia — skema respons OpenAPI LOKAL.
// Sengaja TIDAK memakai apps/backend/src/lib/response-schemas.ts:
// modul ini ditulis terpisah dan di-wiring pemilik tugas — semua skema
// respons (termasuk amplop DataEnvelope / PagedEnvelope / PageMeta) tinggal
// di file ini supaya routes.ts tidak bergantung pada file shared.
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
// Enum (mirror kolom migrasi 006)
// ---------------------------------------------------------------------------

export const PresensiStatusEnum = t.Union([
  t.Literal('hadir'),
  t.Literal('izin'),
  t.Literal('sakit'),
  t.Literal('alpa'),
])

export const NilaiHurufEnum = t.Union([
  t.Literal('A'),
  t.Literal('A-'),
  t.Literal('B+'),
  t.Literal('B'),
  t.Literal('B-'),
  t.Literal('C+'),
  t.Literal('C'),
  t.Literal('D'),
  t.Literal('E'),
])

export const WisudaStatusEnum = t.Union([
  t.Literal('diajukan'),
  t.Literal('diverifikasi'),
  t.Literal('disetujui'),
  t.Literal('ditolak'),
])

// ---------------------------------------------------------------------------
// G01–G03 — Presensi
// ---------------------------------------------------------------------------

export const Presensi = t.Object({
  id: t.String(),
  class_session_id: t.String(),
  tanggal: t.String(), // YYYY-MM-DD
  mata_kuliah_kode: NullableString,
  mata_kuliah_nama: NullableString,
  jam_mulai: NullableString, // HH:MM
  jam_selesai: NullableString, // HH:MM
  mahasiswa_id: t.String(),
  mahasiswa_nama: NullableString,
  status: PresensiStatusEnum,
  dicatat_oleh: t.String(),
  dicatat_oleh_nama: NullableString,
  catatan: NullableString,
  waktu_presensi: t.String(), // ISO 8601 UTC
  created_at: t.String(), // ISO 8601 UTC
})

export const PresensiRingkasan = t.Object({
  hadir: t.Integer(),
  izin: t.Integer(),
  sakit: t.Integer(),
  alpa: t.Integer(),
  total: t.Integer(),
})

/** G03 — riwayat presensi saya + ringkasan jumlah per status. */
export const PresensiSaya = t.Object({
  items: t.Array(Presensi),
  ringkasan: PresensiRingkasan,
})

// ---------------------------------------------------------------------------
// G04–G07 — Nilai + transkrip
// ---------------------------------------------------------------------------

export const Nilai = t.Object({
  id: t.String(),
  mahasiswa_id: t.String(),
  mahasiswa_nama: NullableString,
  mata_kuliah_id: t.String(),
  mata_kuliah_kode: NullableString,
  mata_kuliah_nama: NullableString,
  sks: t.Integer(),
  semester: t.String(),
  nilai_huruf: NilaiHurufEnum,
  nilai_angka: t.Number(),
  diinput_oleh: t.String(),
  created_at: t.String(), // ISO 8601 UTC
  updated_at: t.String(), // ISO 8601 UTC
})

/** G04 — daftar nilai saya + IPK (berbobot SKS) + total SKS. */
export const NilaiSaya = t.Object({
  items: t.Array(Nilai),
  ipk: NullableNumber,
  total_sks: t.Integer(),
})

/** Daftar nilai per peran (walkthrough 28 Nov 2026, #5): meta membawa
 *  `lingkup` — 'milik-sendiri' | 'kelas-diampu' | 'jurusan' |
 *  'tanpa-lingkup-nilai' — supaya frontend bisa render empty state yang
 *  jelas untuk peran tanpa lingkup nilai, bukan halaman kosong. `ipk`
 *  dihitung untuk SEMUA lingkup yang punya nilai (putaran perbaikan 2,
 *  item 6 — sebelumnya hanya mahasiswa); `total_sks` = jumlah SKS baris
 *  di lingkup. */
export const NilaiPeranEnvelope = t.Object({
  data: t.Array(Nilai),
  meta: t.Object({
    page: t.Integer(),
    per_page: t.Integer(),
    total: t.Integer(),
    total_pages: t.Integer(),
    lingkup: t.String(),
    ipk: NullableNumber,
    total_sks: t.Integer(),
  }),
})

export const TranskripSemester = t.Object({
  semester: t.String(),
  items: t.Array(Nilai),
  ipk: NullableNumber,
  total_sks: t.Integer(),
})

/** G07 — transkrip: nilai per semester + IPK per semester + IPK kumulatif. */
export const Transkrip = t.Object({
  semester: t.Array(TranskripSemester),
  ipk_kumulatif: NullableNumber,
  total_sks: t.Integer(),
})

// ---------------------------------------------------------------------------
// G08–G10 — EDOM
// ---------------------------------------------------------------------------

export const Edom = t.Object({
  id: t.String(),
  mahasiswa_id: t.String(),
  dosen_id: t.String(),
  dosen_nama: NullableString,
  mata_kuliah_id: t.String(),
  mata_kuliah_kode: NullableString,
  mata_kuliah_nama: NullableString,
  semester: t.String(),
  skor_1: t.Integer(),
  skor_2: t.Integer(),
  skor_3: t.Integer(),
  skor_4: t.Integer(),
  skor_5: t.Integer(),
  komentar: NullableString,
  created_at: t.String(), // ISO 8601 UTC
})

/**
 * G10 — agregat EDOM per dosen: rata-rata per aspek + jumlah responden.
 * SENGAJA tanpa komentar per-mahasiswa dan tanpa nama pengisi (kontrak:
 * agregat saja — komentar individu tidak ditampilkan di endpoint ini).
 */
export const EdomAgregat = t.Object({
  dosen_id: t.String(),
  dosen_nama: NullableString,
  semester: NullableString,
  jumlah_responden: t.Integer(),
  rata_rata: t.Object({
    skor_1: NullableNumber,
    skor_2: NullableNumber,
    skor_3: NullableNumber,
    skor_4: NullableNumber,
    skor_5: NullableNumber,
    keseluruhan: NullableNumber,
  }),
})

// ---------------------------------------------------------------------------
// Lookup picker (putaran perbaikan 2, item 4/9/14) — id SELALU users.id.
// ---------------------------------------------------------------------------

/** Mahasiswa untuk picker nilai/presensi (id = users.id, bukan mahasiswa.id). */
export const MahasiswaLookup = t.Object({
  id: t.String(),
  nama: t.String(),
  nim: t.String(),
  kelas_id: t.String(),
  kelas_nama: NullableString,
  prodi: t.String(),
})

/** Dosen untuk picker EDOM (id = users.id, bukan dosen.id). */
export const DosenLookup = t.Object({
  id: t.String(),
  nama: t.String(),
  nidn: t.String(),
  prodi: t.String(),
})

/** Sesi kuliah bertanggal untuk picker presensi. */
export const SesiKuliah = t.Object({
  id: t.String(),
  tanggal: t.String(), // YYYY-MM-DD
  jam_mulai: NullableString, // HH:MM
  jam_selesai: NullableString, // HH:MM
  mata_kuliah_id: t.String(),
  mata_kuliah_kode: NullableString,
  mata_kuliah_nama: NullableString,
  kelas_id: t.String(),
  kelas_nama: NullableString,
  dosen_nama: NullableString,
  status: t.String(),
})

// ---------------------------------------------------------------------------
// G11–G14 — Wisuda
// ---------------------------------------------------------------------------

export const Wisuda = t.Object({
  id: t.String(),
  mahasiswa_id: t.String(),
  mahasiswa_nama: NullableString,
  nim: NullableString,
  periode: t.String(),
  status: WisudaStatusEnum,
  catatan: NullableString,
  created_at: t.String(), // ISO 8601 UTC
  updated_at: t.String(), // ISO 8601 UTC
})
