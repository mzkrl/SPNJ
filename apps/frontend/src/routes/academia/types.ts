// Modul G — Academia: tipe frontend (string union LOKAL — sengaja TIDAK
// memakai @superpnj/shared; modul ini di-wiring pemilik tugas).
// Sumber kebenaran field: DTO di apps/backend/src/modules/academia/dto.ts.

export type PresensiStatus = 'hadir' | 'izin' | 'sakit' | 'alpa'
export type NilaiHuruf = 'A' | 'A-' | 'B+' | 'B' | 'B-' | 'C+' | 'C' | 'D' | 'E'
export type WisudaStatus = 'diajukan' | 'diverifikasi' | 'disetujui' | 'ditolak'

export interface Presensi {
  id: string
  class_session_id: string
  tanggal: string // YYYY-MM-DD
  mata_kuliah_kode: string | null
  mata_kuliah_nama: string | null
  jam_mulai: string | null // HH:MM
  jam_selesai: string | null // HH:MM
  mahasiswa_id: string
  mahasiswa_nama: string | null
  status: PresensiStatus
  dicatat_oleh: string
  dicatat_oleh_nama: string | null
  catatan: string | null
  waktu_presensi: string
  created_at: string
}

export interface PresensiRingkasan {
  hadir: number
  izin: number
  sakit: number
  alpa: number
  total: number
}

export interface PresensiSaya {
  items: Presensi[]
  ringkasan: PresensiRingkasan
}

export interface Nilai {
  id: string
  mahasiswa_id: string
  mahasiswa_nama: string | null
  mata_kuliah_id: string
  mata_kuliah_kode: string | null
  mata_kuliah_nama: string | null
  sks: number
  semester: string
  nilai_huruf: NilaiHuruf
  nilai_angka: number
  diinput_oleh: string
  created_at: string
  updated_at: string
}

export interface NilaiSaya {
  items: Nilai[]
  ipk: number | null
  total_sks: number
}

/** Lingkup daftar GET /api/v1/akademia/nilai (walkthrough 28 Nov 2026 #5):
 *  mahasiswa -> nilainya sendiri; dosen -> kelas yang ia ampu; admin ->
 *  jurusan; peran lain -> 'tanpa-lingkup-nilai' (200 + list kosong). */
export type NilaiLingkup = 'milik-sendiri' | 'kelas-diampu' | 'jurusan' | 'tanpa-lingkup-nilai'

export const LINGKUP_NILAI_LABEL: Record<NilaiLingkup, string> = {
  'milik-sendiri': 'Nilai saya',
  'kelas-diampu': 'Nilai kelas yang Anda ampu',
  jurusan: 'Nilai jurusan',
  'tanpa-lingkup-nilai': 'Nilai tidak tersedia untuk peran ini',
}

export interface NilaiPeran {
  items: Nilai[]
  total: number
  lingkup: NilaiLingkup
  ipk: number | null
  total_sks: number
}

/** Satu mata kuliah untuk picker — GET /api/v1/mata-kuliah (A04).
 *  Dipakai form input nilai + rekap: value = id, label = nama (kode). */
export interface MataKuliahLookup {
  id: string
  kode: string
  nama: string
}

/** Satu kelas untuk picker — GET /api/v1/academic/kelas (A04 pendamping).
 *  `kode` = nama kelas (tabel `kelas` tidak punya kolom kode). */
export interface KelasLookup {
  id: string
  kode: string
  nama: string
}

/** Satu mahasiswa untuk picker nilai/presensi — GET /api/v1/akademia/
 *  mahasiswa. PENTING: `id` adalah users.id (bukan mahasiswa.id) —
 *  langsung dipakai POST nilai/presensi. */
export interface MahasiswaLookup {
  id: string
  nama: string
  nim: string
  kelas_id: string
  kelas_nama: string | null
  prodi: string
}

/** Satu dosen untuk picker EDOM — GET /api/v1/akademia/dosen.
 *  `id` adalah users.id (bukan dosen.id) — langsung dipakai POST EDOM. */
export interface DosenLookup {
  id: string
  nama: string
  nidn: string
  prodi: string
}

/** Satu sesi kuliah bertanggal untuk picker presensi — GET /api/v1/
 *  akademia/sesi. Label dibentuk helper `labelSesi` (Presensi.tsx). */
export interface SesiLookup {
  id: string
  tanggal: string // YYYY-MM-DD
  jam_mulai: string | null // HH:MM
  jam_selesai: string | null // HH:MM
  mata_kuliah_id: string
  mata_kuliah_kode: string | null
  mata_kuliah_nama: string | null
  kelas_id: string
  kelas_nama: string | null
  dosen_nama: string | null
  status: string
}

export interface TranskripSemester {
  semester: string
  items: Nilai[]
  ipk: number | null
  total_sks: number
}

export interface Transkrip {
  semester: TranskripSemester[]
  ipk_kumulatif: number | null
  total_sks: number
}

export interface Edom {
  id: string
  mahasiswa_id: string
  dosen_id: string
  dosen_nama: string | null
  mata_kuliah_id: string
  mata_kuliah_kode: string | null
  mata_kuliah_nama: string | null
  semester: string
  skor_1: number
  skor_2: number
  skor_3: number
  skor_4: number
  skor_5: number
  komentar: string | null
  created_at: string
}

export interface EdomAgregat {
  dosen_id: string
  dosen_nama: string | null
  semester: string | null
  jumlah_responden: number
  rata_rata: {
    skor_1: number | null
    skor_2: number | null
    skor_3: number | null
    skor_4: number | null
    skor_5: number | null
    keseluruhan: number | null
  }
}

export interface Wisuda {
  id: string
  mahasiswa_id: string
  mahasiswa_nama: string | null
  nim: string | null
  periode: string
  status: WisudaStatus
  catatan: string | null
  created_at: string
  updated_at: string
}

export interface PresensiRecord {
  class_session_id: string
  mahasiswa_id?: string
  status: PresensiStatus
  catatan?: string
}

export interface NilaiInput {
  mahasiswa_id: string
  mata_kuliah_id: string
  semester: string
  nilai_huruf: NilaiHuruf
  nilai_angka?: number
}

export interface EdomSubmit {
  dosen_id: string
  mata_kuliah_id: string
  semester: string
  skor_1: number
  skor_2: number
  skor_3: number
  skor_4: number
  skor_5: number
  komentar?: string
}

/** Lima aspek EDOM — urutan sesuai skor_1..skor_5 di backend. */
export const EDOM_ASPEK: Array<{ key: 'skor_1' | 'skor_2' | 'skor_3' | 'skor_4' | 'skor_5'; label: string }> = [
  { key: 'skor_1', label: 'Penguasaan materi' },
  { key: 'skor_2', label: 'Metode mengajar' },
  { key: 'skor_3', label: 'Kedisiplinan' },
  { key: 'skor_4', label: 'Interaksi dengan mahasiswa' },
  { key: 'skor_5', label: 'Penilaian' },
]

export const STATUS_PRESENSI_LABEL: Record<PresensiStatus, string> = {
  hadir: 'Hadir',
  izin: 'Izin',
  sakit: 'Sakit',
  alpa: 'Alpa',
}

export const STATUS_WISUDA_LABEL: Record<WisudaStatus, string> = {
  diajukan: 'Diajukan',
  diverifikasi: 'Diverifikasi',
  disetujui: 'Disetujui',
  ditolak: 'Ditolak',
}
