// SuperPNJ — routes/jurusan/data.ts — daftar 8 jurusan PNJ (F1–F8).
// Data statis: TIDAK ADA tabel `prodi` di database (prodi hanya kolom
// VARCHAR di kelas/mata_kuliah/mahasiswa/dosen — lihat db/database-schema.sql),
// dan TIDAK ADA endpoint daftar prodi/kelas (lihat api.ts). Jadi daftar
// jurusan dipegang frontend sampai backend menyediakan GET /api/v1/prodi
// atau GET /api/v1/kelas?prodi= (dilaporkan ke koordinator).
//
// Identitas tiap jurusan = baris `kelas` perdananya di db/seed-jurusan.sql:
// UUID kelas dipakai juga sebagai `sasaran_id` pengumuman jurusan itu
// (pengumuman.sasaran_id UUID polos, tanpa FK — jadi UUID kelas sah dipakai).
// PENGECUALIAN: Teknik Informatika memakai kelas TI-1A yang SUDAH ADA di
// db/seed.sql ('55555555-5555-4555-8555-555555555555') — JANGAN duplikat.
// UUID b5300000-...-07 sengaja TIDAK dipakai (tidak ada baris prodi ke-7
// yang baru; TI sudah punya identitas).
// Nama/situs asli mengikuti routes/directory/services.ts (F1–F8).

export interface Jurusan {
  /** Segmen URL: /jurusan/:slug */
  slug: string
  /** Nama jurusan seperti di direktori layanan (F1–F8). */
  nama: string
  /** Nilai kolom `prodi` di DB (dipakai filter ?prodi= mata kuliah).
   *  Beda dari `nama` hanya untuk TI: di DB prodinya 'Teknik Informatika'. */
  prodi: string
  deskripsi: string
  /** Situs asli jurusan (tautan keluar). */
  urlAsli: string
  /** ID baris `kelas` perdana jurusan ini (seed-jurusan.sql / seed.sql). */
  kelasId: string
  /** Nama kelas perdana, mis. 'TI-1A'. */
  kelasNama: string
}

/** Path daftar + detail. Literal di sini (bukan ROUTES) karena
 *  apps/frontend/src/lib/routes.ts milik bersama — koordinator yang
 *  menambahkan ROUTES.jurusan / ROUTES.jurusanDetail (lihat laporan). */
export const JURUSAN_LIST_PATH = '/jurusan'
/** Pola route react-router (literal ':slug' — JANGAN lewat jurusanDetailPath,
 *  karena encodeURIComponent akan mengubah ':' menjadi '%3A'). */
export const JURUSAN_DETAIL_PATTERN = '/jurusan/:slug'
export const jurusanDetailPath = (slug: string): string =>
  `${JURUSAN_LIST_PATH}/${encodeURIComponent(slug)}`

