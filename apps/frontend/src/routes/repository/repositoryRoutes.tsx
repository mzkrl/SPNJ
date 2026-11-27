// Modul H — Repository: definisi route (react-router-dom v7, mengikuti App.tsx).
// Dipasang di App.tsx — SATU baris di luar area ini:
//   import { repositoryRoutes } from '@/routes/repository/repositoryRoutes'
//   <Routes> … {repositoryRoutes} … </Routes>
//
// CATATAN: path ditulis LITERAL di sini (bukan ROUTES.* dari lib/routes.ts)
// karena kunci ROUTES.repository belum ada — koordinator menambahkannya
// saat wiring (lib/routes.ts + App.tsx + AppShell.tsx) dan boleh memindahkan
// path-path ini ke ROUTES saat itu.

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
