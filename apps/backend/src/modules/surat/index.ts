// Modul B7 — Surat Keterangan (surat_keterangan).
// Plugin: prefix '/api/v1' — resource paths '/surat', '/surat/me',
// '/surat/{id}', '/surat/{id}/putuskan', '/surat/{id}/unduh'.
// Service publik diekspos dari sini setelah service.ts ada — JANGAN impor
// service di index.ts.
import { Elysia } from 'elysia'
import { suratRoutes } from './routes'

export const suratModule = new Elysia({ name: 'surat', prefix: '/api/v1' })
  .use(suratRoutes)
  .as('plugin')
