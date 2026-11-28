// SuperPNJ — routes/complaint/ListPage.tsx — halaman daftar (C-02/C-03/C-06).
// Judul menyesuaikan peran aktif (dari GET /auth/me via useAuth):
// mahasiswa → "Laporan Saya", admin_jurusan → "Antrean Laporan",
// pengelola_fasilitas → "Laporan Terkait Fasilitas Saya".
// Pembatasan isi daftar dilakukan SERVER (C101) — judul hanya label.
import { useAuth } from '@/lib/auth'
import { ComplaintList } from './ComplaintList'

export function ListPage() {
  const { me } = useAuth()
  const role = me?.role_aktif
  // Super_admin melihat SEMUA laporan seperti admin_jurusan — judulnya
  // "Antrean Laporan", bukan "Laporan Saya" (putaran 2 #3).
  const isAntrean = role === 'admin_jurusan' || role === 'super_admin'
  const title = isAntrean ? 'Antrean Laporan' : role === 'pengelola_fasilitas' ? 'Laporan Terkait Fasilitas Saya' : 'Laporan Saya'
  const subtitle = isAntrean
    ? 'Semua laporan yang butuh tindakan di jurusanmu — verifikasi, tugaskan, atau tolak dengan alasan.'
    : role === 'pengelola_fasilitas'
      ? 'Laporan yang ditugaskan kepadamu atau terkait fasilitas kelolaanmu.'
      : 'Laporan yang kamu buat — lacak status dan riwayat penanganannya di sini.'
  return <ComplaintList title={title} subtitle={subtitle} />
}
