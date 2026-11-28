// SuperPNJ — Modul C Pengaduan (UC-22–UC-26, C101–C106).
// ROUTES + validasi + RBAC SAJA. Service milik agen lain (service.ts).
//
// KONTRAK YANG DIASUMSIKAN (service.ts belum ada saat file ini ditulis):
// file ini mendefinisikan `ComplaintService` di bawah — interface yang WAJIB
// diimplementasikan service.ts. Routes memanggil service.* lewat injeksi
// (`createComplaintRoutes(service)`); index.ts memasang stub sementara yang
// melempar 500 sampai service asli ada (lihat index.ts).
//
// - Auth/RBAC: derive `user` + `activeRole` dari Core (`core/auth.ts` —
//   cookie `__Host-sid`, `active_role` server-authoritative). Tiap grup route
//   dibungkus `.guard({ schema: 'merge' }, ...)` (panduan §2d) dengan
//   `onBeforeHandle` peran. Scope/ownership (pelapor hanya miliknya, admin
//   hanya antrean jurusannya, petugas hanya yang ditugaskan ke dia) ditegakkan
//   di SERVICE, yang mengembalikan 404 untuk id di luar lingkup (panduan
//   §2d butir 3 — IDOR dibalas 404, bukan 403).
// - Error: lempar `AppError` (errors.ts) — onError global di app.ts memetakan
//   ke bentuk tunggal OpenAPI §1.4 `{ error: { code, message }, request_id }`.
// - Upload foto: multipart, field file `foto` (C102) / `foto` (C105).
//   Skema memakai `t.File()` TANPA `{ type }` — validasi dilakukan MANUAL di
//   handler: ukuran ≤ 2 MB, magic bytes JPEG/PNG/WebP/PDF (§2h), nama objek
//   UUID via `core/upload.ts`. Magic bytes tak dikenal -> 415. Bila service
//   gagal setelah upload, objek dihapus (cegah orphan).
// - C102 juga menerima JSON OpenAPI (LaporanCreate) dengan `foto_url` —
//   foto_url dan file `foto` tidak boleh diisi bersamaan.
//
// PENYIMPANGAN DARI OpenAPI (sengaja, per instruksi tugas):
// 1. Prefix plugin `/api/v1/laporan` (kanonik OpenAPI §2.4/§3) — DIPERBAIKI
//    rekonsiliasi 25 Nov 2026 (sebelumnya `/api/v1/complaints`, test 404).
// 2. C102/C105: OpenAPI §3 mendokumentasikan C102 sebagai JSON; di sini
//    body menerima JSON maupun multipart (foto di-upload sebagai file).
//    `foto_url` yang disimpan adalah object key MinIO dari core/upload
//    (mis. `laporan/<uuid>.jpg`) — MinIO hanya localhost, bukan URL publik.
// 3. Peran mengikuti OpenAPI §2.4 (bukan `PERMS` di core/auth.ts):
//    C102 mahasiswa saja (PERMS `complaint.create` juga mengizinkan dosen);
//    C104 admin_jurusan + super_admin (PERMS `complaint.triage` menunjuk
//    pengelola_fasilitas + super_admin — pengelola TIDAK ikut di guard,
//    lihat butir 4); C105 admin_jurusan/pengelola + super_admin (putaran 2).
//    RBAC FIX 28 Nov 2026: `super_admin` DITAMBAHKAN ke semua endpoint
//    BACA (C101/C103/C106/lampiran) + dosen + pengelola (ter-scope fasilitas)
//    + pengurus ormawa (miliknya) — matriks §3 `complaint.read`.
//    Putaran 2 walkthrough 28 Nov 2026 (#3): C104 sudah mengizinkan
//    super_admin (guard C106 yang sama), dan C105 kini juga mengizinkan
//    super_admin — tanpa itu super_admin bisa ubah status tapi tidak bisa
//    tulis kabar terbaru. C104 tetap TIDAK mengizinkan pengelola_fasilitas
//    (guard C106: admin_jurusan + super_admin saja) — UI detail
//    menyesuaikan: form ubah status hanya untuk kedua peran itu.
//    Rekonsiliasi PERMS adalah urusan pemilik core/auth.ts, bukan modul ini.
// 4. UC-25 menyebut Pengelola Fasilitas boleh mengubah status laporan yang
//    fasilitasnya ia kelola (ditindaklanjuti → selesai) — OpenAPI C104 hanya
//    mencantumkan Admin Jurusan, jadi guard mengikuti OpenAPI.
// 5. Response schema TypeBox ADA (Tugas F2, 26 Nov 2026 — lib/response-schemas.ts,
//    disalin dari tipe Laporan/LaporanDetail/LaporanAnalytics di file ini +
//    service; validasi respons kini aktif, skema yang salah akan 500 —
//    harness + endpoint-test adalah jaring pengamannya).

