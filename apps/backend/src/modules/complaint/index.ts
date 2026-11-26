// Modul C — Complaint (UC-22–UC-26, C101–C106).
// Plugin: new Elysia({ prefix: '/api/v1/laporan' }).
// Routes + validasi + RBAC ada di routes.ts; service di service.ts.
// Upload lampiran HANYA lewat core/upload.ts (magic bytes + nama acak UUID).
import { createComplaintRoutes } from './routes'
import { complaintService } from './service'

export const complaintModule = createComplaintRoutes(complaintService).as('plugin')
