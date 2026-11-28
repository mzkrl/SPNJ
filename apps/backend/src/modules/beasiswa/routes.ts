// SuperPNJ — Modul C2 Beasiswa — ROUTES ONLY.
// Kontrak: Modul C2 (beasiswa, pengajuan_beasiswa) — 6 endpoint.
// Mengubah layanan direktori C2 "Beasiswa" dari 'tautan' menjadi
// 'terintegrasi': daftar beasiswa + pengajuan + putusan admin kini di
// dalam SuperPNJ (pola pengajuan + status + putusan mengikuti Modul G
// Academia / wisuda, dan pola katalog mengikuti Modul F Perpustakaan).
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
//   export const beasiswaService: BeasiswaService
// dengan interface persis seperti di bawah (tipe-tipe DTO juga di bawah).
// Kontrak perilaku per method (yang TIDAK bisa dibaca dari signature):
// - listBeasiswa: semua peran login; filter dibuka + cari nama/pemberi (q).
// - getBeasiswa: semua peran login; null bila tidak ada -> route 404.
// - ajukan: mahasiswa saja; beasiswa harus ada (404); beasiswa yang sudah
//   ditutup (dibuka=false) -> 400 VALIDATION_ERROR; beasiswa TANPA deadline
//   (deadline NULL) boleh diajukan kapan saja — NULL = tanpa deadline, bukan
//   "sudah lewat" (keputusan Fase 2, putaran 2; lihat service.ts ajukan);
//   satu pengajuan per (beasiswa, pemohon) -> duplikat 409 CONFLICT_DETECTED.
// - myPengajuan: mahasiswa saja; hanya miliknya.
// - listPengajuan: admin_jurusan + super_admin saja; semua pengajuan +
//   filter status. Setiap baris membawa data pelamar untuk keputusan:
//   pemohon_nim/prodi + ipk/total_sks (dihitung live dari nilai) +
//   berkas (SELALU null — tidak ada berkas tersimpan; lihat dto.ts).
// - putuskan: admin_jurusan + super_admin saja; transisi TERTUTUP:
//   diajukan -> lolos_berkas / diterima / ditolak;
//   lolos_berkas -> diterima / ditolak; diterima/ditolak terminal.
//   Selain itu 422 INVALID_TRANSITION.
// - Semua method mengembalikan DTO JSON polos (deadline string YYYY-MM-DD,
//   created_at/updated_at string ISO).

import { Elysia, t } from 'elysia'
import { auth, type Role } from '../../core/auth'
import { notFound } from '../../errors'
import { beasiswaService } from './service'
import { Beasiswa, DataEnvelope, PagedEnvelope, PengajuanBeasiswa } from './dto'
import { ErrorResponse } from '../../lib/response-schemas'
import { rateLimitedResponseBody } from '../../lib/error-responses'
import { takeWriteSlot } from '../../lib/write-throttle'

// ---------------------------------------------------------------------------
// DTO + kontrak service (mirror dto.ts)
// ---------------------------------------------------------------------------

export type PengajuanBeasiswaStatus = 'diajukan' | 'lolos_berkas' | 'diterima' | 'ditolak'

export interface BeasiswaDTO {
  id: string
  nama: string
  pemberi: string
  jenis: string
  kuota: number
  /** YYYY-MM-DD; null = beasiswa TANPA deadline — boleh diajukan kapan saja. */
  deadline: string | null // YYYY-MM-DD; null = tanpa deadline
  deskripsi: string | null
  dibuka: boolean
  created_at: string // ISO 8601 UTC
}

export interface PengajuanBeasiswaDTO {
  id: string
  beasiswa_id: string
  beasiswa_nama: string | null
  pemohon_id: string
  pemohon_nama: string | null
  status: PengajuanBeasiswaStatus
  catatan_admin: string | null
  created_at: string // ISO 8601 UTC
  updated_at: string // ISO 8601 UTC
  // --- Data pelamar untuk keputusan staf (walkthrough 28 Nov 2026, D17).
  pemohon_nim: string | null
  pemohon_prodi: string | null
  /** IPK pemohon (rumus Modul G Academia) — null bila belum ada nilai. */
  ipk: number | null
  /** Total SKS yang sudah dinilai. */
  total_sks: number
  /** Berkas yang diunggah: SELALU null — tidak ada berkas tersimpan di
   * mana pun (lihat dto.ts). */
  berkas: null
}

