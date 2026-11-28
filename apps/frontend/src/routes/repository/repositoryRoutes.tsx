// Modul H — Repository: definisi route (react-router-dom v7, mengikuti App.tsx).
// Dipasang di App.tsx — SATU baris di luar area ini:
//   import { repositoryRoutes } from '@/routes/repository/repositoryRoutes'
//   <Routes> … {repositoryRoutes} … </Routes>
//
// CATATAN: path ditulis LITERAL di sini (bukan ROUTES.* dari lib/routes.ts)
// sesuai desain modul — registrasi Route per modul memakai literal.
// Kunci ROUTES.repository / repositoryUnggah / repositoryDetail SUDAH ADA
// (lib/routes.ts) dan dipakai navigasi (App.tsx + AppShell.tsx).

import { lazy, Suspense } from 'react'
import { Route } from 'react-router-dom'

const Katalog = lazy(() => import('./Katalog'))
const Detail = lazy(() => import('./Detail'))
const Unggah = lazy(() => import('./Unggah'))
// Wiring Fase 1 — Koleksi TIK (D4).
const TikCollection = lazy(() => import('./TikCollection'))

function Wrap({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p className="p-6">Memuat…</p>}>{children}</Suspense>
}

export const repositoryRoutes = (
  <>
    <Route path="/repository" element={<Wrap><Katalog /></Wrap>} />
    <Route path="/repository/unggah" element={<Wrap><Unggah /></Wrap>} />
    {/* Wiring Fase 1 — /repository/tik SEBELUM /repository/:id. */}
    <Route path="/repository/tik" element={<Wrap><TikCollection /></Wrap>} />
    <Route path="/repository/:id" element={<Wrap><Detail /></Wrap>} />
  </>
)
