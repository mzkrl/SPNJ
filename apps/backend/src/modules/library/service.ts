// SuperPNJ — Modul F Perpustakaan — service.ts.
// Implementasi kontrak `LibraryService` di ./routes.ts.
// Satu-satunya penulis tabel `buku` / `peminjaman_buku` / `usulan_buku`
// dari Modul F.
//
// ATURAN YANG DITEGAKKAN FILE INI:
// - Transisi pinjaman TERTUTUP: dipinjam -> dikembalikan / hilang. Selain
//   itu 422 INVALID_TRANSITION. Setiap transisi menulis audit_log +
//   notifikasi DALAM transaksi yang sama (P0-05): status + audit +
//   notifikasi commit/rollback BERSAMA. Tanpa `sql.begin()` audit.write
//   menolak (L4).
// - Transisi usulan TERTUTUP: diajukan -> disetujui / ditolak. Selain itu
//   422. Audit + notifikasi ke pengusul dalam transaksi yang sama.
// - Pinjam (borrowBook): SATU transaksi — kunci baris buku FOR UPDATE
//   (serialisasi perebutan stok), cek stok + maks 3 aktif + duplikat aktif,
//   INSERT pinjaman (jatuh tempo +14 hari) + UPDATE stok -1 dengan guard
//   `jumlah_tersedia > 0` (0 baris terpengaruh -> 409, race). UNIQUE
//   partial index (buku_id, peminjam_id) WHERE dipinjam adalah penentu
//   duplikat; 23505 -> 409.
// - Scope peran (service, lapis kedua setelah guard routes): mahasiswa /
//   dosen HANYA miliknya (get/return di luar miliknya -> null -> 404,
//   bukan 403 — IDOR tidak membocorkan keberadaan baris). Admin
//   (admin_jurusan / super_admin) melihat semua + memproses hilang/putusan.
// - Waktu: semua tanggal dalam WIB (Asia/Jakarta). `terlambat` dihitung
//   dari tanggal_jatuh_tempo < hari ini (WIB) saat status masih 'dipinjam'.
// - Kembali: stok pulih +1. Hilang: jumlah_total -1 (eksemplar hilang;
//   jumlah_tersedia TETAP — sudah keluar saat pinjam).
// - TIDAK ADA akses tabel lintas modul langsung selain baca JOIN untuk
//   label (users.nama — baca saja, L1–L6).

import { escapeLikePattern, getSql } from '../../core/db'
import { write as writeAudit, type AuditTx } from '../../core/audit'
import { dispatchDomainEvent, type Tx } from '../../core/notifications'
import { AppError, mapPgError, notFound } from '../../errors'
import type {
  BukuDTO,
  BukuKategori,
  LibraryService,
  PeminjamanBukuDTO,
  PeminjamanBukuStatus,
  ServiceAuth,
  UsulanBukuDTO,
  UsulanBukuStatus,
} from './routes'

// ---------------------------------------------------------------------------
// Konstanta + util waktu (WIB)
// ---------------------------------------------------------------------------

/** Maksimal pinjaman aktif per peminjam (kontrak Modul F). */
const MAX_PINJAMAN_AKTIF = 3
/** Lama pinjam: jatuh tempo = tanggal pinjam + 14 hari. */
const LAMA_PINJAM_HARI = 14

const wibDateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Hari ini (WIB) sebagai 'YYYY-MM-DD'. */
function todayWib(): string {
  return wibDateFmt.format(new Date())
}