/** Konteks auth minimal yang diteruskan ke service (service yang resolve scope). */
export interface ServiceAuth {
  userId: string
  activeRole: Role
}

export interface BeasiswaService {
  listBeasiswa(
    auth: ServiceAuth,
    query: { dibuka?: boolean; q?: string; page: number; perPage: number },
  ): Promise<{ items: BeasiswaDTO[]; total: number }>
  getBeasiswa(auth: ServiceAuth, id: string): Promise<BeasiswaDTO | null>
  ajukan(auth: ServiceAuth, beasiswaId: string): Promise<PengajuanBeasiswaDTO>
  myPengajuan(
    auth: ServiceAuth,
    query: { page: number; perPage: number },
  ): Promise<{ items: PengajuanBeasiswaDTO[]; total: number }>
  listPengajuan(
    auth: ServiceAuth,
    query: { status?: PengajuanBeasiswaStatus; page: number; perPage: number },
  ): Promise<{ items: PengajuanBeasiswaDTO[]; total: number }>
  putuskan(
    auth: ServiceAuth,
    id: string,
    input: { status: 'lolos_berkas' | 'diterima' | 'ditolak'; catatan_admin?: string },
  ): Promise<PengajuanBeasiswaDTO | null>
}

// ---------------------------------------------------------------------------
// TypeBox — body / params / query per endpoint
// ---------------------------------------------------------------------------

const Uuid = t.String({ format: 'uuid' })

const IdParam = t.Object({ id: Uuid })

const PengajuanStatusEnum = t.Union([
  t.Literal('diajukan'),
  t.Literal('lolos_berkas'),
  t.Literal('diterima'),
  t.Literal('ditolak'),
])
const PutusanEnum = t.Union([
  t.Literal('lolos_berkas'),
  t.Literal('diterima'),
  t.Literal('ditolak'),
])

