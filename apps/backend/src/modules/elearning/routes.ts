// SuperPNJ — Modul I E-Learning — ROUTES ONLY.
// Kontrak: Modul I (kursus, materi_kursus, kuis, soal_kuis, percobaan_kuis,
// lab, pengumpulan_lab) — 16 endpoint, prefix /api/v1/elearning
// (dipasang index.ts; app.ts me-mount elearningModule — wiring koordinator).
//
// BATAS FILE INI (routes + validasi + RBAC saja):
// - TIDAK ADA query SQL / Drizzle di sini (L1) — semua logika bisnis,
//   scope, audit_log ada di service.ts.
// - TIDAK ADA penulisan langsung ke audit_log / notifikasi (L4).
//
// SERVICE YANG DIASUMSIKAN (service.ts): mengekspor
//   export const elearningService: ElearningService
// dengan interface persis seperti di bawah (tipe-tipe DTO juga di bawah).
// Kontrak perilaku per method (yang TIDAK bisa dibaca dari signature):
// - Single-getter mengembalikan `null` bila baris tidak ada ATAU di luar
//   lingkup peran pemanggil — route mengubahnya menjadi 404 (IDOR → 404,
//   bukan 403).
// - listKursus: non-admin HANYA melihat status 'aktif'; admin boleh
//   memfilter status (null = semua). Filter status non-admin DIABAIKAN.
// - createKursus: dosen/admin; mahasiswa 403. Dosen yang membuat kursus
//   menjadi dosen pengampu (dosen_id = pembuat, kecuali admin yang wajib
//   mengisi dosen_id — lihat body).
// - createMateri / createKuis / createLab / nilaiPengumpulan: dosen
//   PENGAMPU kursus itu atau admin — dosen lain 403 (service yang mengecek
//   kepemilikan; guard route hanya memeriksa kelompok peran).
// - getKuis: mahasiswa melihat soal TANPA kunci (kunci: null); dosen/admin
//   melihat kunci asli.
// - jawabKuis: mahasiswa saja; kuis harus status 'dibuka' DAN belum melewati
//   ditutup_at — draft/ditutup/lewat tenggat → 422 INVALID_TRANSITION;
//   percobaan kedua → 409 CONFLICT_DETECTED. Nilai otomatis
//   (benar/total_bobot*100, 2 desimal) dihitung service.
// - getHasilKuis: mahasiswa → mode 'saya' (percobaan + rincian miliknya,
//   rekap null); dosen/admin → mode 'rekap' (semua peserta + rata-rata,
//   percobaan null).
// - kumpulkanLab: mahasiswa saja; bahasa kode HARUS sama dengan lab.bahasa
//   (beda → 400); sudah dinilai → 422; sudah ada pengumpulan (belum dinilai)
//   → UPDATE kode (upsert), status tetap 'dikumpulkan'.
// - listPengumpulan: dosen/admin melihat semua; mahasiswa hanya miliknya.
// - I13 GET /elearning/lab/:id adalah TAMBAHAN di luar kontrak awal (butuh
//   halaman detail lab di frontend) — tidak ada di daftar endpoint kontrak,
//   didokumentasikan di sini supaya wiring tidak kaget.

import { Elysia, t } from 'elysia'
import { forbiddenResponse, rateLimitedResponseBody } from '../../lib/error-responses'
import { takeWriteSlot } from '../../lib/write-throttle'
import { auth, type Role } from '../../core/auth'
import { notFound } from '../../errors'
import { elearningService } from './service'
import { ErrorResponse } from '../../lib/response-schemas'
import {
  DataEnvelope,
  HasilKuis,
  Kursus,
  KursusDetail,
  KursusStatusEnum,
  KuisDetail,
  KuisRingkas,
  KuisStatusEnum,
  Lab,
  MateriKursus,
  MateriTipeEnum,
  PagedEnvelope,
  PengumpulanLab,
  PercobaanHasil,
} from './dto'

// ---------------------------------------------------------------------------
// DTO + kontrak service (mirror dto.ts — skema TypeBox lokal modul ini)
// ---------------------------------------------------------------------------

export type KursusStatus = 'aktif' | 'arsip'
export type MateriTipe = 'teks' | 'tautan' | 'file' | 'video'
export type KuisStatus = 'draft' | 'dibuka' | 'ditutup'
export type PercobaanStatus = 'berlangsung' | 'selesai'
export type PengumpulanStatus = 'dikumpulkan' | 'dinilai'
export type OpsiKunci = 'A' | 'B' | 'C' | 'D'