export const JURUSAN: Jurusan[] = [
  {
    slug: 'teknik-sipil',
    nama: 'Teknik Sipil',
    prodi: 'Teknik Sipil',
    deskripsi:
      'Jurusan Teknik Sipil: perencanaan dan pembangunan gedung, jalan, jembatan, dan prasarana lainnya.',
    urlAsli: 'https://sipil.pnj.ac.id/',
    kelasId: 'b5300000-0000-4000-8000-000000000001',
    kelasNama: 'SIPIL-1A',
  },
  {
    slug: 'teknik-mesin',
    nama: 'Teknik Mesin',
    prodi: 'Teknik Mesin',
    deskripsi:
      'Jurusan Teknik Mesin: perancangan, pembuatan, dan perawatan mesin serta sistem mekanik.',
    urlAsli: 'https://mesin.pnj.ac.id/',
    kelasId: 'b5300000-0000-4000-8000-000000000002',
    kelasNama: 'MESIN-1A',
  },
  {
    slug: 'teknik-elektro',
    nama: 'Teknik Elektro',
    prodi: 'Teknik Elektro',
    deskripsi:
      'Jurusan Teknik Elektro: sistem tenaga listrik, elektronika, dan telekomunikasi.',
    urlAsli: 'https://elektro.pnj.ac.id/',
    kelasId: 'b5300000-0000-4000-8000-000000000003',
    kelasNama: 'ELEKTRO-1A',
  },
  {
    slug: 'akuntansi',
    nama: 'Akuntansi',
    prodi: 'Akuntansi',
    deskripsi:
      'Jurusan Akuntansi: pencatatan, pelaporan, dan pemeriksaan keuangan perusahaan dan instansi.',
    urlAsli: 'https://akuntansi.pnj.ac.id/',
    kelasId: 'b5300000-0000-4000-8000-000000000004',
    kelasNama: 'AK-1A',
  },
  {
    slug: 'administrasi-niaga',
    nama: 'Administrasi Niaga',
    prodi: 'Administrasi Niaga',
    deskripsi:
      'Jurusan Administrasi Niaga: pengelolaan bisnis, pemasaran, dan administrasi perkantoran.',
    urlAsli: 'https://bisnis.pnj.ac.id/',
    kelasId: 'b5300000-0000-4000-8000-000000000005',
    kelasNama: 'AN-1A',
  },
  {
    slug: 'teknik-grafika-dan-penerbitan',
    nama: 'Teknik Grafika dan Penerbitan',
    prodi: 'Teknik Grafika dan Penerbitan',
    deskripsi:
      'Jurusan Teknik Grafika dan Penerbitan: desain grafis, percetakan, dan penerbitan.',
    urlAsli: 'https://grafika.pnj.ac.id/',
    kelasId: 'b5300000-0000-4000-8000-000000000006',
    kelasNama: 'GRAFIKA-1A',
  },
  {
    slug: 'teknik-informatika-dan-komputer',
    nama: 'Teknik Informatika dan Komputer',
    prodi: 'Teknik Informatika',
    deskripsi:
      'Jurusan Teknik Informatika dan Komputer: pemrograman, jaringan, dan sistem komputer. Jadwal kuliah, rekap presensi dosen, pedoman Praktik Kerja Lapangan (PKL/skripsi), dan himpunan mahasiswa jurusan (HIMATIK).',
    urlAsli: 'https://tik.pnj.ac.id/',
    // Kelas TI-1A SUDAH ADA di db/seed.sql — dipakai ulang, bukan dibuat baru.
    kelasId: '55555555-5555-4555-8555-555555555555',
    kelasNama: 'TI-1A',
  },
  {
    slug: 'pascasarjana',
    nama: 'Pascasarjana',
    prodi: 'Pascasarjana',
    deskripsi: 'Program Pascasarjana: program magister Politeknik Negeri Jakarta.',
    urlAsli: 'https://pascasarjana.pnj.ac.id/',
    kelasId: 'b5300000-0000-4000-8000-000000000008',
    kelasNama: 'PASCA-1A',
  },
]

export function jurusanBySlug(slug: string | undefined): Jurusan | undefined {
  if (!slug) return undefined
  return JURUSAN.find((j) => j.slug === slug)
}

const BULAN_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
]

const HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']

/** '2026-11-27T09:00:00+07:00' -> 'Jumat, 27 Nov 2026'. Tak valid -> apa adanya. */
export function formatTanggalId(value: string | null | undefined): string {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return `${HARI_ID[d.getDay()]}, ${d.getDate()} ${BULAN_ID[d.getMonth()]} ${d.getFullYear()}`
}

/** '08:00' + '10:00' -> '08.00–10.00' (design-system §2.2: titik, bukan titik dua).
 *  Potong ke HH:MM dulu — "08:00:00" harus jadi "08.00", bukan "08.00:00". */
export function formatJamRange(jamMulai: string, jamSelesai: string): string {
  const pendek = (j: string): string => {
    const [h, m] = j.split(':')
    return h !== undefined && m !== undefined && h !== '' && m !== '' ? `${h}.${m}` : j
  }
  return `${pendek(jamMulai)}–${pendek(jamSelesai)}`
}
