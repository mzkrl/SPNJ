// Modul E — Event (UC-34–UC-38, E01–E14) — ROUTES + validasi + RBAC SAJA.
// Logika bisnis (kuota/waiting list, cek bentrok, validasi token, gerbang
// `hadir` sertifikat, PDF, notifikasi) milik ./service.ts (agen lain).
// File ini HANYA: TypeBox body/params/query, guard peran, derive user dari
// Core, envelope OpenAPI §1.4, lalu memanggil service.*.
//
// KONTRAK SERVICE — NYATA (direkonsiliasi 25 Nov 2026; asumsi lama di atas
// SUDAH DIGANTI karena service mengimplementasikan API yang berbeda).
// Service mengembalikan camelCase; file ini memetakannya ke snake_case
// (toSnake*) sebelum dibungkus envelope { data, meta }.
//   Actor = { userId, nama, roles: Role[], roleAktif?, ip? } (toActor di bawah).
//   listEvents(input: { status?, tanggalDari?, tanggalSampai?, limit?, offset?,
//     caller: Actor | null }): Promise<EventOut[]>
//     — draft HANYA terlihat panitia pembuatnya; status lain untuk semua login;
//     caller null (publik) hanya publikasi/berlangsung/selesai. TANPA total —
//     routes memakai countEvents() (WHERE yang sama) untuk meta.total.
//   countEvents(input: tanpa limit/offset): Promise<number>.
//   createEvent(actor, input: EventInput camelCase): Promise<EventOut>
//     — cek bentrok bila ruangan_id diisi; bentrok -> 409 + alternatives[].
//   getEventDetail(eventId, caller: { userId, mahasiswaId? } | null)
//     : Promise<EventDetailOut> — termasuk kuota tersisa + registrasiSaya.
//   updateEvent(actor, id, input: EventUpdateInput camelCase): Promise<EventOut>
//     — hanya panitia pembuat (atau super_admin); transisi ilegal -> 422 INVALID_TRANSITION.
//   publishEvent(actor, id): Promise<EventOut> — draft -> publikasi; cek bentrok diulang.
//   registerForEvent(actor, eventId, mahasiswaId, idempotencyKey?)
//     : Promise<{ registrasi, posisiAntrean }>
//     — mahasiswa saja; kuota penuh -> `waiting_list` (BUKAN error, 201 tetap);
//       sudah terdaftar (baris aktif) -> 409 DUPLICATE. mahasiswaId dari
//       resolveMahasiswaId(userId) — diekspor service, routes tidak query sendiri.
//       Idempotency-Key diklaim DI DALAM tx yang sama dengan INSERT registrasi
//       (pola C102, putaran 9) — replay 201 + id pertama, bukan 409.
//   cancelRegistration(actor, eventId, mahasiswaId): Promise<{ registrasi, dipromosikan }>
//     — terdaftar/waiting_list -> batal; kursi kosong menaikkan waiting list teratas.
//   listRegistrations(actor, id): Promise<RegistrasiOut[]> — hanya panitia
//     pembuat (atau super_admin); TANPA filter/paginasi — routes menyaring
//     ?status + paginasi di-memory (paginate()).
//   recordAttendance(input: { eventId, code, mahasiswaId, dicatatOleh: Actor,
//     metode: 'qr_scan' | 'kode_manual_demo' }): Promise<PresensiOut>
//     — token_qr dan kode_manual memakai SATU validasi yang sama (service):
//       token aktif + dalam masa berlaku + registrasi `terdaftar` + event
//       `berlangsung` (toleransi) + belum pernah hadir; scan kedua -> 409 DUPLICATE.
//       mahasiswaId: mode self = resolveMahasiswaId(userId); mode panitia =
//       getMahasiswaIdByRegistrasi(registrasi_id) — keduanya diekspor service.
//   getQrToken(actor, id): Promise<QrTokenOut> — READ-ONLY (putaran 11,
//     RENDAH-1): token aktif yang ada, 404 bila tidak ada (tanpa INSERT/audit).
//   getQrTokenForAttendance(actor, id): Promise<QrTokenOut> — READ-ONLY
//     (putaran perbaikan 2): token aktif HANYA bila event `berlangsung`,
//     untuk semua peran yang login (dipakai /attend); di luar itu 404.
//   createQrToken(actor, id): Promise<QrTokenOut> — POST: token aktif yang
//     ada, atau buat baru. getOrCreateQrToken = alias createQrToken (kompat).
//   listMyCertificates(mahasiswaId): Promise<SertifikatOut[]> — paginasi di-memory.
//   listCertificatesForOrganizer(actor): Promise<SertifikatOut[]> —
//     sertifikat event yang diselenggarakan pemanggil (panitia); Super Admin
//     mendapat semuanya (putaran perbaikan 2).
//   issueCertificatesForEvent(actor, id): Promise<{ diterbitkan, sudahAda, gagal }>
//     — hanya untuk registrasi `hadir` yang belum punya sertifikat; gerbang `hadir`
//       ditegakkan service (+ trigger DB); bukan `hadir` -> 422 INVALID_TRANSITION.
//   getCertificateDownload(actor, sertifikatId): Promise<{ key, filename, mime }>
//     — hanya pemilik / panitia pembuat (atau super_admin); di luar itu -> 404.
//     Routes men-stream via streamFromMinio() (core/upload.ts).
//   getEventRecap(actor, id): Promise<EventRecap> + buildRecapCsv(recap): string.
//   verifyCertificatePublic(kode): Promise<{ namaPeserta, namaEvent, valid: true, kode }>
//     — TANPA login; kode tidak ada -> 404 yang sama; TIDAK PERNAH berisi NIM/email.
//   resolveMahasiswaId(sql, userId) + getMahasiswaIdByRegistrasi(id) — diekspor
//     service untuk routes (lihat atas).
//   Semua fungsi service melempar AppError (errors.ts) dengan kode OpenAPI §1.4.
//   GAP YANG TERSISA (bukan dibangun di rekonsiliasi ini):
//   - Idempotency-Key E02/E12 TIDAK ditegakkan (tidak ada tabel
//     idempotency_keys): header diterima lalu diabaikan. E02 double-create
//     MEMBUAT dua draft; E12 idempotent karena melewati yang sudah terbit.
//     E06 DITEGAKKAN lewat store in-memory core/idempotency.ts (hasil pertama
//     diulang untuk kunci yang sama; Sprint 1: pindahkan ke tabel DB).
//     Bila Lead mau, tambahkan store idempotency DB di Sprint 1 untuk E02/E12.
//   - E01/E08/E11 memakai paginasi di-memory (E08/E11) atau limit/offset +
//     count di SQL (E01/publik) — cukup untuk skala demo/seed.
//
//// Elysia 2 (2.0.0-rc.4) SAJA: hook prefix `on*`, derive, `.as('plugin')`,
// urutan route (path, hook, handler). Guard memakai schema 'merge' — di rc.4
// nilai 'standalone' (1.x) TIDAK VALID dan melempar saat startup; runtime
// rc.4 sendiri memetakan "1.x 'standalone' is 'merge'" (utils.mjs hookToGuard).
//
// PENYIMPANGAN DARI OPENAPI §2.6 (disengaja, beralasan — mohon konfirmasi Lead):
//   1. E09 presensi: tabel §2.6 menulis peran "Panitia Event" saja, TETAPI body
//      OpenAPI §3 memuat `registrasi_id` ("bila kode_manual dipakai, sebutkan
//      registrasi yang dipresensi") DAN panduan §2i butir 1(b)/UC-36 menetapkan
//      peserta memindai QR dengan HP-nya sendiri lalu POST "Konfirmasi Hadir"
//      dengan cookie-nya sendiri. Tanpa peran mahasiswa, alur demo utama itu
//      mustahil (token tidak membawa identitas peserta). Maka E09 mengizinkan
//      mahasiswa + panitia_event + super_admin; service menegakkan: mahasiswa
//      hanya registrasi miliknya, panitia wajib registrasi_id. Satu baris
//      (PRESENSI_ROLES) untuk mengencangkan kembali bila Lead memutuskan lain.
//   2. E13 unduh: OpenAPI §3 menulis respons JSON { data: Sertifikat } DAN
//      panduan §2i butir 5 menetapkan "unduhan lewat streaming backend (§2h)".
//      Keduanya dipenuhi: default JSON (C3 — test E13 menegaskan file_url +
//      kode_verifikasi), `?format=pdf` men-stream PDF (frontend
//      MyCertificates memakai varian pdf). Jangan ubah default ke PDF:
//      test kontrak E13 akan merah.
//   3. Validasi Elysia (ValidationError) dipetakan app.ts global onError ke
//      400 VALIDATION_ERROR (OpenAPI §1.4; diluruskan rekonsiliasi
//      25 Nov 2026 — sebelumnya 422).
//   4. Prefix plugin LAMA '/api/v1/event' (tunggal, stub) DIPERBAIKI menjadi
//      '/api/v1/events' (jamak, sesuai OpenAPI). E11/E13 tinggal di plugin
//      '/api/v1/sertifikat', verifikasi publik + daftar publik di plugin
//      '/api/v1' — semuanya digabung di index.ts modul ini (app.ts tak berubah).

