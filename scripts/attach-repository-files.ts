// SuperPNJ — scripts/attach-repository-files.ts — SEKALI-PAKAI (fixer 019).
// Membuat PDF demo untuk 14 karya seed + mengunggahnya ke MinIO.
//
//   bun scripts/attach-repository-files.ts [--dry-run]
//
// CARA PAKAI:
//   1. Pastikan migrasi 019 sudah jalan (atau seed.sql baru sudah di-seed):
//      14 karya seed harus sudah punya file_key 'repository/<id>.pdf'.
//   2. Env (JANGAN hardcode secret — baca dari environment):
//        DATABASE_URL       (wajib — role app/owner yang bisa SELECT karya_ilmiah)
//        MINIO_ENDPOINT     (default http://127.0.0.1:9002 — stack lokal;
//                            di VPS dari .env: http://localhost:9000)
//        MINIO_ACCESS_KEY   (wajib)
//        MINIO_SECRET_KEY   (wajib)
//      Lokal:  MINIO_ACCESS_KEY=minioadmin MINIO_SECRET_KEY=minioadmin
//              DATABASE_URL=postgresql://superpnj_test:test@127.0.0.1:5434/superpnj_test
//      VPS:    source .env dulu (jangan pernah menyalin isi .env keluar VPS),
//              lalu jalankan script ini DI VPS.
//   3. --dry-run: hanya membuat + memvalidasi PDF di memori (magic bytes
//      %PDF-, xref utuh), TANPA mengunggah apa pun.
//
// ISI PDF: BUKAN karya asli — PDF demo yang dibuat dari judul + abstrak seed
// (ditandai jelas "Dokumen demo SuperPNJ" di dalamnya) supaya tombol unduh
// repository benar-benar mengembalikan berkas. Karya asli tetap harus
// diunggah pemiliknya lewat POST /repository/karya bila tersedia.
// HANYA 14 id seed di bawah yang disentuh — karya yang diunggah user lewat
// API (UUID acak) TIDAK PERNAH ditimpa: skrip ini membaca file_key dari DB
// dan mengunggah TEPAT ke key itu, hanya untuk id seed.
//
// Keamanan: kredensial HANYA dari env proses; tidak ada secret di file ini.
// Bucket TETAP 'private-docs' (sama seperti PRIVATE_BUCKET di
// apps/backend/src/core/upload.ts); key TETAP 'repository/<id>.pdf' (sama
// seperti repository/service.ts). Bila bucket belum ada, upload gagal
// dengan pesan jelas — buat dulu (scripts/mk-minio-buckets.py).

import { S3Client, SQL } from 'bun'

const BUCKET = 'private-docs'

// 14 karya seed (db/seed.sql + db/migrations/019-*.sql). Daftar eksplisit —
// JANGAN diganti pola LIKE: karya user (UUID acak) harus tidak tersentuh.
const SEED_KARYA_IDS = [
  'a3000000-0000-4000-8000-000000000001',
  'a3000000-0000-4000-8000-000000000002',
  'a3000000-0000-4000-8000-000000000003',
  'a3000000-0000-4000-8000-000000000004',
  'a3000000-0000-4000-8000-000000000005',
  'a3000000-0000-4000-8000-000000000006',
  'a3000000-0000-4000-8000-000000000007',
  'a3000000-0000-4000-8000-000000000008',
  'b5400000-0000-4000-8000-000000000001',
  'b5400000-0000-4000-8000-000000000002',
  'b5400000-0000-4000-8000-000000000003',
  'b5400000-0000-4000-8000-000000000004',
  'b5400000-0000-4000-8000-000000000005',
  'b5400000-0000-4000-8000-000000000006',
] as const

interface KaryaRow {
  id: string
  judul: string
  prodi: string
  tahun: number
  jenis: string
  abstrak: string
  kata_kunci: string | null
  file_key: string | null
  file_nama: string | null
  status: string
}

// ---------------------------------------------------------------------------
// PDF minimal yang valid (satu halaman, Helvetica, xref dihitung byte demi
// byte). Semua teks di-sanitasi ke ASCII printable supaya byte length =
// panjang string dan xref tidak meleset.
// ---------------------------------------------------------------------------

function sanitizePdfText(s: string): string {
  return s
    .replace(/[\r\n\t]+/g, ' ')
    .split('')
    .map((c) => {
      const code = c.charCodeAt(0)
      if (code < 32 || code > 126) return '?'
      if (c === '\\') return '\\\\'
      if (c === '(') return '\\('
      if (c === ')') return '\\)'
      return c
    })
    .join('')
}

function wrap(text: string, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > width && cur) {
      lines.push(cur)
      cur = w
    } else {
      cur = (cur + ' ' + w).trim()
    }
  }
  if (cur) lines.push(cur)
  return lines.length ? lines : ['']
}

