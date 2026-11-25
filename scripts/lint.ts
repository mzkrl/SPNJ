// SuperPNJ — scripts/lint.ts — lint MINIMAL placeholder (Sprint 0).
// Sampai Lead memutuskan linter betulan (ESLint/Biome — di luar Sprint 0),
// yang dicek di sini:
//  1. tidak ada dependensi TERLARANG di package.json (panduan §6: J-09/J-10/
//     J-20/J-23 — @elysiajs/*, @sentry/bun, prisma, @aws-sdk/client-s3,
//     redis, jest/vitest/mocha).
//  2. tidak ada console.log / console.debug / debugger di kode modul backend
//     + frontend (J-17: log hanya lewat core/logger.ts). console.warn di
//     frontend SENGAJA diizinkan — dipakai untuk peringatan konfigurasi
//     (mis. VITE_API_URL belum diisi) dan bukan log bebas.
// Dijalankan: `bun run lint`. Keluar 1 bila ada pelanggaran.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const FORBIDDEN = [
  '@elysiajs/cors',
  '@sentry/bun',
  'prisma',
  '@aws-sdk/client-s3',
  '@elysiajs/cookie',
  '@elysiajs/static',
  '@elysiajs/html',
  'redis',
  'jest',
  'vitest',
  'mocha',
]

let failures = 0
const fail = (msg: string) => {
  failures++
  console.error(`  [LANGGAR] ${msg}`)
}

function walk(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if ((p.endsWith('.ts') || p.endsWith('.tsx')) && !p.endsWith('.test.ts')) out.push(p)
  }
  return out
}

// 1. Dependensi terlarang.
for (const p of ['package.json', 'apps/backend/package.json', 'apps/frontend/package.json', 'packages/shared/package.json']) {
  const pkg = JSON.parse(readFileSync(join(ROOT, p), 'utf8')) as Record<string, Record<string, string> | undefined>
  for (const section of ['dependencies', 'devDependencies']) {
    for (const name of Object.keys(pkg[section] ?? {})) {
      if (FORBIDDEN.includes(name)) fail(`${p}: dependensi terlarang ${name} (panduan §6)`)
    }
  }
}

// 2. console.log / console.debug / debugger di luar logger.
for (const dir of ['apps/backend/src/modules', 'apps/frontend/src']) {
  for (const f of walk(join(ROOT, dir))) {
    const lines = readFileSync(f, 'utf8').split('\n')
    lines.forEach((line, i) => {
      if (/^\s*\/\//.test(line)) return
      if (/\bconsole\.(log|debug)\b/.test(line) || /\bdebugger\b/.test(line)) {
        fail(`${f.replace(ROOT + '/', '')}:${i + 1}: ${line.trim()}`)
      }
    })
  }
}

if (failures === 0) console.log('lint LOLOS — tidak ada dependensi terlarang / console.log bebas')
else {
  console.error(`lint GAGAL — ${failures} pelanggaran. Perbaiki sebelum commit.`)
  process.exit(1)
}
