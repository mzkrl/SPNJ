// SuperPNJ — Modul F Perpustakaan — ROUTES ONLY.
// Kontrak: Modul F (buku, peminjaman_buku, usulan_buku) — 11 endpoint.
//
// BATAS FILE INI (routes + validasi + RBAC saja):
// - TIDAK ADA query SQL / Drizzle di sini (L1) — semua logika bisnis,
//   cek stok, scope, audit_log + notifikasi ada di service.ts.
// - TIDAK ADA penulisan langsung ke audit_log / notifikasi (L4).
//
// SERVICE YANG DIASUMSIKAN (service.ts): mengekspor
//   export const libraryService: LibraryService
// dengan interface persis seperti di bawah (tipe-tipe DTO juga di bawah).
// Kontrak perilaku per method (yang TIDAK bisa dibaca dari signature):
// - Single-getter (getBook/getLoan) mengembalikan `null` bila baris tidak
//   ada ATAU di luar lingkup peran pemanggil — route mengubahnya menjadi
//   404 (IDOR → 404, bukan 403).
// - listLoans/listSuggestions: peran mahasiswa/dosen dipaksa ke miliknya
//   sendiri; admin_jurusan/super_admin melihat semua. RBAC FIX 28 Nov 2026:
//   listLoans/getLoan kini memaksa SEMUA peran non-admin ke miliknya sendiri
//   (sebelumnya ormawa/panitia/pengelola melihat semua pinjaman — over-
//   permissive). WALKTHROUGH FIX 28 Nov 2026 (defect #18): listSuggestions
//   JUGA memaksa semua peran non-admin ke miliknya sendiri (sebelumnya
//   hanya mahasiswa/dosen yang dipaksa — ormawa/panitia/pengelola melihat
//   SEMUA usulan orang lain).
// - PUTARAN PERBAIKAN 2, 28 Nov 2026 (walkthrough #7 — petugas D12):
//   F05 mendapat param `scope`: `saya` = HANYA pinjaman milik pemanggil
//   (berlaku untuk SEMUA peran, termasuk admin — staf pun punya tab
//   "Pinjaman Saya" yang hanya menampilkan miliknya); `semua` = semua
//   pinjaman, HANYA admin_jurusan/super_admin (non-admin -> 403).
//   Tanpa `scope`, perilaku lama dipertahankan (admin -> semua, non-admin
//   -> miliknya) demi kompatibilitas pemanggil lama (GraphQL
//   pinjamanBuku + tes F05 yang ada). Frontend /library/loans SELALU
//   mengirim scope eksplisit: tab "Pinjaman Saya" -> scope=saya (default
//   halaman untuk SEMUA peran), tab staf "Semua Pinjaman" -> scope=semua.
// - borrowBook: buku harus ada (404); stok habis → 400 VALIDATION_ERROR;
//   peminjam aktif >= 3 → 400; pinjaman aktif buku yang sama → 409
//   CONFLICT_DETECTED. Jatuh tempo = tanggal pinjam + 14 hari. INSERT
//   pinjaman + UPDATE stok + audit + notifikasi DALAM satu transaksi.
// - returnBook: hanya status 'dipinjam' (selain itu 422); hanya pemilik
//   atau admin (selain itu null → 404); stok pulih +1 dalam transaksi.
// - markLost: admin saja; hanya dari 'dipinjam' (422 bila bukan);
//   jumlah_total -1 (eksemplar hilang; jumlah_tersedia tetap).
// - decideSuggestion: admin saja; hanya dari 'diajukan' (422 bila bukan);
//   status harus 'disetujui'/'ditolak' (400 bila bukan).
// - Semua method mengembalikan DTO JSON polos (tanggal string YYYY-MM-DD,
//   created_at string ISO).

import { Elysia, t } from 'elysia'
import { auth, type Role } from '../../core/auth'
import { notFound } from '../../errors'
import { libraryService } from './service'
import { Buku, DataEnvelope, ErrorResponse, PagedEnvelope, PeminjamanBuku, UsulanBuku } from '../../lib/response-schemas'
import { forbiddenResponse, rateLimitedResponseBody } from '../../lib/error-responses'
import { takeWriteSlot } from '../../lib/write-throttle'

