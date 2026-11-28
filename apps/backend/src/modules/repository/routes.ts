// SuperPNJ — Modul H Repository — ROUTES ONLY.
// Kontrak: Modul H (karya_ilmiah) — 6 endpoint, prefix /api/v1/repository
// (dipasang index.ts; app.ts me-mount repositoryModule — wiring koordinator).
//
// BATAS FILE INI (routes + validasi + RBAC saja):
// - TIDAK ADA query SQL / Drizzle di sini (L1) — semua logika bisnis,
//   scope, audit_log ada di service.ts.
// - TIDAK ADA penulisan langsung ke audit_log / notifikasi (L4).
//
// SERVICE YANG DIASUMSIKAN (service.ts): mengekspor
//   export const repositoryService: RepositoryService
// dengan interface persis seperti di bawah (tipe-tipe DTO juga di bawah).
// Kontrak perilaku per method (yang TIDAK bisa dibaca dari signature):
// - Single-getter (getKarya) mengembalikan `null` bila baris tidak ada ATAU
//   di luar lingkup peran pemanggil — route mengubahnya menjadi 404
//   (IDOR → 404, bukan 403).
// - listKarya: DEFAULT hanya status 'dipublikasikan' untuk SEMUA peran
//   (walkthrough 28 Nov 2026, defect #13); admin_jurusan/super_admin
//   boleh memfilter status secara eksplisit (?status=diajukan — antrean
//   kurasi). Filter status dari non-admin DIABAIKAN diam-diam (bukan 403).
//   `milik_saya=true` (aditif): hanya karya penulis_id = pemanggil,
//   semua status — setara H02 /karya/saya.
// - getKarya: karya belum dipublikasikan hanya bisa dilihat pemilik,
//   pembimbing, atau admin — selain itu null → 404.
// - createKarya: mahasiswa/dosen saja; file PDF WAJIB (multipart, field
//   `file`); tanpa file → 400 (validasi Elysia); bukan PDF → 415; file
//   > 2 MB → 413. Status awal 'diajukan'. File disimpan ke MinIO bucket
//   private-docs dengan key `repository/<id>.pdf` (service).
// - getUnduhUrl: karya harus dipublikasikan, atau pemilik/pembimbing/admin
//   (selain itu null → 404); file_key NULL → 404 NOT_FOUND 'File karya
//   belum tersedia'; sukses → unduhan +1 DALAM transaksi, lalu presigned
//   GET privat (300 detik) dikembalikan sebagai JSON (bukan redirect).
// - kurasiKarya: admin saja; transisi TERTUTUP diajukan→disetujui/ditolak,
//   disetujui→dipublikasikan; selain itu 422 INVALID_TRANSITION.

import { Elysia, t } from 'elysia'
import { forbiddenResponse, rateLimitedResponseBody } from '../../lib/error-responses'
import { auth, type Role } from '../../core/auth'
import { notFound } from '../../errors'
import { repositoryService } from './service'
import { DataEnvelope, KaryaIlmiah, KaryaJenisEnum, KaryaStatusEnum, PagedEnvelope, UnduhKarya } from './dto'
import { ErrorResponse } from '../../lib/response-schemas'
import { takeWriteSlot } from '../../lib/write-throttle'

// ---------------------------------------------------------------------------
// DTO + kontrak service (mirror dto.ts — skema TypeBox lokal modul ini)
// ---------------------------------------------------------------------------

export type KaryaJenis = 'skripsi' | 'tugas_akhir' | 'jurnal' | 'laporan_pkl' | 'laporan' | 'tesis'
export type KaryaStatus = 'diajukan' | 'disetujui' | 'ditolak' | 'dipublikasikan'

export interface KaryaIlmiahDTO {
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
  file_nama: string | null
  /** file_key IS NOT NULL — kunci MinIO sendiri TIDAK diekspos ke klien. */
  ada_file: boolean
  status: KaryaStatus
  unduhan: number
  created_at: string // ISO 8601 UTC
  updated_at: string // ISO 8601 UTC
}

export interface UnduhKaryaDTO {
  unduh_url: string
  file_nama: string | null
  expires_in: number
}

/** Konteks auth minimal yang diteruskan ke service (service yang resolve scope). */
export interface ServiceAuth {
  userId: string
  activeRole: Role
}

