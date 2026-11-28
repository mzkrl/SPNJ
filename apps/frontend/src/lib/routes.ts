// SuperPNJ — src/lib/routes.ts — SATU-SATUNYA tempat path URL frontend.
// Dibuat rekonsiliasi 25 Nov 2026 (Keputusan 6): sebelumnya path tersebar
// sebagai literal di ~25 file (App.tsx, AppShell, tiap modul) — termasuk
// tautan MATI yang tidak ada di App.tsx (`/event/pendaftaran-saya`,
// `/event/sertifikat-saya`, `/verifikasi-sertifikat`, `/event/buat`).
// Aturan: SEMUA navigasi (Route path, Link to, navigate()) memakai ROUTES
// atau helper berparameter di bawah — JANGAN tulis literal '/...' baru.
// Jalur kanonik memakai nama Inggris (/facility, /complaint, /organization);
// alias Indonesia (/fasilitas, /pengaduan, /organisasi) tetap terdaftar di
// sini supaya tautan modul lama tetap jalan.

export const ROUTES = {
  root: '/',
  login: '/login',
  admin: '/admin',
  dashboard: '/dashboard',
  calendar: '/calendar',
  profile: '/profile',
  notifikasi: '/notifikasi',
  attend: '/attend',
  verify: '/verify',
  verifyCode: '/verify/:code',
  status: '/status',
  forbidden: '/forbidden',
  health: '/health',
  // Modul A — Akademik
  academic: '/academic',
  academicJadwal: '/academic/jadwal',
  academicKalender: '/academic/kalender',
  academicJadwalUbah: '/academic/jadwal/:id/ubah',
  academicKelas: '/academic/kelas/:kelasId',
  // Modul B — Fasilitas (kanonik + alias Indonesia)
  facility: '/facility',
  facilityAntrean: '/facility/antrean',
  facilityDetail: '/facility/:id',
  facilityAjukan: '/facility/:id/ajukan',
  fasilitas: '/fasilitas',
  fasilitasAntrean: '/fasilitas/antrean',
  fasilitasDetail: '/fasilitas/:id',
  fasilitasAjukan: '/fasilitas/:id/ajukan',
  peminjaman: '/peminjaman',
  peminjamanDetail: '/peminjaman/:id',
  // Modul C — Pengaduan (kanonik + alias Indonesia)
  complaint: '/complaint',
  pengaduan: '/pengaduan',
  pengaduanBaru: '/pengaduan/baru',
  pengaduanDetail: '/pengaduan/:id',
  // Modul D — Organisasi (kanonik + alias Indonesia)
  organization: '/organization',
  organizationProposal: '/organization/proposal',
  organizationDetail: '/organization/:id',
  organizationProkerBaru: '/organization/:id/proker/baru',
  organizationProkerDetail: '/organization/proker/:prokerId',
  organizationProkerProposal: '/organization/proker/:prokerId/proposal',
  organisasi: '/organisasi',
  organisasiProposal: '/organisasi/proposal',
  organisasiDetail: '/organisasi/:id',
  organisasiProkerBaru: '/organisasi/:id/proker/baru',
  organisasiProkerDetail: '/organisasi/proker/:prokerId',
  organisasiProkerProposal: '/organisasi/proker/:prokerId/proposal',
  // Modul E — Event
  event: '/event',
  eventBaru: '/event/baru',
  eventPanitia: '/event/:id/panitia',
  eventRegistrations: '/event/registrasi',
  eventCertificates: '/event/sertifikat',
  // D1/D2 (walkthrough 28 Nov 2026): verifikasi sertifikat HARUS punya route
  // statis sendiri — tanpa ini /event/verifikasi ditangkap /event/:id
  // (EventDetail fetch id "verifikasi" → error uuid) dan
  // /event/sertifikat/verifikasi 404. Komponen sama dengan /verify (publik).
  eventVerifikasi: '/event/verifikasi',
  eventSertifikatVerifikasi: '/event/sertifikat/verifikasi',
  eventDetail: '/event/:id',
  // Modul F — Perpustakaan (kanonik + alias Indonesia)
  library: '/library',
  libraryDetail: '/library/:id',
  libraryLoans: '/library/loans',
  perpustakaan: '/perpustakaan',
  perpustakaanDetail: '/perpustakaan/:id',
  perpustakaanLoans: '/perpustakaan/pinjaman',
  // Modul G — Academia
  academia: '/akademia',
  academiaPresensi: '/akademia/presensi',
  academiaNilai: '/akademia/nilai',
  academiaTranskrip: '/akademia/transkrip',
  academiaEdom: '/akademia/edom',
  academiaWisuda: '/akademia/wisuda',
  // Modul H — Repository
  repository: '/repository',
  repositoryUnggah: '/repository/unggah',
  repositoryDetail: '/repository/:id',
  // Modul I — E-Learning
  elearning: '/elearning',
  // D15 (walkthrough 28 Nov 2026): /e-learning (dengan strip) 404 — alias ke
  // /elearning, dipasang sebagai redirect di App.tsx.
  elearningAlias: '/e-learning',
  elearningKursus: '/elearning/kursus/:id',
  elearningKuis: '/elearning/kuis/:id',
  elearningLab: '/elearning/lab/:id',
  // Wiring Fase 1 — modul baru
  surat: '/surat',
  suratDetail: '/surat/:id',
  beasiswa: '/beasiswa',
  beasiswaDetail: '/beasiswa/:id',
  beasiswaPengajuanSaya: '/beasiswa/pengajuan-saya',
  beasiswaPengajuan: '/beasiswa/pengajuan',
  dokumen: '/dokumen',
  dokumenBaru: '/dokumen/baru',
  dokumenUbah: '/dokumen/:id/ubah',
  dokumenDetail: '/dokumen/:id',
  jurusan: '/jurusan',
  jurusanDetail: '/jurusan/:slug',
  repositoryTik: '/repository/tik',
  // Direktori layanan (Core)
  directory: '/layanan',
} as const

