// Modul G — Academia (presensi, nilai, edom, wisuda).
// Plugin: prefix '/api/v1' — resource paths '/akademia/presensi',
// '/akademia/nilai', '/akademia/transkrip', '/akademia/edom',
// '/akademia/wisuda'.
// Service publik diekspos dari sini setelah service.ts ada — JANGAN impor
// service di index.ts.
import { Elysia } from 'elysia'
import { academiaRoutes } from './routes'

export const academiaModule = new Elysia({ name: 'academia', prefix: '/api/v1' })
  .use(academiaRoutes)
  .as('plugin')