import { Elysia, t } from 'elysia'
import { auth, type Role } from '../../core/auth'
import { deleteFromMinio, objectExists, sniff, streamFromMinio, uploadToMinio } from '../../core/upload'
import { AppError } from '../../errors'
import {
  DataEnvelope,
  ErrorResponse,
  Laporan,
  LaporanAnalytics,
  LaporanDetail,
  LaporanUpdate,
  PagedEnvelope,
} from '../../lib/response-schemas'
import { forbiddenResponse, rateLimitedResponseBody } from '../../lib/error-responses'
import { takeWriteSlot } from '../../lib/write-throttle'
import { idempotencyGet } from '../../core/idempotency'

// ---------------------------------------------------------------------------
// Tipe domain (mirror database-schema.sql: laporan, laporan_update)
// ---------------------------------------------------------------------------

export type LaporanKategori =
  | 'kerusakan_fasilitas'
  | 'kebersihan'
  | 'pelayanan_administrasi'
  | 'lainnya'

export type LaporanStatus =
  | 'diajukan'
  | 'diverifikasi'
  | 'ditindaklanjuti'
  | 'selesai'
  | 'ditolak'

/** Status yang boleh diminta di C104 — termasuk `diajukan` (D-8: status SAMA
 *  + pesan = tambah catatan tanpa pindah status, 200). */
export type LaporanStatusTarget = LaporanStatus

export interface Laporan {
  id: string
  kategori: LaporanKategori
  lokasi: string
  fasilitas_id: string | null
  deskripsi: string
  foto_url: string | null
  status: LaporanStatus
  petugas_id: string | null
  /** Nama petugas yang ditugaskan (users.nama via staf) — NULL bila belum
   *  ditugaskan. Walkthrough 28 Nov 2026 #3: tanpa field ini detail
   *  menampilkan 'Petugas belum tercatat' padahal petugas_id terisi. */
  petugas_nama?: string | null
  /** Nama pelapor (users.nama via mahasiswa) — NULL bila viewer tidak berhak
   *  melihat (mask: hanya petugas/super_admin/admin_jurusan + pelapor
   *  sendiri; lihat PELAPOR_NAMA_SEE_ROLES di service.ts). */
  pelapor_nama?: string | null
  eta: string | null
  created_at: string
  updated_at: string
}

export interface LaporanUpdate {
  id: string
  laporan_id: string
  penulis_id: string
  /** Nama penulis update (users.nama) — NULL bila tidak ter-resolve. */
  penulis_nama?: string | null
  status_baru: LaporanStatus
  pesan: string
  lampiran_url?: string | null
  created_at: string
}

/** C103: laporan + riwayat `laporan_update` lengkap (tracking). */
export interface LaporanDetail extends Laporan {
  riwayat: LaporanUpdate[]
}

/** C106 (P2): bentuk analitik — service yang mengisi angkanya. */
export interface LaporanAnalytics {
  total_laporan: number
  per_status: Array<{ status: LaporanStatus; jumlah: number }>
  per_kategori: Array<{ kategori: LaporanKategori; jumlah: number }>
  lokasi_terbanyak: Array<{ lokasi: string; jumlah: number }>
  /** null bila belum ada laporan `selesai` (bukan 0 — UC-26). */
  rata_rata_waktu_penyelesaian_jam: number | null
}

/**
 * Petugas yang bisa ditugaskan di C104 (assign) — baris `staf` + nama dari
 * `users`. Dipakai picker "Petugas yang ditugaskan" di detail laporan:
 * C104 wajib `petugas_id` UUID staf, jadi input nama bebas tidak pernah
 * bisa lolos validasi — picker ini yang mengisi UUID-nya.
 */
export interface Petugas {
  id: string
  nama: string
  unit: string | null
  jabatan: string | null
}

// ---------------------------------------------------------------------------
// Kontrak service (DIASUMSIKAN — service.ts belum ada)
// ---------------------------------------------------------------------------
//
// - `userId` / `penulisId` adalah `users.id` (dari derive auth). Service yang
//   me-resolve ke `mahasiswa.id` (pelapor) / `staf.id` (petugas) — routes
//   tidak pernah menyentuh tabel modul lain (L1).
// - Service menegakkan: scope baca (C101/C103), transisi maju saja + terminal
//   `selesai`/`ditolak` (C104, fondasi §1.3.4), dan ATURAN KERAS "setiap
//   perubahan status wajib disertai satu `laporan_update` dalam transaksi
//   yang sama" + audit_log + notifikasi ke pelapor (C104, P0-05).
// - Service melempar AppError: NOT_FOUND (404, termasuk id di luar lingkup),
//   INVALID_TRANSITION (422, sertakan transisi yang diizinkan di message —
//   DITUTUP rekonsiliasi 25 Nov 2026: ErrorCode kini daftar tertutup OpenAPI
//   §1.4 via @superpnj/shared, memuat INVALID_TRANSITION + DUPLICATE),
//   VALIDATION_ERROR (400, mis. fasilitas/petugas tidak ditemukan).
// - `idempotencyKey` (C102): service menyimpan kunci + hasil 24 jam; request
//   ulang dengan kunci sama mengembalikan hasil pertama (OpenAPI P-API-07).
//
export interface ComplaintService {
  listReports(args: {
    userId: string
    activeRole: Role
    kategori?: LaporanKategori
    status?: LaporanStatus
    fasilitasId?: string | null
    lokasi?: string
    sort: '-created_at' | 'created_at'
    page: number
    perPage: number
  }): Promise<{ items: Laporan[]; total: number }>

