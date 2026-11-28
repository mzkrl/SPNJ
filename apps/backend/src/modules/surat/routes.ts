// SuperPNJ — Modul B7 Surat Keterangan — ROUTES ONLY.
// Kontrak: Modul B7 (surat_keterangan) — 6 endpoint. Mengubah layanan
// direktori B7 "Surat Keterangan Online" dari 'tautan' menjadi
// 'terintegrasi': pengajuan + putusan + unduh PDF di dalam SuperPNJ.
//
// BATAS FILE INI (routes + validasi + RBAC saja):
// - TIDAK ADA query SQL / Drizzle di sini (L1) — semua logika bisnis,
//   scope, audit_log ada di service.ts.
// - TIDAK ADA penulisan langsung ke audit_log / notifikasi (L4).
// - Skema respons TIDAK dari lib/response-schemas.ts — semuanya lokal di
//   ./dto.ts (modul ini di-wiring pemilik tugas; jangan impor file shared
//   apa pun dari sini selain core/auth + errors + core/db via service).
//
// SERVICE YANG DIASUMSIKAN (service.ts): mengekspor
//   export const suratService: SuratService
// dengan interface persis seperti di bawah (tipe-tipe DTO juga di bawah).
// Kontrak perilaku per method (yang TIDAK bisa dibaca dari signature):
// - Single-getter (getSurat) mengembalikan `null` bila baris tidak ada
//   ATAU di luar lingkup peran pemanggil — route mengubahnya menjadi
//   404 (IDOR → 404, bukan 403).
// - ajukanSurat: mahasiswa saja; keperluan kosong (hanya spasi) -> 400.
// - mySurat: mahasiswa saja; hanya miliknya.
// - listSurat: admin_jurusan + super_admin; semua + filter status.
// - putuskanSurat: admin saja; transisi TERTUTUP: diajukan -> diproses /
//   ditolak; diproses -> selesai / ditolak; selesai / ditolak terminal.
//   Selain itu 422 INVALID_TRANSITION. Target 'diajukan' sudah ditolak
//   TypeBox di sini (400) sebelum sampai ke service.
// - unduhSurat: pemohon sendiri / admin; di luar itu null -> 404.
//   Mengembalikan byte PDF (pdf-lib) + nama file; TIDAK ada gerbang
//   status — status tercetak di dalam PDF (lihat service.ts A2).
// - Semua method (kecuali unduh) mengembalikan DTO JSON polos
//   (created_at/updated_at string ISO).

import { Elysia, t } from 'elysia'
import { auth, type Role } from '../../core/auth'
import { notFound } from '../../errors'
import { suratService } from './service'
import { DataEnvelope, PagedEnvelope, Surat } from './dto'
import { ErrorResponse } from '../../lib/response-schemas'
import { rateLimitedResponseBody } from '../../lib/error-responses'
import { takeWriteSlot } from '../../lib/write-throttle'

// ---------------------------------------------------------------------------
// DTO + kontrak service (mirror dto.ts)
// ---------------------------------------------------------------------------

export type SuratJenis = 'aktif' | 'beasiswa' | 'visa' | 'lainnya'
export type SuratStatus = 'diajukan' | 'diproses' | 'selesai' | 'ditolak'

export interface SuratDTO {
  id: string
  pemohon_id: string
  pemohon_nama: string | null
  nim: string | null
  jenis: SuratJenis
  keperluan: string
  status: SuratStatus
  diputuskan_oleh: string | null
  diputuskan_oleh_nama: string | null
  catatan_admin: string | null
  created_at: string // ISO 8601 UTC
  updated_at: string // ISO 8601 UTC
}

/** Konteks auth minimal yang diteruskan ke service (service yang resolve scope). */
export interface ServiceAuth {
  userId: string
  activeRole: Role
}

export interface SuratService {
  ajukanSurat(auth: ServiceAuth, input: { jenis: SuratJenis; keperluan: string }): Promise<SuratDTO>
  mySurat(
    auth: ServiceAuth,
    query: { page: number; perPage: number },
  ): Promise<{ items: SuratDTO[]; total: number }>
  listSurat(
    auth: ServiceAuth,
    query: { status?: SuratStatus; page: number; perPage: number },
  ): Promise<{ items: SuratDTO[]; total: number }>
  getSurat(auth: ServiceAuth, id: string): Promise<SuratDTO | null>
  putuskanSurat(
    auth: ServiceAuth,
    id: string,
    input: { status: 'diproses' | 'selesai' | 'ditolak'; catatan_admin?: string },
  ): Promise<SuratDTO | null>
  unduhSurat(auth: ServiceAuth, id: string): Promise<{ pdf: Uint8Array; filename: string } | null>
}