// ---------------------------------------------------------------------------
// DTO + kontrak service (mirror response-schemas.ts)
// ---------------------------------------------------------------------------

export type BukuKategori =
  | 'teknik_informatika'
  | 'teknik_elektro'
  | 'teknik_mesin'
  | 'teknik_sipil'
  | 'akuntansi'
  | 'administrasi_niaga'
  | 'teknik_grafika'
  | 'umum'
export type PeminjamanBukuStatus = 'dipinjam' | 'dikembalikan' | 'hilang'
export type UsulanBukuStatus = 'diajukan' | 'disetujui' | 'ditolak'

export interface BukuDTO {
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
  created_at: string // ISO 8601 UTC
}

export interface PeminjamanBukuDTO {
  id: string
  buku_id: string
  buku_judul: string
  peminjam_id: string
  peminjam_nama: string
  tanggal_pinjam: string // YYYY-MM-DD
  tanggal_jatuh_tempo: string // YYYY-MM-DD
  tanggal_kembali: string | null // YYYY-MM-DD
  status: PeminjamanBukuStatus
  terlambat: boolean
  created_at: string // ISO 8601 UTC
}

export interface UsulanBukuDTO {
  id: string
  pengusul_id: string
  pengusul_nama: string
  judul: string
  penulis: string
  alasan: string | null
  status: UsulanBukuStatus
  diputuskan_oleh: string | null
  catatan_admin: string | null
  created_at: string // ISO 8601 UTC
}

/** Konteks auth minimal yang diteruskan ke service (service yang resolve scope). */
export interface ServiceAuth {
  userId: string
  activeRole: Role
}

export interface LibraryService {
  listBooks(
    auth: ServiceAuth,
    query: { q?: string; kategori?: BukuKategori; tersedia?: boolean; page: number; perPage: number },
  ): Promise<{ items: BukuDTO[]; total: number }>
  getBook(auth: ServiceAuth, id: string): Promise<BukuDTO | null>
  createBook(
    auth: ServiceAuth,
    input: {
      isbn?: string
      judul: string
      penulis: string
      penerbit?: string
      tahun_terbit?: number
      kategori: BukuKategori
      jumlah_total: number
      rak?: string
      deskripsi?: string
    },
  ): Promise<BukuDTO>
  borrowBook(auth: ServiceAuth, input: { buku_id: string }): Promise<PeminjamanBukuDTO>
  listLoans(
    auth: ServiceAuth,
    query: { status?: PeminjamanBukuStatus; buku_id?: string; scope?: 'saya' | 'semua'; page: number; perPage: number },
  ): Promise<{ items: PeminjamanBukuDTO[]; total: number }>
  getLoan(auth: ServiceAuth, id: string): Promise<PeminjamanBukuDTO | null>
  returnBook(auth: ServiceAuth, id: string): Promise<PeminjamanBukuDTO | null>
  markLost(auth: ServiceAuth, id: string): Promise<PeminjamanBukuDTO | null>
  suggestBook(
    auth: ServiceAuth,
    input: { judul: string; penulis: string; alasan?: string },
  ): Promise<UsulanBukuDTO>
  listSuggestions(
    auth: ServiceAuth,
    query: { status?: UsulanBukuStatus; page: number; perPage: number },
  ): Promise<{ items: UsulanBukuDTO[]; total: number }>
  decideSuggestion(
    auth: ServiceAuth,
    id: string,
    input: { status: 'disetujui' | 'ditolak'; catatan_admin?: string },
  ): Promise<UsulanBukuDTO | null>
}

// ---------------------------------------------------------------------------
// TypeBox — body / params / query per endpoint
// ---------------------------------------------------------------------------

const Uuid = t.String({ format: 'uuid' })

const IdParam = t.Object({ id: Uuid })

const BukuKategoriEnum = t.Union([
  t.Literal('teknik_informatika'),
  t.Literal('teknik_elektro'),
  t.Literal('teknik_mesin'),
  t.Literal('teknik_sipil'),
  t.Literal('akuntansi'),
  t.Literal('administrasi_niaga'),
  t.Literal('teknik_grafika'),
  t.Literal('umum'),
])
const PeminjamanBukuStatusEnum = t.Union([
  t.Literal('dipinjam'),
  t.Literal('dikembalikan'),
  t.Literal('hilang'),
])
const UsulanBukuStatusEnum = t.Union([t.Literal('diajukan'), t.Literal('disetujui'), t.Literal('ditolak')])

