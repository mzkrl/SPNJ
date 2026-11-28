// SuperPNJ — Modul Dokumen (G9 Kearsipan + G14 SPM + G21 Peraturan + G22 Senat) — ROUTES ONLY.
// Kontrak: Modul Dokumen (dokumen) — 5 endpoint, prefix /api/v1/dokumen
// (dipasang index.ts; app.ts me-mount dokumenModule — wiring koordinator).
//
// BATAS FILE INI (routes + validasi + RBAC saja):
// - TIDAK ADA query SQL / Drizzle di sini (L1) — semua logika bisnis,
//   scope, audit_log ada di service.ts.
// - TIDAK ADA penulisan langsung ke audit_log / notifikasi (L4).
//
// SERVICE YANG DIASUMSIKAN (service.ts): mengekspor
//   export const dokumenService: DokumenService
// dengan interface persis seperti di bawah (tipe-tipe DTO juga di bawah).
// Kontrak perilaku per method (yang TIDAK bisa dibaca dari signature):
// - Single-getter (getDokumen) mengembalikan `null` bila baris tidak ada —
//   route mengubahnya menjadi 404.
// - listDokumen: SEMUA peran login melihat semua dokumen (tidak ada scope
//   status — katalog ini publik internal). Filter kategori/unit/q bebas.
// - createDokumen / updateDokumen: admin_jurusan + super_admin saja.
// - deleteDokumen: super_admin saja; mengembalikan DTO baris yang dihapus
//   (pola api-keys revoke: 200 { data }, bukan 204).
// - `tautan` NULL = dokumen hanya tercatat di katalog, belum ada sumbernya.
//   Tidak ada endpoint unduh — frontend menampilkan pesan jujur bila NULL.

import { Elysia, t } from 'elysia'
import { auth, type Role } from '../../core/auth'
import { notFound } from '../../errors'
import { dokumenService } from './service'
import { DataEnvelope, Dokumen, DokumenKategoriEnum, PagedEnvelope } from './dto'
import { ErrorResponse } from '../../lib/response-schemas'
import { takeWriteSlot } from '../../lib/write-throttle'
import { rateLimitedResponseBody } from '../../lib/error-responses'

// ---------------------------------------------------------------------------
// DTO + kontrak service (mirror dto.ts — skema TypeBox lokal modul ini)
// ---------------------------------------------------------------------------

export type DokumenKategori = 'peraturan' | 'sop_mutu' | 'arsip' | 'ketetapan_senat' | 'lainnya'

export interface DokumenDTO {
  id: string
  judul: string
  kategori: DokumenKategori
  unit: string
  deskripsi: string
  /** URL dokumen asli di sistem sumbernya; NULL = belum ada sumbernya. */
  tautan: string | null
  nomor_dokumen: string | null
  tahun: number | null
  created_at: string // ISO 8601 UTC
  updated_at: string // ISO 8601 UTC
}

/** Konteks auth minimal yang diteruskan ke service (service yang resolve scope). */
export interface ServiceAuth {
  userId: string
  activeRole: Role
}

export interface DokumenCreateInput {
  judul: string
  kategori: DokumenKategori
  unit: string
  deskripsi: string
  tautan?: string | null
  nomor_dokumen?: string | null
  tahun?: number | null
}

export interface DokumenUpdateInput {
  judul?: string
  kategori?: DokumenKategori
  unit?: string
  deskripsi?: string
  tautan?: string | null
  nomor_dokumen?: string | null
  tahun?: number | null
}

export interface DokumenService {
  listDokumen(
    auth: ServiceAuth,
    query: { q?: string; kategori?: DokumenKategori; unit?: string; tahun?: number; page: number; perPage: number },
  ): Promise<{ items: DokumenDTO[]; total: number }>
  getDokumen(auth: ServiceAuth, id: string): Promise<DokumenDTO | null>
  createDokumen(auth: ServiceAuth, input: DokumenCreateInput): Promise<DokumenDTO>
  updateDokumen(auth: ServiceAuth, id: string, input: DokumenUpdateInput): Promise<DokumenDTO | null>
  deleteDokumen(auth: ServiceAuth, id: string): Promise<DokumenDTO | null>
}

// ---------------------------------------------------------------------------
// TypeBox — body / params / query per endpoint
// ---------------------------------------------------------------------------

const Uuid = t.String({ format: 'uuid' })

const IdParam = t.Object({ id: Uuid })

const DokumenCreateBody = t.Object({
  judul: t.String({ minLength: 1, maxLength: 300 }),
  kategori: DokumenKategoriEnum,
  unit: t.String({ minLength: 1, maxLength: 100 }),
  deskripsi: t.String({ minLength: 1, maxLength: 10000 }),
  tautan: t.Optional(t.Union([t.String({ minLength: 1, maxLength: 2000 }), t.Null()])),
  nomor_dokumen: t.Optional(t.Union([t.String({ minLength: 1, maxLength: 100 }), t.Null()])),
  tahun: t.Optional(t.Union([t.Integer({ minimum: 2000, maximum: 2100 }), t.Null()])),
})

