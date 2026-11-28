// SuperPNJ — modules/event/service.ts — SERVICE Modul E: Event (E01–E14, UC-34–UC-38 + UC-06).
//
// Cakupan file ini: SERVICE + query + transaksi + audit saja. Routes (Elysia)
// milik agen lain — ia mengimpor fungsi dari file ini dan TIDAK menulis query
// sendiri. Guard/RBAC utama ada di route; service mengulang cek kepemilikan
// (penyelenggara / Super Admin) sebagai lapis kedua — guard bisa salah,
// service tidak boleh (pola panduan §3.2 keputusan 2).
//
// Kontrak yang ditegakkan di sini (panduan-implementasi-teknis §2i, §2j, §3.3;
// fondasi-sistem §1.3.5):
// - Kuota dihitung dari BARIS (`terdaftar` + `hadir`), bukan counter.
//   Pendaftar ke-101 saat kuota 100 -> `waiting_list` otomatis (bukan error).
//   Pembatalan -> waiting list teratas naik otomatis (urut `registered_at`)
//   + domain event untuk notifikasi Core.
// - Cek bentrok ruangan: pre-check SELECT atas SATU tabel bersama
//   `room_reservations` HANYA untuk pesan ramah + `alternatives[]`.
//   Penentunya adalah EXCLUDE constraint — INSERT reservasi yang bentrok
//   ditolak Postgres dengan 23P01 -> 409 CONFLICT_DETECTED (mapPgError).
//   JANGAN tulis ulang logika bentrok; `core/calendar.ts:isSlotFree` BELUM
//   ADA di repo (yang ada `core/reservations.ts`) — bila Core menyediakannya,
//   ganti `checkRoomConflict()` di bawah dengan pemanggilan itu.
// - Presensi E09: `{token_qr}` ATAU `{kode_manual}` melewati SATU validasi
//   yang sama (P0-06): token aktif + dalam masa berlaku + registrasi
//   `terdaftar` + event berlangsung (toleransi +-30 mnt) + belum pernah
//   hadir. Sukses -> `registrasi.status = hadir` + satu baris
//   `presensi_event` DALAM SATU transaksi. Scan kedua -> DUPLICATE 409.
// - Sertifikat: GERBANG DUA LAPIS (P0-07). Lapis 1: service menolak 422 INVALID_TRANSITION bila
//   status bukan `hadir`. Lapis 2: trigger DB `trg_sertifikat_hanya_hadir`
//   menolak INSERT kecuali `hadir`. Kode acak `SUPERPNJ-XXXX-XXXX`.
//   PDF di server TANPA Puppeteer (lihat internal/pdf.ts — pdf-lib belum
//   ter-install, jadi generator minimal tanpa dependensi), disimpan ke MinIO,
//   `sertifikat.file_url` = object key MinIO, unduh via streaming backend.
// - Verifikasi publik UC-06: hanya nama peserta + nama event + status valid
//   (TANPA NIM/email); 404 yang sama untuk kode yang tidak ada.
// - Audit: tiap mutasi menulis `audit_log` DALAM transaksi yang sama via
//   `core/audit.ts:writeAudit`.
// - Notifikasi: service HANYA menerbitkan domain event (internal/events.ts);
//   `notifikasi` ditulis oleh Core (L4). Bila pendengar Core belum ada,
//   event tidak berefek — perubahan status tetap terjadi.
//
// Pola DB: raw postgres.js via `getSql()` (sama seperti seluruh repo:
// `core/audit.ts`, `core/reservations.ts`, `core/auth.ts`). `getDb()`
// (Drizzle) tidak dipakai di mana pun di repo ini dan tidak ada file skema
// Drizzle — jadi tidak ada query Drizzle di sini. Pool maks. 5 (D-8,
// `core/db.ts`). Semua SELECT tanggal/jam memakai `::text` supaya tidak
// bergantung pada parsing `DATE`/`TIME` oleh driver.
//
// (DITUTUP rekonsiliasi 25 Nov 2026): blokir audit di atas SUDAH SELESAI —
// `core/audit.ts:writeAudit` kini INSERT ke kolom kanonik persis (aktor_id,
// aksi, entitas, entitas_id, modul, sebelum, sesudah, ip_address,
// user_agent). Service ini tetap memanggil writeAudit sesuai instruksi;
// JANGAN menulis audit dengan SQL sendiri (audit.ts adalah SATU-SATUNYA
// yang boleh INSERT ke audit_log).

import { getSql } from '../../core/db'
import { writeAudit } from '../../core/audit'
import {
  idempotencyClaimTx,
  idempotencyFillTx,
  idempotencyGet,
} from '../../core/idempotency'
import { sha256Hex } from '../../core/crypto'
import { deleteFromMinio, s3 } from '../../core/upload'
import { env } from '../../env'
import type { Role } from '../../core/auth'
import { AppError, mapPgError, notFound, roomConflict } from '../../errors'
import { emitDomainEvents, type DomainEvent } from './internal/events'
import { generateQrToken, generateVerificationCode, normalizeCode } from './internal/codes'
import { buildCertificatePdf } from './internal/pdf'

// ---------------------------------------------------------------------------
// Tipe publik
// ---------------------------------------------------------------------------

export type EventStatus = 'draft' | 'publikasi' | 'berlangsung' | 'selesai' | 'dibatalkan'
export type RegistrasiStatus = 'terdaftar' | 'waiting_list' | 'batal' | 'hadir'
export type PresensiMetode = 'qr_scan' | 'kode_manual_demo'

/** Aktor pemanggil — diisi route dari session (`core/auth.ts`). */
export interface Actor {
  userId: string
  nama: string | null
  /** Peran yang dimiliki; `roleAktif` (dari session) dipakai untuk audit bila ada. */
  roles: Role[]
  roleAktif?: Role
  ip?: string | null
}

export interface EventInput {
  judul: string
  deskripsi?: string | null
  posterUrl?: string | null
  ruanganId?: string | null
  lokasiTeks?: string | null
  tanggal: string // 'YYYY-MM-DD'
  jamMulai: string // 'HH:MM' atau 'HH:MM:SS'
  jamSelesai: string // 'HH:MM' atau 'HH:MM:SS'
  kuota: number
}

export interface EventUpdateInput {
  judul?: string
  deskripsi?: string | null
  posterUrl?: string | null
  ruanganId?: string | null
  lokasiTeks?: string | null
  tanggal?: string
  jamMulai?: string
  jamSelesai?: string
  kuota?: number
  /** Transisi status yang diizinkan di sini: publikasi->draft (tarik),
   *  draft/publikasi->dibatalkan, publikasi->berlangsung ("Mulai acara",
   *  walkthrough 28 Nov D1: route menolak 'berlangsung' sebelum perbaikan
   *  ini), berlangsung->selesai.
   *  draft->publikasi HARUS lewat publishEvent (cek bentrok + reservasi). */
  status?: 'draft' | 'berlangsung' | 'dibatalkan' | 'selesai'
}

export interface EventOut {
  id: string
  judul: string
  deskripsi: string | null
  posterUrl: string | null
  penyelenggaraId: string
  ruanganId: string | null
  lokasiTeks: string | null
  tanggal: string
  jamMulai: string
  jamSelesai: string
  kuota: number
  status: EventStatus
  terdaftar: number
  hadir: number
  waitingList: number
  sisaKuota: number
  createdAt: string | null
  updatedAt: string | null
}

export interface RegistrasiOut {
  id: string
  eventId: string
  mahasiswaId: string
  namaPeserta: string | null
  status: RegistrasiStatus
  registeredAt: string | null
  posisiAntrean: number | null // terisi bila waiting_list (1 = teratas)
}

export interface QrTokenOut {
  id: string
  eventId: string
  token: string // = kode manual 6 karakter (satu string untuk QR + ketikan)
  berlakuDari: string | null
  berlakuSampai: string | null
  status: 'aktif' | 'kedaluwarsa' | 'dicabut'
}

export interface PresensiOut {
  id: string
  registrasiId: string
  eventId: string
  mahasiswaId: string
  metode: PresensiMetode
  waktuScan: string | null
  sertifikatTerbitOtomatis: boolean
}

export interface SertifikatOut {
  id: string
  registrasiId: string
  eventId: string
  kodeVerifikasi: string
  fileUrl: string // object key MinIO (bucket env.minioBucket); unduh via streaming backend (E13)
  namaPeserta: string
  namaEvent: string
  diterbitkanAt: string | null
}

export interface CertificateDownload {
  key: string // object key MinIO -> route memanggil core/upload streamFromMinio
  filename: string
  mime: 'application/pdf'
  /** Sertifikat lengkap untuk respons JSON E13 (C3: default JSON, bukan PDF). */
  sertifikat: SertifikatOut
}

export interface PublicVerification {
  namaPeserta: string
  namaEvent: string
  valid: true
  /** Kode yang diverifikasi (echo, C4) — bukan data sensitif. */
  kode: string
}

export interface EventRecap {
  eventId: string
  judul: string
  kuota: number
  terdaftar: number
  hadir: number
  waitingList: number
  batal: number
  sisaKuota: number
  sertifikatTerbit: number
  pendaftar: Array<{ registrasiId: string; namaPeserta: string | null; status: RegistrasiStatus; registeredAt: string | null }>
  sertifikat: Array<{ id: string; namaPeserta: string; kodeVerifikasi: string; diterbitkanAt: string | null }>
}

// ---------------------------------------------------------------------------
// Konstanta (panduan §2i, fondasi §1.3.5)
// ---------------------------------------------------------------------------

/** Semua jam acara diinterpretasi sebagai WIB (Asia/Jakarta, UTC+7, tanpa DST). */
const WIB = '+07:00'
/** Toleransi presensi: 30 menit sebelum jam mulai s.d. 30 menit sesudah jam selesai. */
export const ATTENDANCE_TOLERANCE_MINUTES = 30
// QR_GRACE_SECONDS DIHAPUS putaran 10 (LOW-4): grace 30 detik token lama
// saat rotate tidak kompatibel dengan partial-unique (event_id) WHERE
// status='aktif' (migrasi 017) — rotate kini mengedaluarsakan token lama
// langsung (lihat rotateQrToken).
/** Jendela pencarian slot alternatif: 07.00–21.00 WIB, langkah 30 menit. */
const ALT_DAY_START = '07:00:00'
const ALT_DAY_END = '21:00:00'

const TRANSISI_EVENT: Record<EventStatus, EventStatus[]> = {
  draft: ['publikasi', 'dibatalkan'],
  publikasi: ['berlangsung', 'draft', 'dibatalkan'],
  berlangsung: ['selesai'],
  selesai: [],
  dibatalkan: [],
}

// ---------------------------------------------------------------------------
// Helper kecil
// ---------------------------------------------------------------------------

type Sql = ReturnType<typeof getSql>
/** Tipe transaksi postgres.js (template-tag), sama bentuknya dengan `core/audit.ts`. */
type Tx = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>

const asTx = (tx: unknown): Tx => tx as Tx

function iso(v: unknown): string | null {
  if (v == null) return null
  if (v instanceof Date) return v.toISOString()
  return String(v)
}

function assertActor(actor: Actor): void {
  if (!actor || !actor.userId) throw new AppError(401, 'UNAUTHORIZED', 'Belum login')
}

function isSuperAdmin(actor: Actor): boolean {
  return actor.roles.includes('super_admin')
}

function isValidTanggal(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  // Validasi KALENDER murni (tanpa zona waktu): jangan bandingkan
  // `new Date(s + 'T00:00:00+07:00').toISOString()` dengan `s` — toISOString
  // mengembalikan tanggal UTC (tengah malam WIB = 17:00 UTC hari SEBELUMNYA),
  // sehingga perbandingan itu SALAH untuk setiap tanggal (semua create event
  // 400 "Tanggal tidak valid" — ditemukan rekonsiliasi 25 Nov 2026).
  const [y, m, d] = s.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

function normalisasiJam(s: string): string {
  const m = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(s.trim())
  if (!m) throw new AppError(400, 'VALIDATION_ERROR', `Jam tidak valid: ${s} (format HH:MM)`)
  return `${m[1]}:${m[2]}:${m[3] ?? '00'}`
}

function validateEventInput(input: EventInput): void {
  if (!input.judul || !input.judul.trim()) throw new AppError(400, 'VALIDATION_ERROR', 'Judul event wajib diisi')
  if (input.judul.trim().length > 300) throw new AppError(400, 'VALIDATION_ERROR', 'Judul event maksimal 300 karakter')
  if (!isValidTanggal(input.tanggal)) throw new AppError(400, 'VALIDATION_ERROR', `Tanggal tidak valid: ${input.tanggal}`)
  const mulai = normalisasiJam(input.jamMulai)
  const selesai = normalisasiJam(input.jamSelesai)
  if (selesai <= mulai) throw new AppError(400, 'VALIDATION_ERROR', 'Jam selesai harus setelah jam mulai')
  if (!Number.isInteger(input.kuota) || input.kuota < 1) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Kuota minimal 1')
  }
}

/** 'YYYY-MM-DD' + 'HH:MM:SS' (WIB) -> Date (UTC). */
function eventDateTime(tanggal: string, jam: string): Date {
  return new Date(`${tanggal}T${jam}${WIB}`)
}

function addMinutes(d: Date, minutes: number): Date {
  return new Date(d.getTime() + minutes * 60_000)
}

/** Jendela presensi: [mulai - toleransi, selesai + toleransi].
 * Bentuk parameter = baris DB (snake_case, seperti EventRow): kedua pemanggil
 * (tokenWindow, recordAttendance) menerima EventRow. Sebelumnya param
 * camelCase (jamMulai/jamSelesai) sehingga kedua pemanggil itu gagal
 * typecheck — diperbaiki rekonsiliasi 25 Nov 2026. */
function attendanceWindow(ev: { tanggal: string; jam_mulai: string; jam_selesai: string }): { dari: Date; sampai: Date } {
  return {
    dari: addMinutes(eventDateTime(ev.tanggal, ev.jam_mulai), -ATTENDANCE_TOLERANCE_MINUTES),
    sampai: addMinutes(eventDateTime(ev.tanggal, ev.jam_selesai), ATTENDANCE_TOLERANCE_MINUTES),
  }
}

/** Jendela presensi dihitung dari `attendanceWindow` (dipakai langsung di
 * `recordAttendance` — tiga kasus dibedakan: status, belum dibuka, sudah
 * lewat). Helper `isLiveForAttendance` yang lama dihapus rekonsiliasi
 * 25 Nov 2026 karena menyatukan ketiganya menjadi satu 409. */

function verificationBaseUrl(): string {
  return (env.frontendOrigin || env.appOrigin || '').replace(/\/$/, '')
}

function verificationUrl(kode: string): string {
  const base = verificationBaseUrl()
  const path = `/verifikasi-sertifikat?kode=${encodeURIComponent(kode)}`
  return base ? `${base}${path}` : path
}

