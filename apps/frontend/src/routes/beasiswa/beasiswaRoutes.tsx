// Modul C2 — Beasiswa: definisi route (react-router-dom v7, mengikuti App.tsx).
// Dipasang di App.tsx — SATU baris di luar area ini:
//   import { beasiswaRoutes } from '@/routes/beasiswa/beasiswaRoutes'
//   <Routes> … {beasiswaRoutes} … </Routes>
//
// CATATAN: path ditulis literal di sini (bukan ROUTES.*) karena entri
// ROUTES.beasiswa / beasiswaDetail / beasiswaPengajuanSaya /
// beasiswaPengajuan belum ada di apps/frontend/src/lib/routes.ts —
// pemilik wiring menambahkannya (lihat laporan wiring), lalu file ini
// boleh dialihkan ke ROUTES.* supaya konsisten dengan modul lain.

import { lazy, Suspense } from 'react'
import { Route } from 'react-router-dom'

const Daftar = lazy(() => import('./Daftar'))
const Detail = lazy(() => import('./Detail'))
const PengajuanSaya = lazy(() => import('./PengajuanSaya'))
const DaftarPengajuan = lazy(() => import('./DaftarPengajuan'))

function Wrap({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p className="p-6">Memuat…</p>}>{children}</Suspense>
}

/** Path Modul C2 — cerminkan ke ROUTES di lib/routes.ts saat wiring. */
export const BEASISWA_PATHS = {
  daftar: '/beasiswa',
  detail: '/beasiswa/:id',
  pengajuanSaya: '/beasiswa/pengajuan-saya',
  pengajuan: '/beasiswa/pengajuan',
} as const

export const beasiswaDetail = (id: string): string => `/beasiswa/${encodeURIComponent(id)}`

export const beasiswaRoutes = (
  <>
    <Route path={BEASISWA_PATHS.daftar} element={<Wrap><Daftar /></Wrap>} />
    <Route path={BEASISWA_PATHS.detail} element={<Wrap><Detail /></Wrap>} />
    <Route path={BEASISWA_PATHS.pengajuanSaya} element={<Wrap><PengajuanSaya /></Wrap>} />
    <Route path={BEASISWA_PATHS.pengajuan} element={<Wrap><DaftarPengajuan /></Wrap>} />
  </>
)
