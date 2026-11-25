// SuperPNJ — modules/event/internal/pdf.ts — render PDF sertifikat TANPA dependensi.
//
// PENYIMPANGAN TERCATAT (bukan keputusan desain): panduan §2i butir 5
// menetapkan PDF via `pdf-lib` di server. `pdf-lib` (dan `qrcode`) memang
// ada di `bun.lock`, tetapi TIDAK ter-install di `node_modules` dan
// `bun install` dilarang untuk agen ini — `import 'pdf-lib'` gagal
// (`Cannot find package 'pdf-lib'`). Supaya E12/E13 tetap berfungsi penuh
// sekarang, PDF dibuat dengan generator minimal di bawah ini (PDF 1.4 valid,
// font standar Helvetica, tanpa dependensi). Isi sertifikat sama dengan yang
// ditetapkan panduan: nama, event, tanggal, kode verifikasi, URL verifikasi.
//
// SEAM PENGGANTI: bila induk menambahkan `pdf-lib` + `qrcode` ke
// `apps/backend/package.json` (+ install), ganti HANYA fungsi
// `buildCertificatePdf` di file ini dengan implementasi pdf-lib + QR kecil
// ke halaman verifikasi — signature dan pemanggilnya (`service.ts`) tidak
// berubah. Yang hilang di versi minimal ini: QR image di dalam PDF
// (URL + kode verifikasi tetap tercetak sebagai teks).

export interface CertificatePdfInput {
  namaPeserta: string
  namaEvent: string
  /** Tanggal acara 'YYYY-MM-DD'. */
  tanggal: string
  kodeVerifikasi: string
  /** URL lengkap halaman verifikasi publik (boleh path saja bila base kosong). */
  verificationUrl: string
}

const BULAN_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
]

/** '2026-11-28' -> '28 November 2026'. */
export function formatTanggalID(tanggal: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tanggal)
  if (!m) return tanggal
  const bulan = BULAN_ID[Number(m[2]) - 1] ?? ''
  return `${Number(m[3])} ${bulan} ${m[1]}`.trim()
}

/** PDF literal string hanya boleh ASCII — buang karakter di luar itu. */
function pdfText(s: string): string {
  return s
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
}

/** Perkiraan lebar teks Helvetica (rata-rata ~0.55 * ukuran per karakter). */
function approxWidth(s: string, size: number): number {
  return s.length * size * 0.55
}

function centerX(s: string, size: number, pageWidth = 595): number {
  return Math.max(36, (pageWidth - approxWidth(s, size)) / 2)
}

/** Bagi teks panjang jadi maksimal 2 baris (potong sisanya dengan elipsis). */
function wrap2(s: string, maxChars = 52): string[] {
  if (s.length <= maxChars) return [s]
  const words = s.split(/\s+/)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxChars && cur) {
      lines.push(cur.trim())
      cur = w
      if (lines.length === 2) break
    } else {
      cur = `${cur} ${w}`.trim()
    }
  }
  if (lines.length < 2 && cur) lines.push(cur.trim())
  if (lines.length === 2 && words.join(' ').length > lines.join(' ').length) {
    lines[1] = `${lines[1].replace(/\.?$/, '')}...`
  }
  return lines
}

interface TextLine {
  font: 'F1' | 'F2'
  size: number
  x: number
  y: number
  text: string
  color?: 'blue' | 'gray' | 'black'
}

function buildPdf(lines: TextLine[], pageWidth = 595, pageHeight = 842): Uint8Array {
  const ops: string[] = []
  // Bingkai luar (biru) + bingkai dalam (abu-abu).
  ops.push('0.11 0.30 0.85 RG 2 w 36 36 523 770 re S')
  ops.push('0.70 0.70 0.70 RG 0.8 w 44 44 507 754 re S')
  for (const l of lines) {
    const c = l.color === 'blue' ? '0.11 0.30 0.85 rg' : l.color === 'gray' ? '0.45 0.45 0.45 rg' : '0 0 0 rg'
    ops.push(`${c} BT /${l.font} ${l.size} Tf 1 0 0 1 ${l.x.toFixed(1)} ${l.y.toFixed(1)} Tm (${pdfText(l.text)}) Tj ET`)
  }
  const stream = ops.join('\n')
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ]
  const chunks: string[] = ['%PDF-1.4\n']
  const offsets: number[] = []
  let pos = chunks[0].length
  objects.forEach((body, i) => {
    offsets.push(pos)
    const obj = `${i + 1} 0 obj\n${body}\nendobj\n`
    chunks.push(obj)
    pos += obj.length
  })
  const xrefPos = pos
  const n = objects.length + 1
  let xref = `xref\n0 ${n}\n0000000000 65535 f \n`
  for (const off of offsets) xref += `${String(off).padStart(10, '0')} 00000 n \n`
  xref += `trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`
  chunks.push(xref)
  return new TextEncoder().encode(chunks.join(''))
}

/** Render satu halaman sertifikat A4 portrait. Kembalikan byte PDF. */
export function buildCertificatePdf(input: CertificatePdfInput): Uint8Array {
  const nama = input.namaPeserta.trim() || '?'
  const judulLines = wrap2(input.namaEvent.trim() || '?')
  const lines: TextLine[] = [
    { font: 'F1', size: 14, x: centerX('SUPERPNJ', 14), y: 730, text: 'SUPERPNJ', color: 'blue' },
    { font: 'F1', size: 26, x: centerX('SERTIFIKAT KEHADIRAN', 26), y: 692, text: 'SERTIFIKAT KEHADIRAN' },
    { font: 'F2', size: 13, x: centerX('Diberikan kepada', 13), y: 640, text: 'Diberikan kepada', color: 'gray' },
    { font: 'F1', size: 24, x: centerX(nama, 24), y: 602, text: nama },
    {
      font: 'F2', size: 13, x: centerX('atas partisipasinya dalam acara', 13), y: 562,
      text: 'atas partisipasinya dalam acara', color: 'gray',
    },
    ...judulLines.map((t, i) => ({
      font: 'F1' as const, size: 18, x: centerX(t, 18), y: 528 - i * 24, text: t,
    })),
    {
      font: 'F2', size: 13, x: centerX(`Tanggal acara: ${formatTanggalID(input.tanggal)}`, 13), y: 462,
      text: `Tanggal acara: ${formatTanggalID(input.tanggal)}`,
    },
    {
      font: 'F1', size: 14, x: centerX(`Kode verifikasi: ${input.kodeVerifikasi}`, 14), y: 420,
      text: `Kode verifikasi: ${input.kodeVerifikasi}`,
    },
    {
      font: 'F2', size: 10, x: centerX(`Verifikasi: ${input.verificationUrl}`, 10), y: 392,
      text: `Verifikasi: ${input.verificationUrl}`, color: 'gray',
    },
    {
      font: 'F2', size: 10, x: centerX('SuperPNJ - Satu Portal untuk Semua Urusan Kampus', 10), y: 78,
      text: 'SuperPNJ - Satu Portal untuk Semua Urusan Kampus', color: 'gray',
    },
  ]
  return buildPdf(lines)
}