import { Elysia, t } from 'elysia'
import { auth, type Role } from '../../core/auth'
import { getSql } from '../../core/db'
import { streamFromMinio } from '../../core/upload'
import { AppError, forbidden, notFound } from '../../errors'
import {
  DataEnvelope,
  ErrorResponse,
  Event,
  EventDetail,
  EventRekap,
  IssueResult,
  PagedEnvelope,
  Presensi,
  PublicVerification,
  QrToken,
  Registrasi,
  RegistrasiDibatalkan,
  RegistrasiDibuat,
  Sertifikat,
} from '../../lib/response-schemas'
import { rateLimitedResponseBody } from '../../lib/error-responses'
import { RATE_WINDOW_MAX_ENTRIES, createRateWindow } from '../../lib/rate-window'
import { takeWriteSlot } from '../../lib/write-throttle'
import { idempotencyGet } from '../../core/idempotency'
import * as eventService from './service'
import type {
  Actor,
  EventDetailOut,
  EventOut,
  EventRecap,
  IssueCertificatesResult,
  PresensiOut,
  QrTokenOut,
  RegistrasiOut,
  SertifikatOut,
} from './service'

// ---------------------------------------------------------------------------
// Tipe kontrak (dipakai service.ts juga — import type dari sini, bukan sebaliknya)
// ---------------------------------------------------------------------------

/** Konteks pemanggil yang diteruskan ke setiap fungsi service. */
// ---------------------------------------------------------------------------
// Peran per endpoint (OpenAPI §2.6 + fondasi §3 — Super Admin `*` pada event)
// ---------------------------------------------------------------------------

/** Semua peran yang sudah login. */
const ALL_ROLES: readonly Role[] = [
  'mahasiswa',
  'dosen',
  'admin_jurusan',
  'pengelola_fasilitas',
  'pengurus_ormawa',
  'panitia_event',
  'super_admin',
]

/** Panitia Event (+ Super Admin). Kepemilikan "pembuat event" dicek service (lapis 2). */
const PANITIA_ROLES: readonly Role[] = ['panitia_event', 'super_admin']

/** Baca rekap/registrasi/token QR (E08/E10/E14): panitia pembuat + Super
 * Admin + Admin Jurusan (matriks §3: admin jurusan R event; kepemilikan
 * tetap dicek service via assertEventReadable — admin jurusan lolos tanpa
 * harus jadi penyelenggara). RBAC FIX 28 Nov 2026: admin jurusan
 * sebelumnya 403 di ketiga endpoint baca ini. Endpoint TULIS event tetap
 * PANITIA_ROLES (admin jurusan tidak boleh mengubah/menerbitkan). */
const PANITIA_READ_ROLES: readonly Role[] = ['panitia_event', 'admin_jurusan', 'super_admin']

/** Mahasiswa saja (endpoint "milik saya" — super_admin tidak punya baris mahasiswa). */
const MAHASISWA_ROLES: readonly Role[] = ['mahasiswa']

/** E09 presensi — lihat PENYIMPANGAN 1 di header: mahasiswa (self check-in
 *  via /attend) + panitia (mencatat untuk peserta, wajib registrasi_id). */
const PRESENSI_ROLES: readonly Role[] = ['mahasiswa', 'panitia_event', 'super_admin']

/** E13 unduh — pemilik sertifikat (mahasiswa) / panitia pembuat / super_admin. */
const SERTIFIKAT_READ_ROLES: readonly Role[] = ['mahasiswa', 'panitia_event', 'super_admin']

// ---------------------------------------------------------------------------
// Rate limit — fallback in-memory sampai spike S-4 (elysia-rate-limit) lolos.
// Core yang menggantinya nanti; routes ini TIDAK menambah dependensi.
// Batas: OpenAPI §5.4 — publik 60/menit/IP; presensi 30/menit per pengguna.
// Implementasi di lib/rate-window.ts (putaran 5: dulu diduplikasi verbatim
// di sini + modules/event/attendance.ts). Store ini milik modul ini sendiri.
// ---------------------------------------------------------------------------

const { takeFromWindow, rateWindowEntryCount } = createRateWindow()

/** Diekspor hanya untuk test (cap entri — lihat RATE_WINDOW_MAX_ENTRIES). */
export { RATE_WINDOW_MAX_ENTRIES, rateWindowEntryCount, takeFromWindow }

/** IP klien: CF-Connecting-IP > X-Real-IP > X-Forwarded-For pertama (spike S-4). */
function clientIp(request: Request): string {
  const cf = request.headers.get('cf-connecting-ip')
  if (cf) return cf.trim()
  const real = request.headers.get('x-real-ip')
  if (real) return real.trim()
  const fwd = request.headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0]?.trim() || 'unknown'
  return 'unknown'
}

/** request_id yang sudah dipasang onRequest global di app.ts (header x-request-id). */
function requestIdOf(request: Request): string {
  return (request as unknown as { _reqId?: string })._reqId ?? 'req_unknown'
}

// ---------------------------------------------------------------------------
// Helper kecil
// ---------------------------------------------------------------------------

