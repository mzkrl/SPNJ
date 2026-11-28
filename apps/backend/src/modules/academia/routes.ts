// SuperPNJ — Modul G Academia — ROUTES ONLY.
// Kontrak: Modul G (presensi, nilai, edom, wisuda) — 14 endpoint.
// SPIRIT Academia (academia.pnj.ac.id) di dalam SuperPNJ: presensi kuliah,
// nilai + IPK + transkrip, EDOM (evaluasi dosen oleh mahasiswa), wisuda.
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
//   export const academiaService: AcademiaService
// dengan interface persis seperti di bawah (tipe-tipe DTO juga di bawah).
// Kontrak perilaku per method (yang TIDAK bisa dibaca dari signature):
// - recordPresensi: sesi harus ada (404); dosen/admin mencatat untuk
//   mahasiswa mana pun (mahasiswa_id wajib); mahasiswa HANYA dirinya sendiri
//   (mahasiswa_id kosong = diri sendiri, atau diisi = id sendiri; selain itu
//   403) DAN hanya untuk sesi HARI INI (WIB; selain itu 400). Duplikat
//   (sesi, mahasiswa) -> 409 CONFLICT_DETECTED.
// - listPresensiBySession: dosen/admin saja; class_session_id wajib.
// - myPresensi: mahasiswa saja; riwayat + ringkasan { hadir, izin, sakit,
//   alpa, total }.
// - myNilai: mahasiswa saja; daftar nilai + IPK berbobot SKS + total SKS.
// - inputNilai: dosen/admin saja; UPSERT (input baru 201, ubah yang sudah
//   ada 200 — penentu UNIQUE mahasiswa+matkul+semester). nilai_angka kosong
//   -> diturunkan dari nilai_huruf (A=4.00, A-=3.75, B+=3.50, B=3.00,
//   B-=2.75, C+=2.50, C=2.00, D=1.00, E=0.00). ASUMSI: dosen mana pun boleh
//   menginput nilai matkul apa pun (cek "dosen pengampu" disederhanakan —
//   belum ada pemetaan dosen->matkul yang bisa dicek dari jadwal_kuliah
//   secara andal untuk semua matkul; lihat header service.ts).
// - listNilaiKelas: dosen/admin saja; mata_kuliah_id wajib, semester opsional.
// - myTranskrip: mahasiswa saja; nilai dikelompokkan per semester + IPK per
//   semester + IPK kumulatif (semua berbobot SKS).
// - submitEdom: mahasiswa saja; satu kali per kombinasi (mahasiswa, dosen,
//   matkul, semester) -> duplikat 409. Dosen + matkul harus ada (404).
// - myEdom: mahasiswa saja; daftar EDOM yang sudah diisi.
// - edomDosenSummary: dosen yang bersangkutan (dosen_id = dirinya sendiri)
//   atau admin; rata-rata per aspek + jumlah responden; TIDAK ada komentar
//   per-mahasiswa (agregat saja).
// - daftarWisuda: mahasiswa saja; satu kali per periode -> duplikat 409.
// - myWisuda: mahasiswa saja; daftar pendaftaran miliknya.
// - listWisuda: admin saja; semua pendaftar + filter status.
// - decideWisuda: admin saja; transisi TERTUTUP: diajukan -> diverifikasi /
//   ditolak; diverifikasi -> disetujui / ditolak; disetujui/ditolak terminal.
//   Selain itu 422 INVALID_TRANSITION.
// - Semua method mengembalikan DTO JSON polos (tanggal string YYYY-MM-DD,
//   created_at/updated_at string ISO, nilai_angka number).

import { Elysia, t } from 'elysia'
import { forbiddenResponse, rateLimitedResponseBody } from '../../lib/error-responses'
import { auth, type Role } from '../../core/auth'
import { notFound } from '../../errors'
import { academiaService } from './service'
import {
  DataEnvelope,
  DosenLookup,
  Edom,
  EdomAgregat,
  MahasiswaLookup,
  Nilai,
  NilaiPeranEnvelope,
  NilaiSaya,
  PagedEnvelope,
  Presensi,
  PresensiSaya,
  SesiKuliah,
  Transkrip,
  Wisuda,
} from './dto'
import { ErrorResponse } from '../../lib/response-schemas'
import { takeWriteSlot } from '../../lib/write-throttle'