const BukuCreateBody = t.Object({
  isbn: t.Optional(t.String({ minLength: 1, maxLength: 20 })),
  judul: t.String({ minLength: 1, maxLength: 300 }),
  penulis: t.String({ minLength: 1, maxLength: 200 }),
  penerbit: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
  tahun_terbit: t.Optional(t.Integer({ minimum: 1000, maximum: 2100 })),
  kategori: BukuKategoriEnum,
  jumlah_total: t.Integer({ minimum: 0 }),
  rak: t.Optional(t.String({ minLength: 1, maxLength: 50 })),
  deskripsi: t.Optional(t.String({ maxLength: 5000 })),
})

const PinjamBody = t.Object({ buku_id: Uuid })

const UsulanCreateBody = t.Object({
  judul: t.String({ minLength: 1, maxLength: 300 }),
  penulis: t.String({ minLength: 1, maxLength: 200 }),
  alasan: t.Optional(t.String({ maxLength: 2000 })),
})

const UsulanPutusanBody = t.Object({
  status: t.Union([t.Literal('disetujui'), t.Literal('ditolak')]),
  catatan_admin: t.Optional(t.String({ maxLength: 2000 })),
})

// ---------------------------------------------------------------------------
// Helper — pagination (pola facility/routes.ts)
// ---------------------------------------------------------------------------

function pagination(query: { page?: number; per_page?: number }): { page: number; perPage: number } {
  const page = Math.max(1, query.page ?? 1)
  const perPage = Math.min(Math.max(1, query.per_page ?? 20), 100)
  return { page, perPage }
}

function pageMeta(page: number, perPage: number, total: number) {
  return { page, per_page: perPage, total, total_pages: Math.max(1, Math.ceil(total / perPage)) }
}

// ---------------------------------------------------------------------------
// Guard peran — satu .guard({ schema: 'merge' }) per kelompok peran.
// ---------------------------------------------------------------------------

const ALL_ROLES: readonly Role[] = [
  'mahasiswa',
  'dosen',
  'admin_jurusan',
  'pengelola_fasilitas',
  'pengurus_ormawa',
  'panitia_event',
  'super_admin',
]
/** Admin perpustakaan = admin_jurusan + super_admin (kontrak Modul F). */
const ADMIN_PERPUSTAKAAN: readonly Role[] = ['admin_jurusan', 'super_admin']
/** Peminjam = mahasiswa + dosen. */
const PEMINJAM: readonly Role[] = ['mahasiswa', 'dosen']
/** Kembali: pemilik atau admin. */
const PENGEMBALI: readonly Role[] = ['mahasiswa', 'dosen', 'admin_jurusan', 'super_admin']

