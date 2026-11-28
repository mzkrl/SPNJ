// SuperPNJ — core/calendar.ts — SATU-SATUNYA kontrak cek bentrok (D-5, §2j).
// Dipakai Modul B (peminjaman) dan Modul E (event); JANGAN tulis ulang logika
// cek bentrok di modul — modul memanggil isSlotFree() / assertSlotFree() di sini.
//
// Aturan yang diimplementasikan (panduan §2j butir 1–4 + fondasi §1.3.1):
//  1. Sumber bentrok, prioritas tertinggi -> terendah:
//     jadwal_kuliah aktif -> peminjaman disetujui/dipakai -> event
//     publikasi/berlangsung -> jadwal_maintenance aktif.
//  2. Constraint penentu, pre-check hanya untuk pesan: EXCLUDE USING gist di
//     `room_reservations` yang menentukan; SELECT di sini HANYA menghasilkan
//     pesan ramah + alternatives[]. Tanpa constraint, dua request bersamaan
//     bisa lolos pre-check bersamaan (race condition).
//  3. Satu tabel `room_reservations`: 3 kolom FK nullable (peminjaman_id /
//     event_id / class_session_id) + CHECK (num_nonnulls(...) = 1).
//  4. Cek ulang saat approve DALAM transaksi yang sama dengan perubahan status
//     (assertSlotFree(tx, ...) di bawah — Modul B memanggilnya di dalam tx
//     yang sama dengan UPDATE status peminjaman).
//
// DDL penentu (bukan di file ini — dicatat di sini supaya tidak hilang):
//   CREATE EXTENSION IF NOT EXISTS btree_gist;
//   ALTER TABLE room_reservations ADD CONSTRAINT ex_room_tidak_bentrok
//     EXCLUDE USING gist (room_id WITH =,
//       tstzrange(start_at, end_at, '[)') WITH &&)
//     WHERE (status IN ('menunggu', 'disetujui'));
//   -- + CHECK (num_nonnulls(peminjaman_id, event_id, class_session_id) = 1)
//   -- + FK ON DELETE CASCADE ke ketiga tabel sumber.
//
// PENYIMPANGAN / ASUMSI yang harus diselesaikan pemilik DDL sebelum Sprint 1:
//  a. Kosakata status: panduan §2j menulis EXCLUDE WHERE status IN
//     ('pending','approved'), tetapi core/reservations.ts yang sudah ada
//     menulis 'menunggu'/'disetujui'. File ini memakai 'menunggu'/'disetujui'
//     saat INSERT (konsisten dengan reservations.ts) dan menerima KEDUA
//     kosakata saat membaca, supaya pre-check tidak buta bila DDL memakai
//     salah satunya. Pemilik DDL harus memilih SATU dan menyeragamkan.
//  b. `class_sessions` + `room_reservations` BELUM ADA di database-schema.sql
//     (perubahan skema tertunda, §2j butir 3). Label kuliah di bawah memakai
//     asumsi kolom `class_sessions(id, jadwal_kuliah_id)`; bila DDL Sprint 1
//     memakai nama kolom berbeda, sesuaikan SATU query di findConflicts().
//  c. Maintenance TIDAK punya FK di desain 3-FK (D-5) sehingga tidak bisa
//     tinggal di room_reservations tanpa melanggar CHECK num_nonnulls = 1.
//     Karena itu maintenance dicek terpisah dari `jadwal_maintenance` +
//     `fasilitas.status = 'maintenance'` (fondasi §1.3.1 butir 6) — prioritas
//     terendah, dan TIDAK tercakup EXCLUDE (race dua maintenance bersamaan
//     tetap mungkin; terima sebagai batas desain D-5, catat bila perlu lock).
//  d. Kode error: 23P01 -> 409 CONFLICT_DETECTED (OpenAPI §1.4, kanonik).
//     errors.ts mapPgError()/roomConflict() saat ini memakai CONFLICT_DETECTED —
//     file ini TIDAK memakai keduanya untuk jalur bentrok; pemilik errors.ts
//     perlu menyeragamkan (di luar area tugas ini).
//  e. Zona waktu: `tanggal` + `jam` ditafsirkan sebagai WIB (Asia/Jakarta,
//     +07:00) lalu dikirim sebagai timestamptz. Interval half-open [mulai,
//     selesai): yang bersentuhan tepat di batas TIDAK bentrok (§1.3.1).
//
// Pola transaksi (postgres.js): semua helper DB menerima `tx` (klien transaksi
// dari sql.begin) ATAU undefined. Bila tx tidak diberikan, helper membuka
// transaksinya sendiri. Bila tx diberikan, rollback menjadi tanggung jawab
// transaksi luar — lemparan 409 dari helper sudah cukup memicu rollback.