  createReport(args: {
    pelaporUserId: string
    kategori: LaporanKategori
    lokasi: string
    fasilitasId?: string | null
    deskripsi: string
    fotoUrl?: string | null
    idempotencyKey?: string
  }): Promise<Laporan>

  getReportDetail(args: {
    userId: string
    activeRole: Role
    id: string
  }): Promise<LaporanDetail>

  changeStatus(args: {
    userId: string
    activeRole: Role
    id: string
    status: LaporanStatusTarget
    pesan: string
    petugasId?: string | null
    eta?: string | null
    alasanPenolakan?: string | null
  }): Promise<Laporan>

  addUpdate(args: {
    userId: string
    activeRole: Role
    id: string
    pesan: string
    eta?: string | null
    lampiranUrl?: string | null
  }): Promise<LaporanUpdate>

  getAnalytics(args: {
    userId: string
    activeRole: Role
  }): Promise<LaporanAnalytics>

  /**
   * Daftar petugas (staf) untuk picker assign C104 — hanya peran yang
   * boleh mengubah status (admin_jurusan + super_admin, sama seperti
   * C104). Bukan direktori umum: peran lain -> 403 di routes.
   */
  listPetugas(args: {
    userId: string
    activeRole: Role
  }): Promise<Petugas[]>

  /** Unduh lampiran (foto) laporan — hanya pelapor + petugas yang menangani
   *  (D-5); admin_jurusan/dosen/lainnya -> 404. Return key MinIO + mime. */
  getLampiran(args: {
    userId: string
    activeRole: Role
    id: string
  }): Promise<{ key: string; mime: string; filename: string }>
}

// ---------------------------------------------------------------------------
// Skema TypeBox (body / params / query per endpoint)
// ---------------------------------------------------------------------------

const KategoriSchema = t.Union([
  t.Literal('kerusakan_fasilitas'),
  t.Literal('kebersihan'),
  t.Literal('pelayanan_administrasi'),
  t.Literal('lainnya'),
])

const StatusSchema = t.Union([
  t.Literal('diajukan'),
  t.Literal('diverifikasi'),
  t.Literal('ditindaklanjuti'),
  t.Literal('selesai'),
  t.Literal('ditolak'),
])

const StatusTargetSchema = t.Union([
  t.Literal('diajukan'),
  t.Literal('diverifikasi'),
  t.Literal('ditindaklanjuti'),
  t.Literal('selesai'),
  t.Literal('ditolak'),
])

const UuidSchema = t.String({ format: 'uuid' })

const IdParamsSchema = t.Object({ id: UuidSchema })

const NullableString = t.Union([t.String(), t.Null()])

/**
 * Skema respons Laporan/LaporanDetail (aditif, walkthrough 28 Nov 2026 #3).
 * Elysia `normalize` (default `exactMirror`) MEMBUANG properti respons yang
 * tidak ada di skema — `pelapor_nama`/`petugas_nama`/`penulis_nama` dari
 * service TIDAK akan sampai ke klien bila skema di bawah tetap memakai
 * `Laporan`/`LaporanDetail`/`LaporanUpdate` dari lib/response-schemas.ts.
 * Karena lib/ di luar area modul ini, skema perluasan didefinisikan DI SINI
 * (spread properti kanonik + field baru); lib/response-schemas.ts TIDAK
 * diubah. Field baru opsional supaya badan replay Idempotency-Key yang
 * tersimpan sebelum perbaikan ini tetap lolos validasi (TTL 24 jam).
 */
const LaporanOut = t.Object({
  ...Laporan.properties,
  petugas_nama: t.Optional(NullableString),
  pelapor_nama: t.Optional(NullableString),
})
const LaporanUpdateOut = t.Object({
  ...LaporanUpdate.properties,
  penulis_nama: t.Optional(NullableString),
})
const LaporanDetailOut = t.Object({
  ...LaporanDetail.properties,
  petugas_nama: t.Optional(NullableString),
  pelapor_nama: t.Optional(NullableString),
  riwayat: t.Array(LaporanUpdateOut),
})

/** Baris picker petugas (GET /api/v1/laporan/petugas). */
const PetugasOut = t.Object({
  id: t.String({ format: 'uuid' }),
  nama: t.String(),
  unit: NullableString,
  jabatan: NullableString,
})

