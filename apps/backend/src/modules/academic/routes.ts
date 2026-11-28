// SuperPNJ — Modul A Akademik (UC-08–UC-14, A01–A11) — ROUTES + validasi + RBAC.
// File ini HANYA routes: validasi TypeBox, guard peran, teruskan ke service.
// Logika bisnis / query DB / cek bentrok / notifikasi / audit = service.ts
// (milik agen lain). JANGAN taruh logika bisnis di sini (L1–L6).
//
// Sumber kanonik:
//   - panduan-implementasi-teknis.md §3.4 Modul A (tugas menyebut §3.3, tapi
//     §3.3 sebenarnya Modul E — §3.4 yang Modul A) + §2d (RBAC) + §2c (auth)
//   - openapi-integrasi.md §2.2 (A01–A11) + §1.4 (format error) + §3 (skema
//     TugasCreate / PengumumanCreate / JadwalKuliah / Tugas / Pengumuman)
//   - fondasi-sistem.md §1.3.2 (enum + transisi Akademik) + §3 (matriks RBAC)
//     + UC-08–UC-14
//
// Mount: plugin ini dipasang di DUA prefix (factory buildAcademicRoutes di
//   bawah, DEVIASI D1): '/api/v1/academic' (path terpasang lama) DAN '/api/v1'
//   (path kanonik OpenAPI §2.2: /jadwal-kuliah, /tugas, /pengumuman, ...).
//   Test D1 menegaskan keduanya berperilaku sama.
//
// Auth: derive user/session DIPAKAI dari Core — `auth` dari ../../core/auth
//   (cookie __Host-sid + active_role server-side). File ini TIDAK menulis
//   ulang auth. Bila derive Core short-circuit 401/403, handler tidak jalan.
// Guard: satu .guard({ schema: 'merge' }) per kelompok peran + satu
//   .onBeforeHandle per guard yang menolak peran di luar daftar (403 FORBIDDEN,
//   bentuk OpenAPI §1.4). Default-deny: route tanpa guard tidak dibuka.
//   PENYIMPANGAN dari panduan §2d (yang menulis schema: 'standalone'):
//   elysia 2.0.0-rc.4 TERPASANG menolak 'standalone' — runtime melempar
//   "[Elysia] Invalid guard schema ... expected 'merge' or 'override'
//   (1.x 'standalone' is 'merge')" (node_modules/elysia/dist/utils.js:523)
//   dan tipenya GuardSchemaType = 'override' | 'merge'. Jadi 'merge' adalah
//   padanan 'standalone' yang benar di rc.4 ini. Guard di sini tidak membawa
//   skema body/query, jadi 'merge' vs 'override' tidak mengubah perilaku.
//   Pemeriksaan KEPEMILIKAN/LINGKUP (mahasiswa hanya kelasnya, dosen hanya yang
//   ia ampu — K-02 —, dosen pembuat tugas, pemilik baris tugas_status) BUKAN
//   di sini: routes tidak punya data itu tanpa query DB. Itu tugas service,
//   yang menerima AcademicContext (userId + activeRole) di tiap panggilan dan
//   harus menolak di luar lingkup dengan 404 (IDOR — OpenAPI §1.4: di luar
//   lingkup = 404, tidak dibedakan) atau 403.
//
// Error: bentuk tunggal OpenAPI §1.4 { error: { code, message }, request_id }
//   diproduksi onError global di app.ts (termasuk ValidationError TypeBox).
//   Catatan: app.ts memetakan ValidationError -> 400 VALIDATION_ERROR
//   (OpenAPI §1.4 + panduan §4.2; diluruskan rekonsiliasi 25 Nov 2026 —
//   sebelumnya 422). INVALID_TRANSITION tetap 422.
//   Routes MENDEKLARASIKAN `response` schema (Tugas F2, 26 Nov 2026):
//   bentuk respons sukses adalah { data } / { data, meta } per §1.4, dan
//   skemanya tinggal di lib/response-schemas.ts (disalin dari interface
//   service + mapper snake_case adapter di service.ts — bukan karangan).
//
// KONTRAK SERVICE YANG DIASUMSIKAN (service.ts belum ada saat file ini ditulis
// — agen service WAJIB mengikuti signature ini; koordinator menyelaraskan):
//   import type { Role } from '../../core/auth'
//   export interface AcademicContext { userId: string; userName: string; activeRole: Role }
//   export interface PageMeta { page: number; per_page: number; total: number; total_pages: number }
//   export interface Paged<T> { data: T[]; meta: PageMeta }
//   // Bentuk record mengikuti skema OpenAPI §3: JadwalKuliah, Tugas,
//   // TugasStatus, Pengumuman, MataKuliah { id, kode, nama, sks, semester, prodi },
//   // KelasDetail { id, nama, prodi, angkatan, wali_kelas_id, wali_kelas_nama?, jumlah_mahasiswa }.
//   export interface AcademicService {
//     listJadwal(ctx: AcademicContext, q: { kelas_id?: string; hari?: Hari; dari?: string; sampai?: string; page: number; per_page: number }): Promise<Paged<JadwalKuliah>>
//     createJadwal(ctx: AcademicContext, body: JadwalCreateInput): Promise<JadwalKuliah>
//     updateJadwal(ctx: AcademicContext, id: string, body: JadwalUpdateInput): Promise<JadwalKuliah>
//     listMataKuliah(ctx: AcademicContext, q: { prodi?: string; semester?: number; page: number; per_page: number }): Promise<Paged<MataKuliah>>
//     listTugas(ctx: AcademicContext, q: { kelas_id?: string; status?: 'belum' | 'selesai' | 'terlambat'; mendesak?: boolean; sort?: 'deadline' | '-deadline' | 'created_at'; page: number; per_page: number }): Promise<Paged<Tugas>>
//     createTugas(ctx: AcademicContext, body: TugasCreateInput): Promise<Tugas>
//     updateTugas(ctx: AcademicContext, id: string, body: TugasUpdateInput): Promise<Tugas>
//     setTugasStatus(ctx: AcademicContext, id: string, body: { status: 'selesai' }): Promise<TugasStatus>
//     listPengumuman(ctx: AcademicContext, q: { sasaran_type?: SasaranType; sasaran_id?: string; prioritas?: 'biasa' | 'penting'; page: number; per_page: number }): Promise<Paged<Pengumuman>>
//     createPengumuman(ctx: AcademicContext, body: PengumumanCreateInput): Promise<Pengumuman>
//     getKelas(ctx: AcademicContext, kelasId: string): Promise<KelasDetail>
//   }
//   export const academicService: AcademicService
//   Kewajiban service (bukan routes): scope query per peran (§2d); kepemilikan
//   K-02 di A03 (dosen hanya jadwal yang ia ampu); dosen hanya tugas yang
//   dibuatnya (A07) + kelas/matkul yang ia ampu (A06); mahasiswa hanya baris
//   tugas_status miliknya (A08, status hanya 'selesai' — 'terlambat' dihitung
//   sistem saat baca, fondasi §3.4 butir 3); sasaran pengumuman dalam lingkup
//   pembuat (A10, UC-13); jam_selesai > jam_mulai; deadline tidak di masa lalu
//   (A06/A07); status jadwal hanya transisi fondasi §1.3.2
//   (aktif<->diganti, aktif<->diliburkan) + alasan wajib bila diganti/diliburkan;
//   cek bentrok ruangan saat A02/A03 (409 CONFLICT_DETECTED + alternatives[],
//   baris TIDAK disimpan bila bentrok); notifikasi + audit_log untuk A03
//   (JadwalDiganti ke mahasiswa kelas itu) dan tugas baru (A06); per_page
//   dipotong maks. 100 oleh routes sebelum diteruskan (OpenAPI §1.5).
//   Service melempar AppError (../../errors) untuk 404/403/409/422 — onError
//   global memetakannya ke bentuk §1.4.

