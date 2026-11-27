// SuperPNJ — Modul Dokumen — service.ts.
// Implementasi kontrak `DokumenService` di ./routes.ts.
// Satu-satunya penulis tabel `dokumen` dari Modul Dokumen.
//
// ATURAN YANG DITEGAKKAN FILE INI:
// - Katalog: SEMUA peran login melihat semua dokumen (tidak ada scope
//   status — katalog ini publik internal). Filter kategori / unit / q /
//   tahun bebas untuk semua peran.
// - Detail: baris tidak ada → null → 404 (route).
// - Buat/ubah: admin_jurusan + super_admin (route sudah menjaga, service
//   mengulang cek yang sama — pertahanan berlapis).
// - Hapus: super_admin saja; hard delete; mengembalikan DTO baris yang
//   dihapus (pola api-keys revoke: 200 { data }).
// - `tautan` NULL = dokumen hanya tercatat di katalog, belum ada sumbernya
//   — dikembalikan apa adanya (NULL), TIDAK dikarang. Bila diisi, harus
//   URL http(s) (cek ringan di sini; TypeBox hanya cek panjang).
// - Mutasi menulis audit_log DALAM transaksi yang sama (P0-05).
//
// PERHATIAN — WIRING AUDIT (koordinator, SEBELUM modul ini di-mount):
//   Pemanggilan audit di bawah memakai aksi 'DOKUMEN_DIBUAT' /
//   'DOKUMEN_DIUBAH' / 'DOKUMEN_DIHAPUS' + entitas 'dokumen' yang BELUM
//   ADA di core/audit.ts (file shared — modul ini DILARANG mengubahnya).
//   Supaya typecheck tetap hijau, ketiganya di-cast (`as AuditAction` /
//   `as AuditEntity`) — pola yang sama dipakai Modul H Repository
//   (KARYA_DIUNGGAH / KARYA_DIKURASI). Di RUNTIME, audit.write() MENOLAK
//   aksi/entitas di luar daftar tertutup — jadi SAMPAI koordinator
//   menambahkan:
//     AUDIT_ACTIONS += 'DOKUMEN_DIBUAT', 'DOKUMEN_DIUBAH', 'DOKUMEN_DIHAPUS'
//     AUDIT_ENTITIES += 'dokumen'
//     modulForEntity: case 'dokumen' → 'dokumen' (kolom modul VARCHAR(10)
//     — 'dokumen' 7 karakter, muat)
//   ...POST /dokumen, PATCH /dokumen/:id, dan DELETE /dokumen/:id akan 500
//   ('audit.write: aksi tidak dikenal') dan transaksinya rollback penuh
//   (tidak ada dokumen tanpa jejak audit). Itu perilaku yang BENAR menurut
//   kontrak L4 — bukan bug modul ini.

import { getSql } from '../../core/db'
import { write as writeAudit, type AuditAction, type AuditEntity, type AuditTx } from '../../core/audit'
import { AppError, mapPgError } from '../../errors'
import type {
  DokumenCreateInput,
  DokumenDTO,
  DokumenKategori,
  DokumenService,
  DokumenUpdateInput,
  ServiceAuth,
} from './routes'

// ---------------------------------------------------------------------------
// Konstanta
// ---------------------------------------------------------------------------

/** Aksi audit Modul Dokumen — BELUM ADA di core/audit.ts (lihat header). */
const AUDIT_BUAT = 'DOKUMEN_DIBUAT' as AuditAction
const AUDIT_UBAH = 'DOKUMEN_DIUBAH' as AuditAction
const AUDIT_HAPUS = 'DOKUMEN_DIHAPUS' as AuditAction
/** Entitas audit Modul Dokumen — BELUM ADA di core/audit.ts (lihat header). */
const AUDIT_ENTITY = 'dokumen' as AuditEntity

// ---------------------------------------------------------------------------
// Error helpers (OpenAPI §1.4: VALIDATION_ERROR = 400)
// ---------------------------------------------------------------------------

function validationError(message: string, details?: unknown): AppError {
  const err = new AppError(400, 'VALIDATION_ERROR', message)
  if (details !== undefined) (err as AppError & { details?: unknown }).details = details
  return err
}

/** Cast tx postgres.js (punya .savepoint) ke tipe template-tag Core. */
const asAuditTx = (tx: unknown): AuditTx => tx as AuditTx

function isPengelola(auth: ServiceAuth): boolean {
  return auth.activeRole === 'admin_jurusan' || auth.activeRole === 'super_admin'
}

function isSuperAdmin(auth: ServiceAuth): boolean {
  return auth.activeRole === 'super_admin'
}

async function requirePengelola(auth: ServiceAuth): Promise<void> {
  if (!isPengelola(auth)) {
    throw new AppError(403, 'FORBIDDEN', 'Hanya Admin Jurusan yang boleh mengelola dokumen')
  }
}

