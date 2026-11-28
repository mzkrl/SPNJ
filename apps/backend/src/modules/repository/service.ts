// SuperPNJ — Modul H Repository — service.ts.
// Implementasi kontrak `RepositoryService` di ./routes.ts.
// Satu-satunya penulis tabel `karya_ilmiah` dari Modul H.
//
// ATURAN YANG DITEGAKKAN FILE INI:
// - Katalog: DEFAULT hanya status 'dipublikasikan' untuk SEMUA peran
//   (walkthrough 28 Nov 2026, defect #13); admin boleh memfilter status
//   secara EKSPLISIT (?status=... — antrean kurasi). Filter status dari
//   non-admin DIABAIKAN (bukan 403). `milik_saya=true` membatasi ke karya
//   penulis_id = pemanggil, semua status (setara H02).
// - Detail/unduh: karya belum dipublikasikan hanya bisa dilihat pemilik,
//   pembimbing, atau admin — selain itu null → 404 (IDOR tidak membocorkan
//   keberadaan baris).
// - Transisi kurasi TERTUTUP: diajukan -> disetujui / ditolak;
//   disetujui -> dipublikasikan. Selain itu 422 INVALID_TRANSITION.
//   Kurasi menulis audit_log DALAM transaksi yang sama (P0-05).
// - Unggah: SATU file PDF, maks 2 MB (MAX_FILE_SIZE di core/upload.ts),
//   magic bytes %PDF- dicek MANUAL (validateFile) — ekstensi/Content-Type
//   tidak dipercaya. Key MinIO `repository/<id>.pdf` di bucket private-docs.
//   Urutan: validasi metadata + file → upload MinIO → INSERT + audit DALAM
//   transaksi → bila transaksi gagal, objek MinIO dihapus (cegah orphan).
// - Unduh: increment `unduhan` DALAM transaksi (FOR UPDATE), lalu presigned
//   GET privat (300 detik, signing lokal — tidak butuh MinIO hidup).
//   file_key NULL → 404 NOT_FOUND 'File karya belum tersedia' (kode
//   FILE_BELUM_TERSEDIA TIDAK ADA di daftar tertutup @superpnj/shared,
//   jadi dipakai NOT_FOUND + pesan yang jelas — lihat laporan ke koordinator).
// - Fallback `file_url` TIDAK dipakai: multipart (pola complaint C102,
//   `t.File()` polos) typecheck dan sudah terbukti jalan di codebase ini,
//   jadi unggah SELALU lewat file PDF.
// - TIDAK ADA notifikasi untuk modul ini (kontrak tidak memintanya) —
//   kurasi cukup tercatat di audit_log.
//
// PERHATIAN — WIRING AUDIT (koordinator, SEBELUM modul ini di-mount):
//   Pemanggilan audit di bawah memakai aksi 'KARYA_DIUNGGAH' /
//   'KARYA_DIKURASI' + entitas 'karya_ilmiah' yang BELUM ADA di
//   core/audit.ts (file shared — modul ini DILARANG mengubahnya). Supaya
//   typecheck tetap hijau, keduanya di-cast (`as AuditAction` /
//   `as AuditEntity`). Di RUNTIME, audit.write() MENOLAK aksi/entitas di
//   luar daftar tertutup — jadi SAMPAI koordinator menambahkan:
//     AUDIT_ACTIONS += 'KARYA_DIUNGGAH', 'KARYA_DIKURASI'
//     AUDIT_ENTITIES += 'karya_ilmiah'
//     modulForEntity: case 'karya_ilmiah' → 'repository' (kolom modul
//     VARCHAR(10) — 'repository' tepat 10 karakter, muat)
//   ...POST /repository/karya dan PATCH .../kurasi akan 500
//   ('audit.write: aksi tidak dikenal') dan transaksinya rollback penuh
//   (tidak ada karya tanpa jejak audit). Itu perilaku yang BENAR menurut
//   kontrak L4 — bukan bug modul ini.

import { deleteObject, presignPrivateDownload, putObject, validateFile, PRIVATE_BUCKET, PRIVATE_URL_TTL_SECONDS } from '../../core/upload'
import { escapeLikePattern, getSql } from '../../core/db'
import { write as writeAudit, type AuditAction, type AuditEntity, type AuditTx } from '../../core/audit'
import { AppError, mapPgError } from '../../errors'
import type {
  KaryaIlmiahDTO,
  KaryaJenis,
  KaryaStatus,
  RepositoryService,
  ServiceAuth,
  UnduhKaryaDTO,
} from './routes'