import { getSql } from './db'
import { AppError } from '../errors'

// ---------------------------------------------------------------------------
// Tipe
// ---------------------------------------------------------------------------

/** Executor minimal ala postgres.js: template-tag + begin. Dipakai supaya
 *  test bisa menyuntikkan mock tanpa Postgres hidup, dan supaya tx dari
 *  sql.begin() bisa diteruskan apa adanya. */
export interface DbExecutor {
  (strings: TemplateStringsArray, ...values: unknown[]): Promise<Record<string, unknown>[]>
  begin<T>(cb: (tx: DbExecutor) => Promise<T>): Promise<T>
}

const asExecutor = (sql: unknown): DbExecutor => sql as DbExecutor
const defaultDb = (): DbExecutor => asExecutor(getSql())

export type ConflictSource = 'jadwal_kuliah' | 'peminjaman' | 'event' | 'jadwal_maintenance'

/** Satu pemakaian ruangan yang menempati slot (hasil pre-check). */
export interface Conflict {
  source: ConflictSource
  /** ID baris room_reservations (null untuk maintenance / status fasilitas). */
  reservationId: string | null
  /** Label ramah untuk pesan, mis. "Kuliah Pemrograman Web, TI-3A". */
  label: string
  startAt: Date
  endAt: Date
}

/** Satu slot alternatif (bentuk OpenAPI §1.4). */
export interface AlternativeSlot {
  tanggal: string // YYYY-MM-DD
  jam_mulai: string // HH:MM
  jam_selesai: string // HH:MM
}

/** Hasil pre-check. TIDAK pernah throw karena bentrok — bentrok adalah data. */
export interface SlotCheck {
  free: boolean
  conflict?: Conflict
  /** Pesan ramah, mis. "Bentrok dengan Kuliah Pemrograman Web, TI-3A, 10.00–12.00". */
  message?: string
  alternatives: AlternativeSlot[]
}

export type ReservationSourceKind = 'peminjaman' | 'event' | 'class_session'

export interface ReserveInput {
  roomId: string
  startAt: Date
  endAt: Date
  /** Status baris reservasi. Default 'menunggu' (konsisten reservations.ts). */
  status?: 'menunggu' | 'disetujui'
  /** Cara utama: tepat satu sumber. */
  source?: { kind: ReservationSourceKind; id: string }
  /** Cara alternatif (dipakai internal): FK langsung. */
  peminjamanId?: string | null
  eventId?: string | null
  classSessionId?: string | null
}

export interface ReleaseInput {
  reservationId?: string
  source?: { kind: ReservationSourceKind; id: string }
  peminjamanId?: string | null
  eventId?: string | null
  classSessionId?: string | null
}

export interface NewSlot {
  roomId: string
  startAt: Date
  endAt: Date
}

/** Error 409 bentrok + alternatives (OpenAPI §1.4). */
export class CalendarConflictError extends AppError {
  readonly alternatives: AlternativeSlot[]
  constructor(message: string, alternatives: AlternativeSlot[] = []) {
    super(409, 'CONFLICT_DETECTED', message)
    this.name = 'CalendarConflictError'
    this.alternatives = alternatives
  }
}

// ---------------------------------------------------------------------------
// Konstanta
// ---------------------------------------------------------------------------

/** Status room_reservations yang memblokir slot. Dua kosakata diterima saat
 *  MEMBACA (lihat penyimpangan (a) di header); saat MENULIS hanya yang
 *  Indonesia yang dipakai. */
export const BLOCKING_STATUSES = ['menunggu', 'disetujui', 'pending', 'approved'] as const

