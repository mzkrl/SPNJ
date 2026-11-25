// SuperPNJ — env.ts — baca + validasi .env SEKALI saat start.
// Fail-fast: env wajib hilang -> throw saat import, aplikasi tidak jalan
// sama sekali (lebih baik crash di start daripada gagal diam-diam di demo).
// JANGAN baca Bun.env di tengah handler — semua env lewat objek ini.
// JANGAN nilai default untuk secret. Secret TIDAK PERNAH masuk bundle
// frontend (tanpa prefix VITE_).

const required = [
  'DATABASE_URL',
  'MINIO_ENDPOINT',
  'MINIO_BUCKET',
  'MINIO_ACCESS_KEY',
  'MINIO_SECRET_KEY',
  'STATUS_KEY',
  'APP_ORIGIN',
  'NODE_ENV',
] as const

function mustGet(name: string): string {
  const v = Bun.env[name]
  if (!v) throw new Error(`ENV wajib hilang: ${name} — isi .env (lihat .env.example)`)
  return v
}

for (const name of required) mustGet(name)

// NODE_ENV hanya tiga nilai yang dikenal proyek ini (typo = fail-fast).
const nodeEnv = mustGet('NODE_ENV')
if (nodeEnv !== 'development' && nodeEnv !== 'test' && nodeEnv !== 'production') {
  throw new Error(`NODE_ENV tidak dikenal: ${nodeEnv} — pakai development, test, atau production`)
}

// Seed-reset key: nama kanonik SEED_RESET_KEY. SEED_RESET_API_KEY diterima
// sebagai alias lama (dipakai .env.example + core/seed.ts yang sudah ada)
// supaya .env VPS yang lama tetap jalan. Salah satu WAJIB ada, minimal
// 32 karakter acak — bila kosong/pendek, fail-fast saat start (bukan
// fail-closed diam-diam). Key dibuat: openssl rand -hex 32.
const seedResetKey = Bun.env.SEED_RESET_KEY ?? Bun.env.SEED_RESET_API_KEY ?? ''
if (!seedResetKey) {
  throw new Error('ENV wajib hilang: SEED_RESET_KEY — isi .env (lihat .env.example)')
}
if (seedResetKey.length < 32) {
  throw new Error('SEED_RESET_KEY terlalu pendek (minimal 32 karakter acak)')
}

// Discord webhook OPSIONAL (alert OBS-03). Bila diisi, harus URL webhook
// Discord yang valid; bila kosong, alert dimatikan (bukan error).
const discordWebhookUrl = Bun.env.DISCORD_WEBHOOK_URL ?? ''
if (discordWebhookUrl && !/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(discordWebhookUrl)) {
  throw new Error('DISCORD_WEBHOOK_URL bukan URL webhook Discord yang valid')
}

export const env = {
  databaseUrl: mustGet('DATABASE_URL'),
  minioEndpoint: mustGet('MINIO_ENDPOINT'),
  minioBucket: mustGet('MINIO_BUCKET'),
  minioAccessKey: mustGet('MINIO_ACCESS_KEY'),
  minioSecretKey: mustGet('MINIO_SECRET_KEY'),
  port: Number(Bun.env.PORT ?? 3000),
  nodeEnv,
  appOrigin: mustGet('APP_ORIGIN'),
  frontendOrigin: Bun.env.FRONTEND_ORIGIN ?? '',
  seedResetApiKey: seedResetKey,
  allowSeedReset: Bun.env.ALLOW_SEED_RESET === '1',
  discordWebhookUrl,
  statusKey: mustGet('STATUS_KEY'),
} as const
