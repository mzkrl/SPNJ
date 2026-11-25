// SuperPNJ — routes/complaint/photo.test.ts — test unit validasi foto (bun test).
// Menjalankan: bun test src/routes/complaint/
import { describe, expect, test } from 'bun:test'
import { MAX_PHOTO_BYTES, sniffMagicBytesForTest, validatePhotoFile } from './photo'

const jpegHead = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])
const pngHead = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const webpHead = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
const htmlHead = new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e, 0, 0, 0, 0, 0, 0]) // "<html>"

describe('sniffMagicBytesForTest', () => {
  test('mengenali JPEG / PNG / WebP', () => {
    expect(sniffMagicBytesForTest(jpegHead)).toBe('jpeg')
    expect(sniffMagicBytesForTest(pngHead)).toBe('png')
    expect(sniffMagicBytesForTest(webpHead)).toBe('webp')
  })
  test('menolak HTML yang dinamai foto', () => {
    expect(sniffMagicBytesForTest(htmlHead)).toBeNull()
  })
})

describe('validatePhotoFile', () => {
  test('menerima JPEG asli di bawah 2 MB', async () => {
    const file = new File([jpegHead, new Uint8Array(100)], 'foto.jpg', { type: 'image/jpeg' })
    const result = await validatePhotoFile(file)
    expect(result.ok).toBe(true)
    if (result.ok) URL.revokeObjectURL(result.previewUrl)
  })
  test('menolak file HTML bernama foto.jpg (magic bytes)', async () => {
    const file = new File([htmlHead, new Uint8Array(100)], 'foto.jpg', { type: 'image/jpeg' })
    const result = await validatePhotoFile(file)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/bukan foto/)
  })
  test('menolak tipe di luar allowlist (mis. PDF untuk laporan)', async () => {
    const file = new File([new Uint8Array(100)], 'dok.pdf', { type: 'application/pdf' })
    const result = await validatePhotoFile(file)
    expect(result.ok).toBe(false)
  })
  test('menolak file di atas 2 MB', async () => {
    const big = new Uint8Array(MAX_PHOTO_BYTES + 1)
    big[0] = 0xff
    big[1] = 0xd8
    big[2] = 0xff
    const file = new File([big], 'besar.jpg', { type: 'image/jpeg' })
    const result = await validatePhotoFile(file)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/2 MB/)
  })
})