/** page/per_page sebagai string query — diparse + di-clamp di handler (§1.5). */
const ListQuerySchema = t.Object({
  kategori: t.Optional(KategoriSchema),
  status: t.Optional(StatusSchema),
  fasilitas_id: t.Optional(UuidSchema),
  lokasi: t.Optional(t.String({ maxLength: 300 })),
  sort: t.Optional(t.Union([t.Literal('-created_at'), t.Literal('created_at')])),
  page: t.Optional(t.String()),
  per_page: t.Optional(t.String()),
})

/**
 * C102 — JSON (OpenAPI LaporanCreate) ATAU multipart. `foto` = file upload
 * (t.File() polos — JANGAN t.File({ type }); validasi manual di handler).
 * `foto_url` = object key MinIO internal (bukan URL — putaran 11, SEDANG-2:
 * format `uri` dihapus karena key internal `laporan/<uuid>.jpg` bukan URI;
 * validasi key ada di `resolveAttachment`/`isInternalObjectKey`).
 */
const CreateBodySchema = t.Object({
  kategori: KategoriSchema,
  lokasi: t.String({ minLength: 1, maxLength: 300 }),
  fasilitas_id: t.Optional(UuidSchema),
  deskripsi: t.String({ minLength: 1, maxLength: 5000 }),
  foto: t.Optional(t.File()),
  foto_url: t.Optional(t.String({ maxLength: 500 })),
})

const StatusBodySchema = t.Object({
  status: StatusTargetSchema,
  pesan: t.String({ minLength: 1, maxLength: 2000 }),
  petugas_id: t.Optional(UuidSchema),
  eta: t.Optional(t.String({ format: 'date-time' })),
  alasan_penolakan: t.Optional(t.String({ minLength: 1, maxLength: 2000 })),
})

/** C105 — multipart (foto progres) ATAU JSON (`lampiran_url`). */
const UpdateBodySchema = t.Object({
  pesan: t.String({ minLength: 1, maxLength: 2000 }),
  eta: t.Optional(t.String({ format: 'date-time' })),
  foto: t.Optional(t.File()),
  lampiran_url: t.Optional(t.String({ maxLength: 500 })),
})

// ---------------------------------------------------------------------------
// Helper routes
// ---------------------------------------------------------------------------

const MAX_FOTO_BYTES = 2 * 1024 * 1024 // 2 MB — panduan §2h / P0-10

/** 400 VALIDATION_ERROR (kode tertutup OpenAPI §1.4) untuk input yang salah. */
const badInput = (message: string) => new AppError(400, 'VALIDATION_ERROR', message)

/** Tolak string kosong / hanya spasi (TypeBox minLength:1 tidak menangkap ini). */
function requireText(value: string | undefined, field: string): string {
  const v = value?.trim() ?? ''
  if (!v) throw badInput(`${field} wajib diisi`)
  return v
}

/** OpenAPI §1.5: `per_page` > 100 dipotong jadi 100 (bukan error). */
function parsePagination(query: { page?: string; per_page?: string }): { page: number; perPage: number } {
  const rawPage = Number(query.page ?? 1)
  const rawPerPage = Number(query.per_page ?? 20)
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1
  const perPage = Number.isFinite(rawPerPage)
    ? Math.min(100, Math.max(1, Math.floor(rawPerPage)))
    : 20
  return { page, perPage }
}

/**
 * Validasi + upload foto laporan (P0-10, berurutan — gagal di langkah mana
 * pun = tolak TANPA menyimpan): 1) ukuran ≤ 2 MB (cek murah dulu),
 * 2) magic bytes manual via core/upload `sniff` — allowlist JPEG/PNG/WebP/
 * PDF (§2h; PDF diizinkan sebagai dokumen lampiran — test C102),
 * 3) simpan via `uploadToMinio` (nama acak UUID + ekstensi tervalidasi).
 * Magic bytes tak dikenal -> 415 VALIDATION_ERROR (smoke test keamanan +
 * test C102/C105); ukuran berlebih -> 400.
 * Return object key MinIO (yang disimpan sebagai `foto_url` / `lampiran_url`).
 */
async function uploadFoto(file: File, prefix: 'laporan' | 'laporan-updates'): Promise<string> {
  if (file.size === 0) throw badInput('File foto kosong')
  if (file.size > MAX_FOTO_BYTES) throw badInput('Ukuran foto maks 2 MB')
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const kind = sniff(head)
  if (!kind || !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(kind.mime)) {
    throw new AppError(415, 'VALIDATION_ERROR', 'Foto harus JPEG, PNG, WebP, atau PDF')
  }
  try {
    const { key } = await uploadToMinio(prefix, file)
    return key
  } catch {
    // uploadToMinio melempar Error polos (415) — petakan ke kode tertutup §1.4.
    throw new AppError(415, 'VALIDATION_ERROR', 'Foto harus JPEG, PNG, WebP, atau PDF maks 2 MB')
  }
}