/** Satu-satunya jalan menulis audit dari Modul E (via core/audit.ts, dalam tx yang sama). */
async function auditInTx(
  tx: Tx,
  actor: Actor,
  action: string,
  entityType: string,
  entityId: string | null,
  sebelum: unknown,
  sesudah: unknown,
): Promise<void> {
  // writeAudit() memetakan AuditInput.sebelum -> kolom `sebelum` dan
  // AuditInput.meta -> kolom `sesudah` (diratakan). Versi lama helper ini
  // meletakkan sebelum/sesudah BERSARANG di meta ({sebelum, sesudah}),
  // sehingga kolom `sebelum` NULL dan `sesudah` berisi objek bersarang —
  // pola yang sama diperbaiki di Modul D (test audit D09/D12/D13) pada
  // rekonsiliasi 25 Nov 2026. Sebelum/sesudah di sini selalu objek/null.
  const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v)
  await writeAudit(tx as never, {
    actorId: actor.userId,
    actorName: actor.nama,
    actorRole: actor.roleAktif ?? actor.roles[0] ?? 'system',
    action,
    entityType,
    entityId,
    ...(isRecord(sebelum) ? { sebelum } : {}),
    meta: isRecord(sesudah) ? sesudah : {},
    ip: actor.ip ?? null,
  })
}

/** Petakan error Postgres yang umum ke AppError (selain 23P01 yang ditangani mapPgError). */
function mapEventPgError(e: unknown): unknown {
  const code = (e as { code?: string })?.code
  if (code === '23505') return new AppError(409, 'CONFLICT_DETECTED', 'Data sudah ada (pelanggaran unique constraint)')
  if (code === '23503') return new AppError(400, 'VALIDATION_ERROR', 'Referensi tidak ditemukan (mis. ruangan tidak ada)')
  if (code === '23514') return new AppError(400, 'VALIDATION_ERROR', 'Data melanggar aturan CHECK di database')
  return mapPgError(e)
}

// ---------------------------------------------------------------------------
// Baris DB (kolom tanggal/jam selalu dibaca sebagai ::text)
// ---------------------------------------------------------------------------

interface EventRow {
  id: string
  judul: string
  deskripsi: string | null
  poster_url: string | null
  penyelenggara_id: string
  ruangan_id: string | null
  lokasi_teks: string | null
  tanggal: string
  jam_mulai: string
  jam_selesai: string
  kuota: number
  status: EventStatus
  created_at: unknown
  updated_at: unknown
}


async function getEventRow(sql: Sql | Tx, eventId: string, forUpdate = false): Promise<EventRow | null> {
  // Dua query terpisah (bukan interpolasi fragmen SQL) supaya tipenya aman
  // untuk Sql maupun Tx postgres.js.
  const rows = forUpdate
    ? ((await sql`
        SELECT id, judul, deskripsi, poster_url, penyelenggara_id, ruangan_id, lokasi_teks,
               tanggal::text AS tanggal, jam_mulai::text AS jam_mulai, jam_selesai::text AS jam_selesai,
               kuota, status, created_at, updated_at
        FROM event WHERE id = ${eventId} AND deleted_at IS NULL FOR UPDATE`) as unknown as EventRow[])
    : ((await sql`
        SELECT id, judul, deskripsi, poster_url, penyelenggara_id, ruangan_id, lokasi_teks,
               tanggal::text AS tanggal, jam_mulai::text AS jam_mulai, jam_selesai::text AS jam_selesai,
               kuota, status, created_at, updated_at
        FROM event WHERE id = ${eventId} AND deleted_at IS NULL`) as unknown as EventRow[])
  return rows[0] ?? null
}

async function getEventOr404(sql: Sql | Tx, eventId: string, forUpdate = false): Promise<EventRow> {
  const ev = await getEventRow(sql, eventId, forUpdate)
  if (!ev) throw notFound('Event')
  return ev
}

/** Jumlah pendaftar per status — dihitung dari BARIS (bukan counter). */
async function countRegistrations(
  sql: Sql | Tx,
  eventId: string,
): Promise<{ terdaftar: number; hadir: number; waitingList: number; batal: number }> {
  const rows = (await sql`
    SELECT
      COUNT(*) FILTER (WHERE status = 'terdaftar')::int AS terdaftar,
      COUNT(*) FILTER (WHERE status = 'hadir')::int AS hadir,
      COUNT(*) FILTER (WHERE status = 'waiting_list')::int AS waiting_list,
      COUNT(*) FILTER (WHERE status = 'batal')::int AS batal
    FROM registrasi_event WHERE event_id = ${eventId}`) as unknown as Array<{
    terdaftar: number
    hadir: number
    waiting_list: number
    batal: number
  }>
  const r = rows[0] ?? { terdaftar: 0, hadir: 0, waiting_list: 0, batal: 0 }
  return { terdaftar: r.terdaftar, hadir: r.hadir, waitingList: r.waiting_list, batal: r.batal }
}

function toEventOut(ev: EventRow, c: { terdaftar: number; hadir: number; waitingList: number; batal: number }): EventOut {
  return {
    id: ev.id,
    judul: ev.judul,
    deskripsi: ev.deskripsi,
    posterUrl: ev.poster_url,
    penyelenggaraId: ev.penyelenggara_id,
    ruanganId: ev.ruangan_id,
    lokasiTeks: ev.lokasi_teks,
    tanggal: ev.tanggal,
    jamMulai: ev.jam_mulai,
    jamSelesai: ev.jam_selesai,
    kuota: ev.kuota,
    status: ev.status,
    terdaftar: c.terdaftar,
    hadir: c.hadir,
    waitingList: c.waitingList,
    sisaKuota: Math.max(0, ev.kuota - c.terdaftar - c.hadir),
    createdAt: iso(ev.created_at),
    updatedAt: iso(ev.updated_at),
  }
}

/** Hanya penyelenggara pembuat atau Super Admin yang boleh mengelola event ini.
 * Bukan pemilik -> 404 NOT_FOUND (bukan 403): IDOR tidak boleh membocorkan
 * keberadaan event (aturan yang sama dipakai modul organisasi D11; diputuskan
 * rekonsiliasi 25 Nov 2026). Dipakai endpoint TULIS + presensi (E04/E05/E09/
 * E12/dll) — JANGAN dipakai endpoint baca E08/E10/E14 (lihat
 * assertEventReadable di bawah: admin jurusan boleh BACA tapi tidak kelola). */
function assertEventOwnerOrAdmin(ev: EventRow, actor: Actor): void {
  if (ev.penyelenggara_id !== actor.userId && !isSuperAdmin(actor)) {
    throw notFound('Event')
  }
}

/** Baca rekap/registrasi/token QR (E08/E10/E14): penyelenggara pembuat,
 * Super Admin, ATAU Admin Jurusan (matriks §3: admin jurusan R event).
 * RBAC FIX 28 Nov 2026 (audit peran baseline live): admin jurusan
 * sebelumnya 403 di ketiga endpoint itu. Admin jurusan HANYA membaca —
 * endpoint tulis tetap memakai assertEventOwnerOrAdmin di atas, jadi ia
 * tidak bisa mengubah/menerbitkan event orang lain. Bukan pemilik dan
 * bukan admin jurusan -> 404 (IDOR, sama seperti assertEventOwnerOrAdmin). */
function assertEventReadable(ev: EventRow, actor: Actor): void {
  if (ev.penyelenggara_id === actor.userId || isSuperAdmin(actor)) return
  if (actor.roleAktif === 'admin_jurusan' || actor.roles.includes('admin_jurusan')) return
  throw notFound('Event')
}

/** Resolve mahasiswa.id dari users.id (registrasi memakai mahasiswa_id, bukan user_id).
 * Diekspor untuk routes (E06/E07/E09/E11): routes tidak boleh query tabel
 * mahasiswa sendiri (L1 — query milik service). */
export async function resolveMahasiswaId(sql: Sql | Tx, userId: string): Promise<string | null> {
  const rows = (await sql`SELECT id FROM mahasiswa WHERE user_id = ${userId}`) as unknown as Array<{ id: string }>
  return rows[0]?.id ?? null
}

/** Resolve mahasiswa.id dari registrasi_event.id (mode presensi panitia:
 * routes hanya menerima registrasi_id, service recordAttendance butuh
 * mahasiswaId). null bila registrasi tidak ada — routes mengubahnya jadi 404. */
export async function getMahasiswaIdByRegistrasi(registrasiId: string): Promise<string | null> {
  const sql = getSql()
  const rows = (await sql`SELECT mahasiswa_id FROM registrasi_event WHERE id = ${registrasiId}`) as unknown as Array<{ mahasiswa_id: string }>
  return rows[0]?.mahasiswa_id ?? null
}

// ---------------------------------------------------------------------------
// Cek bentrok ruangan (pre-check untuk pesan ramah + alternatif; BUKAN penentu)
// ---------------------------------------------------------------------------

export interface ConflictAlternative {
  tanggal: string
  jamMulai: string
  jamSelesai: string
}

export interface RoomConflictCheck {
  bentrok: boolean
  label: string | null
  alternatives: ConflictAlternative[]
}

/**
 * Pre-check bentrok atas SATU tabel bersama `room_reservations` (Core).
 * Mengembalikan label penyebab bila ada (judul event bila sumbernya event;
 * bila sumbernya jadwal/peminjaman, label generik — membaca tabel modul lain
 * langsung dilarang L1, jadi label spesifiknya tidak bisa diambil di sini).
 * PENENTU tetap EXCLUDE constraint saat INSERT reservasi (23P01 -> 409).
 *
 * `db` boleh pool (`Sql`, pre-check) atau transaksi (`Tx`, re-check di
 * dalam tx — WAJIB di jalur geser, lihat updateEvent). `excludeEventId`:
 * kecualikan reservasi milik event itu sendiri (pola facility B07
 * excludePeminjamanId) — tanpa ini, geser event publikasi ke slot yang
 * tumpang tindih slot lamanya selalu 409 karena di READ COMMITTED
 * reservasi sendiri masih terbaca 'disetujui' meski sudah dibatalkan di
 * tx yang sama (MEDIUM-1 putaran 10).
 */
async function checkRoomConflict(
  db: Sql | Tx,
  ruanganId: string,
  tanggal: string,
  jamMulai: string,
  jamSelesai: string,
  excludeEventId?: string | null,
): Promise<RoomConflictCheck> {
  const startAt = eventDateTime(tanggal, jamMulai)
  const endAt = eventDateTime(tanggal, jamSelesai)
  // Pool (`Sql`) maupun transaksi (`Tx`) dipakai lewat bentuk template-tag
  // minimal yang sama — cast sekali di sini supaya union tidak perlu
  // dicocokkan TS sebagai callable.
  const q = db as Tx
  const rows = (await q`
    SELECT r.event_id, r.peminjaman_id, r.class_session_id, e.judul AS judul_event
    FROM room_reservations r
    LEFT JOIN event e ON e.id = r.event_id
    WHERE r.room_id = ${ruanganId}
      AND r.status IN ('menunggu', 'disetujui')
      AND tstzrange(r.start_at, r.end_at, '[)') && tstzrange(${startAt.toISOString()}, ${endAt.toISOString()}, '[)')
      AND (${excludeEventId ?? null}::uuid IS NULL
           OR r.event_id IS DISTINCT FROM ${excludeEventId ?? null}::uuid)
    LIMIT 1`) as unknown as Array<{
    event_id: string | null
    peminjaman_id: string | null
    class_session_id: string | null
    judul_event: string | null
  }>
  if (rows.length === 0) {
    // Putaran 12 (SEDANG-1): maintenance TIDAK ada di room_reservations —
    // tanpa cek ini, event (create/publish/update) bisa digeser ke slot
    // maintenance aktif tanpa 409 (pola yang sama dengan race B05-vs-B11
    // di facility). Cek tabel jadwal_maintenance sendiri, dengan filter
    // deleted_at IS NULL yang sama seperti findConflict facility.
    const mrows = (await q`
      SELECT alasan FROM jadwal_maintenance
      WHERE fasilitas_id = ${ruanganId} AND status = 'aktif' AND deleted_at IS NULL
        AND tanggal = ${tanggal}
        AND jam_mulai < ${jamSelesai} AND jam_selesai > ${jamMulai}
      ORDER BY jam_mulai ASC LIMIT 1`) as unknown as Array<{ alasan: string }>
    if (mrows.length > 0) {
      const alternatives = await findFreeSlots(db, ruanganId, tanggal, jamMulai, jamSelesai, excludeEventId)
      return { bentrok: true, label: `Bentrok dengan maintenance: ${mrows[0].alasan}`, alternatives }
    }
    return { bentrok: false, label: null, alternatives: [] }
  }
  const r = rows[0]
  const label = r.judul_event
    ? `Bentrok dengan event "${r.judul_event}"`
    : r.class_session_id
      ? 'Bentrok dengan jadwal kuliah pada slot tersebut'
      : r.peminjaman_id
        ? 'Bentrok dengan peminjaman ruangan pada slot tersebut'
        : 'Ruangan sudah dipakai pada slot waktu tersebut'
  const alternatives = await findFreeSlots(db, ruanganId, tanggal, jamMulai, jamSelesai, excludeEventId)
  return { bentrok: true, label, alternatives }
}

/** Cari s.d. 3 slot kosong terdekat di hari yang sama (durasi sama, langkah 30 mnt). */
async function findFreeSlots(
  sql: Sql | Tx,
  ruanganId: string,
  tanggal: string,
  jamMulai: string,
  jamSelesai: string,
  excludeEventId?: string | null,
): Promise<ConflictAlternative[]> {
  const durasiMs = eventDateTime(tanggal, jamSelesai).getTime() - eventDateTime(tanggal, jamMulai).getTime()
  if (durasiMs <= 0) return []
  const dayStart = eventDateTime(tanggal, ALT_DAY_START)
  const dayEnd = eventDateTime(tanggal, ALT_DAY_END)
  const q = sql as Tx
  const busy = (await q`
    SELECT start_at, end_at FROM room_reservations
    WHERE room_id = ${ruanganId}
      AND status IN ('menunggu', 'disetujui')
      AND tstzrange(start_at, end_at, '[)') && tstzrange(${dayStart.toISOString()}, ${dayEnd.toISOString()}, '[)')
      AND (${excludeEventId ?? null}::uuid IS NULL
           OR event_id IS DISTINCT FROM ${excludeEventId ?? null}::uuid)
    ORDER BY start_at`) as unknown as Array<{ start_at: string | Date; end_at: string | Date }>
  const intervals = busy.map((b) => ({
    s: new Date(b.start_at).getTime(),
    e: new Date(b.end_at).getTime(),
  }))
  // Putaran 12 (SEDANG-1): slot maintenance aktif juga sibuk — alternatif
  // yang diusulkan tidak boleh jatuh di jam maintenance.
  const maint = (await q`
    SELECT jam_mulai::text AS jam_mulai, jam_selesai::text AS jam_selesai
    FROM jadwal_maintenance
    WHERE fasilitas_id = ${ruanganId} AND status = 'aktif' AND deleted_at IS NULL
      AND tanggal = ${tanggal}`) as unknown as Array<{ jam_mulai: string; jam_selesai: string }>
  for (const m of maint) {
    intervals.push({
      s: eventDateTime(tanggal, m.jam_mulai).getTime(),
      e: eventDateTime(tanggal, m.jam_selesai).getTime(),
    })
  }
  const out: ConflictAlternative[] = []
  let cursor = Math.max(dayStart.getTime(), eventDateTime(tanggal, jamMulai).getTime())
  // Bulatkan ke kelipatan 30 menit berikutnya.
  cursor = Math.ceil(cursor / 1_800_000) * 1_800_000
  while (out.length < 3 && cursor + durasiMs <= dayEnd.getTime()) {
    const s = cursor
    const e = cursor + durasiMs
    const bentrok = intervals.some((iv) => s < iv.e && e > iv.s)
    if (!bentrok) {
      const fmt = (ms: number): string => {
        const d = new Date(ms)
        // Konversi kembali ke jam WIB (UTC+7) untuk label.
        const wib = new Date(d.getTime() + 7 * 3_600_000)
        return wib.toISOString().slice(11, 19)
      }
      out.push({ tanggal, jamMulai: fmt(s), jamSelesai: fmt(e) })
    }
    cursor += 1_800_000
  }
  return out
}

