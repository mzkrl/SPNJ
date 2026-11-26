// Modul E — Event (UC-34–UC-38, E01–E14).
// Gabungan 3 plugin dari routes.ts — masing-masing membawa prefix sendiri:
//   eventRoutes       -> /api/v1/events      (E01–E10, E12, E14; wajib login)
//   certificateRoutes -> /api/v1/sertifikat  (E11, E13; wajib login)
//   publicEventRoutes -> /api/v1             (GET /public/events + UC-06
//                                              GET /verify/certificate/:kode; tanpa login)
// Prefix LAMA '/api/v1/event' (tunggal, stub) DIPERBAIKI ke '/api/v1/events'
// (jamak, OpenAPI §2.6). app.ts tidak berubah — ia tetap .use(eventModule).
// service.ts milik agen lain; index.ts ini TIDAK menyentuh service.
import { Elysia } from 'elysia'
import { attendanceCheckinRoutes } from './attendance'
import { certificateRoutes, eventRoutes, publicEventRoutes } from './routes'

export const eventModule = new Elysia({ name: 'event' })
  .use(eventRoutes)
  .use(certificateRoutes)
  .use(publicEventRoutes)
  .use(attendanceCheckinRoutes)
  .as('plugin')
