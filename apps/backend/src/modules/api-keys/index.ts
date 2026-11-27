// Modul API Keys per-user (kelola kunci API sendiri).
// Plugin: prefix '/api/v1' — resource path '/api-keys'.
// Service publik diekspos dari sini setelah service.ts ada — JANGAN impor
// service di index.ts.
import { Elysia } from 'elysia'
import { apiKeysRoutes } from './routes'

export const apiKeysModule = new Elysia({ name: 'api-keys', prefix: '/api/v1' })
  .use(apiKeysRoutes)
  .as('plugin')