/** Error 409 bentrok + alternatives (route dapat menyertakan `alternatives` di respons — OpenAPI §1.4). */
function roomConflictError(label: string, alternatives: ConflictAlternative[]): AppError & { alternatives: ConflictAlternative[] } {
  const err = new AppError(409, 'CONFLICT_DETECTED', label) as AppError & { alternatives: ConflictAlternative[] }
  err.alternatives = alternatives
  return err
}

/** INSERT baris reservasi (status 'disetujui') — penentu bentrok via EXCLUDE; 23P01 -> 409.
 *
 * Deadlock 40P01 (F5, 26 Nov 2026): dua publish/update paralel berebut slot
 * yang sama deadlock di GiST EXCLUDE. INSERT ini berjalan DI DALAM transaksi
 * pemanggil (publishEvent/updateEvent) yang sudah dibatalkan Postgres saat
 * 40P01 — statement tidak bisa diulang di sini. Retry di level transaksi
 * pemanggil juga DITOLAK: `pendingEvents.push(...)` terjadi di dalam callback
 * tx, jadi retry akan menduplikasi domain event yang diterbitkan setelah
 * commit. Slot sedang diperebutkan penulis lain -> 409, sama seperti 23P01
 * (pesan standar roomConflict; alternatives sudah diberikan pre-check
 * checkRoomConflict sebelum INSERT ini). */
async function insertRoomReservation(
  tx: Tx,
  input: { ruanganId: string; tanggal: string; jamMulai: string; jamSelesai: string; eventId: string },
): Promise<void> {
  try {
    await tx`
      INSERT INTO room_reservations (room_id, start_at, end_at, status, event_id)
      VALUES (${input.ruanganId},
              ${eventDateTime(input.tanggal, input.jamMulai).toISOString()},
              ${eventDateTime(input.tanggal, input.jamSelesai).toISOString()},
              'disetujui', ${input.eventId})`
  } catch (e) {
    if ((e as { code?: string })?.code === '40P01') throw roomConflict()
    throw mapPgError(e)
  }
}

/** Bebaskan slot ruangan milik event ini (status -> 'batal', keluar dari jangkauan EXCLUDE). */
async function cancelRoomReservation(tx: Tx, eventId: string): Promise<void> {
  await tx`
    UPDATE room_reservations SET status = 'batal', updated_at = now()
    WHERE event_id = ${eventId} AND status IN ('menunggu', 'disetujui')`
}

// ---------------------------------------------------------------------------
// E01 — Daftar event (UC-34)
// ---------------------------------------------------------------------------

export interface ListEventsInput {
  status?: EventStatus
  tanggalDari?: string // 'YYYY-MM-DD'
  tanggalSampai?: string // 'YYYY-MM-DD'
  limit?: number
  offset?: number
  /** null = publik (tanpa login): hanya publikasi/berlangsung/selesai. */
  caller: Actor | null
}

/**
 * Draft hanya terlihat oleh panitia pembuatnya + Super Admin; semua status
 * lain terlihat oleh semua login; publik (caller null) hanya status publik.
 */
export async function listEvents(input: ListEventsInput): Promise<EventOut[]> {
  const sql = getSql()
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 100)
  const offset = Math.max(input.offset ?? 0, 0)
  const caller = input.caller
  const canSeeDrafts = !!caller && (caller.roles.includes('panitia_event') || isSuperAdmin(caller))

  // Filter status dibuat di SQL secara eksplisit (hindari interpolasi dinamis).
  const rows = (await sql`
    SELECT e.id, e.judul, e.deskripsi, e.poster_url, e.penyelenggara_id, e.ruangan_id, e.lokasi_teks,
           e.tanggal::text AS tanggal, e.jam_mulai::text AS jam_mulai, e.jam_selesai::text AS jam_selesai,
           e.kuota, e.status, e.created_at, e.updated_at,
           COALESCE(v.terdaftar, 0)::int AS terdaftar,
           COALESCE(v.hadir, 0)::int AS hadir,
           COALESCE(v.waiting_list, 0)::int AS waiting_list,
           COALESCE(v.batal, 0)::int AS batal
    FROM event e
    LEFT JOIN v_event_kuota v ON v.event_id = e.id
    WHERE e.deleted_at IS NULL
      AND (${input.status ?? null}::text IS NULL OR e.status = ${input.status ?? null})
      AND (${input.tanggalDari ?? null}::date IS NULL OR e.tanggal >= ${input.tanggalDari ?? null})
      AND (${input.tanggalSampai ?? null}::date IS NULL OR e.tanggal <= ${input.tanggalSampai ?? null})
      AND (
        e.status IN ('publikasi', 'berlangsung', 'selesai')
        OR (${canSeeDrafts} AND ${caller?.userId ?? null}::uuid IS NOT NULL AND e.penyelenggara_id = ${caller?.userId ?? null})
        OR (${!!caller && isSuperAdmin(caller)} AND e.status = 'draft')
      )
    ORDER BY e.tanggal ASC, e.jam_mulai ASC
    LIMIT ${limit} OFFSET ${offset}`) as unknown as Array<EventRow & { terdaftar: number; hadir: number; waiting_list: number; batal: number }>
  return rows.map((r) =>
    toEventOut(r, { terdaftar: r.terdaftar, hadir: r.hadir, waitingList: r.waiting_list, batal: r.batal }),
  )
}

/**
 * Hitung TOTAL untuk meta paginasi E01 / daftar publik (routes butuh angka
 * `meta.total` — test E01 menegaskan `typeof meta.total === 'number'`).
 * WHERE-nya PERSIS listEvents di atas (filter + visibilitas yang sama) —
 * bila filter listEvents berubah, ubah keduanya bersama.
 */
export async function countEvents(input: Omit<ListEventsInput, 'limit' | 'offset'>): Promise<number> {
  const sql = getSql()
  const caller = input.caller
  const canSeeDrafts = !!caller && (caller.roles.includes('panitia_event') || isSuperAdmin(caller))
  const rows = (await sql`
    SELECT COUNT(*)::int AS total
    FROM event e
    WHERE e.deleted_at IS NULL
      AND (${input.status ?? null}::text IS NULL OR e.status = ${input.status ?? null})
      AND (${input.tanggalDari ?? null}::date IS NULL OR e.tanggal >= ${input.tanggalDari ?? null})
      AND (${input.tanggalSampai ?? null}::date IS NULL OR e.tanggal <= ${input.tanggalSampai ?? null})
      AND (
        e.status IN ('publikasi', 'berlangsung', 'selesai')
        OR (${canSeeDrafts} AND ${caller?.userId ?? null}::uuid IS NOT NULL AND e.penyelenggara_id = ${caller?.userId ?? null})
        OR (${!!caller && isSuperAdmin(caller)} AND e.status = 'draft')
      )`) as unknown as Array<{ total: number }>
  return rows[0]?.total ?? 0
}

// ---------------------------------------------------------------------------
// E03 — Detail event + kuota tersisa + status registrasi saya (UC-34)
// ---------------------------------------------------------------------------

export interface EventDetailOut extends EventOut {
  registrasiSaya: RegistrasiStatus | null
}

export async function getEventDetail(
  eventId: string,
  caller: { userId: string; mahasiswaId?: string | null; roles?: readonly string[] } | null,
): Promise<EventDetailOut> {
  const sql = getSql()
  const ev = await getEventOr404(sql, eventId)
  // Draft HANYA terlihat penyelenggara pembuatnya (+ Super Admin) — mahasiswa
  // atau panitia lain mendapat 404 (E03 IDOR; asumsi A2: draft tidak terlihat).
  if (
    ev.status === 'draft' &&
    caller !== null &&
    ev.penyelenggara_id !== caller.userId &&
    !(caller.roles ?? []).includes('super_admin')
  ) {
    throw notFound('Event')
  }
  const counts = await countRegistrations(sql, eventId)
  let registrasiSaya: RegistrasiStatus | null = null
  if (caller) {
    const mahasiswaId = caller.mahasiswaId ?? (await resolveMahasiswaId(sql, caller.userId))
    if (mahasiswaId) {
      const rows = (await sql`
        SELECT status FROM registrasi_event WHERE event_id = ${eventId} AND mahasiswa_id = ${mahasiswaId}`) as unknown as Array<{ status: RegistrasiStatus }>
      registrasiSaya = rows[0]?.status ?? null
    }
  }
  return { ...toEventOut(ev, counts), registrasiSaya }
}

// ---------------------------------------------------------------------------
// E02 — Buat event (UC-34)
// ---------------------------------------------------------------------------

/**
 * Event baru selalu `draft`. Bila memakai ruangan, pre-check bentrok
 * dilakukan di sini (pesan ramah + alternatif); baris `room_reservations`
 * BARU dibuat saat publish (E05) — draft tidak boleh memblokir ruangan.
 * Keberadaan ruangan TIDAK dicek lewat SELECT ke tabel fasilitas (L1);
 * FK `event.ruangan_id -> fasilitas(id)` yang menolak ruangan tak dikenal
 * (23503 -> 400).
 */
/**
 * Kunci baris fasilitas (FOR UPDATE) + tegakkan status 'tersedia' DI DALAM
 * tx (putaran 13, item 3+5): tanpa lock ini, B11 createMaintenance yang
 * berjalan bersamaan tidak menunggu jalur event — re-check bentrok event
 * bisa lolos bersamaan dengan INSERT maintenance (pola yang sama dengan
 * race B05/B07 vs B11, putaran 12). Lock menyeragamkan create/publish/
 * update event dengan B05/B07/B11 di baris fasilitas yang sama.
 * Fasilitas tidak ditemukan -> diam (biar validasi/FK hilir yang bicara,
 * bukan 404 baru di sini); status bukan 'tersedia' -> 409.
 */
async function lockFacilityAndAssertAvailable(t: Tx, ruanganId: string): Promise<void> {
  const rows = (await t`
    SELECT status FROM fasilitas WHERE id = ${ruanganId} FOR UPDATE`) as Array<{ status: string }>
  if (!rows[0]) return
  if (rows[0].status !== 'tersedia') {
    throw new AppError(409, 'CONFLICT_DETECTED', `Fasilitas berstatus ${rows[0].status} — tidak bisa dipakai untuk event`)
  }
}

export async function createEvent(actor: Actor, input: EventInput): Promise<EventOut> {
  assertActor(actor)
  validateEventInput(input)
  const jamMulai = normalisasiJam(input.jamMulai)
  const jamSelesai = normalisasiJam(input.jamSelesai)
  const sql = getSql()
  if (input.ruanganId) {
    const cek = await checkRoomConflict(sql, input.ruanganId, input.tanggal, jamMulai, jamSelesai)
    if (cek.bentrok) throw roomConflictError(cek.label ?? 'Ruangan sudah dipakai pada slot waktu tersebut', cek.alternatives)
  }
  // INSERT + audit DALAM SATU transaksi (bukan dua transaksi terpisah).
  let created: EventRow
  try {
    created = await sql.begin(async (tx) => {
      const t = asTx(tx)
      // Putaran 13 (item 5): status fasilitas dicek ULANG di dalam tx
      // (dengan lock) — pre-check di luar tx bisa basi bila pengelola
      // mengubah status di antaranya.
      if (input.ruanganId) await lockFacilityAndAssertAvailable(t, input.ruanganId)
      const rows = (await tx`
        INSERT INTO event (judul, deskripsi, poster_url, penyelenggara_id, ruangan_id, lokasi_teks,
                           tanggal, jam_mulai, jam_selesai, kuota, status)
        VALUES (${input.judul.trim()}, ${input.deskripsi ?? null}, ${input.posterUrl ?? null},
                ${actor.userId}, ${input.ruanganId ?? null}, ${input.lokasiTeks ?? null},
                ${input.tanggal}, ${jamMulai}, ${jamSelesai}, ${input.kuota}, 'draft')
        RETURNING id, judul, deskripsi, poster_url, penyelenggara_id, ruangan_id, lokasi_teks,
                  tanggal::text AS tanggal, jam_mulai::text AS jam_mulai, jam_selesai::text AS jam_selesai,
                  kuota, status, created_at, updated_at`) as unknown as EventRow[]
      const row = rows[0]
      await auditInTx(t, actor, 'EVENT_CREATE', 'event', row.id, null, {
        judul: row.judul, status: 'draft', tanggal: row.tanggal, kuota: row.kuota,
      })
      return row
    })
  } catch (e) {
    throw mapEventPgError(e)
  }
  return toEventOut(created, { terdaftar: 0, hadir: 0, waitingList: 0, batal: 0 })
}

// ---------------------------------------------------------------------------
// E05 — Publish event: draft -> publikasi (UC-34)
// ---------------------------------------------------------------------------

/**
 * Cek bentrok DIULANG di sini (bila memakai ruangan) + INSERT reservasi
 * dalam TRANSAKSI YANG SAMA dengan perubahan status. Bila slot sudah terisi
 * sejak E02, publish ditolak 409 dan event tetap draft (constraint penentu).
 */
