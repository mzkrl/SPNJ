// Modul Access Logs — GET /api/v1/admin/access-logs (read-only).
// Plugin: prefix '/api/v1' — resource path '/admin/access-logs'.
// Service publik diekspos dari sini setelah service.ts ada — JANGAN impor
// service di index.ts.
import { Elysia } from 'elysia'
import { accessLogsRoutes } from './routes'

export const accessLogsModule = new Elysia({ name: 'access-logs', prefix: '/api/v1' })
  .use(accessLogsRoutes)
  .as('plugin')
