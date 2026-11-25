// Modul B — Fasilitas: definisi route (react-router-dom v7, mengikuti App.tsx).
// Dipasang oleh agen induk/orchestrator di App.tsx — SATU baris di luar area ini:
//   import { facilityRoutes } from '@/routes/facility/facilityRoutes'
//   <Routes> … {facilityRoutes} … </Routes>
// (Pekerja Modul B dilarang menyentuh file di luar routes/facility/.)

import { lazy, Suspense } from 'react'
import { Route } from 'react-router-dom'
import { ROUTES } from '@/lib/routes'

const Katalog = lazy(() => import('./Katalog'))
const Detail = lazy(() => import('./Detail'))
const Ajukan = lazy(() => import('./Ajukan'))
const PeminjamanSaya = lazy(() => import('./PeminjamanSaya'))
const PeminjamanDetail = lazy(() => import('./PeminjamanDetail'))
const Antrean = lazy(() => import('./Antrean'))

function Wrap({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p className="p-6">Memuat…</p>}>{children}</Suspense>
}

export const facilityRoutes = (
  <>
    <Route path={ROUTES.fasilitas} element={<Wrap><Katalog /></Wrap>} />
    <Route path={ROUTES.fasilitasAntrean} element={<Wrap><Antrean /></Wrap>} />
    <Route path={ROUTES.fasilitasDetail} element={<Wrap><Detail /></Wrap>} />
    <Route path={ROUTES.fasilitasAjukan} element={<Wrap><Ajukan /></Wrap>} />
    <Route path={ROUTES.peminjaman} element={<Wrap><PeminjamanSaya /></Wrap>} />
    <Route path={ROUTES.peminjamanDetail} element={<Wrap><PeminjamanDetail /></Wrap>} />
  </>
)