export interface RepositoryService {
  listKarya(
    auth: ServiceAuth,
    query: { q?: string; jenis?: KaryaJenis; prodi?: string; tahun?: number; status?: KaryaStatus; milik_saya?: boolean; page: number; perPage: number },
  ): Promise<{ items: KaryaIlmiahDTO[]; total: number }>
  getKarya(auth: ServiceAuth, id: string): Promise<KaryaIlmiahDTO | null>
  listKaryaSaya(
    auth: ServiceAuth,
    query: { page: number; perPage: number },
  ): Promise<{ items: KaryaIlmiahDTO[]; total: number }>
  createKarya(
    auth: ServiceAuth,
    input: {
      judul: string
      prodi: string
      tahun: string | number
      jenis: KaryaJenis
      abstrak: string
      kata_kunci?: string
      pembimbing_id?: string
      file: File
    },
  ): Promise<KaryaIlmiahDTO>
  getUnduhUrl(auth: ServiceAuth, id: string): Promise<UnduhKaryaDTO | null>
  kurasiKarya(
    auth: ServiceAuth,
    id: string,
    input: { status: 'disetujui' | 'ditolak' | 'dipublikasikan'; catatan_admin?: string },
  ): Promise<KaryaIlmiahDTO | null>
}

// ---------------------------------------------------------------------------
// TypeBox — body / params / query per endpoint
// ---------------------------------------------------------------------------

const Uuid = t.String({ format: 'uuid' })

const IdParam = t.Object({ id: Uuid })

const KurasiStatusEnum = t.Union([
  t.Literal('disetujui'),
  t.Literal('ditolak'),
  t.Literal('dipublikasikan'),
])

// Body unggah (multipart — field `file` + metadata string; `tahun` bisa
// string '2024' dari FormData ATAU integer dari JSON; service menormalisasi).
// `file: t.File()` WAJIB (tanpa file → 400 validasi Elysia). JANGAN
// t.File({ type }) — validasi PDF manual di service (magic bytes %PDF-).
const KaryaCreateBody = t.Object({
  judul: t.String({ minLength: 1, maxLength: 300 }),
  prodi: t.String({ minLength: 1, maxLength: 200 }),
  tahun: t.Union([
    t.String({ minLength: 4, maxLength: 4 }),
    t.Integer({ minimum: 2000, maximum: 2100 }),
  ]),
  jenis: KaryaJenisEnum,
  abstrak: t.String({ minLength: 1, maxLength: 10000 }),
  kata_kunci: t.Optional(t.String({ maxLength: 500 })),
  pembimbing_id: t.Optional(Uuid),
  file: t.File(),
})

