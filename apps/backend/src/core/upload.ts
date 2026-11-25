// SuperPNJ — core/upload.ts — upload via backend proxy ke MinIO (D-7).
// - JANGAN install @aws-sdk/client-s3 (berat) — pakai Bun S3Client built-in.
// - file-type TIDAK lagi dibundel di Elysia 2 — cek magic bytes MANUAL (±20 baris).
// - Nama file acak UUID + ekstensi dari hasil sniff (bukan dari nama asli).
// - Nama asli hanya disimpan sebagai metadata display (disanitasi), bukan path.
// - Tolak SVG & HTML. Bucket tetap privat; download lewat backend streaming
//   setelah cek akses (bukan presigned URL — MinIO hanya localhost, P1).
// - Bila INSERT DB gagal setelah upload, hapus objek (jangan biarkan orphan).

import { S3Client } from 'bun'
import { env } from '../env'

export const s3 = new S3Client({
  endpoint: env.minioEndpoint,
  bucket: env.minioBucket,
  accessKeyId: env.minioAccessKey,
  secretAccessKey: env.minioSecretKey,
})

const ascii = (b: Uint8Array, a: number, z: number) => String.fromCharCode(...b.slice(a, z))

const SIGS = [
  { mime: 'image/jpeg', ext: 'jpg', ok: (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: 'image/png',
    ext: 'png',
    ok: (b: Uint8Array) =>
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v),
  },
  { mime: 'image/webp', ext: 'webp', ok: (b: Uint8Array) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP' },
  { mime: 'application/pdf', ext: 'pdf', ok: (b: Uint8Array) => ascii(b, 0, 5) === '%PDF-' },
] as const

export type Sniffed = { mime: string; ext: string }

/** Cek magic bytes dari 16 byte pertama. Return null = tolak (415). */
export function sniff(b: Uint8Array): Sniffed | null {
  const hit = SIGS.find((s) => s.ok(b))
  return hit ? { mime: hit.mime, ext: hit.ext } : null
}

/** Upload + kembalikan object key. Panggil HANYA setelah cek ownership/RBAC. */
export async function uploadToMinio(prefix: string, file: File): Promise<{ key: string; mime: string; ext: string }> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const kind = sniff(head)
  if (!kind) throw Object.assign(new Error('Tipe file tidak didukung'), { status: 415, code: 'VALIDATION_ERROR' })
  const key = `${prefix}/${crypto.randomUUID()}.${kind.ext}`
  await s3.write(key, file, { type: kind.mime })
  return { key, mime: kind.mime, ext: kind.ext }
}

/** Hapus objek (dipakai bila INSERT DB gagal setelah upload — cegah orphan). */
export async function deleteFromMinio(key: string): Promise<void> {
  await s3.delete(key)
}

/** Stream file privat setelah cek akses — response langsung dari MinIO. */
export function streamFromMinio(key: string, mime: string, filename: string, inline = false): Response {
  return new Response(s3.file(key).stream(), {
    headers: {
      'content-type': mime,
      'x-content-type-options': 'nosniff',
      'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${filename}"`,
      'cache-control': 'private, no-store',
    },
  })
}
