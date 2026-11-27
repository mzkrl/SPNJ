// SuperPNJ — scripts/gate-db.ts — gate "Postgres harus hidup" untuk
// `bun run test` (putaran 8, LOW-1; DIPERKERAS putaran 9, LOW-1).
// Dijalankan: `bun scripts/gate-db.ts` (dipanggil script "test" package.json
// SEBELUM `bun test`). Keluar 0 bila Postgres merespons di host:port
// DATABASE_URL yang akan dipakai `bun test` DAN database/role/kredensial
// itu sungguh bisa dipakai (`SELECT 1` berhasil); keluar 1 + pesan jelas
// bila tidak — supaya test DB tidak diam-diam SKIP / gagal tanpa arti dan
// suite terlihat hijau palsu.
//
// Putaran 9: gate LAMA hanya TCP-connect — Postgres hidup tapi database
// `superpnj_test` tidak ada / role hilang / auth gagal tetap LOLOS, lalu
// test gagal/skip tanpa pesan jelas. Kini gate membuka koneksi Postgres
// SUNGGUHAN (postgres.js, `SELECT 1`, max 1 koneksi, connect_timeout 2 dtk
// + batas keras 5 dtk) dengan DATABASE_URL yang sama seperti test, dan
// membedakan: tidak merespons / database tidak ada (3D000) / auth atau
// role ditolak (28P01/28000) / gagal lain. URL TIDAK PERNAH dicetak
// (memuat password) — hanya host:port + label sumber seperti sebelumnya.
//
// DATABASE_URL yang dicek adalah yang AKAN DIPAKAI `bun test`, dengan
// meniru ekspansi shell di script "test" package.json:
//   `DATABASE_URL=${DATABASE_URL:-<default-dengan-SUPERPNJ_TEST_PGPORT>}`
//   - env DATABASE_URL terisi -> dipakai (seperti `${VAR:-...}` di shell).
//   - bila tidak -> default dari script, dengan `${SUPERPNJ_TEST_PGPORT:-5432}`
//     diekspansi dari env (jadi `SUPERPNJ_TEST_PGPORT=5434 bun run test`
//     dicek ke 5434, bukan 5432 — gate TIDAK BOLEH memblokirnya).
// Gate membaca package.json (bukan env saja) supaya selalu memeriksa URL
// yang benar-benar akan dipakai `bun test`, sekalipun shell mengekspor
// DATABASE_URL lain. URL TIDAK PERNAH dicetak (memuat password).
//
// PENTING — pemanggilan HARUS `bun --env-file=/dev/null scripts/gate-db.ts`
// (seperti di script "test"): Bun MEMUAT .env otomatis ke process.env,
// dan .env repo ini berisi DATABASE_URL demo (127.0.0.1:5434/superpnj).
// Tanpa --env-file=/dev/null, gate melihat DATABASE_URL .env itu (5434,
// hidup) padahal `bun test` nanti memakai 5432 (mati) — gate lolos
// palsu. `--env-file=/dev/null` mematikan pemuatan .env sehingga
// process.env.DATABASE_URL di sini HANYA berasal dari shell yang
// mengekspornya — persis seperti yang dilihat ekspansi shell script "test".
// (Diverifikasi 28 Nov 2026: `bun run` TIDAK meneruskan .env ke shell
// script — DATABASE_URL unset di shell script — tapi `bun -e` / proses
// Bun biasa MEMUAT .env.)
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import postgres from 'postgres'

const PKG_PATH = join(import.meta.dir, '..', 'package.json')
const DEFAULT_HOST = '127.0.0.1'
const DEFAULT_PORT = 5432
const CONNECT_TIMEOUT_S = 2
const HARD_TIMEOUT_MS = 5000

/** Ekspansi `${VAR:-default}` generik (satu level, cukup untuk script "test"). */
function expandDefaults(s: string): string {
  return s.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*):-([^}]*)\}/g, (_, name: string, def: string) => {
    const v = process.env[name]
    return v !== undefined && v !== '' ? v : def
  })
}

/** Ambil isi `${DATABASE_URL:-...}` dari script "test" package.json. */
function extractTestDefault(script: string): string | null {
  const marker = '${DATABASE_URL:-'
  const start = script.indexOf(marker)
  if (start === -1) return null
  let depth = 1
  let i = start + marker.length
  for (; i < script.length; i++) {
    const ch = script[i]
    if (ch === '$' && script[i + 1] === '{') {
      depth++
      i++
    } else if (ch === '}') {
      depth--
      if (depth === 0) return script.slice(start + marker.length, i)
    }
  }
  return null
}

