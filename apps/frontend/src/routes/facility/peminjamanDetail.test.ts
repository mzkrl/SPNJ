// SuperPNJ — routes/facility/peminjamanDetail.test.ts — guard regresi
// tampilan (bun test, level sumber; repo ini tanpa jsdom — lihat
// routes/settings/ApiKeys.test.tsx untuk alasan yang sama).
//  #13 "Disetujui oleh" menampilkan UUID mentah 44444444-… (verifikasi
//      ulang walkthrough 28 Nov 2026): detail harus memakai
//      `disetujui_oleh_nama` dari backend, tidak pernah `disetujui_oleh`.
//  #16 "1orang" (verifikasi ulang walkthrough 28 Nov 2026): semua
//      "N orang" di file fasilitas memakai formatJumlahOrang() dari
//      lib/format.ts — spasi hidup di dalam string hasil, bukan di
//      whitespace JSX/template yang rapuh terhadap reflow.

import { describe, expect, test } from 'bun:test'

async function isi(nama: string): Promise<string> {
  return Bun.file(`${import.meta.dir}/${nama}`).text()
}

describe('"Disetujui oleh" — nama approver, bukan UUID (walkthrough 28 Nov #13)', () => {
  test('PeminjamanDetail menampilkan disetujui_oleh_nama, tidak pernah UUID mentah', async () => {
    const src = await isi('PeminjamanDetail.tsx')
    expect(src).toContain("{item.disetujui_oleh_nama ?? '—'}")
    // `{item.disetujui_oleh}` / `{item.disetujui_oleh ?? ...}` mentah tidak
    // boleh ada — awas: `{item.disetujui_oleh_nama` mengandung substring
    // `{item.disetujui_oleh`, jadi ceknya pakai batas kata, bukan substring.
    expect(src).not.toMatch(/\{item\.disetujui_oleh\s*[\}?]/)
    expect(src).not.toContain('item.disetujui_oleh ??')
  })
})

describe('"N orang" — spasi sebelum satuan via formatJumlahOrang (walkthrough 28 Nov #16)', () => {
  test('Detail + list + antrean + ajukan + katalog memakai formatJumlahOrang', async () => {
    for (const f of ['PeminjamanDetail.tsx', 'PeminjamanSaya.tsx', 'Antrean.tsx', 'Ajukan.tsx', 'Detail.tsx', 'Katalog.tsx']) {
      const src = await isi(f)
      expect(src).toContain('formatJumlahOrang(')
    }
  })

  test('tidak ada lagi `{n} orang` / `${n} orang` inline di file fasilitas', async () => {
    for (const f of ['PeminjamanDetail.tsx', 'PeminjamanSaya.tsx', 'Antrean.tsx', 'Ajukan.tsx', 'Detail.tsx', 'Katalog.tsx']) {
      const src = await isi(f)
      const tanpaKomentar = src
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '$1')
      expect(tanpaKomentar).not.toMatch(/\{\s*\w+(\.\w+)?\s*\}\s*orang/)
      expect(tanpaKomentar).not.toMatch(/\$\{\s*\w+(\.\w+)?\s*\}\s*orang/)
    }
  })

  test('tidak ada lagi tempel " WIB" di luar formatter di file fasilitas', async () => {
    // Rentang jam di modul ini datang dari formatRentangJam (facility/format)
    // yang sudah membubuhkan " WIB" di dalam string — call site tidak boleh
    // menempelnya lagi (pola `{x} WIB` yang rapuh).
    for (const f of ['PeminjamanDetail.tsx', 'PeminjamanSaya.tsx', 'Antrean.tsx', 'Ajukan.tsx', 'Detail.tsx', 'Katalog.tsx']) {
      const src = await isi(f)
      const tanpaKomentar = src
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '$1')
      expect(tanpaKomentar).not.toContain('} WIB')
      expect(tanpaKomentar).not.toContain('}WIB')
    }
  })
})