/** 'YYYY-MM-DD' + n hari (aritmetika UTC murni — aman untuk tanggal saja). */
function addDays(tanggal: string, n: number): string {
  const d = new Date(`${tanggal}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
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
const asTx = (tx: unknown): Tx => tx as Tx
const asAuditTx = (tx: unknown): AuditTx => tx as AuditTx

function isAdmin(auth: ServiceAuth): boolean {
  return auth.activeRole === 'admin_jurusan' || auth.activeRole === 'super_admin'
}

function isPeminjam(auth: ServiceAuth): boolean {
  return auth.activeRole === 'mahasiswa' || auth.activeRole === 'dosen'
}

async function requireAdmin(auth: ServiceAuth): Promise<void> {
  if (!isAdmin(auth)) {
    throw new AppError(403, 'FORBIDDEN', 'Hanya Admin Perpustakaan yang boleh melakukan aksi ini')
  }
}

async function requirePeminjam(auth: ServiceAuth): Promise<void> {
  if (!isPeminjam(auth)) {
    throw new AppError(403, 'FORBIDDEN', 'Hanya mahasiswa dan dosen yang boleh melakukan aksi ini')
  }
}

// ---------------------------------------------------------------------------
// Baris DB -> DTO (tanggal diambil ::text supaya DTO mengembalikan string)
// ---------------------------------------------------------------------------

interface BukuRow {
  id: string
  isbn: string | null
  judul: string
  penulis: string
  penerbit: string | null
  tahun_terbit: number | null
  kategori: BukuKategori
  jumlah_total: number
  jumlah_tersedia: number
  rak: string | null
  deskripsi: string | null
  created_at: Date | string
}

interface PeminjamanBukuRow {
  id: string
  buku_id: string
  buku_judul: string
  peminjam_id: string
  peminjam_nama: string
  tanggal_pinjam: string
  tanggal_jatuh_tempo: string
  tanggal_kembali: string | null
  status: PeminjamanBukuStatus
  created_at: Date | string
}

interface UsulanBukuRow {
  id: string
  pengusul_id: string
  pengusul_nama: string
  judul: string
  penulis: string
  alasan: string | null
  status: UsulanBukuStatus
  diputuskan_oleh: string | null
  catatan_admin: string | null
  created_at: Date | string
}

function toBukuDTO(r: BukuRow): BukuDTO {
  return {
    id: r.id,
    isbn: r.isbn,
    judul: r.judul,
    penulis: r.penulis,
    penerbit: r.penerbit,
    tahun_terbit: r.tahun_terbit,
    kategori: r.kategori,
    jumlah_total: r.jumlah_total,
    jumlah_tersedia: r.jumlah_tersedia,
    rak: r.rak,
    deskripsi: r.deskripsi,
    created_at: iso(r.created_at) ?? '',
  }
}

function toPeminjamanBukuDTO(r: PeminjamanBukuRow): PeminjamanBukuDTO {
  return {
    id: r.id,
    buku_id: r.buku_id,
    buku_judul: r.buku_judul,
    peminjam_id: r.peminjam_id,
    peminjam_nama: r.peminjam_nama,
    tanggal_pinjam: r.tanggal_pinjam,
    tanggal_jatuh_tempo: r.tanggal_jatuh_tempo,
    tanggal_kembali: r.tanggal_kembali,
    status: r.status,
    terlambat: r.status === 'dipinjam' && r.tanggal_jatuh_tempo < todayWib(),
    created_at: iso(r.created_at) ?? '',
  }
}

function toUsulanBukuDTO(r: UsulanBukuRow): UsulanBukuDTO {
  return {
    id: r.id,
    pengusul_id: r.pengusul_id,
    pengusul_nama: r.pengusul_nama,
    judul: r.judul,
    penulis: r.penulis,
    alasan: r.alasan,
    status: r.status,
    diputuskan_oleh: r.diputuskan_oleh,
    catatan_admin: r.catatan_admin,
    created_at: iso(r.created_at) ?? '',
  }
}

// ---------------------------------------------------------------------------
// Fragmen SELECT (dipakai list + single-getter; JOIN users/buku hanya label)
// ---------------------------------------------------------------------------

const LOAN_SELECT = `
  SELECT pb.id, pb.buku_id, b.judul AS buku_judul, pb.peminjam_id,
         u.nama AS peminjam_nama,
         pb.tanggal_pinjam::text AS tanggal_pinjam,
         pb.tanggal_jatuh_tempo::text AS tanggal_jatuh_tempo,
         pb.tanggal_kembali::text AS tanggal_kembali,
         pb.status, pb.created_at
  FROM peminjaman_buku pb
  JOIN buku b ON b.id = pb.buku_id
  JOIN users u ON u.id = pb.peminjam_id`

const USULAN_SELECT = `
  SELECT ub.id, ub.pengusul_id, u.nama AS pengusul_nama,
         ub.judul, ub.penulis, ub.alasan, ub.status,
         ub.diputuskan_oleh, ub.catatan_admin, ub.created_at
  FROM usulan_buku ub
  JOIN users u ON u.id = ub.pengusul_id`

// ---------------------------------------------------------------------------
// Service — 10 method kontrak LibraryService
// ---------------------------------------------------------------------------

export const libraryService: LibraryService = {
  // --- F01 — katalog buku (semua peran login, tanpa scope) ---
  async listBooks(_auth, query) {
    const sql = getSql()
    const q = query.q?.trim() ? `%${escapeLikePattern(query.q.trim())}%` : null
    const rows = await sql<Array<BukuRow>>`
      SELECT id, isbn, judul, penulis, penerbit, tahun_terbit, kategori,
             jumlah_total, jumlah_tersedia, rak, deskripsi, created_at
      FROM buku
      WHERE (${q ?? null}::text IS NULL
             OR judul ILIKE ${q ?? null} OR penulis ILIKE ${q ?? null} OR penerbit ILIKE ${q ?? null})
        AND (${query.kategori ?? null}::text IS NULL OR kategori = ${query.kategori ?? null})
        AND (${query.tersedia ?? null}::boolean IS NULL
             OR (${query.tersedia ?? null}::boolean) = (jumlah_tersedia > 0))
      ORDER BY judul ASC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM buku
      WHERE (${q ?? null}::text IS NULL
             OR judul ILIKE ${q ?? null} OR penulis ILIKE ${q ?? null} OR penerbit ILIKE ${q ?? null})
        AND (${query.kategori ?? null}::text IS NULL OR kategori = ${query.kategori ?? null})
        AND (${query.tersedia ?? null}::boolean IS NULL
             OR (${query.tersedia ?? null}::boolean) = (jumlah_tersedia > 0))`
    return { items: rows.map(toBukuDTO), total: counted[0]?.n ?? 0 }
  },

  // --- F02 — detail buku ---
  async getBook(_auth, id) {
    const sql = getSql()
    const rows = await sql<Array<BukuRow>>`
      SELECT id, isbn, judul, penulis, penerbit, tahun_terbit, kategori,
             jumlah_total, jumlah_tersedia, rak, deskripsi, created_at
      FROM buku WHERE id = ${id} LIMIT 1`
    return rows[0] ? toBukuDTO(rows[0]) : null
  },

  // --- F03 — tambah buku (admin perpustakaan; stok awal = jumlah_total) ---
  async createBook(auth, input) {
    await requireAdmin(auth)
    const sql = getSql()
    // Pre-check ramah — UNIQUE (isbn) di DB tetap penentu (race -> 23505).
    if (input.isbn) {
      const dup = await sql<Array<{ id: string }>>`
        SELECT id FROM buku WHERE isbn = ${input.isbn} LIMIT 1`
      if (dup[0]) throw new AppError(409, 'CONFLICT_DETECTED', 'ISBN sudah terdaftar')
    }
    try {
      const rows = await sql<Array<BukuRow>>`
        INSERT INTO buku (isbn, judul, penulis, penerbit, tahun_terbit, kategori, jumlah_total, jumlah_tersedia, rak, deskripsi)
        VALUES (${input.isbn ?? null}, ${input.judul}, ${input.penulis}, ${input.penerbit ?? null},
                ${input.tahun_terbit ?? null}, ${input.kategori}, ${input.jumlah_total}, ${input.jumlah_total},
                ${input.rak ?? null}, ${input.deskripsi ?? null})
        RETURNING id, isbn, judul, penulis, penerbit, tahun_terbit, kategori,
                  jumlah_total, jumlah_tersedia, rak, deskripsi, created_at`
      const row = rows[0]
      if (!row) throw new Error('INSERT buku tidak mengembalikan baris')
      return toBukuDTO(row)
    } catch (e) {
      // Race dua INSERT ISBN sama: UNIQUE menang atas pre-check.
      const mapped = mapPgError(e)
      if (mapped instanceof AppError && mapped.code === 'CONFLICT_DETECTED') {
        throw new AppError(409, 'CONFLICT_DETECTED', 'ISBN sudah terdaftar')
      }
      throw mapped
    }
  },

  // --- F04 — pinjam buku (mahasiswa/dosen; SATU transaksi) ---
  async borrowBook(auth, input) {
    await requirePeminjam(auth)
    const sql = getSql()
    const today = todayWib()
    const dueDate = addDays(today, LAMA_PINJAM_HARI)
    let loanId = ''
    try {
      loanId = await sql.begin(async (tx) => {
        // Kunci baris buku — perebutan stok buku yang sama diserialisasi di sini.
        const bookRows = (await tx`
          SELECT id, judul, jumlah_total, jumlah_tersedia
          FROM buku WHERE id = ${input.buku_id} FOR UPDATE`) as Array<{
          id: string
          judul: string
          jumlah_total: number
          jumlah_tersedia: number
        }>
        const book = bookRows[0]
        if (!book) throw notFound('Buku')
        if (book.jumlah_tersedia <= 0) {
          throw validationError('Stok buku habis', [{ field: 'buku_id', issue: 'stok buku habis' }])
        }
        const active = (await tx`
          SELECT count(*)::int AS n FROM peminjaman_buku
          WHERE peminjam_id = ${auth.userId} AND status = 'dipinjam'`) as Array<{ n: number }>
        if ((active[0]?.n ?? 0) >= MAX_PINJAMAN_AKTIF) {
          throw validationError(`Maksimal ${MAX_PINJAMAN_AKTIF} buku aktif`, [
            { field: 'buku_id', issue: `maksimal ${MAX_PINJAMAN_AKTIF} pinjaman aktif` },
          ])
        }
        const dup = (await tx`
          SELECT id FROM peminjaman_buku
          WHERE buku_id = ${input.buku_id} AND peminjam_id = ${auth.userId} AND status = 'dipinjam'
          LIMIT 1`) as Array<{ id: string }>
        if (dup[0]) {
          throw new AppError(409, 'CONFLICT_DETECTED', 'Buku ini sedang Anda pinjam')
        }
        const inserted = (await tx`
          INSERT INTO peminjaman_buku (buku_id, peminjam_id, tanggal_pinjam, tanggal_jatuh_tempo, status)
          VALUES (${input.buku_id}, ${auth.userId}, ${today}, ${dueDate}, 'dipinjam')
          RETURNING id`) as Array<{ id: string }>
        const row = inserted[0]
        if (!row) throw new Error('INSERT peminjaman_buku tidak mengembalikan baris')
        // Guard stok di UPDATE (0 baris -> 409, race) — penentu kedua setelah FOR UPDATE.
        const updated = (await tx`
          UPDATE buku SET jumlah_tersedia = jumlah_tersedia - 1, updated_at = now()
          WHERE id = ${input.buku_id} AND jumlah_tersedia > 0
          RETURNING id`) as Array<{ id: string }>
        if (!updated[0]) {
          throw new AppError(409, 'CONFLICT_DETECTED', 'Stok buku habis')
        }
        await writeAudit(asAuditTx(tx), {
          actor: auth.userId,
          role: auth.activeRole,
          action: 'BUKU_DIPINJAM',
          entity: 'peminjaman_buku',
          entityId: row.id,
          meta: { buku_id: input.buku_id, judul: book.judul, tanggal_pinjam: today, tanggal_jatuh_tempo: dueDate },
        })
        await dispatchDomainEvent(asTx(tx), {
          type: 'BukuDipinjam',
          peminjamanBukuId: row.id,
          bukuJudul: book.judul,
          tanggalJatuhTempo: dueDate,
          peminjamUserId: auth.userId,
          actorId: auth.userId,
        })
        return row.id
      })
    } catch (e) {
      // Race duplikat aktif: UNIQUE partial index menang atas pre-check.
      if ((e as { code?: string })?.code === '23505') {
        throw new AppError(409, 'CONFLICT_DETECTED', 'Buku ini sedang Anda pinjam')
      }
      throw mapPgError(e)
    }
    const created = await libraryService.getLoan(auth, loanId)
    if (!created) throw new Error('Peminjaman buku baru tidak ditemukan setelah commit')
    return created
  },

  // --- F05 — daftar pinjaman (ter-scope peran + param scope) ---
  async listLoans(auth, query) {
    const sql = getSql()
    // RBAC FIX 28 Nov 2026 (over-permissive, audit peran baseline live):
    // HANYA admin (admin_jurusan/super_admin) yang melihat semua pinjaman.
    // SEMUA peran non-admin dipaksa ke miliknya sendiri (peminjam_id =
    // users.id pemanggil) — sebelumnya hanya mahasiswa/dosen yang dipaksa,
    // sehingga ormawa/panitia/pengelola melihat SEMUA pinjaman orang lain
    // lengkap dengan nama peminjam. Peran non-peminjam (ormawa/panitia/
    // pengelola) praktis mendapat daftar kosong — itu benar: mereka tidak
    // bisa meminjam buku (F04 = mahasiswa/dosen saja).
    //
    // PUTARAN PERBAIKAN 2, 28 Nov 2026 (walkthrough #7 — petugas D12,
    // "Pinjaman Saya" menampilkan pinjaman user lain untuk petugas):
    // param `scope` memisahkan dua tampilan secara eksplisit di backend
    // (bukan sekadar relabel di frontend):
    // - scope='saya'  -> HANYA milik pemanggil, untuk SEMUA peran
    //   (termasuk admin — akun petugas yang peran aktifnya admin_jurusan
    //   pun hanya melihat miliknya di tab "Pinjaman Saya").
    // - scope='semua' -> semua pinjaman, HANYA admin_jurusan/super_admin
    //   (mereka yang memproses pengembalian/hilang, F07/F08); non-admin
    //   -> 403, bukan daftar yang diam-diam dipersempit.
    // - tanpa scope  -> perilaku lama dipertahankan (admin -> semua,
    //   non-admin -> miliknya) demi pemanggil lama (GraphQL pinjamanBuku).
    const scopeSemua = query.scope === 'semua'
    if (scopeSemua && !isAdmin(auth)) {
      throw new AppError(403, 'FORBIDDEN', 'Hanya admin perpustakaan yang boleh melihat semua pinjaman')
    }
    const lihatSemua = scopeSemua || (query.scope === undefined && isAdmin(auth))
    const peminjamId = lihatSemua ? null : auth.userId
    const rows = await sql<Array<PeminjamanBukuRow>>`
      ${sql.unsafe(LOAN_SELECT)}
      WHERE (${query.status ?? null}::text IS NULL OR pb.status = ${query.status ?? null})
        AND (${query.buku_id ?? null}::uuid IS NULL OR pb.buku_id = ${query.buku_id ?? null})
        AND (${peminjamId}::uuid IS NULL OR pb.peminjam_id = ${peminjamId})
      ORDER BY pb.created_at DESC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM peminjaman_buku pb
      WHERE (${query.status ?? null}::text IS NULL OR pb.status = ${query.status ?? null})
        AND (${query.buku_id ?? null}::uuid IS NULL OR pb.buku_id = ${query.buku_id ?? null})
        AND (${peminjamId}::uuid IS NULL OR pb.peminjam_id = ${peminjamId})`
    return { items: rows.map(toPeminjamanBukuDTO), total: counted[0]?.n ?? 0 }
  },

  // --- F06 — detail pinjaman (scope: hanya pemilik + admin) ---
  async getLoan(auth, id) {
    const sql = getSql()
    const rows = await sql<Array<PeminjamanBukuRow>>`
      ${sql.unsafe(LOAN_SELECT)}
      WHERE pb.id = ${id} LIMIT 1`
    const row = rows[0]
    if (!row) return null
    // RBAC FIX 28 Nov 2026: hanya pemilik + admin_jurusan + super_admin
    // yang boleh baca detail pinjaman (sebelumnya ormawa/panitia/pengelola
    // mendapat 200 lengkap dengan peminjam_id/nama; dosen yang scoped
    // deny-by-404 adalah perilaku yang benar dan kini disamakan ke semua
    // peran non-admin). Di luar itu -> null -> 404 (IDOR, bukan 403).
    if (!isAdmin(auth) && row.peminjam_id !== auth.userId) return null
    return toPeminjamanBukuDTO(row)
  },

  // --- F07 — kembalikan buku (dipinjam -> dikembalikan; stok pulih +1) ---
  async returnBook(auth, id) {
    if (!isPeminjam(auth) && !isAdmin(auth)) return null
    const sql = getSql()
    const today = todayWib()
    const updated = await sql.begin(async (tx) => {
      const rows = (await tx`
        SELECT pb.id, pb.buku_id, b.judul AS buku_judul, pb.peminjam_id,
               u.nama AS peminjam_nama,
               pb.tanggal_pinjam::text AS tanggal_pinjam,
               pb.tanggal_jatuh_tempo::text AS tanggal_jatuh_tempo,
               pb.tanggal_kembali::text AS tanggal_kembali,
               pb.status, pb.created_at
        FROM peminjaman_buku pb
        JOIN buku b ON b.id = pb.buku_id
        JOIN users u ON u.id = pb.peminjam_id
        WHERE pb.id = ${id} FOR UPDATE OF pb`) as Array<PeminjamanBukuRow>
      const row = rows[0]
      if (!row) return null
      // Pemilik saja (admin boleh apa pun) — di luar miliknya -> null -> 404.
      if (isPeminjam(auth) && row.peminjam_id !== auth.userId) return null
      if (row.status !== 'dipinjam') {
        throw invalidTransition(
          `Peminjaman buku berstatus ${row.status} — hanya yang sedang dipinjam yang bisa dikembalikan`,
        )
      }
      const updatedRows = (await tx`
        UPDATE peminjaman_buku
        SET status = 'dikembalikan', tanggal_kembali = ${today}, updated_at = now()
        WHERE id = ${id}
        RETURNING id`) as Array<{ id: string }>
      if (!updatedRows[0]) return null
      await tx`
        UPDATE buku SET jumlah_tersedia = jumlah_tersedia + 1, updated_at = now()
        WHERE id = ${row.buku_id}`
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: 'BUKU_DIKEMBALIKAN',
        entity: 'peminjaman_buku',
        entityId: id,
        meta: { dari: 'dipinjam', ke: 'dikembalikan', buku_id: row.buku_id, tanggal_kembali: today },
        sebelum: { status: 'dipinjam' },
      })
      await dispatchDomainEvent(asTx(tx), {
        type: 'BukuDikembalikan',
        peminjamanBukuId: id,
        bukuJudul: row.buku_judul,
        peminjamUserId: row.peminjam_id,
        actorId: auth.userId,
      })
      return id
    })
    if (!updated) return null
    return libraryService.getLoan(auth, updated)
  },

  // --- F08 — tandai hilang (dipinjam -> hilang; jumlah_total -1) ---
  async markLost(auth, id) {
    await requireAdmin(auth)
    const sql = getSql()
    const updated = await sql.begin(async (tx) => {
      const rows = (await tx`
        SELECT pb.id, pb.buku_id, b.judul AS buku_judul, pb.peminjam_id,
               u.nama AS peminjam_nama,
               pb.tanggal_pinjam::text AS tanggal_pinjam,
               pb.tanggal_jatuh_tempo::text AS tanggal_jatuh_tempo,
               pb.tanggal_kembali::text AS tanggal_kembali,
               pb.status, pb.created_at
        FROM peminjaman_buku pb
        JOIN buku b ON b.id = pb.buku_id
        JOIN users u ON u.id = pb.peminjam_id
        WHERE pb.id = ${id} FOR UPDATE OF pb`) as Array<PeminjamanBukuRow>
      const row = rows[0]
      if (!row) return null
      if (row.status !== 'dipinjam') {
        throw invalidTransition(
          `Peminjaman buku berstatus ${row.status} — hanya yang sedang dipinjam yang bisa ditandai hilang`,
        )
      }
      const updatedRows = (await tx`
        UPDATE peminjaman_buku
        SET status = 'hilang', updated_at = now()
        WHERE id = ${id}
        RETURNING id`) as Array<{ id: string }>
      if (!updatedRows[0]) return null
      // Eksemplar hilang: jumlah_total -1; jumlah_tersedia TETAP (sudah
      // keluar saat pinjam). Guard total > 0 supaya CHECK tidak meledak.
      const bookRows = (await tx`
        UPDATE buku SET jumlah_total = jumlah_total - 1, updated_at = now()
        WHERE id = ${row.buku_id} AND jumlah_total > 0
        RETURNING id`) as Array<{ id: string }>
      if (!bookRows[0]) {
        throw new AppError(409, 'CONFLICT_DETECTED', 'Jumlah total buku sudah 0 — tidak bisa ditandai hilang')
      }
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: 'BUKU_HILANG',
        entity: 'peminjaman_buku',
        entityId: id,
        meta: { dari: 'dipinjam', ke: 'hilang', buku_id: row.buku_id },
        sebelum: { status: 'dipinjam' },
      })
      await dispatchDomainEvent(asTx(tx), {
        type: 'BukuHilang',
        peminjamanBukuId: id,
        bukuJudul: row.buku_judul,
        peminjamUserId: row.peminjam_id,
        actorId: auth.userId,
      })
      return id
    })
    if (!updated) return null
    return libraryService.getLoan(auth, updated)
  },

  // --- F09 — usulkan buku baru (mahasiswa/dosen; status 'diajukan') ---
  async suggestBook(auth, input) {
    await requirePeminjam(auth)
    const sql = getSql()
    const rows = await sql<Array<UsulanBukuRow>>`
      INSERT INTO usulan_buku (pengusul_id, judul, penulis, alasan, status)
      VALUES (${auth.userId}, ${input.judul}, ${input.penulis}, ${input.alasan ?? null}, 'diajukan')
      RETURNING id, pengusul_id, judul, penulis, alasan, status,
                diputuskan_oleh, catatan_admin, created_at`
    const row = rows[0]
    if (!row) throw new Error('INSERT usulan_buku tidak mengembalikan baris')
    // Nama pengusul untuk DTO (INSERT ... RETURNING tidak membawa JOIN).
    const names = await sql<Array<{ nama: string }>>`
      SELECT nama FROM users WHERE id = ${auth.userId} LIMIT 1`
    return toUsulanBukuDTO({ ...row, pengusul_nama: names[0]?.nama ?? '' })
  },

  // --- F10 — daftar usulan (ter-scope peran) ---
  async listSuggestions(auth, query) {
    const sql = getSql()
    // SCOPING (walkthrough 28 Nov 2026, defect #18 — ormawa/panitia
    // melihat "Usulan buku saya" berisi usulan Demo Mahasiswa):
    // HANYA admin (admin_jurusan/super_admin) yang melihat semua usulan
    // (mereka yang memutuskannya, F11). SEMUA peran non-admin — termasuk
    // peran non-peminjam (pengurus_ormawa/panitia_event/pengelola_fasilitas
    // yang tidak bisa mengusulkan) — dipaksa ke miliknya sendiri
    // (pengusul_id = users.id pemanggil). Sebelumnya hanya mahasiswa/
    // dosen yang dipaksa, sehingga peran lain mendapat SEMUA usulan orang
    // lain lengkap dengan nama pengusul. Peran non-peminjam praktis
    // mendapat daftar kosong — itu benar: mereka tidak bisa mengusulkan
    // buku (F09 = mahasiswa/dosen saja).
    const pengusulId = isAdmin(auth) ? null : auth.userId
    const rows = await sql<Array<UsulanBukuRow>>`
      ${sql.unsafe(USULAN_SELECT)}
      WHERE (${query.status ?? null}::text IS NULL OR ub.status = ${query.status ?? null})
        AND (${pengusulId}::uuid IS NULL OR ub.pengusul_id = ${pengusulId})
      ORDER BY ub.created_at DESC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM usulan_buku ub
      WHERE (${query.status ?? null}::text IS NULL OR ub.status = ${query.status ?? null})
        AND (${pengusulId}::uuid IS NULL OR ub.pengusul_id = ${pengusulId})`
    return { items: rows.map(toUsulanBukuDTO), total: counted[0]?.n ?? 0 }
  },

  // --- F11 — putuskan usulan (diajukan -> disetujui/ditolak) ---
  async decideSuggestion(auth, id, input) {
    await requireAdmin(auth)
    if (input.status !== 'disetujui' && input.status !== 'ditolak') {
      throw validationError("status usulan hanya boleh 'disetujui' atau 'ditolak'", [
        { field: 'status', issue: "hanya boleh 'disetujui' atau 'ditolak'" },
      ])
    }
    const sql = getSql()
    const updated = await sql.begin(async (tx) => {
      const rows = (await tx`
        SELECT ub.id, ub.pengusul_id, u.nama AS pengusul_nama,
               ub.judul, ub.penulis, ub.alasan, ub.status,
               ub.diputuskan_oleh, ub.catatan_admin, ub.created_at
        FROM usulan_buku ub
        JOIN users u ON u.id = ub.pengusul_id
        WHERE ub.id = ${id} FOR UPDATE OF ub`) as Array<UsulanBukuRow>
      const row = rows[0]
      if (!row) return null
      if (row.status !== 'diajukan') {
        throw invalidTransition(
          `Usulan buku berstatus ${row.status} — hanya yang masih diajukan yang bisa diputuskan`,
        )
      }
      const updatedRows = (await tx`
        UPDATE usulan_buku
        SET status = ${input.status}, diputuskan_oleh = ${auth.userId},
            catatan_admin = ${input.catatan_admin ?? null}, updated_at = now()
        WHERE id = ${id}
        RETURNING id`) as Array<{ id: string }>
      if (!updatedRows[0]) return null
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: 'USULAN_BUKU_DIPUTUSKAN',
        entity: 'usulan_buku',
        entityId: id,
        meta: { dari: 'diajukan', ke: input.status, catatan_admin: input.catatan_admin ?? null },
        sebelum: { status: 'diajukan' },
      })
      await dispatchDomainEvent(asTx(tx), {
        type: 'UsulanBukuDiputuskan',
        usulanBukuId: id,
        judul: row.judul,
        disetujui: input.status === 'disetujui',
        pengusulUserId: row.pengusul_id,
        actorId: auth.userId,
      })
      return id
    })
    if (!updated) return null
    // Re-read untuk DTO (scope admin lolos; pengusul_nama dari JOIN).
    const sql2 = getSql()
    const rows = await sql2<Array<UsulanBukuRow>>`
      ${sql2.unsafe(USULAN_SELECT)}
      WHERE ub.id = ${updated} LIMIT 1`
    return rows[0] ? toUsulanBukuDTO(rows[0]) : null
  },
}

// Re-export tipe kontrak supaya pemanggil service tidak perlu mengimpor routes.
export type { LibraryService, ServiceAuth }
export type { BukuDTO, PeminjamanBukuDTO, UsulanBukuDTO }
