// SuperPNJ — storage/minio.ts — client MinIO via Bun S3Client built-in.
// - JANGAN install @aws-sdk/client-s3 (berat) — `import { S3Client } from 'bun'`.
// - Dua bucket (panduan §2h butir 4 / security.md G-04):
//     public-assets — boleh public-read (avatar, foto ruangan, poster event)
//     private-docs  — WAJIB privat (bukti transfer, KTM/KTP, PDF sensitif)
// - Lapisan ini DUMB: tidak ada validasi file, tidak ada cek hak akses.
//   Validasi ada di lib/upload.ts; cek ownership/RBAC ada di route yang
//   memanggil (sebelum presign/stream). Jangan panggil presign/stream
//   langsung dari route tanpa cek hak.
// - Kredensial HANYA dari env (MINIO_ACCESS_KEY / MINIO_SECRET_KEY via env.ts).
//   Jangan pernah tulis secret asli di file ini.
// - Nama bucket: konstanta di bawah. Bila VPS memakai nama lain, ubah di sini
//   (satu tempat) — JANGAN baca Bun.env langsung di file ini (env.ts adalah
//   satu-satunya tempat baca env).
// - Bucket harus SUDAH dibuat di MinIO VPS sebelum backend jalan
//   (mis. `mc mb local/public-assets` + policy public-read untuk public-assets,
//   `mc mb local/private-docs` tanpa policy publik). Modul ini tidak membuat bucket.

import { S3Client } from 'bun'
import { env } from '../env'

export const PUBLIC_BUCKET = 'public-assets'
export const PRIVATE_BUCKET = 'private-docs'

export type BucketName = typeof PUBLIC_BUCKET | typeof PRIVATE_BUCKET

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

/** Lazy — jangan buat koneksi di top-level modul (lihat panduan §2a butir 5). */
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

/** Simpan objek. Dipanggil HANYA setelah lib/upload.ts memvalidasi file. */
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
 * (lib/upload.ts `presignPrivateDownload` menegakkannya via `allowed`).
 */
export function presignGet(
  key: string,
  expiresIn = 300,
  client?: PresignClient,
): string {
  const c = client ?? clientFor(PRIVATE_BUCKET)
  return c.presign(key, { expiresIn })
}

/** Stream mentah objek (tanpa header HTTP) — header diatur di lib/upload.ts. */
export function getObjectStream(
  bucket: BucketName,
  key: string,
  client?: StreamClient,
): ReadableStream<Uint8Array> {
  const c = client ?? clientFor(bucket)
  return c.file(key).stream()
}
