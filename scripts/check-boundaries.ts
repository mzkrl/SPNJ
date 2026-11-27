// SuperPNJ — scripts/check-boundaries.ts — penegakan batas modul L1–L6
// (panduan §1.2). Dijalankan: `bun run check:boundaries` (juga di CI).
// Aturan yang dicek (analisis statis murah, tanpa ESLint plugin):
//  L2/L6: modul X tidak boleh mengimpor dari modules/Y/ lain KECUALI lewat
//         entri publik Y (index.ts / service.ts di root modul Y, atau folder
//         modul Y itu sendiri). Berlaku untuk impor relatif (`../facility/
//         internal/...`) MAUPUN absolut (`modules/facility/internal/...`).
//  L4: modul bisnis tidak boleh MENULIS langsung ke `audit_log` / `notifikasi`
//      (hanya Core yang boleh — audit via core/audit.ts, notifikasi via Core).
//      Yang dicek hanya statement tulis (INSERT/UPDATE/DELETE/TRUNCATE);
//      SELECT riwayat (mis. facility membaca audit_log untuk riwayat status)
//      bukan tulis, jadi tidak dilanggar. Komentar diabaikan; yang dicek kode.
//  L5: Core tidak boleh mengimpor dari modules/ (logika bisnis di Core).
//  L4: tidak ada `fetch(` ke backend sendiri (localhost:3000).
// Skrip ini SENGAJA lebih panjang dari "±20 baris" di §1.2 — §1.2 menuntut
// L1–L6, bukan hanya dua cek, dan impor relatif butuh resolusi path.
// Keluar 1 bila ada pelanggaran; perbaiki sebelum commit.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'

const SRC = join(import.meta.dir, '..', 'apps', 'backend', 'src')
const MODULES_DIR = join(SRC, 'modules')
const MODULES = ['academic', 'facility', 'complaint', 'organization', 'event', 'library', 'academia', 'repository', 'elearning', 'api-keys', 'surat', 'beasiswa', 'dokumen', 'access-logs']
const CORE_ONLY_TABLES = ['audit_log', 'notifikasi']

function walk(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (p.endsWith('.ts') && !p.endsWith('.test.ts')) out.push(p)
  }
  return out
}

/** Hapus komentar blok + komentar baris (supaya cek tabel tidak false-positive). */
function stripComments(src: string): string {
  const noBlock = src.replace(/\/\*[\s\S]*?\*\//g, '')
  return noBlock
    .split('\n')
    .map((l) => {
      const i = l.indexOf('//')
      return i === -1 ? l : l.slice(0, i)
    })
    .join('\n')
}

const files = walk(SRC)
let failures = 0
const fail = (msg: string) => {
  failures++
  console.error(`  [LANGGAR] ${msg}`)
}

for (const f of files) {
  const src = readFileSync(f, 'utf8')
  const rel = f.replace(SRC + sep, '')
  const ownMod = MODULES.find((m) => rel.startsWith(`modules${sep}${m}${sep}`))
  const imports = [...src.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)].map((m) => m[1])

  for (const imp of imports) {
    // Resolusi target impor (relatif terhadap file, atau absolut dari src/).
    let target: string | null = null
    if (imp.startsWith('.')) target = resolve(dirname(f), imp)
    else if (imp.startsWith('modules/')) target = resolve(SRC, imp)
    if (!target || !target.startsWith(MODULES_DIR + sep)) continue
    const targetMod = target.slice(MODULES_DIR.length + 1).split(sep)[0]
    const base = target.split(sep).pop() ?? ''
    const isPublicEntry =
      target === join(MODULES_DIR, targetMod) || // from '../facility' (folder modul)
      (target.startsWith(join(MODULES_DIR, targetMod) + sep) &&
        (base === 'index' || base === 'index.ts' || base === 'service' || base === 'service.ts'))
    if (rel.startsWith(`core${sep}`)) fail(`L5 ${rel} mengimpor modules/: ${imp}`)
    else if (ownMod && targetMod !== ownMod && !isPublicEntry) {
      fail(`L2/L6 ${rel} mengimpor ${imp} — hanya entri publik (index/service) modul lain yang boleh`)
    }
  }

  // L4: modul MENULIS langsung ke tabel milik Core.
  if (ownMod) {
    const code = stripComments(src)
    for (const table of CORE_ONLY_TABLES) {
      const writeRe = new RegExp(`\\b(?:INSERT\\s+INTO|UPDATE|DELETE\\s+FROM|TRUNCATE\\s+(?:TABLE\\s+)?)\\s+["'\`]?${table}\\b`, 'i')
      if (writeRe.test(code)) {
        fail(`L4 ${rel} menulis langsung ke tabel ${table} — hanya Core yang boleh (pakai core/audit.ts / Core Notification)`)
      }
    }
  }

  // L4: fetch ke diri sendiri.
  if (/fetch\(\s*['"`]https?:\/\/localhost:3000/.test(src)) {
    fail(`L4 ${rel} memanggil backend sendiri via HTTP — pakai service/Core langsung`)
  }
}

if (failures === 0) console.log('check:boundaries LOLOS — tidak ada pelanggaran L1–L6 yang terdeteksi (statis)')
else {
  console.error(`check:boundaries GAGAL — ${failures} pelanggaran. Perbaiki sebelum commit.`)
  process.exit(1)
}