/** Prioritas sumber bentrok (0 = tertinggi). */
export const CONFLICT_PRIORITY: Record<ConflictSource, number> = {
  jadwal_kuliah: 0,
  peminjaman: 1,
  event: 2,
  jadwal_maintenance: 3,
}

const SOURCE_LABEL: Record<ConflictSource, string> = {
  jadwal_kuliah: 'Kuliah',
  peminjaman: 'Peminjaman',
  event: 'Event',
  jadwal_maintenance: 'Maintenance',
}

// ---------------------------------------------------------------------------
// Helper murni (tanpa DB — mudah diuji)
// ---------------------------------------------------------------------------

/** Tumpang tindih half-open [aStart, aEnd) vs [bStart, bEnd).
 *  Bersentuhan tepat di batas (selesai 12.00, mulai 12.00) = TIDAK bentrok. */
export function slotsOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && bStart < aEnd
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export function isValidTanggal(tanggal: string): boolean {
  if (!DATE_RE.test(tanggal)) return false
  const d = new Date(`${tanggal}T00:00:00+07:00`)
  if (Number.isNaN(d.getTime())) return false
  // Bandingkan dalam WIB, bukan UTC: 00.00 WIB = 17.00 UTC hari sebelumnya.
  return formatTanggalWib(d) === tanggal
}

export function isValidJam(jam: string): boolean {
  return TIME_RE.test(jam)
}

/** Gabung tanggal (YYYY-MM-DD) + jam (HH:MM) menjadi timestamptz WIB.
 * Jam dinormalisasi ke HH:MM dulu (kolom TIME mengembalikan 'HH:MM:SS'). */
