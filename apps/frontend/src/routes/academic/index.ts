// SuperPNJ — routes/academic/index.ts — barrel + tabel route Modul A.
// File ini TIDAK me-wire route ke App: App.tsx ada di luar area kerja
// (routes/academic/) dan tidak boleh disentuh pekerja modul ini.
// Koordinator / pemilik App: salin entri ACADEMIC_ROUTES ke <Routes> di
// App.tsx (contoh di README.md), lazy seperti HealthPage.

export { default as JadwalPage } from './JadwalPage'
export { default as KelasDetailPage } from './KelasDetailPage'
export { default as UbahJadwalPage } from './UbahJadwalPage'
export { default as KalenderPage } from './KalenderPage'
export { academicApi } from './api'
export * from './types'

export const ACADEMIC_ROUTES = [
  { path: '/academic/jadwal', title: 'Jadwal Kuliah', component: 'JadwalPage' },
  { path: '/academic/jadwal/:id/ubah', title: 'Ubah Jadwal', component: 'UbahJadwalPage' },
  { path: '/academic/kelas/:kelasId', title: 'Detail Kelas', component: 'KelasDetailPage' },
  { path: '/academic/kalender', title: 'Kalender Akademik', component: 'KalenderPage' },
] as const
