// SuperPNJ — routes/complaint/routes.tsx — wiring route Modul C.
// Dipasang koordinator di App.tsx (file itu DI LUAR area Modul C):
//   const ComplaintRoutes = lazy(() => import('@/routes/complaint/routes'))
//   <Route path="/pengaduan/*" element={<ComplaintRoutes />} />
// Rute:
//   /pengaduan          → daftar (C-02/C-03/C-06, judul ikut peran aktif)
//   /pengaduan/baru     → form buat laporan (C-01)
//   /pengaduan/:id      → detail + timeline + triase (C-02/C-03/C-04/C-05/C-06)
import { Route, Routes } from 'react-router-dom'
import { CreatePage } from './CreatePage'
import { DetailPage } from './DetailPage'
import { ListPage } from './ListPage'

export default function ComplaintRoutes() {
  return (
    <Routes>
      <Route index element={<ListPage />} />
      <Route path="baru" element={<CreatePage />} />
      <Route path=":id" element={<DetailPage />} />
    </Routes>
  )
}