// ---------------------------------------------------------------------------
// DTO + kontrak service (mirror dto.ts)
// ---------------------------------------------------------------------------

export type PresensiStatus = 'hadir' | 'izin' | 'sakit' | 'alpa'
export type NilaiHuruf = 'A' | 'A-' | 'B+' | 'B' | 'B-' | 'C+' | 'C' | 'D' | 'E'
export type WisudaStatus = 'diajukan' | 'diverifikasi' | 'disetujui' | 'ditolak'

export interface PresensiDTO {
  id: string
  class_session_id: string
  tanggal: string // YYYY-MM-DD
  mata_kuliah_kode: string | null
  mata_kuliah_nama: string | null
  jam_mulai: string | null // HH:MM
  jam_selesai: string | null // HH:MM
  mahasiswa_id: string
  mahasiswa_nama: string | null
  status: PresensiStatus
  dicatat_oleh: string
  dicatat_oleh_nama: string | null
  catatan: string | null
  waktu_presensi: string // ISO 8601 UTC
  created_at: string // ISO 8601 UTC
}

export interface PresensiRingkasanDTO {
  hadir: number
  izin: number
  sakit: number
  alpa: number
  total: number
}

export interface PresensiSayaDTO {
  items: PresensiDTO[]
  ringkasan: PresensiRingkasanDTO
}

export interface NilaiDTO {
  id: string
  mahasiswa_id: string
  mahasiswa_nama: string | null
  mata_kuliah_id: string
  mata_kuliah_kode: string | null
  mata_kuliah_nama: string | null
  sks: number
  semester: string
  nilai_huruf: NilaiHuruf
  nilai_angka: number
  diinput_oleh: string
  created_at: string // ISO 8601 UTC
  updated_at: string // ISO 8601 UTC
}

export interface NilaiSayaDTO {
  items: NilaiDTO[]
  ipk: number | null
  total_sks: number
}

export interface TranskripSemesterDTO {
  semester: string
  items: NilaiDTO[]
  ipk: number | null
  total_sks: number
}

export interface TranskripDTO {
  semester: TranskripSemesterDTO[]
  ipk_kumulatif: number | null
  total_sks: number
}

export interface EdomDTO {
  id: string
  mahasiswa_id: string
  dosen_id: string
  dosen_nama: string | null
  mata_kuliah_id: string
  mata_kuliah_kode: string | null
  mata_kuliah_nama: string | null
  semester: string
  skor_1: number
  skor_2: number
  skor_3: number
  skor_4: number
  skor_5: number
  komentar: string | null
  created_at: string // ISO 8601 UTC
}

export interface EdomAgregatDTO {
  dosen_id: string
  dosen_nama: string | null
  semester: string | null
  jumlah_responden: number
  rata_rata: {
    skor_1: number | null
    skor_2: number | null
    skor_3: number | null
    skor_4: number | null
    skor_5: number | null
    keseluruhan: number | null
  }
}

export interface WisudaDTO {
  id: string
  mahasiswa_id: string
  mahasiswa_nama: string | null
  nim: string | null
  periode: string
  status: WisudaStatus
  catatan: string | null
  created_at: string // ISO 8601 UTC
  updated_at: string // ISO 8601 UTC
}

/** Lookup picker (putaran perbaikan 2, item 4/9/14). `id` SELALU users.id
 *  (bukan id tabel mahasiswa/dosen) — nilai yang dipilih picker langsung
 *  dipakai POST nilai/presensi/EDOM tanpa resolve tambahan. */
export interface MahasiswaLookupDTO {
  id: string // users.id
  nama: string
  nim: string
  kelas_id: string
  kelas_nama: string | null
  prodi: string
}

export interface DosenLookupDTO {
  id: string // users.id
  nama: string
  nidn: string
  prodi: string
}

