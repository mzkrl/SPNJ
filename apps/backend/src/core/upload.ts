// SuperPNJ — core/upload.ts — SATU-SATUNYA pintu upload/MinIO (D-7, panduan §2h,
// security.md §2g G-01–G-04, §4.1 P0-10).
// DIGABUNG rekonsiliasi 25 Nov 2026 dari lib/upload.ts + storage/minio.ts
// (keduanya DIHAPUS — jangan ada dua implementasi upload yang hidup):
//   - API scaffold (dipakai production: complaint routes, event service/routes):
//     `s3`, `uploadToMinio`, `deleteFromMinio`, `streamFromMinio` — perilaku
//     TIDAK berubah.
//   - API lib (validasi + gerbang `allowed` + presigned GET + dua bucket):
//     `validateFile`, `uploadFile`, `deleteUploadedFile`,
//     `presignPrivateDownload`, `streamDownload`, `streamPrivateDownload`,
//     `sanitizeOriginalName`, `buildObjectKey`, `isInlineMime`,
//     `MAX_FILE_SIZE`, `PRIVATE_URL_TTL_SECONDS`, `bucketNameFor`.
//   - Lapisan MinIO (dulu storage/minio.ts): `PUBLIC_BUCKET`, `PRIVATE_BUCKET`,
//     `getClients`, `putObject`, `deleteObject`, `presignGet`, `getObjectStream`
//     + interface client minimal (Put/Presign/Stream/DeleteClient) untuk mock.
// - JANGAN install @aws-sdk/client-s3 (berat) — pakai Bun S3Client built-in.
// - file-type TIDAK dibundel di Elysia 2 — cek magic bytes MANUAL.
// - Nama file acak UUID + ekstensi dari hasil sniff (bukan dari nama asli).
// - Nama asli hanya disimpan sebagai metadata display (disanitasi), bukan path.
// - Tolak SVG & HTML. Bucket tetap privat; download lewat backend streaming
//   setelah cek akses (bukan presigned URL — MinIO hanya localhost, P1).
// - Bila INSERT DB gagal setelah upload, hapus objek (jangan biarkan orphan).
// - Pemeriksaan BERURUTAN, gagal di langkah mana pun = tolak TANPA menyimpan:
//     1. ukuran maks 2 MB (cek murah, dari File.size — sebelum baca isi),
//     2. magic bytes MANUAL dari 4–16 byte pertama (allowlist JPEG/PNG/WebP/PDF).
//        JANGAN percaya ekstensi atau Content-Type — file `test.html` yang
//        dinamai `foto.jpg` HARUS ditolak.
// - Bucket: public-assets (boleh public-read) vs private-docs (wajib privat).
//   File privat HANYA lewat presigned GET (expiresIn 300 detik) atau streaming
//   backend — keduanya HANYA setelah cek ownership/RBAC. Parameter `allowed`
//   adalah gerbang itu: route WAJIB mengisinya dari hasil cek hak
//   (pelapor/petugas/admin yang menangani), bukan `true` mentah.
// - `s3` (scaffold) memakai SATU bucket dari env.minioBucket — dipakai
//   pemanggil lama (complaint/event). API dua-bucket memakai getClients()
//   (public/private) — pemanggil baru sebaiknya memakai uploadFile() dengan
//   `bucket: 'public' | 'private'` yang eksplisit.

import { S3Client } from 'bun'
import { env } from '../env'
import { AppError } from '../errors'

export const s3 = new S3Client({
  endpoint: env.minioEndpoint,
  bucket: env.minioBucket,
  accessKeyId: env.minioAccessKey,
  secretAccessKey: env.minioSecretKey,
})

export const MAX_FILE_SIZE = 2 * 1024 * 1024 // 2 MB (G-01)
export const PRIVATE_URL_TTL_SECONDS = 300 // presigned GET privat (panduan §2h)

export const PUBLIC_BUCKET = 'public-assets'
export const PRIVATE_BUCKET = 'private-docs'

export type BucketName = typeof PUBLIC_BUCKET | typeof PRIVATE_BUCKET
export type UploadBucket = 'public' | 'private'
export const bucketNameFor = (b: UploadBucket): BucketName => (b === 'public' ? PUBLIC_BUCKET : PRIVATE_BUCKET)

// ---------------------------------------------------------------------------
// Lapisan MinIO (dulu storage/minio.ts) — DUMB: tanpa validasi file, tanpa
// cek hak akses. Validasi ada di validateFile(); cek ownership/RBAC ada di
// route pemanggil (sebelum presign/stream). Kredensial HANYA dari env.ts.
// ---------------------------------------------------------------------------