export async function publishEvent(actor: Actor, eventId: string): Promise<EventOut> {
  assertActor(actor)
  const sql = getSql()
  const pendingEvents: DomainEvent[] = []
  const updated = await sql.begin(async (tx) => {
    const t = asTx(tx)
    const ev = await getEventOr404(t, eventId, true)
    assertEventOwnerOrAdmin(ev, actor)
    if (ev.status !== 'draft') {
      // Transisi ilegal (sudah publikasi/dibatalkan/...) -> 422 INVALID_TRANSITION
      // (bukan 409: ini soal status, bukan bentrok — E05 "publish ulang").
      throw new AppError(422, 'INVALID_TRANSITION', `Event berstatus ${ev.status} — hanya draft yang bisa dipublikasikan`)
    }
    // Tanggal sudah lewat -> 422 (E05 "publish event yang tanggalnya sudah lewat").
    // Hari ini masih boleh (event hari ini bisa dipublikasikan).
    const todayWib = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
    if (ev.tanggal < todayWib) {
      throw new AppError(422, 'INVALID_TRANSITION', `Tanggal event (${ev.tanggal}) sudah lewat — tidak bisa dipublikasikan`)
    }
    if (ev.ruangan_id) {
      // Putaran 13 (item 3+5): kunci baris fasilitas DULU (FOR UPDATE +
      // cek status 'tersedia') SEBELUM checkRoomConflict di dalam tx —
      // tanpa ini B11 bisa INSERT maintenance bersamaan dengan publish
      // (keduanya lolos re-check) dan publish memakai `sql` (pool) di
      // luar tx. Kini check memakai `t` + lock yang sama dengan B11.
      await lockFacilityAndAssertAvailable(t, ev.ruangan_id)
      // Pre-check (pesan ramah) + INSERT (penentu). INSERT di dalam tx ini:
      // 23P01 me-rollback SELURUH transaksi -> event tetap draft.
      const cek = await checkRoomConflict(t, ev.ruangan_id, ev.tanggal, ev.jam_mulai, ev.jam_selesai)
      if (cek.bentrok) throw roomConflictError(cek.label ?? 'Ruangan sudah dipakai pada slot waktu tersebut', cek.alternatives)
      await insertRoomReservation(t, {
        ruanganId: ev.ruangan_id, tanggal: ev.tanggal, jamMulai: ev.jam_mulai, jamSelesai: ev.jam_selesai, eventId: ev.id,
      })
    }
    const rows = (await tx`
      UPDATE event SET status = 'publikasi', updated_at = now()
      WHERE id = ${ev.id} AND status = 'draft'
      RETURNING id, judul, deskripsi, poster_url, penyelenggara_id, ruangan_id, lokasi_teks,
                tanggal::text AS tanggal, jam_mulai::text AS jam_mulai, jam_selesai::text AS jam_selesai,
                kuota, status, created_at, updated_at`) as unknown as EventRow[]
    if (rows.length === 0) throw new AppError(409, 'CONFLICT_DETECTED', 'Event sudah tidak draft (berubah bersamaan)')
    await auditInTx(t, actor, 'EVENT_PUBLISH', 'event', ev.id, { status: 'draft' }, { status: 'publikasi' })
    pendingEvents.push({ type: 'EventPublished', eventId: ev.id, judul: ev.judul, penyelenggaraId: ev.penyelenggara_id })
    return rows[0]
  })
  emitDomainEvents(pendingEvents)
  const counts = await countRegistrations(sql, eventId)
  return toEventOut(updated, counts)
}

// ---------------------------------------------------------------------------
// E04 — Ubah event (UC-34)
// ---------------------------------------------------------------------------

/**
 * Ubah field sebelum berlangsung. Perubahan ruangan/jam pada event
 * `publikasi`: reservasi lama dibatalkan lalu reservasi baru di-INSERT
 * DALAM SATU transaksi (jangan INSERT dulu — bentrok dengan diri sendiri).
 * Status: tarik kembali (publikasi->draft), batalkan, atau selesaikan
 * (berlangsung->selesai). Membatalkan -> notifikasi ke semua pendaftar
 * (domain event). Selesai -> terbitkan sertifikat otomatis untuk yang
 * `hadir` (best-effort; selalu bisa diulang lewat E12).
 */
export async function updateEvent(actor: Actor, eventId: string, input: EventUpdateInput): Promise<EventOut> {
  assertActor(actor)
  const sql = getSql()
  const pendingEvents: DomainEvent[] = []
  let jadiSelesai = false
  let jadiBerlangsung = false
  const updated = await sql.begin(async (tx) => {
    const t = asTx(tx)
    const ev = await getEventOr404(t, eventId, true)
    assertEventOwnerOrAdmin(ev, actor)
    const sebelum = { status: ev.status, judul: ev.judul, tanggal: ev.tanggal, jam_mulai: ev.jam_mulai, jam_selesai: ev.jam_selesai, kuota: ev.kuota, ruangan_id: ev.ruangan_id }

    // --- Transisi status ---
    let statusBaru = ev.status
    if (input.status !== undefined) {
      // 'publikasi' TIDAK ADA di sini: EventUpdateInput.status hanya
      // draft|berlangsung|dibatalkan|selesai (skema route sama) —
      // publikasi HARUS lewat publishEvent (cek bentrok + reservasi).
      // (Cabang `input.status === 'publikasi'` yang lama adalah kode mati
      // menurut tipe — TS2367 — dihapus rekonsiliasi 25 Nov 2026.)
      if (!TRANSISI_EVENT[ev.status].includes(input.status)) {
        throw new AppError(409, 'CONFLICT_DETECTED', `Transisi status ${ev.status} -> ${input.status} tidak diizinkan`)
      }
      statusBaru = input.status
    }
    if (statusBaru === 'selesai' && ev.status !== 'berlangsung') {
      throw new AppError(409, 'CONFLICT_DETECTED', 'Hanya event berlangsung yang bisa diselesaikan')
    }

    // --- Field (hanya sebelum berlangsung; selesai/dibatalkan terminal) ---
    const mengubahField =
      input.judul !== undefined || input.deskripsi !== undefined || input.posterUrl !== undefined ||
      input.ruanganId !== undefined || input.lokasiTeks !== undefined || input.tanggal !== undefined ||
      input.jamMulai !== undefined || input.jamSelesai !== undefined || input.kuota !== undefined
    if (mengubahField && ev.status !== 'draft' && ev.status !== 'publikasi') {
      throw new AppError(409, 'CONFLICT_DETECTED', `Event berstatus ${ev.status} sudah tidak bisa diubah`)
    }
    const judul = input.judul !== undefined ? input.judul.trim() : ev.judul
    if (input.judul !== undefined && !judul) throw new AppError(400, 'VALIDATION_ERROR', 'Judul event wajib diisi')
    if (judul.length > 300) throw new AppError(400, 'VALIDATION_ERROR', 'Judul event maksimal 300 karakter')
    const tanggal = input.tanggal ?? ev.tanggal
    if (input.tanggal !== undefined && !isValidTanggal(tanggal)) {
      throw new AppError(400, 'VALIDATION_ERROR', `Tanggal tidak valid: ${tanggal}`)
    }
    const jamMulai = input.jamMulai !== undefined ? normalisasiJam(input.jamMulai) : ev.jam_mulai
    const jamSelesai = input.jamSelesai !== undefined ? normalisasiJam(input.jamSelesai) : ev.jam_selesai
    if (jamSelesai <= jamMulai) throw new AppError(400, 'VALIDATION_ERROR', 'Jam selesai harus setelah jam mulai')
    const ruanganId = input.ruanganId !== undefined ? (input.ruanganId ?? null) : ev.ruangan_id
    const kuota = input.kuota ?? ev.kuota
    if (input.kuota !== undefined && (!Number.isInteger(kuota) || kuota < 1)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Kuota minimal 1')
    }
    if (input.kuota !== undefined && kuota < ev.kuota) {
      const c = await countRegistrations(t, ev.id)
      if (kuota < c.terdaftar + c.hadir) {
        throw new AppError(400, 'VALIDATION_ERROR', `Kuota baru (${kuota}) di bawah jumlah terdaftar+hadir saat ini (${c.terdaftar + c.hadir})`)
      }
    }
    const ruanganBerubah = ruanganId !== ev.ruangan_id
    const waktuBerubah = tanggal !== ev.tanggal || jamMulai !== ev.jam_mulai || jamSelesai !== ev.jam_selesai

    // --- Ruangan/jam berubah pada event publikasi: geser reservasi dalam tx ---
    // MEDIUM-1 (putaran 10): cek BENTROK PAKAI TX (`t`) + kecualikan event
    // sendiri (`ev.id`). Pola lama memakai pool (`sql`) TANPA pengecualian:
    // cancelRoomReservation di atas baru terlihat setelah commit di READ
    // COMMITTED, jadi reservasi sendiri masih terbaca 'disetujui' dan geser
    // ke slot yang tumpang tindih slot lama selalu 409. EXCLUDE saat INSERT
    // tetap penentu (23P01 -> 409) bila slot baru benar-benar dipakai orang.
    if (ev.status === 'publikasi' && (ruanganBerubah || waktuBerubah)) {
      await cancelRoomReservation(t, ev.id)
      if (ruanganId) {
        // Putaran 13 (item 3+5): kunci fasilitas + cek status SEBELUM
        // checkRoomConflict — sama seperti publishEvent (race vs B11).
        await lockFacilityAndAssertAvailable(t, ruanganId)
        const cek = await checkRoomConflict(t, ruanganId, tanggal, jamMulai, jamSelesai, ev.id)
        if (cek.bentrok) throw roomConflictError(cek.label ?? 'Ruangan sudah dipakai pada slot waktu tersebut', cek.alternatives)
        await insertRoomReservation(t, { ruanganId, tanggal, jamMulai, jamSelesai, eventId: ev.id })
      }
    }
    // Draft yang memakai ruangan: hanya pre-check (tetap tidak memblokir).
    if (ev.status === 'draft' && ruanganId && (ruanganBerubah || waktuBerubah)) {
      // Putaran 13 (item 3+5): lock + status juga di sini (di dalam tx,
      // pakai `t` bukan pool) supaya draft tidak digeser ke fasilitas
      // maintenance / bersamaan dengan B11.
      await lockFacilityAndAssertAvailable(t, ruanganId)
      const cek = await checkRoomConflict(t, ruanganId, tanggal, jamMulai, jamSelesai, ev.id)
      if (cek.bentrok) throw roomConflictError(cek.label ?? 'Ruangan sudah dipakai pada slot waktu tersebut', cek.alternatives)
    }

    const rows = (await tx`
      UPDATE event
      SET judul = ${judul}, deskripsi = ${input.deskripsi !== undefined ? input.deskripsi : ev.deskripsi},
          poster_url = ${input.posterUrl !== undefined ? input.posterUrl : ev.poster_url},
          ruangan_id = ${ruanganId}, lokasi_teks = ${input.lokasiTeks !== undefined ? input.lokasiTeks : ev.lokasi_teks},
          tanggal = ${tanggal}, jam_mulai = ${jamMulai}, jam_selesai = ${jamSelesai},
          kuota = ${kuota}, status = ${statusBaru}, updated_at = now()
      WHERE id = ${ev.id}
      RETURNING id, judul, deskripsi, poster_url, penyelenggara_id, ruangan_id, lokasi_teks,
                tanggal::text AS tanggal, jam_mulai::text AS jam_mulai, jam_selesai::text AS jam_selesai,
                kuota, status, created_at, updated_at`) as unknown as EventRow[]
    const baru = rows[0]
    await auditInTx(t, actor, 'EVENT_UPDATE', 'event', ev.id, sebelum, {
      status: statusBaru, judul: baru.judul, tanggal: baru.tanggal, jam_mulai: baru.jam_mulai, jam_selesai: baru.jam_selesai, kuota: baru.kuota, ruangan_id: baru.ruangan_id,
    })

    if (statusBaru === 'dibatalkan') {
      await cancelRoomReservation(t, ev.id)
      const pendaftar = (await tx`
        SELECT m.user_id FROM registrasi_event r
        JOIN mahasiswa m ON m.id = r.mahasiswa_id
        WHERE r.event_id = ${ev.id} AND r.status IN ('terdaftar', 'waiting_list', 'hadir')`) as unknown as Array<{ user_id: string }>
      pendingEvents.push({
        type: 'EventCancelled', eventId: ev.id, judul: ev.judul,
        registrantUserIds: [...new Set(pendaftar.map((p) => p.user_id))],
      })
    }
    if (statusBaru === 'selesai') {
      // MEDIUM-2 varian Event (putaran 10): event selesai JUGA membebaskan
      // reservasi ruangannya (dulu hanya 'dibatalkan' yang membebaskan) —
      // kalau tidak, slot event yang sudah selesai tetap dihitung EXCLUDE
      // dan tidak bisa dipakai event/peminjaman lain di hari yang sama.
      await cancelRoomReservation(t, ev.id)
      jadiSelesai = true
    }
    // Walkthrough 28 Nov D1 ("Mulai acara"): transisi publikasi ->
    // berlangsung menandai event mulai; token QR dibentuk pasca-commit di
    // bawah (best-effort, seperti sertifikat otomatis saat selesai).
    if (statusBaru === 'berlangsung' && ev.status === 'publikasi') {
      jadiBerlangsung = true
    }
    return baru
  })
  emitDomainEvents(pendingEvents)
  const out = toEventOut(updated, await countRegistrations(sql, eventId))
  if (jadiSelesai) {
    // Terbitkan sertifikat otomatis untuk yang hadir (best-effort; E12 bisa mengulang).
    await issueCertificatesForEvent(actor, eventId).catch(() => null)
  }
  if (jadiBerlangsung) {
    // "Mulai acara" membentuk token QR (walkthrough 28 Nov D1): tanpa ini
    // layar presensi /attend tidak punya QR untuk ditampilkan — tidak ada
    // elemen UI yang memanggil POST qr-token. Best-effort pasca-commit
    // (seperti sertifikat di atas): token yang sudah ada dipakai ulang
    // (createQrToken dedup), kegagalan tidak membatalkan event yang sudah
    // dimulai — panitia tetap bisa membuat token lewat POST qr-token.
    await createQrToken(actor, eventId).catch(() => null)
  }
  return out
}

/**
 * Hapus fisik HANYA untuk draft yang belum pernah dipublikasikan
 * (fondasi §1.3.7 butir 2). Event yang sudah dipublikasikan hanya bisa
 * dibatalkan (E04), bukan dihapus — riwayat tidak boleh hilang.
 */
export async function deleteDraftEvent(actor: Actor, eventId: string): Promise<{ deleted: true; eventId: string }> {
  assertActor(actor)
  const sql = getSql()
  await sql.begin(async (tx) => {
    const t = asTx(tx)
    const ev = await getEventOr404(t, eventId, true)
    assertEventOwnerOrAdmin(ev, actor)
    if (ev.status !== 'draft') {
      throw new AppError(409, 'CONFLICT_DETECTED', `Hanya draft yang bisa dihapus (status saat ini: ${ev.status})`)
    }
    await auditInTx(t, actor, 'EVENT_DELETE_DRAFT', 'event', ev.id, { status: 'draft', judul: ev.judul }, null)
    await tx`DELETE FROM event WHERE id = ${ev.id}`
  })
  return { deleted: true, eventId }
}

// ---------------------------------------------------------------------------
// E06 — Registrasi (UC-35)
// ---------------------------------------------------------------------------

export interface RegisterResult {
  registrasi: RegistrasiOut
  /** Posisi antrean bila masuk waiting_list (1 = teratas). */
  posisiAntrean: number | null
}

/**
 * Sentinel klaim-kunci kalah (putaran 9, E06 — pola C102
 * complaint/service.ts): dilempar di dalam `sql.begin` supaya transaksi
 * (klaim + INSERT registrasi) ROLLBACK, lalu ditangkap pemanggil untuk
 * mem-poll hasil pemenang. BUKAN AppError — tidak boleh sampai ke klien.
 */
