// SuperPNJ — Modul B7 Surat Keterangan — service.ts.
// Implementasi kontrak `SuratService` di ./routes.ts.
// Satu-satunya penulis tabel `surat_keterangan` dari Modul B7.
//
// ATURAN YANG DITEGAKKAN FILE INI:
// - Transisi TERTUTUP: diajukan -> diproses / ditolak; diproses -> selesai /
//   ditolak; selesai / ditolak terminal. Selain itu 422 INVALID_TRANSITION.
//   Target 'diajukan' sudah ditolak TypeBox di routes (400) sebelum sampai
//   ke sini.
// - Scope peran (service, lapis kedua setelah guard routes): mahasiswa
//   HANYA miliknya (get/unduh di luar miliknya -> null -> 404, bukan 403 —
//   IDOR tidak membocorkan keberadaan baris); admin melihat semua.
// - Putusan mencatat diputuskan_oleh (admin yang memutuskan) + catatan.
// - Unduh PDF: PDF dibuat dari baris + nama/NIM pemohon (JOIN users +
//   mahasiswa); TIDAK ada gerbang status — surat apa pun boleh diunduh
//   pemohon/adminnya dan status tercetak di dalam PDF (keputusan sadar:
//   tugas tidak menetapkan gerbang status; bila Lead mau gerbang 'selesai',
//   tambah satu cek di unduhSurat sebelum buildSuratPdf).
//
// AUDIT — PERHATIAN UNTUK PEMILIK WIRING (file ini TIDAK BOLEH jalan penuh
// sebelum audit.ts dilengkapi — pemanggilan di bawah sudah ditulis dengan
// nama aksi/entitas final, tinggal tambah ke daftar tertutup; pola yang
// sama dipakai Modul G Academia di service.ts):
//  - core/audit.ts AUDIT_ACTIONS += 'SURAT_DIAJUKAN', 'SURAT_DIPUTUSKAN'.
//  - core/audit.ts AUDIT_ENTITIES += 'surat_keterangan'.
//  - core/audit.ts modulForEntity(): 'surat_keterangan' -> 'surat'
//    (kolom modul VARCHAR(10); 'surat' = 5 karakter, muat).
//  Sampai ketiganya ditambah, writeAudit() MENOLAK di runtime ("aksi tidak
//  dikenal") sehingga POST /surat dan PATCH /surat/:id/putuskan akan 500 —
//  itu sengaja (mutasi tanpa jejak audit DILARANG, P0-05): JANGAN jalankan
//  test DB Modul B7 sebelum audit.ts dilengkapi. Cast `as AuditAction` /
//  `as AuditEntity` di bawah hanya supaya file ini lolos typecheck sebelum
//  wiring; cast HARUS tetap ada sesudah wiring (tipe union di audit.ts
//  baru mengenal nama-nama itu setelah ditambah — cast tidak merugikan).
//
// ASUMSI YANG DISEDERHANAKAN:
//  A1. TIDAK ADA NOTIFIKASI. Seperti Modul G (A2 di service.ts-nya):
//      kontrak Modul B7 hanya meminta audit — tidak ada event notifikasi.
//  A2. TIDAK ADA NOMOR SURAT / TANDA TANGAN. PDF berisi jenis, nama, NIM,
//      keperluan, status, tanggal pengajuan, dan catatan admin — cukup
//      untuk demo; nomor surat resmi + tanda tangan masuk Phase 2.

import { getSql } from '../../core/db'
import { write as writeAudit, type AuditAction, type AuditEntity, type AuditTx } from '../../core/audit'
import { AppError, mapPgError, notFound } from '../../errors'
import { buildSuratPdf } from './pdf'
import type { SuratDTO, SuratJenis, SuratService, SuratStatus, ServiceAuth } from './routes'

// ---------------------------------------------------------------------------
// Konstanta
// ---------------------------------------------------------------------------

/** Transisi putusan yang diizinkan (tertutup). */
const SURAT_TRANSITIONS: Record<string, string[]> = {
  diajukan: ['diproses', 'ditolak'],
  diproses: ['selesai', 'ditolak'],
  selesai: [],
  ditolak: [],
}

/** Label jenis + status untuk PDF (bahasa polos). */
export const SURAT_JENIS_LABEL: Record<SuratJenis, string> = {
  aktif: 'Aktif Kuliah',
  beasiswa: 'Beasiswa',
  visa: 'Visa / Keperluan Luar Negeri',
  lainnya: 'Lainnya',
}

export const SURAT_STATUS_LABEL: Record<SuratStatus, string> = {
  diajukan: 'Diajukan',
  diproses: 'Diproses',
  selesai: 'Selesai',
  ditolak: 'Ditolak',
}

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