export function toWibDateTime(tanggal: string, jam: string): Date {
  return new Date(`${tanggal}T${jam.slice(0, 5)}:00+07:00`)
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** HH.MM (tampilan Indonesia, mis. "10.00") — dipakai di pesan bentrok. */
export function formatJamWib(d: Date): string {
  // Date disimpan sebagai timestamptz; tampilkan kembali dalam WIB.
  const wib = new Date(d.getTime() + 7 * 60 * 60 * 1000)
  return `${pad(wib.getUTCHours())}.${pad(wib.getUTCMinutes())}`
}

/** HH:MM — dipakai di alternatives[] (bentuk mesin). */
export function formatJamColon(d: Date): string {
  const wib = new Date(d.getTime() + 7 * 60 * 60 * 1000)
  return `${pad(wib.getUTCHours())}:${pad(wib.getUTCMinutes())}`
}

export function formatTanggalWib(d: Date): string {
  const wib = new Date(d.getTime() + 7 * 60 * 60 * 1000)
  return `${wib.getUTCFullYear()}-${pad(wib.getUTCMonth() + 1)}-${pad(wib.getUTCDate())}`
}

/** "Bentrok dengan Kuliah Pemrograman Web, TI-3A, 10.00–12.00". */
export function conflictMessage(c: Conflict): string {
  return `Bentrok dengan ${c.label}, ${formatJamWib(c.startAt)}–${formatJamWib(c.endAt)}`
}

export function isExclusionViolation(e: unknown): boolean {
  // 23P01 = exclusion violation; 40P01 = deadlock saat dua INSERT paralel
  // berebut slot EXCLUDE yang sama — slot sedang diperebutkan, jadi keduanya
  // berarti konflik (409), bukan 500.
  const code = (e as { code?: string })?.code
  return code === '23P01' || code === '40P01'
}

/** 23P01 (exclusion_violation) / 40P01 (deadlock pada EXCLUDE) -> 409 CONFLICT_DETECTED; error lain diteruskan. */
export function toConflictError(e: unknown, message?: string, alternatives: AlternativeSlot[] = []): unknown {
  if (isExclusionViolation(e)) {
    return new CalendarConflictError(message ?? 'Ruangan sudah dipakai pada slot waktu tersebut', alternatives)
  }
  return e
}

interface Occupied {
  start: Date
  end: Date
}

function mergeOccupied(occupied: Occupied[]): Occupied[] {
  const sorted = [...occupied].sort((a, b) => a.start.getTime() - b.start.getTime())
  const merged: Occupied[] = []
  for (const o of sorted) {
    const last = merged[merged.length - 1]
    if (last && o.start <= last.end) {
      if (o.end > last.end) last.end = o.end
    } else {
      merged.push({ ...o })
    }
  }
  return merged
}

/**
 * Slot kosong terdekat dengan durasi yang sama, dari celah antar pemakaian
 * pada SATU hari. Kandidat = ujung tiap interval terisi (slot langsung
 * sesudahnya). Murni (tanpa DB). Sengaja TIDAK menebak hari berikutnya:
 * okupansi hari berikut harus dibaca dari DB (isSlotFree melakukannya) —
 * menggeser okupansi hari ini +24 jam bisa menawarkan slot yang ternyata
 * bentrok. Batas hari: 24.00; slot yang melewati tengah malam tidak ditawarkan.
 */
export function findAlternatives(
  occupied: Occupied[],
  reqStart: Date,
  reqEnd: Date,
  max = 3,
): AlternativeSlot[] {
  const durationMs = reqEnd.getTime() - reqStart.getTime()
  if (durationMs <= 0) return []
  // Batas hari WIB: 24.00 pada tanggal WIB reqStart (tengah malam WIB berikut).
  const wibDayEnd = new Date(
    toWibDateTime(formatTanggalWib(reqStart), '00:00').getTime() + 24 * 60 * 60 * 1000,
  )
  const merged = mergeOccupied(occupied)
  const out: AlternativeSlot[] = []
  const candidates = merged.map((o) => o.end).filter((s) => s.getTime() >= reqStart.getTime())
  candidates.sort((a, b) => a.getTime() - b.getTime())
  for (const s of candidates) {
    if (out.length >= max) break
    const e = new Date(s.getTime() + durationMs)
    if (e.getTime() > wibDayEnd.getTime()) continue
    if (merged.some((o) => slotsOverlap(s, e, o.start, o.end))) continue
    out.push({
      tanggal: formatTanggalWib(s),
      jam_mulai: formatJamColon(s),
      jam_selesai: formatJamColon(e),
    })
  }
  return out.slice(0, max)
}

// ---------------------------------------------------------------------------
// Validasi input slot
// ---------------------------------------------------------------------------

function validateSlotInput(tanggal: string, jamMulai: string, jamSelesai: string): { start: Date; end: Date } {
  if (!isValidTanggal(tanggal)) {
    throw new AppError(400, 'VALIDATION_ERROR', `tanggal tidak valid (harapkan YYYY-MM-DD): ${tanggal}`)
  }
  if (!isValidJam(jamMulai) || !isValidJam(jamSelesai)) {
    throw new AppError(400, 'VALIDATION_ERROR', `jam tidak valid (harapkan HH:MM): ${jamMulai}–${jamSelesai}`)
  }
  const start = toWibDateTime(tanggal, jamMulai)
  const end = toWibDateTime(tanggal, jamSelesai)
  if (end <= start) {
    throw new AppError(400, 'VALIDATION_ERROR', 'jam_selesai harus setelah jam_mulai')
  }
  return { start, end }
}

function sourceOf(c: { peminjaman_id?: unknown; event_id?: unknown; class_session_id?: unknown }): ConflictSource {
  if (c.class_session_id) return 'jadwal_kuliah'
  if (c.peminjaman_id) return 'peminjaman'
  if (c.event_id) return 'event'
  return 'jadwal_maintenance'
}

function labelOf(row: Record<string, unknown>): string {
  const source = sourceOf(row as never)
  if (source === 'jadwal_kuliah') {
    const mk = (row.mata_kuliah_nama as string | null) ?? null
    const kelas = (row.kelas_nama as string | null) ?? null
    if (mk && kelas) return `Kuliah ${mk}, ${kelas}`
    if (mk) return `Kuliah ${mk}`
    return 'Kuliah (jadwal aktif)'
  }
  if (source === 'peminjaman') {
    const keperluan = (row.peminjaman_keperluan as string | null) ?? null
    return keperluan ? `Peminjaman ${keperluan}` : 'Peminjaman (disetujui)'
  }
  if (source === 'event') {
    const judul = (row.event_judul as string | null) ?? null
    return judul ? `Event ${judul}` : 'Event (publikasi)'
  }
  return 'Maintenance'
}

// ---------------------------------------------------------------------------
// Pembacaan (pre-check — BUKAN penentu)
// ---------------------------------------------------------------------------

interface DayOccupancy {
  conflicts: Conflict[]
  occupied: Occupied[]
  fasilitasMaintenance: boolean
}

/**
 * Semua pemakaian ruangan pada satu tanggal (dipakai pre-check + alternatives).
 * Satu query per sumber; overlap dihitung di JS (half-open) supaya konsisten
 * dengan slotsOverlap() dan mudah diuji dengan mock.
 */
async function fetchDayOccupancy(db: DbExecutor, roomId: string, tanggal: string): Promise<DayOccupancy> {
  const dayStart = toWibDateTime(tanggal, '00:00')
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000)

  // -- cal:day-reservations
  const resRows = await db`
    -- cal:day-reservations
    SELECT rr.id, rr.room_id, rr.start_at, rr.end_at, rr.status,
           rr.peminjaman_id, rr.event_id, rr.class_session_id,
           p.keperluan AS peminjaman_keperluan,
           e.judul AS event_judul,
           mk.nama AS mata_kuliah_nama,
           k.nama AS kelas_nama
    FROM room_reservations rr
    LEFT JOIN peminjaman p ON p.id = rr.peminjaman_id
    LEFT JOIN event e ON e.id = rr.event_id
    LEFT JOIN class_sessions cs ON cs.id = rr.class_session_id
    LEFT JOIN jadwal_kuliah jk ON jk.id = cs.jadwal_kuliah_id
    LEFT JOIN mata_kuliah mk ON mk.id = jk.mata_kuliah_id
    LEFT JOIN kelas k ON k.id = jk.kelas_id
    WHERE rr.room_id = ${roomId}
      AND rr.status IN ('menunggu', 'disetujui', 'pending', 'approved')
      AND rr.start_at < ${dayEnd.toISOString()}
      AND rr.end_at > ${dayStart.toISOString()}`

  // -- cal:day-maintenance
  const maintRows = await db`
    -- cal:day-maintenance
    SELECT id, fasilitas_id, tanggal, jam_mulai, jam_selesai, alasan
    FROM jadwal_maintenance
    WHERE fasilitas_id = ${roomId}
      AND status = 'aktif'
      AND deleted_at IS NULL
      AND tanggal = ${tanggal}`

  // -- cal:fasilitas-status
  const fasRows = await db`
    -- cal:fasilitas-status
    SELECT status FROM fasilitas WHERE id = ${roomId}`

  const conflicts: Conflict[] = []
  const occupied: Occupied[] = []
  for (const row of resRows) {
    const startAt = new Date(row.start_at as string)
    const endAt = new Date(row.end_at as string)
    occupied.push({ start: startAt, end: endAt })
    conflicts.push({
      source: sourceOf(row),
      reservationId: (row.id as string) ?? null,
      label: labelOf(row),
      startAt,
      endAt,
    })
  }
  for (const row of maintRows) {
    const startAt = toWibDateTime(tanggal, String(row.jam_mulai).slice(0, 5))
    const endAt = toWibDateTime(tanggal, String(row.jam_selesai).slice(0, 5))
    occupied.push({ start: startAt, end: endAt })
    conflicts.push({
      source: 'jadwal_maintenance',
      reservationId: null,
      label: row.alasan ? `Maintenance ${String(row.alasan)}` : 'Maintenance',
      startAt,
      endAt,
    })
  }

  const fasilitasMaintenance = (fasRows[0]?.status as string | undefined) === 'maintenance'
  return { conflicts, occupied, fasilitasMaintenance }
}