const IDEMPOTENCY_CONFLICT = Symbol('idempotency-conflict')

/**
 * Poll hasil replay pemenang klaim (pola C102 — jeda [0,15,30,60,120,240]):
 * null = pemenang rollback (klaim ikut batal) atau pemenang belum selesai —
 * pemanggil klaim ulang.
 */
async function pollEventReplay(
  userId: string,
  eventId: string,
  key: string,
): Promise<RegisterResult | null> {
  for (const delayMs of [0, 15, 30, 60, 120, 240]) {
    if (delayMs > 0) await Bun.sleep(delayMs)
    const hit = await idempotencyGet('event-register', userId, eventId, key)
    if (hit) return hit.body as RegisterResult
  }
  return null
}

/**
 * Kuota dihitung dari BARIS (`terdaftar` + `hadir`) di DALAM transaksi yang
 * mengunci baris event (`FOR UPDATE`) — dua pendaftar bersamaan tidak bisa
 * sama-sama melihat "masih ada 1 kursi". Penuh -> `waiting_list` otomatis
 * (bukan error). Satu mahasiswa satu baris per event (UNIQUE); pendaftaran
 * yang pernah `batal` bisa diaktifkan lagi (status + `registered_at` baru).
 */
export async function registerForEvent(
  actor: Actor,
  eventId: string,
  mahasiswaId: string,
  idempotencyKey?: string,
): Promise<RegisterResult> {
  assertActor(actor)
  // Idempotency-Key: replay hasil pertama (24 jam, core/idempotency — tabel DB).
  if (idempotencyKey) {
    const hit = await idempotencyGet('event-register', actor.userId, eventId, idempotencyKey)
    if (hit) return hit.body as RegisterResult
  }
  const sql = getSql()
  // Klaim kunci + INSERT registrasi dalam SATU transaksi (putaran 9, E06 —
  // pola C102). Pola lama (idempotencyGet -> registerForEvent ->
  // idempotencyPutBestEffort pasca-commit, di routes) punya dua celah:
  // (a) PUT pemenang yang mendarat >225 ms membuat yang kalah 409 DUPLICATE
  // padahal sudah terdaftar; (b) PUT pemenang yang GAGAL (best-effort, hanya
  // counter) membuat replay hilang permanen — setiap retry key sama selamanya
  // 409. Kini klaim + INSERT + isi replay (idempotencyFillTx) commit/rollback
  // BERSAMA; yang kalah mem-poll hasil pemenang lalu me-replay 201 + id
  // pertama; bila poll habis tanpa hasil, pemenang rollback -> klaim ulang
  // (maks. 3 percobaan).
  for (let attempt = 1; attempt <= 3; attempt++) {
    // Penanda klaim selesai — untuk membedakan 55P03 dari statement klaim
    // (kalah klaim -> poll + klaim ulang) vs dari statement lain di tx.
    const claimState = { done: false }
    try {
      return await sql.begin(async (tx) => {
        const t = asTx(tx)
        // LOW-3 (putaran 10): batasi penantian lock di tx ini — SET LOCAL
        // hanya berlaku di tx ini. Bila ada Idempotency-Key, klaim sudah
        // memasang lock_timeout 2 detik dan TIDAK me-resetnya lagi (lihat
        // core/idempotency.ts); tanpa key, pasang di sini supaya FOR UPDATE
        // pada baris event di bawah tidak menunggu tanpa batas bila pemegang
        // lock stall — 55P03 yang dihasilkan dipetakan ke 503 retryable
        // (mapPgError), bukan 500.
        await tx`SET LOCAL lock_timeout = '2s'`
        if (idempotencyKey) {
          const claimed = await idempotencyClaimTx(tx, 'event-register', actor.userId, eventId, idempotencyKey)
          if (!claimed) throw IDEMPOTENCY_CONFLICT
          claimState.done = true
        }
        const ev = await getEventOr404(t, eventId, true)
        // Draft tidak terlihat mahasiswa (asumsi A2) -> 404, bukan 409: pendaftaran
        // ke draft adalah IDOR, bukan konflik status (E06 "event draft -> 404").
        if (ev.status === 'draft') {
          throw notFound('Event')
        }
        if (ev.status !== 'publikasi' && ev.status !== 'berlangsung') {
          throw new AppError(409, 'CONFLICT_DETECTED', `Event berstatus ${ev.status} — pendaftaran hanya dibuka saat publikasi/berlangsung`)
        }
        const existing = (await tx`
          SELECT id, status, registered_at FROM registrasi_event
          WHERE event_id = ${eventId} AND mahasiswa_id = ${mahasiswaId} FOR UPDATE`) as unknown as Array<{
          id: string
          status: RegistrasiStatus
          registered_at: unknown
        }>
        const lama = existing[0]
        if (lama && lama.status !== 'batal') {
          // Pendaftaran ganda = DUPLICATE (409), bukan CONFLICT_DETECTED (E06).
          throw new AppError(409, 'DUPLICATE', `Sudah terdaftar dengan status ${lama.status} pada event ini`)
        }
        const c = await countRegistrations(t, eventId)
        const terisi = c.terdaftar + c.hadir
        const statusBaru: RegistrasiStatus = terisi < ev.kuota ? 'terdaftar' : 'waiting_list'
        let registrasiId: string
        if (lama) {
          const rows = (await tx`
            UPDATE registrasi_event
            SET status = ${statusBaru}, registered_at = now(), updated_at = now()
            WHERE id = ${lama.id}
            RETURNING id, event_id, mahasiswa_id, status, registered_at`) as unknown as Array<{
            id: string
            event_id: string
            mahasiswa_id: string
            status: RegistrasiStatus
            registered_at: unknown
          }>
          registrasiId = rows[0].id
          await auditInTx(t, actor, 'EVENT_REGISTER_REPEAT', 'registrasi_event', registrasiId, { status: 'batal' }, { status: statusBaru })
        } else {
          try {
            const rows = (await tx`
              INSERT INTO registrasi_event (event_id, mahasiswa_id, status)
              VALUES (${eventId}, ${mahasiswaId}, ${statusBaru})
              RETURNING id, event_id, mahasiswa_id, status, registered_at`) as unknown as Array<{
              id: string
              event_id: string
              mahasiswa_id: string
              status: RegistrasiStatus
              registered_at: unknown
            }>
            registrasiId = rows[0].id
          } catch (e) {
            // Balapan dengan request bersamaan (UNIQUE event_id+mahasiswa_id).
            if ((e as { code?: string })?.code === '23505') {
              throw new AppError(409, 'DUPLICATE', 'Sudah terdaftar pada event ini')
            }
            throw e
          }
          await auditInTx(t, actor, 'EVENT_REGISTER', 'registrasi_event', registrasiId, null, { status: statusBaru })
        }
        let posisiAntrean: number | null = null
        if (statusBaru === 'waiting_list') {
          const pos = (await tx`
            SELECT COUNT(*)::int AS pos FROM registrasi_event
            WHERE event_id = ${eventId} AND status = 'waiting_list'
              AND (registered_at, id) <= (
                SELECT registered_at, id FROM registrasi_event WHERE id = ${registrasiId}
              )`) as unknown as Array<{ pos: number }>
          // Fallback bila perbandingan tuple tidak didukung: hitung dari registered_at.
          posisiAntrean = pos[0]?.pos ?? null
        }
        // Bangun hasil LENGKAP dalam tx yang sama (bukan re-read pasca-commit
        // via pool — baris belum commit tidak terlihat dari koneksi lain)
        // supaya idempotencyFillTx bisa menyimpan replay atomik bersama INSERT.
        const out = await getRegistrasiOutTx(t, registrasiId, posisiAntrean)
        const result: RegisterResult = { registrasi: out, posisiAntrean }
        if (idempotencyKey) {
          await idempotencyFillTx(tx, 'event-register', actor.userId, eventId, idempotencyKey, {
            status: 201,
            body: result,
          })
        }
        return result
      })
    } catch (e) {
      if (
        e === IDEMPOTENCY_CONFLICT ||
        ((e as { code?: string })?.code === '55P03' && idempotencyKey && !claimState.done)
      ) {
        const replay = await pollEventReplay(actor.userId, eventId, idempotencyKey!)
        if (replay) return replay
        continue // pemenang rollback — klaim ulang
      }
      // LOW-3 (putaran 10): error Postgres mentah (mis. 55P03 dari FOR UPDATE
      // yang menabrak lock_timeout) dipetakan di sini — tanpa ini onError
      // global meneruskannya sebagai 500. mapPgError meneruskan AppError
      // dan error non-PG apa adanya; 55P03 -> 503 UPSTREAM_UNAVAILABLE.
      throw mapPgError(e)
    }
  }
  // 3x kalah klaim tanpa replay: pemenang tidak kunjung commit/rollback —
  // JUJUR sebagai 503 retryable (bukan 409 menyesatkan; pola LOW-3 C102).
  throw new AppError(
    503,
    'UPSTREAM_UNAVAILABLE',
    'Pendaftaran belum bisa dipastikan — coba lagi sebentar.',
  )
}

/**
 * Bentuk RegistrasiOut dari baris registrasi — varian transaksi dari
 * getRegistrasiOut (pool) di bawah: dipakai registerForEvent untuk mengisi
 * replay idempotency DI DALAM tx yang sama dengan INSERT registrasi.
 * LEFT JOIN (walkthrough 28 Nov D11): nama peserta TIDAK BOLEH membuat
 * baris registrasi hilang — bila baris mahasiswa/user penghubung tidak
 * ada, registrasi tetap kembali dengan nama null, bukan 404.
 */
async function getRegistrasiOutTx(
  tx: Tx,
  registrasiId: string,
  posisiAntrean: number | null,
): Promise<RegistrasiOut> {
  const rows = (await tx`
    SELECT r.id, r.event_id, r.mahasiswa_id, r.status, r.registered_at, u.nama AS nama_peserta
    FROM registrasi_event r
    LEFT JOIN mahasiswa m ON m.id = r.mahasiswa_id
    LEFT JOIN users u ON u.id = m.user_id
    WHERE r.id = ${registrasiId}`) as unknown as Array<{
    id: string
    event_id: string
    mahasiswa_id: string
    status: RegistrasiStatus
    registered_at: unknown
    nama_peserta: string | null
  }>
  const r = rows[0]
  if (!r) throw notFound('Registrasi')
  return {
    id: r.id, eventId: r.event_id, mahasiswaId: r.mahasiswa_id, namaPeserta: r.nama_peserta,
    status: r.status, registeredAt: iso(r.registered_at), posisiAntrean,
  }
}

async function getRegistrasiOut(registrasiId: string): Promise<RegistrasiOut> {
  const sql = getSql()
  const rows = (await sql`
    SELECT r.id, r.event_id, r.mahasiswa_id, r.status, r.registered_at, u.nama AS nama_peserta
    FROM registrasi_event r
    LEFT JOIN mahasiswa m ON m.id = r.mahasiswa_id
    LEFT JOIN users u ON u.id = m.user_id
    WHERE r.id = ${registrasiId}`) as unknown as Array<{
    id: string
    event_id: string
    mahasiswa_id: string
    status: RegistrasiStatus
    registered_at: unknown
    nama_peserta: string | null
  }>
  const r = rows[0]
  if (!r) throw notFound('Registrasi')
  let posisiAntrean: number | null = null
  if (r.status === 'waiting_list') {
    const pos = (await sql`
      SELECT COUNT(*)::int AS pos FROM registrasi_event
      WHERE event_id = ${r.event_id} AND status = 'waiting_list' AND registered_at <= ${r.registered_at as string}`) as unknown as Array<{ pos: number }>
    posisiAntrean = pos[0]?.pos ?? null
  }
  return {
    id: r.id, eventId: r.event_id, mahasiswaId: r.mahasiswa_id, namaPeserta: r.nama_peserta,
    status: r.status, registeredAt: iso(r.registered_at), posisiAntrean,
  }
}

// ---------------------------------------------------------------------------
// E07 — Batalkan pendaftaran (UC-35) + promosi waiting list otomatis
// ---------------------------------------------------------------------------

export interface CancelResult {
  registrasi: RegistrasiOut
  /** Pendaftar waiting list yang naik menggantikan kursi ini (bila ada). */
  dipromosikan: { registrasiId: string; mahasiswaId: string; userId: string } | null
}

/**
 * `terdaftar`/`waiting_list` -> `batal`. Bila yang batal adalah `terdaftar`,
 * SATU waiting list teratas (urut `registered_at` paling awal) naik menjadi
 * `terdaftar` DALAM transaksi yang sama + domain event `WaitingListPromoted`
 * (Core menulis notifikasi). `hadir` tidak bisa batal; `batal` tidak bisa
 * dibatalkan lagi (409).
 */
export async function cancelRegistration(actor: Actor, eventId: string, mahasiswaId: string): Promise<CancelResult> {
  assertActor(actor)
  const sql = getSql()
  const pendingEvents: DomainEvent[] = []
  const result = await sql.begin(async (tx) => {
    const t = asTx(tx)
    const ev = await getEventOr404(t, eventId)
    const rows = (await tx`
      SELECT id, status FROM registrasi_event
      WHERE event_id = ${eventId} AND mahasiswa_id = ${mahasiswaId} FOR UPDATE`) as unknown as Array<{
      id: string
      status: RegistrasiStatus
    }>
    const reg = rows[0]
    if (!reg) throw notFound('Pendaftaran')
    if (reg.status === 'hadir') {
      throw new AppError(409, 'CONFLICT_DETECTED', 'Sudah hadir — pendaftaran tidak bisa dibatalkan')
    }
    if (reg.status === 'batal') {
      // Batal dua kali = transisi ilegal -> 422 INVALID_TRANSITION (E07).
      throw new AppError(422, 'INVALID_TRANSITION', 'Pendaftaran sudah dibatalkan')
    }
    const statusLama = reg.status
    await tx`
      UPDATE registrasi_event SET status = 'batal', updated_at = now() WHERE id = ${reg.id}`
    await auditInTx(t, actor, 'EVENT_CANCEL_REGISTRATION', 'registrasi_event', reg.id, { status: statusLama }, { status: 'batal' })

    let dipromosikan: CancelResult['dipromosikan'] = null
    if (statusLama === 'terdaftar') {
      // Satu kursi kosong -> satu waiting list teratas naik (urut registered_at).
      const next = (await tx`
        SELECT r.id, r.mahasiswa_id, m.user_id
        FROM registrasi_event r
        JOIN mahasiswa m ON m.id = r.mahasiswa_id
        WHERE r.event_id = ${eventId} AND r.status = 'waiting_list'
        ORDER BY r.registered_at ASC, r.id ASC
        LIMIT 1 FOR UPDATE OF r`) as unknown as Array<{ id: string; mahasiswa_id: string; user_id: string }>
      if (next[0]) {
        await tx`
          UPDATE registrasi_event SET status = 'terdaftar', updated_at = now() WHERE id = ${next[0].id}`
        await auditInTx(t, actor, 'EVENT_WAITING_PROMOTED', 'registrasi_event', next[0].id, { status: 'waiting_list' }, { status: 'terdaftar' })
        dipromosikan = { registrasiId: next[0].id, mahasiswaId: next[0].mahasiswa_id, userId: next[0].user_id }
        pendingEvents.push({
          type: 'WaitingListPromoted', eventId, judul: ev.judul,
          registrasiId: next[0].id, mahasiswaId: next[0].mahasiswa_id, userId: next[0].user_id,
        })
      }
    }
    return { registrasiId: reg.id, dipromosikan }
  })
  emitDomainEvents(pendingEvents)
  return { registrasi: await getRegistrasiOut(result.registrasiId), dipromosikan: result.dipromosikan }
}