const KurasiBody = t.Object({
  status: KurasiStatusEnum,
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

/** Peran yang boleh MEMBACA Repository (kontrak Modul H).
 * RBAC FIX 28 Nov 2026 (keputusan koordinator): katalog karya ilmiah
 * adalah katalog PUBLIK seperti katalog buku perpustakaan (F01/F02 = 200
 * untuk semua peran) — baca dibuka untuk SEMUA peran terautentikasi.
 * Scope tetap ditegakkan service: non-admin hanya melihat karya
 * 'dipublikasikan' (filter status diabaikan diam-diam); karya belum
 * dipublikasikan hanya pemilik/pembimbing/admin (canView -> 404).
 * TULIS (unggah H04 / kurasi H06) tetap terbatas seperti sebelumnya. */
const REPOSITORY_ROLES: readonly Role[] = [
  'mahasiswa',
  'dosen',
  'admin_jurusan',
  'pengelola_fasilitas',
  'pengurus_ormawa',
  'panitia_event',
  'super_admin',
]
/** Penulis karya = mahasiswa + dosen. */
const PENULIS: readonly Role[] = ['mahasiswa', 'dosen']
/** Kurator = admin_jurusan + super_admin. */
const KURATOR: readonly Role[] = ['admin_jurusan', 'super_admin']

export const repositoryRoutes = new Elysia({ name: 'repository-routes' })
  .use(auth)

  // --- Katalog karya — semua peran repository (scope di service) ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!REPOSITORY_ROLES.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Peran Anda tidak boleh membuka katalog karya ilmiah'))
        }
      })
      // H01 — GET /api/v1/repository/karya?q=&jenis=&prodi=&tahun=&status=&milik_saya=&page=&per_page=
      .get(
        '/repository/karya',
        {
          detail: { tags: ['Repository'], summary: 'H01 — Katalog karya ilmiah' },
          query: t.Object({
            q: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
            jenis: t.Optional(KaryaJenisEnum),
            prodi: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
            tahun: t.Optional(t.Integer({ minimum: 2000, maximum: 2100 })),
            status: t.Optional(KaryaStatusEnum),
            milik_saya: t.Optional(t.Boolean()),
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(KaryaIlmiah) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await repositoryService.listKarya(
            { userId: user.id, activeRole },
            { q: query.q, jenis: query.jenis, prodi: query.prodi, tahun: query.tahun, status: query.status, milik_saya: query.milik_saya, page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        })
      // H02 — GET /api/v1/repository/karya/saya (didaftar SEBELUM :id supaya
      // 'saya' tidak ditangkap parameter dinamis)
      .get(
        '/repository/karya/saya',
        {
          detail: { tags: ['Repository'], summary: 'H02 — Karya milik saya + status kurasi' },
          query: t.Object({
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(KaryaIlmiah) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await repositoryService.listKaryaSaya(
            { userId: user.id, activeRole },
            { page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        })
      // H03 — GET /api/v1/repository/karya/{id}
      .get(
        '/repository/karya/:id',
        {
          detail: { tags: ['Repository'], summary: 'H03 — Detail satu karya ilmiah' },
          params: IdParam,
          response: { 200: DataEnvelope(KaryaIlmiah) },
        },
        async ({ user, activeRole, params }) => {
          const karya = await repositoryService.getKarya({ userId: user.id, activeRole }, params.id)
          if (!karya) throw notFound('Karya ilmiah')
          return { data: karya }
        }),
  )

  // --- Unggah karya — mahasiswa / dosen ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!PENULIS.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya mahasiswa dan dosen yang boleh mengunggah karya ilmiah'))
        }
      })
      // H04 — POST /api/v1/repository/karya (multipart: metadata + file PDF)
      .post(
        '/repository/karya',
        {
          detail: { tags: ['Repository'], summary: 'H04 — Unggah karya ilmiah (PDF)' },
          body: KaryaCreateBody,
          response: { 429: ErrorResponse,  201: DataEnvelope(KaryaIlmiah) },
        },
        async ({ user, activeRole, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'karya')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak unggah karya, coba lagi sebentar.'))
          }
          const created = await repositoryService.createKarya(
            { userId: user.id, activeRole },
            {
              judul: body.judul,
              prodi: body.prodi,
              tahun: body.tahun,
              jenis: body.jenis,
              abstrak: body.abstrak,
              kata_kunci: body.kata_kunci,
              pembimbing_id: body.pembimbing_id,
              file: body.file,
            },
          )
          set.status = 201
          return { data: created }
        }),
  )

  // --- Unduh karya — semua peran repository (scope + file dicek service) ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!REPOSITORY_ROLES.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Peran Anda tidak boleh mengunduh karya ilmiah'))
        }
      })
      // H05 — GET /api/v1/repository/karya/{id}/unduh
      .get(
        '/repository/karya/:id/unduh',
        {
          detail: { tags: ['Repository'], summary: 'H05 — Minta tautan unduh karya (presigned GET)' },
          params: IdParam,
          response: { 200: DataEnvelope(UnduhKarya) },
        },
        async ({ user, activeRole, params }) => {
          const hasil = await repositoryService.getUnduhUrl({ userId: user.id, activeRole }, params.id)
          if (!hasil) throw notFound('Karya ilmiah')
          return { data: hasil }
        }),
  )

  // --- Kurasi karya — admin jurusan / super_admin ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!KURATOR.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya Admin Jurusan yang boleh mengkurasi karya ilmiah'))
        }
      })
      // H06 — PATCH /api/v1/repository/karya/{id}/kurasi
      .patch(
        '/repository/karya/:id/kurasi',
        {
          detail: { tags: ['Repository'], summary: 'H06 — Kurasi karya ilmiah' },
          params: IdParam,
          body: KurasiBody,
          response: { 429: ErrorResponse,  200: DataEnvelope(KaryaIlmiah) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'karya-kurasi')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak kurasi karya, coba lagi sebentar.'))
          }
          const updated = await repositoryService.kurasiKarya(
            { userId: user.id, activeRole },
            params.id,
            { status: body.status, catatan_admin: body.catatan_admin },
          )
          if (!updated) throw notFound('Karya ilmiah')
          return { data: updated }
        }),
  )
  .as('plugin')