/**
 * Putaran 11 (SEDANG-2): `foto_url`/`lampiran_url` HANYA boleh object key
 * MinIO internal (yang dihasilkan `uploadFoto`, mis. `laporan/<uuid>.jpg`).
 * URL eksternal (`https://evil.example/x.png`) sebelumnya lolos begitu saja
 * dan disimpan sebagai `foto_url`, lalu `getLampiran` memperlakukannya
 * sebagai S3 key — bypass allowlist upload (tipe/ukuran/magic bytes) dan
 * SSRF-adjacent. Tolak apa pun yang punya skema (`http:`, `https:`, `s3:`,
 * …), diawali `//` atau `/`, mengandung spasi/backslash/`..`/query/fragment.
 */
export function isInternalObjectKey(value: string): boolean {
  if (!value || value.trim() !== value) return false
  if (value.startsWith('/') || value.startsWith('\\') || value.startsWith('//')) return false
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return false
  if (/[\s\\?#]/.test(value)) return false
  if (value.split('/').includes('..')) return false
  return true
}

/**
 * Selesaikan sumber foto/lampiran dari body: file `foto` (upload) ATAU
 * URL string (`foto_url`/`lampiran_url`) ATAU tidak ada. Keduanya diisi
 * bersamaan → 400. URL string WAJIB object key MinIO internal (SEDANG-2) —

 * (b) key WAJIB diawali prefix 'laporan/' ATAU 'laporan-updates/'
 *     (jalur upload `uploadFoto` hanya pernah menghasilkan keduanya —
 *     putaran 13: cek lama hanya `startsWith('laporan/')` sehingga
 *     `laporan-updates/<uuid>.jpg` yang SAH ditolak 400 — 'laporan-updates/'
 *     tidak diawali 'laporan/'. Key `dokumen/...`, `sertifikat/...`, atau
 *     prefix lain BUKAN lampiran laporan dan ditolak 400), dan
 * (c) objeknya WAJIB ADA di MinIO (head/stat — key karangan yang tidak ada
 *     objeknya ditolak 400, bukan tersimpan lalu 404 saat diunduh).
 * SISA RISIKO (dicatat, bukan disembunyikan): kepemilikan tidak bisa dicek
 * dari key — key laporan adalah UUID acak tanpa kaitan ke laporan tertentu,
 * jadi siapa pun yang tahu/menebak key laporan orang lain bisa melampirkannya
 * ke laporannya sendiri (key bukan rahasia; isinya foto laporan yang memang
 * bisa dilihat petugas/admin). Mitigasi penuh butuh upload langsung
 * (multipart) atau key yang terikat ke laporan — di luar scope putaran ini.
 * Return url + key yang ter-upload (untuk rollback orphan).
 */
async function resolveAttachment(
  body: {
    foto?: File
    foto_url?: string
    lampiran_url?: string
  },
  prefix: 'laporan' | 'laporan-updates',
): Promise<{ url: string | null; uploadedKey: string | null }> {
  const urlField = body.foto_url ?? body.lampiran_url
  if (body.foto && urlField) {
    throw badInput('Isi salah satu saja: file foto atau URL lampiran, bukan keduanya')
  }
  if (body.foto) {
    const key = await uploadFoto(body.foto, prefix)
    return { url: key, uploadedKey: key }
  }
  if (urlField && !isInternalObjectKey(urlField)) {
    throw badInput('foto_url/lampiran_url harus object key MinIO internal (mis. laporan/<uuid>.jpg), bukan URL eksternal')
  }
  if (urlField && !urlField.startsWith('laporan/') && !urlField.startsWith('laporan-updates/')) {
    throw badInput('foto_url/lampiran_url harus diawali prefix laporan/ atau laporan-updates/ (mis. laporan/<uuid>.jpg)')
  }
  if (urlField && !(await objectExists(urlField))) {
    throw badInput('foto_url/lampiran_url menunjuk objek yang tidak ada di penyimpanan')
  }
  return { url: urlField ?? null, uploadedKey: null }
}

/** Hapus objek yang sudah ter-upload bila service gagal sesudahnya (orphan). */
async function rollbackUpload(uploadedKey: string | null): Promise<void> {
  if (!uploadedKey) return
  try {
    await deleteFromMinio(uploadedKey)
  } catch {
    // Best-effort: kegagalan hapus tidak boleh menutupi error service.
  }
}

// ---------------------------------------------------------------------------
// Factory plugin — routes C101–C106
// ---------------------------------------------------------------------------

export function createComplaintRoutes(service: ComplaintService) {
  return (
    new Elysia({ name: 'complaint', prefix: '/api/v1/laporan' })
      // Derive user/session dari Core — SEKALI di sini, berlaku untuk semua
      // guard di bawah (guard mewarisi scope plugin). JANGAN derive ulang
      // per guard (duplikasi lookup session) dan JANGAN baca peran dari
      // header/body (tidak dipercaya — panduan §2c/§2d).
      .use(auth)

      // --- C101: daftar laporan — baca (matriks §3 `complaint.read`):
      // mahasiswa (miliknya) + dosen + admin jurusan + pengelola fasilitas
      // (hanya laporan terkait fasilitas — scope di service) + pengurus
      // ormawa (miliknya) + super_admin. Panitia TIDAK punya R (matriks).
      // RBAC FIX 28 Nov 2026 (audit peran baseline live): sebelumnya hanya
      // mahasiswa + admin_jurusan; dosen/pengelola/ormawa/super_admin 403.
      .guard({ schema: 'merge' }, (app) =>
        app
          .onBeforeHandle(({ activeRole, status, request }) => {
            const allowed: Role[] = [
              'mahasiswa',
              'dosen',
              'admin_jurusan',
              'pengelola_fasilitas',
              'pengurus_ormawa',
              'super_admin',
            ]
            if (!allowed.includes(activeRole)) {
              return status(403, forbiddenResponse(request, 'Peran ini tidak boleh melihat daftar laporan'))
            }
          })
          .get(
            '/',
            {
              query: ListQuerySchema,
              detail: { tags: ['Pengaduan'], summary: 'C101 — Daftar laporan' },
              response: { 200: PagedEnvelope(LaporanOut) },
            },
            async ({ user, activeRole, query }) => {
              const { page, perPage } = parsePagination(query)
              const { items, total } = await service.listReports({
                userId: user.id,
                activeRole,
                kategori: query.kategori,
                status: query.status,
                fasilitasId: query.fasilitas_id ?? null,
                lokasi: query.lokasi,
                sort: query.sort ?? '-created_at',
                page,
                perPage,
              })
              return {
                data: items,
                meta: { page, per_page: perPage, total, total_pages: Math.ceil(total / perPage) },
              }
            }),
      )

      // --- C102: buat laporan — Mahasiswa saja (UC-22) ---
      .guard({ schema: 'merge' }, (app) =>
        app
          .onBeforeHandle(({ activeRole, status, request }) => {
            if (activeRole !== 'mahasiswa') {
              return status(403, forbiddenResponse(request, 'Hanya mahasiswa yang boleh membuat laporan'))
            }
          })
          .post(
            '/',
            {
              body: CreateBodySchema,
              detail: {
                tags: ['Pengaduan'],
                summary: 'C102 — Buat laporan',
                description:
                  'Throttle tulis per-user (putaran 10): maks 100 laporan/menit/user — selebihnya 429 RATE_LIMITED.',
              },
              response: { 201: DataEnvelope(LaporanOut), 429: ErrorResponse },
            },
            async ({ user, body, headers, status, request, set }) => {
              // RENDAH-9 (putaran 12): replay Idempotency-Key dicek SEBELUM
              // throttle — replay sah mengembalikan hasil cache tanpa memakan
              // slot tulis (pola yang sama seperti B05/E06).
              const idemKey = headers['idempotency-key'] as string | undefined
              if (idemKey) {
                const hit = await idempotencyGet('laporan', user.id, 'create', idemKey)
                if (hit) return status(201, { data: hit.body })
              }
              // Throttle tulis per-user — SEBELUM service (dan sebelum
              // upload lampiran diproses lebih jauh): banjir create dari
              // satu user ditahan 429, user lain tidak terdampak.
              const throttle = takeWriteSlot(user.id, 'laporan')
              if (!throttle.allowed) {
                set.headers['retry-after'] = String(throttle.retryAfterSec)
                return status(429, rateLimitedResponseBody(request, 'Terlalu banyak laporan, coba lagi sebentar.'))
              }
              const lokasi = requireText(body.lokasi, 'lokasi')
              const deskripsi = requireText(body.deskripsi, 'deskripsi')
              // Foto opsional — laporan tanpa foto tetap bisa dibuat
              // (panduan §3.5: matikan upload, bukan matikan laporan).
              const { url: fotoUrl, uploadedKey } = await resolveAttachment(body, 'laporan')
              try {
                const laporan = await service.createReport({
                  pelaporUserId: user.id,
                  kategori: body.kategori,
                  lokasi,
                  fasilitasId: body.fasilitas_id ?? null,
                  deskripsi,
                  fotoUrl,
                  idempotencyKey: headers['idempotency-key'],
                })
                return status(201, { data: laporan })
              } catch (err) {
                await rollbackUpload(uploadedKey)
                throw err
              }
            }),
      )

      // --- C106: analitik — Admin Jurusan + Super Admin (P2) ---
      // RBAC FIX 28 Nov 2026: super_admin sebelumnya 403 di sini (dan di
      // semua rute baca laporan lain) — matriks `*` = super_admin kelola penuh.
      // Didaftarkan SEBELUM '/:id' supaya '/analitik' tidak tertangkap param.
      .guard({ schema: 'merge' }, (app) =>
        app
          .onBeforeHandle(({ activeRole, status, request }) => {
            if (activeRole !== 'admin_jurusan' && activeRole !== 'super_admin') {
              return status(403, forbiddenResponse(request, 'Hanya Admin Jurusan dan Super Admin yang boleh melihat analitik laporan'))
            }
          })
          .get(
            '/analitik',
            {
              detail: { tags: ['Pengaduan'], summary: 'C106 — Analitik laporan' },
              response: { 200: DataEnvelope(LaporanAnalytics) },
            },
            async ({ user, activeRole }) => {
              const analytics = await service.getAnalytics({ userId: user.id, activeRole })
              return { data: analytics }
            })
          // --- C104: ubah status — Admin Jurusan saja (UC-24/UC-25) ---
          .patch(
            '/:id/status',
            {
              params: IdParamsSchema,
              body: StatusBodySchema,
              detail: { tags: ['Pengaduan'], summary: 'C104 — Ubah status laporan' },
              response: { 200: DataEnvelope(LaporanOut), 429: ErrorResponse },
            },
            async ({ user, activeRole, params, body, set, request, status }) => {
              // Throttle tulis per-user (putaran 11, SEDANG-1): maks 100
              // perubahan status/menit/user — selebihnya 429.
              const throttle = takeWriteSlot(user.id, 'laporan-status')
              if (!throttle.allowed) {
                set.headers['retry-after'] = String(throttle.retryAfterSec)
                return status(429, rateLimitedResponseBody(request, 'Terlalu banyak perubahan status laporan, coba lagi sebentar.'))
              }
              const pesan = requireText(body.pesan, 'pesan')
              // Syarat kondisional (fondasi §1.3.4 + CHECK DB C-11) —
              // dicek di routes (validasi input); transisi maju saja dicek
              // service (INVALID_TRANSITION 422 bila melompat/mundur).
              if (body.status === 'ditindaklanjuti' && !body.petugas_id) {
                throw badInput('petugas_id wajib diisi bila status = ditindaklanjuti')
              }
              if (body.status === 'ditolak') {
                requireText(body.alasan_penolakan, 'alasan_penolakan')
              }
              // `laporan_update` WAJIB menyertai perubahan ini — routes
              // meneruskan `pesan` (+ petugas/eta/alasan) ke service; service
              // yang menulis baris update + audit_log + notifikasi dalam
              // transaksi yang sama (P0-05). Tanpa itu, service harus menolak.
              const laporan = await service.changeStatus({
                userId: user.id,
                activeRole,
                id: params.id,
                status: body.status,
                pesan,
                petugasId: body.petugas_id ?? null,
                eta: body.eta ?? null,
                alasanPenolakan: body.alasan_penolakan?.trim() ?? null,
              })
              return { data: laporan }
            }),
      )

      // --- Daftar petugas untuk picker assign C104 — Admin Jurusan +
      // Super Admin (sama seperti C104: hanya peran ini yang boleh ubah
      // status). Didaftarkan SEBELUM '/:id' supaya '/petugas' tidak
      // tertangkap param. Walkthrough 28 Nov 2026 putaran 2 #3: tanpa
      // endpoint ini, form assign hanya punya input nama bebas padahal
      // C104 wajib petugas_id UUID staf — assign tidak pernah bisa jalan
      // dari UI. Bukan direktori umum: staf di sini hanya yang bisa
      // ditugaskan menangani laporan.
      .guard({ schema: 'merge' }, (app) =>
        app
          .onBeforeHandle(({ activeRole, status, request }) => {
            if (activeRole !== 'admin_jurusan' && activeRole !== 'super_admin') {
              return status(403, forbiddenResponse(request, 'Hanya Admin Jurusan dan Super Admin yang boleh melihat daftar petugas'))
            }
          })
          .get(
            '/petugas',
            {
              detail: { tags: ['Pengaduan'], summary: 'Daftar petugas untuk penugasan laporan' },
              response: { 200: DataEnvelope(t.Array(PetugasOut)) },
            },
            async ({ user, activeRole }) => {
              const petugas = await service.listPetugas({ userId: user.id, activeRole })
              return { data: petugas }
            }),
      )

      // --- C103: detail + riwayat — baca (matriks §3 `complaint.read`,
      // sama seperti C101). Scope per peran ditegakkan service (pelapor /
      // petugas yang menangani / laporan terkait fasilitas) -> 404 IDOR.
      // RBAC FIX 28 Nov 2026: sebelumnya hanya mahasiswa + admin_jurusan +
      // pengelola; dosen/ormawa/super_admin 403.
      .guard({ schema: 'merge' }, (app) =>
        app
          .onBeforeHandle(({ activeRole, status, request }) => {
            const allowed: Role[] = [
              'mahasiswa',
              'dosen',
              'admin_jurusan',
              'pengelola_fasilitas',
              'pengurus_ormawa',
              'super_admin',
            ]
            if (!allowed.includes(activeRole)) {
              return status(403, forbiddenResponse(request, 'Peran ini tidak boleh melihat detail laporan'))
            }
          })
          .get(
            '/:id',
            {
              params: IdParamsSchema,
              detail: { tags: ['Pengaduan'], summary: 'C103 — Detail laporan + riwayat' },
              response: { 200: DataEnvelope(LaporanDetailOut) },
            },
            async ({ user, activeRole, params }) => {
              // Ownership/scope (pelapor vs petugas yang ditugaskan) dicek
              // service → 404 bila di luar lingkup (bukan 403).
              const detail = await service.getReportDetail({
                userId: user.id,
                activeRole,
                id: params.id,
              })
              return { data: detail }
            }),
      )

      // --- C105: tambah update — Admin Jurusan / petugas (UC-25) ---
      // Mahasiswa DILEWATKAN guard ke service (bukan ditahan di sini):
      // pelapor -> 403, mahasiswa lain -> 404 IDOR (test C105).
      // Walkthrough 28 Nov 2026 putaran 2 #3: super_admin DITAMBAHKAN —
      // tanpa ini super_admin yang sudah bisa ubah status (C104) tetap
      // 403 saat "Tulis kabar terbaru", dan foto sesudah (C-05) yang
      // dilampirkan via C105 sesudah status `selesai` ikut gagal.
      .guard({ schema: 'merge' }, (app) =>
        app
          .onBeforeHandle(({ activeRole, status, request }) => {
            const allowed: Role[] = ['admin_jurusan', 'pengelola_fasilitas', 'mahasiswa', 'super_admin']
            if (!allowed.includes(activeRole)) {
              return status(403, forbiddenResponse(request, 'Hanya Admin Jurusan atau petugas yang boleh menambah update'))
            }
          })
          .post(
            '/:id/updates',
            {
              params: IdParamsSchema,
              body: UpdateBodySchema,
              detail: { tags: ['Pengaduan'], summary: 'C105 — Tambah update penanganan' },
              response: { 201: DataEnvelope(LaporanUpdateOut), 429: ErrorResponse },
            },
            async ({ user, activeRole, params, body, status, set, request }) => {
              // Throttle tulis per-user (putaran 11, SEDANG-1): maks 100
              // update/menit/user — selebihnya 429, user lain tidak terdampak.
              const throttle = takeWriteSlot(user.id, 'laporan-update')
              if (!throttle.allowed) {
                set.headers['retry-after'] = String(throttle.retryAfterSec)
                return status(429, rateLimitedResponseBody(request, 'Terlalu banyak update laporan, coba lagi sebentar.'))
              }
              const pesan = requireText(body.pesan, 'pesan')
              const { url: lampiranUrl, uploadedKey } = await resolveAttachment(body, 'laporan-updates')
              try {
                // Tanpa mengubah status: service menulis `laporan_update`
                // dengan `status_baru` = status laporan saat ini.
                const update = await service.addUpdate({
                  userId: user.id,
                  activeRole,
                  id: params.id,
                  pesan,
                  eta: body.eta ?? null,
                  lampiranUrl,
                })
                return status(201, { data: update })
              } catch (err) {
                await rollbackUpload(uploadedKey)
                throw err
              }
            }),
      )

      // --- Unduh lampiran — baca (matriks §3 `complaint.read`, sama seperti
      // C101/C103). Siapa yang boleh mengunduh lampiran laporan YANG ADA
      // diputuskan service (getLampiran): pelapor / pengurus ormawa pemilik,
      // dosen, admin jurusan, pengelola (petugas yang menangani ATAU laporan
      // terkait fasilitas), super_admin. Laporan tanpa lampiran -> 404
      // 'Lampiran' (bukan 'Laporan') untuk SEMUA peran — lihat 13(a).
      // RBAC FIX 28 Nov 2026: D-5 lama ("hanya pelapor + petugas") dicabut
      // untuk baca — keputusan koordinator: keterbacaan lampiran mengikuti
      // keterbacaan detail laporan.
      .guard({ schema: 'merge' }, (app) =>
        app
          .onBeforeHandle(({ activeRole, status, request }) => {
            const allowed: Role[] = [
              'mahasiswa',
              'dosen',
              'admin_jurusan',
              'pengelola_fasilitas',
              'pengurus_ormawa',
              'super_admin',
            ]
            if (!allowed.includes(activeRole)) {
              return status(403, forbiddenResponse(request, 'Peran ini tidak boleh mengunduh lampiran laporan'))
            }
          })
          .get(
            '/:id/lampiran',
            {
              params: IdParamsSchema,
              detail: { tags: ['Pengaduan'], summary: 'Unduh lampiran laporan' },
              // File mentah dari MinIO (stream, bukan JSON) — Response
              // mentah tidak divalidasi Elysia; t.File() mendokumentasikan
              // unduhan biner di spec.
              response: { 200: t.File() },
            },
            async ({ user, activeRole, params }) => {
              const lamp = await service.getLampiran({
                userId: user.id,
                activeRole,
                id: params.id,
              })
              return streamFromMinio(lamp.key, lamp.mime, lamp.filename, true)
            },
          ),
      )
  )
}
