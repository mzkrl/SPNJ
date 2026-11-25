// SuperPNJ — components/qr/cameraSupport.test.ts — bun test (bukan Jest/Vitest).
// Menguji failure mode TANPA crash: tanpa window/navigator (lingkungan Bun),
// klasifikasi error kamera, dan isi banner.
import { describe, expect, test } from 'bun:test'
import {
  CAMERA_DENIED_BANNER,
  cameraContext,
  isCameraContextSupported,
  isCameraDeniedError,
  MANUAL_ONLY_MESSAGE,
} from './cameraSupport'

describe('cameraContext (failure mode 2 — tanpa crash)', () => {
  test('tanpa window -> no_media_devices, tanpa throw', () => {
    expect(() => cameraContext()).not.toThrow()
    // Di lingkungan Bun test tidak ada window.
    expect(cameraContext()).toBe('no_media_devices')
    expect(isCameraContextSupported()).toBe(false)
  })
})

describe('isCameraDeniedError (failure mode 1)', () => {
  test('NotAllowedError / NotReadableError dikenali', () => {
    const denied = new DOMException('denied', 'NotAllowedError')
    const unreadable = new DOMException('busy', 'NotReadableError')
    expect(isCameraDeniedError(denied)).toBe(true)
    expect(isCameraDeniedError(unreadable)).toBe(true)
  })
  test('error lain bukan denied', () => {
    expect(isCameraDeniedError(new Error('boom'))).toBe(false)
    expect(isCameraDeniedError(null)).toBe(false)
    expect(isCameraDeniedError('NotAllowedError')).toBe(false)
  })
})

describe('banner failure mode', () => {
  test('banner izin ditolak berisi instruksi yang diputuskan panduan', () => {
    expect(CAMERA_DENIED_BANNER).toContain('kamera bawaan HP')
    expect(CAMERA_DENIED_BANNER).toContain('kode 6 huruf')
  })
  test('pesan mode manual menyebut tidak perlu kamera', () => {
    expect(MANUAL_ONLY_MESSAGE).toContain('kode 6 huruf')
  })
})