export const libraryRoutes = new Elysia({ name: 'library-routes' })
  .use(auth)

  // --- Katalog buku — semua peran login ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!ALL_ROLES.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Peran Anda tidak boleh membuka katalog buku'))
        }
      })
      // F01 — GET /api/v1/perpustakaan/buku?q=&kategori=&tersedia=&page=&per_page=
      .get(
        '/perpustakaan/buku',
        {
          detail: { tags: ['Perpustakaan'], summary: 'F01 — Katalog buku' },
          query: t.Object({
            q: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
            kategori: t.Optional(BukuKategoriEnum),
            tersedia: t.Optional(t.Boolean()),
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(Buku) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await libraryService.listBooks(
            { userId: user.id, activeRole },
            { q: query.q, kategori: query.kategori, tersedia: query.tersedia, page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        })
      // F02 — GET /api/v1/perpustakaan/buku/{id}
      .get(
        '/perpustakaan/buku/:id',
        {
          detail: { tags: ['Perpustakaan'], summary: 'F02 — Detail satu buku' },
          params: IdParam,
          response: { 200: DataEnvelope(Buku) },
        },
        async ({ user, activeRole, params }) => {
          const buku = await libraryService.getBook({ userId: user.id, activeRole }, params.id)
          if (!buku) throw notFound('Buku')
          return { data: buku }
        }),
  )

  // --- Tambah buku — admin perpustakaan saja ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!ADMIN_PERPUSTAKAAN.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya Admin Perpustakaan yang boleh menambah buku'))
        }
      })
      // F03 — POST /api/v1/perpustakaan/buku
      .post(
        '/perpustakaan/buku',
        {
          detail: { tags: ['Perpustakaan'], summary: 'F03 — Tambah buku' },
          body: BukuCreateBody,
          response: { 429: ErrorResponse,  201: DataEnvelope(Buku) },
        },
        async ({ user, activeRole, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'buku-tambah')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak penambahan buku, coba lagi sebentar.'))
          }
          const created = await libraryService.createBook(
            { userId: user.id, activeRole },
            {
              isbn: body.isbn,
              judul: body.judul,
              penulis: body.penulis,
              penerbit: body.penerbit,
              tahun_terbit: body.tahun_terbit,
              kategori: body.kategori,
              jumlah_total: body.jumlah_total,
              rak: body.rak,
              deskripsi: body.deskripsi,
            },
          )
          set.status = 201
          return { data: created }
        }),
  )

  // --- Pinjam buku — mahasiswa / dosen ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!PEMINJAM.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya mahasiswa dan dosen yang boleh meminjam buku'))
        }
      })
      // F04 — POST /api/v1/perpustakaan/pinjam
      .post(
        '/perpustakaan/pinjam',
        {
          detail: { tags: ['Perpustakaan'], summary: 'F04 — Pinjam buku' },
          body: PinjamBody,
          response: { 201: DataEnvelope(PeminjamanBuku), 429: ErrorResponse },
        },
        async ({ user, activeRole, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 11, SEDANG-1): maks 100
          // pinjaman/menit/user — selebihnya 429, user lain tidak terdampak.
          const throttle = takeWriteSlot(user.id, 'pinjaman-buku')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pinjaman buku, coba lagi sebentar.'))
          }
          const created = await libraryService.borrowBook({ userId: user.id, activeRole }, { buku_id: body.buku_id })
          set.status = 201
          return { data: created }
        }),
  )

  // --- Daftar + detail pinjaman — semua peran login (ter-scope peran) ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!ALL_ROLES.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Peran Anda tidak boleh melihat daftar pinjaman buku'))
        }
      })
      // F05 — GET /api/v1/perpustakaan/pinjaman?status=&buku_id=&scope=saya|semua&page=&per_page=
      // scope=saya (default halaman "Pinjaman Saya"): hanya milik pemanggil,
      // untuk SEMUA peran termasuk admin. scope=semua ("Semua Pinjaman"):
      // hanya admin_jurusan/super_admin; non-admin -> 403 (dicek service).
      // Tanpa scope: perilaku lama (admin -> semua, non-admin -> miliknya).
      .get(
        '/perpustakaan/pinjaman',
        {
          detail: { tags: ['Perpustakaan'], summary: 'F05 — Daftar pinjaman buku (scope=saya|semua)' },
          query: t.Object({
            status: t.Optional(PeminjamanBukuStatusEnum),
            buku_id: t.Optional(Uuid),
            scope: t.Optional(t.Union([t.Literal('saya'), t.Literal('semua')])),
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(PeminjamanBuku) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await libraryService.listLoans(
            { userId: user.id, activeRole },
            { status: query.status, buku_id: query.buku_id, scope: query.scope, page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        })
      // F06 — GET /api/v1/perpustakaan/pinjaman/{id}
      .get(
        '/perpustakaan/pinjaman/:id',
        {
          detail: { tags: ['Perpustakaan'], summary: 'F06 — Detail pinjaman buku' },
          params: IdParam,
          response: { 200: DataEnvelope(PeminjamanBuku) },
        },
        async ({ user, activeRole, params }) => {
          const loan = await libraryService.getLoan({ userId: user.id, activeRole }, params.id)
          if (!loan) throw notFound('Peminjaman buku')
          return { data: loan }
        }),
  )

  // --- Kembalikan — pemilik atau admin (scope dicek service → null → 404) ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!PENGEMBALI.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya pemilik pinjaman atau admin yang boleh mengembalikan buku ini'))
        }
      })
      // F07 — POST /api/v1/perpustakaan/pinjaman/{id}/kembali
      .post(
        '/perpustakaan/pinjaman/:id/kembali',
        {
          detail: { tags: ['Perpustakaan'], summary: 'F07 — Kembalikan buku' },
          params: IdParam,
          response: { 429: ErrorResponse,  200: DataEnvelope(PeminjamanBuku) },
        },
        async ({ user, activeRole, params, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'pinjaman-kembali')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pengembalian buku, coba lagi sebentar.'))
          }
          const updated = await libraryService.returnBook({ userId: user.id, activeRole }, params.id)
          if (!updated) throw notFound('Peminjaman buku')
          return { data: updated }
        }),
  )

  // --- Tandai hilang — admin perpustakaan saja ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!ADMIN_PERPUSTAKAAN.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya Admin Perpustakaan yang boleh menandai buku hilang'))
        }
      })
      // F08 — POST /api/v1/perpustakaan/pinjaman/{id}/hilang
      .post(
        '/perpustakaan/pinjaman/:id/hilang',
        {
          detail: { tags: ['Perpustakaan'], summary: 'F08 — Tandai pinjaman hilang' },
          params: IdParam,
          response: { 429: ErrorResponse,  200: DataEnvelope(PeminjamanBuku) },
        },
        async ({ user, activeRole, params, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'pinjaman-hilang')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pelaporan buku hilang, coba lagi sebentar.'))
          }
          const updated = await libraryService.markLost({ userId: user.id, activeRole }, params.id)
          if (!updated) throw notFound('Peminjaman buku')
          return { data: updated }
        }),
  )

  // --- Usulan buku — ajukan (mahasiswa/dosen), daftar (semua peran), putuskan (admin) ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!PEMINJAM.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya mahasiswa dan dosen yang boleh mengusulkan buku'))
        }
      })
      // F09 — POST /api/v1/perpustakaan/usulan
      .post(
        '/perpustakaan/usulan',
        {
          detail: { tags: ['Perpustakaan'], summary: 'F09 — Usulkan buku baru' },
          body: UsulanCreateBody,
          response: { 429: ErrorResponse,  201: DataEnvelope(UsulanBuku) },
        },
        async ({ user, activeRole, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'usulan-buku')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak usulan buku, coba lagi sebentar.'))
          }
          const created = await libraryService.suggestBook(
            { userId: user.id, activeRole },
            { judul: body.judul, penulis: body.penulis, alasan: body.alasan },
          )
          set.status = 201
          return { data: created }
        }),
  )
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!ALL_ROLES.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Peran Anda tidak boleh melihat daftar usulan buku'))
        }
      })
      // F10 — GET /api/v1/perpustakaan/usulan?status=&page=&per_page=
      .get(
        '/perpustakaan/usulan',
        {
          detail: { tags: ['Perpustakaan'], summary: 'F10 — Daftar usulan buku (ter-scope peran)' },
          query: t.Object({
            status: t.Optional(UsulanBukuStatusEnum),
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(UsulanBuku) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await libraryService.listSuggestions(
            { userId: user.id, activeRole },
            { status: query.status, page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        }),
  )
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!ADMIN_PERPUSTAKAAN.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya Admin Perpustakaan yang boleh memutuskan usulan buku'))
        }
      })
      // F11 — PATCH /api/v1/perpustakaan/usulan/{id}
      .patch(
        '/perpustakaan/usulan/:id',
        {
          detail: { tags: ['Perpustakaan'], summary: 'F11 — Putuskan usulan buku' },
          params: IdParam,
          body: UsulanPutusanBody,
          response: { 429: ErrorResponse,  200: DataEnvelope(UsulanBuku) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'usulan-buku-ubah')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak perubahan usulan buku, coba lagi sebentar.'))
          }
          const updated = await libraryService.decideSuggestion(
            { userId: user.id, activeRole },
            params.id,
            { status: body.status, catatan_admin: body.catatan_admin },
          )
          if (!updated) throw notFound('Usulan buku')
          return { data: updated }
        }),
  )
  .as('plugin')