/** Derive auth Core menjamin user + activeRole (atau 401 duluan); ini pengaman + pengetik.
 * Bentuk yang dikembalikan = `Actor` service (bukan ActorCtx lama):
 * service memakai `actor.roles` + `actor.roleAktif` (isSuperAdmin,
 * assertEventOwnerOrAdmin, audit). */
function toActor(user: unknown, activeRole: unknown): Actor {
  const u = user as { id?: string; nama?: string } | undefined
  if (!u?.id || typeof activeRole !== 'string') {
    throw new AppError(401, 'UNAUTHORIZED', 'Belum login')
  }
  const role = activeRole as Role
  return { userId: u.id, nama: u.nama ?? null, roles: [role], roleAktif: role }
}

/** mahasiswa.id milik user yang login (E06/E07/E09/E11). Tanpa baris
 * mahasiswa -> 404 (jangan dibedakan: tidak membocorkan keberadaan data). */
async function mahasiswaIdOf(userId: string): Promise<string> {
  const id = await eventService.resolveMahasiswaId(getSql(), userId)
  if (!id) throw notFound('Data mahasiswa')
  return id
}

function pageMeta(total: number, page: number, perPage: number) {
  return { page, per_page: perPage, total, total_pages: Math.max(1, Math.ceil(total / perPage)) }
}

/** Paginasi di-memory untuk list yang service-nya mengembalikan array penuh
 * (E08 listRegistrations, E11 listMyCertificates — service tanpa limit/offset).
 * E01 + daftar publik memakai limit/offset + countEvents di SQL (bukan ini). */
function paginate<T>(items: T[], page: number, perPage: number): { data: T[]; meta: { page: number; per_page: number; total: number; total_pages: number } } {
  const total = items.length
  const start = (page - 1) * perPage
  return { data: items.slice(start, start + perPage), meta: pageMeta(total, page, perPage) }
}

// --- Snake_case KELUAR (kontrak OpenAPI §3) ---------------------------------
// Service mengembalikan camelCase (jamMulai, kodeVerifikasi, ...); HTTP API
// memakai snake_case (test menegaskan `jam_mulai`, `kode_verifikasi`,
// `event_id`, `registered_at`). Pemetaan di sini, satu tempat.
function toSnakeEvent(e: EventOut) {
  // Jam dikembalikan HH:MM (bukan HH:MM:SS dari kolom TIME) — echo create
  // harus sama dengan input (E02: jam_mulai '10:00', bukan '10:00:00').
  const jam = (s: string): string => s.slice(0, 5)
  return {
    id: e.id, judul: e.judul, deskripsi: e.deskripsi,
    poster_url: e.posterUrl, penyelenggara_id: e.penyelenggaraId,
    ruangan_id: e.ruanganId, lokasi_teks: e.lokasiTeks, tanggal: e.tanggal,
    jam_mulai: jam(e.jamMulai), jam_selesai: jam(e.jamSelesai), kuota: e.kuota,
    status: e.status, terdaftar: e.terdaftar, hadir: e.hadir,
    waiting_list: e.waitingList, sisa_kuota: e.sisaKuota,
    created_at: e.createdAt, updated_at: e.updatedAt,
  }
}
function toSnakeEventDetail(e: EventDetailOut) {
  return { ...toSnakeEvent(e), registrasi_saya: e.registrasiSaya }
}
function toSnakeRegistrasi(r: RegistrasiOut) {
  return {
    id: r.id, event_id: r.eventId, mahasiswa_id: r.mahasiswaId,
    // `nama_mahasiswa` = alias `nama_peserta` (walkthrough 28 Nov D11):
    // dashboard panitia (OrganizerDashboard + tipe RegistrasiEvent
    // frontend) membaca `nama_mahasiswa` — tanpa alias ini nama selalu
    // tampil "Nama tidak tersedia" walau join service mengembalikannya.
    // Aditif: `nama_peserta` tetap ada, kontrak lama tidak berubah.
    nama_peserta: r.namaPeserta, nama_mahasiswa: r.namaPeserta, status: r.status,
    registered_at: r.registeredAt, posisi_antrean: r.posisiAntrean,
  }
}
function toSnakeSertifikat(c: SertifikatOut) {
  return {
    id: c.id, registrasi_id: c.registrasiId, event_id: c.eventId,
    kode_verifikasi: c.kodeVerifikasi, file_url: c.fileUrl,
    nama_peserta: c.namaPeserta, nama_event: c.namaEvent,
    diterbitkan_at: c.diterbitkanAt,
  }
}
function toSnakeQrToken(q: QrTokenOut) {
  return {
    id: q.id, event_id: q.eventId, token: q.token,
    berlaku_dari: q.berlakuDari, berlaku_sampai: q.berlakuSampai, status: q.status,
  }
}
function toSnakePresensi(p: PresensiOut) {
  return {
    id: p.id, registrasi_id: p.registrasiId, event_id: p.eventId,
    mahasiswa_id: p.mahasiswaId, metode: p.metode, waktu_scan: p.waktuScan,
  }
}
function toSnakeRekap(r: EventRecap) {
  return {
    event_id: r.eventId, judul: r.judul, kuota: r.kuota,
    terdaftar: r.terdaftar, hadir: r.hadir, waiting_list: r.waitingList,
    batal: r.batal, sisa_kuota: r.sisaKuota, sertifikat_terbit: r.sertifikatTerbit,
    pendaftar: r.pendaftar.map((x) => ({
      registrasi_id: x.registrasiId, nama_peserta: x.namaPeserta,
      // Alias `nama_mahasiswa` — sama seperti toSnakeRegistrasi (D11).
      nama_mahasiswa: x.namaPeserta,
      status: x.status, registered_at: x.registeredAt,
    })),
    sertifikat: r.sertifikat.map((x) => ({
      id: x.id, nama_peserta: x.namaPeserta, kode_verifikasi: x.kodeVerifikasi,
      diterbitkan_at: x.diterbitkanAt,
    })),
  }
}
function toSnakeIssueResult(r: IssueCertificatesResult) {
  return {
    diterbitkan: r.diterbitkan.map(toSnakeSertifikat),
    // `sertifikat` = alias daftar yang diterbitkan — test E12 membaca
    // `d.sertifikat` (atau array langsung); tanpa alias ini test membaca
    // `[d]` (objek utuh) dan kode_verifikasi-nya undefined.
    sertifikat: r.diterbitkan.map(toSnakeSertifikat),
    sudah_ada: r.sudahAda,
    gagal: r.gagal.map((g) => ({ registrasi_id: g.registrasiId, error: g.error })),
  }
}

/** Kode manual 6 karakter, tanpa huruf ambigu 0/O/1/I/L (§2i butir 7). */
const KODE_MANUAL_RE = /^[A-HJ-KM-NP-Z2-9]{6}$/

// ---------------------------------------------------------------------------
// Skema TypeBox (OpenAPI §3 + fondasi §1.3.5 + database-schema.sql)
// ---------------------------------------------------------------------------

const Uuid = t.String({ format: 'uuid' })
const DateStr = t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }) // YYYY-MM-DD
const TimeStr = t.String({ pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }) // HH:mm