// ---------------------------------------------------------------------------
// E08 — Daftar pendaftar (UC-38)
// ---------------------------------------------------------------------------

export async function listRegistrations(actor: Actor, eventId: string): Promise<RegistrasiOut[]> {
  assertActor(actor)
  const sql = getSql()
  const ev = await getEventOr404(sql, eventId)
  assertEventReadable(ev, actor)
  // LEFT JOIN (walkthrough 28 Nov D11): nama peserta tidak boleh membuat
  // baris pendaftar hilang — baris mahasiswa/user penghubung yang tidak
  // ada menghasilkan nama null, bukan baris yang lenyap dari daftar.
  const rows = (await sql`
    SELECT r.id, r.event_id, r.mahasiswa_id, r.status, r.registered_at, u.nama AS nama_peserta
    FROM registrasi_event r
    LEFT JOIN mahasiswa m ON m.id = r.mahasiswa_id
    LEFT JOIN users u ON u.id = m.user_id
    WHERE r.event_id = ${eventId}
    ORDER BY
      CASE r.status WHEN 'hadir' THEN 0 WHEN 'terdaftar' THEN 1 WHEN 'waiting_list' THEN 2 ELSE 3 END,
      r.registered_at ASC`) as unknown as Array<{
    id: string
    event_id: string
    mahasiswa_id: string
    status: RegistrasiStatus
    registered_at: unknown
    nama_peserta: string | null
  }>
  // Posisi antrean dihitung sekali (urut registered_at) — bukan N+1 query.
  let nomor = 0
  return rows.map((r) => {
    const posisiAntrean = r.status === 'waiting_list' ? ++nomor : null
    return {
      id: r.id, eventId: r.event_id, mahasiswaId: r.mahasiswa_id, namaPeserta: r.nama_peserta,
      status: r.status, registeredAt: iso(r.registered_at), posisiAntrean,
    }
  })
}

// ---------------------------------------------------------------------------
// E10 — Token QR event (UC-36)
// ---------------------------------------------------------------------------

interface QrTokenRow {
  id: string
  event_id: string
  token: string
  berlaku_dari: unknown
  berlaku_sampai: unknown
  status: 'aktif' | 'kedaluwarsa' | 'dicabut'
}

function toQrTokenOut(r: QrTokenRow): QrTokenOut {
  return {
    id: r.id, eventId: r.event_id, token: r.token,
    berlakuDari: iso(r.berlaku_dari), berlakuSampai: iso(r.berlaku_sampai), status: r.status,
  }
}

/** Masa berlaku token = jam acara + toleransi (30 mnt sebelum mulai s.d. 30 mnt sesudah selesai). */
function tokenWindow(ev: EventRow): { dari: Date; sampai: Date } {
  return attendanceWindow(ev)
}

/** Tandai token yang sudah lewat masa berlakunya sebagai `kedaluwarsa` (housekeeping malas). */
async function expireOldTokens(sql: Sql | Tx, eventId: string): Promise<void> {
  await sql`
    UPDATE qr_token_event SET status = 'kedaluwarsa', updated_at = now()
    WHERE event_id = ${eventId} AND status = 'aktif' AND berlaku_sampai <= now()`
}

/**
 * Ambil token aktif yang masih berlaku; bila tidak ada, buat baru.
 * Token = string acak 6 karakter (bukan urutan, bukan ID event) — dipakai
 * sebagai isi QR SEKALIGUS kode manual (satu validasi, §2i butir 2).
 * Dipakai route POST /:id/qr-token (pembuatan token adalah MUTASI, jadi
 * harus POST — putaran 11, RENDAH-1). Audit hanya saat token BARU dibuat.
 * Putaran 13 (item 7): kembalikan flag `created` — route butuh tahu apakah
 * token ini BARU dibuat (201) atau sudah ada (200). Balapan paralel: yang
 * kalah INSERT (23505) mengambil token pemenang dan `created: false`.
 */
export async function createQrToken(actor: Actor, eventId: string): Promise<{ token: QrTokenOut; created: boolean }> {
  assertActor(actor)
  const sql = getSql()
  const ev = await getEventOr404(sql, eventId)
  assertEventReadable(ev, actor)
  if (ev.status === 'selesai' || ev.status === 'dibatalkan') {
    throw new AppError(409, 'CONFLICT_DETECTED', `Event berstatus ${ev.status} — token QR tidak bisa dibuat`)
  }
  // Jendela lewat TIDAK menolak pengambilan token: token boleh diambil untuk
  // event yang sudah berakhir — VALIDITASNYA ditegakkan saat presensi
  // (recordAttendance -> 422 bila jendela/token kedaluwarsa, E09 "token
  // kedaluwarsa"). Menolak di sini (409) membuat test itu tidak bisa
  // menyiapkan tokennya. (Diubah rekonsiliasi 25 Nov 2026.)
  await expireOldTokens(sql, eventId)
  const existing = (await sql`
    SELECT id, event_id, token, berlaku_dari, berlaku_sampai, status
    FROM qr_token_event
    WHERE event_id = ${eventId} AND status = 'aktif' AND berlaku_sampai > now()
    ORDER BY created_at DESC LIMIT 1`) as unknown as QrTokenRow[]
  if (existing[0]) return { token: toQrTokenOut(existing[0]), created: false }
  return createQrTokenRow(actor, ev)
}

/** Alias lama (dipakai sebelum putaran 11): sama dengan createQrToken (tanpa flag created). */
export async function getOrCreateQrToken(actor: Actor, eventId: string): Promise<QrTokenOut> {
  return (await createQrToken(actor, eventId)).token
}

/**
 * READ-ONLY (putaran 11, RENDAH-1): kembalikan token aktif yang ada, 404
 * bila tidak ada — TANPA INSERT, TANPA audit, TANPA expireOldTokens
 * (UPDATE status pun mutasi — GET tidak boleh menulis apa pun). Dipakai
 * route GET /:id/qr-token. Bila event selesai/dibatalkan dan token masih
 * aktif, token tetap dikembalikan (validitas ditegakkan saat presensi).
 *
 * Walkthrough 28 Nov D1 / RBAC-FIX P3: token yang BARU dibuat POST HARUS
 * bisa dibaca GET — sebelumnya fetchActiveQrToken menyaring
 * `berlaku_sampai > now()`, sehingga token untuk event yang jendelanya
 * sudah lewat (mis. seed Workshop 16.00–18.00 dibaca malam hari) langsung
 * "tidak ditemukan" padahal POST baru saja 201. Status 'aktif' adalah
 * sumber kebenaran untuk BACA; kedaluwarsa ditegakkan saat presensi
 * (recordAttendance memeriksa jendela event + jendela token) dan ditandai
 * malas oleh jalur tulis (expireOldTokens).
 */
export async function getQrToken(actor: Actor, eventId: string): Promise<QrTokenOut> {
  assertActor(actor)
  const sql = getSql()
  const ev = await getEventOr404(sql, eventId)
  assertEventReadable(ev, actor)
  const existing = await fetchActiveQrToken(eventId)
  if (!existing) throw notFound('Token QR')
  return existing
}

/**
 * Baca token QR untuk PRESENSI (/attend — putaran perbaikan 2, walkthrough
 * 28 Nov 2026): akar masalahnya BUKAN backend — "Mulai acara" SUDAH membuat
 * token (terverifikasi live pada event test panitia) — melainkan tidak ada
 * OrganizerDashboard tidak pernah memanggil GET qr-token dan AttendPage
 * tidak pernah mengambil token untuk `?event=`, padahal komponen QrDisplay
 * sudah ada dan tidak dipakai di mana pun.
 *
 * Jalur ini dipakai /attend saat event sedang BERLANGSUNG, untuk SEMUA peran * yang login (bukan hanya penyelenggara): peserta yang membuka
 * /attend?event=<id> harus melihat kode yang sama dengan layar panitia.
 * Gerbangnya adalah status `berlangsung` — sebelum mulai / sesudah selesai
 * tetap 404 ("Belum ada kode QR"). Membaca kode TIDAK sama dengan check-in:
 * recordAttendance tetap menegakkan registrasi `terdaftar` + jendela
 * presensi + token aktif, jadi non-pendaftar yang melihat kode tetap tidak
 * bisa mencatat kehadiran. Token memang didesain tampil di layar proyektor
 * — kerahasiaannya bukan penegak presensi.
 */
export async function getQrTokenForAttendance(actor: Actor, eventId: string): Promise<QrTokenOut> {
  assertActor(actor)
  const sql = getSql()
  const ev = await getEventOr404(sql, eventId)
  if (ev.status !== 'berlangsung') throw notFound('Token QR')
  const existing = await fetchActiveQrToken(eventId)
  if (!existing) throw notFound('Token QR')
  return existing
}

/**
 * Token 'aktif' terbaru untuk satu event — TANPA filter jendela waktu
 * (lihat getQrToken: GET harus mengembalikan token yang baru dibuat POST,
 * dan scan-lah yang menegakkan kedaluwarsa, bukan baca). Dipakai getQrToken
 * (GET) + jalur retry 23505 createQrTokenRow (kembalikan token pemenang).
 * Jalur tulis (createQrToken) memanggil expireOldTokens DULU, jadi token
 * lewat jendela sudah berstatus 'kedaluwarsa' sebelum fetch ini dipakai
 * di sana — tidak ada token mati yang lolos sebagai "baru".
 */
async function fetchActiveQrToken(eventId: string): Promise<QrTokenOut | null> {
  const sql = getSql()
  const rows = (await sql`
    SELECT id, event_id, token, berlaku_dari, berlaku_sampai, status
    FROM qr_token_event
    WHERE event_id = ${eventId} AND status = 'aktif'
    ORDER BY created_at DESC LIMIT 1`) as unknown as QrTokenRow[]
  return rows[0] ? toQrTokenOut(rows[0]) : null
}

async function createQrTokenRow(actor: Actor, ev: EventRow): Promise<{ token: QrTokenOut; created: boolean }> {
  const sql = getSql()
  const w = tokenWindow(ev)
  // Token UNIQUE + partial-unique (event_id) WHERE status='aktif'
  // (migrasi 017) — bentrok diulang maks. 5 kali. Dua penyebab 23505:
  // (a) bentrok token acak (sangat kecil) -> coba token baru; (b) balapan
  // getOrCreate paralel: pemenang sudah INSERT token aktif -> ambil token
  // aktif itu (retry ambil token aktif) dan kembalikan, JANGAN buat kedua.
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = generateQrToken()
    try {
      const created = await sql.begin(async (tx) => {
        const t = asTx(tx)
        const rows = (await tx`
          INSERT INTO qr_token_event (event_id, token, token_hash, berlaku_dari, berlaku_sampai, status, dibuat_oleh)
          VALUES (${ev.id}, ${token}, ${sha256Hex(token)}, ${w.dari.toISOString()}, ${w.sampai.toISOString()}, 'aktif', ${actor.userId})
          RETURNING id, event_id, token, berlaku_dari, berlaku_sampai, status`) as unknown as QrTokenRow[]
        await auditInTx(t, actor, 'EVENT_QR_TOKEN_CREATE', 'qr_token_event', rows[0].id, null, {
          event_id: ev.id, berlaku_dari: w.dari.toISOString(), berlaku_sampai: w.sampai.toISOString(),
        })
        return rows[0]
      })
      return { token: toQrTokenOut(created), created: true }
    } catch (e) {
      if ((e as { code?: string })?.code === '23505') {
        const existing = await fetchActiveQrToken(ev.id)
        if (existing) return { token: existing, created: false }
        continue
      }
      throw mapEventPgError(e)
    }
  }
  throw new AppError(500, 'INTERNAL_ERROR', 'Gagal membuat token QR unik — coba lagi')
}

/**
 * Rotate token: token aktif lama LANGSUNG kedaluwarsa, lalu token baru
 * dibuat. Dipakai saat token diduga bocor / QR diganti.
 *
 * TRADE-OFF (putaran 10, LOW-4 — keputusan sadar, dicatat di sini):
 * panduan §2i butir 7 dulu memberi token lama grace period 30 detik
 * (tetap bisa dipakai sebentar). Grace itu TIDAK KOMPATIBEL dengan
 * partial-unique (event_id) WHERE status='aktif' (migrasi 017) — selama
 * grace, dua baris 'aktif' untuk satu event harus ada, dan index itu
 * menolak INSERT token baru. Karena rotate dipakai justru saat token
 * diduga bocor, invalidasi langsung adalah perilaku yang lebih aman;
 * grace 30 detik dicabut. Bila grace kelak dibutuhkan lagi, butuh status
 * token baru (mis. 'grace') + validasi presensi yang mengenalinya — bukan
 * sekadar mengembalikan kode lama.
 *
 * LOW-1 (putaran 11): rotate dulu 500 bila token lama sudah kedaluwarsa —
 * token aktif yang sudah lewat tetap berstatus 'aktif', sehingga INSERT
 * token baru menabrak partial-unique (event_id) WHERE status='aktif'
 * (23505, 5x retry lalu 500). `expireOldTokens` di awal rotate menandai
 * token lewat itu `kedaluwarsa` dulu, jadi INSERT berikutnya lolos.
 */
export async function rotateQrToken(actor: Actor, eventId: string): Promise<QrTokenOut> {
  assertActor(actor)
  const sql = getSql()
  const ev = await getEventOr404(sql, eventId)
  assertEventOwnerOrAdmin(ev, actor)
  if (ev.status === 'selesai' || ev.status === 'dibatalkan') {
    throw new AppError(409, 'CONFLICT_DETECTED', `Event berstatus ${ev.status} — token QR tidak bisa di-rotate`)
  }
  await expireOldTokens(sql, eventId)
  await sql.begin(async (tx) => {
    const t = asTx(tx)
    const lama = (await tx`
      UPDATE qr_token_event SET status = 'kedaluwarsa', updated_at = now()
      WHERE event_id = ${eventId} AND status = 'aktif' AND berlaku_sampai > now()
      RETURNING id`) as unknown as Array<{ id: string }>
    if (lama[0]) {
      await auditInTx(t, actor, 'EVENT_QR_TOKEN_ROTATE', 'qr_token_event', lama[0].id, null, {
        token_lama: 'kedaluwarsa',
      })
    }
  })
  return (await createQrTokenRow(actor, ev)).token
}

