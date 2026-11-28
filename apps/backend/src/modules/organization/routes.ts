// SuperPNJ — Modul D — Organization (UC-27–UC-33, D01–D14).
// ROUTES + validasi + RBAC SAJA. Logika bisnis ada di ./service.ts
// (milik agen lain) — file ini HANYA memanggil service.* dan membungkus
// hasilnya ke amplop OpenAPI §1.4: { data } / { data, meta }.
//
// Kontrak: openapi-integrasi.md §2.5 (D01–D14) + §1.4 (error) + §1.5/§1.6
// (pagination). Fondasi: fondasi-sistem.md §1.3.6 (transisi proker /
// proposal / tugas_proker) + UC-27–UC-33. Panduan: panduan-implementasi-
// teknis.md §3.6 + §2d (guard) + §4.2 (amplop respons).
//
// Elysia 2 SAJA (2.0.0-rc.4): urutan (path, hook/skema, handler); hook
// `derive` + `onBeforeHandle` (prefix `on*`); `.as('plugin')` di index.ts.
// JANGAN pola 1.x (`resolve`, `scoped`, `beforeHandle` di instance).
//
// K-07 (proposal ormawa politeknik): enum `proposal_status` TETAP
// (draft, menunggu_pembimbing, menunggu_jurusan, disetujui, ditolak) —
// TIDAK ADA nilai enum baru (mis. `menunggu_wadirt`). Untuk ormawa tingkat
// politeknik, tahap `menunggu_jurusan` DIBACA "menunggu Wakil Direktur III"
// dan penjelasannya ada di UI (frontend), bukan di API. Service memetakan
// keputusan pembimbing "setuju" -> `menunggu_jurusan` apa adanya.
//
// PENYIMPANGAN PREFIX (sengaja, OpenAPI menang atas instruksi tugas):
// OpenAPI memakai path Indonesia `/api/v1/organisasi`, `/api/v1/proker`,
// `/api/v1/tugas-proker` — ketiganya TIDAK BISA tinggal di bawah satu
// prefix resource `/api/v1/organizations`. Maka plugin ini memakai prefix
// `/api/v1` (di index.ts) dan tiap route menulis path lengkapnya, sehingga
// URL akhir sama persis dengan OpenAPI §2.5. Prefix stub lama
// (`/api/v1/organization`, singular) juga bukan path OpenAPI.
//
// RBAC — dua lapis (panduan §2d):
//   1. Lapisan route (file ini): peran aktif (`activeRole` dari derive
//      Core `auth`) dicek per grup endpoint lewat `.guard(
//      { schema: 'merge' }, ...)` + `onBeforeHandle`. Gagal -> 403
//      ('standalone' DITOLAK rc.4 — rekonsiliasi 25 Nov 2026, lihat rbac.ts).
//      FORBIDDEN (AppError, dipetakan onError global ke §1.4).
//      Tanpa sesi -> derive Core mengembalikan 401.
//   2. Lapisan kontekstual (service.ts, BUKAN file ini): "pengurus org
//      ITU", "anggota org ITU", "pembimbing_id proker ITU", "penanggung
//      jawab tugas ITU". Route tidak bisa memeriksanya tanpa membaca DB
//      (aturan L1). Pelanggaran kontekstual -> 404 NOT_FOUND (IDOR tidak
//      dibedakan, demi privasi — panduan §2d butir 3).
// `super_admin` diizinkan di semua grup (asumsi: peran super admin adalah
// payung operasional demo; bila Lead memutuskan lain, hapus dari daftar).
//
// KONTRAK SERVICE — NYATA (direkonsiliasi 25 Nov 2026; asumsi lama SUDAH
// DIGANTI — service mengimplementasikan API yang berbeda).
//   Actor = { id: users.id, nama: string, activeRole: Role } (toActor di bawah).
//   Semua fungsi: (db, actor, ...args) — db PERTAMA (getSql() dari core/db),
//   mengembalikan { data } (bukan { items, total } dan bukan entity langsung).
//   Output service SUDAH snake_case (OrganizationSummary, AnggotaOrganisasi,
//   ProkerSummary, TugasProker, Dokumentasi) — routes tidak perlu memetakan.
//   listOrganizations(db, actor, { jenis?, jurusan?, q?, limit?, offset? })
//     : Promise<{ data: OrganizationSummary[] }> — TANPA total; routes memakai
//     countOrganizations() (WHERE yang sama) untuk meta.total.
//   countOrganizations(db, { jenis?, jurusan?, q? }): Promise<number>.
//   getOrganization(db, actor, organisasiId): Promise<{ data: OrganizationDetail }>
//     — 404 dilempar service bila tidak ada (routes tidak perlu cek null).
//   listMembers(db, actor, organisasiId, { aktifOnly? })
//     : Promise<{ data: AnggotaOrganisasi[] }> — TANPA limit/offset (semua
//     anggota); routes mem-paginasi di-memory (paginate()).
//   addMember(db, actor, organisasiId, { mahasiswaId, jabatan, periode })
//     : Promise<{ data: AnggotaOrganisasi }>.
//   updateMember(db, actor, organisasiId, anggotaId, { jabatan?, statusAktif? })
//     : Promise<{ data: AnggotaOrganisasi; warning? }> — warning (mis. ketua
//     menonaktifkan diri) diteruskan routes sebagai field top-level.
//   listProker(db, actor, { organisasiId?, status?, proposalStatus?, limit?, offset? })
//     : Promise<{ data: ProkerSummary[] }> — TANPA total; routes memakai
//     countProker() (scope + filter yang sama) untuk meta.total.
//   countProker(db, actor, { organisasiId?, status?, proposalStatus? }): Promise<number>.
//   getProker(db, actor, prokerId): Promise<{ data: ProkerDetail }>.
//   createProker(db, actor, { organisasiId, nama, deskripsi?, tanggalMulai,
//     tanggalSelesai, penanggungJawabId }): Promise<{ data: ProkerSummary }>.
//   updateProker(db, actor, prokerId, { nama?, deskripsi?, tanggalMulai?,
//     tanggalSelesai?, status? }): Promise<{ data: ProkerSummary }>.
//   createTugasProker(db, actor, prokerId, { judul, penanggungJawabId, deadline })
//     : Promise<{ data: TugasProker }>.
//   updateTugasProkerStatus(db, actor, tugasId, { status })
//     : Promise<{ data: TugasProker }>.
//   submitProposal(db, actor, prokerId, { pembimbingId })
//     : Promise<{ data: ProkerSummary }>.
//   decideProposal(db, actor, prokerId, { keputusan: 'setuju' | 'tolak', catatan? })
//     : Promise<{ data: ProkerSummary }>.
//   createDokumentasi(db, actor, prokerId, { judul, berkasUrl, jenis,
//     ukuranBytes?, mimeType? }): Promise<{ data: Dokumentasi }>.
//   listDokumentasiOrganisasi(db, actor, organisasiId, { limit?, offset? })
//     : Promise<{ data: Dokumentasi[] }> — arsip semua proker org itu
//     (putaran perbaikan 2, 28 Nov 2026: tab Dokumentasi detail organisasi).
//   countDokumentasiOrganisasi(db, actor, organisasiId): Promise<number>.
//   Semua input service camelCase; body HTTP snake_case — routes memetakan
//   satu-per-satu di handler (tidak ada pemetaan otomatis).
//   Error domain dari service adalah AppError (../../errors) dengan kode
//   tertutup OpenAPI §1.4 (errors.ts SUDAH memuat daftar tertutup itu —
//   catatan lama di bawah yang menyebut union belum lengkap SUDAH KEDALUWARSA).
//
import { Elysia, t } from 'elysia'
import { auth, type Role } from '../../core/auth'
import { getSql } from '../../core/db'
import { AppError, forbidden, notFound } from '../../errors'
import * as orgService from './service'
import type { Actor } from './service'
import {
  AnggotaOrganisasi,
  AnggotaUpdateResponse,
  DataEnvelope,
  Dokumentasi,
  OrganizationDetail,
  OrganizationSummary,
  PagedEnvelope,
  ProkerDetail,
  ProkerSummary,
  TugasProker,
  ErrorResponse,
} from '../../lib/response-schemas'
import { takeWriteSlot } from '../../lib/write-throttle'
import { rateLimitedResponseBody } from '../../lib/error-responses'