const EventStatus = t.Union([
  t.Literal('draft'),
  t.Literal('publikasi'),
  t.Literal('berlangsung'),
  t.Literal('selesai'),
  t.Literal('dibatalkan'),
])

const RegistrasiStatus = t.Union([
  t.Literal('terdaftar'),
  t.Literal('waiting_list'),
  t.Literal('batal'),
  t.Literal('hadir'),
])

const IdParams = t.Object({ id: Uuid })

const PaginationQuery = t.Object({
  page: t.Optional(t.Integer({ minimum: 1, default: 1 })),
  // per_page > 100 DIPOTONG jadi 100 di handler (bukan error) — OpenAPI §1.5.
  per_page: t.Optional(t.Integer({ minimum: 1, default: 20 })),
})

const ListEventsQuery = t.Object({
  status: t.Optional(EventStatus),
  tanggal_dari: t.Optional(DateStr),
  tanggal_sampai: t.Optional(DateStr),
  page: t.Optional(t.Integer({ minimum: 1, default: 1 })),
  per_page: t.Optional(t.Integer({ minimum: 1, default: 20 })),
})

const ListPublicEventsQuery = t.Object({
  tanggal_dari: t.Optional(DateStr),
  tanggal_sampai: t.Optional(DateStr),
  page: t.Optional(t.Integer({ minimum: 1, default: 1 })),
  per_page: t.Optional(t.Integer({ minimum: 1, default: 20 })),
})

const ListRegistrationsQuery = t.Object({
  status: t.Optional(RegistrasiStatus),
  page: t.Optional(t.Integer({ minimum: 1, default: 1 })),
  per_page: t.Optional(t.Integer({ minimum: 1, default: 20 })),
})

const RekapQuery = t.Object({
  format: t.Optional(t.Union([t.Literal('json'), t.Literal('csv')])),
})

/** E13 — unduh: default JSON (C3/OpenAPI §3), `?format=pdf` streaming PDF. */
const UnduhQuery = t.Object({
  format: t.Optional(t.Union([t.Literal('json'), t.Literal('pdf')])),
})

/** E02 — EventCreate (OpenAPI §3). jam_selesai > jam_mulai dicek service + CHECK DB. */
const EventCreateBody = t.Object({
  judul: t.String({ minLength: 1, maxLength: 300 }),
  deskripsi: t.Optional(t.String({ maxLength: 5000 })),
  poster_url: t.Optional(t.String({ format: 'uri', maxLength: 500 })),
  ruangan_id: t.Optional(t.Union([Uuid, t.Null()])),
  lokasi_teks: t.Optional(t.String({ maxLength: 300 })),
  tanggal: DateStr,
  jam_mulai: TimeStr,
  jam_selesai: TimeStr,
  kuota: t.Integer({ minimum: 1, maximum: 10000 }),
})

/**
 * E04 — ubah event (sebelum berlangsung). `status` untuk membatalkan
 * (draft/publikasi -> dibatalkan), menarik kembali (publikasi -> draft),
 * MEMULAI acara (publikasi -> berlangsung — tombol "Mulai acara" dashboard
 * panitia, walkthrough 28 Nov D1: skema lama hanya draft|dibatalkan
 * sehingga Elysia menolak 'berlangsung'/'selesai' dengan
 * "must be equal to constant"), atau menutup acara (berlangsung ->
 * selesai — tombol "Selesaikan acara"). Transisi lain ditolak service
 * dengan 409 CONFLICT_DETECTED. Publikasi memakai E05, bukan PATCH ini.
 */
const EventUpdateBody = t.Object({
  judul: t.Optional(t.String({ minLength: 1, maxLength: 300 })),
  deskripsi: t.Optional(t.String({ maxLength: 5000 })),
  poster_url: t.Optional(t.String({ format: 'uri', maxLength: 500 })),
  ruangan_id: t.Optional(t.Union([Uuid, t.Null()])),
  lokasi_teks: t.Optional(t.String({ maxLength: 300 })),
  tanggal: t.Optional(DateStr),
  jam_mulai: t.Optional(TimeStr),
  jam_selesai: t.Optional(TimeStr),
  kuota: t.Optional(t.Integer({ minimum: 1, maximum: 10000 })),
  status: t.Optional(t.Union([t.Literal('draft'), t.Literal('berlangsung'), t.Literal('selesai'), t.Literal('dibatalkan')])),
})

/**
 * E09 — presensi. Isi token_qr ATAU kode_manual (salah satu wajib — dicek
 * handler, karena TypeBox tidak menyatakan "salah satu wajib" sebersih ini).
 * Bila keduanya diisi, token_qr diutamakan dan kode_manual diabaikan.
 * kode_manual HARUS sudah UPPERCASE dari klien — huruf kecil ('abcdef')
 * adalah format salah -> 400 (E09); handler TIDAK auto-uppercase sebelum
 * validasi (klaim sebaliknya di komentar lama ini SALAH dan dihapus
 * rekonsiliasi 25 Nov 2026 — test menegaskan lowercase -> 400).
 * registrasi_id: wajib bila pemanggil panitia (dicek handler); bila pemanggil
 * mahasiswa, opsional — service memakai registrasi milik sesi itu.
 */
const PresensiBody = t.Object({
  token_qr: t.Optional(t.String({ minLength: 1, maxLength: 128 })),
  kode_manual: t.Optional(t.String({ minLength: 1, maxLength: 6 })),
  registrasi_id: t.Optional(Uuid),
})

/**
 * Skema respons E08/E14 + alias `nama_mahasiswa` (walkthrough 28 Nov D11).
 * Elysia men-strip field respons yang tidak dideklarasikan di skema
 * (probe 28 Nov dengan Elysia proyek: field ekstra hilang dari body) —
 * jadi alias dari toSnake* di atas TIDAK AKAN sampai ke klien bila skema
 * tetap `Registrasi` / `EventRekap` dari lib/response-schemas. Skema
 * bersama itu di luar modul ini, jadi perluasan didefinisikan lokal di
 * sini: spread properti skema impor + satu field aditif. `nama_peserta`
 * tetap ada; bila koordinator memindahkan alias ke skema bersama, hapus
 * perluasan lokal ini dan pakai skema impor lagi.
 */
const NamaNullable = t.Union([t.String(), t.Null()])

const RegistrasiApi = t.Object({
  ...Registrasi.properties,
  nama_mahasiswa: NamaNullable,
})

const RekapPendaftarApi = t.Object({
  registrasi_id: t.String(),
  nama_peserta: NamaNullable,
  nama_mahasiswa: NamaNullable,
  status: RegistrasiStatus,
  registered_at: NamaNullable,
})

const EventRekapApi = t.Object({
  ...EventRekap.properties,
  pendaftar: t.Array(RekapPendaftarApi),
})

// ---------------------------------------------------------------------------
// Plugin 1 — E01–E10, E12, E14 (prefix /api/v1/events, WAJIB login)
// ---------------------------------------------------------------------------