// ---------------------------------------------------------------------------
// TypeBox — body / params / query per endpoint
// ---------------------------------------------------------------------------

const Uuid = t.String({ format: 'uuid' })

const IdParam = t.Object({ id: Uuid })

const SuratJenisEnum = t.Union([
  t.Literal('aktif'),
  t.Literal('beasiswa'),
  t.Literal('visa'),
  t.Literal('lainnya'),
])
const SuratStatusEnum = t.Union([
  t.Literal('diajukan'),
  t.Literal('diproses'),
  t.Literal('selesai'),
  t.Literal('ditolak'),
])
const SuratPutusanEnum = t.Union([t.Literal('diproses'), t.Literal('selesai'), t.Literal('ditolak')])

const SuratAjukanBody = t.Object({
  jenis: SuratJenisEnum,
  keperluan: t.String({ minLength: 1, maxLength: 2000 }),
})

const SuratPutusanBody = t.Object({
  status: SuratPutusanEnum,
  catatan_admin: t.Optional(t.String({ maxLength: 2000 })),
})

// ---------------------------------------------------------------------------
// Helper — pagination (pola facility/routes.ts + library/routes.ts)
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

/** Admin = admin_jurusan + super_admin (pola yang sama dengan Modul F/G). */
const ADMIN_SURAT: readonly Role[] = ['admin_jurusan', 'super_admin']
/** Mahasiswa saja. */
const MAHASISWA_SAJA: readonly Role[] = ['mahasiswa']
/** Pembaca satu surat: pemohon (mahasiswa) atau admin. */
const PEMBACA_SURAT: readonly Role[] = ['mahasiswa', 'admin_jurusan', 'super_admin']


/** request_id top-level (observabilitas §2.3.2) untuk respons 403 guard:
 *  onError global tidak berjalan untuk return dari onBeforeHandle, jadi
 *  request_id harus disertakan manual di sini (pola modules/academic). */
function requestIdOf(request: Request): string {
  return (request as unknown as { _reqId?: string })._reqId ?? 'req_unknown'
}