function databaseUrl(): { url: string | null; source: string } {
  // `${DATABASE_URL:-...}` di shell: env menang atas default script.
  if (process.env.DATABASE_URL) return { url: process.env.DATABASE_URL, source: 'env DATABASE_URL' }
  try {
    const pkg = JSON.parse(readFileSync(PKG_PATH, 'utf8')) as { scripts?: { test?: string } }
    const script = pkg.scripts?.test ?? ''
    const def = extractTestDefault(script)
    if (def) return { url: expandDefaults(def), source: 'script "test" package.json' }
    const m = script.match(/DATABASE_URL=([^\s'"]+)/)
    if (m) return { url: m[1]!, source: 'script "test" package.json' }
  } catch {
    // Fallback di bawah (default) — gate tidak boleh mati karena
    // package.json tidak terbaca.
  }
  return { url: null, source: 'default 127.0.0.1:5432' }
}

function hostPort(url: string | null): { host: string; port: number } {
  if (!url) return { host: DEFAULT_HOST, port: DEFAULT_PORT }
  try {
    const u = new URL(url)
    return { host: u.hostname || DEFAULT_HOST, port: u.port ? Number(u.port) : DEFAULT_PORT }
  } catch {
    return { host: DEFAULT_HOST, port: DEFAULT_PORT }
  }
}

type CheckResult =
  | { ok: true }
  | { ok: false; kind: 'unreachable' | 'no-database' | 'auth' | 'other'; code?: string }

/**
 * Koneksi Postgres sungguhan dengan DATABASE_URL yang akan dipakai test:
 * `SELECT 1` membuktikan host hidup + database ada + role/kredensial sah.
 * Hanya 1 koneksi, connect_timeout 2 dtk + batas keras 5 dtk supaya gate
 * tidak menggantung bila TCP di-blackhole.
 */
async function checkDatabase(url: string): Promise<CheckResult> {
  // Konstruktor postgres() bisa throw SINKRON (URL malformed — postgres.js
  // melempar TypeError yang pesannya MEMUAT URL lengkap incl. password).
  // Tangkap di sini dan ubah jadi hasil bersih — JANGAN PERNAH biarkan
  // error mentah (beserta URL-nya) lolos ke stderr.
  let sql: ReturnType<typeof postgres>
  try {
    sql = postgres(url, { max: 1, connect_timeout: CONNECT_TIMEOUT_S })
  } catch {
    return { ok: false, kind: 'other', code: 'INVALID_URL' }
  }
  try {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(Object.assign(new Error('gate timeout'), { code: 'ETIMEDOUT' })), HARD_TIMEOUT_MS),
    )
    await Promise.race([sql`SELECT 1`, timeout])
    return { ok: true }
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code === '3D000') return { ok: false, kind: 'no-database', code }
    if (code === '28P01' || code === '28000') return { ok: false, kind: 'auth', code }
    if (
      code === 'ECONNREFUSED' ||
      code === 'ENOTFOUND' ||
      code === 'ETIMEDOUT' ||
      code === 'EHOSTUNREACH'
    ) {
      return { ok: false, kind: 'unreachable', code }
    }
    return { ok: false, kind: 'other', code }
  } finally {
    await sql.end().catch(() => {})
  }
}

const { url, source } = databaseUrl()
const { host, port } = hostPort(url)
if (!url) {
  console.error('bun run test: gate-db TIDAK BISA menentukan DATABASE_URL (bukan dari env, bukan dari script "test" package.json).')
  console.error('  Perbaiki script "test" package.json, atau jalankan harness resmi:')
  console.error('    SUPERPNJ_TEST_PGPORT=5434 bash scripts/test-with-fixtures.sh')
  process.exit(1)
}
const check = await checkDatabase(url)
if (!check.ok) {
  if (check.kind === 'unreachable') {
    console.error(`bun run test: Postgres TIDAK merespons di ${host}:${port} (DATABASE_URL dari ${source}).`)
  } else if (check.kind === 'no-database') {
    console.error(`bun run test: Postgres di ${host}:${port} MERESPONS, tapi database di DATABASE_URL (dari ${source}) TIDAK ADA.`)
    console.error('  Buat dulu database test-nya (atau periksa nama database di DATABASE_URL).')
  } else if (check.kind === 'auth') {
    console.error(`bun run test: Postgres di ${host}:${port} MERESPONS, tapi role/kredensial di DATABASE_URL (dari ${source}) DITOLAK (role tidak ada / password salah).`)
    console.error('  Periksa role + password test-DB (bukan password demo di .env).')
  } else {
    console.error(`bun run test: Postgres di ${host}:${port} TIDAK BISA dipakai dengan DATABASE_URL (dari ${source})${check.code ? ` (kode: ${check.code})` : ''}.`)
  }
  console.error('  Test yang butuh DB akan diam-diam SKIP / gagal tanpa arti — suite terlihat hijau palsu (LOW-1 putaran 8/9).')
  console.error('  Nyalakan Postgres di port itu, atau jalankan harness resmi (yang me-reset + me-seed test-DB):')
  console.error('    SUPERPNJ_TEST_PGPORT=5434 bash scripts/test-with-fixtures.sh')
  process.exit(1)
}