export interface SesiLookupDTO {
  id: string // class_sessions.id
  tanggal: string // YYYY-MM-DD
  jam_mulai: string | null // HH:MM
  jam_selesai: string | null // HH:MM
  mata_kuliah_id: string
  mata_kuliah_kode: string | null
  mata_kuliah_nama: string | null
  kelas_id: string
  kelas_nama: string | null
  dosen_nama: string | null
  status: string
}

/** Konteks auth minimal yang diteruskan ke service (service yang resolve scope). */
export interface ServiceAuth {
  userId: string
  activeRole: Role
}

export interface AcademiaService {
  recordPresensi(
    auth: ServiceAuth,
    input: { class_session_id: string; mahasiswa_id?: string; status: PresensiStatus; catatan?: string },
  ): Promise<PresensiDTO>
  listPresensiBySession(
    auth: ServiceAuth,
    classSessionId: string,
    query: { page: number; perPage: number },
  ): Promise<{ items: PresensiDTO[]; total: number }>
  myPresensi(auth: ServiceAuth): Promise<PresensiSayaDTO>
  myNilai(auth: ServiceAuth): Promise<NilaiSayaDTO>
  inputNilai(
    auth: ServiceAuth,
    input: {
      mahasiswa_id: string
      mata_kuliah_id: string
      semester: string
      nilai_huruf: NilaiHuruf
      nilai_angka?: number
    },
  ): Promise<{ nilai: NilaiDTO; dibuat_baru: boolean }>
  listNilaiKelas(
    auth: ServiceAuth,
    query: { mata_kuliah_id: string; semester?: string; page: number; perPage: number },
  ): Promise<{ items: NilaiDTO[]; total: number }>
  /** Daftar nilai sesuai peran pemanggil (walkthrough 28 Nov 2026, #5).
   *  `ipk` dihitung untuk SEMUA lingkup yang punya nilai (putaran 2,
   *  item 6) dengan rumus yang sama seperti myNilai — bukan hanya mahasiswa. */
  listNilaiPeran(
    auth: ServiceAuth,
    query: { page: number; perPage: number },
  ): Promise<{ items: NilaiDTO[]; total: number; lingkup: string; ipk: number | null; total_sks: number }>
  /** Lookup picker (putaran perbaikan 2, item 4/9/14). */
  listMahasiswa(
    auth: ServiceAuth,
    query: { kelasId?: string; page: number; perPage: number },
  ): Promise<{ items: MahasiswaLookupDTO[]; total: number }>
  listDosen(
    auth: ServiceAuth,
    query: { page: number; perPage: number },
  ): Promise<{ items: DosenLookupDTO[]; total: number }>
  listSesi(
    auth: ServiceAuth,
    query: { kelasId?: string; dari?: string; sampai?: string; page: number; perPage: number },
  ): Promise<{ items: SesiLookupDTO[]; total: number }>
  listSemester(auth: ServiceAuth): Promise<string[]>
  myTranskrip(auth: ServiceAuth): Promise<TranskripDTO>
  submitEdom(
    auth: ServiceAuth,
    input: {
      dosen_id: string
      mata_kuliah_id: string
      semester: string
      skor_1: number
      skor_2: number
      skor_3: number
      skor_4: number
      skor_5: number
      komentar?: string
    },
  ): Promise<EdomDTO>
  myEdom(
    auth: ServiceAuth,
    query: { page: number; perPage: number },
  ): Promise<{ items: EdomDTO[]; total: number }>
  edomDosenSummary(
    auth: ServiceAuth,
    dosenId: string,
    semester?: string,
  ): Promise<EdomAgregatDTO>
  daftarWisuda(auth: ServiceAuth, input: { periode: string }): Promise<WisudaDTO>
  myWisuda(
    auth: ServiceAuth,
    query: { page: number; perPage: number },
  ): Promise<{ items: WisudaDTO[]; total: number }>
  listWisuda(
    auth: ServiceAuth,
    query: { status?: WisudaStatus; page: number; perPage: number },
  ): Promise<{ items: WisudaDTO[]; total: number }>
  decideWisuda(
    auth: ServiceAuth,
    id: string,
    input: { status: 'diverifikasi' | 'disetujui' | 'ditolak'; catatan?: string },
  ): Promise<WisudaDTO | null>
}

