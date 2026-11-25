// Modul A — Academic (UC-08–UC-14, A01–A11).
// Route didefinisikan sekali di routes.ts (factory buildAcademicRoutes),
// dipasang di DUA prefix (DEVIASI D1, OpenAPI §2.2): '/api/v1/academic'
// (path terpasang lama) DAN '/api/v1' (path kanonik: /jadwal-kuliah,
// /tugas, /pengumuman, ...). File ini menggabungkan keduanya agar app.ts
// tetap mengimpor satu `academicModule`.
// Aturan L1–L6: modul ini HANYA boleh membaca tabelnya sendiri + Core
// (calendar/reservations). Jangan impor internal/ modul lain.
import { Elysia } from 'elysia'
import { academicCanonicalRoutes, academicRoutes } from './routes'

export const academicModule = new Elysia({ name: 'academic-module' })
  .use(academicRoutes)
  .use(academicCanonicalRoutes)
export { academicRoutes } from './routes'