export interface IsSlotFreeOptions {
  db?: DbExecutor
  /** Abaikan satu baris reservasi (cek-ulang diri sendiri saat approve/geser). */
  excludeReservationId?: string
}

/**
 * SATU fungsi cek bentrok Core (C08). Dipakai Modul B dan Modul E.
 *
 * @returns { free: true } bila slot kosong; bila bentrok, { free: false,
 *   conflict (prioritas tertinggi), message ramah, alternatives[] }.
 * @throws AppError 400 bila tanggal/jam tidak valid.
 *
 * PERINGATAN: ini pre-check untuk pesan + alternatives. Penentu bentrok
 * adalah EXCLUDE USING gist di room_reservations — selalu tulis lewat
 * reserve() (yang memetakan 23P01 -> 409) dan JANGAN mengandalkan hasil
 * fungsi ini untuk menolak race dua request bersamaan.
 */
export async function isSlotFree(
  fasilitasId: string,
  tanggal: string,
  jamMulai: string,
  jamSelesai: string,
  opts: IsSlotFreeOptions = {},
): Promise<SlotCheck> {
  const { start, end } = validateSlotInput(tanggal, jamMulai, jamSelesai)
  const db = opts.db ?? defaultDb()
  const { conflicts, occupied, fasilitasMaintenance } = await fetchDayOccupancy(db, fasilitasId, tanggal)

  const overlapping = conflicts.filter(
    (c) =>
      (opts.excludeReservationId ? c.reservationId !== opts.excludeReservationId : true) &&
      slotsOverlap(start, end, c.startAt, c.endAt),
  )
  overlapping.sort(
    (a, b) =>
      CONFLICT_PRIORITY[a.source] - CONFLICT_PRIORITY[b.source] ||
      a.startAt.getTime() - b.startAt.getTime(),
  )

  // fasilitas.status = maintenance (tanpa jadwal) memblokir SEMUA slot —
  // prioritas terendah, hanya bila tidak ada bentrok lain (fondasi §1.3.1.6).
  if (overlapping.length === 0 && fasilitasMaintenance) {
    return {
      free: false,
      conflict: {
        source: 'jadwal_maintenance',
        reservationId: null,
        label: 'Maintenance fasilitas (ruangan dalam perbaikan)',
        startAt: start,
        endAt: end,
      },
      message: 'Bentrok dengan Maintenance fasilitas — ruangan sedang dalam perbaikan',
      alternatives: [], // status memblokir semua slot sampai diubah kembali
    }
  }
  if (overlapping.length === 0) return { free: true, alternatives: [] }

  const conflict = overlapping[0]
  let alternatives = findAlternatives(occupied, start, end)
  if (alternatives.length < 3) {
    // Lengkapi dari hari berikutnya — okupansi hari berikut DIBACA dari DB,
    // bukan ditebak dari hari ini. Bila jam yang sama besok kosong, tawarkan
    // dulu jam itu, lalu celah-celah lain besok.
    const nextStart = new Date(start.getTime() + 24 * 60 * 60 * 1000)
    const nextEnd = new Date(end.getTime() + 24 * 60 * 60 * 1000)
    const nextTanggal = formatTanggalWib(nextStart)
    const nextOcc = await fetchDayOccupancy(db, fasilitasId, nextTanggal)
    if (!nextOcc.fasilitasMaintenance) {
      const extra: AlternativeSlot[] = []
      const nextSameTimeFree = !nextOcc.occupied.some((o) => slotsOverlap(nextStart, nextEnd, o.start, o.end))
      if (nextSameTimeFree) {
        extra.push({
          tanggal: nextTanggal,
          jam_mulai: formatJamColon(nextStart),
          jam_selesai: formatJamColon(nextEnd),
        })
      }
      extra.push(
        ...findAlternatives(nextOcc.occupied, nextStart, nextEnd, 3 - alternatives.length - extra.length),
      )
      alternatives = [...alternatives, ...extra].slice(0, 3)
    }
  }
  return { free: false, conflict, message: conflictMessage(conflict), alternatives }
}