import { Elysia, t } from 'elysia'
import { auth, type Role } from '../../core/auth'
import { AppError } from '../../errors'
import { academicService, type AcademicContext } from './service'
import {
  DataEnvelope,
  JadwalDiubah,
  JadwalDibuat,
  JadwalPola,
  KelasDetail,
  MataKuliah,
  PagedEnvelope,
  Pengumuman,
  PengumumanDibuat,
  Tugas,
  TugasDiubah,
  TugasDibuat,
  TugasStatus,
  ErrorResponse,
} from '../../lib/response-schemas'
import { takeWriteSlot } from '../../lib/write-throttle'
import { rateLimitedResponseBody } from '../../lib/error-responses'

// ---------------------------------------------------------------------------
// Skema bersama (TypeBox) — dipakai ulang di tiap endpoint.
// ---------------------------------------------------------------------------

const Hari = t.Union([
  t.Literal('Senin'),
  t.Literal('Selasa'),
  t.Literal('Rabu'),
  t.Literal('Kamis'),
  t.Literal('Jumat'),
  t.Literal('Sabtu'),
])
const Jam = t.String({ pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' })
const Tanggal = t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })
const IdParam = t.Object({ id: t.String({ minLength: 1 }) })
const SasaranType = t.Union([
  t.Literal('kampus'),
  t.Literal('jurusan'),
  t.Literal('kelas'),
  t.Literal('organisasi'),
  t.Literal('fasilitas'),
  t.Literal('event'),
])
const Prioritas = t.Union([t.Literal('biasa'), t.Literal('penting')])