// ---------------------------------------------------------------------------
// Konstanta
// ---------------------------------------------------------------------------

/** Aksi audit Modul H — BELUM ADA di core/audit.ts (lihat header). */
const AUDIT_UNGGAH = 'KARYA_DIUNGGAH' as AuditAction
const AUDIT_KURASI = 'KARYA_DIKURASI' as AuditAction
/** Entitas audit Modul H — BELUM ADA di core/audit.ts (lihat header). */
const AUDIT_ENTITY = 'karya_ilmiah' as AuditEntity

// ---------------------------------------------------------------------------
// Error helpers (OpenAPI §1.4: VALIDATION_ERROR = 400, INVALID_TRANSITION = 422)
// ---------------------------------------------------------------------------

function validationError(message: string, details?: unknown): AppError {
  const err = new AppError(400, 'VALIDATION_ERROR', message)
  if (details !== undefined) (err as AppError & { details?: unknown }).details = details
  return err
}

function invalidTransition(message: string): AppError {
  return new AppError(422, 'INVALID_TRANSITION', message)
}

/** Cast tx postgres.js (punya .savepoint) ke tipe template-tag Core. */
const asAuditTx = (tx: unknown): AuditTx => tx as AuditTx

function isAdmin(auth: ServiceAuth): boolean {
  return auth.activeRole === 'admin_jurusan' || auth.activeRole === 'super_admin'
}

function isPenulis(auth: ServiceAuth): boolean {
  return auth.activeRole === 'mahasiswa' || auth.activeRole === 'dosen'
}

async function requireAdmin(auth: ServiceAuth): Promise<void> {
  if (!isAdmin(auth)) {
    throw new AppError(403, 'FORBIDDEN', 'Hanya Admin Jurusan yang boleh melakukan aksi ini')
  }
}

async function requirePenulis(auth: ServiceAuth): Promise<void> {
  if (!isPenulis(auth)) {
    throw new AppError(403, 'FORBIDDEN', 'Hanya mahasiswa dan dosen yang boleh melakukan aksi ini')
  }
}

function iso(v: unknown): string | null {
  if (v == null) return null
  if (v instanceof Date) return v.toISOString()
  return String(v)
}

/** Karya boleh dilihat pemanggil? Dipublikasikan → semua; selain itu pemilik / pembimbing / admin. */
function canView(auth: ServiceAuth, row: KaryaRow): boolean {
  if (row.status === 'dipublikasikan') return true
  if (isAdmin(auth)) return true
  if (row.penulis_id === auth.userId) return true
  if (row.pembimbing_id !== null && row.pembimbing_id === auth.userId) return true
  return false
}

// ---------------------------------------------------------------------------
// Baris DB -> DTO (file_key TIDAK diekspos — hanya ada_file + file_nama)
// ---------------------------------------------------------------------------

interface KaryaRow {
  id: string
  judul: string
  penulis_id: string
  penulis_nama: string
  pembimbing_id: string | null
  pembimbing_nama: string | null
  prodi: string
  tahun: number
  jenis: KaryaJenis
  abstrak: string
  kata_kunci: string | null
  file_key: string | null
  file_nama: string | null
  status: KaryaStatus
  unduhan: number
  created_at: Date | string
  updated_at: Date | string
}

function toKaryaDTO(r: KaryaRow): KaryaIlmiahDTO {
  return {
    id: r.id,
    judul: r.judul,
    penulis_id: r.penulis_id,
    penulis_nama: r.penulis_nama,
    pembimbing_id: r.pembimbing_id,
    pembimbing_nama: r.pembimbing_nama,
    prodi: r.prodi,
    tahun: r.tahun,
    jenis: r.jenis,
    abstrak: r.abstrak,
    kata_kunci: r.kata_kunci,
    file_nama: r.file_nama,
    ada_file: r.file_key !== null,
    status: r.status,
    unduhan: r.unduhan,
    created_at: iso(r.created_at) ?? '',
    updated_at: iso(r.updated_at) ?? '',
  }
}

