// SuperPNJ — lib/write-throttle.ts — throttle tulis per-user (putaran 10,
// Fase 2, temuan security #2).
//
// MASALAH: tidak ada rate limit tulis untuk user terautentikasi — satu user
// bisa membanjiri POST /laporan, pengajuan surat, pengajuan beasiswa, dan
// registrasi event (spam create; tiap create menulis DB + audit +
// notifikasi, jadi banjir tulis lebih mahal dari banjir baca).
//
// DESAIN (dipilih yang paling sederhana + konsisten dengan pola repo):
// - Satu store jendela in-memory bersama (lib/rate-window.ts
//   `createRateWindow` — pola yang sama dengan limiter publik event
//   60/menit/IP dan presensi 30/menit/pengguna). Kunci = scope:userId, jadi
//   user lain tidak terdampak dan scope lain tidak ikut terhitung.
// - Batas: 100/menit per user per scope. Angka ini DIPILIH, bukan 60:
//   suite kontrak sendiri membuat ~68 laporan sebagai SATU user dalam
//   <1 menit (complaint.test.ts) — batas 60 akan mematahkan test kontrak
//   yang sah, dan 100 tetap jauh di atas pemakaian manusia normal
//   (beberapa create/menit) sambil memotong banjir script (ratusan/menit).
//   Limiter publik baca (/health/ready, daftar event publik) tetap 60.
// - Batasan yang sama dengan limiter in-memory lain di repo (lihat
//   lib/rate-limit.ts): store hilang saat restart dan per proses —
//   penghitung tabel (seperti rate-limit pembuatan API key) lebih kuat,
//   tapi empat jalur tulis ini tidak punya tabel hitungannya sendiri dan
//   jendela in-memory sudah cukup sebagai penahan banjir H-1.
// - Route memanggil `takeWriteSlot` di AWAL handler (setelah auth +
//   guard peran, sebelum service) dan mengembalikan 429 + header
//   Retry-After bila tidak diizinkan — pola yang sama dengan presensi
//   (event/routes.ts `beforeHandle`).

import { createRateWindow } from './rate-window'

/** Scope tulis yang di-throttle — satu kunci jendela per scope. */
export type WriteScope =
  | 'laporan'
  | 'surat'
  | 'beasiswa'
  | 'registrasi-event'
  // Putaran 11 (SEDANG-1): throttle tulis diperluas ke semua handler tulis
  // yang sebelumnya tanpa batas — satu scope per handler supaya banjir di
  // satu jalur tidak memblokir jalur lain, dan supaya batas 100/menit/user
  // tidak mematahkan suite kontrak (tiap scope dihitung terpisah).
  | 'peminjaman'
  | 'pinjaman-buku'
  | 'kuis-jawab'
  | 'lab-kumpulkan'
  | 'laporan-status'
  | 'laporan-update'
  // Putaran 12 (SEDANG-1): throttle tulis diperluas ke SEMUA handler tulis
  // yang tersisa — satu scope per handler (daftar lengkap di laporan
  // putaran 12). Batas tetap 100/menit/user/scope; suite kontrak membuat
  // banyak baris sebagai satu user, tapi tiap scope dihitung terpisah
  // sehingga tidak ada scope yang melewati 100 dalam satu menit di test
  // yang sah (bila suatu scope terbukti mematahkan test sah, naikkan
  // batas scope itu dengan alasan tertulis — JANGAN hapus throttle-nya).
  | 'akademia-presensi'
  | 'akademia-nilai'
  | 'akademia-edom'
  | 'wisuda-daftar'
  | 'wisuda-putuskan'
  | 'jadwal-kuliah'
  | 'jadwal-kuliah-ubah'
  | 'tugas'
  | 'tugas-ubah'
  | 'tugas-status'
  | 'pengumuman'
  | 'api-key-hapus'
  | 'beasiswa-putuskan'
  | 'dokumen'
  | 'dokumen-ubah'
  | 'dokumen-hapus'
  | 'kursus'
  | 'kursus-materi'
  | 'kuis-buat'
  | 'lab-buat'
  | 'lab-nilai'
  | 'event-buat'
  | 'event-ubah'
  | 'event-publish'
  | 'registrasi-batal'
  | 'qr-token'
  | 'sertifikat-terbitkan'
  | 'peminjaman-keputusan'
  | 'peminjaman-serah-terima'
  | 'peminjaman-kembalikan'
  | 'maintenance'
  | 'peminjaman-batal'
  | 'buku-tambah'
  | 'pinjaman-kembali'
  | 'pinjaman-hilang'
  | 'usulan-buku'
  | 'usulan-buku-ubah'
  | 'organisasi-anggota'
  | 'organisasi-anggota-ubah'
  | 'proker'
  | 'proker-ubah'
  | 'proker-tugas'
  | 'proker-proposal'
  | 'proker-dokumentasi'
  | 'karya'
  | 'karya-kurasi'
  | 'surat-putuskan'
  | 'fasilitas-status'
  // Putaran 13: sisa handler tulis tanpa throttle — D11 ubah tugas proker,
  // D13 keputusan proposal, notifikasi (tandai baca), logout + switch-role.
  // Logout TIDAK punya user ter-resolve (token cookie belum di-resolve di
  // titik itu) -> kunci per-IP; switch-role punya session -> per-user.
  | 'proker-tugas-ubah'
  | 'proker-proposal-keputusan'
  | 'notifikasi-read'
  | 'notifikasi-read-all'
  | 'auth-logout'
  | 'auth-switch-role'
  // GraphQL v2 (Fase 3): SATU scope untuk semua mutasi GraphQL — batas
  // 100/menit/user, sama seperti scope REST lain.
  | 'graphql'

/** Batas tulis per user per scope per menit (lihat komentar desain di atas). */
export const WRITE_THROTTLE_LIMIT_PER_MINUTE = 100
const WRITE_THROTTLE_WINDOW_MS = 60_000

const { takeFromWindow, rateWindowEntryCount } = createRateWindow()

/** Ambil 1 slot tulis untuk user + scope ini. */
export function takeWriteSlot(
  userId: string,
  scope: WriteScope,
): { allowed: boolean; retryAfterSec: number } {
  return takeFromWindow(`${scope}:${userId}`, WRITE_THROTTLE_LIMIT_PER_MINUTE, WRITE_THROTTLE_WINDOW_MS)
}

/** Jumlah entri jendela saat ini — hanya untuk test. */
export { rateWindowEntryCount as writeThrottleEntryCount }
