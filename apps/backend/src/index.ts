// SuperPNJ — apps/backend/src/index.ts — entry point (SATU proses Elysia 2).
// Jalan LANGSUNG via `bun run src/index.ts` — JANGAN build-time AOT (bug #2024).
// Definisi app ada di app.ts (tanpa .listen) supaya bun test bisa memakai
// app.handle() tanpa membuka port.
import { app } from './app'
import { env } from './env'
import { log } from './core/logger'

// Putaran 6 — bind LOOPBACK SAJA (bukan *): backend hanya boleh dijangkau
// lewat cloudflared di localhost:3000. Bila SG Tencent suatu saat dibuka
// untuk :3000, bind * akan mengekspos backend langsung ke internet dan
// header CF-Connecting-IP bisa dipalsukan. cloudflared tetap mencapai
// localhost:3000 seperti biasa.
app.listen({ hostname: '127.0.0.1', port: env.port })

log('info', 'SuperPNJ backend jalan', { port: env.port, env: env.nodeEnv })
console.log(`SuperPNJ backend: http://localhost:${env.port} — health: /api/v1/health`)