/**
 * Cek ulang saat approve (B07, §2j butir 4): JALANKAN DI DALAM transaksi
 * yang sama dengan UPDATE status peminjaman. Bila slot sudah terisi sejak
 * pengajuan, lempar 409 CONFLICT_DETECTED — Modul B membatalkan persetujuan
 * dan mengembalikan pengajuan ke antrean dengan catatan (bukan menyimpan
 * dua `disetujui` yang tumpang tindih).
 *
 * Contoh pemakaian (Modul B, di dalam tx):
 *   await assertSlotFree(tx, p.fasilitas_id, p.tanggal, p.jam_mulai, p.jam_selesai)
 *   await tx`UPDATE peminjaman SET status='disetujui', ... WHERE id=${id}`
 */
export async function assertSlotFree(
  tx: DbExecutor,
  fasilitasId: string,
  tanggal: string,
  jamMulai: string,
  jamSelesai: string,
  opts: Omit<IsSlotFreeOptions, 'db'> = {},
): Promise<void> {
  const check = await isSlotFree(fasilitasId, tanggal, jamMulai, jamSelesai, { ...opts, db: tx })
  if (!check.free) {
    throw new CalendarConflictError(check.message ?? 'Ruangan sudah dipakai pada slot waktu tersebut', check.alternatives)
  }
}