/** Lookup kelas untuk picker (walkthrough 28 Nov 2026, D3/D6): id + kode +
 *  nama. `kode` = nama kelas — tabel `kelas` tidak punya kolom kode. */
const KelasLookup = t.Object({
  id: t.String(),
  kode: t.String(),
  nama: t.String(),
  prodi: t.String(),
  angkatan: t.Integer(),
})

/** Pagination OpenAPI §1.5–§1.6: page default 1, per_page default 20. */
/* t.Numeric = koersi string query -> number (khusus Elysia). per_page > 100
   TIDAK di-422-kan — dipotong jadi 100 di handler (OpenAPI §1.5). */
const PaginationQuery = {
  page: t.Optional(t.Numeric({ minimum: 1 })),
  per_page: t.Optional(t.Numeric({ minimum: 1 })),
}
const pageParams = (query: { page?: number; per_page?: number }) => ({
  page: query.page ?? 1,
  per_page: Math.min(query.per_page ?? 20, 100),
})

// ---------------------------------------------------------------------------
// Body per endpoint (OpenAPI §3 + fondasi §1.1).
// ---------------------------------------------------------------------------

/** A02 — buat jadwal. Tidak ada `status` di create (default `aktif`, service). */
const JadwalCreateBody = t.Object({
  kelas_id: t.String({ minLength: 1 }),
  mata_kuliah_id: t.String({ minLength: 1 }),
  dosen_id: t.String({ minLength: 1 }),
  ruangan_id: t.String({ minLength: 1 }),
  hari: Hari,
  jam_mulai: Jam,
  jam_selesai: Jam,
  pekan: t.Optional(
    t.Union([t.Literal('setiap_minggu'), t.Literal('ganjil'), t.Literal('genap')]),
  ),
})

/** A03 — ubah satu pertemuan (K-02). `alasan` wajib di service bila status
 *  diganti/diliburkan; `konfirmasi_bentrok` = persetujuan eksplisit Admin
 *  Jurusan saat slot baru menabrak peminjaman/event (panduan §3.4). */
const JadwalUpdateBody = t.Object(
  {
    mata_kuliah_id: t.Optional(t.String({ minLength: 1 })),
    dosen_id: t.Optional(t.String({ minLength: 1 })),
    ruangan_id: t.Optional(t.String({ minLength: 1 })),
    hari: t.Optional(Hari),
    jam_mulai: t.Optional(Jam),
    jam_selesai: t.Optional(Jam),
    pekan: t.Optional(
      t.Union([t.Literal('setiap_minggu'), t.Literal('ganjil'), t.Literal('genap')]),
    ),
    status: t.Optional(
      t.Union([t.Literal('aktif'), t.Literal('diganti'), t.Literal('diliburkan')]),
    ),
    alasan: t.Optional(t.String({ minLength: 1, maxLength: 1000 })),
    konfirmasi_bentrok: t.Optional(t.Boolean()),
  },
  { minProperties: 1 },
)

