// Modul H — Repository (karya_ilmiah).
// Plugin: prefix '/api/v1' — resource paths '/repository/karya',
// '/repository/karya/saya', '/repository/karya/{id}/unduh',
// '/repository/karya/{id}/kurasi'.
// Service publik diekspos dari sini setelah service.ts ada — JANGAN impor
// service di index.ts.
import { Elysia } from 'elysia'
import { repositoryRoutes } from './routes'

export const repositoryModule = new Elysia({ name: 'repository', prefix: '/api/v1' })
  .use(repositoryRoutes)
  .as('plugin')
