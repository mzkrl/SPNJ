// SuperPNJ — components/qr/cameraSupport.ts — 3 failure mode kamera (panduan §2i butir 7).
// Semua fungsi di sini AMAN dipanggil di lingkungan tanpa window/navigator
// (SSR, test Bun) — tidak pernah throw, hanya mengembalikan status.

/** Hasil pemeriksaan konteks kamera — TANPA menyalakan kamera. */
export type CameraContext = 'supported' | 'insecure_context' | 'no_media_devices'

/**
 * Cek SEBELUM menyalakan kamera (failure mode 2): bila bukan secure context
 * (HTTPS/localhost) atau mediaDevices tidak ada, langsung mode input manual —
 * JANGAN coba getUserMedia, JANGAN crash.
 */
export function cameraContext(): CameraContext {
  if (typeof window === 'undefined') return 'no_media_devices'
  if (!window.isSecureContext) return 'insecure_context'
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return 'no_media_devices'
  return 'supported'
}

export function isCameraContextSupported(): boolean {
  return cameraContext() === 'supported'
}

/** Nama error getUserMedia yang berarti "kamera tidak bisa dipakai" (failure mode 1). */
const CAMERA_DENIED_NAMES = ['NotAllowedError', 'NotReadableError', 'NotFoundError', 'OverconstrainedError'] as const

export function isCameraDeniedError(error: unknown): boolean {
  const name = error instanceof Error ? error.name : typeof error === 'object' && error !== null ? (error as { name?: unknown }).name : undefined
  return typeof name === 'string' && (CAMERA_DENIED_NAMES as readonly string[]).includes(name)
}

/**
 * Banner untuk failure mode 1 (izin ditolak / layar hitam) — kata-kata persis
 * dari panduan §2i butir 7 / §2l D-12.
 */
export const CAMERA_DENIED_BANNER =
  'Kamera tidak bisa dipakai di perangkat ini. Pakai kamera bawaan HP atau ketik kode 6 huruf di bawah.'

/** Pesan mode manual untuk failure mode 2 (bukan HTTPS / tanpa mediaDevices). */
export const MANUAL_ONLY_MESSAGE =
  'Kamera tidak tersedia di halaman ini (bukan koneksi aman atau perangkat tidak mendukung kamera). Ketik kode 6 huruf di bawah — tidak perlu kamera.'