export interface KursusDTO {
  id: string
  mata_kuliah_id: string
  mata_kuliah_kode: string
  mata_kuliah_nama: string
  judul: string
  deskripsi: string | null
  dosen_id: string
  dosen_nama: string
  status: KursusStatus
  created_at: string
  updated_at: string
}

export interface MateriKursusDTO {
  id: string
  kursus_id: string
  judul: string
  tipe: MateriTipe
  isi: string
  urutan: number
  created_at: string
  updated_at: string
}

export interface KuisRingkasDTO {
  id: string
  kursus_id: string
  judul: string
  deskripsi: string | null
  durasi_menit: number | null
  dibuka_at: string | null
  ditutup_at: string | null
  status: KuisStatus
  jumlah_soal: number
}

export interface LabRingkasDTO {
  id: string
  kursus_id: string
  judul: string
  deskripsi: string | null
  bahasa: string
  deadline: string | null
}

export interface KursusDetailDTO {
  kursus: KursusDTO
  materi: MateriKursusDTO[]
  kuis: KuisRingkasDTO[]
  lab: LabRingkasDTO[]
}

export interface SoalKuisDTO {
  id: string
  kuis_id: string
  pertanyaan: string
  opsi_a: string
  opsi_b: string
  opsi_c: string
  opsi_d: string
  /** NULL untuk mahasiswa (kunci tidak dibocorkan). */
  kunci: string | null
  bobot: number
  urutan: number
}

export interface KuisDetailDTO {
  id: string
  kursus_id: string
  kursus_judul: string
  judul: string
  deskripsi: string | null
  durasi_menit: number | null
  dibuka_at: string | null
  ditutup_at: string | null
  status: KuisStatus
  soal: SoalKuisDTO[]
  created_at: string
  updated_at: string
}

export interface RincianJawabanDTO {
  soal_id: string
  pertanyaan: string
  jawaban: string | null
  kunci: string
  benar: boolean
  bobot: number
}

export interface PercobaanHasilDTO {
  id: string
  kuis_id: string
  mahasiswa_id: string
  mahasiswa_nama: string
  jawaban: Record<string, string>
  nilai: number | null
  status: PercobaanStatus
  dimulai_at: string
  selesai_at: string | null
  rincian: RincianJawabanDTO[]
}

export interface PesertaHasilDTO {
  mahasiswa_id: string
  mahasiswa_nama: string
  nilai: number | null
  status: PercobaanStatus
  selesai_at: string | null
}

export interface RekapHasilDTO {
  kuis_id: string
  jumlah_peserta: number
  rata_rata: number | null
  peserta: PesertaHasilDTO[]
}

export interface HasilKuisDTO {
  kuis_id: string
  mode: 'saya' | 'rekap'
  percobaan: PercobaanHasilDTO | null
  rekap: RekapHasilDTO | null
}

export interface LabDTO {
  id: string
  kursus_id: string
  kursus_judul: string
  judul: string
  deskripsi: string | null
  bahasa: string
  deadline: string | null
  created_at: string
  updated_at: string
}

export interface PengumpulanLabDTO {
  id: string
  lab_id: string
  mahasiswa_id: string
  mahasiswa_nama: string
  kode: string
  status: PengumpulanStatus
  nilai: number | null
  komentar_dosen: string | null
  dinilai_oleh: string | null
  created_at: string
  updated_at: string
}

/** Konteks auth minimal yang diteruskan ke service (service yang resolve scope). */
export interface ServiceAuth {
  userId: string
  activeRole: Role
}

export interface SoalInput {
  pertanyaan: string
  opsi_a: string
  opsi_b: string
  opsi_c: string
  opsi_d: string
  kunci: OpsiKunci
  bobot?: number
  urutan?: number
}

