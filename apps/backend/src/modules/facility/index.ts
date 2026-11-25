// Modul B — Facility (UC-15–UC-21, B01–B12).
// Plugin: prefix '/api/v1' — resource paths '/fasilitas' + '/peminjaman'
// mengikuti kontrak OpenAPI §2.3 (B01–B12).
//
// PENYIMPANGAN dari instruksi tugas: instruksi menyebut prefix
// '/api/v1/facility'. Prefix itu TIDAK dipakai — dengan prefix itu semua
// URL menjadi /api/v1/facility/fasilitas, /api/v1/facility/peminjaman,
// dst., yang melanggar kontrak OpenAPI dan membuat frontend 404.
// Prefix '/api/v1' di sini TERBUKTI bekerja: prefix plugin induk berlaku
// ke routes dari .use() (diuji runtime dengan Elysia 2.0.0-rc.4).
// Route lama '/_stub' DIHAPUS — digantikan 12 endpoint nyata di routes.ts.
// Cek bentrok HANYA lewat service (yang memakai core/reservations.ts —
// satu tabel room_reservations + EXCLUDE USING gist); jangan SELECT manual
// ke tabel modul lain (L1). Service publik + events diekspos dari sini
// setelah service.ts (agen lain) ada — JANGAN impor service di index.ts.
import { Elysia } from 'elysia'
import { facilityRoutes } from './routes'

export const facilityModule = new Elysia({ name: 'facility', prefix: '/api/v1' })
  .use(facilityRoutes)
  .as('plugin')