// ---------------------------------------------------------------------------
// Enum — mirror persis database-schema.sql §1 / fondasi §1.3.6.
// K-07: TIDAK ADA `menunggu_wadirt` di sini, di mana pun.
// ---------------------------------------------------------------------------
const JenisOrganisasi = t.Union([
  t.Literal('MPM'),
  t.Literal('BEM'),
  t.Literal('HMJ'),
  t.Literal('UKM'),
  t.Literal('KSM'),
  t.Literal('BO'),
  t.Literal('SMPK'),
])

const ProkerStatus = t.Union([
  t.Literal('rencana'),
  t.Literal('berjalan'),
  t.Literal('selesai'),
  t.Literal('dibatalkan'),
])

const TugasProkerStatus = t.Union([
  t.Literal('belum'),
  t.Literal('berjalan'),
  t.Literal('selesai'),
])

const DokumentasiJenis = t.Union([
  t.Literal('foto'),
  t.Literal('dokumen'),
  t.Literal('lainnya'),
])

// ---------------------------------------------------------------------------
// Skema bersama
// ---------------------------------------------------------------------------
const Uuid = t.String({ format: 'uuid' })
// Param PATH memakai t.String() polos (bukan Uuid): id path yang bukan UUID
// harus sampai ke service dan jadi 404 NOT_FOUND (kontrak D02 — "id bukan
// UUID -> 404"), bukan 400 dari validasi skema Elysia. Service memakai
// requireUuidPath() untuk itu. Body + query tetap memakai Uuid (400).
const DateOnly = t.String({ format: 'date' }) // YYYY-MM-DD (OpenAPI §1.2)
const DateTime = t.String({ format: 'date-time' }) // ISO 8601 UTC (§1.2)

