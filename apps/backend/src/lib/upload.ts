// SuperPNJ — lib/upload.ts — upload via backend proxy ke MinIO (panduan §2h,
// security.md §2g G-01–G-04, §4.1 P0-10).
// - Frontend TIDAK PERNAH upload langsung ke MinIO (tanpa presigned PUT dari
//   browser). Alur: frontend → POST multipart → backend periksa → backend
//   simpan ke MinIO dengan nama acak UUID → backend kembalikan ID file.
// - Pemeriksaan BERURUTAN, gagal di langkah mana pun = tolak TANPA menyimpan:
//     1. ukuran maks 2 MB (cek murah, dari File.size — sebelum baca isi),
//     2. magic bytes MANUAL dari 4–16 byte pertama (allowlist JPEG/PNG/WebP/PDF).
//        JANGAN percaya ekstensi atau Content-Type — file `test.html` yang
//        dinamai `foto.jpg` HARUS ditolak. Paket `file-type` TIDAK dibundel
//        di Elysia 2 — jangan andalkan `t.File({ type })`.
// - Nama file di MinIO: UUID + ekstensi tervalidasi (bukan nama asli pengguna
//   — cegah path traversal). Nama asli hanya disimpan sebagai metadata display
//   (disanitasi) untuk dikembalikan ke DB oleh pemanggil.
// - Bucket: public-assets (boleh public-read) vs private-docs (wajib privat).
//   File privat HANYA lewat presigned GET (expiresIn 300 detik) atau streaming
//   backend — keduanya HANYA setelah cek ownership/RBAC. Parameter `allowed`
//   di fungsi di bawah adalah gerbang itu: route WAJIB mengisinya dari hasil
//   cek hak (pelapor/petugas/admin yang menangani), bukan `true` mentah.
// - Download streaming: X-Content-Type-Options nosniff + Content-Disposition
//   inline untuk image/PDF, attachment untuk lainnya + Cache-Control private,
//   no-store. Content-Type SELALU dari hasil sniff, bukan dari input user.

import { AppError } from '../errors'
import {
  PRIVATE_BUCKET,
  PUBLIC_BUCKET,
  deleteObject,
  getClients,
  getObjectStream,
  presignGet,
  putObject,
  type BucketName,
  type DeleteClient,
  type PresignClient,
  type PutClient,
  type StreamClient,
} from '../storage/minio'

export const MAX_FILE_SIZE = 2 * 1024 * 1024 // 2 MB (G-01)
export const PRIVATE_URL_TTL_SECONDS = 300 // presigned GET privat (panduan §2h)

const ascii = (b: Uint8Array, a: number, z: number) => String.fromCharCode(...b.slice(a, z))

type Sniffed = { mime: string; ext: string }

