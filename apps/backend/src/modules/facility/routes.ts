// SuperPNJ — Modul B Fasilitas — ROUTES ONLY (UC-15–UC-21, B01–B12).
// Kontrak: openapi-integrasi.md §2.3 (B01–B12) + §1.4 (format error) + §1.5
// (pagination); fondasi-sistem.md §1.3.3 (transisi peminjaman);
// panduan-implementasi-teknis.md §3.2 (urutan + keputusan tersulit B).
//
// BATAS FILE INI (routes + validasi + RBAC saja):
// - TIDAK ADA query SQL / Drizzle di sini (L1) — semua logika bisnis,
//   cek bentrok, scope, audit_log + notifikasi ada di service.ts (agen lain).
// - TIDAK ADA penulisan langsung ke audit_log / notifikasi (L4).
// - TIDAK ADA upload file di sini: tidak satu pun endpoint B01–B12 menerima
//   file. Foto fasilitas hanya dibaca lewat field `foto_url` (B01/B02,
//   disajikan via streaming backend §2h panduan). Bila butuh endpoint
//   upload foto (POST/PATCH /fasilitas), itu endpoint BARU di luar kontrak
//   B01–B12 — jangan diselipkan diam-diam; pakai core/upload.ts
//   (uploadToMinio + sniff magic bytes) saat endpoint itu diputuskan.
//
// SERVICE YANG DIASUMSIKAN (service.ts milik agen lain — BELUM ADA saat
// file ini ditulis; import './service' akan gagal typecheck sampai
// service.ts dibuat). service.ts WAJIB mengekspor:
//   export const facilityService: FacilityService
// dengan interface persis seperti di bawah (tipe-tipe DTO juga di bawah).
// Kontrak perilaku per method (yang TIDAK bisa dibaca dari signature):
// - Single-getter (getFacility/getPeminjaman/getAvailability/listRiwayat)
//   mengembalikan `null` bila baris tidak ada ATAU di luar lingkup peran
//   pemanggil — route mengubahnya menjadi 404 (IDOR → 404, bukan 403,
//   panduan §2d butir 3).
// - listPeminjaman: peran mahasiswa → paksa filter peminjam_id = mahasiswa
//   pemanggil (abaikan query peminjam_id); pengelola → hanya fasilitas
//   kelolaannya; admin_jurusan → jurusannya (scopeWhere, panduan §2d).
// - createPeminjaman: resolve users.id → mahasiswa.id sendiri (body TIDAK
//   membawa peminjam_id — OpenAPI PeminjamanCreate tidak punya field itu).
//   Tolak (AppError): fasilitas tidak ada → 404; fasilitas berstatus
//   bukan `tersedia` → 400 VALIDATION_ERROR; jumlah_orang > kapasitas →
//   400 VALIDATION_ERROR; tanggal/jam lampau → 400 VALIDATION_ERROR;
//   bentrok → 409 CONFLICT_DETECTED + `alternatives[]` (baris TIDAK
//   disimpan); Idempotency-Key yang sama → kembalikan hasil pertama
//   (24 jam), bukan baris kedua.
// - decidePeminjaman: hanya dari status `menunggu`, kalau bukan →
//   422 INVALID_TRANSITION; `disetujui` mengulang cek bentrok DALAM
//   transaksi yang sama → bentrok = 409 CONFLICT_DETECTED dan status
//   tetap `menunggu`; `ditolak` wajib catatan_pengelola (DB CHECK juga
//   menegakkannya); tulis audit_log + notifikasi ke peminjam.
// - handoverPeminjaman: hanya `disetujui` → `dipakai`, selain itu 422.
// - returnPeminjaman: hanya `dipakai` → `selesai`, selain itu 422;
//   bila kondisi menunjukkan kerusakan, service yang memutuskan tindak
//   lanjut (jadwal_maintenance / fasilitas `maintenance` + notifikasi —
//   panduan §3.2 keputusan 3; route TIDAK menambah field body di luar
//   OpenAPI untuk ini).
// - cancelPeminjaman: hanya `menunggu`/`disetujui` → `batal` dan hanya
//   oleh peminjam (service cek ownership); selain itu 422 (atau null→404
//   bila bukan miliknya — pilih 404 agar tidak membocorkan keberadaan).
// - createMaintenance: slot aktif langsung memblokir kalender + cek
//   bentrok (§1.3.1 fondasi); bila bentrok dengan jadwal kuliah aktif,
//   service memberi peringatan keras (409 CONFLICT_DETECTED) — JANGAN
//   menimpa diam-diam (UC-19).
// - Semua method yang mengubah status melempar AppError dari errors.ts;
//   kode OpenAPI yang BELUM ADA di errors.ts (VALIDATION_ERROR,
//   INVALID_TRANSITION, DUPLICATE) dilempar service sebagai
//   `new AppError(status, '<KODE>' as ErrorCode, message)` sampai Core
//   menambahkannya — lihat "PENYIMPANGAN / GAP" di bawah.
//
// PENYIMPANGAN / GAP (dicatat, bukan disembunyikan):
// 1. PREFIX: instruksi tugas menyebut plugin prefix '/api/v1/facility'.
//    Itu DITOLAK karena melanggar kontrak OpenAPI: path kanonik adalah
//    /api/v1/fasilitas dan /api/v1/peminjaman — dengan prefix itu URL
//    menjadi /api/v1/facility/fasilitas (404 di semua klien). Plugin di
//    index.ts memakai prefix '/api/v1' (terverifikasi: prefix induk
//    berlaku ke routes dari .use()).
// 2. `response:` schema TypeBox ADA (Tugas F2, 26 Nov 2026 —
//    lib/response-schemas.ts, disalin dari DTO di file ini + service).
//    Service WAJIB mengembalikan DTO JSON polos (created_at string ISO,
//    bukan Date) — kecuali baris audit_log mentah (t.Date di skema).
// 3. Validasi TypeBox yang gagal dijawab Elysia dengan 400 VALIDATION_ERROR
//    (onError global app.ts; OpenAPI §1.4 — diluruskan rekonsiliasi
//    25 Nov 2026, sebelumnya 422). Pemetaan itu milik Core (app.ts), bukan
//    file ini. Validasi SEMANTIK di file ini (urutan jam, catatan wajib saat
//    tolak) sengaja melempar AppError 400 agar sesuai
//    OpenAPI.
// 4. Global onError (app.ts) mengembalikan
//    { error: { code, message, details? }, request_id } — `details[]` dan
//    `alternatives[]` (OpenAPI §1.4, wajib untuk 409 CONFLICT_DETECTED)
//    dipertahankan dari AppError yang dilempar service (rekonsiliasi
//    25 Nov 2026 — sebelumnya dibuang). Service tetap melampirkan
//    details/alternatives pada AppError
//    yang dilemparnya (Object.assign(new AppError(409, 'CONFLICT_DETECTED',
//    msg), { details, alternatives })) supaya mengalir ke frontend lewat
//    onError global (sudah diperbaiki rekonsiliasi 25 Nov 2026).
// 5. B03: OpenAPI §3 hanya mensyaratkan `tanggal`; tabel §2.3 menulis
//    `?tanggal=&dari=&sampai=`. Route menerima ketiganya; default
//    dari=07:00, sampai=21:00 (jam operasional tidak tertulis di dokumen
//    mana pun — ASUMSI, mohon konfirmasi Lead).
// 6. Peran super_admin diikutkan pada B04/B06/B07/B08/B09/B10/B11/B12
//    (UC-07 + PERMS['room.approve'] di core/auth.ts sudah memuatnya).
//    B05 tetap mahasiswa SAJA (peminjam di MVP selalu mahasiswa,
//    fondasi K-10; PERMS['room.book'] yang memuat dosen/pengurus_ormawa
//    TIDAK dipakai di sini karena melanggar OpenAPI B05).
// 7. `per_page` > 100 DIPOTONG ke 100, bukan error (OpenAPI §1.5).