const PaginationQuery = {
  page: t.Optional(t.Integer({ minimum: 1, default: 1 })),
  per_page: t.Optional(t.Integer({ minimum: 1, default: 20 })),
}

/** page/per_page sesudah default + clamp per_page maks. 100 (OpenAPI §1.5:
 *  >100 dipotong jadi 100, BUKAN error). */
function pagination(query: { page?: number; per_page?: number }) {
  const page = query.page ?? 1
  const per_page = Math.min(query.per_page ?? 20, 100)
  return { page, per_page }
}

function pageMeta(total: number, page: number, per_page: number) {
  return { page, per_page, total, total_pages: Math.max(1, Math.ceil(total / per_page)) }
}

/** Derive auth Core menjamin user + activeRole (atau 401 duluan).
 * Bentuk yang dikembalikan = `Actor` service ({ id, nama, activeRole }). */
function toActor(user: unknown, activeRole: unknown): Actor {
  const u = user as { id?: string; nama?: string } | undefined
  if (!u?.id || typeof activeRole !== 'string') {
    throw new AppError(401, 'UNAUTHORIZED', 'Belum login')
  }
  return { id: u.id, nama: u.nama ?? '', activeRole: activeRole as Role }
}

/** Paginasi di-memory untuk list yang service-nya mengembalikan array penuh
 * (D03 listMembers — service tanpa limit/offset). D01/D06 memakai
 * limit/offset + count di SQL (bukan ini). */
function paginate<T>(items: T[], page: number, perPage: number): { data: T[]; meta: { page: number; per_page: number; total: number; total_pages: number } } {
  const total = items.length
  const start = (page - 1) * perPage
  return { data: items.slice(start, start + perPage), meta: pageMeta(total, page, perPage) }
}

// ---------------------------------------------------------------------------
// Body per endpoint (TypeBox — Elysia memvalidasi sebelum handler jalan;
// gagal -> 400 VALIDATION_ERROR via onError global, bentuk §1.4)
// ---------------------------------------------------------------------------
const AnggotaCreateBody = t.Object({
  mahasiswa_id: Uuid,
  jabatan: t.String({ minLength: 1, maxLength: 100 }),
  // Periode akademik "2026/2027" — pola sama dengan CHECK di
  // database-schema.sql (anggota_organisasi.periode).
  periode: t.String({ pattern: '^[0-9]{4}/[0-9]{4}$' }),
})