const PutusanBody = t.Object({
  status: PutusanEnum,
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

/** Semua peran login (daftar + detail beasiswa terbuka untuk siapa pun yang login). */
const ALL_ROLES: readonly Role[] = [
  'mahasiswa',
  'dosen',
  'admin_jurusan',
  'pengelola_fasilitas',
  'pengurus_ormawa',
  'panitia_event',
  'super_admin',
]
/** Admin beasiswa = admin_jurusan + super_admin (kontrak Modul C2). */
const ADMIN_BEASISWA: readonly Role[] = ['admin_jurusan', 'super_admin']
/** Mahasiswa saja. */
const MAHASISWA_SAJA: readonly Role[] = ['mahasiswa']


/** request_id top-level (observabilitas §2.3.2) untuk respons 403 guard:
 *  onError global tidak berjalan untuk return dari onBeforeHandle, jadi
 *  request_id harus disertakan manual di sini (pola modules/academic). */
function requestIdOf(request: Request): string {
  return (request as unknown as { _reqId?: string })._reqId ?? 'req_unknown'
}

export const beasiswaRoutes = new Elysia({ name: 'beasiswa-routes' })
  .use(auth)

  // --- Daftar + detail beasiswa — semua peran login ---
  // CATATAN URUTAN: Elysia mengutamakan segmen statis di atas param, jadi
  // '/beasiswa/pengajuan' (statis) tidak pernah ditangkap ':id' meski guard
  // '/beasiswa/:id' di bawah ini didaftarkan lebih dulu; '/beasiswa/pengajuan/me'
  // (3 segmen) memang tidak berbenturan dengan '/beasiswa/:id' (2 segmen).
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!ALL_ROLES.includes(activeRole)) {
          return status(403, { error: { code: 'FORBIDDEN', message: 'Peran Anda tidak boleh membuka daftar beasiswa' }, request_id: requestIdOf(request) })
        }
      })
      // C2-01 — GET /api/v1/beasiswa?dibuka=&q=&page=&per_page=
      .get(
        '/beasiswa',
        {
          detail: {
            tags: ['Beasiswa'],
            summary: 'C2-01 — Daftar beasiswa',
            description: 'Beasiswa tanpa deadline (deadline null) boleh diajukan kapan saja — null berarti tanpa deadline, bukan sudah lewat.',
          },
          query: t.Object({
            dibuka: t.Optional(t.Boolean()),
            q: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(Beasiswa) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await beasiswaService.listBeasiswa(
            { userId: user.id, activeRole },
            { dibuka: query.dibuka, q: query.q, page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        })
      // C2-02 — GET /api/v1/beasiswa/{id}
      .get(
        '/beasiswa/:id',
        {
          detail: { tags: ['Beasiswa'], summary: 'C2-02 — Detail satu beasiswa' },
          params: IdParam,
          response: { 200: DataEnvelope(Beasiswa) },
        },
        async ({ user, activeRole, params }) => {
          const item = await beasiswaService.getBeasiswa({ userId: user.id, activeRole }, params.id)
          if (!item) throw notFound('Beasiswa')
          return { data: item }
        }),
  )

  // --- Ajukan beasiswa — mahasiswa saja ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!MAHASISWA_SAJA.includes(activeRole)) {
          return status(403, { error: { code: 'FORBIDDEN', message: 'Hanya mahasiswa yang boleh mengajukan beasiswa' }, request_id: requestIdOf(request) })
        }
      })
      // C2-03 — POST /api/v1/beasiswa/{id}/ajukan
      .post(
        '/beasiswa/:id/ajukan',
        {
          detail: {
            tags: ['Beasiswa'],
            summary: 'C2-03 — Ajukan beasiswa',
            description:
              'Beasiswa tanpa deadline (deadline null) boleh diajukan kapan saja. ' +
              'Throttle tulis per-user (putaran 10): maks 100 pengajuan/menit/user — selebihnya 429 RATE_LIMITED.',
          },
          params: IdParam,
          response: { 201: DataEnvelope(PengajuanBeasiswa), 429: ErrorResponse },
        },
        async ({ user, activeRole, params, set, request, status }) => {
          const throttle = takeWriteSlot(user.id, 'beasiswa')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pengajuan beasiswa, coba lagi sebentar.'))
          }
          const created = await beasiswaService.ajukan({ userId: user.id, activeRole }, params.id)
          set.status = 201
          return { data: created }
        }),
  )

  // --- Pengajuan saya — mahasiswa saja ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!MAHASISWA_SAJA.includes(activeRole)) {
          return status(403, { error: { code: 'FORBIDDEN', message: 'Hanya mahasiswa yang boleh melihat pengajuan beasiswanya' }, request_id: requestIdOf(request) })
        }
      })
      // C2-04 — GET /api/v1/beasiswa/pengajuan/me
      .get(
        '/beasiswa/pengajuan/me',
        {
          detail: { tags: ['Beasiswa'], summary: 'C2-04 — Riwayat pengajuan beasiswa saya' },
          query: t.Object({
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(PengajuanBeasiswa) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await beasiswaService.myPengajuan(
            { userId: user.id, activeRole },
            { page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        }),
  )

  // --- Semua pengajuan — admin beasiswa saja ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!ADMIN_BEASISWA.includes(activeRole)) {
          return status(403, { error: { code: 'FORBIDDEN', message: 'Hanya admin yang boleh melihat semua pengajuan beasiswa' }, request_id: requestIdOf(request) })
        }
      })
      // C2-05 — GET /api/v1/beasiswa/pengajuan?status=
      .get(
        '/beasiswa/pengajuan',
        {
          detail: { tags: ['Beasiswa'], summary: 'C2-05 — Daftar semua pengajuan beasiswa (admin)' },
          query: t.Object({
            status: t.Optional(PengajuanStatusEnum),
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(PengajuanBeasiswa) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await beasiswaService.listPengajuan(
            { userId: user.id, activeRole },
            { status: query.status, page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        }),
  )

  // --- Putuskan pengajuan — admin beasiswa saja ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!ADMIN_BEASISWA.includes(activeRole)) {
          return status(403, { error: { code: 'FORBIDDEN', message: 'Hanya admin yang boleh memutuskan pengajuan beasiswa' }, request_id: requestIdOf(request) })
        }
      })
      // C2-06 — PATCH /api/v1/beasiswa/pengajuan/{id}/putuskan
      .patch(
        '/beasiswa/pengajuan/:id/putuskan',
        {
          detail: { tags: ['Beasiswa'], summary: 'C2-06 — Putuskan pengajuan beasiswa' },
          params: IdParam,
          body: PutusanBody,
          response: { 429: ErrorResponse,  200: DataEnvelope(PengajuanBeasiswa) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'beasiswa-putuskan')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak keputusan beasiswa, coba lagi sebentar.'))
          }
          const updated = await beasiswaService.putuskan(
            { userId: user.id, activeRole },
            params.id,
            { status: body.status, catatan_admin: body.catatan_admin },
          )
          if (!updated) throw notFound('Pengajuan beasiswa')
          return { data: updated }
        }),
  )
  .as('plugin')