/** A06 — TugasCreate, OpenAPI §3 (required: mata_kuliah_id, kelas_id, judul, deadline). */
const TugasCreateBody = t.Object({
  mata_kuliah_id: t.String({ minLength: 1 }),
  kelas_id: t.String({ minLength: 1 }),
  judul: t.String({ minLength: 1, maxLength: 200 }),
  deskripsi: t.Optional(t.String({ maxLength: 5000 })),
  deadline: t.String({ format: 'date-time' }),
  tautan_kumpul: t.Optional(t.String({ format: 'uri', maxLength: 2048 })),
})

/** A07 — ubah tugas (sebelum deadline — ditegakkan service, UC-11). */
const TugasUpdateBody = t.Object(
  {
    mata_kuliah_id: t.Optional(t.String({ minLength: 1 })),
    kelas_id: t.Optional(t.String({ minLength: 1 })),
    judul: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
    deskripsi: t.Optional(t.String({ maxLength: 5000 })),
    deadline: t.Optional(t.String({ format: 'date-time' })),
    tautan_kumpul: t.Optional(t.String({ format: 'uri', maxLength: 2048 })),
  },
  { minProperties: 1 },
)

/** A08 — hanya 'selesai' yang boleh dipilih manual (OpenAPI §3).
 *  'terlambat' dihitung sistem, bukan input (fondasi §1.3.2). */
const TugasStatusBody = t.Object({
  status: t.Literal('selesai'),
})

/** A10 — PengumumanCreate, OpenAPI §3 (required: judul, isi, sasaran_type).
 *  sasaran_id kosong = kampus / seluruh jurusan (fondasi §1.1 pengumuman). */
const PengumumanCreateBody = t.Object({
  judul: t.String({ minLength: 1, maxLength: 200 }),
  isi: t.String({ minLength: 1, maxLength: 10000 }),
  sasaran_type: SasaranType,
  sasaran_id: t.Optional(t.String({ minLength: 1 })),
  prioritas: t.Optional(Prioritas),
})

// ---------------------------------------------------------------------------
// Konteks: derive Core menjamin user + activeRole; bila kosong, fail-closed.
// ---------------------------------------------------------------------------

function toCtx(
  user: { id: string; nama: string } | undefined,
  activeRole: Role | undefined,
): AcademicContext {
  if (!user || !activeRole) {
    throw new AppError(401, 'UNAUTHORIZED', 'Belum login')
  }
  return { userId: user.id, userName: user.nama, activeRole }
}

/** request_id top-level (observabilitas §2.3.2) untuk respons 403 guard:
 *  guard mengembalikan status() langsung (bukan throw) sehingga onError
 *  global tidak berjalan — request_id harus disertakan manual di sini,
 *  kalau tidak test 403 merah (ditemukan rekonsiliasi 25 Nov 2026). */
function requestIdOf(request: Request): string {
  return (request as unknown as { _reqId?: string })._reqId ?? 'req_unknown'
}

// ---------------------------------------------------------------------------
// Kelompok peran (matriks RBAC fondasi §3 + OpenAPI §2.2 + UC-08–UC-14).
// ---------------------------------------------------------------------------

const ALL_ROLES = [
  'mahasiswa',
  'dosen',
  'admin_jurusan',
  'pengelola_fasilitas',
  'pengurus_ormawa',
  'panitia_event',
  'super_admin',
] as const satisfies readonly Role[]
const ADMIN_SA = ['admin_jurusan', 'super_admin'] as const satisfies readonly Role[]
const ADMIN_DOSEN_SA = ['admin_jurusan', 'dosen', 'super_admin'] as const satisfies readonly Role[]
const MHS_DOSEN_ADMIN_SA = [
  'mahasiswa',
  'dosen',
  'admin_jurusan',
  'super_admin',
] as const satisfies readonly Role[]
const DOSEN_SA = ['dosen', 'super_admin'] as const satisfies readonly Role[]
const MHS_SA = ['mahasiswa', 'super_admin'] as const satisfies readonly Role[]
/** A10 — mahasiswa TIDAK boleh membuat pengumuman (UC-13). */
const PENGUMUMAN_CREATE_ROLES = [
  'dosen',
  'admin_jurusan',
  'pengelola_fasilitas',
  'pengurus_ormawa',
  'panitia_event',
  'super_admin',
] as const satisfies readonly Role[]

