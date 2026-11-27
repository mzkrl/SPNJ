// Modul I — E-Learning (kursus, materi, kuis, lab).
// Plugin: prefix '/api/v1' — resource paths '/elearning/kursus',
// '/elearning/kursus/{id}/materi', '/elearning/kursus/{id}/kuis',
// '/elearning/kuis/{id}', '/elearning/kuis/{id}/jawab',
// '/elearning/kuis/{id}/hasil', '/elearning/kursus/{id}/lab',
// '/elearning/lab/{id}', '/elearning/lab/{id}/kumpulkan',
// '/elearning/lab/{id}/pengumpulan', '/elearning/pengumpulan/{id}/nilai'.
// Service publik diekspos dari sini setelah service.ts ada — JANGAN impor
// service di index.ts.
import { Elysia } from 'elysia'
import { elearningRoutes } from './routes'

export const elearningModule = new Elysia({ name: 'elearning', prefix: '/api/v1' })
  .use(elearningRoutes)
  .as('plugin')
