// Modul D — Organization (UC-27–UC-33, D01–D14).
// Plugin Elysia 2 ('plugin'). Prefix `/api/v1` — BUKAN `/api/v1/organizations`:
// OpenAPI §2.5 memakai path Indonesia `/organisasi`, `/proker`,
// `/tugas-proker` yang tidak bisa tinggal di bawah satu prefix resource;
// prefix dipasang di sini supaya URL akhir sama persis dengan OpenAPI.
// (Prefix stub lama `/api/v1/organization` juga bukan path OpenAPI.)
// K-07: proposal ormawa tingkat politeknik — tahap tetap `menunggu_jurusan`,
// UI menjelaskan sebagai "menunggu Wakil Direktur III" (tanpa nilai enum baru).
// Route + validasi + RBAC ada di ./routes.ts; logika bisnis di ./service.ts
// (milik agen lain — lihat asumsi signature di header routes.ts).
import { Elysia } from 'elysia'
import { organizationRoutes } from './routes'

export const organizationModule = new Elysia({ name: 'organization', prefix: '/api/v1' })
  .use(organizationRoutes)
  .as('plugin')