import { Elysia, t } from 'elysia'
import { auth, type Role } from '../../core/auth'
import { AppError, notFound, type ErrorCode } from '../../errors'
import { facilityService } from './service'
import {
  Availability,
  DataEnvelope,
  ErrorResponse,
  Fasilitas,
  Maintenance,
  PagedEnvelope,
  Peminjaman,
} from '../../lib/response-schemas'
import { forbiddenResponse, rateLimitedResponseBody } from '../../lib/error-responses'
import { takeWriteSlot } from '../../lib/write-throttle'
import { idempotencyGet } from '../../core/idempotency'

// ---------------------------------------------------------------------------
// DTO + kontrak service (diasumsikan — mirror OpenAPI §3 components)
// ---------------------------------------------------------------------------

export type FasilitasJenis = 'lab' | 'ruang_kelas' | 'aula' | 'perangkat'
export type FasilitasStatus = 'tersedia' | 'maintenance' | 'nonaktif'
export type PeminjamanStatus = 'menunggu' | 'disetujui' | 'ditolak' | 'dipakai' | 'selesai' | 'batal'

export interface FasilitasDTO {
  id: string
  kode: string
  nama: string
  jenis: FasilitasJenis
  gedung: string | null
  kapasitas: number
  deskripsi: string | null
  foto_url: string | null
  status: FasilitasStatus
}

