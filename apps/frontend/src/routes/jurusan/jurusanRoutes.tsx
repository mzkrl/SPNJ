// Modul Jurusan (F1–F8) — definisi route (react-router-dom v7, mengikuti
// routes/library/libraryRoutes.tsx).
// Dipasang di App.tsx — SATU baris di luar area ini (lihat laporan wiring):
//   import { jurusanRoutes } from '@/routes/jurusan/jurusanRoutes'
//   <Routes> … {jurusanRoutes} … </Routes>
//
// Path ditulis literal di sini (bukan ROUTES) karena
// apps/frontend/src/lib/routes.ts milik bersama — koordinator yang menambahkan
// ROUTES.jurusan / ROUTES.jurusanDetail, lalu file ini diganti memakai ROUTES.

import { lazy, Suspense } from 'react'
import { Route } from 'react-router-dom'
import { JURUSAN_DETAIL_PATTERN, JURUSAN_LIST_PATH } from './data'

const JurusanList = lazy(() => import('./JurusanList'))
const JurusanDetail = lazy(() => import('./JurusanDetail'))

function Wrap({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p className="p-6">Memuat…</p>}>{children}</Suspense>
}

export const jurusanRoutes = (
  <>
    <Route path={JURUSAN_LIST_PATH} element={<Wrap><JurusanList /></Wrap>} />
    <Route
      path={JURUSAN_DETAIL_PATTERN}
      element={<Wrap><JurusanDetail /></Wrap>}
    />
  </>
)