const AnggotaUpdateBody = t.Object(
  {
    jabatan: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
    status_aktif: t.Optional(t.Boolean()),
  },
  { minProperties: 1 },
)
// `periode` SENGAJA tidak ada di update: ganti periode = keanggotaan baru
// (UNIQUE organisasi_id + mahasiswa_id + periode, UC-28).

const ProkerCreateBody = t.Object({
  organisasi_id: Uuid,
  nama: t.String({ minLength: 1, maxLength: 300 }),
  deskripsi: t.Optional(t.String({ maxLength: 5000 })),
  tanggal_mulai: DateOnly,
  tanggal_selesai: DateOnly,
  penanggung_jawab_id: Uuid,
})
// tanggal_selesai >= tanggal_mulai ditegakkan service + CHECK DB (UC-29);
// penanggung jawab HARUS anggota organisasi itu (dicek service, §3.6).
// `status`/`proposal_status` TIDAK bisa diisi saat create: selalu
// `rencana` + `draft` (UC-29).

const ProkerUpdateBody = t.Object(
  {
    nama: t.Optional(t.String({ minLength: 1, maxLength: 300 })),
    deskripsi: t.Optional(t.String({ maxLength: 5000 })),
    tanggal_mulai: t.Optional(DateOnly),
    tanggal_selesai: t.Optional(DateOnly),
    status: t.Optional(ProkerStatus),
  },
  { minProperties: 1 },
)
// `proposal_status` TIDAK bisa diubah lewat D09 — hanya lewat D12/D13.
// Transisi status ilegal (mis. selesai -> berjalan) -> service 422
// INVALID_TRANSITION (fondasi §1.3.6).

const TugasProkerCreateBody = t.Object({
  judul: t.String({ minLength: 1, maxLength: 300 }),
  penanggung_jawab_id: Uuid,
  deadline: DateTime,
})

const TugasProkerUpdateBody = t.Object({
  status: TugasProkerStatus,
})
// Hanya `status` yang bisa diubah penanggung jawab (UC-31), bertahap
// belum -> berjalan -> selesai; `selesai` terminal di MVP (service 422
// bila mundur). Judul/deadline/penanggung jawab diubah pengurus lewat
// pembuatan tugas baru / koreksi (fondasi §1.3.6).

const ProposalAjukanBody = t.Object({
  pembimbing_id: Uuid,
})
// `pembimbing_id` wajib saat pengajuan (UC-32 pre-condition; CHECK DB:
// proposal_status = 'draft' OR pembimbing_id IS NOT NULL). Hanya dari
// `draft` -> `menunggu_pembimbing`; lompat tahap ditolak service (422).

const ProposalKeputusanBody = t.Union([
  t.Object({
    keputusan: t.Literal('setuju'),
    catatan: t.Optional(t.String({ maxLength: 1000 })),
  }),
  t.Object({
    // `catatan` WAJIB bila menolak — CHECK DB: proposal_status <> 'ditolak'
    // OR proposal_catatan IS NOT NULL (fondasi §1.3.6, UC-32).
    keputusan: t.Literal('tolak'),
    catatan: t.String({ minLength: 1, maxLength: 1000 }),
  }),
])
// Pemetaan keputusan -> status ADA DI SERVICE (bukan route), berdasarkan
// status saat ini + peran aktif:
//   pembimbing + menunggu_pembimbing + setuju -> menunggu_jurusan
//     (K-07: untuk ormawa politeknik dibaca "menunggu Wakil Direktur III")
//   pembimbing + menunggu_pembimbing + tolak  -> ditolak
//   admin_jurusan + menunggu_jurusan + setuju -> disetujui
//   admin_jurusan + menunggu_jurusan + tolak  -> ditolak
//   Selain itu -> 422 INVALID_TRANSITION (service). TIDAK ADA jalan pintas
//   draft -> disetujui.