export interface PeminjamanDTO {
  id: string
  fasilitas_id: string
  fasilitas_nama: string | null
  peminjam_id: string
  /** Nama peminjam (users.nama via mahasiswa) — NULL bila tidak ter-resolve.
   *  Walkthrough 28 Nov 2026 #1: field ini tidak pernah dikirim backend,
   *  jadi detail/riwayat/antrean/dashboard selalu 'Nama tidak tersedia'. */
  peminjam_nama: string | null
  tanggal: string // YYYY-MM-DD
  jam_mulai: string // HH:mm
  jam_selesai: string // HH:mm
  keperluan: string
  jumlah_orang: number
  status: PeminjamanStatus
  disetujui_oleh: string | null
  /** Nama approver (users.nama via disetujui_oleh) — NULL bila belum
   *  diputuskan / approver tidak ketemu. Frontend menampilkan field ini,
   *  BUKAN `disetujui_oleh` (UUID mentah) — verifikasi ulang walkthrough
   *  28 Nov 2026: "Disetujui oleh 44444444-…". `disetujui_oleh` tetap ada
   *  di kontrak (audit/kompatibilitas), hanya tidak ditampilkan. */
  disetujui_oleh_nama: string | null
  catatan_pengelola: string | null
  kondisi_kembali: string | null
  created_at: string // ISO 8601 UTC
  /** Riwayat status (B06, aditif) — nilai status ENUM kanonik supaya label
   *  frontend mengenalinya (walkthrough #2: tanpa field ini frontend
   *  memakai status mentah 'Diajukan' -> 'Status tidak diketahui'). Hanya
   *  diisi pada respons peminjaman TUNGGAL (detail + mutasi); daftar (B04/
   *  B12) tidak membawanya (N query audit per baris). */
  riwayat?: RiwayatPeminjamanEntry[]
}

/** Satu entri riwayat status peminjaman (B06). `at` ISO 8601 UTC. */
export interface RiwayatPeminjamanEntry {
  status: PeminjamanStatus
  at: string
  oleh?: string | null
  catatan?: string | null
}

export interface AvailabilitySlot {
  jam_mulai: string
  jam_selesai: string
  status: 'kosong' | 'terisi'
  penyebab: string | null // label penabrak, mis. "Kuliah Pemrograman Web"
}

export interface AvailabilityDTO {
  fasilitas_id: string
  tanggal: string
  slot: AvailabilitySlot[]
}

export interface MaintenanceDTO {
  id: string
  fasilitas_id: string
  tanggal: string
  jam_mulai: string
  jam_selesai: string
  alasan: string
  status: 'aktif' | 'batal'
  dibuat_oleh: string
  created_at: string
}

/** Konteks auth minimal yang diteruskan ke service (service yang resolve scope). */
export interface ServiceAuth {
  userId: string
  activeRole: Role
}

