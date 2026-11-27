// Modul B7 — Surat Keterangan: definisi route (react-router-dom v7,
// mengikuti App.tsx).
// Dipasang di App.tsx — SATU baris di luar area ini:
//   import { suratRoutes } from '@/routes/surat/suratRoutes'
//   <Routes> … {suratRoutes} … </Routes>
// Path memakai string literal (bukan ROUTES di @/lib/routes) karena
// lib/routes.ts di luar area modul ini — pemilik wiring boleh memindahkan
// kedua path ini ke ROUTES bila mau.

import { lazy, Suspense } from 'react'
import { Route } from 'react-router-dom'

const Surat = lazy(() => import('./Surat'))
const SuratDetail = lazy(() => import('./SuratDetail'))

function Wrap({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p className="p-6">Memuat…</p>}>{children}</Suspense>
}

export const suratRoutes = (
  <>
    <Route path="/surat" element={<Wrap><Surat /></Wrap>} />
    <Route path="/surat/:id" element={<Wrap><SuratDetail /></Wrap>} />
  </>
)