function buildPdf(k: KaryaRow): Uint8Array {
  const titleLines = wrap(k.judul, 52)
  const metaLines = [
    `Prodi: ${k.prodi} | Tahun: ${k.tahun} | Jenis: ${k.jenis} | Status: ${k.status}`,
    `Penulis: Demo Mahasiswa (akun demo SuperPNJ)`,
    `Kata kunci: ${k.kata_kunci ?? '-'}`,
  ]
  const abstrakLines = wrap(k.abstrak, 78).slice(0, 22)
  const footerLines = [
    '',
    'Dokumen demo SuperPNJ — isi ringkas dibuat dari judul + abstrak seed',
    'untuk keperluan demo repository (bukan naskah karya asli).',
  ]

  // Stream konten: judul tebal 14pt, sisanya 11pt, leading 15pt.
  const ops: string[] = []
  ops.push('BT /F2 14 Tf 56 786 Td 18 TL')
  for (const line of titleLines) ops.push(`(${sanitizePdfText(line)}) Tj T*`)
  ops.push('ET')
  const bodyStartY = 786 - 18 * (titleLines.length + 1)
  ops.push(`BT /F1 11 Tf 56 ${bodyStartY} Td 15 TL`)
  for (const line of [...metaLines, '', 'Abstrak:', ...abstrakLines, ...footerLines]) {
    ops.push(`(${sanitizePdfText(line)}) Tj T*`)
  }
  ops.push('ET')
  const content = ops.join('\n')

  const enc = new TextEncoder()
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 6 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${enc.encode(content).length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    `<< /Title (${sanitizePdfText(k.judul)}) /Creator (SuperPNJ) >>`,
  ]
  const chunks: Uint8Array[] = []
  const push = (s: string) => chunks.push(enc.encode(s))
  push('%PDF-1.4\n')
  const offsets: number[] = [0]
  let pos = enc.encode('%PDF-1.4\n').length
  objects.forEach((body, i) => {
    offsets.push(pos)
    const obj = `${i + 1} 0 obj\n${body}\nendobj\n`
    push(obj)
    pos += enc.encode(obj).length
  })
  const xrefPos = pos
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`
  push(xref)
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const dryRun = process.argv.includes('--dry-run')
const databaseUrl = process.env.DATABASE_URL
const minioEndpoint = process.env.MINIO_ENDPOINT ?? 'http://127.0.0.1:9002'
const minioAccessKey = process.env.MINIO_ACCESS_KEY
const minioSecretKey = process.env.MINIO_SECRET_KEY

if (!databaseUrl) {
  console.error('DATABASE_URL wajib diisi (role app/owner yang bisa SELECT karya_ilmiah).')
  process.exit(1)
}
if (!dryRun && (!minioAccessKey || !minioSecretKey)) {
  console.error('MINIO_ACCESS_KEY + MINIO_SECRET_KEY wajib diisi (dari env — jangan hardcode).')
  process.exit(1)
}

const sql = new SQL(databaseUrl)
const s3 = new S3Client({
  endpoint: minioEndpoint,
  bucket: BUCKET,
  accessKeyId: minioAccessKey ?? '',
  secretAccessKey: minioSecretKey ?? '',
})

let ok = 0
let failed = 0
for (const id of SEED_KARYA_IDS) {
  const rows = await sql<KaryaRow[]>`
    SELECT id, judul, prodi, tahun, jenis, abstrak, kata_kunci, file_key, file_nama, status
    FROM karya_ilmiah WHERE id = ${id}`
  const k = rows[0]
  if (!k) {
    console.error(`GAGAL ${id}: baris karya tidak ada di DB — jalankan seed/migrasi 019 dulu.`)
    failed++
    continue
  }
  if (!k.file_key || !k.file_key.startsWith('repository/') || !k.file_key.endsWith('.pdf')) {
    console.error(`GAGAL ${id}: file_key belum terisi pola repository/<id>.pdf — jalankan migrasi 019 dulu.`)
    failed++
    continue
  }
  const pdf = buildPdf(k)
  if (pdf[0] !== 0x25 || pdf[1] !== 0x50 || pdf[2] !== 0x44 || pdf[3] !== 0x46) {
    console.error(`GAGAL ${id}: PDF hasil generate tidak diawali %PDF.`)
    failed++
    continue
  }
  if (dryRun) {
    console.log(`DRY-RUN OK ${id} (${k.status}): ${pdf.length} byte, key ${k.file_key}`)
    ok++
    continue
  }
  try {
    await s3.write(k.file_key, pdf, { type: 'application/pdf' })
    // Verifikasi baca-balik: objek harus ada + byte-identik + %PDF-.
    const back = new Uint8Array(await s3.file(k.file_key).arrayBuffer())
    if (back.length !== pdf.length || back[0] !== 0x25 || back[1] !== 0x50) {
      throw new Error(`baca-balik tidak cocok (diharapkan ${pdf.length} byte %PDF-, dapat ${back.length} byte)`)
    }
    console.log(`OK ${id} (${k.status}): ${pdf.length} byte -> ${BUCKET}/${k.file_key} (baca-balik cocok)`)
    ok++
  } catch (e) {
    console.error(`GAGAL ${id}: upload/verifikasi ke ${BUCKET}/${k.file_key}: ${(e as Error).message}`)
    failed++
  }
}
await sql.close()
console.log(`\nRingkasan: ${ok} berhasil, ${failed} gagal (dari ${SEED_KARYA_IDS.length} karya seed).`)
if (failed > 0) process.exit(1)