export interface FacilityService {
  listFacilities(
    auth: ServiceAuth,
    query: { jenis?: FasilitasJenis; gedung?: string; status?: FasilitasStatus; page: number; perPage: number },
  ): Promise<{ items: FasilitasDTO[]; total: number }>
  getFacility(auth: ServiceAuth, id: string): Promise<FasilitasDTO | null>
  getAvailability(
    auth: ServiceAuth,
    id: string,
    query: { tanggal: string; dari: string; sampai: string },
  ): Promise<AvailabilityDTO | null>
  listPeminjaman(
    auth: ServiceAuth,
    query: { status?: PeminjamanStatus; fasilitas_id?: string; tanggal?: string; peminjam_id?: string; page: number; perPage: number },
  ): Promise<{ items: PeminjamanDTO[]; total: number }>
  getPeminjaman(auth: ServiceAuth, id: string): Promise<PeminjamanDTO | null>
  createPeminjaman(
    auth: ServiceAuth,
    input: { fasilitas_id: string; tanggal: string; jam_mulai: string; jam_selesai: string; keperluan: string; jumlah_orang: number; idempotencyKey?: string },
  ): Promise<PeminjamanDTO>
  decidePeminjaman(
    auth: ServiceAuth,
    id: string,
    input: { keputusan: 'disetujui' | 'ditolak'; catatan_pengelola?: string },
  ): Promise<PeminjamanDTO | null>
  handoverPeminjaman(auth: ServiceAuth, id: string): Promise<PeminjamanDTO | null>
  returnPeminjaman(auth: ServiceAuth, id: string, input: { kondisi_kembali: string }): Promise<PeminjamanDTO | null>
  cancelPeminjaman(auth: ServiceAuth, id: string, input: { alasan_pembatalan?: string }): Promise<PeminjamanDTO | null>
  createMaintenance(
    auth: ServiceAuth,
    fasilitasId: string,
    input: { tanggal: string; jam_mulai: string; jam_selesai: string; alasan: string },
  ): Promise<MaintenanceDTO | null>
  // B13 (putaran 12, SEDANG-3): pulihkan fasilitas dari 'maintenance' ke
  // 'tersedia' — satu-satunya transisi yang diizinkan (service menolak yang
  // lain dengan 400). Dipakai setelah perbaikan selesai (returnPeminjaman
  // rusak mengunci fasilitas ke 'maintenance' tanpa jalur pulih).
  setFasilitasStatus(
    auth: ServiceAuth,
    fasilitasId: string,
    status: 'tersedia',
  ): Promise<FasilitasDTO | null>
  listRiwayat(
    auth: ServiceAuth,
    fasilitasId: string,
    query: { status?: PeminjamanStatus; page: number; perPage: number },
  ): Promise<{ items: PeminjamanDTO[]; total: number } | null>
}

// ---------------------------------------------------------------------------
// TypeBox — body / params / query / headers per endpoint (OpenAPI §2.3, §3)
// ---------------------------------------------------------------------------