export const suratRoutes = new Elysia({ name: 'surat-routes' })
  .use(auth)

  // --- Ajukan surat — mahasiswa saja ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!MAHASISWA_SAJA.includes(activeRole)) {
          return status(403, { error: { code: 'FORBIDDEN', message: 'Hanya mahasiswa yang boleh mengajukan surat keterangan' }, request_id: requestIdOf(request) })
        }
      })
      // B7-01 — POST /api/v1/surat
      .post(
        '/surat',
        {
          detail: {
            tags: ['Surat Keterangan'],
            summary: 'B7-01 — Ajukan surat keterangan',
            description:
              'Throttle tulis per-user (putaran 10): maks 100 pengajuan/menit/user — selebihnya 429 RATE_LIMITED.',
          },
          body: SuratAjukanBody,
          response: { 201: DataEnvelope(Surat), 429: ErrorResponse },
        },
        async ({ user, activeRole, body, set, request, status }) => {
          const throttle = takeWriteSlot(user.id, 'surat')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pengajuan surat, coba lagi sebentar.'))
          }
          const created = await suratService.ajukanSurat(
            { userId: user.id, activeRole },
            { jenis: body.jenis, keperluan: body.keperluan },
          )
          set.status = 201
          return { data: created }
        }),
  )

  // --- Surat saya — mahasiswa saja ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!MAHASISWA_SAJA.includes(activeRole)) {
          return status(403, { error: { code: 'FORBIDDEN', message: 'Hanya mahasiswa yang boleh melihat suratnya' }, request_id: requestIdOf(request) })
        }
      })
      // B7-02 — GET /api/v1/surat/me
      .get(
        '/surat/me',
        {
          detail: { tags: ['Surat Keterangan'], summary: 'B7-02 — Surat keterangan saya' },
          query: t.Object({
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(Surat) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await suratService.mySurat(
            { userId: user.id, activeRole },
            { page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        }),
  )

  // --- Semua surat — admin saja ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!ADMIN_SURAT.includes(activeRole)) {
          return status(403, { error: { code: 'FORBIDDEN', message: 'Hanya admin yang boleh melihat semua surat keterangan' }, request_id: requestIdOf(request) })
        }
      })
      // B7-03 — GET /api/v1/surat?status=
      .get(
        '/surat',
        {
          detail: { tags: ['Surat Keterangan'], summary: 'B7-03 — Daftar semua surat keterangan (admin)' },
          query: t.Object({
            status: t.Optional(SuratStatusEnum),
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(Surat) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await suratService.listSurat(
            { userId: user.id, activeRole },
            { status: query.status, page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        }),
  )

  // --- Detail + unduh — pemohon sendiri / admin (scope dicek service → null → 404) ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!PEMBACA_SURAT.includes(activeRole)) {
          return status(403, { error: { code: 'FORBIDDEN', message: 'Peran Anda tidak boleh melihat surat keterangan ini' }, request_id: requestIdOf(request) })
        }
      })
      // B7-04 — GET /api/v1/surat/{id}
      .get(
        '/surat/:id',
        {
          detail: { tags: ['Surat Keterangan'], summary: 'B7-04 — Detail satu surat keterangan' },
          params: IdParam,
          response: { 200: DataEnvelope(Surat) },
        },
        async ({ user, activeRole, params }) => {
          const surat = await suratService.getSurat({ userId: user.id, activeRole }, params.id)
          if (!surat) throw notFound('Surat keterangan')
          return { data: surat }
        })
      // B7-06 — GET /api/v1/surat/{id}/unduh — PDF mentah (tanpa validasi
      // respons: Response diteruskan apa adanya oleh Elysia).
      // `responses` ditulis manual di detail (temuan putaran 3 #12): tanpa
      // opsi `response`, spek OpenAPI tidak punya entri responses sama
      // sekali untuk operasi ini. Skema `response:` TIDAK dipakai — opsi
      // itu akan me-render content `text/plain` untuk string biner (probe
      // putaran 3), sementara `detail.responses` me-render persis
      // `application/pdf` + binary (dan 404 envelope §1.4).
      .get(
        '/surat/:id/unduh',
        {
          detail: {
            tags: ['Surat Keterangan'],
            summary: 'B7-06 — Unduh surat keterangan (PDF)',
            responses: {
              200: {
                description: 'Berkas PDF surat keterangan',
                content: {
                  'application/pdf': { schema: { type: 'string', format: 'binary' } },
                },
              },
              404: {
                description: 'Surat tidak ditemukan / di luar lingkup pemanggil',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: {
                        error: {
                          type: 'object',
                          properties: { code: { type: 'string' }, message: { type: 'string' } },
                          required: ['code', 'message'],
                        },
                        request_id: { type: 'string' },
                      },
                      required: ['error'],
                    },
                  },
                },
              },
            },
          },
          params: IdParam,
        },
        async ({ user, activeRole, params }) => {
          const dl = await suratService.unduhSurat({ userId: user.id, activeRole }, params.id)
          if (!dl) throw notFound('Surat keterangan')
          return new Response(dl.pdf as unknown as BodyInit, {
            status: 200,
            headers: {
              'content-type': 'application/pdf',
              'content-disposition': `attachment; filename="${dl.filename}"`,
            },
          })
        }),
  )

  // --- Putuskan — admin saja ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!ADMIN_SURAT.includes(activeRole)) {
          return status(403, { error: { code: 'FORBIDDEN', message: 'Hanya admin yang boleh memutuskan surat keterangan' }, request_id: requestIdOf(request) })
        }
      })
      // B7-05 — PATCH /api/v1/surat/{id}/putuskan
      .patch(
        '/surat/:id/putuskan',
        {
          detail: { tags: ['Surat Keterangan'], summary: 'B7-05 — Putuskan surat keterangan' },
          params: IdParam,
          body: SuratPutusanBody,
          response: { 429: ErrorResponse,  200: DataEnvelope(Surat) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'surat-putuskan')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak keputusan surat, coba lagi sebentar.'))
          }
          const updated = await suratService.putuskanSurat(
            { userId: user.id, activeRole },
            params.id,
            { status: body.status, catatan_admin: body.catatan_admin },
          )
          if (!updated) throw notFound('Surat keterangan')
          return { data: updated }
        }),
  )
  .as('plugin')