/** Cabut token (mis. token bocor). Token `dicabut` menolak semua scan. */
export async function revokeQrToken(actor: Actor, eventId: string, tokenId: string): Promise<QrTokenOut> {
  assertActor(actor)
  const sql = getSql()
  const ev = await getEventOr404(sql, eventId)
  assertEventOwnerOrAdmin(ev, actor)
  const revoked = await sql.begin(async (tx) => {
    const t = asTx(tx)
    const rows = (await tx`
      UPDATE qr_token_event
      SET status = 'dicabut', dicabut_oleh = ${actor.userId}, dicabut_at = now(), updated_at = now()
      WHERE id = ${tokenId} AND event_id = ${eventId} AND status = 'aktif'
      RETURNING id, event_id, token, berlaku_dari, berlaku_sampai, status`) as unknown as QrTokenRow[]
    if (rows.length === 0) throw notFound('Token QR aktif')
    await auditInTx(t, actor, 'EVENT_QR_TOKEN_REVOKE', 'qr_token_event', rows[0].id, { status: 'aktif' }, { status: 'dicabut' })
    return rows[0]
  })
  return toQrTokenOut(revoked)
}

// ---------------------------------------------------------------------------
// E09 — Presensi (UC-36)
// ---------------------------------------------------------------------------

export interface RecordAttendanceInput {
  eventId: string
  /** Token QR ATAU kode manual — satu string, satu validasi (P0-06). */
  code: string
  mahasiswaId: string
  /** Panitia yang mencatat (mode scan panitia) atau peserta sendiri (mode self check-in). */
  dicatatOleh: Actor
  metode: PresensiMetode
}

/** Dipakai route E09 SEBELUM validasi registrasi_id: panitia lain (bukan
 *  pemilik event) -> 404, bukan 400 — request presensi ke event yang bukan
 *  miliknya tidak bermakna apa pun isi body-nya (E09 IDOR). Super Admin
 *  bebas. Mahasiswa (self check-in) tidak memakai fungsi ini. */
export async function assertPanitiaOwnsEvent(actor: Actor, eventId: string): Promise<void> {
  const sql = getSql()
  const ev = await getEventOr404(sql, eventId)
  assertEventOwnerOrAdmin(ev, actor)
}

/**
 * SATU jalur validasi untuk token QR dan kode manual (panduan §2i butir 2):
 * token aktif + dalam masa berlaku + registrasi `terdaftar` + event
 * berlangsung (toleransi +-30 mnt) + belum pernah hadir.
 * Sukses -> `registrasi.status = hadir` + satu baris `presensi_event`
 * DALAM SATU transaksi (baris registrasi di-FOR UPDATE supaya dua scan
 * bersamaan tidak lolos berdua). Scan kedua -> DUPLICATE 409.
 */
export async function recordAttendance(input: RecordAttendanceInput): Promise<PresensiOut> {
  assertActor(input.dicatatOleh)
  const code = normalizeCode(input.code)
  if (!code) throw new AppError(400, 'VALIDATION_ERROR', 'Token QR / kode manual wajib diisi')
  const sql = getSql()
  const now = new Date()
  const pendingEvents: DomainEvent[] = []
  let registrasiId = ''
  const presensi = await sql.begin(async (tx) => {
    const t = asTx(tx)
    const ev = await getEventOr404(t, input.eventId, true)
    // IDOR presensi: panitia HANYA boleh mencatat di event miliknya sendiri
    // (bukan panitia lain) -> 404. Mahasiswa (self check-in) tidak dicek di
    // sini — registrasi milik sesi itu yang dicek di bawah. Super Admin bebas.
    if (
      input.dicatatOleh.roles.includes('panitia_event') &&
      !isSuperAdmin(input.dicatatOleh) &&
      ev.penyelenggara_id !== input.dicatatOleh.userId
    ) {
      throw notFound('Event')
    }
    // --- Jendela presensi (rekonsiliasi 25 Nov 2026): tiga kasus dibedakan,
    //     bukan satu 409. Status bukan publikasi/berlangsung -> 422
    //     INVALID_TRANSITION; belum masuk jendela -> 422 INVALID_TRANSITION;
    //     jendela sudah lewat -> 422 VALIDATION_ERROR (test B2 memilih 422
    //     dan qrPayload.ts memetakan 422 -> invalid_or_expired).
    if (ev.status !== 'publikasi' && ev.status !== 'berlangsung') {
      throw new AppError(
        422, 'INVALID_TRANSITION',
        `Event berstatus ${ev.status} — presensi hanya saat event berlangsung`,
      )
    }
    const w = attendanceWindow(ev)
    if (now < w.dari) {
      throw new AppError(422, 'INVALID_TRANSITION', 'Presensi belum dibuka — jendela presensi dimulai 30 menit sebelum acara')
    }
    if (now > w.sampai) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Jendela presensi sudah ditutup (30 menit sesudah acara selesai)')
    }
    // --- Validasi token (berlaku untuk QR maupun kode manual) ---
    // Putaran 12 (RENDAH-1): verifikasi memakai HASH (token_hash, migrasi
    // 018) — TIDAK LAGI `WHERE token = <input>`. Fallback plaintext hanya
    // untuk baris yang token_hash-nya NULL (DB belum di-backfill); bila hash
    // ADA tapi tidak cocok, fallback tidak boleh lolos (hash mismatch =
    // token salah, bukan baris lama).
    const tokens = (await tx`
      SELECT id, event_id, token, berlaku_dari, berlaku_sampai, status
      FROM qr_token_event
      WHERE token_hash = ${sha256Hex(code)} OR (token_hash IS NULL AND token = ${code})
      FOR UPDATE`) as unknown as QrTokenRow[]
    const token = tokens[0]
    if (!token || token.event_id !== ev.id) {
      throw new AppError(409, 'CONFLICT_DETECTED', 'Token QR / kode manual tidak dikenal untuk event ini')
    }
    if (token.status !== 'aktif') {
      throw new AppError(409, 'CONFLICT_DETECTED', 'Token QR / kode manual sudah tidak aktif')
    }
    if (now < new Date(token.berlaku_dari as string) || now > new Date(token.berlaku_sampai as string)) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Token QR / kode manual sudah kedaluwarsa')
    }
    // --- Validasi registrasi ---
    const regs = (await tx`
      SELECT id, status FROM registrasi_event
      WHERE event_id = ${ev.id} AND mahasiswa_id = ${input.mahasiswaId} FOR UPDATE`) as unknown as Array<{
      id: string
      status: RegistrasiStatus
    }>
    const reg = regs[0]
    if (!reg) throw notFound('Pendaftaran peserta pada event ini')
    if (reg.status === 'hadir') {
      throw new AppError(409, 'DUPLICATE', 'DUPLICATE: peserta sudah tercatat hadir')
    }
    if (reg.status === 'waiting_list') {
      throw new AppError(409, 'CONFLICT_DETECTED', 'Peserta masih waiting list — belum bisa presensi')
    }
    if (reg.status === 'batal') {
      throw new AppError(409, 'CONFLICT_DETECTED', 'Pendaftaran sudah dibatalkan')
    }
    registrasiId = reg.id
    // --- Tulis presensi + ubah status DALAM SATU transaksi ---
    let presensiRow: { id: string; waktu_scan: unknown }
    try {
      const rows = (await tx`
        INSERT INTO presensi_event (registrasi_id, metode, waktu_scan, dicatat_oleh, qr_token_id)
        VALUES (${reg.id}, ${input.metode}, now(), ${input.dicatatOleh.userId}, ${token.id})
        RETURNING id, waktu_scan`) as unknown as Array<{ id: string; waktu_scan: unknown }>
      presensiRow = rows[0]
    } catch (e) {
      // UNIQUE registrasi_id — scan kedua yang lolos cek di atas (balapan).
      if ((e as { code?: string })?.code === '23505') {
        throw new AppError(409, 'DUPLICATE', 'DUPLICATE: peserta sudah tercatat hadir')
      }
      throw e
    }
    await tx`
      UPDATE registrasi_event SET status = 'hadir', updated_at = now() WHERE id = ${reg.id}`
    await auditInTx(t, input.dicatatOleh, 'EVENT_ATTENDANCE', 'presensi_event', presensiRow.id,
      { registrasi_status: 'terdaftar' }, { registrasi_status: 'hadir', metode: input.metode })
    const userRows = (await tx`
      SELECT m.user_id FROM mahasiswa m WHERE m.id = ${input.mahasiswaId}`) as unknown as Array<{ user_id: string }>
    pendingEvents.push({
      type: 'AttendanceRecorded', eventId: ev.id, registrasiId: reg.id,
      mahasiswaId: input.mahasiswaId, userId: userRows[0]?.user_id ?? '',
    })
    return { id: presensiRow.id, waktuScan: iso(presensiRow.waktu_scan) }
  })
  emitDomainEvents(pendingEvents)
  // Sertifikat TIDAK diterbitkan di sini: presensi mensyaratkan event
  // berlangsung, sedangkan penerbitan otomatis terjadi saat event menjadi
  // `selesai` (updateEvent) atau manual lewat E12. Jalur itu memakai
  // issueCertificatesForEvent yang sama — jangan tulis dua kali (§3.3).
  return {
    id: presensi.id, registrasiId, eventId: input.eventId, mahasiswaId: input.mahasiswaId,
    metode: input.metode, waktuScan: presensi.waktuScan, sertifikatTerbitOtomatis: false,
  }
}

// ---------------------------------------------------------------------------
// Sertifikat — E12 terbitkan, E11 sertifikat saya, E13 unduh (UC-37)
// ---------------------------------------------------------------------------

interface SertifikatRow {
  id: string
  registrasi_id: string
  kode_verifikasi: string
  file_url: string
  nama_peserta_snapshot: string
  nama_event_snapshot: string
  diterbitkan_at: unknown
}

function toSertifikatOut(r: SertifikatRow, eventId: string): SertifikatOut {
  return {
    id: r.id, registrasiId: r.registrasi_id, eventId,
    kodeVerifikasi: r.kode_verifikasi, fileUrl: r.file_url,
    namaPeserta: r.nama_peserta_snapshot, namaEvent: r.nama_event_snapshot,
    diterbitkanAt: iso(r.diterbitkan_at),
  }
}

/**
 * Terbitkan SATU sertifikat. GERBANG LAPIS 1 (service): tolak 422 INVALID_TRANSITION bila
 * registrasi bukan `hadir`. LAPIS 2 (trigger DB `trg_sertifikat_hanya_hadir`)
 * menolak INSERT bila bukan `hadir` — keduanya harus ada (P0-07).
 *
 * Urutan efek samping: PDF dibuat -> upload MinIO -> INSERT + audit dalam
 * SATU transaksi. Bila transaksi gagal sesudah upload, objek MinIO dihapus
 * (jangan biarkan orphan — pola `core/upload.ts`).
 * `file_url` menyimpan object key MinIO (`sertifikat/<uuid>.pdf`) di bucket
 * env.minioBucket — BUKAN URL publik (MinIO hanya localhost); unduh lewat
 * streaming backend (E13).
 */
export async function issueCertificateForRegistration(actor: Actor, registrasiId: string): Promise<SertifikatOut> {
  assertActor(actor)
  const sql = getSql()
  const reg = (await sql`
    SELECT r.id, r.event_id, r.mahasiswa_id, r.status, e.judul, e.tanggal::text AS tanggal,
           u.nama AS nama_peserta, u.id AS user_id
    FROM registrasi_event r
    JOIN event e ON e.id = r.event_id
    JOIN mahasiswa m ON m.id = r.mahasiswa_id
    JOIN users u ON u.id = m.user_id
    WHERE r.id = ${registrasiId}`) as unknown as Array<{
    id: string
    event_id: string
    mahasiswa_id: string
    status: RegistrasiStatus
    judul: string
    tanggal: string
    nama_peserta: string
    user_id: string
  }>
  const r = reg[0]
  if (!r) throw notFound('Registrasi')
  // --- Gerbang lapis 1 (service): 422 INVALID_TRANSITION bila bukan hadir ---
  // (panduan §2i + sertifikat test C1: ini gerbang STATUS, bukan validasi
  // field — jangan ubah ke 400 VALIDATION_ERROR.)
  if (r.status !== 'hadir') {
    throw new AppError(422, 'INVALID_TRANSITION', `Sertifikat hanya diterbitkan bila registrasi berstatus hadir (saat ini: ${r.status})`)
  }
  const ev = await getEventOr404(sql, r.event_id)
  assertEventOwnerOrAdmin(ev, actor)
  const sudah = (await sql`
    SELECT id FROM sertifikat WHERE registrasi_id = ${registrasiId}`) as unknown as Array<{ id: string }>
  if (sudah[0]) {
    throw new AppError(409, 'CONFLICT_DETECTED', 'Sertifikat sudah pernah diterbitkan untuk registrasi ini')
  }
  const kode = generateVerificationCode()
  const pdf = buildCertificatePdf({
    namaPeserta: r.nama_peserta,
    namaEvent: r.judul,
    tanggal: r.tanggal,
    kodeVerifikasi: kode,
    verificationUrl: verificationUrl(kode),
  })
  const key = `sertifikat/${crypto.randomUUID()}.pdf`
  await s3.write(key, new Blob([pdf as unknown as BlobPart], { type: 'application/pdf' }), { type: 'application/pdf' })
  try {
    const created = await sql.begin(async (tx) => {
      const t = asTx(tx)
      // Gerbang lapis 2 (trigger DB) berjalan di INSERT ini.
      const rows = (await tx`
        INSERT INTO sertifikat (registrasi_id, kode_verifikasi, kode_verifikasi_hash, file_url, nama_peserta_snapshot, nama_event_snapshot)
        VALUES (${registrasiId}, ${kode}, ${sha256Hex(kode)}, ${key}, ${r.nama_peserta}, ${r.judul})
        RETURNING id, registrasi_id, kode_verifikasi, file_url, nama_peserta_snapshot, nama_event_snapshot, diterbitkan_at`) as unknown as SertifikatRow[]
      // Audit TIDAK mencatat kode plaintext (putaran 12, RENDAH-1) — hanya
      // hash-nya (cukup untuk korelasi, tidak cukup untuk memakai kode).
      await auditInTx(t, actor, 'CERTIFICATE_ISSUE', 'sertifikat', rows[0].id,
        { registrasi_status: 'hadir' }, { kode_verifikasi_hash: sha256Hex(kode) })
      return rows[0]
    })
    emitDomainEvents([{
      type: 'CertificateIssued', eventId: r.event_id, registrasiId,
      mahasiswaId: r.mahasiswa_id, userId: r.user_id, kodeVerifikasi: kode,
    }])
    return toSertifikatOut(created, r.event_id)
  } catch (e) {
    // INSERT gagal (mis. trigger menolak / balapan sertifikat ganda) -> hapus objek MinIO.
    await deleteFromMinio(key).catch(() => {})
    if ((e as { code?: string })?.code === '23505') {
      throw new AppError(409, 'CONFLICT_DETECTED', 'Sertifikat sudah pernah diterbitkan untuk registrasi ini')
    }
    // Pesan trigger "sertifikat hanya boleh diterbitkan bila ..." -> 422 INVALID_TRANSITION
    // (gerbang status yang sama, lapis DB — lihat gerbang lapis 1 di atas).
    if (e instanceof Error && e.message.includes('sertifikat hanya boleh diterbitkan')) {
      throw new AppError(422, 'INVALID_TRANSITION', e.message)
    }
    throw mapEventPgError(e)
  }
}