async function requireSuperAdmin(auth: ServiceAuth): Promise<void> {
  if (!isSuperAdmin(auth)) {
    throw new AppError(403, 'FORBIDDEN', 'Hanya Super Admin yang boleh menghapus dokumen')
  }
}

function iso(v: unknown): string | null {
  if (v == null) return null
  if (v instanceof Date) return v.toISOString()
  return String(v)
}

/** Tautan (bila diisi) harus URL http(s) — katalog menautkan ke sumber asli. */
function validateTautan(tautan: string | null | undefined): void {
  if (tautan === null || tautan === undefined) return
  const t = tautan.trim()
  if (t !== tautan) {
    throw validationError('Tautan tidak boleh diawali/diakhiri spasi', [{ field: 'tautan', issue: 'spasi di ujung' }])
  }
  let url: URL
  try {
    url = new URL(t)
  } catch {
    throw validationError('Tautan harus URL yang valid (diawali http:// atau https://)', [
      { field: 'tautan', issue: 'bukan URL valid' },
    ])
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw validationError('Tautan harus URL yang valid (diawali http:// atau https://)', [
      { field: 'tautan', issue: 'protokol harus http/https' },
    ])
  }
}

// ---------------------------------------------------------------------------
// Baris DB -> DTO (tautan NULL diteruskan apa adanya — jujur, tidak dikarang)
// ---------------------------------------------------------------------------

interface DokumenRow {
  id: string
  judul: string
  kategori: DokumenKategori
  unit: string
  deskripsi: string
  tautan: string | null
  nomor_dokumen: string | null
  tahun: number | null
  created_at: Date | string
  updated_at: Date | string
}

function toDokumenDTO(r: DokumenRow): DokumenDTO {
  return {
    id: r.id,
    judul: r.judul,
    kategori: r.kategori,
    unit: r.unit,
    deskripsi: r.deskripsi,
    tautan: r.tautan,
    nomor_dokumen: r.nomor_dokumen,
    tahun: r.tahun,
    created_at: iso(r.created_at) ?? '',
    updated_at: iso(r.updated_at) ?? '',
  }
}

// ---------------------------------------------------------------------------
// Fragmen SELECT (dipakai list + single-getter)
// ---------------------------------------------------------------------------

const DOKUMEN_SELECT = `
  SELECT d.id, d.judul, d.kategori, d.unit, d.deskripsi, d.tautan,
         d.nomor_dokumen, d.tahun, d.created_at, d.updated_at
  FROM dokumen d`

// ---------------------------------------------------------------------------
// Service — 5 method kontrak DokumenService
// ---------------------------------------------------------------------------

