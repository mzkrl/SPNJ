// SuperPNJ — routes/complaint/photo.ts — validasi foto laporan DI FRONTEND,
// SEBELUM dikirim (alur C-01 langkah 1–2, panduan §2h / P0-10).
// Aturan: JPEG/PNG/WebP saja, maks 2 MB, dicek MAGIC BYTES (bukan ekstensi /
// Content-Type — file `foto.html` yang dinamai `foto.jpg` harus ditolak).
// Validasi server yang menentukan — ini hanya umpan balik dini, bukan pengganti.

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024 // 2 MB (panduan §2h butir 2)

export const ALLOWED_PHOTO_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const

const MIME_BY_MAGIC: Record<string, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

function sniffMagicBytes(head: Uint8Array): 'jpeg' | 'png' | 'webp' | null {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg'
  if (
    head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47 &&
    head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a
  ) return 'png'
  // WebP: "RIFF" + 4 byte ukuran + "WEBP"
  if (
    head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
    head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50
  ) return 'webp'
  return null
}

export type PhotoValidation =
  | { ok: true; mime: string; previewUrl: string }
  | { ok: false; error: string }

/**
 * Validasi file foto. Mengembalikan URL pratinjau (object URL) bila lolos —
 * pemanggil WAJIB memanggil URL.revokeObjectURL() saat pratinjau dibuang.
 */
export async function validatePhotoFile(file: File): Promise<PhotoValidation> {
  if (!ALLOWED_PHOTO_MIME.includes(file.type as (typeof ALLOWED_PHOTO_MIME)[number])) {
    return { ok: false, error: 'Foto harus berformat JPEG, PNG, atau WebP.' }
  }
  if (file.size > MAX_PHOTO_BYTES) {
    return { ok: false, error: `Ukuran foto maksimal 2 MB (file ini ${(file.size / 1024 / 1024).toFixed(1)} MB).` }
  }
  if (file.size === 0) {
    return { ok: false, error: 'File foto kosong — pilih file lain.' }
  }
  let head: Uint8Array
  try {
    head = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  } catch {
    return { ok: false, error: 'Foto tidak bisa dibaca — pilih file lain.' }
  }
  const kind = sniffMagicBytes(head)
  if (!kind) {
    return { ok: false, error: 'Isi file bukan foto JPEG/PNG/WebP (nama file tidak bisa dipercaya — isinya yang diperiksa).' }
  }
  if (MIME_BY_MAGIC[kind] !== file.type) {
    return { ok: false, error: `Isi file adalah ${MIME_BY_MAGIC[kind]}, bukan ${file.type} — simpan ulang dengan format yang benar.` }
  }
  return { ok: true, mime: file.type, previewUrl: URL.createObjectURL(file) }
}

/** Dipakai test unit: sniff tanpa DOM/File. */
export function sniffMagicBytesForTest(head: Uint8Array): 'jpeg' | 'png' | 'webp' | null {
  return sniffMagicBytes(head)
}