/** Interface minimal yang dipakai lapisan ini — mock di test cukup mengisi ini. */
export interface PutClient {
  write(key: string, data: Blob, options?: { type?: string }): Promise<unknown>
}

export interface PresignClient {
  presign(key: string, options?: { expiresIn?: number }): string
}

export interface StreamClient {
  file(key: string): { stream(): ReadableStream<Uint8Array> }
}

export interface DeleteClient {
  delete(key: string): Promise<unknown>
}

export interface MinioClients {
  publicClient: S3Client
  privateClient: S3Client
}

function createClient(bucket: string): S3Client {
  return new S3Client({
    endpoint: env.minioEndpoint,
    bucket,
    accessKeyId: env.minioAccessKey,
    secretAccessKey: env.minioSecretKey,
  })
}

let clients: MinioClients | undefined

/** Lazy — jangan buat koneksi di top-level modul (panduan §2a butir 5). */
export function getClients(): MinioClients {
  if (!clients) {
    clients = {
      publicClient: createClient(PUBLIC_BUCKET),
      privateClient: createClient(PRIVATE_BUCKET),
    }
  }
  return clients
}

function clientFor(bucket: BucketName, c: MinioClients = getClients()): S3Client {
  return bucket === PUBLIC_BUCKET ? c.publicClient : c.privateClient
}

/** Simpan objek. Dipanggil HANYA setelah validateFile() memvalidasi file. */
export async function putObject(
  bucket: BucketName,
  key: string,
  data: Blob,
  mime: string,
  client?: PutClient,
): Promise<void> {
  const c = client ?? clientFor(bucket)
  await c.write(key, data, { type: mime })
}

/** Hapus objek (dipakai bila INSERT DB gagal setelah upload — cegah orphan). */
export async function deleteObject(bucket: BucketName, key: string, client?: DeleteClient): Promise<void> {
  const c = client ?? clientFor(bucket)
  await c.delete(key)
}

/**
 * Presigned GET untuk file privat — signing lokal, TIDAK butuh MinIO hidup.
 * WAJIB dipanggil hanya setelah route mengecek ownership/RBAC
 * (presignPrivateDownload menegakkannya via `allowed`).
 */
export function presignGet(key: string, expiresIn = 300, client?: PresignClient): string {
  const c = client ?? clientFor(PRIVATE_BUCKET)
  return c.presign(key, { expiresIn })
}

/** Stream mentah objek (tanpa header HTTP) — header diatur di streamDownload. */
export function getObjectStream(
  bucket: BucketName,
  key: string,
  client?: StreamClient,
): ReadableStream<Uint8Array> {
  const c = client ?? clientFor(bucket)
  return c.file(key).stream()
}

// ---------------------------------------------------------------------------
// Magic bytes + validasi (allowlist JPEG/PNG/WebP/PDF)
// ---------------------------------------------------------------------------

const ascii = (b: Uint8Array, a: number, z: number) => String.fromCharCode(...b.slice(a, z))

const SIGS: ReadonlyArray<{ mime: string; ext: string; ok: (b: Uint8Array) => boolean }> = [
  { mime: 'image/jpeg', ext: 'jpg', ok: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: 'image/png',
    ext: 'png',
    ok: (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v),
  },
  { mime: 'image/webp', ext: 'webp', ok: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP' },
  { mime: 'application/pdf', ext: 'pdf', ok: (b) => ascii(b, 0, 5) === '%PDF-' },
] as const

export type Sniffed = { mime: string; ext: string }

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

// ---------------------------------------------------------------------------
// API scaffold (perilaku TIDAK berubah — dipakai complaint routes + event)
// ---------------------------------------------------------------------------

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

/**
 * Cek keberadaan objek di MinIO (HEAD/stat — putaran 12, RENDAH-3).
 * Dipakai resolveAttachment complaint: `foto_url`/`lampiran_url` yang
 * berbentuk key internal tapi tidak ada objeknya ditolak 400, supaya key
 * karangan tidak tersimpan lalu 404 belakangan saat diunduh. Bun S3File
 * `.exists()` melempar bila MinIO tidak terjangkau — pemanggil
 * memperlakukannya sebagai "tidak ada" (400), bukan 500, supaya
 * kegagalan storage tidak lolos sebagai laporan tanpa lampiran yang sah.
 * false juga bila key tidak ada (404 dari S3).
 */
export async function objectExists(key: string): Promise<boolean> {
  try {
    return await s3.file(key).exists()
  } catch {
    return false
  }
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

// ---------------------------------------------------------------------------
// API dua-bucket (dulu lib/upload.ts) — validasi + gerbang `allowed`
// ---------------------------------------------------------------------------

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
