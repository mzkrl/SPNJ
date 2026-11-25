// SuperPNJ — core/upload.test.ts — test unit upload (tanpa MinIO hidup).
// DIGABUNG rekonsiliasi 25 Nov 2026 dari lib/upload.test.ts (28 test) +
// core/upload.test.ts (6 test sniff — ter-cakup semua di describe sniff
// lib, jadi tidak diduplikasi; total tetap 28 test).
// - Magic bytes: tiap tipe benar + palsu (.html dinamai .jpg → tolak).
// - Ukuran > 2 MB → tolak; tepat 2 MB + magic benar → lolos validasi.
// - Nama objek acak UUID (bukan nama asli; path traversal tidak lolos).
// - Presigned GET privat HANYA setelah cek hak (allowed=false → 403).
// - Presign REAL (offline, signing lokal) tanpa MinIO: URL memuat key +
//   X-Amz-Expires=300. Upload PUT memakai mock client (MinIO lokal belum ada).
// Jalankan: bun test src/core/upload.test.ts (env dummy ada di package.json test).

import { describe, expect, test } from 'bun:test'
import { AppError } from '../errors'
import {
  MAX_FILE_SIZE,
  buildObjectKey,
  deleteUploadedFile,
  getClients,
  presignPrivateDownload,
  sanitizeOriginalName,
  sniff,
  streamDownload,
  uploadFile,
  validateFile,
} from './upload'

const bytes = (...xs: number[]) => new Uint8Array(xs)
const jpeg = bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46)
const png = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
const webp = bytes(0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50)
const pdf = bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37)
const html = bytes(0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e) // '<html>'
const fileOf = (b: Uint8Array, name = 'foto.jpg') => new File([b as BlobPart], name)

describe('sniff() — magic bytes manual', () => {
  test('JPEG dikenali', () => expect(sniff(jpeg)).toEqual({ mime: 'image/jpeg', ext: 'jpg' }))
  test('PNG dikenali', () => expect(sniff(png)).toEqual({ mime: 'image/png', ext: 'png' }))
  test('WebP dikenali (RIFF....WEBP)', () => expect(sniff(webp)).toEqual({ mime: 'image/webp', ext: 'webp' }))
  test('PDF dikenali (%PDF-)', () => expect(sniff(pdf)).toEqual({ mime: 'application/pdf', ext: 'pdf' }))
  test('file .html dinamai .jpg DITOLAK', () => expect(sniff(html)).toBeNull())
  test('file .exe (MZ) DITOLAK', () => expect(sniff(bytes(0x4d, 0x5a, 0x90, 0x00))).toBeNull())
  test('SVG DITOLAK', () => expect(sniff(bytes(0x3c, 0x73, 0x76, 0x67))).toBeNull())
  test('GIF (di luar allowlist) DITOLAK', () => expect(sniff(bytes(0x47, 0x49, 0x46, 0x38))).toBeNull())
  test('file kosong / terlalu pendek DITOLAK', () => {
    expect(sniff(bytes())).toBeNull()
    expect(sniff(bytes(0xff, 0xd8))).toBeNull()
  })
  test('PNG terpotong (hanya 4 byte) DITOLAK', () => expect(sniff(bytes(0x89, 0x50, 0x4e, 0x47))).toBeNull())
})

describe('validateFile() — ukuran + magic bytes, berurutan', () => {
  test('ukuran > 2 MB → tolak 413 (sebelum magic bytes dibaca)', async () => {
    const big = new Uint8Array(MAX_FILE_SIZE + 1)
    big.set(jpeg)
    await expect(validateFile(fileOf(big))).rejects.toMatchObject({ status: 413 })
  })
  test('tepat 2 MB + magic JPEG benar → lolos', async () => {
    const exact = new Uint8Array(MAX_FILE_SIZE)
    exact.set(jpeg)
    const v = await validateFile(fileOf(exact), 'foto.jpg')
    expect(v).toMatchObject({ mime: 'image/jpeg', ext: 'jpg', size: MAX_FILE_SIZE })
  })
  test('file .html dinamai .jpg → tolak 415', async () => {
    await expect(validateFile(fileOf(html, 'foto.jpg'))).rejects.toMatchObject({ status: 415 })
  })
  test('file kosong → tolak 415', async () => {
    await expect(validateFile(fileOf(bytes()))).rejects.toMatchObject({ status: 415 })
  })
  test('nama asli disimpan sebagai metadata (disanitasi), bukan dipakai sebagai key', async () => {
    const v = await validateFile(fileOf(png), '../../etc/passwd.png')
    expect(v.originalName).toBe('passwd.png')
  })
})

