// SuperPNJ — Modul C2 Beasiswa — service.ts.
// Implementasi kontrak `BeasiswaService` di ./routes.ts.
// Satu-satunya penulis tabel `beasiswa` / `pengajuan_beasiswa` dari
// Modul C2 (pola pengajuan + status + putusan mengikuti Modul G Academia
// / wisuda; pola katalog mengikuti Modul F Perpustakaan).
//
// ATURAN YANG DITEGAKKAN FILE INI:
// - Pengajuan: UNIQUE (beasiswa_id, pemohon_id) adalah penentu duplikat;
//   23505 -> 409. Beasiswa harus ada (404); beasiswa yang sudah ditutup
//   (dibuka = false) tidak bisa diajukan (400 VALIDATION_ERROR).
// - Putusan: transisi TERTUTUP diajukan -> lolos_berkas / diterima /
//   ditolak; lolos_berkas -> diterima / ditolak; diterima/ditolak
//   terminal. Selain itu 422 INVALID_TRANSITION.
// - Scope peran (service, lapis kedua setelah guard routes): mahasiswa
//   HANYA miliknya (di luar miliknya -> null -> 404, bukan 403 — IDOR
//   tidak membocorkan keberadaan baris); admin melihat semua pengajuan.
// - TIDAK ADA akses tabel lintas modul langsung selain baca JOIN untuk
//   label (users.nama, beasiswa.nama — baca saja, L1–L6).
//
// AUDIT — mutasi menulis audit_log DALAM transaksi yang sama (P0-05):
// aksi 'BEASISWA_DIAJUKAN' / 'BEASISWA_DIPUTUSKAN' + entitas 'beasiswa' /
// 'pengajuan_beasiswa' sudah terdaftar di core/audit.ts (modulForEntity:
// keduanya -> 'beasiswa'). Cast `as AuditAction` / `as AuditEntity` di
// bawah hanya supaya file ini lolos typecheck; cast tidak merugikan.
// Endpoint BACA (GET daftar/detail) tidak menyentuh audit.

import { escapeLikePattern, getSql } from '../../core/db'
import { write as writeAudit, type AuditAction, type AuditEntity, type AuditTx } from '../../core/audit'
import { AppError, mapPgError, notFound } from '../../errors'
import type {
  BeasiswaDTO,
  BeasiswaService,
  PengajuanBeasiswaDTO,
  PengajuanBeasiswaStatus,
  ServiceAuth,
} from './routes'

// ---------------------------------------------------------------------------
// Konstanta
// ---------------------------------------------------------------------------

/** Transisi putusan pengajuan yang diizinkan (tertutup). */
const PENGAJUAN_TRANSITIONS: Record<string, Array<'lolos_berkas' | 'diterima' | 'ditolak'>> = {
  diajukan: ['lolos_berkas', 'diterima', 'ditolak'],
  lolos_berkas: ['diterima', 'ditolak'],
  diterima: [],
  ditolak: [],
}

