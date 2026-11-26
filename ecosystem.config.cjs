// SuperPNJ — PM2 ecosystem (lokal, VM Ubuntu ini).
// Backend dijalankan dengan interpreter Bun (Elysia 2 tidak jalan di Node).
// Frontend dijalankan sebagai `vite preview` (butuh `bun run build:frontend` dulu).
// Pakai: bun run start:pm2 | bun run status:pm2 | bun run logs:pm2 | bun run stop:pm2
// PM2 daemon + log hidup di ~/.pm2 (di luar repo — VM restart = PM2 mati, start ulang).
// Semua nilai env dibaca backend dari sprint0/.env (dockerized :5434/:9002).
module.exports = {
  apps: [
    {
      name: 'superpnj-api',
      script: 'apps/backend/src/index.ts',
      interpreter: 'bun',
      cwd: '/home/hatch/workspace/hackathon-csfest-2026/sprint0',
      autorestart: true,
      watch: false,
      max_memory_restart: '256M',
      out_file: '/home/hatch/workspace/hackathon-csfest-2026/sprint0/local/pm2-api-out.log',
      error_file: '/home/hatch/workspace/hackathon-csfest-2026/sprint0/local/pm2-api-error.log',
      env: { NODE_ENV: 'development', PORT: '3000' },
    },
    {
      name: 'superpnj-web',
      script: 'bun',
      args: 'run preview -- --host 127.0.0.1 --port 4173',
      interpreter: 'none',
      cwd: '/home/hatch/workspace/hackathon-csfest-2026/sprint0/apps/frontend',
      autorestart: true,
      watch: false,
      max_memory_restart: '256M',
      out_file: '/home/hatch/workspace/hackathon-csfest-2026/sprint0/local/pm2-web-out.log',
      error_file: '/home/hatch/workspace/hackathon-csfest-2026/sprint0/local/pm2-web-error.log',
      env: { NODE_ENV: 'development' },
    },
  ],
};
