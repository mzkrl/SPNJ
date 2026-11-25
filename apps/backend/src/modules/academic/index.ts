// Modul A — Academic (UC-08–UC-14, A01–A11).
// Plugin didefinisikan di routes.ts (prefix '/api/v1/academic' — per instruksi
// koordinator; path kanonik OpenAPI /api/v1/... lihat catatan di routes.ts).
// File ini hanya re-export agar app.ts tetap mengimpor `academicModule`.
// Aturan L1–L6: modul ini HANYA boleh membaca tabelnya sendiri + Core
// (calendar/reservations). Jangan impor internal/ modul lain.
export { academicRoutes as academicModule } from './routes'
export { academicRoutes } from './routes'
