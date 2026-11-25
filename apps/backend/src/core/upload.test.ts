// SuperPNJ — upload.test.ts — test unit helper magic bytes (tanpa MinIO).
import { describe, expect, test } from 'bun:test'
import { sniff } from './upload'

const bytes = (...xs: number[]) => new Uint8Array(xs)

describe('sniff() — magic bytes (D-7)', () => {
  test('JPEG dikenali', () => {
    expect(sniff(bytes(0xff, 0xd8, 0xff, 0xe0)))?.toEqual({ mime: 'image/jpeg', ext: 'jpg' })
  })
  test('PNG dikenali', () => {
    expect(sniff(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)))?.toEqual({ mime: 'image/png', ext: 'png' })
  })
  test('WebP dikenali (RIFF....WEBP)', () => {
    const b = bytes(...[0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
    expect(sniff(b))?.toEqual({ mime: 'image/webp', ext: 'webp' })
  })
  test('PDF dikenali (%PDF-)', () => {
    expect(sniff(bytes(0x25, 0x50, 0x44, 0x46, 0x2d)))?.toEqual({ mime: 'application/pdf', ext: 'pdf' })
  })
  test('.exe yang diganti nama .png DITOLAK (MZ header)', () => {
    expect(sniff(bytes(0x4d, 0x5a, 0x90, 0x00))).toBeNull()
  })
  test('SVG/HTML ditolak (bukan allowlist)', () => {
    expect(sniff(bytes(0x3c, 0x73, 0x76, 0x67))).toBeNull() // '<svg'
    expect(sniff(bytes(0x3c, 0x68, 0x74, 0x6d, 0x6c))).toBeNull() // '<html'
  })
})