export interface ElearningService {
  listKursus(
    auth: ServiceAuth,
    query: { status?: KursusStatus; page: number; perPage: number },
  ): Promise<{ items: KursusDTO[]; total: number }>
  getKursusDetail(auth: ServiceAuth, id: string): Promise<KursusDetailDTO | null>
  createKursus(
    auth: ServiceAuth,
    input: { mata_kuliah_id: string; judul: string; deskripsi?: string; dosen_id?: string; status?: KursusStatus },
  ): Promise<KursusDTO>
  listMateri(
    auth: ServiceAuth,
    kursusId: string,
    query: { page: number; perPage: number },
  ): Promise<{ items: MateriKursusDTO[]; total: number }>
  createMateri(
    auth: ServiceAuth,
    kursusId: string,
    input: { judul: string; tipe: MateriTipe; isi: string; urutan?: number },
  ): Promise<MateriKursusDTO>
  listKuis(
    auth: ServiceAuth,
    kursusId: string,
    query: { page: number; perPage: number },
  ): Promise<{ items: KuisRingkasDTO[]; total: number }>
  createKuis(
    auth: ServiceAuth,
    kursusId: string,
    input: {
      judul: string
      deskripsi?: string
      durasi_menit?: number
      dibuka_at?: string
      ditutup_at?: string
      status?: KuisStatus
      soal: SoalInput[]
    },
  ): Promise<KuisDetailDTO>
  getKuis(auth: ServiceAuth, id: string): Promise<KuisDetailDTO | null>
  jawabKuis(
    auth: ServiceAuth,
    id: string,
    input: { jawaban: Record<string, OpsiKunci> },
  ): Promise<PercobaanHasilDTO>
  getHasilKuis(auth: ServiceAuth, id: string): Promise<HasilKuisDTO | null>
  listLab(
    auth: ServiceAuth,
    kursusId: string,
    query: { page: number; perPage: number },
  ): Promise<{ items: LabDTO[]; total: number }>
  getLab(auth: ServiceAuth, id: string): Promise<LabDTO | null>
  createLab(
    auth: ServiceAuth,
    kursusId: string,
    input: { judul: string; deskripsi?: string; bahasa: string; deadline?: string },
  ): Promise<LabDTO>
  kumpulkanLab(auth: ServiceAuth, labId: string, input: { kode: string; bahasa: string }): Promise<PengumpulanLabDTO>
  listPengumpulan(
    auth: ServiceAuth,
    labId: string,
    query: { page: number; perPage: number },
  ): Promise<{ items: PengumpulanLabDTO[]; total: number }>
  nilaiPengumpulan(
    auth: ServiceAuth,
    id: string,
    input: { nilai: number; komentar_dosen?: string },
  ): Promise<PengumpulanLabDTO | null>
}

// ---------------------------------------------------------------------------
// TypeBox — body / params / query per endpoint
// ---------------------------------------------------------------------------

const Uuid = t.String({ format: 'uuid' })

const IdParam = t.Object({ id: Uuid })

const OpsiKunciEnum = t.Union([t.Literal('A'), t.Literal('B'), t.Literal('C'), t.Literal('D')])

const KursusCreateBody = t.Object({
  mata_kuliah_id: Uuid,
  judul: t.String({ minLength: 1, maxLength: 300 }),
  deskripsi: t.Optional(t.String({ maxLength: 5000 })),
  dosen_id: t.Optional(Uuid),
  status: t.Optional(KursusStatusEnum),
})

const MateriCreateBody = t.Object({
  judul: t.String({ minLength: 1, maxLength: 300 }),
  tipe: MateriTipeEnum,
  isi: t.String({ minLength: 1, maxLength: 10000 }),
  urutan: t.Optional(t.Integer({ minimum: 0 })),
})

const SoalInputSchema = t.Object({
  pertanyaan: t.String({ minLength: 1, maxLength: 5000 }),
  opsi_a: t.String({ minLength: 1, maxLength: 2000 }),
  opsi_b: t.String({ minLength: 1, maxLength: 2000 }),
  opsi_c: t.String({ minLength: 1, maxLength: 2000 }),
  opsi_d: t.String({ minLength: 1, maxLength: 2000 }),
  kunci: OpsiKunciEnum,
  bobot: t.Optional(t.Integer({ minimum: 1 })),
  urutan: t.Optional(t.Integer({ minimum: 0 })),
})

const KuisCreateBody = t.Object({
  judul: t.String({ minLength: 1, maxLength: 300 }),
  deskripsi: t.Optional(t.String({ maxLength: 5000 })),
  durasi_menit: t.Optional(t.Integer({ minimum: 1, maximum: 600 })),
  dibuka_at: t.Optional(t.String({ format: 'date-time' })),
  ditutup_at: t.Optional(t.String({ format: 'date-time' })),
  status: t.Optional(KuisStatusEnum),
  soal: t.Array(SoalInputSchema, { minItems: 1, maxItems: 100 }),
})