export const dokumenService: DokumenService = {
  // --- D01 — katalog dokumen (filter kategori / unit / q / tahun) ---
  async listDokumen(_auth, query) {
    const sql = getSql()
    const q = query.q?.trim() ? `%${query.q.trim()}%` : null
    // Enum Postgres dicast eksplisit (::dokumen_kategori_enum) supaya
    // parameter teks tidak gagal perbandingan.
    const rows = await sql<Array<DokumenRow>>`
      ${sql.unsafe(DOKUMEN_SELECT)}
      WHERE (${q ?? null}::text IS NULL
             OR d.judul ILIKE ${q ?? null} OR d.deskripsi ILIKE ${q ?? null} OR d.nomor_dokumen ILIKE ${q ?? null})
        AND (${query.kategori ?? null}::text IS NULL OR d.kategori = ${query.kategori ?? null}::dokumen_kategori_enum)
        AND (${query.unit ?? null}::text IS NULL OR d.unit = ${query.unit ?? null})
        AND (${query.tahun ?? null}::int IS NULL OR d.tahun = ${query.tahun ?? null})
      ORDER BY d.kategori ASC, d.tahun DESC NULLS LAST, d.judul ASC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM dokumen d
      WHERE (${q ?? null}::text IS NULL
             OR d.judul ILIKE ${q ?? null} OR d.deskripsi ILIKE ${q ?? null} OR d.nomor_dokumen ILIKE ${q ?? null})
        AND (${query.kategori ?? null}::text IS NULL OR d.kategori = ${query.kategori ?? null}::dokumen_kategori_enum)
        AND (${query.unit ?? null}::text IS NULL OR d.unit = ${query.unit ?? null})
        AND (${query.tahun ?? null}::int IS NULL OR d.tahun = ${query.tahun ?? null})`
    return { items: rows.map(toDokumenDTO), total: counted[0]?.n ?? 0 }
  },

  // --- D02 — detail dokumen ---
  async getDokumen(_auth, id) {
    const sql = getSql()
    const rows = await sql<Array<DokumenRow>>`
      ${sql.unsafe(DOKUMEN_SELECT)}
      WHERE d.id = ${id} LIMIT 1`
    const row = rows[0]
    if (!row) return null
    return toDokumenDTO(row)
  },

  // --- D03 — tambah dokumen (admin_jurusan / super_admin; audit dalam tx) ---
  async createDokumen(auth, input: DokumenCreateInput) {
    await requirePengelola(auth)
    validateTautan(input.tautan)
    const sql = getSql()
    const id = crypto.randomUUID()
    try {
      await sql.begin(async (tx) => {
        const inserted = (await tx`
          INSERT INTO dokumen (id, judul, kategori, unit, deskripsi, tautan, nomor_dokumen, tahun)
          VALUES (${id}, ${input.judul}, ${input.kategori}, ${input.unit}, ${input.deskripsi},
                  ${input.tautan ?? null}, ${input.nomor_dokumen ?? null}, ${input.tahun ?? null})
          RETURNING id`) as Array<{ id: string }>
        if (!inserted[0]) throw new Error('INSERT dokumen tidak mengembalikan baris')
        await writeAudit(asAuditTx(tx), {
          actor: auth.userId,
          role: auth.activeRole,
          action: AUDIT_BUAT,
          entity: AUDIT_ENTITY,
          entityId: id,
          meta: { judul: input.judul, kategori: input.kategori, unit: input.unit, tahun: input.tahun ?? null },
        })
      })
    } catch (e) {
      throw mapPgError(e)
    }
    const created = await dokumenService.getDokumen(auth, id)
    if (!created) throw new Error('Dokumen baru tidak ditemukan setelah commit')
    return created
  },

  // --- D04 — ubah dokumen (admin_jurusan / super_admin; audit dalam tx) ---
  async updateDokumen(auth, id, input: DokumenUpdateInput) {
    await requirePengelola(auth)
    validateTautan(input.tautan)
    const sql = getSql()
    const updatedId = await sql.begin(async (tx) => {
      const rows = (await tx`
        SELECT d.id, d.judul, d.kategori, d.unit, d.deskripsi, d.tautan,
               d.nomor_dokumen, d.tahun, d.created_at, d.updated_at
        FROM dokumen d
        WHERE d.id = ${id} FOR UPDATE OF d`) as Array<DokumenRow>
      const row = rows[0]
      if (!row) return null
      // Field yang tidak dikirim dipertahankan dari baris lama (PATCH parsial);
      // field yang dikirim eksplisit null menimpa jadi NULL.
      const next: DokumenRow = {
        ...row,
        judul: input.judul ?? row.judul,
        kategori: input.kategori ?? row.kategori,
        unit: input.unit ?? row.unit,
        deskripsi: input.deskripsi ?? row.deskripsi,
        tautan: input.tautan !== undefined ? input.tautan : row.tautan,
        nomor_dokumen: input.nomor_dokumen !== undefined ? input.nomor_dokumen : row.nomor_dokumen,
        tahun: input.tahun !== undefined ? input.tahun : row.tahun,
      }
      await tx`
        UPDATE dokumen
        SET judul = ${next.judul}, kategori = ${next.kategori}, unit = ${next.unit},
            deskripsi = ${next.deskripsi}, tautan = ${next.tautan},
            nomor_dokumen = ${next.nomor_dokumen}, tahun = ${next.tahun}, updated_at = now()
        WHERE id = ${id}`
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: AUDIT_UBAH,
        entity: AUDIT_ENTITY,
        entityId: id,
        meta: { judul: next.judul, kategori: next.kategori, unit: next.unit, tahun: next.tahun },
        sebelum: { judul: row.judul, kategori: row.kategori, unit: row.unit, tautan: row.tautan, nomor_dokumen: row.nomor_dokumen, tahun: row.tahun },
      })
      return id
    })
    if (!updatedId) return null
    return dokumenService.getDokumen(auth, updatedId)
  },

  // --- D05 — hapus dokumen (super_admin saja; audit dalam tx; kembalikan DTO baris yang dihapus) ---
  async deleteDokumen(auth, id) {
    await requireSuperAdmin(auth)
    const sql = getSql()
    const deleted = await sql.begin(async (tx) => {
      const rows = (await tx`
        SELECT d.id, d.judul, d.kategori, d.unit, d.deskripsi, d.tautan,
               d.nomor_dokumen, d.tahun, d.created_at, d.updated_at
        FROM dokumen d
        WHERE d.id = ${id} FOR UPDATE OF d`) as Array<DokumenRow>
      const row = rows[0]
      if (!row) return null
      await tx`DELETE FROM dokumen WHERE id = ${id}`
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: AUDIT_HAPUS,
        entity: AUDIT_ENTITY,
        entityId: id,
        meta: { judul: row.judul, kategori: row.kategori, unit: row.unit },
        sebelum: { judul: row.judul, kategori: row.kategori, unit: row.unit, tautan: row.tautan, nomor_dokumen: row.nomor_dokumen, tahun: row.tahun },
      })
      return row
    })
    if (!deleted) return null
    return toDokumenDTO(deleted)
  },
}

// Re-export tipe kontrak supaya pemanggil service tidak perlu mengimpor routes.
export type { DokumenService, ServiceAuth }
export type { DokumenDTO, DokumenCreateInput, DokumenUpdateInput }
