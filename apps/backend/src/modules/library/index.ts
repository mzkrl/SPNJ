// Modul F — Perpustakaan (buku, peminjaman_buku, usulan_buku).
// Plugin: prefix '/api/v1' — resource paths '/perpustakaan/buku',
// '/perpustakaan/pinjam', '/perpustakaan/pinjaman', '/perpustakaan/usulan'.
// Service publik diekspos dari sini setelah service.ts ada — JANGAN impor
// service di index.ts.
import { Elysia } from 'elysia'
import { libraryRoutes } from './routes'

export const libraryModule = new Elysia({ name: 'library', prefix: '/api/v1' })
  .use(libraryRoutes)
  .as('plugin')
