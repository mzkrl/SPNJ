// Modul F — Perpustakaan: definisi route (react-router-dom v7, mengikuti App.tsx).
// Dipasang di App.tsx — SATU baris di luar area ini:
//   import { libraryRoutes } from '@/routes/library/libraryRoutes'
//   <Routes> … {libraryRoutes} … </Routes>

import { lazy, Suspense } from 'react'
import { Route } from 'react-router-dom'
import { ROUTES } from '@/lib/routes'

const Katalog = lazy(() => import('./Katalog'))
const Detail = lazy(() => import('./Detail'))
const PinjamanSaya = lazy(() => import('./PinjamanSaya'))

function Wrap({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p className="p-6">Memuat…</p>}>{children}</Suspense>
}

export const libraryRoutes = (
  <>
    <Route path={ROUTES.library} element={<Wrap><Katalog /></Wrap>} />
    <Route path={ROUTES.libraryDetail} element={<Wrap><Detail /></Wrap>} />
    <Route path={ROUTES.libraryLoans} element={<Wrap><PinjamanSaya /></Wrap>} />
    <Route path={ROUTES.perpustakaan} element={<Wrap><Katalog /></Wrap>} />
    <Route path={ROUTES.perpustakaanDetail} element={<Wrap><Detail /></Wrap>} />
    <Route path={ROUTES.perpustakaanLoans} element={<Wrap><PinjamanSaya /></Wrap>} />
  </>
)