function isMahasiswa(auth: ServiceAuth): boolean {
  return auth.activeRole === 'mahasiswa'
}

async function requireAdmin(auth: ServiceAuth): Promise<void> {
  if (!isAdmin(auth)) {
    throw new AppError(403, 'FORBIDDEN', 'Hanya admin yang boleh melakukan aksi ini')
  }
}

async function requireMahasiswa(auth: ServiceAuth): Promise<void> {
  if (!isMahasiswa(auth)) {
    throw new AppError(403, 'FORBIDDEN', 'Hanya mahasiswa yang boleh melakukan aksi ini')
  }
}

// ---------------------------------------------------------------------------
// Baris DB -> DTO
// ---------------------------------------------------------------------------

interface SuratRow {
  id: string
  pemohon_id: string
  pemohon_nama: string | null
  nim: string | null
  jenis: SuratDTO['jenis']
  keperluan: string
  status: SuratDTO['status']
  diputuskan_oleh: string | null
  diputuskan_oleh_nama: string | null
  catatan_admin: string | null
  created_at: Date | string
  updated_at: Date | string
}

function toSuratDTO(r: SuratRow): SuratDTO {
  return {
    id: r.id,
    pemohon_id: r.pemohon_id,
    pemohon_nama: r.pemohon_nama,
    nim: r.nim,
    jenis: r.jenis,
    keperluan: r.keperluan,
    status: r.status,
    diputuskan_oleh: r.diputuskan_oleh,
    diputuskan_oleh_nama: r.diputuskan_oleh_nama,
    catatan_admin: r.catatan_admin,
    created_at: iso(r.created_at) ?? '',
    updated_at: iso(r.updated_at) ?? '',
  }
}

function iso(v: unknown): string | null {
  if (v == null) return null
  if (v instanceof Date) return v.toISOString()
  return String(v)
}

// ---------------------------------------------------------------------------
// Fragmen SELECT (dipakai list + single-getter; JOIN hanya untuk label)
// ---------------------------------------------------------------------------

const SURAT_SELECT = `
  SELECT s.id, s.pemohon_id, u.nama AS pemohon_nama, m.nim,
         s.jenis, s.keperluan, s.status,
         s.diputuskan_oleh, ud.nama AS diputuskan_oleh_nama,
         s.catatan_admin, s.created_at, s.updated_at
  FROM surat_keterangan s
  JOIN users u ON u.id = s.pemohon_id
  LEFT JOIN mahasiswa m ON m.user_id = s.pemohon_id
  LEFT JOIN users ud ON ud.id = s.diputuskan_oleh`

async function fetchSuratRow(id: string): Promise<SuratDTO | null> {
  const sql = getSql()
  const rows = await sql<Array<SuratRow>>`
    ${sql.unsafe(SURAT_SELECT)}
    WHERE s.id = ${id} LIMIT 1`
  return rows[0] ? toSuratDTO(rows[0]) : null
}

/** Satu surat dalam lingkup pemanggil: pemohon sendiri / admin; di luar itu null. */
async function fetchSuratInScope(auth: ServiceAuth, id: string): Promise<SuratDTO | null> {
  const sql = getSql()
  const rows = await sql<Array<SuratRow>>`
    ${sql.unsafe(SURAT_SELECT)}
    WHERE s.id = ${id} LIMIT 1`
  const row = rows[0]
  if (!row) return null
  if (isAdmin(auth)) return toSuratDTO(row)
  if (isMahasiswa(auth) && row.pemohon_id === auth.userId) return toSuratDTO(row)
  return null
}

// ---------------------------------------------------------------------------
// Service — 6 method kontrak SuratService
// ---------------------------------------------------------------------------