/**
 * Route akademik didefinisikan SEKALI di factory ini, lalu dipasang di DUA
 * prefix (DEVIASI D1, OpenAPI §2.2): '/api/v1/academic' (path terpasang lama)
 * DAN '/api/v1' (path kanonik: /jadwal-kuliah, /tugas, /pengumuman, ...).
 * Nama plugin HARUS beda per instance — Elysia melewati .use() kedua bila
 * namanya sama (deduplikasi plugin).
 */
function buildAcademicRoutes(prefix: string, name: string, hideDocs = false) {
  // detail OpenAPI per route. hideDocs=true menyembunyikan SELURUH instance
  // ini dari spec (pola graphql/index.ts: { detail: { hide: true } }) —
  // dipakai instance alias /api/v1/academic (DEVIASI D1): perilaku runtime
  // tetap identik, hanya dokumentasi yang tidak menduplikasi A01–A11.
  const det = (summary: string): { tags: ['Akademik']; summary: string; hide?: true } =>
    hideDocs ? { tags: ['Akademik'], summary, hide: true } : { tags: ['Akademik'], summary }
  return new Elysia({
    name,
    prefix,
  })
  // Auth Core dulu — derive user/session jalan untuk semua route di bawah ini.
  .use(auth)

  // --- A01 + A09: baca, semua peran login (matriks §3: semua R pada
  // jadwal_kuliah & pengumuman; lingkup — kelasnya / sasarannya — di service).
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!activeRole || !(ALL_ROLES as readonly Role[]).includes(activeRole)) {
          return status(403, {
            error: { code: 'FORBIDDEN', message: 'Tidak punya izin' },
            request_id: requestIdOf(request),
          })
        }
      })
      // A01 — GET /jadwal-kuliah (UC-08). Mahasiswa: kelasnya; dosen: yang
      // diampu; admin: jurusannya — scope di service.
      .get(
        '/jadwal-kuliah',
        { detail: det('A01 — Daftar jadwal kuliah (dalam lingkup peran)'), query: t.Object({ ...PaginationQuery, kelas_id: t.Optional(t.String({ minLength: 1 })), hari: t.Optional(Hari), dari: t.Optional(Tanggal), sampai: t.Optional(Tanggal) }), response: { 200: PagedEnvelope(JadwalPola) } },
        async ({ query, user, activeRole }) => {
          const result = await academicService.listJadwal(toCtx(user, activeRole), {
            kelas_id: query.kelas_id,
            hari: query.hari,
            dari: query.dari,
            sampai: query.sampai,
            ...pageParams(query),
          })
          return { data: result.data, meta: result.meta }
        },
      )
      // A09 — GET /pengumuman (UC-14). Hanya pengumuman yang sasarannya
      // mencakup pemanggil — filter di service.
      .get(
        '/pengumuman',
        { detail: det('A09 — Daftar pengumuman (sasaran mencakup pemanggil)'), query: t.Object({ ...PaginationQuery, sasaran_type: t.Optional(SasaranType), sasaran_id: t.Optional(t.String({ minLength: 1 })), prioritas: t.Optional(Prioritas) }), response: { 200: PagedEnvelope(Pengumuman) } },
        async ({ query, user, activeRole }) => {
          const result = await academicService.listPengumuman(toCtx(user, activeRole), {
            sasaran_type: query.sasaran_type,
            sasaran_id: query.sasaran_id,
            prioritas: query.prioritas,
            ...pageParams(query),
          })
          return { data: result.data, meta: result.meta }
        },
      ),
  )

  // --- A02: buat jadwal — Admin Jurusan (+ Super Admin demo) saja.
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!activeRole || !(ADMIN_SA as readonly Role[]).includes(activeRole)) {
          return status(403, {
            error: { code: 'FORBIDDEN', message: 'Tidak punya izin' },
            request_id: requestIdOf(request),
          })
        }
      })
      // A02 — POST /jadwal-kuliah (UC-09, buat baru). Cek bentrok di service:
      // bentrok -> 409 CONFLICT_DETECTED + alternatives[], baris TIDAK disimpan.
      .post(
        '/jadwal-kuliah',
        { detail: det('A02 — Buat jadwal kuliah'), body: JadwalCreateBody, response: { 429: ErrorResponse,  201: DataEnvelope(JadwalDibuat) } },
        async ({ body, user, activeRole, status, set, request }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'jadwal-kuliah')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pembuatan jadwal, coba lagi sebentar.'))
          }
          const created = await academicService.createJadwal(toCtx(user, activeRole), body)
          return status(201, { data: created })
        },
      ),
  )

  // --- A03: Admin Jurusan, Dosen, Super Admin.
  // A03 K-02: dosen BOLEH ubah jadwal yang IA AMPU — kepemilikan dicek service.
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!activeRole || !(ADMIN_DOSEN_SA as readonly Role[]).includes(activeRole)) {
          return status(403, {
            error: { code: 'FORBIDDEN', message: 'Tidak punya izin' },
            request_id: requestIdOf(request),
          })
        }
      })
      // A03 — PATCH /jadwal-kuliah/{id} (UC-09). Ubah satu pertemuan:
      // jam/ruangan/dosen pengganti, atau status diganti/diliburkan + alasan.
      // Service: cek bentrok slot baru, tulis audit, notifikasi ke kelas itu.
      .patch(
        '/jadwal-kuliah/:id',
        { detail: det('A03 — Ubah jadwal kuliah'), params: IdParam, body: JadwalUpdateBody, response: { 429: ErrorResponse,  200: DataEnvelope(JadwalDiubah) } },
        async ({ params, body, user, activeRole, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'jadwal-kuliah-ubah')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak perubahan jadwal, coba lagi sebentar.'))
          }
          const updated = await academicService.updateJadwal(
            toCtx(user, activeRole),
            params.id,
            body,
          )
          return { data: updated }
        },
      ),
  )

  // --- A11: baca detail kelas — Mahasiswa (kelasnya SENDIRI) + Dosen
  // (wali/pengampu) + Admin Jurusan + Super Admin. Kepemilikan dicek
  // service (assertKelasVisible): mahasiswa kelas lain -> 404, dosen bukan
  // wali/bukan pengampu -> 404. Pengelola/ormawa/panitia tetap 403.
  // RBAC FIX 28 Nov 2026: mahasiswa sebelumnya 403 di guard route padahal
  // service sudah mengizinkan kelasnya sendiri — A11 dipisah dari guard
  // A03 (endpoint TULIS; mahasiswa tidak boleh masuk guard itu).
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!activeRole || !(MHS_DOSEN_ADMIN_SA as readonly Role[]).includes(activeRole)) {
          return status(403, {
            error: { code: 'FORBIDDEN', message: 'Tidak punya izin' },
            request_id: requestIdOf(request),
          })
        }
      })
      // A11 — GET /kelas/{kelasId} (UC-08). Dosen wali kelas itu — dicek service.
      .get(
        '/kelas/:kelasId',
        { detail: det('A11 — Detail kelas'), params: t.Object({ kelasId: t.String({ minLength: 1 }) }), response: { 200: DataEnvelope(KelasDetail) } },
        async ({ params, user, activeRole }) => {
          const kelas = await academicService.getKelas(
            toCtx(user, activeRole),
            params.kelasId,
          )
          return { data: kelas }
        },
      ),
  )

  // --- A04: baca mata kuliah — SEMUA peran login.
  // RBAC FIX 28 Nov 2026 (audit peran baseline live): pengelola/ormawa/
  // panitia sebelumnya 403 — mereka butuh nama matkul untuk membaca jadwal
  // (matkul adalah katalog penunjang jadwal). Service tidak membatasi prodi
  // untuk mereka (hanya mahasiswa/dosen yang dipaksa ke prodinya sendiri).
  // A04 dipisah dari guard A05 (tugas) yang tetap MHS_DOSEN_ADMIN_SA.
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!activeRole || !(ALL_ROLES as readonly Role[]).includes(activeRole)) {
          return status(403, {
            error: { code: 'FORBIDDEN', message: 'Tidak punya izin' },
            request_id: requestIdOf(request),
          })
        }
      })
      // A04 — GET /mata-kuliah (UC-08). Mahasiswa: yang diambil; dosen: yang diampu.
      .get(
        '/mata-kuliah',
        { detail: det('A04 — Daftar mata kuliah'), query: t.Object({ ...PaginationQuery, prodi: t.Optional(t.String({ minLength: 1 })), semester: t.Optional(t.Numeric({ minimum: 1 })) }), response: { 200: PagedEnvelope(MataKuliah) } },
        async ({ query, user, activeRole }) => {
          const result = await academicService.listMataKuliah(toCtx(user, activeRole), {
            prodi: query.prodi,
            semester: query.semester,
            ...pageParams(query),
          })
          return { data: result.data, meta: result.meta }
        },
      ),
  )

  // --- A05: baca tugas — Mahasiswa, Dosen, Admin Jurusan, Super Admin.
  // (Matriks §3: pengelola/pengurus/panitia TIDAK punya R pada tugas.)
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!activeRole || !(MHS_DOSEN_ADMIN_SA as readonly Role[]).includes(activeRole)) {
          return status(403, {
            error: { code: 'FORBIDDEN', message: 'Tidak punya izin' },
            request_id: requestIdOf(request),
          })
        }
      })
      // A05 — GET /tugas (UC-10). Terurut deadline; `mendesak` = deadline < 48 jam
      // dan belum selesai (dihitung service). `status` mencakup 'terlambat'
      // yang dihitung sistem — bukan status yang dipilih manual.
      .get(
        '/tugas',
        { detail: det('A05 — Daftar tugas (terurut deadline)'), query: t.Object({ ...PaginationQuery, kelas_id: t.Optional(t.String({ minLength: 1 })), status: t.Optional(t.Union([t.Literal('belum'), t.Literal('selesai'), t.Literal('terlambat')])), mendesak: t.Optional(t.Union([t.Literal('true'), t.Literal('false')])), sort: t.Optional(t.Union([t.Literal('deadline'), t.Literal('-deadline'), t.Literal('created_at')])) }), response: { 200: PagedEnvelope(Tugas) } },
        async ({ query, user, activeRole }) => {
          const result = await academicService.listTugas(toCtx(user, activeRole), {
            kelas_id: query.kelas_id,
            status: query.status,
            mendesak: query.mendesak === undefined ? undefined : query.mendesak === 'true',
            sort: query.sort ?? 'deadline',
            ...pageParams(query),
          })
          return { data: result.data, meta: result.meta }
        },
      ),
  )

  // --- A06 + A07: tulis tugas — Dosen (+ Super Admin demo) saja.
  // Kepemilikan (tugas yang dibuatnya; kelas/matkul yang ia ampu) dicek service.
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!activeRole || !(DOSEN_SA as readonly Role[]).includes(activeRole)) {
          return status(403, {
            error: { code: 'FORBIDDEN', message: 'Tidak punya izin' },
            request_id: requestIdOf(request),
          })
        }
      })
      // A06 — POST /tugas (UC-11). Service: buat baris tugas_status=belum
      // untuk tiap mahasiswa sasaran + notifikasi tugas baru.
      .post(
        '/tugas',
        { detail: det('A06 — Buat tugas'), body: TugasCreateBody, response: { 429: ErrorResponse,  201: DataEnvelope(TugasDibuat) } },
        async ({ body, user, activeRole, status, set, request }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'tugas')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pembuatan tugas, coba lagi sebentar.'))
          }
          const created = await academicService.createTugas(toCtx(user, activeRole), body)
          return status(201, { data: created })
        },
      )
      // A07 — PATCH /tugas/{id} (UC-11). Hanya sebelum deadline; perubahan
      // deadline memicu notifikasi ulang (service).
      .patch(
        '/tugas/:id',
        { detail: det('A07 — Ubah tugas'), params: IdParam, body: TugasUpdateBody, response: { 429: ErrorResponse,  200: DataEnvelope(TugasDiubah) } },
        async ({ params, body, user, activeRole, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'tugas-ubah')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak perubahan tugas, coba lagi sebentar.'))
          }
          const updated = await academicService.updateTugas(
            toCtx(user, activeRole),
            params.id,
            body,
          )
          return { data: updated }
        },
      ),
  )

  // --- A08: tandai tugas selesai — Mahasiswa pemilik baris (+ Super Admin demo).
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!activeRole || !(MHS_SA as readonly Role[]).includes(activeRole)) {
          return status(403, {
            error: { code: 'FORBIDDEN', message: 'Tidak punya izin' },
            request_id: requestIdOf(request),
          })
        }
      })
      // A08 — PATCH /tugas/{id}/status (UC-12). Body hanya { status: 'selesai' }.
      // Service: baris tugas_status harus milik mahasiswa itu; selesai -> selesai
      // lagi = idempotent/no-op atau 422 INVALID_TRANSITION (keputusan service,
      // konsisten dengan fondasi §1.3.2: selesai tidak kembali ke belum).
      .patch(
        '/tugas/:id/status',
        { detail: det('A08 — Tandai tugas selesai'), params: IdParam, body: TugasStatusBody, response: { 429: ErrorResponse,  200: DataEnvelope(TugasStatus) } },
        async ({ params, body, user, activeRole, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'tugas-status')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak perubahan status tugas, coba lagi sebentar.'))
          }
          const updated = await academicService.setTugasStatus(
            toCtx(user, activeRole),
            params.id,
            body,
          )
          return { data: updated }
        },
      ),
  )

  // --- A10: buat pengumuman — semua peran KECUALI mahasiswa (UC-13).
  // Sasaran harus dalam lingkup pembuat (dosen->kelas yang diampu,
  // pengelola->fasilitas, pengurus->orgnya, panitia->eventnya) — dicek service.
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (
          !activeRole ||
          !(PENGUMUMAN_CREATE_ROLES as readonly Role[]).includes(activeRole)
        ) {
          return status(403, {
            error: { code: 'FORBIDDEN', message: 'Tidak punya izin' },
            request_id: requestIdOf(request),
          })
        }
      })
      .post(
        '/pengumuman',
        { detail: det('A10 — Buat pengumuman'), body: PengumumanCreateBody, response: { 429: ErrorResponse,  201: DataEnvelope(PengumumanDibuat) } },
        async ({ body, user, activeRole, status, set, request }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'pengumuman')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pengumuman, coba lagi sebentar.'))
          }
          const created = await academicService.createPengumuman(
            toCtx(user, activeRole),
            { ...body, prioritas: body.prioritas ?? 'biasa' },
          )
          return status(201, { data: created })
        },
      ),
  )
    .as('plugin')
}