export const eventRoutes = new Elysia({ name: 'event-routes', prefix: '/api/v1/events' })
  .use(auth)
  // Macro guard peran `role` didefinisikan SATU KALI di core/auth.ts (plugin
  // auth yang sudah di-.use() di atas) — JANGAN definisikan lagi di sini:
  // dua definisi membuat Elysia rc.4 melempar "Macro role can be only
  // define once" saat eventModule menggabungkan plugin-plugin modul ini.
  // Guard per modul, schema 'merge' (padanan rc.4 dari 'standalone' 1.x —
  // lihat header). Route publik TIDAK ada di plugin ini (lihat publicEventRoutes).
  .guard({ schema: 'merge' }, (app) =>
    app
      // E01 — daftar event. Draft hanya untuk panitianya (disaring service).
      .get(
        '/',
        {
          role: ALL_ROLES,
          query: ListEventsQuery,
          detail: { summary: 'Daftar event', tags: ['Event'] },
          response: { 200: PagedEnvelope(Event) },
        },
        async ({ user, activeRole, query }) => {
          const actor = toActor(user, activeRole)
          const page = query.page ?? 1
          const perPage = Math.min(query.per_page ?? 20, 100)
          const filter = {
            caller: actor,
            status: query.status,
            tanggalDari: query.tanggal_dari,
            tanggalSampai: query.tanggal_sampai,
          }
          const [items, total] = await Promise.all([
            eventService.listEvents({ ...filter, limit: perPage, offset: (page - 1) * perPage }),
            eventService.countEvents(filter),
          ])
          return { data: items.map(toSnakeEvent), meta: pageMeta(total, page, perPage) }
        })
      // E02 — panitia buat event (draft). 201.
      .post(
        '/',
        {
          role: PANITIA_ROLES,
          body: EventCreateBody,
          detail: { summary: 'Panitia buat event', tags: ['Event'] },
          response: { 429: ErrorResponse,  201: DataEnvelope(Event) },
        },
        async ({ user, activeRole, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'event-buat')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pembuatan event, coba lagi sebentar.'))
          }
          // Idempotency-Key diterima lalu diabaikan: service tidak punya store
          // idempotency (GAP — lihat header). Double-create membuat dua draft.
          const result = await eventService.createEvent(toActor(user, activeRole), {
            judul: body.judul,
            deskripsi: body.deskripsi ?? null,
            posterUrl: body.poster_url ?? null,
            ruanganId: body.ruangan_id ?? null,
            lokasiTeks: body.lokasi_teks ?? null,
            tanggal: body.tanggal,
            jamMulai: body.jam_mulai,
            jamSelesai: body.jam_selesai,
            kuota: body.kuota,
          })
          set.status = 201
          return { data: toSnakeEvent(result) }
        })
      // E03 — detail event + kuota tersisa + status registrasi saya.
      .get(
        '/:id',
        {
          role: ALL_ROLES,
          params: IdParams,
          detail: { summary: 'Detail event', tags: ['Event'] },
          response: { 200: DataEnvelope(EventDetail) },
        },
        async ({ user, activeRole, params }) => {
          const actor = toActor(user, activeRole)
          // roles diteruskan agar detail bisa menyembunyikan draft dari
          // non-pemilik (E03 IDOR) — Super Admin tetap boleh melihat draft.
          const result = await eventService.getEventDetail(params.id, { userId: actor.userId, roles: actor.roles })
          return { data: toSnakeEventDetail(result) }
        })
      // E04 — ubah event (sebelum berlangsung); batalkan -> notifikasi (service).
      .patch(
        '/:id',
        {
          role: PANITIA_ROLES,
          params: IdParams,
          body: EventUpdateBody,
          detail: { summary: 'Ubah event', tags: ['Event'] },
          response: { 429: ErrorResponse,  200: DataEnvelope(Event) },
        },
        async ({ user, activeRole, params, body, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'event-ubah')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak perubahan event, coba lagi sebentar.'))
          }
          const result = await eventService.updateEvent(toActor(user, activeRole), params.id, {
            judul: body.judul,
            deskripsi: body.deskripsi,
            posterUrl: body.poster_url,
            ruanganId: body.ruangan_id,
            lokasiTeks: body.lokasi_teks,
            tanggal: body.tanggal,
            jamMulai: body.jam_mulai,
            jamSelesai: body.jam_selesai,
            kuota: body.kuota,
            status: body.status,
          })
          return { data: toSnakeEvent(result) }
        })
      // E05 — publish: draft -> publikasi (cek bentrok diulang service).
      .post(
        '/:id/publish',
        {
          role: PANITIA_ROLES,
          params: IdParams,
          detail: { summary: 'Publikasikan event', tags: ['Event'] },
          response: { 429: ErrorResponse,  200: DataEnvelope(Event) },
        },
        async ({ user, activeRole, params, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'event-publish')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak publikasi event, coba lagi sebentar.'))
          }
          const result = await eventService.publishEvent(toActor(user, activeRole), params.id)
          return { data: toSnakeEvent(result) }
        })
      // E06 — registrasi. Penuh -> waiting_list OTOMATIS (201, bukan error).
      // Idempotency-Key dianjurkan (klik ganda tidak membuat 2 baris).
      .post(
        '/:id/registrasi',
        {
          role: MAHASISWA_ROLES,
          params: IdParams,
          detail: {
            summary: 'Daftar event (kuota / waiting list otomatis)',
            tags: ['Event'],
            description:
              'Throttle tulis per-user (putaran 10): maks 100 pendaftaran/menit/user — selebihnya 429 RATE_LIMITED.',
          },
          response: { 201: DataEnvelope(RegistrasiDibuat), 429: ErrorResponse },
        },
        async ({ user, activeRole, params, headers, set, request, status }) => {
          // RENDAH-9 (putaran 12): replay Idempotency-Key dicek SEBELUM
          // throttle — replay sah mengembalikan hasil cache tanpa memakan
          // slot tulis (pola yang sama seperti B05/C102).
          const idemKey = headers['idempotency-key'] as string | undefined
          if (idemKey) {
            const hit = await idempotencyGet('event-register', user.id, params.id, idemKey)
            if (hit) {
              const replay = hit.body as { registrasi: RegistrasiOut; posisiAntrean: number | null }
              set.status = 201
              return { data: { ...toSnakeRegistrasi(replay.registrasi), posisi_antrean: replay.posisiAntrean } }
            }
          }
          // Throttle tulis per-user — SEBELUM service (dan sebelum
          // mahasiswaIdOf): banjir pendaftaran dari satu user ditahan 429.
          const throttle = takeWriteSlot(user.id, 'registrasi-event')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pendaftaran event, coba lagi sebentar.'))
          }
          const actor = toActor(user, activeRole)
          // Idempotency-Key (P-API-07): kunci yang sama oleh user yang sama
          // pada event yang sama mengulang HASIL PERTAMA (201 + id yang sama),
          // bukan 409 — klaim kunci berjalan DI DALAM transaksi yang sama
          // dengan INSERT registrasi di service.registerForEvent (pola C102,
          // putaran 9, E06): klaim + INSERT + isi replay commit/rollback
          // BERSAMA, jadi tidak ada lagi PUT best-effort pasca-commit di sini
          // (pola lama: PUT pemenang yang telat/gagal membuat yang kalah /
          // retry mendapat 409 DUPLICATE padahal sudah terdaftar).
          const mahasiswaId = await mahasiswaIdOf(actor.userId)
          const result = await eventService.registerForEvent(actor, params.id, mahasiswaId, idemKey)
          set.status = 201
          return { data: { ...toSnakeRegistrasi(result.registrasi), posisi_antrean: result.posisiAntrean } }
        })
      // E07 — batalkan pendaftaran saya (terdaftar/waiting_list -> batal).
      // Promosi waiting list otomatis + notifikasi dikerjakan service.
      .delete(
        '/:id/registrasi',
        {
          role: MAHASISWA_ROLES,
          params: IdParams,
          detail: { summary: 'Batalkan pendaftaran saya', tags: ['Event'] },
          response: { 429: ErrorResponse,  200: DataEnvelope(RegistrasiDibatalkan) },
        },
        async ({ user, activeRole, params, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'registrasi-batal')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pembatalan pendaftaran, coba lagi sebentar.'))
          }
          const actor = toActor(user, activeRole)
          const mahasiswaId = await mahasiswaIdOf(actor.userId)
          const result = await eventService.cancelRegistration(actor, params.id, mahasiswaId)
          // Data diratakan seperti E06: test menegaskan d.status = 'batal'.
          return {
            data: {
              ...toSnakeRegistrasi(result.registrasi),
              dipromosikan: result.dipromosikan
                ? {
                    registrasi_id: result.dipromosikan.registrasiId,
                    mahasiswa_id: result.dipromosikan.mahasiswaId,
                    user_id: result.dipromosikan.userId,
                  }
                : null,
            },
          }
        })
      // E08 — daftar pendaftar + hitung real-time (panitia pembuat + admin jurusan baca).
      .get(
        '/:id/registrasi',
        {
          role: PANITIA_READ_ROLES,
          params: IdParams,
          query: ListRegistrationsQuery,
          detail: { summary: 'Daftar pendaftar event', tags: ['Event'] },
          response: { 200: PagedEnvelope(RegistrasiApi) },
        },
        async ({ user, activeRole, params, query }) => {
          const all = await eventService.listRegistrations(toActor(user, activeRole), params.id)
          const filtered = query.status ? all.filter((r) => r.status === query.status) : all
          const page = query.page ?? 1
          const perPage = Math.min(query.per_page ?? 20, 100)
          const { data, meta } = paginate(filtered.map(toSnakeRegistrasi), page, perPage)
          return { data, meta }
        })
      // E09 — presensi QR / kode manual. Rate limit 30/menit per pengguna (§5.4).
      // token_qr dan kode_manual memakai SATU validasi yang sama di service (§2i).
      .post(
        '/:id/presensi',
        {
          role: PRESENSI_ROLES,
          params: IdParams,
          body: PresensiBody,
          response: { 200: DataEnvelope(Presensi), 429: ErrorResponse },
          // Rate limit SEBELUM handler (mencegah scan ganda tak sengaja).
          beforeHandle({ user, request, set, status }) {
            const u = user as { id?: string } | undefined
            const check = takeFromWindow(`presensi:${u?.id ?? clientIp(request)}`, 30, 60_000)
            if (!check.allowed) {
              set.headers['retry-after'] = String(check.retryAfterSec)
              return status(429, rateLimitedResponseBody(request, 'Terlalu banyak presensi, coba lagi sebentar.'))
            }
          },
          detail: { summary: 'Presensi QR / kode manual', tags: ['Event'] },
        },
        async ({ user, activeRole, params, body }) => {
          const actor = toActor(user, activeRole)
          const tokenQr = body.token_qr?.trim() || undefined
          // Format kode manual dicek pada input ASLI (sebelum uppercase):
          // 'abcdef' (huruf kecil) adalah format salah -> 400, bukan token
          // tak dikenal -> 409 (E09 "kode_manual format salah").
          const kodeManualRaw = !tokenQr ? body.kode_manual?.trim() || undefined : undefined
          const kodeManual = kodeManualRaw?.toUpperCase()
          if (!tokenQr && !kodeManual) {
            throw new AppError(400, 'VALIDATION_ERROR', 'Isi token_qr atau kode_manual')
          }
          if (kodeManualRaw && !KODE_MANUAL_RE.test(kodeManualRaw)) {
            throw new AppError(
              400,
              'VALIDATION_ERROR',
              'kode_manual harus 6 karakter alfanumerik tanpa 0/O/1/I/L',
            )
          }
          // IDOR presensi: panitia lain dicek SEBELUM registrasi_id wajib —
          // tanpa ini panitia lain mendapat 400 (registrasi_id hilang), bukan
          // 404 (E09 IDOR).
          const isPanitia = actor.roleAktif === 'panitia_event' || actor.roleAktif === 'super_admin'
          if (isPanitia) {
            await eventService.assertPanitiaOwnsEvent(actor, params.id)
          }
          if (
            (actor.roleAktif === 'panitia_event' || actor.roleAktif === 'super_admin') &&
            !body.registrasi_id
          ) {
            throw new AppError(
              400,
              'VALIDATION_ERROR',
              'registrasi_id wajib bila presensi dicatat panitia',
            )
          }
          // mahasiswaId: mode self (mahasiswa) = dari sesi; mode panitia =
          // dari registrasi_id yang wajib diisi (sudah divalidasi di atas).
          let mahasiswaId: string
          if (isPanitia) {
            const byRegistrasi = await eventService.getMahasiswaIdByRegistrasi(body.registrasi_id as string)
            if (!byRegistrasi) throw notFound('Pendaftaran')
            mahasiswaId = byRegistrasi
          } else {
            mahasiswaId = await mahasiswaIdOf(actor.userId)
          }
          const result = await eventService.recordAttendance({
            eventId: params.id,
            code: (tokenQr ?? kodeManual) as string,
            mahasiswaId,
            dicatatOleh: actor,
            metode: tokenQr ? 'qr_scan' : 'kode_manual_demo',
          })
          return { data: toSnakePresensi(result) }
        })
      // E10 — baca token QR event (READ-ONLY, putaran 11 RENDAH-1: GET
      // tidak lagi membuat token + audit; token dibuat lewat POST di bawah).
      // Panitia pembuat + admin jurusan baca.
      .get(
        '/:id/qr-token',
        {
          role: PANITIA_READ_ROLES,
          params: IdParams,
          detail: { summary: 'Baca token QR event (read-only)', tags: ['Event'] },
          response: { 200: DataEnvelope(QrToken), 404: ErrorResponse },
        },
        async ({ user, activeRole, params }) => {
          const result = await eventService.getQrToken(toActor(user, activeRole), params.id)
          return { data: toSnakeQrToken(result) }
        })
      // E10-live — baca token QR untuk PRESENSI (putaran perbaikan 2):
      // /attend?event=<id> menampilkan kode acara yang sedang berlangsung
      // untuk SEMUA peran yang login (bukan hanya penyelenggara). Gerbangnya
      // status `berlangsung` (service): sebelum mulai / sesudah selesai ->
      // 404, jadi /attend tetap "Belum ada kode QR" di luar acara. Membaca
      // kode tidak sama dengan check-in — recordAttendance tetap menegakkan
      // registrasi + jendela + token aktif.
      .get(
        '/:id/qr-token-live',
        {
          role: ALL_ROLES,
          params: IdParams,
          detail: { summary: 'Baca token QR event yang sedang berlangsung (untuk /attend)', tags: ['Event'] },
          response: { 200: DataEnvelope(QrToken), 404: ErrorResponse },
        },
        async ({ user, activeRole, params }) => {
          const result = await eventService.getQrTokenForAttendance(toActor(user, activeRole), params.id)
          return { data: toSnakeQrToken(result) }
        })
      // E10b — buat token QR event (POST, putaran 11 RENDAH-1; putaran 12
      // RENDAH-7): 200 bila token aktif sudah ada (tidak membuat baru),
      // 201 bila baru dibuat. Hanya panitia pembuat (+ super_admin); admin
      // jurusan baca saja (GET) dan tidak boleh membuat token. Cek token
      // yang ada DULU (read-only, tanpa throttle): 200 bukan tulis, jadi
      // tidak memakan slot throttle — throttle hanya untuk pembuatan baru.
      .post(
        '/:id/qr-token',
        {
          role: PANITIA_ROLES,
          params: IdParams,
          detail: { summary: 'Buat token QR event (200 bila sudah ada, 201 bila baru)', tags: ['Event'] },
          response: { 200: DataEnvelope(QrToken), 201: DataEnvelope(QrToken), 404: ErrorResponse, 409: ErrorResponse, 429: ErrorResponse },
        },
        async ({ user, activeRole, params, set, request, status }) => {
          const actor = toActor(user, activeRole)
          try {
            const existing = await eventService.getQrToken(actor, params.id)
            return { data: toSnakeQrToken(existing) }
          } catch (e) {
            if (!(e instanceof AppError) || e.status !== 404) throw e
            // 404 = belum ada token aktif (atau event tidak ada — create
            // di bawah yang membedakan: event hilang -> 404 lagi dari sana).
          }
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'qr-token')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pembuatan token QR, coba lagi sebentar.'))
          }
          const { token, created } = await eventService.createQrToken(actor, params.id)
          // Putaran 13 (item 7): 201 hanya bila token BARU dibuat; balapan
          // paralel yang kalah (token pemenang sudah ada) -> 200 + token sama.
          set.status = created ? 201 : 200
          return { data: toSnakeQrToken(token) }
        })
      // E10c — rotate token QR (putaran 12, RENDAH-7): token aktif lama
      // langsung kedaluwarsa, token baru dibuat (201). Hanya panitia
      // pembuat (+ super_admin). Throttle sama seperti POST qr-token.
      .post(
        '/:id/qr-token/rotate',
        {
          role: PANITIA_ROLES,
          params: IdParams,
          detail: { summary: 'Rotate token QR event (token lama kedaluwarsa, token baru dibuat)', tags: ['Event'] },
          response: { 201: DataEnvelope(QrToken), 404: ErrorResponse, 409: ErrorResponse, 429: ErrorResponse },
        },
        async ({ user, activeRole, params, set, request, status }) => {
          const throttle = takeWriteSlot(user.id, 'qr-token')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pembuatan token QR, coba lagi sebentar.'))
          }
          const result = await eventService.rotateQrToken(toActor(user, activeRole), params.id)
          set.status = 201
          return { data: toSnakeQrToken(result) }
        })
      // E10d — revoke token QR (putaran 12, RENDAH-7): cabut token aktif
      // (status 'dicabut'); GET sesudahnya -> 404. Hanya panitia pembuat
      // (+ super_admin). Throttle sama seperti POST qr-token.
      .post(
        '/:id/qr-token/revoke',
        {
          role: PANITIA_ROLES,
          params: IdParams,
          detail: { summary: 'Cabut token QR event aktif', tags: ['Event'] },
          response: { 200: DataEnvelope(QrToken), 404: ErrorResponse, 409: ErrorResponse, 429: ErrorResponse },
        },
        async ({ user, activeRole, params, set, request, status }) => {
          const throttle = takeWriteSlot(user.id, 'qr-token')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak pembuatan token QR, coba lagi sebentar.'))
          }
          const actor = toActor(user, activeRole)
          const active = await eventService.getQrToken(actor, params.id)
          const result = await eventService.revokeQrToken(actor, params.id, active.id)
          return { data: toSnakeQrToken(result) }
        })
      // E12 — terbitkan sertifikat untuk semua `hadir` yang belum punya
      // sertifikat. Gerbang `hadir` ditegakkan service (+ trigger DB, §2i).
      .post(
        '/:id/sertifikat/terbitkan',
        {
          role: PANITIA_ROLES,
          params: IdParams,
          detail: { summary: 'Terbitkan sertifikat untuk yang hadir', tags: ['Event'] },
          response: { 429: ErrorResponse,  200: DataEnvelope(IssueResult) },
        },
        async ({ user, activeRole, params, set, request, status }) => {
          // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
          const throttle = takeWriteSlot(user.id, 'sertifikat-terbitkan')
          if (!throttle.allowed) {
            set.headers['retry-after'] = String(throttle.retryAfterSec)
            return status(429, rateLimitedResponseBody(request, 'Terlalu banyak penerbitan sertifikat, coba lagi sebentar.'))
          }
          // Idempotency-Key diabaikan (GAP — lihat header): aman karena
          // terbit ulang melewati registrasi yang sudah punya sertifikat.
          const result = await eventService.issueCertificatesForEvent(toActor(user, activeRole), params.id)
          return { data: toSnakeIssueResult(result) }
        })
      // E14 — rekap Terdaftar / Hadir / Waiting List + sertifikat terbit (panitia pembuat + admin jurusan baca).
      // ?format=csv -> file CSV (Content-Disposition attachment); default JSON.
      .get(
        '/:id/rekap',
        {
          role: PANITIA_READ_ROLES,
          params: IdParams,
          query: RekapQuery,
          detail: { summary: 'Rekap event (+ export CSV)', tags: ['Event'] },
          // ?format=csv men-stream CSV (Response mentah, tanpa validasi);
          // skema di sini untuk JSON default.
          response: { 200: DataEnvelope(EventRekapApi) },
        },
        async ({ user, activeRole, params, query }) => {
          const actor = toActor(user, activeRole)
          const recap = await eventService.getEventRecap(actor, params.id)
          if (query.format === 'csv') {
            // Response mentah dilewatkan Elysia tanpa validasi (probe 26 Nov).
            // Cast hanya supaya typecheck lolos: Promise<Response | {data}>
            // tidak bisa di-assign ke Promise<Response> | Promise<{data}>
            // (invariansi Promise di TS) — nilai runtime tetap Response CSV.
            return new Response(eventService.buildRecapCsv(recap), {
              headers: {
                'content-type': 'text/csv; charset=utf-8',
                'content-disposition': `attachment; filename="rekap-${params.id}.csv"`,
                'cache-control': 'private, no-store',
              },
            }) as unknown as { data: unknown }
          }
          return { data: toSnakeRekap(recap) }
        }),
  )
  .as('plugin')