// ---------------------------------------------------------------------------
// TypeBox — body / params / query per endpoint
// ---------------------------------------------------------------------------

const Uuid = t.String({ format: 'uuid' })

const IdParam = t.Object({ id: Uuid })
const DosenIdParam = t.Object({ dosen_id: Uuid })

const PresensiStatusEnum = t.Union([
  t.Literal('hadir'),
  t.Literal('izin'),
  t.Literal('sakit'),
  t.Literal('alpa'),
])
const NilaiHurufEnum = t.Union([
  t.Literal('A'),
  t.Literal('A-'),
  t.Literal('B+'),
  t.Literal('B'),
  t.Literal('B-'),
  t.Literal('C+'),
  t.Literal('C'),
  t.Literal('D'),
  t.Literal('E'),
])
const WisudaStatusEnum = t.Union([
  t.Literal('diajukan'),
  t.Literal('diverifikasi'),
  t.Literal('disetujui'),
  t.Literal('ditolak'),
])
const WisudaPutusanEnum = t.Union([
  t.Literal('diverifikasi'),
  t.Literal('disetujui'),
  t.Literal('ditolak'),
])

const PresensiRecordBody = t.Object({
  class_session_id: Uuid,
  mahasiswa_id: t.Optional(Uuid),
  status: PresensiStatusEnum,
  catatan: t.Optional(t.String({ maxLength: 2000 })),
})

// Walkthrough 28 Nov 2026 (dosen D6 / admin D3): form memakai NAMA
// mahasiswa + matkul, bukan UUID mentah — validasi `format: 'uuid'` di sini
// yang menghasilkan error mentah "must match format uuid". Terima string
// bebas; resolve nama -> id dilakukan server-side di service (tidak ketemu
// / ambigu -> 400 dengan pesan membantu). UUID tetap diterima apa adanya.
const NamaAtauUuid = t.String({ minLength: 1, maxLength: 200 })

const NilaiInputBody = t.Object({
  mahasiswa_id: NamaAtauUuid,
  mata_kuliah_id: NamaAtauUuid,
  semester: t.String({ minLength: 1, maxLength: 20 }),
  nilai_huruf: NilaiHurufEnum,
  nilai_angka: t.Optional(t.Number({ minimum: 0, maximum: 4 })),
})

const EdomSubmitBody = t.Object({
  dosen_id: Uuid,
  mata_kuliah_id: Uuid,
  semester: t.String({ minLength: 1, maxLength: 20 }),
  skor_1: t.Integer({ minimum: 1, maximum: 5 }),
  skor_2: t.Integer({ minimum: 1, maximum: 5 }),
  skor_3: t.Integer({ minimum: 1, maximum: 5 }),
  skor_4: t.Integer({ minimum: 1, maximum: 5 }),
  skor_5: t.Integer({ minimum: 1, maximum: 5 }),
  komentar: t.Optional(t.String({ maxLength: 2000 })),
})

const WisudaDaftarBody = t.Object({
  periode: t.String({ minLength: 1, maxLength: 20 }),
})

