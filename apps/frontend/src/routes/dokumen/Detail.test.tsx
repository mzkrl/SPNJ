// SuperPNJ — routes/dokumen/Detail.test.tsx — guard regresi walkthrough
// organik 28 Nov 2026: hapus dokumen memakai window.confirm (Detail.tsx:55)
// — pola gagal-diam yang sama seperti tombol "Cabut" kunci API (dialog native
// auto-dismiss di browser headless). Harus memakai ConfirmDialog in-app.
// Diperiksa di level sumber karena klik DOM tidak bisa dijalankan tanpa jsdom
// (pola yang sama seperti ApiKeys.test.tsx).
import { describe, expect, test } from 'bun:test'

describe('guard regresi — hapus dokumen tanpa dialog native', () => {
  test('Detail.tsx tidak memakai window.confirm/alert/prompt', async () => {
    const mentah = await Bun.file(`${import.meta.dir}/Detail.tsx`).text()
    const isi = mentah
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, '$1')
    expect(isi).not.toContain('window.confirm')
    expect(isi).not.toContain('window.alert')
    expect(isi).not.toContain('window.prompt')
  })

  test('Detail.tsx memakai ConfirmDialog in-app untuk hapus', async () => {
    const isi = await Bun.file(`${import.meta.dir}/Detail.tsx`).text()
    expect(isi).toContain("from '../settings/ConfirmDialog'")
    expect(isi).toContain('onClick={() => setTanyaHapus(true)}')
    expect(isi).toContain('onKonfirmasi={() => void hapus()}')
    expect(isi).toContain('onBatal={() => setTanyaHapus(false)}')
  })
})

describe('guard regresi — role-gating + validasi form (level sumber)', () => {
  // Komentar boleh menyebut pola lama; yang diperiksa adalah kode aktif.
  async function isiTanpaKomentar(path: string): Promise<string> {
    const mentah = await Bun.file(path).text()
    return mentah
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, '$1')
  }

  test('ComplaintForm: error field dihitung ulang penuh, bukan merge', async () => {
    // Root cause validasi palsu: setFieldErrors merge mempertahankan error
    // lama. validate() harus mengganti state error, dan blur menilai
    // per-field supaya error hilang begitu field diperbaiki.
    const isi = await isiTanpaKomentar(`${import.meta.dir}/../complaint/ComplaintForm.tsx`)
    expect(isi).toContain('setFieldErrors((e) => ({ foto: e.foto, ...errors }))')
    expect(isi).not.toContain("setFieldErrors((e) => ({ ...e, ...errors }))")
    expect(isi).toContain('validateField')
    expect(isi).toContain('bukanMahasiswa')
    expect(isi).toContain('Hanya mahasiswa yang bisa membuat laporan')
  })

  test('Katalog perpustakaan: form usulan hanya untuk mahasiswa/dosen', async () => {
    const isi = await Bun.file(`${import.meta.dir}/../library/Katalog.tsx`).text()
    expect(isi).toContain('bisaMengusulkan')
    expect(isi).toContain('Usulan buku baru hanya bisa dikirim oleh mahasiswa dan dosen')
  })

  test('Surat: peran tanpa daftar tidak melihat teks "ajukan di atas"', async () => {
    const isi = await Bun.file(`${import.meta.dir}/../surat/Surat.tsx`).text()
    expect(isi).toContain('bisaMelihatDaftar')
    expect(isi).toContain('Surat keterangan hanya untuk mahasiswa')
  })

  test('PinjamanSaya: "Pinjaman Saya" default semua peran; "Semua Pinjaman" hanya tab staf (scope)', async () => {
    // PUTARAN PERBAIKAN 2 (walkthrough #7, petugas D12): judul landing
    // "Semua Pinjaman" untuk staf adalah perbaikan putaran 1 yang
    // dinyatakan FAIL — itu hanya relabel, datanya tetap pinjaman orang
    // lain. Kontrak baru: judul mengikuti tab, default 'saya' untuk SEMUA
    // peran (termasuk staf); "Semua Pinjaman" hanya tab staf ber-scope
    // eksplisit (F05 scope=semua, backend yang menegakkan).
    const isi = await Bun.file(`${import.meta.dir}/../library/PinjamanSaya.tsx`).text()
    expect(isi).toContain("tab === 'semua' ? 'Semua Pinjaman' : 'Pinjaman Saya'")
    expect(isi).toContain("useState<LoansTab>('saya')")
    expect(isi).toContain('scope')
    expect(isi).not.toContain("isAdmin ? 'Semua Pinjaman' : 'Pinjaman Saya'")
  })

  test('Katalog + Detail fasilitas: tombol ajukan di-gate per peran', async () => {
    for (const file of ['../facility/Katalog.tsx', '../facility/Detail.tsx']) {
      const isi = await Bun.file(`${import.meta.dir}/${file}`).text()
      expect(isi).toContain('bisaMengajukan')
      expect(isi).toContain('Peminjaman fasilitas hanya untuk mahasiswa')
    }
    const detail = await Bun.file(`${import.meta.dir}/../facility/Detail.tsx`).text()
    expect(detail).toContain('isSlotLewat')
    expect(detail).toContain("penyebab: 'Sudah lewat'")
  })
})