// ---------------------------------------------------------------------------
// Tulis (penentu: EXCLUDE USING gist — 23P01 -> 409)
// ---------------------------------------------------------------------------

function resolveFks(input: ReserveInput): { peminjamanId: string | null; eventId: string | null; classSessionId: string | null } {
  let peminjamanId = input.peminjamanId ?? null
  let eventId = input.eventId ?? null
  let classSessionId = input.classSessionId ?? null
  if (input.source) {
    if (input.source.kind === 'peminjaman') peminjamanId = input.source.id
    else if (input.source.kind === 'event') eventId = input.source.id
    else classSessionId = input.source.id
  }
  const n = [peminjamanId, eventId, classSessionId].filter((v) => v !== null).length
  if (n !== 1) {
    // Cerminan CHECK (num_nonnulls(...) = 1) di aplikasi — gagal cepat dengan
    // pesan jelas, bukan error database mentah.
    throw new AppError(400, 'VALIDATION_ERROR', 'Reservasi harus menunjuk tepat satu sumber (peminjaman / event / class_session)')
  }
  return { peminjamanId, eventId, classSessionId }
}

/**
 * INSERT satu slot reservasi. Penentu bentrok adalah EXCLUDE USING gist:
 * bila slot bentrok, Postgres menolak dengan 23P01 -> lempar 409
 * CONFLICT_DETECTED. JANGAN mendahului dengan isSlotFree() sebagai penentu
 * (race condition); pre-check hanya untuk pesan ramah sebelum memanggil ini.
 */
export async function reserve(tx: DbExecutor | undefined, input: ReserveInput): Promise<string> {
  if (input.endAt <= input.startAt) {
    throw new AppError(400, 'VALIDATION_ERROR', 'end_at harus setelah start_at')
  }
  const { peminjamanId, eventId, classSessionId } = resolveFks(input)
  const db = tx ?? defaultDb()
  try {
    const [row] = await db`
      -- cal:insert-reservation
      INSERT INTO room_reservations (room_id, start_at, end_at, status, peminjaman_id, event_id, class_session_id)
      VALUES (${input.roomId}, ${input.startAt.toISOString()}, ${input.endAt.toISOString()},
              ${input.status ?? 'menunggu'}, ${peminjamanId}, ${eventId}, ${classSessionId})
      RETURNING id`
    return row.id as string
  } catch (e) {
    throw toConflictError(e)
  }
}

/**
 * Hapus reservasi — dipakai saat peminjaman/event dibatalkan, atau saat
 * jadwal digeser (lihat rescheduleClassSession). Tepat satu penyeleksi.
 * @returns jumlah baris yang terhapus.
 */