const DokumenUpdateBody = t.Object({
  judul: t.Optional(t.String({ minLength: 1, maxLength: 300 })),
  kategori: t.Optional(DokumenKategoriEnum),
  unit: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
  deskripsi: t.Optional(t.String({ minLength: 1, maxLength: 10000 })),
  tautan: t.Optional(t.Union([t.String({ minLength: 1, maxLength: 2000 }), t.Null()])),
  nomor_dokumen: t.Optional(t.Union([t.String({ minLength: 1, maxLength: 100 }), t.Null()])),
  tahun: t.Optional(t.Union([t.Integer({ minimum: 2000, maximum: 2100 }), t.Null()])),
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

/** Peran yang boleh memakai Dokumen (kontrak modul ini): semua peran login. */
const DOKUMEN_ROLES: readonly Role[] = ['mahasiswa', 'dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'super_admin']
/** Pengelola katalog = admin_jurusan + super_admin. */
const PENGELOLA: readonly Role[] = ['admin_jurusan', 'super_admin']
/** Hapus = super_admin saja. */
const SUPER_ADMIN: readonly Role[] = ['super_admin']


/** request_id top-level (observabilitas §2.3.2) untuk respons 403 guard:
 *  onError global tidak berjalan untuk return dari onBeforeHandle, jadi
 *  request_id harus disertakan manual di sini (pola modules/academic). */
function requestIdOf(request: Request): string {
  return (request as unknown as { _reqId?: string })._reqId ?? 'req_unknown'
}

export const dokumenRoutes = new Elysia({ name: 'dokumen-routes' })
  .use(auth)

  // --- Katalog dokumen — semua peran login ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!DOKUMEN_ROLES.includes(activeRole)) {
          return status(403, { error: { code: 'FORBIDDEN', message: 'Peran Anda tidak boleh membuka katalog dokumen' }, request_id: requestIdOf(request) })
        }
      })
      // D01 — GET /api/v1/dokumen?q=&kategori=&unit=&tahun=&page=&per_page=
      .get(
        '/dokumen',
        {
          detail: { tags: ['Dokumen'], summary: 'D01 — Katalog dokumen (peraturan, SOP mutu, arsip, ketetapan Senat)' },
          query: t.Object({
            q: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
            kategori: t.Optional(DokumenKategoriEnum),
            unit: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
            tahun: t.Optional(t.Integer({ minimum: 2000, maximum: 2100 })),
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(Dokumen) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await dokumenService.listDokumen(
            { userId: user.id, activeRole },
            { q: query.q, kategori: query.kategori, unit: query.unit, tahun: query.tahun, page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        })
      // D02 — GET /api/v1/dokumen/{id}
      .get(
        '/dokumen/:id',
        {
          detail: { tags: ['Dokumen'], summary: 'D02 — Detail satu dokumen' },
          params: IdParam,
          response: { 200: DataEnvelope(Dokumen) },
        },
        async ({ user, activeRole, params }) => {
          const dokumen = await dokumenService.getDokumen({ userId: user.id, activeRole }, params.id)
          if (!dokumen) throw notFound('Dokumen')
          return { data: dokumen }
        }),
  )

  // --- Tambah / ubah dokumen — admin_jurusan + super_admin ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!PENGELOLA.includes(activeRole)) {
          return status(403, { error: { code: 'FORBIDDEN', message: 'Hanya Admin Jurusan yang boleh mengelola dokumen' }, request_id: requestIdOf(request) })
        }
      })
      // D03 — POST /api/v1/dokumen
      .post(
        '/dokumen',
        {
          detail: { tags: ['Dokumen'], summary: 'D03 — Tambah dokumen ke katalog' },
          body: DokumenCreateBody,
          response: { 429: ErrorResponse,  201: DataEnvelope(Dokumen) },
        },
        async ({ user, activeRole, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'dokumen')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak penambahan dokumen, coba lagi sebentar.'))
          }
          const created = await dokumenService.createDokumen(
            { userId: user.id, activeRole },
            {
              judul: body.judul,
              kategori: body.kategori,
              unit: body.unit,
              deskripsi: body.deskripsi,
              tautan: body.tautan,
              nomor_dokumen: body.nomor_dokumen,
              tahun: body.tahun,
            },
          )
          set.status = 201
          return { data: created }
        })
      // D04 — PATCH /api/v1/dokumen/{id}
      .patch(
        '/dokumen/:id',
        {
          detail: { tags: ['Dokumen'], summary: 'D04 — Ubah dokumen' },
          params: IdParam,
          body: DokumenUpdateBody,
          response: { 429: ErrorResponse,  200: DataEnvelope(Dokumen) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'dokumen-ubah')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak perubahan dokumen, coba lagi sebentar.'))
          }
          const updated = await dokumenService.updateDokumen(
            { userId: user.id, activeRole },
            params.id,
            {
              judul: body.judul,
              kategori: body.kategori,
              unit: body.unit,
              deskripsi: body.deskripsi,
              tautan: body.tautan,
              nomor_dokumen: body.nomor_dokumen,
              tahun: body.tahun,
            },
          )
          if (!updated) throw notFound('Dokumen')
          return { data: updated }
        }),
  )

  // --- Hapus dokumen — super_admin saja ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!SUPER_ADMIN.includes(activeRole)) {
          return status(403, { error: { code: 'FORBIDDEN', message: 'Hanya Super Admin yang boleh menghapus dokumen' }, request_id: requestIdOf(request) })
        }
      })
      // D05 — DELETE /api/v1/dokumen/{id} (200 { data: baris yang dihapus }, pola api-keys revoke)
      .delete(
        '/dokumen/:id',
        {
          detail: { tags: ['Dokumen'], summary: 'D05 — Hapus dokumen dari katalog' },
          params: IdParam,
          response: { 429: ErrorResponse,  200: DataEnvelope(Dokumen) },
        },
        async ({ user, activeRole, params, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'dokumen-hapus')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak penghapusan dokumen, coba lagi sebentar.'))
          }
          const deleted = await dokumenService.deleteDokumen({ userId: user.id, activeRole }, params.id)
          if (!deleted) throw notFound('Dokumen')
          return { data: deleted }
        }),
  )
  .as('plugin')
