// Modul I — E-Learning: definisi route (react-router-dom v7, mengikuti App.tsx).
// Dipasang di App.tsx — SATU baris di luar area ini:
//   import { elearningRoutes } from '@/routes/elearning/elearningRoutes'
//   <Routes> … {elearningRoutes} … </Routes>

import { lazy, Suspense } from 'react'
import { Route } from 'react-router-dom'
import { ROUTES } from '@/lib/routes'

const Kursus = lazy(() => import('./Kursus'))
const Kuis = lazy(() => import('./Kuis'))
const Lab = lazy(() => import('./Lab'))

function Wrap({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p className="p-6">Memuat…</p>}>{children}</Suspense>
}

export const elearningRoutes = (
  <>
    <Route path={ROUTES.elearning} element={<Wrap><Kursus /></Wrap>} />
    <Route path={ROUTES.elearningKursus} element={<Wrap><Kursus /></Wrap>} />
    <Route path={ROUTES.elearningKuis} element={<Wrap><Kuis /></Wrap>} />
    <Route path={ROUTES.elearningLab} element={<Wrap><Lab /></Wrap>} />
  </>
)