// ---------------------------------------------------------------------------
// Fragmen SELECT (dipakai list + single-getter; JOIN users hanya label)
// ---------------------------------------------------------------------------

const KARYA_SELECT = `
  SELECT k.id, k.judul, k.penulis_id, u.nama AS penulis_nama,
         k.pembimbing_id, p.nama AS pembimbing_nama,
         k.prodi, k.tahun, k.jenis, k.abstrak, k.kata_kunci,
         k.file_key, k.file_nama, k.status, k.unduhan,
         k.created_at, k.updated_at
  FROM karya_ilmiah k
  JOIN users u ON u.id = k.penulis_id
  LEFT JOIN users p ON p.id = k.pembimbing_id`

// ---------------------------------------------------------------------------
// Service — 6 method kontrak RepositoryService
// ---------------------------------------------------------------------------

export const repositoryService: RepositoryService = {
  // --- H01 — katalog karya (scope status di sini) ---
  async listKarya(auth, query) {
    const sql = getSql()
    const q = query.q?.trim() ? `%${escapeLikePattern(query.q.trim())}%` : null
    // KATALOG PUBLIK (walkthrough 28 Nov 2026, defect #13 — list berisi
    // Ditolak + Diajukan padahal header mengklaim hanya yang
    // dipublikasikan): DEFAULT status = 'dipublikasikan' untuk SEMUA
    // peran, termasuk admin. Sebelumnya admin tanpa filter eksplisit
    // mendapat semua status — itulah yang tampil di halaman katalog
    // admin/petugas/super admin. Admin TETAP bisa melihat antrean kurasi
    // dengan filter status EKSPLISIT (?status=diajukan — dipakai dropdown
    // "Status kurasi" di Katalog.tsx); filter status eksplisit dari
    // non-admin tetap DIABAIKAN (bukan 403).
    // `milik_saya=true` (aditif, walkthrough #13/#16 — "Karya saya"
    // halaman Unggah): batasi ke karya penulis_id = pemanggil, semua
    // status (sama seperti H02 /karya/saya) — pemilik harus bisa melihat
    // status kurasi karyanya sendiri (diajukan/ditolak); filter status
    // eksplisit tetap mempersempit bila dikirim. Enum Postgres dicast
    // eksplisit (::karya_jenis_enum / ::karya_status_enum) supaya
    // parameter teks tidak gagal perbandingan.
    const milikSaya = query.milik_saya === true
    const penulisId = milikSaya ? auth.userId : null
    const statusFilter = milikSaya
      ? (query.status ?? null)
      : (isAdmin(auth) && query.status ? query.status : 'dipublikasikan')
    const rows = await sql<Array<KaryaRow>>`
      ${sql.unsafe(KARYA_SELECT)}
      WHERE (${q ?? null}::text IS NULL
             OR k.judul ILIKE ${q ?? null} OR u.nama ILIKE ${q ?? null} OR k.abstrak ILIKE ${q ?? null})
        AND (${query.jenis ?? null}::text IS NULL OR k.jenis = ${query.jenis ?? null}::karya_jenis_enum)
        AND (${query.prodi ?? null}::text IS NULL OR k.prodi = ${query.prodi ?? null})
        AND (${query.tahun ?? null}::int IS NULL OR k.tahun = ${query.tahun ?? null})
        AND (${statusFilter}::text IS NULL OR k.status = ${statusFilter}::karya_status_enum)
        AND (${penulisId}::uuid IS NULL OR k.penulis_id = ${penulisId})
      ORDER BY k.created_at DESC, k.id DESC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM karya_ilmiah k
      JOIN users u ON u.id = k.penulis_id
      WHERE (${q ?? null}::text IS NULL
             OR k.judul ILIKE ${q ?? null} OR u.nama ILIKE ${q ?? null} OR k.abstrak ILIKE ${q ?? null})
        AND (${query.jenis ?? null}::text IS NULL OR k.jenis = ${query.jenis ?? null}::karya_jenis_enum)
        AND (${query.prodi ?? null}::text IS NULL OR k.prodi = ${query.prodi ?? null})
        AND (${query.tahun ?? null}::int IS NULL OR k.tahun = ${query.tahun ?? null})
        AND (${statusFilter}::text IS NULL OR k.status = ${statusFilter}::karya_status_enum)
        AND (${penulisId}::uuid IS NULL OR k.penulis_id = ${penulisId})`
    return { items: rows.map(toKaryaDTO), total: counted[0]?.n ?? 0 }
  },

  // --- H03 — detail karya (scope: belum dipublikasikan → pemilik/pembimbing/admin) ---
  async getKarya(auth, id) {
    const sql = getSql()
    const rows = await sql<Array<KaryaRow>>`
      ${sql.unsafe(KARYA_SELECT)}
      WHERE k.id = ${id} LIMIT 1`
    const row = rows[0]
    if (!row) return null
    if (!canView(auth, row)) return null
    return toKaryaDTO(row)
  },

  // --- H02 — karya milik saya (semua status, urutan terbaru dulu) ---
  async listKaryaSaya(auth, query) {
    const sql = getSql()
    const rows = await sql<Array<KaryaRow>>`
      ${sql.unsafe(KARYA_SELECT)}
      WHERE k.penulis_id = ${auth.userId}
      ORDER BY k.created_at DESC, k.id DESC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM karya_ilmiah k
      WHERE k.penulis_id = ${auth.userId}`
    return { items: rows.map(toKaryaDTO), total: counted[0]?.n ?? 0 }
  },

  // --- H04 — unggah karya baru (mahasiswa/dosen; PDF ≤ 2 MB; status 'diajukan') ---
  async createKarya(auth, input) {
    await requirePenulis(auth)
    const sql = getSql()
    // Normalisasi tahun: FormData mengirim string '2024', JSON mengirim angka.
    const tahun = typeof input.tahun === 'string' ? Number.parseInt(input.tahun, 10) : input.tahun
    if (!Number.isInteger(tahun) || tahun < 2000 || tahun > 2100) {
      throw validationError('Tahun harus antara 2000 dan 2100', [{ field: 'tahun', issue: 'tahun harus 2000..2100' }])
    }
    // Pembimbing (bila diisi) harus dosen aktif yang terdaftar.
    if (input.pembimbing_id) {
      const dosen = await sql<Array<{ user_id: string }>>`
        SELECT user_id FROM pengguna_peran
        WHERE user_id = ${input.pembimbing_id} AND role = 'dosen' AND aktif = TRUE LIMIT 1`
      if (!dosen[0]) {
        throw validationError('Pembimbing harus dosen aktif yang terdaftar', [
          { field: 'pembimbing_id', issue: 'bukan dosen aktif' },
        ])
      }
    }
    // Validasi file BERURUTAN (P0-10): ukuran ≤ 2 MB, lalu magic bytes.
    // validateFile menerima JPEG/PNG/WebP/PDF — Repository HANYA PDF.
    const validated = await validateFile(input.file)
    if (validated.ext !== 'pdf' || validated.mime !== 'application/pdf') {
      throw new AppError(415, 'VALIDATION_ERROR', 'Hanya file PDF yang diterima')
    }
    const id = crypto.randomUUID()
    const key = `repository/${id}.pdf`
    // Upload dulu (di luar transaksi DB), lalu INSERT + audit dalam transaksi.
    await putObject(PRIVATE_BUCKET, key, input.file, 'application/pdf')
    try {
      await sql.begin(async (tx) => {
        const inserted = (await tx`
          INSERT INTO karya_ilmiah (id, judul, penulis_id, pembimbing_id, prodi, tahun, jenis, abstrak, kata_kunci, file_key, file_nama, status)
          VALUES (${id}, ${input.judul}, ${auth.userId}, ${input.pembimbing_id ?? null}, ${input.prodi},
                  ${tahun}, ${input.jenis}, ${input.abstrak}, ${input.kata_kunci ?? null},
                  ${key}, ${validated.originalName}, 'diajukan')
          RETURNING id`) as Array<{ id: string }>
        if (!inserted[0]) throw new Error('INSERT karya_ilmiah tidak mengembalikan baris')
        await writeAudit(asAuditTx(tx), {
          actor: auth.userId,
          role: auth.activeRole,
          action: AUDIT_UNGGAH,
          entity: AUDIT_ENTITY,
          entityId: id,
          meta: { judul: input.judul, jenis: input.jenis, prodi: input.prodi, tahun, file_key: key },
        })
      })
    } catch (e) {
      // Transaksi gagal (termasuk audit ditolak) → hapus objek MinIO (cegah orphan).
      await deleteObject(PRIVATE_BUCKET, key).catch(() => {})
      throw mapPgError(e)
    }
    const created = await repositoryService.getKarya(auth, id)
    if (!created) throw new Error('Karya baru tidak ditemukan setelah commit')
    return created
  },

  // --- H05 — minta tautan unduh (increment unduhan + presigned GET privat) ---
  async getUnduhUrl(auth, id): Promise<UnduhKaryaDTO | null> {
    const sql = getSql()
    const result = await sql.begin(async (tx) => {
      const rows = (await tx`
        SELECT k.id, k.judul, k.penulis_id, u.nama AS penulis_nama,
               k.pembimbing_id, p.nama AS pembimbing_nama,
               k.prodi, k.tahun, k.jenis, k.abstrak, k.kata_kunci,
               k.file_key, k.file_nama, k.status, k.unduhan,
               k.created_at, k.updated_at
        FROM karya_ilmiah k
        JOIN users u ON u.id = k.penulis_id
        LEFT JOIN users p ON p.id = k.pembimbing_id
        WHERE k.id = ${id} FOR UPDATE OF k`) as Array<KaryaRow>
      const row = rows[0]
      if (!row) return null
      if (!canView(auth, row)) return null
      if (!row.file_key) {
        // Karya seed (tanpa berkas) — 404 yang jujur, unduhan TIDAK naik.
        // Pesan custom via AppError (notFound() akan menempel 'tidak
        // ditemukan' di belakang, jadi tidak dipakai di sini).
        throw new AppError(404, 'NOT_FOUND', 'File karya belum tersedia (belum diunggah)')
      }
      await tx`
        UPDATE karya_ilmiah SET unduhan = unduhan + 1, updated_at = now()
        WHERE id = ${id}`
      return { file_key: row.file_key, file_nama: row.file_nama }
    })
    if (!result) return null
    // Signing lokal — tidak butuh MinIO hidup.
    const url = presignPrivateDownload(result.file_key, { allowed: true })
    return { unduh_url: url, file_nama: result.file_nama, expires_in: PRIVATE_URL_TTL_SECONDS }
  },

  // --- H06 — kurasi karya (transisi tertutup; audit dalam transaksi) ---
  async kurasiKarya(auth, id, input) {
    await requireAdmin(auth)
    const sql = getSql()
    const allowed: Record<KaryaStatus, Array<'disetujui' | 'ditolak' | 'dipublikasikan'>> = {
      diajukan: ['disetujui', 'ditolak'],
      disetujui: ['dipublikasikan'],
      ditolak: [],
      dipublikasikan: [],
    }
    const updated = await sql.begin(async (tx) => {
      const rows = (await tx`
        SELECT k.id, k.judul, k.penulis_id, u.nama AS penulis_nama,
               k.pembimbing_id, p.nama AS pembimbing_nama,
               k.prodi, k.tahun, k.jenis, k.abstrak, k.kata_kunci,
               k.file_key, k.file_nama, k.status, k.unduhan,
               k.created_at, k.updated_at
        FROM karya_ilmiah k
        JOIN users u ON u.id = k.penulis_id
        LEFT JOIN users p ON p.id = k.pembimbing_id
        WHERE k.id = ${id} FOR UPDATE OF k`) as Array<KaryaRow>
      const row = rows[0]
      if (!row) return null
      if (!allowed[row.status].includes(input.status)) {
        throw invalidTransition(
          `Karya berstatus ${row.status} — tidak bisa dikurasi ke ${input.status}`,
        )
      }
      const updatedRows = (await tx`
        UPDATE karya_ilmiah
        SET status = ${input.status}, updated_at = now()
        WHERE id = ${id}
        RETURNING id`) as Array<{ id: string }>
      if (!updatedRows[0]) return null
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: AUDIT_KURASI,
        entity: AUDIT_ENTITY,
        entityId: id,
        meta: { dari: row.status, ke: input.status, catatan_admin: input.catatan_admin ?? null },
        sebelum: { status: row.status },
      })
      return id
    })
    if (!updated) return null
    return repositoryService.getKarya(auth, updated)
  },
}

// Re-export tipe kontrak supaya pemanggil service tidak perlu mengimpor routes.
export type { RepositoryService, ServiceAuth }
export type { KaryaIlmiahDTO, UnduhKaryaDTO }