export interface IssueCertificatesResult {
  diterbitkan: SertifikatOut[]
  sudahAda: number
  gagal: Array<{ registrasiId: string; error: string }>
}

/**
 * E12 — Terbitkan sertifikat untuk SEMUA `hadir` yang belum punya sertifikat
 * pada satu event. Dipakai panitia secara manual DAN otomatis saat event
 * menjadi `selesai` (updateEvent) — satu fungsi, jangan tulis dua kali (§3.3).
 * Per-registrasi diproses berurutan; satu gagal tidak menggagalkan yang lain.
 */
export async function issueCertificatesForEvent(actor: Actor, eventId: string): Promise<IssueCertificatesResult> {
  assertActor(actor)
  const sql = getSql()
  const ev = await getEventOr404(sql, eventId)
  assertEventOwnerOrAdmin(ev, actor)
  const hadir = (await sql`
    SELECT r.id FROM registrasi_event r
    LEFT JOIN sertifikat s ON s.registrasi_id = r.id
    WHERE r.event_id = ${eventId} AND r.status = 'hadir' AND s.id IS NULL
    ORDER BY r.registered_at ASC`) as unknown as Array<{ id: string }>
  // Gerbang E12: bila TIDAK ADA satu pun yang hadir SAMA SEKALI tetapi ADA
  // pendaftar aktif (terdaftar/waiting_list) -> 422 INVALID_TRANSITION
  // ("BUKAN hadir (hanya terdaftar)"). Bila tidak ada pendaftar sama sekali
  // -> 200 dengan daftar kosong (asumsi C1), bukan error.
  if (hadir.length === 0) {
    const agg = (await sql`
      SELECT
        COUNT(*) FILTER (WHERE status = 'hadir')::int AS total_hadir,
        COUNT(*) FILTER (WHERE status IN ('terdaftar', 'waiting_list'))::int AS aktif
      FROM registrasi_event WHERE event_id = ${eventId}`) as unknown as Array<{ total_hadir: number; aktif: number }>
    const totalHadir = agg[0]?.total_hadir ?? 0
    const aktif = agg[0]?.aktif ?? 0
    if (totalHadir === 0 && aktif > 0) {
      throw new AppError(422, 'INVALID_TRANSITION', 'Belum ada peserta yang hadir — sertifikat hanya diterbitkan untuk yang hadir')
    }
  }
  const diterbitkan: SertifikatOut[] = []
  const gagal: IssueCertificatesResult['gagal'] = []
  for (const h of hadir) {
    try {
      diterbitkan.push(await issueCertificateForRegistration(actor, h.id))
    } catch (e) {
      gagal.push({ registrasiId: h.id, error: e instanceof Error ? e.message : String(e) })
    }
  }
  const sudahAda = (await sql`
    SELECT COUNT(*)::int AS n FROM sertifikat s
    JOIN registrasi_event r ON r.id = s.registrasi_id
    WHERE r.event_id = ${eventId}`) as unknown as Array<{ n: number }>
  return { diterbitkan, sudahAda: sudahAda[0]?.n ?? 0, gagal }
}

/** E11 — Sertifikat saya (yang sudah terbit). */
export async function listMyCertificates(mahasiswaId: string): Promise<SertifikatOut[]> {
  const sql = getSql()
  const rows = (await sql`
    SELECT s.id, s.registrasi_id, s.kode_verifikasi, s.file_url,
           s.nama_peserta_snapshot, s.nama_event_snapshot, s.diterbitkan_at, r.event_id
    FROM sertifikat s
    JOIN registrasi_event r ON r.id = s.registrasi_id
    WHERE r.mahasiswa_id = ${mahasiswaId}
    ORDER BY s.diterbitkan_at DESC`) as unknown as Array<SertifikatRow & { event_id: string }>
  return rows.map((r) => toSertifikatOut(r, r.event_id))
}

/**
 * E11b — Sertifikat event yang diselenggarakan pemanggil (putaran perbaikan
 * 2, walkthrough 28 Nov 2026): `GET /sertifikat/me` di-gate MAHASISWA_ROLES
 * saja, jadi panitia selalu 403 "peran panitia_event tidak berhak" di
 * /event/sertifikat — padahal halaman itu satu-satunya jalan panitia melihat
 * sertifikat event-nya. Panitia mendapat sertifikat SEMUA event yang
 * penyelenggara_id-nya dirinya; Super Admin mendapat semuanya (pengawasan).
 * Unduh tetap lewat E13 yang sudah mengizinkan panitia pembuat.
 */
export async function listCertificatesForOrganizer(actor: Actor): Promise<SertifikatOut[]> {
  assertActor(actor)
  const sql = getSql()
  const rows = (
    isSuperAdmin(actor)
      ? ((await sql`
          SELECT s.id, s.registrasi_id, s.kode_verifikasi, s.file_url,
                 s.nama_peserta_snapshot, s.nama_event_snapshot, s.diterbitkan_at, r.event_id
          FROM sertifikat s
          JOIN registrasi_event r ON r.id = s.registrasi_id
          JOIN event e ON e.id = r.event_id
          ORDER BY s.diterbitkan_at DESC`) as unknown as Array<SertifikatRow & { event_id: string }>)
      : ((await sql`
          SELECT s.id, s.registrasi_id, s.kode_verifikasi, s.file_url,
                 s.nama_peserta_snapshot, s.nama_event_snapshot, s.diterbitkan_at, r.event_id
          FROM sertifikat s
          JOIN registrasi_event r ON r.id = s.registrasi_id
          JOIN event e ON e.id = r.event_id
          WHERE e.penyelenggara_id = ${actor.userId}
          ORDER BY s.diterbitkan_at DESC`) as unknown as Array<SertifikatRow & { event_id: string }>)
  ) as Array<SertifikatRow & { event_id: string }>
  return rows.map((r) => toSertifikatOut(r, r.event_id))
}

/**
 * E13 — Siapkan unduhan PDF. Hanya pemilik sertifikat, panitia pembuat event,
 * atau Super Admin. Route memanggil `streamFromMinio(key, 'application/pdf',
 * filename)` dari `core/upload.ts` dengan hasil fungsi ini.
 */
export async function getCertificateDownload(actor: Actor, sertifikatId: string): Promise<CertificateDownload> {
  assertActor(actor)
  const sql = getSql()
  const rows = (await sql`
    SELECT s.id, s.file_url, s.kode_verifikasi, s.nama_peserta_snapshot, s.nama_event_snapshot,
           s.diterbitkan_at, r.id AS registrasi_id, r.event_id, r.mahasiswa_id, m.user_id, e.penyelenggara_id
    FROM sertifikat s
    JOIN registrasi_event r ON r.id = s.registrasi_id
    JOIN mahasiswa m ON m.id = r.mahasiswa_id
    JOIN event e ON e.id = r.event_id
    WHERE s.id = ${sertifikatId}`) as unknown as Array<{
    id: string
    file_url: string
    kode_verifikasi: string
    nama_peserta_snapshot: string
    nama_event_snapshot: string
    diterbitkan_at: unknown
    registrasi_id: string
    event_id: string
    mahasiswa_id: string
    user_id: string
    penyelenggara_id: string
  }>
  const s = rows[0]
  if (!s) throw notFound('Sertifikat')
  if (s.user_id !== actor.userId && s.penyelenggara_id !== actor.userId && !isSuperAdmin(actor)) {
    // IDOR sertifikat (asumsi C2): mahasiswa lain (sesama peserta) -> 404
    // (jangan bocorkan keberadaan sertifikat); peran lain (dosen, panitia
    // event lain) -> 403.
    if (actor.roles.includes('mahasiswa')) throw notFound('Sertifikat')
    throw new AppError(403, 'FORBIDDEN', 'Hanya pemilik sertifikat / panitia pembuat event yang boleh mengunduh')
  }
  return {
    key: s.file_url, filename: `sertifikat-${s.kode_verifikasi}.pdf`, mime: 'application/pdf',
    sertifikat: {
      id: s.id, registrasiId: s.registrasi_id, eventId: s.event_id,
      kodeVerifikasi: s.kode_verifikasi, fileUrl: s.file_url,
      namaPeserta: s.nama_peserta_snapshot, namaEvent: s.nama_event_snapshot,
      diterbitkanAt: iso(s.diterbitkan_at),
    },
  }
}

// ---------------------------------------------------------------------------
// E14 — Rekap event (UC-38) + export CSV
// ---------------------------------------------------------------------------

export async function getEventRecap(actor: Actor, eventId: string): Promise<EventRecap> {
  assertActor(actor)
  const sql = getSql()
  const ev = await getEventOr404(sql, eventId)
  assertEventReadable(ev, actor)
  const c = await countRegistrations(sql, eventId)
  // LEFT JOIN (walkthrough 28 Nov D11 — sama seperti listRegistrations):
  // nama pendaftar tidak boleh menghilangkan baris rekap.
  const pendaftar = (await sql`
    SELECT r.id AS registrasi_id, u.nama AS nama_peserta, r.status, r.registered_at
    FROM registrasi_event r
    LEFT JOIN mahasiswa m ON m.id = r.mahasiswa_id
    LEFT JOIN users u ON u.id = m.user_id
    WHERE r.event_id = ${eventId}
    ORDER BY r.registered_at ASC`) as unknown as Array<{
    registrasi_id: string
    nama_peserta: string | null
    status: RegistrasiStatus
    registered_at: unknown
  }>
  const sertifikat = (await sql`
    SELECT s.id, s.nama_peserta_snapshot AS nama_peserta, s.kode_verifikasi, s.diterbitkan_at
    FROM sertifikat s
    JOIN registrasi_event r ON r.id = s.registrasi_id
    WHERE r.event_id = ${eventId}
    ORDER BY s.diterbitkan_at ASC`) as unknown as Array<{
    id: string
    nama_peserta: string
    kode_verifikasi: string
    diterbitkan_at: unknown
  }>
  return {
    eventId: ev.id,
    judul: ev.judul,
    kuota: ev.kuota,
    terdaftar: c.terdaftar,
    hadir: c.hadir,
    waitingList: c.waitingList,
    batal: c.batal,
    sisaKuota: Math.max(0, ev.kuota - c.terdaftar - c.hadir),
    sertifikatTerbit: sertifikat.length,
    pendaftar: pendaftar.map((p) => ({
      registrasiId: p.registrasi_id, namaPeserta: p.nama_peserta, status: p.status, registeredAt: iso(p.registered_at),
    })),
    sertifikat: sertifikat.map((s) => ({
      id: s.id, namaPeserta: s.nama_peserta, kodeVerifikasi: s.kode_verifikasi, diterbitkanAt: iso(s.diterbitkan_at),
    })),
  }
}

/** CSV rekap (dipakai route E14 `?format=csv`). Tanpa NIM/email — hanya nama + status.
 * Putaran 11 (RENDAH-2): cegah formula injection — field string yang diawali
 * `=`, `+`, `-`, `@` atau tab di-prefix `'` (kutip tunggal) supaya spreadsheet
 * tidak mengeksekusinya sebagai formula. Berlaku untuk SEMUA kolom string.
 * Putaran 12 (RENDAH-3): perluas ke pola OWASP — awalan setelah trim spasi/
 * tab/\r: `= + - @ | %` dan `\r` sendiri; field yang diawali tab/\r juga
 * di-prefix (tab/\r bisa menyembunyikan formula dari mata). SEMUA kolom
 * string lewat esc() (termasuk status + registered_at yang sebelumnya
 * mentah — format CSV berubah: semua kolom kini dikutip; test R11
 * disesuaikan).
 * Putaran 13 (item 10): kelas whitespace PENUH `\s` — mencakup `\n \v \f
 * \r` + NBSP (`\u00A0`) yang sebelumnya lolos (`[ \t\r]*` hanya spasi/
 * tab/CR). Nilai yang diawali whitespace non-spasi tanpa karakter formula
 * tetap di-prefix (bisa menyembunyikan formula), seperti tab/\r di putaran 12. */
export function buildRecapCsv(recap: EventRecap): string {
  const formulaSafe = (v: string): string => (/^\s*[=+\-@|%]/.test(v) || /^[\t\n\v\f\r\u00A0]/.test(v) ? `'${v}` : v)
  const esc = (v: string | null): string => `"${formulaSafe(v ?? '').replace(/"/g, '""')}"`
  const lines = [
    'nama_peserta,status,registered_at',
    ...recap.pendaftar.map((p) => `${esc(p.namaPeserta)},${esc(p.status)},${esc(p.registeredAt)}`),
  ]
  return `${lines.join('\n')}\n`
}

// ---------------------------------------------------------------------------
// UC-06 — Verifikasi sertifikat publik (tanpa login)
// ---------------------------------------------------------------------------

/**
 * Hanya nama peserta + nama event + status valid — TANPA NIM, tanpa email
 * (fondasi §1.3.7 butir 3, panduan §2i butir 4). Kode yang tidak ada
 * menghasilkan 404 yang SAMA dengan kode yang tidak valid (tidak ada
 * pembedaan "kode salah" vs "kode benar tapi dicabut"). Rate limit 60/menit
 * per IP diterapkan di route (bukan di service).
 *
 * RENDAH-4 (putaran 13 — JUJUR): lookup di bawah memakai hash TANPA salt,
 * dan itu BUKAN batas keamanan selama kolom plaintext masih ada (lihat
 * migrasi 018): siapa pun yang membaca DB sudah memegang kode aslinya,
 * jadi salt atas ruang 31^8 tidak menambah perlindungan bagi pembaca DB.
 * Hash di sini hanya memastikan jalur VERIFIKASI tidak lagi membandingkan
 * plaintext (defense-in-depth); hash-only penuh (tanpa kolom plaintext)
 * adalah pekerjaan pasca-final yang butuh perubahan kontrak tampil.
 * Risiko residual ini DITERIMA dan dicatat — JANGAN salting teater.
 */
export async function verifyCertificatePublic(kode: string): Promise<PublicVerification> {
  const sql = getSql()
  const normalized = normalizeCode(kode)
  if (!normalized) throw notFound('Kode verifikasi')
  const rows = (await sql`
    SELECT s.nama_peserta_snapshot AS nama_peserta, s.nama_event_snapshot AS nama_event
    FROM sertifikat s
    WHERE s.kode_verifikasi_hash = ${sha256Hex(normalized)}
       OR (s.kode_verifikasi_hash IS NULL AND s.kode_verifikasi = ${normalized})`) as unknown as Array<{
    nama_peserta: string
    nama_event: string
  }>
  const r = rows[0]
  if (!r) throw notFound('Kode verifikasi')
  return { namaPeserta: r.nama_peserta, namaEvent: r.nama_event, valid: true, kode: normalized }
}
