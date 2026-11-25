// Modul B — Fasilitas: definisi route (react-router-dom v7, mengikuti App.tsx).
// Dipasang oleh agen induk/orchestrator di App.tsx — SATU baris di luar area ini:
//   import { facilityRoutes } from '@/routes/facility/facilityRoutes'
//   <Routes> … {facilityRoutes} … </Routes>
// (Pekerja Modul B dilarang menyentuh file di luar routes/facility/.)

import { lazy, Suspense } from 'react'
import { Route } from 'react-router-dom'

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
    <Route path="/fasilitas" element={<Wrap><Katalog /></Wrap>} />
    <Route path="/fasilitas/antrean" element={<Wrap><Antrean /></Wrap>} />
    <Route path="/fasilitas/:id" element={<Wrap><Detail /></Wrap>} />
    <Route path="/fasilitas/:id/ajukan" element={<Wrap><Ajukan /></Wrap>} />
    <Route path="/peminjaman" element={<Wrap><PeminjamanSaya /></Wrap>} />
    <Route path="/peminjaman/:id" element={<Wrap><PeminjamanDetail /></Wrap>} />
  </>
)