// ---------------------------------------------------------------------------
// Plugin 2 — E11 + E13 (prefix /api/v1/sertifikat, WAJIB login)
// ---------------------------------------------------------------------------

export const certificateRoutes = new Elysia({ name: 'event-sertifikat', prefix: '/api/v1/sertifikat' })
  .use(auth)
  // Macro `role` dari core/auth.ts (lihat eventRoutes di atas) — jangan definisikan lagi.
  .guard({ schema: 'merge' }, (app) =>
    app
      // E11 — sertifikat saya (yang sudah terbit).
      .get(
        '/me',
        {
          role: MAHASISWA_ROLES,
          query: PaginationQuery,
          detail: { summary: 'Sertifikat saya', tags: ['Event'] },
          response: { 200: PagedEnvelope(Sertifikat) },
        },
        async ({ user, activeRole, query }) => {
          const actor = toActor(user, activeRole)
          const mahasiswaId = await mahasiswaIdOf(actor.userId)
          const all = await eventService.listMyCertificates(mahasiswaId)
          const page = query.page ?? 1
          const perPage = Math.min(query.per_page ?? 20, 100)
          const { data, meta } = paginate(all.map(toSnakeSertifikat), page, perPage)
          return { data, meta }
        })
      // E11b — sertifikat event yang saya selenggarakan (putaran perbaikan
      // 2): panitia (+ Super Admin) membuka /event/sertifikat tanpa 403.
      // Panitia hanya melihat sertifikat event miliknya; Super Admin
      // melihat semuanya. Peran lain tetap 403 di guard — frontend
      // menampilkan pesan peran yang jelas tanpa memanggil endpoint ini.
      .get(
        '/panitia',
        {
          role: PANITIA_ROLES,
          query: PaginationQuery,
          detail: { summary: 'Sertifikat event yang saya selenggarakan', tags: ['Event'] },
          response: { 200: PagedEnvelope(Sertifikat) },
        },
        async ({ user, activeRole, query }) => {
          const actor = toActor(user, activeRole)
          const all = await eventService.listCertificatesForOrganizer(actor)
          const page = query.page ?? 1
          const perPage = Math.min(query.per_page ?? 20, 100)
          const { data, meta } = paginate(all.map(toSnakeSertifikat), page, perPage)
          return { data, meta }
        })
      // E13 — unduh sertifikat. DEFAULT JSON {data: Sertifikat} (C3/OpenAPI
      // §3 — test E13 menegaskan file_url + kode_verifikasi); `?format=pdf`
      // men-stream PDF (panduan §2i butir 5 + frontend MyCertificates).
      // Hanya pemilik / panitia pembuat; di luar itu service 404 (mahasiswa
      // lain) atau 403 (dosen) — lihat asumsi C2.
      .get(
        '/:id/unduh',
        {
          role: SERTIFIKAT_READ_ROLES,
          params: IdParams,
          query: UnduhQuery,
          detail: { summary: 'Unduh sertifikat (JSON, ?format=pdf untuk PDF)', tags: ['Event'] },
          // ?format=pdf men-stream PDF (Response mentah, tanpa validasi);
          // skema di sini untuk JSON default.
          response: { 200: DataEnvelope(Sertifikat) },
        },
        async ({ user, activeRole, params, query }) => {
          const dl = await eventService.getCertificateDownload(toActor(user, activeRole), params.id)
          if (query.format === 'pdf') {
            // Lihat komentar cast di rekap di atas: Response mentah tanpa
            // validasi; cast hanya untuk typecheck (invariansi Promise).
            return streamFromMinio(dl.key, dl.mime, dl.filename) as unknown as { data: unknown }
          }
          return { data: toSnakeSertifikat(dl.sertifikat) }
        }),
  )
  .as('plugin')

