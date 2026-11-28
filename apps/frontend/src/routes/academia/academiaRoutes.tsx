// Modul G — Academia: definisi route (react-router-dom v7, mengikuti App.tsx).
// Dipasang di App.tsx — SATU baris di luar area ini:
//   import { academiaRoutes } from '@/routes/academia/academiaRoutes'
//   <Routes> … {academiaRoutes} … </Routes>
// Path Route memakai string literal (bukan ROUTES di @/lib/routes) karena
// lib/routes.ts di luar area modul ini — pemilik wiring boleh memindahkan
// keempat path ini ke ROUTES bila mau. Redirect /akademia sudah memakai
// ROUTES.academiaNilai (putaran 16).

import { lazy, Suspense } from 'react'
import { Navigate, Route } from 'react-router-dom'
import { ROUTES } from '@/lib/routes'

const Presensi = lazy(() => import('./Presensi'))
const Nilai = lazy(() => import('./Nilai'))
const Edom = lazy(() => import('./Edom'))
const Wisuda = lazy(() => import('./Wisuda'))

function Wrap({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p className="p-6">Memuat…</p>}>{children}</Suspense>
}

export const academiaRoutes = (
  <>
    <Route path="/akademia" element={<Navigate to={ROUTES.academiaNilai} replace />} />
    <Route path="/akademia/presensi" element={<Wrap><Presensi /></Wrap>} />
    <Route path="/akademia/nilai" element={<Wrap><Nilai /></Wrap>} />
    <Route path="/akademia/transkrip" element={<Wrap><Nilai /></Wrap>} />
    <Route path="/akademia/edom" element={<Wrap><Edom /></Wrap>} />
    <Route path="/akademia/wisuda" element={<Wrap><Wisuda /></Wrap>} />
  </>
)