const WisudaPutusanBody = t.Object({
  status: WisudaPutusanEnum,
  catatan: t.Optional(t.String({ maxLength: 2000 })),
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

/** Peran yang dikenal Modul G (kontrak): mahasiswa, dosen, admin_jurusan, super_admin. */
const AKADEMIA_ROLES: readonly Role[] = ['mahasiswa', 'dosen', 'admin_jurusan', 'super_admin']
/** Dosen + admin (input nilai, rekap presensi/nilai, agregat EDOM). */
const DOSEN_ADMIN: readonly Role[] = ['dosen', 'admin_jurusan', 'super_admin']
/** Admin saja (daftar + putuskan wisuda). */
const ADMIN_AKADEMIA: readonly Role[] = ['admin_jurusan', 'super_admin']
/** Mahasiswa saja. */
const MAHASISWA_SAJA: readonly Role[] = ['mahasiswa']

export const academiaRoutes = new Elysia({ name: 'academia-routes' })
  .use(auth)

  // --- Presensi: catat (dosen/admin + mahasiswa check-in diri sendiri) ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!AKADEMIA_ROLES.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Peran Anda tidak boleh mencatat presensi'))
        }
      })
      // G01 — POST /api/v1/akademia/presensi
      .post(
        '/akademia/presensi',
        {
          detail: { tags: ['Academia'], summary: 'G01 — Catat presensi satu mahasiswa untuk satu sesi' },
          body: PresensiRecordBody,
          response: { 429: ErrorResponse,  201: DataEnvelope(Presensi) },
        },
        async ({ user, activeRole, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'akademia-presensi')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pencatatan presensi, coba lagi sebentar.'))
          }
          const created = await academiaService.recordPresensi(
            { userId: user.id, activeRole },
            {
              class_session_id: body.class_session_id,
              mahasiswa_id: body.mahasiswa_id,
              status: body.status,
              catatan: body.catatan,
            },
          )
          set.status = 201
          return { data: created }
        }),
  )

  // --- Presensi: rekap satu sesi (dosen/admin) + riwayat saya (mahasiswa) ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!DOSEN_ADMIN.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya dosen dan admin yang boleh melihat rekap presensi sesi'))
        }
      })
      // G02 — GET /api/v1/akademia/presensi?class_session_id=
      .get(
        '/akademia/presensi',
        {
          detail: { tags: ['Academia'], summary: 'G02 — Rekap presensi satu sesi kuliah' },
          query: t.Object({
            class_session_id: Uuid,
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(Presensi) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await academiaService.listPresensiBySession(
            { userId: user.id, activeRole },
            query.class_session_id,
            { page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        }),
  )
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!MAHASISWA_SAJA.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya mahasiswa yang boleh melihat riwayat presensinya'))
        }
      })
      // G03 — GET /api/v1/akademia/presensi/saya
      .get(
        '/akademia/presensi/saya',
        {
          detail: { tags: ['Academia'], summary: 'G03 — Riwayat presensi saya + ringkasan' },
          response: { 200: DataEnvelope(PresensiSaya) },
        },
        async ({ user, activeRole }) => {
          const data = await academiaService.myPresensi({ userId: user.id, activeRole })
          return { data }
        }),
  )

  // --- Nilai: daftar saya + input/ubah (dosen/admin) + rekap kelas ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!MAHASISWA_SAJA.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya mahasiswa yang boleh melihat nilainya'))
        }
      })
      // G04 — GET /api/v1/akademia/nilai/saya
      .get(
        '/akademia/nilai/saya',
        {
          detail: { tags: ['Academia'], summary: 'G04 — Daftar nilai saya + IPK' },
          response: { 200: DataEnvelope(NilaiSaya) },
        },
        async ({ user, activeRole }) => {
          const data = await academiaService.myNilai({ userId: user.id, activeRole })
          return { data }
        })
      // G07 — GET /api/v1/akademia/transkrip
      .get(
        '/akademia/transkrip',
        {
          detail: { tags: ['Academia'], summary: 'G07 — Transkrip: nilai per semester + IPK per semester + IPK kumulatif' },
          response: { 200: DataEnvelope(Transkrip) },
        },
        async ({ user, activeRole }) => {
          const data = await academiaService.myTranskrip({ userId: user.id, activeRole })
          return { data }
        }),
  )
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!DOSEN_ADMIN.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya dosen dan admin yang boleh menginput nilai'))
        }
      })
      // G05 — POST /api/v1/akademia/nilai (upsert: baru 201, ubah 200)
      .post(
        '/akademia/nilai',
        {
          detail: { tags: ['Academia'], summary: 'G05 — Input / ubah nilai mahasiswa' },
          body: NilaiInputBody,
          response: { 429: ErrorResponse,  200: DataEnvelope(Nilai), 201: DataEnvelope(Nilai) },
        },
        async ({ user, activeRole, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'akademia-nilai')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak input nilai, coba lagi sebentar.'))
          }
          const { nilai, dibuat_baru } = await academiaService.inputNilai(
            { userId: user.id, activeRole },
            {
              mahasiswa_id: body.mahasiswa_id,
              mata_kuliah_id: body.mata_kuliah_id,
              semester: body.semester,
              nilai_huruf: body.nilai_huruf,
              nilai_angka: body.nilai_angka,
            },
          )
          set.status = dibuat_baru ? 201 : 200
          return { data: nilai }
        })
      // G06 — GET /api/v1/akademia/nilai/kelas?mata_kuliah_id=&semester=
      .get(
        '/akademia/nilai/kelas',
        {
          detail: { tags: ['Academia'], summary: 'G06 — Rekap nilai satu mata kuliah' },
          query: t.Object({
            mata_kuliah_id: NamaAtauUuid,
            semester: t.Optional(t.String({ minLength: 1, maxLength: 20 })),
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(Nilai) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await academiaService.listNilaiKelas(
            { userId: user.id, activeRole },
            { mata_kuliah_id: query.mata_kuliah_id, semester: query.semester, page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        }),
  )

  // --- Nilai per peran (walkthrough 28 Nov 2026, #5): GET /api/v1/akademia/nilai ---
  // /akademia/nilai KOSONG untuk semua role non-mahasiswa — halaman tidak
  // punya daftar apa pun untuk mereka. Endpoint ini mengembalikan data
  // sesuai peran (mahasiswa: nilainya; dosen: nilai kelas yang dia ampu;
  // admin: nilai jurusannya; peran lain: 200 + list kosong + meta.lingkup
  // 'tanpa-lingkup-nilai'). Guard `role:` (macro core/auth.ts, semua peran):
  // beforeHandle-nya ditandai __rbacGuard untuk audit default-deny;
  // scope per peran ditegakkan di service.
  .get(
    '/akademia/nilai',
    {
      role: ['mahasiswa', 'dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'super_admin'],
      detail: { tags: ['Academia'], summary: 'Daftar nilai sesuai peran pemanggil (mahasiswa / dosen / admin / lainnya)' },
      query: t.Object({
        page: t.Optional(t.Integer({ minimum: 1 })),
        per_page: t.Optional(t.Integer({ minimum: 1 })),
      }),
      response: { 200: NilaiPeranEnvelope },
    },
    async ({ user, activeRole, query }) => {
      const { page, perPage } = pagination(query)
      const r = await academiaService.listNilaiPeran(
        { userId: user.id, activeRole },
        { page, perPage },
      )
      return {
        data: r.items,
        meta: { ...pageMeta(page, perPage, r.total), lingkup: r.lingkup, ipk: r.ipk, total_sks: r.total_sks },
      }
    },
  )

  // --- Lookup picker (putaran perbaikan 2, item 4/9/14) ---
  // GET /api/v1/akademia/mahasiswa?kelas_id= (dosen/admin) — id yang
  // dikembalikan adalah users.id (langsung dipakai POST nilai/presensi).
  // Guard `role:` (macro core/auth.ts) — BUKAN .guard + onBeforeHandle:
  // beforeHandle macro ditandai __rbacGuard sehingga auditor default-deny
  // (core/rbac.test.ts) mengenalinya; .guard tidak dikenali dan route
  // baru akan digagalkan test itu.
  .get(
    '/akademia/mahasiswa',
    {
      role: DOSEN_ADMIN,
      detail: { tags: ['Academia'], summary: 'Daftar mahasiswa (lookup picker nilai/presensi: id = users.id)' },
      query: t.Object({
        kelas_id: t.Optional(Uuid),
        page: t.Optional(t.Integer({ minimum: 1 })),
        per_page: t.Optional(t.Integer({ minimum: 1 })),
      }),
      response: { 200: PagedEnvelope(MahasiswaLookup) },
    },
    async ({ user, activeRole, query }) => {
      const { page, perPage } = pagination(query)
      const { items, total } = await academiaService.listMahasiswa(
        { userId: user.id, activeRole },
        { kelasId: query.kelas_id, page, perPage },
      )
      return { data: items, meta: pageMeta(page, perPage, total) }
    },
  )
  // GET /api/v1/akademia/dosen (mahasiswa/dosen/admin) — untuk form EDOM
  // (mahasiswa memilih dosen) + agregat EDOM (admin memilih dosen).
  // GET /api/v1/akademia/sesi (mahasiswa/dosen/admin) — sesi bertanggal
  // untuk picker presensi; lingkup ditegakkan di service (mahasiswa hanya
  // kelasnya, dosen hanya yang ia ampu).
  // GET /api/v1/akademia/semester (mahasiswa/dosen/admin) — semester yang
  // sudah ada di data (nilai + EDOM), terbaru dulu.
  .get(
    '/akademia/dosen',
    {
      role: AKADEMIA_ROLES,
      detail: { tags: ['Academia'], summary: 'Daftar dosen aktif (lookup picker EDOM: id = users.id)' },
      query: t.Object({
        page: t.Optional(t.Integer({ minimum: 1 })),
        per_page: t.Optional(t.Integer({ minimum: 1 })),
      }),
      response: { 200: PagedEnvelope(DosenLookup) },
    },
    async ({ user, activeRole, query }) => {
      const { page, perPage } = pagination(query)
      const { items, total } = await academiaService.listDosen(
        { userId: user.id, activeRole },
        { page, perPage },
      )
      return { data: items, meta: pageMeta(page, perPage, total) }
    },
  )
  .get(
    '/akademia/sesi',
    {
      role: AKADEMIA_ROLES,
      detail: { tags: ['Academia'], summary: 'Sesi kuliah bertanggal (lookup picker presensi)' },
      query: t.Object({
        kelas_id: t.Optional(Uuid),
        dari: t.Optional(t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })),
        sampai: t.Optional(t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })),
        page: t.Optional(t.Integer({ minimum: 1 })),
        per_page: t.Optional(t.Integer({ minimum: 1 })),
      }),
      response: { 200: PagedEnvelope(SesiKuliah) },
    },
    async ({ user, activeRole, query }) => {
      const { page, perPage } = pagination(query)
      const { items, total } = await academiaService.listSesi(
        { userId: user.id, activeRole },
        { kelasId: query.kelas_id, dari: query.dari, sampai: query.sampai, page, perPage },
      )
      return { data: items, meta: pageMeta(page, perPage, total) }
    },
  )
  .get(
    '/akademia/semester',
    {
      role: AKADEMIA_ROLES,
      detail: { tags: ['Academia'], summary: 'Daftar semester dari data yang ada (lookup picker semester)' },
      response: { 200: DataEnvelope(t.Array(t.String())) },
    },
    async ({ user, activeRole }) => {
      const data = await academiaService.listSemester({ userId: user.id, activeRole })
      return { data }
    },
  )

  // --- EDOM: isi (mahasiswa), daftar saya, agregat dosen ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!MAHASISWA_SAJA.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya mahasiswa yang boleh mengisi EDOM'))
        }
      })
      // G08 — POST /api/v1/akademia/edom
      .post(
        '/akademia/edom',
        {
          detail: { tags: ['Academia'], summary: 'G08 — Isi evaluasi dosen (EDOM)' },
          body: EdomSubmitBody,
          response: { 429: ErrorResponse,  201: DataEnvelope(Edom) },
        },
        async ({ user, activeRole, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'akademia-edom')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pengisian EDOM, coba lagi sebentar.'))
          }
          const created = await academiaService.submitEdom(
            { userId: user.id, activeRole },
            {
              dosen_id: body.dosen_id,
              mata_kuliah_id: body.mata_kuliah_id,
              semester: body.semester,
              skor_1: body.skor_1,
              skor_2: body.skor_2,
              skor_3: body.skor_3,
              skor_4: body.skor_4,
              skor_5: body.skor_5,
              komentar: body.komentar,
            },
          )
          set.status = 201
          return { data: created }
        })
      // G09 — GET /api/v1/akademia/edom/saya
      .get(
        '/akademia/edom/saya',
        {
          detail: { tags: ['Academia'], summary: 'G09 — EDOM yang sudah saya isi' },
          query: t.Object({
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(Edom) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await academiaService.myEdom(
            { userId: user.id, activeRole },
            { page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        }),
  )
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!DOSEN_ADMIN.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya dosen yang bersangkutan dan admin yang boleh melihat agregat EDOM'))
        }
      })
      // G10 — GET /api/v1/akademia/edom/dosen/{dosen_id}?semester=
      .get(
        '/akademia/edom/dosen/:dosen_id',
        {
          detail: { tags: ['Academia'], summary: 'G10 — Agregat EDOM satu dosen (rata-rata per aspek + jumlah responden)' },
          params: DosenIdParam,
          query: t.Object({
            semester: t.Optional(t.String({ minLength: 1, maxLength: 20 })),
          }),
          response: { 200: DataEnvelope(EdomAgregat) },
        },
        async ({ user, activeRole, params, query }) => {
          const data = await academiaService.edomDosenSummary(
            { userId: user.id, activeRole },
            params.dosen_id,
            query.semester,
          )
          return { data }
        }),
  )

  // --- Wisuda: daftar (mahasiswa), saya, daftar admin, putuskan (admin) ---
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!MAHASISWA_SAJA.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya mahasiswa yang boleh mendaftar wisuda'))
        }
      })
      // G11 — POST /api/v1/akademia/wisuda/daftar
      .post(
        '/akademia/wisuda/daftar',
        {
          detail: { tags: ['Academia'], summary: 'G11 — Daftar wisuda periode aktif' },
          body: WisudaDaftarBody,
          response: { 429: ErrorResponse,  201: DataEnvelope(Wisuda) },
        },
        async ({ user, activeRole, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'wisuda-daftar')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pendaftaran wisuda, coba lagi sebentar.'))
          }
          const created = await academiaService.daftarWisuda(
            { userId: user.id, activeRole },
            { periode: body.periode },
          )
          set.status = 201
          return { data: created }
        })
      // G12 — GET /api/v1/akademia/wisuda/saya
      .get(
        '/akademia/wisuda/saya',
        {
          detail: { tags: ['Academia'], summary: 'G12 — Status pendaftaran wisuda saya' },
          query: t.Object({
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(Wisuda) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await academiaService.myWisuda(
            { userId: user.id, activeRole },
            { page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        }),
  )
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!ADMIN_AKADEMIA.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya admin yang boleh melihat daftar pendaftar wisuda'))
        }
      })
      // G13 — GET /api/v1/akademia/wisuda?status=
      .get(
        '/akademia/wisuda',
        {
          detail: { tags: ['Academia'], summary: 'G13 — Daftar semua pendaftar wisuda (admin)' },
          query: t.Object({
            status: t.Optional(WisudaStatusEnum),
            page: t.Optional(t.Integer({ minimum: 1 })),
            per_page: t.Optional(t.Integer({ minimum: 1 })),
          }),
          response: { 200: PagedEnvelope(Wisuda) },
        },
        async ({ user, activeRole, query }) => {
          const { page, perPage } = pagination(query)
          const { items, total } = await academiaService.listWisuda(
            { userId: user.id, activeRole },
            { status: query.status, page, perPage },
          )
          return { data: items, meta: pageMeta(page, perPage, total) }
        }),
  )
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ activeRole, status, request }) => {
        if (!ADMIN_AKADEMIA.includes(activeRole)) {
          return status(403, forbiddenResponse(request, 'Hanya admin yang boleh memutuskan pendaftaran wisuda'))
        }
      })
      // G14 — PATCH /api/v1/akademia/wisuda/{id}
      .patch(
        '/akademia/wisuda/:id',
        {
          detail: { tags: ['Academia'], summary: 'G14 — Putuskan pendaftaran wisuda' },
          params: IdParam,
          body: WisudaPutusanBody,
          response: { 429: ErrorResponse,  200: DataEnvelope(Wisuda) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'wisuda-putuskan')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak perubahan status wisuda, coba lagi sebentar.'))
          }
          const updated = await academiaService.decideWisuda(
            { userId: user.id, activeRole },
            params.id,
            { status: body.status, catatan: body.catatan },
          )
          if (!updated) throw notFound('Pendaftaran wisuda')
          return { data: updated }
        }),
  )
  .as('plugin')
