// Modul Dokumen: definisi route (react-router-dom v7, mengikuti App.tsx).
// Dipasang di App.tsx — SATU baris di luar area ini:
//   import { dokumenRoutes } from '@/routes/dokumen/dokumenRoutes'
//   <Routes> … {dokumenRoutes} … </Routes>
//
// CATATAN: path ditulis LITERAL di sini (bukan ROUTES.* dari lib/routes.ts)
// — penyimpangan konvensi yang didokumentasikan: registrasi Route memakai
// path literal sesuai desain modul; ROUTES.dokumen dkk. sudah ada di
// lib/routes.ts dan dipakai semua navigasi Link/navigate.
// Route '/dokumen/baru' dan '/dokumen/:id/ubah' didaftar SEBELUM '/dokumen/:id'
// supaya 'baru'/'ubah' tidak ditangkap parameter dinamis.

import { lazy, Suspense } from 'react'
import { Route } from 'react-router-dom'

const Daftar = lazy(() => import('./Daftar'))
const Detail = lazy(() => import('./Detail'))
const FormDokumen = lazy(() => import('./FormDokumen'))

function Wrap({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p className="p-6">Memuat…</p>}>{children}</Suspense>
}

export const dokumenRoutes = (
  <>
    <Route path="/dokumen" element={<Wrap><Daftar /></Wrap>} />
    <Route path="/dokumen/baru" element={<Wrap><FormDokumen /></Wrap>} />
    <Route path="/dokumen/:id/ubah" element={<Wrap><FormDokumen /></Wrap>} />
    <Route path="/dokumen/:id" element={<Wrap><Detail /></Wrap>} />
  </>
)
