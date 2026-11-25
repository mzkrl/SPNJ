// SuperPNJ — apps/backend/src/index.ts — entry point (SATU proses Elysia 2).
// Jalan LANGSUNG via `bun run src/index.ts` — JANGAN build-time AOT (bug #2024).
// Definisi app ada di app.ts (tanpa .listen) supaya bun test bisa memakai
// app.handle() tanpa membuka port.
import { app } from './app'
import { env } from './env'
import { log } from './core/logger'

app.listen(env.port)

log('info', 'SuperPNJ backend jalan', { port: env.port, env: env.nodeEnv })
console.log(`SuperPNJ backend: http://localhost:${env.port} — health: /api/v1/health`)