const DokumentasiCreateBody = t.Object({
  judul: t.String({ minLength: 1, maxLength: 300 }),
  berkas_url: t.String({ minLength: 1, maxLength: 500 }),
  jenis: DokumentasiJenis,
})

// ---------------------------------------------------------------------------
// Guard peran per grup endpoint.
// Pola panduan §2d: `.guard({ schema: 'merge' }, ...)` eksplisit +
// `onBeforeHandle`. `activeRole` berasal dari derive Core `auth` (.use di
// bawah) — guard HANYA memeriksa peran, tidak membaca ulang sesi.
// ---------------------------------------------------------------------------
// D03/D06/D08 — baca direktori anggota & proker: pengurus + anggota org itu
// (service yang memeriksa keanggotaan; route hanya mengunci peran) + dosen
// + admin jurusan (service `requireCanViewMembers` / `requireCanViewProker`
// sudah mengizinkan keduanya sejak awal — pesan error service-nya sendiri
// menyebut mereka; yang menghalangi selama ini HANYA guard route ini).
// RBAC FIX 28 Nov 2026 (audit peran baseline live): dosen + admin_jurusan
// sebelumnya 403 di D03/D06/D08 padahal matriks §3 `proker.read` memberi
// mereka R dan pesan error D03 menyebut mereka sebagai pembaca yang sah.
// Panitia + pengelola tetap 403 di sini (matriks: proker R tanpa mereka).
const MEMBER_ROLES: readonly Role[] = [
  'pengurus_ormawa',
  'mahasiswa',
  'dosen',
  'admin_jurusan',
  'super_admin',
]

// D04/D05/D07/D09/D10/D12/D14 — tulis milik pengurus organisasinya.
const PENGURUS_ROLES: readonly Role[] = ['pengurus_ormawa', 'super_admin']

// D11 — hanya anggota yang ditugasi (mahasiswa; service memeriksa
// penanggung_jawab_id tugas itu) + pengurus (service membedakan: pengurus
// org yang sama tapi bukan PJ -> 403; pengurus org LAIN -> 404 IDOR).
// Guard route TIDAK BOLEH memblokir pengurus_ormawa — bila diblokir, test
// D11 "pengurus org LAIN -> 404" mendapat 403 dari guard sebelum service
// sempat memutuskan 404 (ditemukan rekonsiliasi 25 Nov 2026).
const ASSIGNEE_ROLES: readonly Role[] = ['mahasiswa', 'pengurus_ormawa', 'super_admin']

// D13 — hanya penandatangan tahap berjalan: dosen pembimbing + admin jurusan.
const APPROVER_ROLES: readonly Role[] = ['dosen', 'admin_jurusan', 'super_admin']

function requireRoles(roles: readonly Role[], message?: string) {
  return ({ activeRole }: { activeRole: Role }) => {
    if (!roles.includes(activeRole)) throw forbidden(message)
  }
}

// Pesan penolakan grup baca anggota/proker/dokumentasi (putaran perbaikan 2,
// 28 Nov 2026, temuan walkthrough #11): sebelumnya guard ini melempar
// forbidden() polos ("Tidak punya izin") sehingga halaman detail organisasi
// untuk peran yang memang TIDAK BOLEH melihat (mis. pengelola fasilitas,
// bukan anggota/pengurus org itu) hanya menampilkan error mentah. Penolakan
// itu RBAC yang benar — JANGAN dilonggarkan — tapi pesannya harus menyebut
// siapa yang boleh melihat.
const MEMBER_READ_DENIED =
  'Hanya pengurus/anggota organisasi itu, dosen, atau admin jurusan yang boleh melihat anggota, proker, dan dokumentasi organisasi ini'