const Uuid = t.String({ format: 'uuid' })
const DateString = t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })
const TimeString = t.String({ pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' })

const IdParam = t.Object({ id: Uuid })

const FasilitasJenisEnum = t.Union([
  t.Literal('lab'),
  t.Literal('ruang_kelas'),
  t.Literal('aula'),
  t.Literal('perangkat'),
])
const FasilitasStatusEnum = t.Union([t.Literal('tersedia'), t.Literal('maintenance'), t.Literal('nonaktif')])
const PeminjamanStatusEnum = t.Union([
  t.Literal('menunggu'),
  t.Literal('disetujui'),
  t.Literal('ditolak'),
  t.Literal('dipakai'),
  t.Literal('selesai'),
  t.Literal('batal'),
])

const PeminjamanCreateBody = t.Object({
  fasilitas_id: Uuid,
  tanggal: DateString,
  jam_mulai: TimeString,
  jam_selesai: TimeString,
  keperluan: t.String({ minLength: 1, maxLength: 2000 }),
  jumlah_orang: t.Integer({ minimum: 1 }),
})

const KeputusanBody = t.Object({
  keputusan: t.Union([t.Literal('disetujui'), t.Literal('ditolak')]),
  catatan_pengelola: t.Optional(t.String({ minLength: 1, maxLength: 2000 })),
})

const KembalikanBody = t.Object({
  kondisi_kembali: t.String({ minLength: 1, maxLength: 2000 }),
})

const BatalBody = t.Optional(
  t.Object({ alasan_pembatalan: t.Optional(t.String({ minLength: 1, maxLength: 1000 })) }),
)

const MaintenanceBody = t.Object({
  tanggal: DateString,
  jam_mulai: TimeString,
  jam_selesai: TimeString,
  alasan: t.String({ minLength: 1, maxLength: 2000 }),
})

/** B13 — pulihkan status fasilitas (putaran 12, SEDANG-3; dipersempit
 * putaran 13, item 9): body HANYA menerima 'tersedia' — satu-satunya
 * transisi yang diizinkan endpoint ini ('maintenance' -> 'tersedia').
 * Nilai lain ('maintenance'/'nonaktif') ditolak skema dengan 422;
 * 'tersedia' ke fasilitas yang bukan 'maintenance' tetap 400 dari service. */
const FasilitasStatusBody = t.Object({
  status: t.Literal('tersedia'),
})

const NullableString = t.Union([t.String(), t.Null()])

/**
 * Skema respons Peminjaman (aditif, walkthrough 28 Nov 2026 #1/#2).
 * Elysia `normalize` (default `exactMirror`) MEMBUANG properti respons yang
 * tidak ada di skema — `peminjam_nama`/`riwayat` dari service TIDAK akan
 * sampai ke klien bila skema di bawah tetap memakai `Peminjaman` dari
 * lib/response-schemas.ts. Karena lib/ di luar area modul ini, skema
 * perluasan didefinisikan DI SINI (spread properti kanonik + field baru);
 * lib/response-schemas.ts TIDAK diubah. Bila lib kelak menambah field ini,
 * hapus duplikasi ini dan pakai lagi `Peminjaman` langsung.
 */
const PeminjamanOut = t.Object({
  ...Peminjaman.properties,
  // Opsional (bukan wajib): badan replay Idempotency-Key yang tersimpan
  // SEBELUM perbaikan ini tidak punya field ini — respons replay lama
  // harus tetap lolos validasi selama TTL 24 jam-nya.
  peminjam_nama: t.Optional(NullableString),
  // Nama approver (verifikasi ulang walkthrough 28 Nov 2026 #13):
  // `disetujui_oleh` mentah adalah users.id — tanpa field ini Elysia
  // `normalize` membuangnya dan frontend jatuh menampilkan UUID.
  disetujui_oleh_nama: t.Optional(NullableString),
  riwayat: t.Optional(
    t.Array(
      t.Object({
        status: PeminjamanStatusEnum,
        at: t.String(),
        oleh: t.Optional(NullableString),
        catatan: t.Optional(NullableString),
      }),
    ),
  ),
})

// ---------------------------------------------------------------------------
// Helper — pagination, error OpenAPI §1.4, validasi lintas-field
// ---------------------------------------------------------------------------

function pagination(query: { page?: number; per_page?: number }): { page: number; perPage: number } {
  const page = Math.max(1, query.page ?? 1)
  // OpenAPI §1.5: per_page > 100 dipotong jadi 100, bukan error.
  const perPage = Math.min(Math.max(1, query.per_page ?? 20), 100)
  return { page, perPage }
}

function pageMeta(page: number, perPage: number, total: number) {
  return { page, per_page: perPage, total, total_pages: Math.max(1, Math.ceil(total / perPage)) }
}

type ErrorDetail = { field: string; issue: string }

/**
 * AppError + details menempel di instance (lihat GAP 4 di atas:
 * onError global Core saat ini membuang `details` — dilampirkan tetap supaya
 * mengalir begitu onError diperbaiki).
 */
function validationError(message: string, details?: ErrorDetail[]): AppError {
  return Object.assign(new AppError(400, 'VALIDATION_ERROR' as ErrorCode, message), details ? { details } : {})
}

/** jam_selesai > jam_mulai — perbandingan string aman karena HH:mm zero-padded. */
function assertJamOrder(jamMulai: string, jamSelesai: string): void {
  if (jamSelesai <= jamMulai) {
    throw validationError('jam_selesai harus lebih besar dari jam_mulai', [
      { field: 'jam_selesai', issue: 'harus lebih besar dari jam_mulai' },
    ])
  }
}

// ---------------------------------------------------------------------------
// Guard peran — satu .guard({ schema: 'merge' }) per kelompok peran.
// Auth (derive user + activeRole dari cookie __Host-sid) dipasang SEKALI di
// atas via .use(auth); onBeforeHandle di tiap guard menolak peran yang
// tidak berhak dengan 403. Default-deny: route tanpa guard tidak ada.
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
/** B04/B06 — baca peminjaman (matriks §3 `reservation.read` = semua peran).
 * Scope ditegakkan service: mahasiswa/ormawa/panitia HANYA miliknya,
 * dosen/admin/pengelola/super melihat semua (jurusan/fasilitas tidak bisa
 * dipersempit — skema tanpa pemetaan, lihat service.ts).
 * RBAC FIX 28 Nov 2026: sebelumnya hanya mahasiswa + pengelola + admin +
 * super; dosen/ormawa/panitia 403. */
const PEMINJAMAN_READERS: readonly Role[] = ALL_ROLES
/** B07/B08/B09/B11 — hanya pengelola fasilitasnya (+ super_admin, UC-07). */
const PENGELOLA: readonly Role[] = ['pengelola_fasilitas', 'super_admin']
/** B10 — peminjam (+ super_admin demo, fondasi §1.3.3). */
const PEMINJAM: readonly Role[] = ['mahasiswa', 'super_admin']
/** B12 — pengelola fasilitasnya + admin jurusan (+ super_admin). */
const RIWAYAT_READERS: readonly Role[] = ['pengelola_fasilitas', 'admin_jurusan', 'super_admin']

export const facilityRoutes = new Elysia({ name: 'facility-routes' })
  .use(auth)

  // --- B01/B02/B03 — semua peran login (UC-15) ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!ALL_ROLES.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Peran Anda tidak boleh membuka katalog fasilitas'))
        }
      })
      // B01 — GET /api/v1/fasilitas?jenis=&gedung=&status=&page=&per_page=
      .get(
        '/fasilitas',
        {
          detail: { tags: ['Fasilitas'], summary: 'B01 — Katalog fasilitas' },
          query: t.Object({
            jenis: t.Optional(FasilitasJenisEnum),
            gedung: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
            status: t.Optional(FasilitasStatusEnum),
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(Fasilitas) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await facilityService.listFacilities(
            { userId: user.id, activeRole },
            { jenis: query.jenis, gedung: query.gedung, status: query.status, page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        })
      // B02 — GET /api/v1/fasilitas/{id}
      .get(
        '/fasilitas/:id',
        {
          detail: { tags: ['Fasilitas'], summary: 'B02 — Detail satu fasilitas' },
          params: IdParam,
          response: { 200: DataEnvelope(Fasilitas) },
        },
        async ({ user, activeRole, params }) => {
          const fasilitas = await facilityService.getFacility({ userId: user.id, activeRole }, params.id)
          if (!fasilitas) throw notFound('Fasilitas')
          return { data: fasilitas }
        })
      // B03 — GET /api/v1/fasilitas/{id}/availability?tanggal=&dari=&sampai=
      .get(
        '/fasilitas/:id/availability',
        {
          detail: { tags: ['Fasilitas'], summary: 'B03 — Kalender ketersediaan per jam' },
          params: IdParam,
          query: t.Object({
            tanggal: DateString,
            dari: t.Optional(TimeString),
            sampai: t.Optional(TimeString),
          }),
          response: { 200: DataEnvelope(Availability) },
        },
        async ({ user, activeRole, params, query }) => {
          const dari = query.dari ?? '07:00'
          const sampai = query.sampai ?? '21:00'
          assertJamOrder(dari, sampai)
          const availability = await facilityService.getAvailability(
            { userId: user.id, activeRole },
            params.id,
            { tanggal: query.tanggal, dari, sampai },
          )
          if (!availability) throw notFound('Fasilitas')
          return { data: availability }
        }),
  )

  // --- B04/B06 — mahasiswa (miliknya), pengelola (fasilitasnya), admin jurusan (UC-21) ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!PEMINJAMAN_READERS.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Peran Anda tidak boleh melihat daftar peminjaman'))
        }
      })
      // B04 — GET /api/v1/peminjaman?status=&fasilitas_id=&tanggal=&peminjam_id=&page=&per_page=
      .get(
        '/peminjaman',
        {
          detail: { tags: ['Fasilitas'], summary: 'B04 — Daftar peminjaman (ter-scope peran)' },
          query: t.Object({
            status: t.Optional(PeminjamanStatusEnum),
            fasilitas_id: t.Optional(Uuid),
            tanggal: t.Optional(DateString),
            peminjam_id: t.Optional(Uuid),
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(PeminjamanOut) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await facilityService.listPeminjaman(
            { userId: user.id, activeRole },
            {
              status: query.status,
              fasilitas_id: query.fasilitas_id,
              tanggal: query.tanggal,
              peminjam_id: query.peminjam_id,
              page,
              perPage,
            },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        })
      // B06 — GET /api/v1/peminjaman/{id}
      .get(
        '/peminjaman/:id',
        {
          detail: { tags: ['Fasilitas'], summary: 'B06 — Detail peminjaman + riwayat status' },
          params: IdParam,
          response: { 200: DataEnvelope(PeminjamanOut) },
        },
        async ({ user, activeRole, params }) => {
          const peminjaman = await facilityService.getPeminjaman({ userId: user.id, activeRole }, params.id)
          if (!peminjaman) throw notFound('Peminjaman')
          return { data: peminjaman }
        }),
  )

  // --- B05 — ajukan peminjaman, mahasiswa SAJA (UC-16). Idempotency-Key dianjurkan. ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (activeRole !== 'mahasiswa') {
          return status(403, forbiddenResponse(request, 'Hanya mahasiswa yang boleh mengajukan peminjaman'))
        }
      })
      .post(
        '/peminjaman',
        {
          detail: { tags: ['Fasilitas'], summary: 'B05 — Ajukan peminjaman (gerbang bentrok)' },
          headers: t.Object({ 'idempotency-key': t.Optional(t.String({ format: 'uuid' })) }),
          body: PeminjamanCreateBody,
          response: { 201: DataEnvelope(PeminjamanOut), 429: ErrorResponse },
        },
        async ({ user, activeRole, body, headers, set, request, status }) => {
          // RENDAH-9 (putaran 12): replay Idempotency-Key dicek SEBELUM
          // throttle — replay sah mengembalikan hasil cache tanpa memakan
          // slot tulis. Tanpa ini, 101 replay key sama menghabiskan kuota
          // lalu 429 padahal tidak ada tulis baru.
          const idemKey = headers['idempotency-key'] ?? undefined
          if (idemKey) {
            const hit = await idempotencyGet('peminjaman', user.id, 'create', idemKey)
            if (hit) {
              set.status = 201
              return { data: hit.body }
            }
          }
          // Throttle tulis per-user (putaran 11, SEDANG-1): maks 100
          // peminjaman/menit/user — selebihnya 429, user lain tidak terdampak.
          const throttle = takeWriteSlot(user.id, 'peminjaman')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pengajuan peminjaman, coba lagi sebentar.'))
          }
          assertJamOrder(body.jam_mulai, body.jam_selesai)
          const created = await facilityService.createPeminjaman(
            { userId: user.id, activeRole },
            {
              fasilitas_id: body.fasilitas_id,
              tanggal: body.tanggal,
              jam_mulai: body.jam_mulai,
              jam_selesai: body.jam_selesai,
              keperluan: body.keperluan,
              jumlah_orang: body.jumlah_orang,
              idempotencyKey: headers['idempotency-key'] ?? undefined,
            },
          )
          set.status = 201
          return { data: created }
        }),
  )

  // --- B07/B08/B09/B11 — pengelola fasilitasnya (UC-18, UC-20, UC-19) ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!PENGELOLA.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya Pengelola Fasilitas yang boleh memproses peminjaman ini'))
        }
      })
      // B07 — PATCH /api/v1/peminjaman/{id}/keputusan
      .patch(
        '/peminjaman/:id/keputusan',
        {
          detail: { tags: ['Fasilitas'], summary: 'B07 — Pengelola setujui / tolak peminjaman' },
          params: IdParam,
          body: KeputusanBody,
          response: { 429: ErrorResponse,  200: DataEnvelope(PeminjamanOut) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'peminjaman-keputusan')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak keputusan peminjaman, coba lagi sebentar.'))
          }
          if (body.keputusan === 'ditolak' && !body.catatan_pengelola?.trim()) {
            throw validationError('catatan_pengelola wajib diisi bila keputusan ditolak', [
              { field: 'catatan_pengelola', issue: 'wajib diisi bila keputusan ditolak' },
            ])
          }
          const updated = await facilityService.decidePeminjaman(
            { userId: user.id, activeRole },
            params.id,
            { keputusan: body.keputusan, catatan_pengelola: body.catatan_pengelola },
          )
          if (!updated) throw notFound('Peminjaman')
          return { data: updated }
        })
      // B08 — PATCH /api/v1/peminjaman/{id}/serah-terima (disetujui → dipakai)
      .patch(
        '/peminjaman/:id/serah-terima',
        {
          detail: { tags: ['Fasilitas'], summary: 'B08 — Serah terima (disetujui → dipakai)' },
          params: IdParam,
          response: { 429: ErrorResponse,  200: DataEnvelope(PeminjamanOut) },
        },
        async ({ user, activeRole, params, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'peminjaman-serah-terima')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak serah terima, coba lagi sebentar.'))
          }
          const updated = await facilityService.handoverPeminjaman({ userId: user.id, activeRole }, params.id)
          if (!updated) throw notFound('Peminjaman')
          return { data: updated }
        })
      // B09 — PATCH /api/v1/peminjaman/{id}/kembalikan (dipakai → selesai)
      .patch(
        '/peminjaman/:id/kembalikan',
        {
          detail: { tags: ['Fasilitas'], summary: 'B09 — Pengembalian + kondisi alat (dipakai → selesai)' },
          params: IdParam,
          body: KembalikanBody,
          response: { 429: ErrorResponse,  200: DataEnvelope(PeminjamanOut) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'peminjaman-kembalikan')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pengembalian, coba lagi sebentar.'))
          }
          const updated = await facilityService.returnPeminjaman(
            { userId: user.id, activeRole },
            params.id,
            { kondisi_kembali: body.kondisi_kembali },
          )
          if (!updated) throw notFound('Peminjaman')
          return { data: updated }
        })
      // B11 — POST /api/v1/fasilitas/{id}/maintenance
      .post(
        '/fasilitas/:id/maintenance',
        {
          detail: { tags: ['Fasilitas'], summary: 'B11 — Buat slot jadwal maintenance' },
          params: IdParam,
          body: MaintenanceBody,
          response: { 429: ErrorResponse,  201: DataEnvelope(Maintenance) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'maintenance')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pembuatan maintenance, coba lagi sebentar.'))
          }
          assertJamOrder(body.jam_mulai, body.jam_selesai)
          const created = await facilityService.createMaintenance(
            { userId: user.id, activeRole },
            params.id,
            { tanggal: body.tanggal, jam_mulai: body.jam_mulai, jam_selesai: body.jam_selesai, alasan: body.alasan },
          )
          if (!created) throw notFound('Fasilitas')
          set.status = 201
          return { data: created }
        })
      // B13 — PATCH /api/v1/fasilitas/{id}/status (putaran 12, SEDANG-3):
      // pulihkan fasilitas 'maintenance' -> 'tersedia' setelah perbaikan.
      // Hanya pengelola_fasilitas + super_admin (guard grup ini). Transisi
      // lain -> 400 dari service. TIDAK mengubah perilaku returnPeminjaman
      // (tetap mengunci ke 'maintenance' + membuat baris maintenance).
      .patch(
        '/fasilitas/:id/status',
        {
          detail: {
            tags: ['Fasilitas'],
            summary: 'B13 — Pulihkan status fasilitas maintenance ke tersedia',
            description:
              'Hanya transisi maintenance -> tersedia yang diizinkan. Fasilitas tersedia/nonaktif -> 400. Throttle tulis per-user (putaran 12): maks 100/menit/user — selebihnya 429.',
          },
          params: IdParam,
          body: FasilitasStatusBody,
          response: { 200: DataEnvelope(Fasilitas), 400: ErrorResponse, 404: ErrorResponse, 429: ErrorResponse },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'fasilitas-status')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak perubahan status fasilitas, coba lagi sebentar.'))
          }
          const updated = await facilityService.setFasilitasStatus(
            { userId: user.id, activeRole },
            params.id,
            body.status as 'tersedia',
          )
          if (!updated) throw notFound('Fasilitas')
          return { data: updated }
        }),
  )

  // --- B10 — batalkan peminjaman, peminjam SAJA (UC-17) ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!PEMINJAM.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya peminjam yang boleh membatalkan peminjaman ini'))
        }
      })
      .patch(
        '/peminjaman/:id/batal',
        {
          detail: { tags: ['Fasilitas'], summary: 'B10 — Peminjam batalkan (menunggu/disetujui → batal)' },
          params: IdParam,
          body: BatalBody,
          response: { 429: ErrorResponse,  200: DataEnvelope(PeminjamanOut) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'peminjaman-batal')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pembatalan peminjaman, coba lagi sebentar.'))
          }
          const updated = await facilityService.cancelPeminjaman(
            { userId: user.id, activeRole },
            params.id,
            { alasan_pembatalan: body?.alasan_pembatalan },
          )
          if (!updated) throw notFound('Peminjaman')
          return { data: updated }
        }),
  )

  // --- B12 — riwayat pemakaian fasilitas (UC-21) ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!RIWAYAT_READERS.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Peran Anda tidak boleh melihat riwayat fasilitas ini'))
        }
      })
      .get(
        '/fasilitas/:id/riwayat',
        {
          detail: { tags: ['Fasilitas'], summary: 'B12 — Riwayat pemakaian fasilitas' },
          params: IdParam,
          query: t.Object({
            status: t.Optional(PeminjamanStatusEnum),
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(PeminjamanOut) },
        },
        async ({ user, activeRole, params, query }) => {
          const { page, perPage } = pagination(query)
          const result = await facilityService.listRiwayat(
            { userId: user.id, activeRole },
            params.id,
            { status: query.status, page, perPage },
          )
          if (!result) throw notFound('Fasilitas')
          return { data: result.items, meta: pageMeta(page, perPage, result.total) }
        }),
  )
  .as('plugin')
