// SuperPNJ — scripts/spike-minio.ts — Gate 4 spike test (E-03).
// Upload 1 MB via Bun S3Client -> MinIO, baca kembali, hapus.
// Dijalankan: `bun scripts/spike-minio.ts` (butuh MINIO_* di .env).
// Keluar 0 bila lolos. JANGAN install @aws-sdk/client-s3 (berat).
import { S3Client } from 'bun'

const s3 = new S3Client({
  endpoint: Bun.env.MINIO_ENDPOINT ?? 'http://localhost:9000',
  bucket: Bun.env.MINIO_BUCKET ?? 'superpnj',
  accessKeyId: Bun.env.MINIO_ACCESS_KEY ?? '',
  secretAccessKey: Bun.env.MINIO_SECRET_KEY ?? '',
})

const key = `spike-test/${crypto.randomUUID()}.bin`
const data = new Uint8Array(1024 * 1024).fill(0x41) // 1 MB huruf 'A'

await s3.write(key, data, { type: 'application/octet-stream' })
console.log('Upload 1 MB: OK ->', key)

const back = await s3.file(key).arrayBuffer()
console.log('Baca kembali:', back.byteLength, 'byte', back.byteLength === data.byteLength ? '(cocok)' : '(TIDAK COCOK)')
if (back.byteLength !== data.byteLength) process.exit(1)

// Presigned GET (private-docs) — hanya cek URL terbentuk, bukan dibuka browser.
const url = s3.presign(key, { expiresIn: 300 })
console.log('Presigned GET (300 dtk):', String(url).slice(0, 80) + '...')

await s3.delete(key)
console.log('Hapus objek uji: OK')
console.log('LOLOS: MinIO upload + baca + presigned GET')