// ---------------------------------------------------------------------------
// Routes — prefix `/api/v1` dipasang di index.ts; path di bawah ini adalah
// path OpenAPI §2.5 apa adanya (organisasi / proker / tugas-proker).
// Urutan (path, hook/skema, handler) — Elysia 2.
// ---------------------------------------------------------------------------
export const organizationRoutes = new Elysia({ name: 'organization-routes' })
  .use(auth)

  // --- D01–D02: semua peran yang login (OpenAPI: "Semua (login)") --------
  .get(
    '/organisasi',
    {
      query: t.Object({
        jenis: t.Optional(JenisOrganisasi),
        jurusan: t.Optional(t.String({ maxLength: 200 })),
        ...PaginationQuery,
      }),
      detail: { tags: ['Organisasi'], summary: 'D01 — Direktori organisasi' },
      response: { 200: PagedEnvelope(OrganizationSummary) },
    },
    async ({ user, activeRole, query }) => {
      const { page, per_page } = pagination(query)
      const actor = toActor(user, activeRole)
      const filter = { jenis: query.jenis, jurusan: query.jurusan }
      const [result, total] = await Promise.all([
        orgService.listOrganizations(getSql(), actor, { ...filter, limit: per_page, offset: (page - 1) * per_page }),
        orgService.countOrganizations(getSql(), filter),
      ])
      return { data: result.data, meta: pageMeta(total, page, per_page) }
    })
  .get(
    '/organisasi/:id',
    {
      params: t.Object({ id: t.String() }),
      detail: { tags: ['Organisasi'], summary: 'D02 — Detail organisasi' },
      response: { 200: DataEnvelope(OrganizationDetail) },
    },
    async ({ user, activeRole, params }) => {
      const result = await orgService.getOrganization(getSql(), toActor(user, activeRole), params.id)
      return { data: result.data }
    })

  // --- D03/D06/D08: pengurus + anggota organisasi itu ----------------------
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(requireRoles(MEMBER_ROLES, MEMBER_READ_DENIED))
      .get(
        '/organisasi/:id/anggota',
        {
          params: t.Object({ id: t.String() }),
          query: t.Object({ ...PaginationQuery }),
          detail: { tags: ['Organisasi'], summary: 'D03 — Anggota organisasi' },
          response: { 200: PagedEnvelope(AnggotaOrganisasi) },
        },
        async ({ user, activeRole, params, query }) => {
          const { page, per_page } = pagination(query)
          const result = await orgService.listMembers(getSql(), toActor(user, activeRole), params.id)
          const { data, meta } = paginate(result.data, page, per_page)
          return { data, meta }
        })
      .get(
        '/proker',
        {
          query: t.Object({
            organisasi_id: t.Optional(Uuid),
            status: t.Optional(ProkerStatus),
            ...PaginationQuery,
          }),
          detail: { tags: ['Organisasi'], summary: 'D06 — Daftar proker + progres' },
          response: { 200: PagedEnvelope(ProkerSummary) },
        },
        async ({ user, activeRole, query }) => {
          const { page, per_page } = pagination(query)
          const actor = toActor(user, activeRole)
          const filter = { organisasiId: query.organisasi_id, status: query.status }
          const [result, total] = await Promise.all([
            orgService.listProker(getSql(), actor, { ...filter, limit: per_page, offset: (page - 1) * per_page }),
            orgService.countProker(getSql(), actor, filter),
          ])
          return { data: result.data, meta: pageMeta(total, page, per_page) }
        })
      .get(
        '/proker/:id',
        {
          params: t.Object({ id: t.String() }),
          detail: { tags: ['Organisasi'], summary: 'D08 — Detail proker' },
          response: { 200: DataEnvelope(ProkerDetail) },
        },
        async ({ user, activeRole, params }) => {
          const result = await orgService.getProker(getSql(), toActor(user, activeRole), params.id)
          return { data: result.data }
        })
      // Dokumentasi organisasi (putaran perbaikan 2, 28 Nov 2026 — di luar
      // D01–D14 OpenAPI §2.5): arsip semua proker organisasi itu, untuk tab
      // Dokumentasi di halaman detail organisasi. Scope sama dengan D06.
      .get(
        '/organisasi/:id/dokumentasi',
        {
          params: t.Object({ id: t.String() }),
          query: t.Object({ ...PaginationQuery }),
          detail: { tags: ['Organisasi'], summary: 'Dokumentasi organisasi (arsip proker)' },
          response: { 200: PagedEnvelope(Dokumentasi) },
        },
        async ({ user, activeRole, params, query }) => {
          const { page, per_page } = pagination(query)
          const actor = toActor(user, activeRole)
          const [result, total] = await Promise.all([
            orgService.listDokumentasiOrganisasi(getSql(), actor, params.id, {
              limit: per_page,
              offset: (page - 1) * per_page,
            }),
            orgService.countDokumentasiOrganisasi(getSql(), actor, params.id),
          ])
          return { data: result.data, meta: pageMeta(total, page, per_page) }
        }),
  )

  // --- D04/D05/D07/D09/D10/D12/D14: pengurus organisasinya -----------------
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(requireRoles(PENGURUS_ROLES))
      .post(
        '/organisasi/:id/anggota',
        {
          params: t.Object({ id: t.String() }),
          body: AnggotaCreateBody,
          detail: { tags: ['Organisasi'], summary: 'D04 — Tambah anggota' },
          response: { 429: ErrorResponse,  201: DataEnvelope(AnggotaOrganisasi) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'organisasi-anggota')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak penambahan anggota, coba lagi sebentar.'))
          }
          const result = await orgService.addMember(getSql(), toActor(user, activeRole), params.id, {
            mahasiswaId: body.mahasiswa_id,
            jabatan: body.jabatan,
            periode: body.periode,
          })
          set.status = 201
          return { data: result.data }
        })
      .patch(
        '/organisasi/:id/anggota/:anggotaId',
        {
          params: t.Object({ id: t.String(), anggotaId: t.String() }),
          body: AnggotaUpdateBody,
          detail: { tags: ['Organisasi'], summary: 'D05 — Ubah jabatan / nonaktifkan anggota' },
          response: { 429: ErrorResponse,  200: AnggotaUpdateResponse },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'organisasi-anggota-ubah')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak perubahan anggota, coba lagi sebentar.'))
          }
          const result = await orgService.updateMember(
            getSql(),
            toActor(user, activeRole),
            params.id,
            params.anggotaId,
            { jabatan: body.jabatan, statusAktif: body.status_aktif },
          )
          // warning (mis. ketua menonaktifkan diri) diteruskan apa adanya.
          return { data: result.data, ...(result.warning ? { warning: result.warning } : {}) }
        })
      .post(
        '/proker',
        {
          body: ProkerCreateBody,
          detail: { tags: ['Organisasi'], summary: 'D07 — Buat proker' },
          response: { 429: ErrorResponse,  201: DataEnvelope(ProkerSummary) },
        },
        async ({ user, activeRole, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'proker')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pembuatan proker, coba lagi sebentar.'))
          }
          const result = await orgService.createProker(getSql(), toActor(user, activeRole), {
            organisasiId: body.organisasi_id,
            nama: body.nama,
            deskripsi: body.deskripsi ?? null,
            tanggalMulai: body.tanggal_mulai,
            tanggalSelesai: body.tanggal_selesai,
            penanggungJawabId: body.penanggung_jawab_id,
          })
          set.status = 201
          return { data: result.data }
        })
      .patch(
        '/proker/:id',
        {
          params: t.Object({ id: t.String() }),
          body: ProkerUpdateBody,
          detail: { tags: ['Organisasi'], summary: 'D09 — Ubah proker / ubah status' },
          response: { 429: ErrorResponse,  200: DataEnvelope(ProkerSummary) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'proker-ubah')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak perubahan proker, coba lagi sebentar.'))
          }
          const result = await orgService.updateProker(getSql(), toActor(user, activeRole), params.id, {
            nama: body.nama,
            deskripsi: body.deskripsi,
            tanggalMulai: body.tanggal_mulai,
            tanggalSelesai: body.tanggal_selesai,
            status: body.status,
          })
          return { data: result.data }
        })
      .post(
        '/proker/:id/tugas',
        {
          params: t.Object({ id: t.String() }),
          body: TugasProkerCreateBody,
          detail: { tags: ['Organisasi'], summary: 'D10 — Pecah proker jadi tugas' },
          response: { 429: ErrorResponse,  201: DataEnvelope(TugasProker) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'proker-tugas')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak penambahan tugas proker, coba lagi sebentar.'))
          }
          const result = await orgService.createTugasProker(getSql(), toActor(user, activeRole), params.id, {
            judul: body.judul,
            penanggungJawabId: body.penanggung_jawab_id,
            deadline: body.deadline,
          })
          set.status = 201
          return { data: result.data }
        })
      .post(
        '/proker/:id/proposal/ajukan',
        {
          params: t.Object({ id: t.String() }),
          body: ProposalAjukanBody,
          detail: { tags: ['Organisasi'], summary: 'D12 — Ajukan proposal' },
          response: { 429: ErrorResponse,  200: DataEnvelope(ProkerSummary) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'proker-proposal')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pengajuan proposal, coba lagi sebentar.'))
          }
          const result = await orgService.submitProposal(getSql(), toActor(user, activeRole), params.id, {
            pembimbingId: body.pembimbing_id,
          })
          return { data: result.data }
        })
      .post(
        '/proker/:id/dokumentasi',
        {
          params: t.Object({ id: t.String() }),
          body: DokumentasiCreateBody,
          detail: { tags: ['Organisasi'], summary: 'D14 — Unggah arsip dokumentasi/LPJ' },
          response: { 429: ErrorResponse,  201: DataEnvelope(Dokumentasi) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'proker-dokumentasi')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak unggah dokumentasi, coba lagi sebentar.'))
          }
          const result = await orgService.createDokumentasi(getSql(), toActor(user, activeRole), params.id, {
            judul: body.judul,
            berkasUrl: body.berkas_url,
            jenis: body.jenis,
          })
          set.status = 201
          return { data: result.data }
        }),
  )

  // --- D11: anggota yang ditugasi -------------------------------------------
  .guard({ schema: 'merge' }, (app) =>
    app.onBeforeHandle(requireRoles(ASSIGNEE_ROLES)).patch(
      '/tugas-proker/:id',
      {
        params: t.Object({ id: t.String() }),
        body: TugasProkerUpdateBody,
        detail: { tags: ['Organisasi'], summary: 'D11 — Ubah status tugas proker' },
        response: { 429: ErrorResponse, 200: DataEnvelope(TugasProker) },
      },
      async ({ user, activeRole, params, body, set, request, status }) => {
        // Throttle tulis per-user (putaran 13): maks 100/menit/user — selebihnya 429.
        const throttle = takeWriteSlot(user.id, 'proker-tugas-ubah')
        if (!throttle.allowed) {
          set.headers['retry-after'] = String(throttle.retryAfterSec)
          return status(429, rateLimitedResponseBody(request, 'Terlalu banyak perubahan status tugas proker, coba lagi sebentar.'))
        }
        const result = await orgService.updateTugasProkerStatus(getSql(), toActor(user, activeRole), params.id, {
          status: body.status,
        })
        return { data: result.data }
      }),
  )

  // --- D13: dosen pembimbing / admin jurusan --------------------------------
  // K-07: TIDAK ADA nilai enum baru — lihat komentar ProposalKeputusanBody.
  .guard({ schema: 'merge' }, (app) =>
    app.onBeforeHandle(requireRoles(APPROVER_ROLES)).post(
      '/proker/:id/proposal/keputusan',
      {
        params: t.Object({ id: t.String() }),
        body: ProposalKeputusanBody,
        detail: { tags: ['Organisasi'], summary: 'D13 — Keputusan proposal' },
        response: { 429: ErrorResponse, 200: DataEnvelope(ProkerSummary) },
      },
      async ({ user, activeRole, params, body, set, request, status }) => {
        // Throttle tulis per-user (putaran 13): maks 100/menit/user — selebihnya 429.
        const throttle = takeWriteSlot(user.id, 'proker-proposal-keputusan')
        if (!throttle.allowed) {
          set.headers['retry-after'] = String(throttle.retryAfterSec)
          return status(429, rateLimitedResponseBody(request, 'Terlalu banyak keputusan proposal, coba lagi sebentar.'))
        }
        const result = await orgService.decideProposal(getSql(), toActor(user, activeRole), params.id, {
          keputusan: body.keputusan,
          catatan: body.catatan ?? null,
        })
        return { data: result.data }
      }),
  )
