// Modul C2 — Beasiswa (beasiswa, pengajuan_beasiswa).
// Plugin: prefix '/api/v1' — resource paths '/beasiswa',
// '/beasiswa/pengajuan/me', '/beasiswa/pengajuan',
// '/beasiswa/pengajuan/{id}/putuskan'.
// Service publik diekspos dari sini setelah service.ts ada — JANGAN impor
// service di index.ts.
import { Elysia } from 'elysia'
import { beasiswaRoutes } from './routes'

export const beasiswaModule = new Elysia({ name: 'beasiswa', prefix: '/api/v1' })
  .use(beasiswaRoutes)
  .as('plugin')
