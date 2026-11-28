// Direktori Layanan PNJ — data statis dari inventaris-layanan-pnj.md
// (crawl sumber publik 25 Nov 2026: 74 layanan, 8 kategori).
// status: 'terintegrasi' = fungsinya sudah jalan native di SuperPNJ,
// 'sebagian' = sebagian sudah native, sisanya lewat tautan,
// 'tautan' = masih dibuka lewat tautan ke sistem aslinya.

export type LayananStatus = 'terintegrasi' | 'sebagian' | 'tautan'

export interface Layanan {
  id: string
  nama: string
  url: string
  fungsi: string
  kategori: string
  status: LayananStatus
  modul?: string
  /** Slug jurusan (/jurusan/:slug) — hanya F1–F8 (wiring Fase 1). */
  jurusan?: string
}

export const KATEGORI_LAYANAN = [
  'Portal Utama, Direktori & Identitas',
  'Akademik Inti',
  'Kemahasiswaan, Karier & Organisasi',
  'Perpustakaan, Repositori & Riset',
  'Kepegawaian, Keuangan & Sistem Informasi Manajemen Staf',
  'Website Jurusan',
  'Unit, Tata Kelola & Layanan Pendukung',
  'Eksternal Resmi',
] as const

export const LAYANAN_PNJ: Layanan[] = [
  // A. Hub, direktori & identitas
  { id: 'A1', nama: 'Website Utama PNJ', url: 'https://pnj.ac.id/', fungsi: 'Beranda kampus, berita, dan pengumuman', kategori: KATEGORI_LAYANAN[0], status: 'tautan' },
  { id: 'A2', nama: 'PPID PNJ — Portal Aplikasi', url: 'https://ppid.pnj.ac.id/informasi-publik/rekapitulasi-permohonan-informasi-publik', fungsi: 'Rekap permohonan informasi publik (PPID — Pejabat Pengelola Informasi dan Dokumentasi) + portal aplikasi per jurusan/unit', kategori: KATEGORI_LAYANAN[0], status: 'tautan' },
  { id: 'A3', nama: 'SSO PNJ', url: 'https://accounts.pnj.ac.id/lang/id', fungsi: 'SSO (Single Sign-On — sekali masuk: satu akun untuk semua layanan PNJ (WiFi, e-learning, SPIRIT — sistem akademik PNJ))', kategori: KATEGORI_LAYANAN[0], status: 'terintegrasi', modul: 'Core' },
  { id: 'A4', nama: 'Pusat Layanan PNJ (UPATIK)', url: 'https://layanan.pnj.ac.id/', fungsi: 'Tiket bantuan: lupa kata sandi, kendala SIM (Sistem Informasi Manajemen), buka kelas e-learning', kategori: KATEGORI_LAYANAN[0], status: 'terintegrasi', modul: 'Pengaduan' },
  { id: 'A5', nama: 'Shortlink Resmi PNJ', url: 'https://s.pnj.ac.id/', fungsi: 'Pemendek tautan resmi untuk survei, laporan, dokumen kegiatan', kategori: KATEGORI_LAYANAN[0], status: 'tautan' },
  { id: 'A6', nama: 'Email Mahasiswa', url: 'https://accounts.pnj.ac.id/lang/id', fungsi: 'Email resmi @stu.pnj.ac.id / @mhsw.pnj.ac.id', kategori: KATEGORI_LAYANAN[0], status: 'tautan' },
  // B. Akademik inti
  { id: 'B1', nama: 'Akademik & Kemahasiswaan', url: 'https://akademik.pnj.ac.id/', fungsi: 'Peraturan pendidikan, kalender akademik, pengumuman wisuda, UKT (Uang Kuliah Tunggal), ijazah', kategori: KATEGORI_LAYANAN[1], status: 'terintegrasi', modul: 'Akademik' },
  { id: 'B2', nama: 'UNISYSS-WEB / SIAK', url: 'https://unisyss-web.pnj.ac.id/index.php', fungsi: 'Portal dosen & mahasiswa (SIAK — Sistem Informasi Akademik), legalisir, surat keterangan, wisuda, tracer study (survei lulusan)', kategori: KATEGORI_LAYANAN[1], status: 'terintegrasi', modul: 'Akademik' },
  { id: 'B3', nama: 'SIAK', url: 'https://siak.pnj.ac.id/', fungsi: 'Sistem informasi akademik untuk mahasiswa dan dosen', kategori: KATEGORI_LAYANAN[1], status: 'terintegrasi', modul: 'Akademik' },
  { id: 'B4', nama: 'E-Learning PNJ', url: 'https://elearning.pnj.ac.id/', fungsi: 'Mata kuliah, tugas, kuis, lab pemrograman virtual (Virtual Programming Lab)', kategori: KATEGORI_LAYANAN[1], status: 'terintegrasi', modul: 'E-Learning' },
  { id: 'B5', nama: 'E-learning Arsip 2021–2026', url: 'https://2021-2026-elearning.pnj.ac.id/', fungsi: 'Arsip data/tugas/mata kuliah 2021 s.d. TA 2025/2026', kategori: KATEGORI_LAYANAN[1], status: 'tautan' },
  { id: 'B6', nama: 'SPIRIT Academia (Presensi)', url: 'https://academia.pnj.ac.id/', fungsi: 'Presensi mahasiswa & dosen, EDOM (Evaluasi Dosen oleh Mahasiswa), ijazah/transkrip digital, wisuda (SPIRIT — sistem akademik PNJ)', kategori: KATEGORI_LAYANAN[1], status: 'terintegrasi', modul: 'Academia' },
  { id: 'B7', nama: 'Surat Keterangan Online', url: 'https://surat.akademik.pnj.ac.id/', fungsi: 'Pengajuan surat keterangan (aktif, beasiswa, visa, dll) + unduh digital', kategori: KATEGORI_LAYANAN[1], status: 'terintegrasi', modul: 'Surat Keterangan' },
  { id: 'B8', nama: 'Wisuda Online', url: 'https://wisuda.pnj.ac.id/', fungsi: 'Pendaftaran wisuda online (versi lama — kini via SPIRIT, sistem akademik PNJ)', kategori: KATEGORI_LAYANAN[1], status: 'terintegrasi', modul: 'Academia' },
  { id: 'B9', nama: 'Penerimaan Mahasiswa Baru (PMB)', url: 'https://penerimaan.pnj.ac.id/', fungsi: 'Info PMB semua jalur: SNBP, SNBT, Mandiri, Prestasi, Kerjasama', kategori: KATEGORI_LAYANAN[1], status: 'tautan' },
  { id: 'B10', nama: 'Daftar Ulang / Pendaftaran PMB', url: 'https://daftar-penerimaan.pnj.ac.id/', fungsi: 'Pendaftaran PMB, daftar ulang, unggah berkas pendaftaran, cetak kartu mahasiswa', kategori: KATEGORI_LAYANAN[1], status: 'tautan' },
  { id: 'B11', nama: 'Penerimaan Kerjasama (CCIT FTUI dkk)', url: 'https://kerjasama.penerimaan.pnj.ac.id/', fungsi: 'Pengumuman jalur kerjasama + daftar ulang dan cetak kartu mahasiswa', kategori: KATEGORI_LAYANAN[1], status: 'tautan' },
  { id: 'B12', nama: 'Portal Mahasiswa (lama)', url: 'https://old.pnj.ac.id/mahasiswa', fungsi: 'Portal lama untuk cek nilai semester — kini via SPIRIT Academia (sistem akademik PNJ)', kategori: KATEGORI_LAYANAN[1], status: 'terintegrasi', modul: 'Academia' },
  // C. Kemahasiswaan, karier & organisasi
  { id: 'C1', nama: 'Kemahasiswaan PNJ', url: 'https://kemahasiswaan.pnj.ac.id/', fungsi: 'Beranda mahasiswa; info beasiswa & kemahasiswaan', kategori: KATEGORI_LAYANAN[2], status: 'terintegrasi', modul: 'Organisasi' },
  { id: 'C2', nama: 'Beasiswa', url: 'https://sites.google.com/pnj.ac.id/kemahasiswaanpnj/kemahasiswaan/beasiswa', fungsi: 'ADIK, KIP Kuliah, Beasiswa Unggulan, KJMU, IKAPUNIJA, dll', kategori: KATEGORI_LAYANAN[2], status: 'terintegrasi', modul: 'Beasiswa' },
  { id: 'C3', nama: 'CDC — Career Development Center', url: 'https://cdc.pnj.ac.id/', fungsi: 'Tracer study (survei lulusan), lowongan/magang, Career Expo, klinik karier', kategori: KATEGORI_LAYANAN[2], status: 'sebagian', modul: 'Organisasi' },
  { id: 'C4', nama: 'Tracer Study Lulusan', url: 'https://s.pnj.ac.id/TracerStudyLulusan2025', fungsi: 'Survei lulusan (tracer study) alumni (wajib sebelum ambil ijazah)', kategori: KATEGORI_LAYANAN[2], status: 'tautan' },
  { id: 'C5', nama: 'BEM PNJ', url: 'https://bempnj.org/', fungsi: 'Website resmi Badan Eksekutif Mahasiswa', kategori: KATEGORI_LAYANAN[2], status: 'terintegrasi', modul: 'Organisasi' },
  { id: 'C6', nama: 'BEM PNJ (subdomain PPID)', url: 'https://bem.pnj.ac.id/', fungsi: 'Tercantum di PPID (Pejabat Pengelola Informasi dan Dokumentasi) sebagai Badan Eksekutif Mahasiswa', kategori: KATEGORI_LAYANAN[2], status: 'terintegrasi', modul: 'Organisasi' },
  { id: 'C7', nama: 'Ikatan Alumni PNJ (IKAPUNIJA)', url: 'https://ikapunija.pnj.ac.id/', fungsi: 'Portal alumni PNJ', kategori: KATEGORI_LAYANAN[2], status: 'tautan' },
  // D. Perpustakaan, repository & riset
  { id: 'D1', nama: 'UPA Perpustakaan PNJ', url: 'https://perpustakaan.pnj.ac.id/', fungsi: 'Berita & layanan perpustakaan; langganan e-journal 2026 (80 judul)', kategori: KATEGORI_LAYANAN[3], status: 'sebagian', modul: 'Perpustakaan' },
  { id: 'D2', nama: 'OPAC Perpustakaan PNJ', url: 'https://opac.perpustakaan.pnj.ac.id/', fungsi: 'Katalog daring perpustakaan (OPAC) — cari buku/koleksi perpustakaan', kategori: KATEGORI_LAYANAN[3], status: 'terintegrasi', modul: 'Perpustakaan' },
  { id: 'D3', nama: 'Repository PNJ', url: 'https://repository.pnj.ac.id/', fungsi: 'Repositori tugas akhir/skripsi/jurnal (EPrints — aplikasi repositori)', kategori: KATEGORI_LAYANAN[3], status: 'terintegrasi', modul: 'Repositori' },
  { id: 'D4', nama: 'Repository TIK', url: 'http://lab.tik.pnj.ac.id/newrepositori/', fungsi: 'Repositori dokumen TIK (Teknologi Informasi dan Komputer): laporan PKL, tugas akhir, dokumen lab', kategori: KATEGORI_LAYANAN[3], status: 'terintegrasi', modul: 'Repositori' },
  { id: 'D5', nama: 'Jurnal PNJ (OJS)', url: 'https://jurnal.pnj.ac.id/', fungsi: 'Portal jurnal ilmiah PNJ (OJS — Open Journal Systems; CMJ, Multinetics, ITechnoscope adalah nama jurnal)', kategori: KATEGORI_LAYANAN[3], status: 'tautan' },
  { id: 'D6', nama: 'UP2M — Penelitian & Pengabdian', url: 'https://up2m.pnj.ac.id/', fungsi: 'Penelitian dosen, pengabdian masyarakat — UP2M (unit penelitian dan pengabdian kepada masyarakat)', kategori: KATEGORI_LAYANAN[3], status: 'tautan' },
  { id: 'D7', nama: 'Rekap penelitian/pengabdian dosen', url: 'https://dashboard-up2m.pnj.ac.id/', fungsi: 'Rekap penelitian/pengabdian dosen — UP2M (unit penelitian dan pengabdian kepada masyarakat)', kategori: KATEGORI_LAYANAN[3], status: 'sebagian', modul: 'Repositori' },
  // E. Kepegawaian, keuangan & SIM staf
  { id: 'E1', nama: 'SIMPEG', url: 'https://simpeg.pnj.ac.id/', fungsi: 'Sistem informasi kepegawaian — data & layanan pegawai', kategori: KATEGORI_LAYANAN[4], status: 'tautan' },
  { id: 'E2', nama: 'SIMKEU', url: 'https://simkeu.pnj.ac.id/', fungsi: 'Sistem informasi keuangan kampus', kategori: KATEGORI_LAYANAN[4], status: 'tautan' },
  { id: 'E3', nama: 'SISTER (lokal)', url: 'https://sister.pnj.ac.id/', fungsi: 'Portofolio dosen (beban kerja dosen, riwayat mengajar, sertifikasi)', kategori: KATEGORI_LAYANAN[4], status: 'tautan' },
  { id: 'E4', nama: 'Tata Usaha & Keuangan', url: 'https://keuangan.pnj.ac.id/', fungsi: 'Layanan tata usaha & keuangan', kategori: KATEGORI_LAYANAN[4], status: 'tautan' },
  { id: 'E5', nama: 'Kepegawaian', url: 'https://kepegawaian.pnj.ac.id/', fungsi: 'Layanan kepegawaian (terpisah dari SIMPEG)', kategori: KATEGORI_LAYANAN[4], status: 'tautan' },
  // F. Website jurusan
  { id: 'F1', nama: 'Teknik Sipil', url: 'https://sipil.pnj.ac.id/', fungsi: 'Pengumuman, jadwal, info prodi Teknik Sipil', kategori: KATEGORI_LAYANAN[5], status: 'terintegrasi', modul: 'Akademik', jurusan: 'teknik-sipil' },
  { id: 'F2', nama: 'Teknik Mesin', url: 'https://mesin.pnj.ac.id/', fungsi: 'Pengumuman, jadwal, info prodi Teknik Mesin', kategori: KATEGORI_LAYANAN[5], status: 'terintegrasi', modul: 'Akademik', jurusan: 'teknik-mesin' },
  { id: 'F3', nama: 'Teknik Elektro', url: 'https://elektro.pnj.ac.id/', fungsi: 'Pengumuman, jadwal, info prodi Teknik Elektro', kategori: KATEGORI_LAYANAN[5], status: 'terintegrasi', modul: 'Akademik', jurusan: 'teknik-elektro' },
  { id: 'F4', nama: 'Akuntansi', url: 'https://akuntansi.pnj.ac.id/', fungsi: 'Pengumuman, jadwal, info prodi Akuntansi', kategori: KATEGORI_LAYANAN[5], status: 'terintegrasi', modul: 'Akademik', jurusan: 'akuntansi' },
  { id: 'F5', nama: 'Administrasi Niaga', url: 'https://bisnis.pnj.ac.id/', fungsi: 'Pengumuman, jadwal, info prodi Administrasi Niaga', kategori: KATEGORI_LAYANAN[5], status: 'terintegrasi', modul: 'Akademik', jurusan: 'administrasi-niaga' },
  { id: 'F6', nama: 'Teknik Grafika dan Penerbitan', url: 'https://grafika.pnj.ac.id/', fungsi: 'Pengumuman, jadwal, info prodi Grafika', kategori: KATEGORI_LAYANAN[5], status: 'terintegrasi', modul: 'Akademik', jurusan: 'teknik-grafika-dan-penerbitan' },
  { id: 'F7', nama: 'Teknik Informatika dan Komputer', url: 'https://tik.pnj.ac.id/', fungsi: 'Jadwal kuliah, rekap presensi dosen, pedoman Praktik Kerja Lapangan (PKL)/skripsi, himpunan mahasiswa jurusan (HIMATIK)', kategori: KATEGORI_LAYANAN[5], status: 'terintegrasi', modul: 'Akademik', jurusan: 'teknik-informatika-dan-komputer' },
  { id: 'F8', nama: 'Pascasarjana', url: 'https://pascasarjana.pnj.ac.id/', fungsi: 'Info program magister PNJ', kategori: KATEGORI_LAYANAN[5], status: 'terintegrasi', modul: 'Akademik', jurusan: 'pascasarjana' },
  // G. Unit, tata kelola & layanan pendukung
  { id: 'G1', nama: 'UPATIK', url: 'https://upatik.pnj.ac.id/', fungsi: 'Pengelola infrastruktur TI, jaringan, SIM (Sistem Informasi Manajemen), e-learning, helpdesk', kategori: KATEGORI_LAYANAN[6], status: 'tautan' },
  { id: 'G2', nama: 'UTD (Unit Transformasi Digital)', url: 'https://utd.pnj.ac.id/', fungsi: 'Transformasi digital & SIM (Sistem Informasi Manajemen)', kategori: KATEGORI_LAYANAN[6], status: 'tautan' },
  { id: 'G3', nama: 'LSP (Lembaga Sertifikasi Profesi)', url: 'https://lsp.pnj.ac.id/', fungsi: 'Sertifikasi kompetensi mahasiswa & dosen', kategori: KATEGORI_LAYANAN[6], status: 'tautan' },
  { id: 'G4', nama: 'Humas & Keprotokolan', url: 'https://humpro.pnj.ac.id/', fungsi: 'Humas & urusan internasional', kategori: KATEGORI_LAYANAN[6], status: 'tautan' },
  { id: 'G5', nama: 'Kerja Sama', url: 'https://kerjasama.pnj.ac.id/', fungsi: 'Profil & kerja sama pendidikan/industri', kategori: KATEGORI_LAYANAN[6], status: 'tautan' },
  { id: 'G6', nama: 'International', url: 'https://international.pnj.ac.id/', fungsi: 'Urusan internasional', kategori: KATEGORI_LAYANAN[6], status: 'tautan' },
  { id: 'G7', nama: 'BLU (Badan Layanan Umum)', url: 'https://blu.pnj.ac.id/', fungsi: 'Layanan Badan Layanan Umum', kategori: KATEGORI_LAYANAN[6], status: 'tautan' },
  { id: 'G8', nama: 'RTPU', url: 'https://rtpu.pnj.ac.id/', fungsi: 'Pusat unggulan teknologi & produk', kategori: KATEGORI_LAYANAN[6], status: 'tautan' },
  { id: 'G9', nama: 'Kearsipan', url: 'https://arsip.pnj.ac.id/', fungsi: 'Arsip kampus', kategori: KATEGORI_LAYANAN[6], status: 'terintegrasi', modul: 'Dokumen' },
  { id: 'G10', nama: 'LPSE', url: 'https://lpse.pnj.ac.id/', fungsi: 'Layanan pengadaan barang/jasa elektronik', kategori: KATEGORI_LAYANAN[6], status: 'tautan' },
  { id: 'G11', nama: 'The Venue PNJ', url: 'https://thevenue.pnj.ac.id/', fungsi: 'Venue / penyewaan fasilitas kampus', kategori: KATEGORI_LAYANAN[6], status: 'terintegrasi', modul: 'Fasilitas' },
  { id: 'G12', nama: 'SAKIP', url: 'https://sakip.pnj.ac.id/', fungsi: 'Akuntabilitas kinerja instansi pemerintah', kategori: KATEGORI_LAYANAN[6], status: 'tautan' },
  { id: 'G13', nama: 'ZI-WBK/WBBM', url: 'https://zi-wbk.pnj.ac.id/', fungsi: 'Zona integritas menuju WBK/WBBM', kategori: KATEGORI_LAYANAN[6], status: 'tautan' },
  { id: 'G14', nama: 'SPM (Satuan Penjaminan Mutu)', url: 'https://spm.pnj.ac.id/', fungsi: 'Penjaminan mutu, SOP (Prosedur Operasional Standar) akademik', kategori: KATEGORI_LAYANAN[6], status: 'terintegrasi', modul: 'Dokumen' },
  { id: 'G15', nama: 'PPMPP', url: 'https://ppmpp.pnj.ac.id/', fungsi: 'Penjaminan mutu & pengembangan pembelajaran', kategori: KATEGORI_LAYANAN[6], status: 'terintegrasi', modul: 'Dokumen' },
  { id: 'G16', nama: 'UPMP', url: 'https://upmp.pnj.ac.id/', fungsi: 'Peningkatan mutu pembelajaran', kategori: KATEGORI_LAYANAN[6], status: 'terintegrasi', modul: 'Dokumen' },
  { id: 'G17', nama: 'Perencanaan', url: 'https://perencanaan.pnj.ac.id/', fungsi: 'Perencanaan kampus', kategori: KATEGORI_LAYANAN[6], status: 'tautan' },
  { id: 'G18', nama: 'SPI (Satuan Pengawas Internal)', url: 'https://spi.pnj.ac.id/', fungsi: 'Pengawasan internal', kategori: KATEGORI_LAYANAN[6], status: 'tautan' },
  { id: 'G19', nama: 'PUTOI', url: 'https://putoi.pnj.ac.id/', fungsi: 'Unit pendukung penelitian & inovasi', kategori: KATEGORI_LAYANAN[6], status: 'sebagian', modul: 'Repositori' },
  { id: 'G20', nama: 'UPG (Unit Pengembangan)', url: 'https://upg.pnj.ac.id/', fungsi: 'Unit pengembangan', kategori: KATEGORI_LAYANAN[6], status: 'tautan' },
  { id: 'G21', nama: 'Peraturan', url: 'https://peraturan.pnj.ac.id/', fungsi: 'Kumpulan peraturan kampus', kategori: KATEGORI_LAYANAN[6], status: 'terintegrasi', modul: 'Dokumen' },
  { id: 'G22', nama: 'Senat PNJ', url: 'https://senat.pnj.ac.id/', fungsi: 'Ketetapan & kebijakan Senat', kategori: KATEGORI_LAYANAN[6], status: 'terintegrasi', modul: 'Dokumen' },
  // G23 BUKAN duplikat G19 yang tak sengaja: ini entri PUTI (Pusat Unggulan Teknologi & Inovasi)
  // yang belum punya URL sendiri, jadi memakai URL PUTOI (putoi.pnj.ac.id) yang sama.
  // Hitungan direktori tetap 33/8/33 (74 layanan) — jangan hapus atau gabung entri ini.
  { id: 'G23', nama: 'PUTI (Pusat Unggulan Teknologi & Inovasi)', url: 'https://putoi.pnj.ac.id/', fungsi: 'Penelitian & inovasi dosen — memakai situs PUTOI', kategori: KATEGORI_LAYANAN[6], status: 'sebagian', modul: 'Repositori' },
  // H. Eksternal / non-pnj.ac.id yang resmi dipakai
  { id: 'H1', nama: 'SIMLITABMAS', url: 'https://simlitabmas.ristekdikti.go.id/', fungsi: 'Sistem penelitian & pengabdian nasional', kategori: KATEGORI_LAYANAN[7], status: 'tautan' },
  { id: 'H2', nama: 'LAPOR! (KemenPANRB)', url: 'https://www.lapor.go.id/', fungsi: 'Layanan aspirasi & pengaduan rakyat', kategori: KATEGORI_LAYANAN[7], status: 'sebagian', modul: 'Pengaduan' },
  { id: 'H3', nama: 'SISTER Nasional', url: 'https://sister.kemdikbud.go.id/', fungsi: 'Portofolio dosen nasional', kategori: KATEGORI_LAYANAN[7], status: 'tautan' },
  { id: 'H4', nama: 'Media Sosial Resmi PNJ', url: 'https://www.instagram.com/politekniknegerijakarta/', fungsi: 'Pengumuman, tutorial, peringatan phishing via Instagram/YouTube', kategori: KATEGORI_LAYANAN[7], status: 'sebagian', modul: 'Core' },
  { id: 'H5', nama: 'Google Form / Drive', url: 'https://forms.gle/9RnPmp5Y2mGxRppW8', fungsi: 'Pendaftaran event, konfirmasi bayar, usulan koleksi — kini sebagian sudah di SuperPNJ', kategori: KATEGORI_LAYANAN[7], status: 'sebagian', modul: 'Event' },
  { id: 'H6', nama: 'BEM PNJ di Carrd', url: 'https://bempnj.carrd.co/', fungsi: 'Tautan pernyataan sikap BEM', kategori: KATEGORI_LAYANAN[7], status: 'terintegrasi', modul: 'Organisasi' },
]
