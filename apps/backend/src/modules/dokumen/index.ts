// Modul Dokumen — G9 Kearsipan + G14 SPM + G21 Peraturan + G22 Senat.
// Plugin: prefix '/api/v1' — resource paths '/dokumen', '/dokumen/{id}'.
// Service publik diekspos dari sini setelah service.ts ada — JANGAN impor
// service di index.ts.
import { Elysia } from 'elysia'
import { dokumenRoutes } from './routes'

export const dokumenModule = new Elysia({ name: 'dokumen', prefix: '/api/v1' })
  .use(dokumenRoutes)
  .as('plugin')
