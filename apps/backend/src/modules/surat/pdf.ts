// SuperPNJ — Modul B7 Surat Keterangan — render PDF surat (pdf-lib).
// pdf-lib SUDAH ada di apps/backend/package.json (1.17.1) dan ter-install
// di node_modules (terverifikasi: `bun -e "import('pdf-lib')"` OK) —
// berbeda dengan Modul E yang memakai generator minimal karena pdf-lib
// belum ter-install saat itu (lihat modules/event/internal/pdf.ts).
// Satu halaman A4 portrait, font standar Helvetica / Helvetica-Bold.

import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

export interface SuratPdfInput {
  namaPemohon: string
  nim: string | null
  /** Label jenis yang sudah diterjemahkan (mis. 'Aktif Kuliah'). */
  jenisLabel: string
  keperluan: string
  /** Label status yang sudah diterjemahkan (mis. 'Selesai'). */
  statusLabel: string
  /** 'YYYY-MM-DD' tanggal pengajuan. */
  tanggalPengajuan: string
  catatanAdmin: string | null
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

/**
 * Font standar Helvetica hanya mendukung WinAnsi (Latin-1) — karakter di
 * luar itu (mis. emoji) membuat pdf-lib melempar saat drawText. Ganti
 * dengan '?' supaya render tidak pernah gagal karena nama/keperluan.
 */
function sanitize(s: string): string {
  return [...s].map((c) => (c.codePointAt(0)! <= 0xff ? c : '?')).join('')
}

/** Bagi teks panjang jadi beberapa baris (maks. ~85 karakter per baris). */
function wrap(s: string, maxChars = 85): string[] {
  const out: string[] = []
  let rest = s.trim()
  while (rest.length > maxChars) {
    let cut = rest.lastIndexOf(' ', maxChars)
    if (cut <= 0) cut = maxChars
    out.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) out.push(rest)
  return out.length > 0 ? out : ['']
}

/** Render satu halaman surat keterangan A4 portrait. Kembalikan byte PDF. */
export async function buildSuratPdf(input: SuratPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842]) // A4 portrait (pt)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const blue = rgb(0.11, 0.3, 0.85)
  const gray = rgb(0.45, 0.45, 0.45)
  const black = rgb(0, 0, 0)

  const center = (text: string, size: number, f = font): number => {
    const w = f.widthOfTextAtSize(sanitize(text), size)
    return Math.max(56, (595 - w) / 2)
  }

  // Bingkai luar (biru).
  page.drawRectangle({ x: 36, y: 36, width: 523, height: 770, borderColor: blue, borderWidth: 2 })

  let y = 742
  page.drawText(sanitize('SUPERPNJ'), { x: center('SUPERPNJ', 14, bold), y, size: 14, font: bold, color: blue })
  y -= 34
  page.drawText(sanitize('SURAT KETERANGAN'), { x: center('SURAT KETERANGAN', 24, bold), y, size: 24, font: bold })
  y -= 30
  const jenisLine = `Jenis surat: ${input.jenisLabel}`
  page.drawText(sanitize(jenisLine), { x: center(jenisLine, 13), y, size: 13, font, color: gray })
  y -= 56

  const drawRow = (label: string, value: string) => {
    page.drawText(sanitize(label), { x: 72, y, size: 12, font: bold })
    for (const line of wrap(value)) {
      page.drawText(sanitize(line), { x: 72, y: y - 18, size: 12, font })
      y -= 18
    }
    y -= 14
  }

  drawRow('Nama', input.namaPemohon.trim() || '-')
  drawRow('NIM', input.nim ?? '-')
  drawRow('Keperluan', input.keperluan.trim() || '-')
  drawRow('Status', input.statusLabel)
  drawRow('Diajukan pada', formatTanggalID(input.tanggalPengajuan))
  if (input.catatanAdmin) {
    drawRow('Catatan', input.catatanAdmin.trim())
  }

  y -= 24
  page.drawText(sanitize('Dokumen ini diterbitkan oleh SuperPNJ — Satu Portal untuk Semua Urusan Kampus.'), {
    x: center('Dokumen ini diterbitkan oleh SuperPNJ — Satu Portal untuk Semua Urusan Kampus.', 9),
    y,
    size: 9,
    font,
    color: gray,
  })

  return doc.save()
}