export const suratService: SuratService = {
  // --- B7-01 — ajukan surat (mahasiswa) ---
  async ajukanSurat(auth, input) {
    await requireMahasiswa(auth)
    const sql = getSql()
    const keperluan = input.keperluan.trim()
    if (!keperluan) {
      throw validationError('keperluan wajib diisi', [{ field: 'keperluan', issue: 'wajib diisi' }])
    }
    let suratId = ''
    try {
      suratId = await sql.begin(async (tx) => {
        const inserted = (await tx`
          INSERT INTO surat_keterangan (pemohon_id, jenis, keperluan, status)
          VALUES (${auth.userId}, ${input.jenis}, ${keperluan}, 'diajukan')
          RETURNING id`) as Array<{ id: string }>
        const created = inserted[0]
        if (!created) throw new Error('INSERT surat_keterangan tidak mengembalikan baris')
        await writeAudit(asAuditTx(tx), {
          actor: auth.userId,
          role: auth.activeRole,
          action: 'SURAT_DIAJUKAN' as AuditAction,
          entity: 'surat_keterangan' as AuditEntity,
          entityId: created.id,
          meta: { jenis: input.jenis, keperluan },
        })
        return created.id
      })
    } catch (e) {
      throw mapPgError(e)
    }
    const created = await fetchSuratRow(suratId)
    if (!created) throw new Error('Surat baru tidak ditemukan setelah commit')
    return created
  },

  // --- B7-02 — surat saya (mahasiswa) ---
  async mySurat(auth, query) {
    await requireMahasiswa(auth)
    const sql = getSql()
    const rows = await sql<Array<SuratRow>>`
      ${sql.unsafe(SURAT_SELECT)}
      WHERE s.pemohon_id = ${auth.userId}
      ORDER BY s.created_at DESC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM surat_keterangan
      WHERE pemohon_id = ${auth.userId}`
    return { items: rows.map(toSuratDTO), total: counted[0]?.n ?? 0 }
  },

  // --- B7-03 — semua surat (admin) ---
  async listSurat(auth, query) {
    await requireAdmin(auth)
    const sql = getSql()
    const rows = await sql<Array<SuratRow>>`
      ${sql.unsafe(SURAT_SELECT)}
      WHERE (${query.status ?? null}::text IS NULL OR s.status = ${query.status ?? null})
      ORDER BY s.created_at DESC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM surat_keterangan s
      WHERE (${query.status ?? null}::text IS NULL OR s.status = ${query.status ?? null})`
    return { items: rows.map(toSuratDTO), total: counted[0]?.n ?? 0 }
  },

  // --- B7-04 — detail satu surat (pemohon sendiri / admin; di luar itu null -> 404) ---
  async getSurat(auth, id) {
    return fetchSuratInScope(auth, id)
  },

  // --- B7-05 — putuskan surat (admin; transisi tertutup) ---
  async putuskanSurat(auth, id, input) {
    await requireAdmin(auth)
    const sql = getSql()
    const updated = await sql.begin(async (tx) => {
      const rows = (await tx`
        SELECT s.id, s.pemohon_id, u.nama AS pemohon_nama, m.nim,
               s.jenis, s.keperluan, s.status,
               s.diputuskan_oleh, ud.nama AS diputuskan_oleh_nama,
               s.catatan_admin, s.created_at, s.updated_at
        FROM surat_keterangan s
        JOIN users u ON u.id = s.pemohon_id
        LEFT JOIN mahasiswa m ON m.user_id = s.pemohon_id
        LEFT JOIN users ud ON ud.id = s.diputuskan_oleh
        WHERE s.id = ${id} FOR UPDATE OF s`) as Array<SuratRow>
      const row = rows[0]
      if (!row) return null
      const allowed = SURAT_TRANSITIONS[row.status] ?? []
      if (!allowed.includes(input.status)) {
        throw invalidTransition(
          `Surat berstatus ${row.status} — tidak bisa diubah ke ${input.status}`,
        )
      }
      const updatedRows = (await tx`
        UPDATE surat_keterangan
        SET status = ${input.status},
            diputuskan_oleh = ${auth.userId},
            catatan_admin = ${input.catatan_admin ?? null},
            updated_at = now()
        WHERE id = ${id}
        RETURNING id`) as Array<{ id: string }>
      if (!updatedRows[0]) return null
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: 'SURAT_DIPUTUSKAN' as AuditAction,
        entity: 'surat_keterangan' as AuditEntity,
        entityId: id,
        meta: { dari: row.status, ke: input.status, jenis: row.jenis, catatan_admin: input.catatan_admin ?? null },
        sebelum: { status: row.status },
      })
      return id
    })
    if (!updated) return null
    return fetchSuratRow(updated)
  },

  // --- B7-06 — unduh PDF surat (pemohon sendiri / admin; di luar itu null -> 404) ---
  async unduhSurat(auth, id) {
    const row = await fetchSuratInScope(auth, id)
    if (!row) return null
    const tanggal = row.created_at.slice(0, 10)
    const pdf = await buildSuratPdf({
      namaPemohon: row.pemohon_nama ?? row.pemohon_id,
      nim: row.nim,
      jenisLabel: SURAT_JENIS_LABEL[row.jenis],
      keperluan: row.keperluan,
      statusLabel: SURAT_STATUS_LABEL[row.status],
      tanggalPengajuan: tanggal,
      catatanAdmin: row.catatan_admin,
    })
    return { pdf, filename: `surat-keterangan-${row.jenis}-${tanggal}.pdf` }
  },
}

// Re-export tipe kontrak supaya pemanggil service tidak perlu mengimpor routes.
export type { SuratService, ServiceAuth }
export type { SuratDTO, SuratJenis, SuratStatus }