/** Isi placeholder `:param` pada path ROUTES. */
export function route(path: string, params: Record<string, string | number> = {}): string {
  let out = path
  for (const [k, v] of Object.entries(params)) out = out.replace(`:${k}`, encodeURIComponent(String(v)))
  return out
}

// --- Helper berparameter (dipakai Link/navigate, bukan template literal) ---
export const verifyCode = (code: string): string => route(ROUTES.verifyCode, { code })
export const verifyKode = (kode: string): string =>
  `${ROUTES.verify}?kode=${encodeURIComponent(kode)}`
export const academicJadwalUbah = (id: string): string => route(ROUTES.academicJadwalUbah, { id })
export const academicJadwalById = (jadwalId: string): string =>
  `${ROUTES.academicJadwal}?jadwal_id=${encodeURIComponent(jadwalId)}`
export const academicKelas = (kelasId: string): string => route(ROUTES.academicKelas, { kelasId })
export const facilityDetail = (id: string): string => route(ROUTES.facilityDetail, { id })
export const facilityAjukan = (id: string): string => route(ROUTES.facilityAjukan, { id })
export const fasilitasDetail = (id: string): string => route(ROUTES.fasilitasDetail, { id })
export const fasilitasAjukan = (id: string, tanggal?: string): string =>
  route(ROUTES.fasilitasAjukan, { id }) + (tanggal ? `?tanggal=${encodeURIComponent(tanggal)}` : '')
export const fasilitasAjukanSlot = (id: string, tanggal: string, jamMulai: string, jamSelesai: string): string =>
  `${route(ROUTES.fasilitasAjukan, { id })}?tanggal=${encodeURIComponent(tanggal)}&jam_mulai=${encodeURIComponent(jamMulai)}&jam_selesai=${encodeURIComponent(jamSelesai)}`
export const peminjamanDetail = (id: string): string => route(ROUTES.peminjamanDetail, { id })
export const pengaduanDetail = (id: string): string => route(ROUTES.pengaduanDetail, { id })
export const organizationDetail = (id: string): string => route(ROUTES.organizationDetail, { id })
export const organizationProkerBaru = (orgId: string): string =>
  route(ROUTES.organizationProkerBaru, { id: orgId })
export const organizationProkerDetail = (prokerId: string): string =>
  route(ROUTES.organizationProkerDetail, { prokerId })
export const organizationProkerProposal = (prokerId: string): string =>
  route(ROUTES.organizationProkerProposal, { prokerId })
export const organisasiDetail = (id: string): string => route(ROUTES.organisasiDetail, { id })
export const organisasiProkerBaru = (orgId: string): string =>
  route(ROUTES.organisasiProkerBaru, { id: orgId })
export const organisasiProkerDetail = (prokerId: string): string =>
  route(ROUTES.organisasiProkerDetail, { prokerId })
export const organisasiProkerProposal = (prokerId: string): string =>
  route(ROUTES.organisasiProkerProposal, { prokerId })
export const eventDetail = (id: string): string => route(ROUTES.eventDetail, { id })
export const attendEvent = (eventId: string): string =>
  `${ROUTES.attend}?event=${encodeURIComponent(eventId)}`
export const eventPanitia = (id: string): string => route(ROUTES.eventPanitia, { id })
export const libraryDetail = (id: string): string => route(ROUTES.libraryDetail, { id })
export const perpustakaanDetail = (id: string): string =>
  route(ROUTES.perpustakaanDetail, { id })
export const repositoryDetail = (id: string): string => route(ROUTES.repositoryDetail, { id })
export const elearningKursus = (id: string): string => route(ROUTES.elearningKursus, { id })
export const elearningKuis = (id: string): string => route(ROUTES.elearningKuis, { id })
export const elearningLab = (id: string): string => route(ROUTES.elearningLab, { id })
// Wiring Fase 1 — modul baru.
export const suratDetail = (id: string): string => route(ROUTES.suratDetail, { id })
export const beasiswaDetail = (id: string): string => route(ROUTES.beasiswaDetail, { id })
export const dokumenDetail = (id: string): string => route(ROUTES.dokumenDetail, { id })
export const dokumenUbah = (id: string): string => route(ROUTES.dokumenUbah, { id })
export const jurusanDetail = (slug: string): string => route(ROUTES.jurusanDetail, { slug })