const JawabBody = t.Object({
  jawaban: t.Record(t.String(), OpsiKunciEnum),
})

const LabCreateBody = t.Object({
  judul: t.String({ minLength: 1, maxLength: 300 }),
  deskripsi: t.Optional(t.String({ maxLength: 5000 })),
  bahasa: t.String({ minLength: 1, maxLength: 50 }),
  deadline: t.Optional(t.String({ format: 'date-time' })),
})

const KumpulkanBody = t.Object({
  kode: t.String({ minLength: 1, maxLength: 50000 }),
  bahasa: t.String({ minLength: 1, maxLength: 50 }),
})

const NilaiBody = t.Object({
  nilai: t.Number({ minimum: 0, maximum: 100 }),
  komentar_dosen: t.Optional(t.String({ maxLength: 2000 })),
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

/** Peran yang boleh memakai E-Learning (kontrak Modul I).
 * BY-DESIGN TETAP TERBATAS (keputusan koordinator, audit peran baseline
 * 28 Nov 2026 — JANGAN "memperbaiki" 403 untuk pengelola/ormawa/panitia):
 * E-Learning berbasis KEPESETAAN kursus — hanya mahasiswa (peserta),
 * dosen (pengampu), admin jurusan, dan super_admin yang punya relasi ke
 * kursus. Pengelola fasilitas / pengurus ormawa / panitia event TIDAK
 * punya kepesertaan kursus apa pun, jadi 403 di semua endpoint GET
 * /elearning/* adalah perilaku yang benar, bukan celah allowlist.
 * Bila suatu hari mereka butuh akses (mis. ormawa memakai kursus untuk
 * pelatihan), tambahkan relasi kepesertaan dulu — jangan sekadar membuka
 * guard ini. */
const ELEARNING_ROLES: readonly Role[] = ['mahasiswa', 'dosen', 'admin_jurusan', 'super_admin']
/** Dosen + admin (buat konten kursus, nilai lab). */
const DOSEN_ADMIN: readonly Role[] = ['dosen', 'admin_jurusan', 'super_admin']
/** Mahasiswa saja (jawab kuis, kumpulkan lab). */
const MAHASISWA: readonly Role[] = ['mahasiswa']

export const elearningRoutes = new Elysia({ name: 'elearning-routes' })
  .use(auth)

  // --- Kursus: baca — semua peran e-learning (scope di service) ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!ELEARNING_ROLES.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Peran Anda tidak boleh membuka E-Learning'))
        }
      })
      // I01 — GET /api/v1/elearning/kursus?status=&page=&per_page=
      .get(
        '/elearning/kursus',
        {
          detail: { tags: ['E-Learning'], summary: 'I01 — Daftar kursus' },
          query: t.Object({
            status: t.Optional(KursusStatusEnum),
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(Kursus) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await elearningService.listKursus(
            { userId: user.id, activeRole },
            { status: query.status, page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        })
      // I02 — GET /api/v1/elearning/kursus/{id} (detail + materi + kuis + lab)
      .get(
        '/elearning/kursus/:id',
        {
          detail: { tags: ['E-Learning'], summary: 'I02 — Detail kursus' },
          params: IdParam,
          response: { 200: DataEnvelope(KursusDetail) },
        },
        async ({ user, activeRole, params }) => {
          const detail = await elearningService.getKursusDetail({ userId: user.id, activeRole }, params.id)
          if (!detail) throw notFound('Kursus')
          return { data: detail }
        })
      // I04 — GET /api/v1/elearning/kursus/{id}/materi
      .get(
        '/elearning/kursus/:id/materi',
        {
          detail: { tags: ['E-Learning'], summary: 'I04 — Daftar materi kursus' },
          params: IdParam,
          query: t.Object({
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(MateriKursus) },
        },
        async ({ user, activeRole, params, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await elearningService.listMateri(
            { userId: user.id, activeRole },
            params.id,
            { page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        })
      // I06 — GET /api/v1/elearning/kursus/{id}/kuis
      .get(
        '/elearning/kursus/:id/kuis',
        {
          detail: { tags: ['E-Learning'], summary: 'I06 — Daftar kuis kursus' },
          params: IdParam,
          query: t.Object({
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(KuisRingkas) },
        },
        async ({ user, activeRole, params, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await elearningService.listKuis(
            { userId: user.id, activeRole },
            params.id,
            { page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        })
      // I08 — GET /api/v1/elearning/kuis/{id} (mahasiswa: soal tanpa kunci)
      .get(
        '/elearning/kuis/:id',
        {
          detail: { tags: ['E-Learning'], summary: 'I08 — Detail kuis + soal' },
          params: IdParam,
          response: { 200: DataEnvelope(KuisDetail) },
        },
        async ({ user, activeRole, params }) => {
          const kuis = await elearningService.getKuis({ userId: user.id, activeRole }, params.id)
          if (!kuis) throw notFound('Kuis')
          return { data: kuis }
        })
      // I10 — GET /elearning/kuis/{id}/hasil (mahasiswa: 'saya'; dosen/admin: 'rekap')
      .get(
        '/elearning/kuis/:id/hasil',
        {
          detail: { tags: ['E-Learning'], summary: 'I10 — Hasil kuis' },
          params: IdParam,
          response: { 200: DataEnvelope(HasilKuis) },
        },
        async ({ user, activeRole, params }) => {
          const hasil = await elearningService.getHasilKuis({ userId: user.id, activeRole }, params.id)
          if (!hasil) throw notFound('Kuis')
          return { data: hasil }
        })
      // I11 — GET /api/v1/elearning/kursus/{id}/lab
      .get(
        '/elearning/kursus/:id/lab',
        {
          detail: { tags: ['E-Learning'], summary: 'I11 — Daftar lab kursus' },
          params: IdParam,
          query: t.Object({
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(Lab) },
        },
        async ({ user, activeRole, params, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await elearningService.listLab(
            { userId: user.id, activeRole },
            params.id,
            { page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        })
      // I13 — GET /api/v1/elearning/lab/{id} (tambahan — lihat header)
      .get(
        '/elearning/lab/:id',
        {
          detail: { tags: ['E-Learning'], summary: 'I13 — Detail lab' },
          params: IdParam,
          response: { 200: DataEnvelope(Lab) },
        },
        async ({ user, activeRole, params }) => {
          const lab = await elearningService.getLab({ userId: user.id, activeRole }, params.id)
          if (!lab) throw notFound('Lab')
          return { data: lab }
        })
      // I15 — GET /api/v1/elearning/lab/{id}/pengumpulan
      .get(
        '/elearning/lab/:id/pengumpulan',
        {
          detail: { tags: ['E-Learning'], summary: 'I15 — Daftar pengumpulan lab' },
          params: IdParam,
          query: t.Object({
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(PengumpulanLab) },
        },
        async ({ user, activeRole, params, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await elearningService.listPengumpulan(
            { userId: user.id, activeRole },
            params.id,
            { page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        }),
  )

  // --- Kursus: tulis konten — dosen / admin ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!DOSEN_ADMIN.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya dosen dan Admin Jurusan yang boleh mengelola kursus'))
        }
      })
      // I03 — POST /api/v1/elearning/kursus
      .post(
        '/elearning/kursus',
        {
          detail: { tags: ['E-Learning'], summary: 'I03 — Buat kursus' },
          body: KursusCreateBody,
          response: { 429: ErrorResponse,  201: DataEnvelope(Kursus) },
        },
        async ({ user, activeRole, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'kursus')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pembuatan kursus, coba lagi sebentar.'))
          }
          const created = await elearningService.createKursus(
            { userId: user.id, activeRole },
            {
              mata_kuliah_id: body.mata_kuliah_id,
              judul: body.judul,
              deskripsi: body.deskripsi,
              dosen_id: body.dosen_id,
              status: body.status,
            },
          )
          set.status = 201
          return { data: created }
        })
      // I05 — POST /api/v1/elearning/kursus/{id}/materi
      .post(
        '/elearning/kursus/:id/materi',
        {
          detail: { tags: ['E-Learning'], summary: 'I05 — Tambah materi kursus' },
          params: IdParam,
          body: MateriCreateBody,
          response: { 429: ErrorResponse,  201: DataEnvelope(MateriKursus) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'kursus-materi')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak penambahan materi, coba lagi sebentar.'))
          }
          const created = await elearningService.createMateri(
            { userId: user.id, activeRole },
            params.id,
            { judul: body.judul, tipe: body.tipe, isi: body.isi, urutan: body.urutan },
          )
          set.status = 201
          return { data: created }
        })
      // I07 — POST /api/v1/elearning/kursus/{id}/kuis (kuis + soal sekaligus)
      .post(
        '/elearning/kursus/:id/kuis',
        {
          detail: { tags: ['E-Learning'], summary: 'I07 — Buat kuis + soal' },
          params: IdParam,
          body: KuisCreateBody,
          response: { 429: ErrorResponse,  201: DataEnvelope(KuisDetail) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'kuis-buat')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pembuatan kuis, coba lagi sebentar.'))
          }
          const created = await elearningService.createKuis(
            { userId: user.id, activeRole },
            params.id,
            {
              judul: body.judul,
              deskripsi: body.deskripsi,
              durasi_menit: body.durasi_menit,
              dibuka_at: body.dibuka_at,
              ditutup_at: body.ditutup_at,
              status: body.status,
              soal: body.soal,
            },
          )
          set.status = 201
          return { data: created }
        })
      // I12 — POST /api/v1/elearning/kursus/{id}/lab
      .post(
        '/elearning/kursus/:id/lab',
        {
          detail: { tags: ['E-Learning'], summary: 'I12 — Buat lab' },
          params: IdParam,
          body: LabCreateBody,
          response: { 429: ErrorResponse,  201: DataEnvelope(Lab) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'lab-buat')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pembuatan lab, coba lagi sebentar.'))
          }
          const created = await elearningService.createLab(
            { userId: user.id, activeRole },
            params.id,
            { judul: body.judul, deskripsi: body.deskripsi, bahasa: body.bahasa, deadline: body.deadline },
          )
          set.status = 201
          return { data: created }
        })
      // I16 — PATCH /api/v1/elearning/pengumpulan/{id}/nilai
      .patch(
        '/elearning/pengumpulan/:id/nilai',
        {
          detail: { tags: ['E-Learning'], summary: 'I16 — Nilai pengumpulan lab' },
          params: IdParam,
          body: NilaiBody,
          response: { 429: ErrorResponse,  200: DataEnvelope(PengumpulanLab) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'lab-nilai')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak penilaian lab, coba lagi sebentar.'))
          }
          const updated = await elearningService.nilaiPengumpulan(
            { userId: user.id, activeRole },
            params.id,
            { nilai: body.nilai, komentar_dosen: body.komentar_dosen },
          )
          if (!updated) throw notFound('Pengumpulan lab')
          return { data: updated }
        }),
  )

  // --- Mahasiswa: jawab kuis + kumpulkan lab ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!MAHASISWA.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya mahasiswa yang boleh mengerjakan kuis dan mengumpulkan lab'))
        }
      })
      // I09 — POST /api/v1/elearning/kuis/{id}/jawab
      .post(
        '/elearning/kuis/:id/jawab',
        {
          detail: { tags: ['E-Learning'], summary: 'I09 — Jawab kuis (nilai otomatis)' },
          params: IdParam,
          body: JawabBody,
          response: { 200: DataEnvelope(PercobaanHasil), 429: ErrorResponse },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 11, SEDANG-1): maks 100
          // jawaban/menit/user — selebihnya 429, user lain tidak terdampak.
          const throttle = takeWriteSlot(user.id, 'kuis-jawab')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak jawaban kuis, coba lagi sebentar.'))
          }
          const hasil = await elearningService.jawabKuis(
            { userId: user.id, activeRole },
            params.id,
            { jawaban: body.jawaban },
          )
          return { data: hasil }
        })
      // I14 — POST /api/v1/elearning/lab/{id}/kumpulkan
      .post(
        '/elearning/lab/:id/kumpulkan',
        {
          detail: { tags: ['E-Learning'], summary: 'I14 — Kumpulkan kode lab' },
          params: IdParam,
          body: KumpulkanBody,
          response: { 200: DataEnvelope(PengumpulanLab), 429: ErrorResponse },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 11, SEDANG-1): maks 100
          // pengumpulan/menit/user — selebihnya 429, user lain tidak terdampak.
          const throttle = takeWriteSlot(user.id, 'lab-kumpulkan')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pengumpulan lab, coba lagi sebentar.'))
          }
          const hasil = await elearningService.kumpulkanLab(
            { userId: user.id, activeRole },
            params.id,
            { kode: body.kode, bahasa: body.bahasa },
          )
          return { data: hasil }
        }),
  )
  .as('plugin')