function iso(v: unknown): string | null {
  if (v == null) return null
  if (v instanceof Date) return v.toISOString()
  return String(v)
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
// Baris DB -> DTO (deadline diambil ::text supaya DTO mengembalikan string)
// ---------------------------------------------------------------------------

interface BeasiswaRow {
  id: string
  nama: string
  pemberi: string
  jenis: string
  kuota: number
  deadline: string | null
  deskripsi: string | null
  dibuka: boolean
  created_at: Date | string
}

interface PengajuanRow {
  id: string
  beasiswa_id: string
  beasiswa_nama: string | null
  pemohon_id: string
  pemohon_nama: string | null
  status: PengajuanBeasiswaStatus
  catatan_admin: string | null
  created_at: Date | string
  updated_at: Date | string
  pemohon_nim: string | null
  pemohon_prodi: string | null
  /** IPK live dari nilai+mata_kuliah (float; null bila belum ada nilai). */
  ipk: number | null
  total_sks: number
}

function toBeasiswaDTO(r: BeasiswaRow): BeasiswaDTO {
  return {
    id: r.id,
    nama: r.nama,
    pemberi: r.pemberi,
    jenis: r.jenis,
    kuota: r.kuota,
    deadline: r.deadline,
    deskripsi: r.deskripsi,
    dibuka: r.dibuka,
    created_at: iso(r.created_at) ?? '',
  }
}

function toPengajuanDTO(r: PengajuanRow): PengajuanBeasiswaDTO {
  return {
    id: r.id,
    beasiswa_id: r.beasiswa_id,
    beasiswa_nama: r.beasiswa_nama,
    pemohon_id: r.pemohon_id,
    pemohon_nama: r.pemohon_nama,
    status: r.status,
    catatan_admin: r.catatan_admin,
    created_at: iso(r.created_at) ?? '',
    updated_at: iso(r.updated_at) ?? '',
    pemohon_nim: r.pemohon_nim,
    pemohon_prodi: r.pemohon_prodi,
    ipk: r.ipk === null || r.ipk === undefined ? null : Number(r.ipk),
    total_sks: Number(r.total_sks ?? 0),
    // JUJUR (walkthrough 28 Nov 2026, D17): tidak ada berkas yang
    // diunggah pelamar tersimpan di mana pun — pengajuan_beasiswa tidak
    // punya kolom berkas dan C2-03 tidak menerima file. Staf belum bisa
    // memeriksa berkas sampai flow pengajuan dilengkapi unggahan berkas.
    berkas: null,
  }
}

// ---------------------------------------------------------------------------
// Fragmen SELECT (dipakai list + single-getter; JOIN hanya untuk label)
// ---------------------------------------------------------------------------

// IPK pemohon — rumus SAMA seperti Modul G Academia (hitungIpk di
// modules/academia/service.ts): SUM(nilai_angka * sks) / SUM(sks),
// dibulatkan 2 desimal. Baca saja dari nilai + mata_kuliah (L1–L6);
// round 2 desimal -> ::float supaya JSON mengembalikan angka (postgres.js
// mengembalikan NUMERIC sebagai string).
const IPK_SELECT = `
  (SELECT round((SUM(n.nilai_angka * mk.sks) / NULLIF(SUM(mk.sks), 0))::numeric, 2)::float
   FROM nilai n JOIN mata_kuliah mk ON mk.id = n.mata_kuliah_id
   WHERE n.mahasiswa_id = pb.pemohon_id) AS ipk,
  (SELECT COALESCE(SUM(mk.sks), 0)::int
   FROM nilai n JOIN mata_kuliah mk ON mk.id = n.mata_kuliah_id
   WHERE n.mahasiswa_id = pb.pemohon_id) AS total_sks`

const PENGAJUAN_SELECT = `
  SELECT pb.id, pb.beasiswa_id, b.nama AS beasiswa_nama,
         pb.pemohon_id, u.nama AS pemohon_nama,
         pb.status, pb.catatan_admin, pb.created_at, pb.updated_at,
         m.nim AS pemohon_nim, m.prodi AS pemohon_prodi,
         ${IPK_SELECT}
  FROM pengajuan_beasiswa pb
  JOIN beasiswa b ON b.id = pb.beasiswa_id
  JOIN users u ON u.id = pb.pemohon_id
  LEFT JOIN mahasiswa m ON m.user_id = pb.pemohon_id`

async function fetchPengajuanRow(id: string): Promise<PengajuanBeasiswaDTO | null> {
  const sql = getSql()
  const rows = await sql<Array<PengajuanRow>>`
    ${sql.unsafe(PENGAJUAN_SELECT)}
    WHERE pb.id = ${id} LIMIT 1`
  return rows[0] ? toPengajuanDTO(rows[0]) : null
}

// ---------------------------------------------------------------------------
// Service — 6 method kontrak BeasiswaService
// ---------------------------------------------------------------------------

export const beasiswaService: BeasiswaService = {
  // --- C2-01 — daftar beasiswa (semua peran login, tanpa scope) ---
  async listBeasiswa(_auth, query) {
    const sql = getSql()
    const q = query.q?.trim() ? `%${escapeLikePattern(query.q.trim())}%` : null
    const rows = await sql<Array<BeasiswaRow>>`
      SELECT id, nama, pemberi, jenis, kuota,
             deadline::text AS deadline, deskripsi, dibuka, created_at
      FROM beasiswa
      WHERE (${query.dibuka ?? null}::boolean IS NULL OR dibuka = ${query.dibuka ?? null})
        AND (${q ?? null}::text IS NULL
             OR nama ILIKE ${q ?? null} OR pemberi ILIKE ${q ?? null})
      ORDER BY dibuka DESC, nama ASC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM beasiswa
      WHERE (${query.dibuka ?? null}::boolean IS NULL OR dibuka = ${query.dibuka ?? null})
        AND (${q ?? null}::text IS NULL
             OR nama ILIKE ${q ?? null} OR pemberi ILIKE ${q ?? null})`
    return { items: rows.map(toBeasiswaDTO), total: counted[0]?.n ?? 0 }
  },

  // --- C2-02 — detail beasiswa ---
  async getBeasiswa(_auth, id) {
    const sql = getSql()
    const rows = await sql<Array<BeasiswaRow>>`
      SELECT id, nama, pemberi, jenis, kuota,
             deadline::text AS deadline, deskripsi, dibuka, created_at
      FROM beasiswa WHERE id = ${id} LIMIT 1`
    return rows[0] ? toBeasiswaDTO(rows[0]) : null
  },

  // --- C2-03 — ajukan beasiswa (mahasiswa; satu kali per beasiswa) ---
  async ajukan(auth, beasiswaId) {
    await requireMahasiswa(auth)
    const sql = getSql()
    let pengajuanId = ''
    try {
      pengajuanId = await sql.begin(async (tx) => {
        const rows = (await tx`
          SELECT id, nama, dibuka, deadline, (deadline < CURRENT_DATE) AS sudah_lewat
          FROM beasiswa
          WHERE id = ${beasiswaId} FOR UPDATE`) as Array<{
          id: string
          nama: string
          dibuka: boolean
          deadline: string | null
          sudah_lewat: boolean | null
        }>
        const beasiswa = rows[0]
        if (!beasiswa) throw notFound('Beasiswa')
        if (!beasiswa.dibuka) {
          throw validationError('Beasiswa sudah ditutup — tidak bisa diajukan lagi', [
            { field: 'beasiswa_id', issue: 'beasiswa sudah ditutup' },
          ])
        }
        // KEPUTUSAN (Fase 2, putaran 2): deadline NULL = beasiswa TANPA
        // deadline — boleh diajukan kapan saja. `deadline < CURRENT_DATE`
        // menghasilkan NULL bila deadline NULL, dan NULL itu falsy, jadi
        // `sudah_lewat === true` di bawah hanya menolak bila deadline
        // BENAR-BENAR sudah lewat. TANPA perubahan perilaku: jangan wajibkan
        // NOT NULL, jangan tolak ajukan bila deadline NULL — hanya kejelasan
        // keputusan ini (lihat juga komentar BeasiswaDTO di routes.ts +
        // skema Beasiswa di dto.ts).
        if (beasiswa.sudah_lewat === true) {
          throw validationError(
            `Beasiswa sudah melewati deadline (${beasiswa.deadline}) — tidak bisa diajukan lagi`,
            [{ field: 'beasiswa_id', issue: 'deadline sudah lewat' }],
          )
        }
        const inserted = (await tx`
          INSERT INTO pengajuan_beasiswa (beasiswa_id, pemohon_id, status)
          VALUES (${beasiswaId}, ${auth.userId}, 'diajukan')
          RETURNING id`) as Array<{ id: string }>
        const created = inserted[0]
        if (!created) throw new Error('INSERT pengajuan_beasiswa tidak mengembalikan baris')
        await writeAudit(asAuditTx(tx), {
          actor: auth.userId,
          role: auth.activeRole,
          action: 'BEASISWA_DIAJUKAN' as AuditAction,
          entity: 'pengajuan_beasiswa' as AuditEntity,
          entityId: created.id,
          meta: { beasiswa_id: beasiswaId, beasiswa_nama: beasiswa.nama },
        })
        return created.id
      })
    } catch (e) {
      // Duplikat (beasiswa_id, pemohon_id): UNIQUE menang.
      if ((e as { code?: string })?.code === '23505') {
        throw new AppError(409, 'CONFLICT_DETECTED', 'Anda sudah mengajukan beasiswa ini')
      }
      throw mapPgError(e)
    }
    const created = await fetchPengajuanRow(pengajuanId)
    if (!created) throw new Error('Pengajuan beasiswa baru tidak ditemukan setelah commit')
    return created
  },

  // --- C2-04 — pengajuan saya (mahasiswa) ---
  async myPengajuan(auth, query) {
    await requireMahasiswa(auth)
    const sql = getSql()
    const rows = await sql<Array<PengajuanRow>>`
      ${sql.unsafe(PENGAJUAN_SELECT)}
      WHERE pb.pemohon_id = ${auth.userId}
      ORDER BY pb.created_at DESC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM pengajuan_beasiswa
      WHERE pemohon_id = ${auth.userId}`
    return { items: rows.map(toPengajuanDTO), total: counted[0]?.n ?? 0 }
  },

  // --- C2-05 — semua pengajuan (admin) ---
  async listPengajuan(auth, query) {
    await requireAdmin(auth)
    const sql = getSql()
    const rows = await sql<Array<PengajuanRow>>`
      ${sql.unsafe(PENGAJUAN_SELECT)}
      WHERE (${query.status ?? null}::text IS NULL OR pb.status = ${query.status ?? null})
      ORDER BY pb.created_at DESC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM pengajuan_beasiswa pb
      WHERE (${query.status ?? null}::text IS NULL OR pb.status = ${query.status ?? null})`
    return { items: rows.map(toPengajuanDTO), total: counted[0]?.n ?? 0 }
  },

  // --- C2-06 — putuskan pengajuan (admin; transisi tertutup) ---
  async putuskan(auth, id, input) {
    await requireAdmin(auth)
    const sql = getSql()
    let updated: string | null
    try {
      updated = await sql.begin(async (tx) => {
      const rows = (await tx`
        SELECT pb.id, pb.beasiswa_id, b.nama AS beasiswa_nama,
               pb.pemohon_id, u.nama AS pemohon_nama,
               pb.status, pb.catatan_admin, pb.created_at, pb.updated_at
        FROM pengajuan_beasiswa pb
        JOIN beasiswa b ON b.id = pb.beasiswa_id
        JOIN users u ON u.id = pb.pemohon_id
        WHERE pb.id = ${id} FOR UPDATE OF pb`) as Array<
        Pick<
          PengajuanRow,
          'id' | 'beasiswa_id' | 'beasiswa_nama' | 'pemohon_id' | 'pemohon_nama' | 'status' | 'catatan_admin' | 'created_at' | 'updated_at'
        >
      >
      // (SELECT ini sengaja TIDAK memakai PENGAJUAN_SELECT: di dalam
      // transaksi hanya status + catatan_admin yang dibaca; DTO lengkap
      // — termasuk ipk/berkas — dibaca ulang lewat fetchPengajuanRow
      // setelah commit.)
      const row = rows[0]
      if (!row) return null
      const allowed = PENGAJUAN_TRANSITIONS[row.status] ?? []
      if (!allowed.includes(input.status)) {
        throw invalidTransition(
          `Pengajuan beasiswa berstatus ${row.status} — tidak bisa diubah ke ${input.status}`,
        )
      }
      // Field yang tidak dikirim dipertahankan (pola dokumen updateDokumen):
      // putusan tanpa catatan_admin TIDAK menimpa catatan lama jadi NULL.
      // Field yang dikirim eksplisit null menimpa jadi NULL.
      const nextCatatan = input.catatan_admin !== undefined ? input.catatan_admin : row.catatan_admin
      const updatedRows = (await tx`
        UPDATE pengajuan_beasiswa
        SET status = ${input.status}, catatan_admin = ${nextCatatan}, updated_at = now()
        WHERE id = ${id}
        RETURNING id`) as Array<{ id: string }>
      if (!updatedRows[0]) return null
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: 'BEASISWA_DIPUTUSKAN' as AuditAction,
        entity: 'pengajuan_beasiswa' as AuditEntity,
        entityId: id,
        meta: {
          dari: row.status,
          ke: input.status,
          beasiswa_id: row.beasiswa_id,
          catatan_admin: nextCatatan,
        },
        sebelum: { status: row.status },
      })
      return id
    })
    } catch (e) {
      throw mapPgError(e)
    }
    if (!updated) return null
    return fetchPengajuanRow(updated)
  },
}

// Re-export tipe kontrak supaya pemanggil service tidak perlu mengimpor routes.
export type { BeasiswaService, ServiceAuth }
export type { BeasiswaDTO, PengajuanBeasiswaDTO }
