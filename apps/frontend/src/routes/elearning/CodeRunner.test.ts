// Unit test CodeRunner — logika murni + eksekusi JavaScript via Web Worker.
// (Bun mendukung Worker dari Blob URL, jadi jalur JS bisa diuji nyata di sini.)
// Jalur Python (Pyodide via CDN) TIDAK diuji di sini — hanya bisa diverifikasi
// di browser sungguhan.
import { describe, expect, test } from 'bun:test'
import {
  bahasaBisaDijalankan,
  batasiOutput,
  buatSkripWorkerJS,
  jalankanJavaScript,
  MAX_OUTPUT_CHARS,
} from './CodeRunner'

describe('bahasaBisaDijalankan', () => {
  test('javascript & python bisa, bahasa lain tidak', () => {
    expect(bahasaBisaDijalankan('javascript')).toBe(true)
    expect(bahasaBisaDijalankan('python')).toBe(true)
    expect(bahasaBisaDijalankan('java')).toBe(false)
    expect(bahasaBisaDijalankan('c')).toBe(false)
    expect(bahasaBisaDijalankan('cpp')).toBe(false)
    expect(bahasaBisaDijalankan('sql')).toBe(false)
  })
})

describe('batasiOutput', () => {
  test('output pendek lolos utuh', () => {
    expect(batasiOutput('halo')).toBe('halo')
  })
  test('output panjang dipotong + diberi penanda', () => {
    const panjang = 'x'.repeat(MAX_OUTPUT_CHARS + 100)
    const hasil = batasiOutput(panjang)
    expect(hasil.length).toBeLessThan(panjang.length)
    expect(hasil).toContain('dipotong')
  })
})

describe('buatSkripWorkerJS', () => {
  test('meng-override console.log dan menyematkan kode', () => {
    const skrip = buatSkripWorkerJS("console.log('uji')")
    expect(skrip).toContain('console.log =')
    expect(skrip).toContain("console.log('uji')")
    expect(skrip).toContain('postMessage')
  })
})

describe('jalankanJavaScript', () => {
  test('console.log ditangkap sebagai stdout', async () => {
    const hasil = await jalankanJavaScript("console.log('halo'); console.log(1 + 2)")
    expect(hasil.status).toBe('selesai')
    expect(hasil.stdout).toBe('halo\n3')
    expect(hasil.stderr).toBe('')
    expect(hasil.timedOut).toBe(false)
  })

  test('error runtime ditampilkan, bukan crash', async () => {
    const hasil = await jalankanJavaScript("throw new Error('meledak')")
    expect(hasil.status).toBe('error')
    expect(hasil.stderr).toContain('meledak')
  })

  test('console.error masuk ke stderr', async () => {
    const hasil = await jalankanJavaScript("console.error('ups')")
    expect(hasil.status).toBe('selesai')
    expect(hasil.stderr).toBe('ups')
  })

  test('loop tanpa akhir dihentikan oleh timeout', async () => {
    const mulai = Date.now()
    const hasil = await jalankanJavaScript('while (true) {}', 500)
    expect(hasil.status).toBe('timeout')
    expect(hasil.timedOut).toBe(true)
    expect(Date.now() - mulai).toBeLessThan(5000)
  })

  test('worker dibersihkan: dua run berurutan tidak bocor state', async () => {
    const a = await jalankanJavaScript("console.log('satu')")
    const b = await jalankanJavaScript("console.log('dua')")
    expect(a.stdout).toBe('satu')
    expect(b.stdout).toBe('dua')
  })
})