const SIGS: ReadonlyArray<{ mime: string; ext: string; ok: (b: Uint8Array) => boolean }> = [
  { mime: 'image/jpeg', ext: 'jpg', ok: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: 'image/png',
    ext: 'png',
    ok: (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v),
  },
  { mime: 'image/webp', ext: 'webp', ok: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP' },
  { mime: 'application/pdf', ext: 'pdf', ok: (b) => ascii(b, 0, 5) === '%PDF-' },
]

export type UploadBucket = 'public' | 'private'
export const bucketNameFor = (b: UploadBucket): BucketName => (b === 'public' ? PUBLIC_BUCKET : PRIVATE_BUCKET)

/** Cek magic bytes dari 16 byte pertama. Return null = tolak (415). */
export function sniff(bytes: Uint8Array): Sniffed | null {
  if (bytes.length < 4) return null
  const hit = SIGS.find((s) => s.ok(bytes))
  return hit ? { mime: hit.mime, ext: hit.ext } : null
}

export interface ValidatedFile {
  mime: string
  ext: string
  size: number
  /** Nama asli pengguna, disanitasi — untuk metadata DB/display, BUKAN path. */
  originalName: string
}

/**
 * Sanitise nama asli untuk display/metadata: buang direktori (`../../`),
 * karakter kontrol, kutip, dan backslash; batasi 100 karakter.
 * TIDAK PERNAH dipakai sebagai nama file di MinIO.
 */
export function sanitizeOriginalName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  const clean = base.replace(/[\u0000-\u001f\u007f"\\]/g, '').trim()
  return clean.slice(0, 100) || 'file'
}

/**
 * Pemeriksaan berurutan (P0-10): 1) ukuran ≤ 2 MB, 2) magic bytes allowlist.
 * Gagal di langkah mana pun → AppError, tanpa menyimpan apa pun.
 */
export async function validateFile(file: Blob, originalName?: string): Promise<ValidatedFile> {
  if (file.size > MAX_FILE_SIZE) {
    throw new AppError(413, 'VALIDATION_ERROR', `Ukuran file maks ${MAX_FILE_SIZE / 1024 / 1024} MB`)
  }
  if (file.size === 0) {
    throw new AppError(415, 'VALIDATION_ERROR', 'File kosong')
  }
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const kind = sniff(head)
  if (!kind) {
    throw new AppError(415, 'VALIDATION_ERROR', 'Tipe file tidak didukung (JPEG, PNG, WebP, PDF saja)')
  }
  // Nama asli: eksplisit dari pemanggil, atau File.name (multipart) — selalu disanitasi.
  const name = originalName ?? (file as File).name ?? 'file'
  return { mime: kind.mime, ext: kind.ext, size: file.size, originalName: sanitizeOriginalName(name) }
}

/** Nama objek MinIO: UUID + ekstensi tervalidasi. Prefix opsional (mis. 'complaints'). */
export function buildObjectKey(ext: string, prefix?: string): string {
  const safePrefix = (prefix ?? '').replace(/[^A-Za-z0-9/_-]/g, '').replace(/^\/+|\/+$/g, '')
  return `${safePrefix ? `${safePrefix}/` : ''}${crypto.randomUUID()}.${ext}`
}

export interface UploadResult extends ValidatedFile {
  key: string
  bucket: BucketName
}

/**
 * Upload penuh: validasi → simpan ke MinIO. Panggil HANYA setelah route
 * mengecek auth/RBAC untuk aksi upload itu. Bila INSERT DB gagal setelah
 * ini, pemanggil WAJIB memanggil `deleteUploadedFile` (cegah orphan).
 */
export async function uploadFile(
  file: Blob,
  opts: { bucket: UploadBucket; prefix?: string; originalName?: string; putClient?: PutClient },
): Promise<UploadResult> {
  const validated = await validateFile(file, opts.originalName)
  const bucket = bucketNameFor(opts.bucket)
  const key = buildObjectKey(validated.ext, opts.prefix)
  await putObject(bucket, key, file, validated.mime, opts.putClient)
  return { ...validated, key, bucket }
}

/** Hapus objek yang sudah ter-upload (rollback bila INSERT DB gagal). */
export async function deleteUploadedFile(
  bucket: UploadBucket,
  key: string,
  client?: DeleteClient,
): Promise<void> {
  await deleteObject(bucketNameFor(bucket), key, client)
}

/**
 * Presigned GET file privat (expiresIn 300 detik) — HANYA setelah cek hak.
 * `allowed` WAJIB berasal dari cek ownership/RBAC route (bukan `true` mentah);
 * `false` → 403, tanpa URL apa pun yang dibuat.
 */
export function presignPrivateDownload(
  key: string,
  opts: { allowed: boolean; expiresIn?: number; presignClient?: PresignClient },
): string {
  if (!opts.allowed) throw new AppError(403, 'FORBIDDEN', 'Tidak punya izin mengakses file ini')
  const client = opts.presignClient ?? getClients().privateClient
  return presignGet(key, opts.expiresIn ?? PRIVATE_URL_TTL_SECONDS, client)
}

/** Inline hanya untuk image/PDF (G-03); sisanya attachment (tidak pernah dieksekusi). */
export function isInlineMime(mime: string): boolean {
  return mime.startsWith('image/') || mime === 'application/pdf'
}

function contentDisposition(mime: string, originalName: string): string {
  const safe = sanitizeOriginalName(originalName).replace(/[^A-Za-z0-9._-]/g, '_') || 'file'
  const kind = isInlineMime(mime) ? 'inline' : 'attachment'
  return `${kind}; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(sanitizeOriginalName(originalName))}`
}

/**
 * Streaming download lewat backend — fallback bila presigned GET tidak bisa
 * dipakai (MinIO hanya localhost, browser tidak menjangkau host-nya).
 * Route: GET /api/v1/files/{id} → cek hak → panggil ini.
 * `allowed` = hasil cek ownership/RBAC; `false` → 403 sebelum stream dimulai.
 * Content-Type SELALU dari hasil sniff saat upload (disimpan pemanggil),
 * bukan dari input pengguna.
 */
export function streamDownload(
  bucket: UploadBucket,
  key: string,
  mime: string,
  originalName: string,
  opts: { allowed: boolean; streamClient?: StreamClient },
): Response {
  if (!opts.allowed) throw new AppError(403, 'FORBIDDEN', 'Tidak punya izin mengakses file ini')
  const stream = getObjectStream(bucketNameFor(bucket), key, opts.streamClient)
  return new Response(stream, {
    headers: {
      'content-type': mime,
      'x-content-type-options': 'nosniff',
      'content-disposition': contentDisposition(mime, originalName),
      'cache-control': 'private, no-store',
    },
  })
}

/** Shortcut: stream file privat (bucket default untuk dokumen sensitif). */
export function streamPrivateDownload(
  key: string,
  mime: string,
  originalName: string,
  opts: { allowed: boolean; streamClient?: StreamClient },
): Response {
  return streamDownload('private', key, mime, originalName, opts)
}

export { PRIVATE_BUCKET, PUBLIC_BUCKET }