export async function release(tx: DbExecutor | undefined, input: ReleaseInput): Promise<number> {
  const db = tx ?? defaultDb()
  let deleted: Record<string, unknown>[]
  if (input.reservationId) {
    deleted = await db`
      -- cal:delete-by-id
      DELETE FROM room_reservations WHERE id = ${input.reservationId} RETURNING id`
    return deleted.length
  }
  const fks = resolveFks({
    roomId: '',
    startAt: new Date(0),
    endAt: new Date(1),
    peminjamanId: input.source?.kind === 'peminjaman' ? input.source.id : (input.peminjamanId ?? null),
    eventId: input.source?.kind === 'event' ? input.source.id : (input.eventId ?? null),
    classSessionId: input.source?.kind === 'class_session' ? input.source.id : (input.classSessionId ?? null),
  })
  if (fks.peminjamanId) {
    deleted = await db`
      -- cal:delete-by-source
      DELETE FROM room_reservations WHERE peminjaman_id = ${fks.peminjamanId} RETURNING id`
  } else if (fks.eventId) {
    deleted = await db`
      -- cal:delete-by-source
      DELETE FROM room_reservations WHERE event_id = ${fks.eventId} RETURNING id`
  } else {
    deleted = await db`
      -- cal:delete-by-source
      DELETE FROM room_reservations WHERE class_session_id = ${fks.classSessionId} RETURNING id`
  }
  return deleted.length
}

// ---------------------------------------------------------------------------
// K-02: geser jadwal kuliah (dosen ubah jadwal)
// ---------------------------------------------------------------------------

/**
 * Geser SATU class_session (K-02): DELETE slot lama lalu INSERT slot baru
 * DALAM SATU transaksi. JANGAN INSERT dulu — baris baru akan bentrok dengan
 * baris lama yang belum dihapus (self-conflict -> 23P01).
 *
 * Bila `tx` diberikan, DELETE+INSERT berjalan di transaksi luar itu (rollback
 * menjadi tanggung jawab pemanggil). Bila tidak, helper membuka transaksinya
 * sendiri. Bila satu slot baru bentrok, 23P01 -> 409 CONFLICT_DETECTED dan
 * SELURUH transaksi rollback — jadwal lama utuh.
 */
export async function rescheduleClassSession(
  tx: DbExecutor | undefined,
  classSessionId: string,
  newSlots: NewSlot[],
): Promise<void> {
  const run = async (db: DbExecutor): Promise<void> => {
    await db`
      -- cal:delete-by-class-session
      DELETE FROM room_reservations WHERE class_session_id = ${classSessionId}`
    for (const s of newSlots) {
      await reserve(db, {
        roomId: s.roomId,
        startAt: s.startAt,
        endAt: s.endAt,
        status: 'disetujui',
        source: { kind: 'class_session', id: classSessionId },
      })
    }
  }
  if (tx) {
    await run(tx)
    return
  }
  const db = defaultDb()
  try {
    await db.begin(async (inner) => {
      await run(inner)
    })
  } catch (e) {
    throw toConflictError(e)
  }
}

/**
 * Bulk reschedule: geser BANYAK class_session dalam SATU transaksi.
 * DELETE semua room_reservations masa depan untuk tiap sesi, lalu INSERT
 * semua slot baru. Bila pertemuan #7 bentrok, 23P01 me-rollback SELURUH
 * transaksi (semua sesi kembali ke jadwal lama) — bukan hanya #7.
 *
 * Pemanggil yang sudah memegang tx (mis. alur approve/ganti massal) cukup
 * meneruskan tx-nya; bila tidak, helper membuka transaksinya sendiri.
 */
export async function bulkRescheduleClassSessions(
  tx: DbExecutor | undefined,
  items: Array<{ classSessionId: string; newSlots: NewSlot[] }>,
): Promise<void> {
  const run = async (db: DbExecutor): Promise<void> => {
    for (const item of items) {
      await rescheduleClassSession(db, item.classSessionId, item.newSlots)
    }
  }
  if (tx) {
    await run(tx)
    return
  }
  const db = defaultDb()
  try {
    await db.begin(async (inner) => {
      await run(inner)
    })
  } catch (e) {
    throw toConflictError(e)
  }
}

/** DDL EXCLUDE penentu (dokumentasi — JALANKAN di migrasi Sprint 1, bukan dari kode). */
export const ROOM_RESERVATIONS_EXCLUDE_DDL = `
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE room_reservations
  ADD CONSTRAINT ex_room_tidak_bentrok
  EXCLUDE USING gist (room_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&)
  WHERE (status IN ('menunggu', 'disetujui'));
ALTER TABLE room_reservations
  ADD CONSTRAINT ck_room_satu_sumber
  CHECK (num_nonnulls(peminjaman_id, event_id, class_session_id) = 1);
`.trim()