export const academicRoutes = buildAcademicRoutes('/api/v1/academic', 'academic-routes', true)
  // Lookup kelas untuk picker (walkthrough 28 Nov 2026, D3/D6) — HANYA di
  // prefix ini, dengan detail TANPA hide: terdokumentasi sebagai
  // GET /api/v1/academic/kelas. Semua peran login; read-only.
  // Guard `role:` (macro core/auth.ts): beforeHandle-nya ditandai
  // __rbacGuard sehingga audit default-deny core/rbac.test.ts mengenalinya
  // — route baru tanpa guard yang dikenali auditor akan menggagalkan test
  // itu. Semua peran boleh baca daftar kelas; scope jadwal tetap di service.
  .get(
    '/kelas',
    {
      role: ALL_ROLES,
      detail: { tags: ['Akademik'], summary: 'Daftar kelas (lookup picker: id, kode, nama)' },
      query: t.Object({ ...PaginationQuery }),
      response: { 200: PagedEnvelope(KelasLookup) },
    },
    async ({ query, user, activeRole }) => {
      const result = await academicService.listKelas(toCtx(user, activeRole), pageParams(query))
      return { data: result.data, meta: result.meta }
    },
  )
export const academicCanonicalRoutes = buildAcademicRoutes('/api/v1', 'academic-routes-kanonik')