describe('buildObjectKey() / sanitizeOriginalName() — nama acak UUID', () => {
  test('key = UUID + ekstensi tervalidasi, tanpa nama asli', () => {
    const key = buildObjectKey('jpg', 'complaints')
    expect(key).toMatch(/^complaints\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/)
  })
  test('dua key berbeda untuk file yang sama (acak)', () => {
    expect(buildObjectKey('png')).not.toBe(buildObjectKey('png'))
  })
  test('path traversal di prefix/nama asli tidak lolos', () => {
    expect(buildObjectKey('jpg', '../../etc')).not.toContain('..')
    expect(sanitizeOriginalName('../../etc/passwd.jpg')).toBe('passwd.jpg')
    expect(sanitizeOriginalName('a"b\\c.jpg')).toBe('c.jpg') // backslash = pemisah path → basename
  })
})

describe('uploadFile() — mock S3Client (MinIO lokal belum ada)', () => {
  test('upload valid: validasi → PUT dengan mime hasil sniff, key UUID', async () => {
    const calls: Array<{ key: string; mime?: string }> = []
    const putClient = { write: async (key: string, _d: Blob, o?: { type?: string }) => { calls.push({ key, mime: o?.type }) } }
    const res = await uploadFile(fileOf(png, 'lampiran.png'), { bucket: 'private', prefix: 'complaints', putClient })
    expect(calls).toHaveLength(1)
    expect(calls[0].mime).toBe('image/png')
    expect(res.key).toMatch(/^complaints\/[0-9a-f-]{36}\.png$/)
    expect(res.bucket).toBe('private-docs')
    expect(res.originalName).toBe('lampiran.png')
  })
  test('upload palsu: TIDAK ADA pemanggilan PUT sama sekali', async () => {
    let puts = 0
    const putClient = { write: async () => { puts++ } }
    await expect(uploadFile(fileOf(html, 'foto.jpg'), { bucket: 'private', putClient })).rejects.toMatchObject({ status: 415 })
    expect(puts).toBe(0)
  })
  test('upload > 2 MB: TIDAK ADA pemanggilan PUT', async () => {
    let puts = 0
    const putClient = { write: async () => { puts++ } }
    const big = new Uint8Array(MAX_FILE_SIZE + 1)
    big.set(jpeg)
    await expect(uploadFile(fileOf(big), { bucket: 'public', putClient })).rejects.toMatchObject({ status: 413 })
    expect(puts).toBe(0)
  })
  test('deleteUploadedFile meneruskan delete ke client', async () => {
    const deleted: string[] = []
    await deleteUploadedFile('private', 'x/y.pdf', { delete: async (k: string) => { deleted.push(k) } })
    expect(deleted).toEqual(['x/y.pdf'])
  })
})

describe('presignPrivateDownload() — hanya setelah cek hak', () => {
  test('allowed=false → 403, tanpa URL', () => {
    expect(() => presignPrivateDownload('abc.pdf', { allowed: false })).toThrow(AppError)
    expect(() => presignPrivateDownload('abc.pdf', { allowed: false })).toThrow(/Tidak punya izin/)
  })
  test('allowed=true + mock → URL dikembalikan', () => {
    const url = presignPrivateDownload('abc.pdf', {
      allowed: true,
      presignClient: { presign: (k: string, o?: { expiresIn?: number }) => `https://x/${k}?exp=${o?.expiresIn}` },
    })
    expect(url).toBe('https://x/abc.pdf?exp=300')
  })
  test('allowed=true + S3Client REAL (signing lokal, tanpa MinIO) → X-Amz-Expires=300', () => {
    const url = presignPrivateDownload('abc-123.pdf', { allowed: true, presignClient: getClients().privateClient })
    expect(url).toContain('private-docs/abc-123.pdf')
    expect(url).toContain('X-Amz-Expires=300')
  })
})

describe('streamDownload() — header aman', () => {
  const streamClient = { file: () => ({ stream: () => new ReadableStream({ start: (c) => { c.enqueue(new Uint8Array([1])); c.close() } }) }) }
  test('image/PDF → inline + nosniff + private, no-store', () => {
    const res = streamDownload('private', 'a.jpg', 'image/jpeg', 'foto liburan.jpg', { allowed: true, streamClient })
    expect(res.headers.get('content-disposition')).toMatch(/^inline; filename="foto_liburan.jpg"/)
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('content-type')).toBe('image/jpeg')
  })
  test('PDF → inline', () => {
    const res = streamDownload('private', 'a.pdf', 'application/pdf', 'dok.pdf', { allowed: true, streamClient })
    expect(res.headers.get('content-disposition')).toMatch(/^inline/)
  })
  test('allowed=false → 403 sebelum stream', () => {
    expect(() => streamDownload('private', 'a.jpg', 'image/jpeg', 'f.jpg', { allowed: false, streamClient })).toThrow(AppError)
  })
})
