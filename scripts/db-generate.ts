// SuperPNJ — scripts/db-generate.ts — scaffold migrasi SQL bernomor baru.
// Skema SuperPNJ SQL-first (panduan §1.1: db/ adalah kontrak kanonik) — TIDAK
// ada skema Drizzle TS, jadi `drizzle-kit generate` TIDAK dipakai; migrasi
// ditulis sebagai SQL bernomor dan dijalankan via `bun run migrate`
// (role superpnj_owner). File yang dibuat: db/migrations/NNN-<slug>.sql
// (UP) + db/migrations/NNN-<slug>.down.sql (rollback).
// Pakai: bun run db:generate -- <slug>
// Contoh: bun run db:generate -- tambah-kolom-telepon
import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const MIGRATIONS = join(import.meta.dir, '..', 'db', 'migrations')
const slug = process.argv[2]
if (!slug || !/^[a-z0-9][a-z0-9_-]*$/.test(slug)) {
  console.error('Pakai: bun run db:generate -- <slug>\nContoh: bun run db:generate -- tambah-kolom-telepon')
  process.exit(1)
}
const nums = readdirSync(MIGRATIONS)
  .map((f) => Number(f.slice(0, 3)))
  .filter((n) => Number.isInteger(n))
const next = String(Math.max(0, ...nums) + 1).padStart(3, '0')
const up = join(MIGRATIONS, `${next}-${slug}.sql`)
const down = join(MIGRATIONS, `${next}-${slug}.down.sql`)
writeFileSync(
  up,
  `-- SuperPNJ — migrasi ${next} (${slug}) — UP\n-- Tulis DDL di sini; jalankan via \`bun run migrate\` (role superpnj_owner).\n-- Patuhi: transaksi tunggal, IF NOT EXISTS bila aman, catat di rumusan §19 bila mengubah skema kanonik.\n`,
)
writeFileSync(
  down,
  `-- SuperPNJ — migrasi ${next} (${slug}) — DOWN (rollback)\n-- Balikkan persis apa yang dilakukan file UP di atas.\n`,
)
console.log(`Migrasi baru:\n  ${up}\n  ${down}`)
