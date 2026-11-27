// SuperPNJ — scripts/gate-db.ts — gate "Postgres harus hidup" untuk
// `bun run test` (putaran 8, LOW-1). Dijalankan: `bun scripts/gate-db.ts`
// (dipanggil script "test" package.json SEBELUM `bun test`). Keluar 0 bila
// Postgres merespons di host:port DATABASE_URL yang akan dipakai `bun
// test`; keluar 1 + pesan jelas bila tidak — supaya test DB tidak
// diam-diam SKIP / gagal tanpa arti dan suite terlihat hijau palsu.
// (Gate L-3 yang sama SUDAH ada di test-with-fixtures.sh sejak putaran 7;
// jalur `bun run test` polos belum punya gate sampai putaran ini —
// repro putaran 8: Postgres 5432 mati -> `bun run test` jalan 108 detik,
// 640 pass / 325 skip / 283 fail, exit 1 TANPA pesan yang menjelaskan
// bahwa penyebabnya adalah DB yang mati.)
//
// DATABASE_URL yang dicek adalah yang AKAN DIPAKAI `bun test`, dengan
// meniru ekspansi shell di script "test" package.json:
//   `DATABASE_URL=${DATABASE_URL:-postgres://...@localhost:${SUPERPNJ_TEST_PGPORT:-5432}/superpnj_test}`
//   - env DATABASE_URL terisi -> dipakai (seperti `${VAR:-default}`);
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
import { createConnection } from 'node:net'
import { join } from 'node:path'

const PKG_PATH = join(import.meta.dir, '..', 'package.json')
const DEFAULT_HOST = '127.0.0.1'
const DEFAULT_PORT = 5432
const TIMEOUT_MS = 2000

/** Ekspansi `${VAR:-default}` generik (satu level, cukup untuk script "test"). */
function expandDefaults(s: string): string {
  return s.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*):-([^}]*)\}/g, (_, name: string, def: string) => {
    const v = process.env[name]
    return v !== undefined && v !== '' ? v : def
  })
}

/** Ambil isi `${DATABASE_URL:-<default>}` dari script "test" (hitung kurung kurawal). */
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
  // `${DATABASE_URL:-default}`: env terisi menang.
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

function reachable(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port })
    const done = (ok: boolean) => {
      socket.destroy()
      resolve(ok)
    }
    socket.setTimeout(TIMEOUT_MS)
    socket.once('connect', () => done(true))
    socket.once('timeout', () => done(false))
    socket.once('error', () => done(false))
  })
}

const { url, source } = databaseUrl()
const { host, port } = hostPort(url)
if (!(await reachable(host, port))) {
  console.error(`bun run test: Postgres TIDAK merespons di ${host}:${port} (DATABASE_URL dari ${source}).`)
  console.error('  Test yang butuh DB akan diam-diam SKIP / gagal tanpa arti — suite terlihat hijau palsu (LOW-1 putaran 8).')
  console.error('  Nyalakan Postgres di port itu, atau jalankan harness resmi (yang me-reset + me-seed test-DB):')
  console.error('    SUPERPNJ_TEST_PGPORT=5434 bash scripts/test-with-fixtures.sh')
  process.exit(1)
}