// ---------------------------------------------------------------------------
// Plugin 3 — publik, TANPA login (prefix /api/v1)
// UC-06 verifikasi sertifikat + daftar event publik (OpenAPI §1/§9).
// Rate limit 60/menit/IP (§5.4) + 404 yang sama untuk kode tak dikenal.
// SENGAJA tanpa .use(auth): derive auth akan 401 bila tanpa cookie.
// ---------------------------------------------------------------------------

export const publicEventRoutes = new Elysia({ name: 'event-publik', prefix: '/api/v1' })
  // Rate limit publik untuk SEMUA route plugin ini (60/menit/IP).
  // PENTING: hook HARUS di dalam .guard() — .onBeforeHandle di level plugin
  // bocor ke route parent yang didaftarkan SETELAH .use(eventModule)
  // (library/academia/repository/e-learning/auth, app.ts) karena scoping
  // hook Elysia, sehingga 1 IP yang memakai >60 req/menit di semua modul
  // itu ikut 429. Di CI semua request test berbagi IP 'unknown' -> 51 test
  // gagal 429 (run 46026378960, 27 Nov 2026). Di dalam guard, limiter hanya
  // berlaku untuk 2 route publik ini (batas + pesan + perilaku tidak berubah).
  .guard(
    {
      schema: 'merge',
      beforeHandle: ({ request, set, status }) => {
        const check = takeFromWindow(`publik:${clientIp(request)}`, 60, 60_000)
        if (!check.allowed) {
          set.headers['retry-after'] = String(check.retryAfterSec)
          return status(429, rateLimitedResponseBody(request, 'Terlalu banyak permintaan, coba lagi sebentar.'))
        }
      },
    },
    (app) =>
    app
      // Daftar event publik — hanya publikasi/berlangsung/selesai, tanpa data pendaftar.
      .get(
        '/public/events',
        {
          query: ListPublicEventsQuery,
          detail: { summary: 'Daftar event publik (tanpa login)', tags: ['Publik'], security: [] },
          response: { 200: PagedEnvelope(Event) },
        },
        async ({ query }) => {
          const page = query.page ?? 1
          const perPage = Math.min(query.per_page ?? 20, 100)
          const filter = {
            caller: null,
            tanggalDari: query.tanggal_dari,
            tanggalSampai: query.tanggal_sampai,
          }
          const [items, total] = await Promise.all([
            eventService.listEvents({ ...filter, limit: perPage, offset: (page - 1) * perPage }),
            eventService.countEvents(filter),
          ])
          return { data: items.map(toSnakeEvent), meta: pageMeta(total, page, perPage) }
        })
      // UC-06 — verifikasi sertifikat publik. Hanya nama peserta + nama event
      // + status valid; TANPA NIM/email. Kode salah/cabut -> 404 yang sama (service).
      .get(
        '/verify/certificate/:kode',
        {
          params: t.Object({ kode: t.String({ minLength: 1, maxLength: 50 }) }),
          detail: { summary: 'Verifikasi sertifikat (publik, tanpa login)', tags: ['Publik'], security: [] },
          response: { 200: DataEnvelope(PublicVerification) },
        },
        async ({ params }) => {
          const v = await eventService.verifyCertificatePublic(params.kode.trim().toUpperCase())
          return { data: { nama_peserta: v.namaPeserta, nama_event: v.namaEvent, valid: v.valid, kode_verifikasi: v.kode } }
        }),
  )
  .as('plugin')
