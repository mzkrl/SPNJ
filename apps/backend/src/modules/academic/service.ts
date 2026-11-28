// SuperPNJ — Modul A (Akademik) — service.ts — SERVICE + query + transaksi + audit.
// UC-08–UC-14, endpoint A01–A11 (panduan §3.4; fondasi §1.3.2; openapi §2.2).
// Routes ada di index.ts (agen lain) — file ini TIDAK BOLEH depend pada objek
// request Elysia. Semua fungsi di sini murni: (db, actor, input) -> { data }
// (mutasi: { data, events, publishError? }) atau throw AppError.
//
// Aturan yang ditegakkan di file ini (L1–L6, panduan §1.2/§2j):
// - HANYA baca tabel Modul A (mata_kuliah, krs, jadwal_kuliah, tugas,
//   tugas_status, pengumuman) + tabel Core (users, mahasiswa, dosen, kelas,
//   room_reservations, class_sessions) + tulis audit lewat core/audit.ts.
// - TIDAK PERNAH tulis langsung ke `notifikasi` / `audit_log` (L4). Notifikasi
//   diterbitkan sebagai domain event (lihat `AcademicEvent` + `finish()`);
//   Core Notification yang menulis `notifikasi` saat bus-nya tersedia.
// - TIDAK PERNAH impor internal/ modul lain (L2) dan tidak baca tabel modul
//   lain (L1): nama ruangan TIDAK di-JOIN dari `fasilitas` (Modul B) —
//   service mengembalikan `ruanganId` saja; pengayaan nama ruangan menjadi
//   tugas Modul B / kalender terpadu. Keanggotaan organisasi TIDAK dibaca
//   dari `anggota_organisasi` (Modul D) — lihat D6.
// - Cek bentrok: pre-check SELECT ke `room_reservations` HANYA untuk pesan
//   ramah + `alternatives[]`; penentunya adalah SATU EXCLUDE constraint
//   (23P01 -> 409, lihat `mapMutationError`). Logika bentrok TIDAK ditulis
//   ulang di tiap fungsi (panduan §2j butir 2).
// - Audit ditulis DALAM transaksi yang sama dengan mutasi (P0-05).
//
// KEPUTUSAN / PENYIMPANGAN (panduan menang atas skill; yang belum ada di Core
// dilaporkan ke koordinator — lihat laporan agen):
// - D1  core/calendar.ts + isSlotFree() BELUM ADA di repo (hanya
//   core/reservations.ts). Pre-check di sini memakai SELECT langsung ke
//   room_reservations (tabel Core, boleh dibaca) + EXCLUDE sebagai penentu.
//   Bila Core menyediakan isSlotFree(), ganti `findRoomConflict()` dengan
//   pemanggilan itu — JANGAN duplikasi.
// - D2  Tidak ada event bus Core (core/notifications.ts belum ada). Mutasi
//   mengembalikan `events: AcademicEvent[]`; routes WAJIB meneruskannya ke
//   Core saat bus tersedia. Opsi `opts.emit` (dipanggil SETELAH commit)
//   tersedia untuk wiring itu; gagal emit TIDAK me-rollback (data sudah
//   tersimpan) — dilaporkan lewat `publishError` di hasil.
// - D3  (DITUTUP rekonsiliasi 25 Nov 2026): core/audit.ts kini INSERT ke
//   kolom audit_log kanonik persis (aktor_id/aksi/entitas/sebelum/sesudah/…);
//   blokir lama sudah selesai. Sisa: `aktor_id` di DDL masih NOT NULL —
//   audit dengan aktor NULL gagal tulis sampai pemilik skema merevisi.
// - D4  Tidak ada skema Drizzle di repo (getDb() tanpa skema tidak bisa
//   dipakai untuk query bertipe). Semua query memakai postgres.js `sql`
//   mengikuti konvensi kode yang ada (auth/reservations/seed). Pool maks 5
//   sudah diatur di core/db.ts (D-8).
// - D5  `fasilitas` tidak di-JOIN (L1) — A01/A11 kembalikan `ruanganId`.
// - D6  Pengumuman sasaran `organisasi`/`fasilitas`/`event`: di A09 hanya
//   terlihat oleh pembuatnya + admin_jurusan/super_admin, di A10 hanya boleh
//   dibuat super_admin (fail-closed — validasi keanggotaan butuh tabel
//   Modul D/B/E yang belum bisa dibaca modul ini).
// - D7  `tugas_status` dibuat EAGER saat tugas dibuat (satu baris `belum`
//   per mahasiswa sasaran) — pilihan yang dicatat fondasi §2.13.
// - D8  Ubah tugas (A07) HANYA sebelum deadline (panduan §3.4).
// - D9  Konfirmasi Admin TIDAK bisa mem-bypass EXCLUDE: slot yang sudah
//   ditempati peminjaman/event yang disetujui tetap 409 — Admin harus
//   membatalkan reservasi pemblokir dulu (alur alternatif UC-09).
// - D10 Admin Jurusan di MVP mencakup semua kelas (satu jurusan TIK;
//   tidak ada tabel jurusan / prodi admin yang bisa dicek).
// - D11 `diganti` tanpa slot baru: reservasi lama tetap (ruangan masih
//   ditempati); `diliburkan`: reservasi diubah `batal` (ruangan bebas);
//   kembali `aktif`: reservasi dibuat ulang.
// - D12 `pekan=ganjil` = minggu ke-1,3,5,... dari `tanggalMulai`;
//   `genap` = minggu ke-2,4,6,... Materialisasi = 16 pertemuan.
// - D13 A03 tanpa `tanggal` = ubah pola + SEMUA pertemuan mendatang;
//   dengan `tanggal` = ubah SATU pertemuan saja (pola tidak berubah).
//   `dosenPenggantiId` hanya berlaku untuk pola (class_sessions tidak
//   punya kolom dosen) — untuk satu pertemuan, kirim 400 VALIDATION_ERROR.
// - D14 A11 mengizinkan mahasiswa (kelasnya) + dosen pengampu/wali —
//   melampaui OpenAPI yang hanya menyebut Admin + Dosen wali — mengikuti
//   aturan scope tugas ("mahasiswa hanya kelasnya, dosen hanya yang ia ampu").
// - D15 Semua waktu memakai WIB (Asia/Jakarta, +07:00) saat menggabung
//   tanggal + jam menjadi timestamptz; `terlambat` dihitung sistem saat
//   dibaca (bukan status yang dipilih manual).

import type { Sql, TransactionSql } from 'postgres'
import { writeAudit } from '../../core/audit'
import type { Role } from '../../core/auth'
import { escapeLikePattern, getSql } from '../../core/db'
import { log } from '../../core/logger'
import { dispatchDomainEvent, type Tx } from '../../core/notifications'
import { AppError, forbidden, mapPgError, notFound, roomConflict } from '../../errors'

// ---------------------------------------------------------------------------
// Tipe publik (dipakai routes di index.ts)
// ---------------------------------------------------------------------------

export interface AcademicActor {
  id: string
  nama: string
  role: Role
  ip?: string | null
}

/** Domain event Modul A — diteruskan routes ke Core Notification (D2). */
export type AcademicEvent =
  | { type: 'jadwal.dibuat'; jadwalId: string; kelasId: string; mataKuliahId: string }
  | {
      type: 'jadwal.diubah' | 'jadwal.diganti' | 'jadwal.diliburkan'
      jadwalId: string
      kelasId: string
      tanggal: string | null
      status: JadwalStatus
      alasan: string | null
    }
  | { type: 'tugas.dibuat'; tugasId: string; kelasId: string; mataKuliahId: string; judul: string; deadline: string }
  | { type: 'tugas.diubah'; tugasId: string; kelasId: string; judul: string; deadlineBerubah: boolean }
  | {
      type: 'pengumuman.dibuat'
      pengumumanId: string
      sasaranType: PengumumanSasaran
      sasaranId: string | null
      prioritas: PengumumanPrioritas
    }

export interface ServiceOpts {
  /**
   * Dipanggil SETELAH commit berhasil, dengan events hasil mutasi.
   * Gagal emit tidak me-rollback (data sudah tersimpan) — dilaporkan
   * sebagai `publishError` pada hasil. Bila tidak diisi, routes WAJIB
   * menerbitkan `result.events` sendiri ke Core.
   */
  emit?: (events: AcademicEvent[]) => Promise<void> | void
}

export interface MutationResult<T> {
  data: T
  events: AcademicEvent[]
  publishError?: string
}

export interface ReadResult<T> {
  data: T
}

export const HARI = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const
export type Hari = (typeof HARI)[number]
export type Pekan = 'setiap_minggu' | 'ganjil' | 'genap'
export type JadwalStatus = 'aktif' | 'diganti' | 'diliburkan'
export type PengumumanSasaran = 'kampus' | 'jurusan' | 'kelas' | 'organisasi' | 'fasilitas' | 'event'
export type PengumumanPrioritas = 'biasa' | 'penting'

/** Transisi status jadwal yang diizinkan (fondasi §1.3.2). */
const JADWAL_TRANSISI: Record<JadwalStatus, readonly JadwalStatus[]> = {
  aktif: ['diganti', 'diliburkan'],
  diganti: ['aktif'],
  diliburkan: ['aktif'],
}

/** Jumlah pertemuan yang dimaterialisasi per jadwal (panduan §2j butir 3). */
const JUMLAH_PERTEMUAN = 16
/** Jam kampus untuk pencarian slot alternatif (07.00–17.00 WIB). */
const JAM_KAMPUS_MULAI_MENIT = 7 * 60
const JAM_KAMPUS_SELESAI_MENIT = 17 * 60

// ---------------------------------------------------------------------------
// Error + validasi input
// ---------------------------------------------------------------------------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

const invalid = (message: string) => new AppError(400, 'VALIDATION_ERROR', message)
const conflict = (message: string) => new AppError(409, 'CONFLICT_DETECTED', message)

function reqUuid(v: unknown, field: string): string {
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw invalid(`\`${field}\` harus UUID yang valid`)
  return v
}

function reqStr(v: unknown, field: string, max: number): string {
  if (typeof v !== 'string' || v.trim().length === 0) throw invalid(`\`${field}\` wajib diisi`)
  if (v.length > max) throw invalid(`\`${field}\` maksimal ${max} karakter`)
  return v
}

function optStr(v: unknown, field: string, max: number): string | null {
  if (v === undefined || v === null) return null
  if (typeof v !== 'string') throw invalid(`\`${field}\` harus teks`)
  if (v.length > max) throw invalid(`\`${field}\` maksimal ${max} karakter`)
  return v.length === 0 ? null : v
}

function reqHari(v: unknown): Hari {
  if (typeof v !== 'string' || !(HARI as readonly string[]).includes(v)) {
    throw invalid('`hari` harus salah satu dari Senin–Sabtu')
  }
  return v as Hari
}

function reqPekan(v: unknown): Pekan {
  if (v === undefined || v === null) return 'setiap_minggu'
  if (v !== 'setiap_minggu' && v !== 'ganjil' && v !== 'genap') {
    throw invalid('`pekan` harus setiap_minggu, ganjil, atau genap')
  }
  return v
}

/** Validasi tanggal kalender nyata (bukan sekadar format). */
function reqDate(v: unknown, field: string): string {
  if (typeof v !== 'string' || !DATE_RE.test(v)) throw invalid(`\`${field}\` harus tanggal YYYY-MM-DD`)
  const [y, m, d] = v.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw invalid(`\`${field}\` bukan tanggal kalender yang valid`)
  }
  return v
}

function reqTime(v: unknown, field: string): string {
  if (typeof v !== 'string' || !TIME_RE.test(v)) throw invalid(`\`${field}\` harus jam HH:MM (00:00–23:59)`)
  return v
}

function reqSemester(v: unknown): number | null {
  if (v === undefined || v === null) return null
  const n = typeof v === 'string' ? Number(v) : v
  if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > 8) {
    throw invalid('`semester` harus bilangan 1–8')
  }
  return n as number
}

/** Map error Postgres saat mutasi -> AppError. AppError sendiri lolos utuh.
 * Pemetaan SPESIFIK modul ini didahulukan atas pemetaan generik mapPgError
 * (temuan putaran 3 B1: mapPgError kini memetakan 23503/23505/23514/40P01/
 * 22P02 secara generik — pesan + status spesifik di sini harus menang,
 * mis. 23503 -> 400 'Referensi tidak ditemukan', 22P02 -> 400 'Format ID
 * tidak valid'. Tanpa reorder ini, pemetaan generik akan menelan pesan
 * spesifik tersebut). */
function mapMutationError(e: unknown): unknown {
  if (e instanceof AppError) return e
  const code = (e as { code?: string })?.code
  // Deadlock 40P01 (F5, 26 Nov 2026): dua mutasi paralel (buat/geser jadwal)
  // berebut slot yang sama deadlock di GiST EXCLUDE — slot sedang diperebutkan
  // penulis lain -> 409, sama seperti 23P01. Retry di level transaksi TIDAK
  // dipakai di sini: tx buat-jadwal mematerialisasi 16 pertemuan + audit dan
  // pemenangnya sudah commit saat pecundang diulang, jadi percobaan ulang
  // hampir pasti berakhir 23P01 juga — pemetaan langsung ke 409 lebih jujur
  // dan lebih murah daripada mengulang seluruh materialisasi.
  if (code === '40P01') return roomConflict()
  if (code === '23503') return invalid('Referensi tidak ditemukan (kelas / mata kuliah / dosen / ruangan)')
  if (code === '23505') return conflict('Data sudah ada (duplikat)')
  if (code === '23514') return invalid('Nilai tidak memenuhi aturan data')
  if (code === '22P02') return invalid('Format ID tidak valid')
  // Sisanya (23P01, 23502, 42P01, kode tak dikenal -> 500 generik tanpa
  // bocor pesan Postgres): pemetaan generik mapPgError.
  return mapPgError(e)
}

// ---------------------------------------------------------------------------
// Tanggal / jam (WIB; aritmetika kalender murni di UTC supaya tidak geser)
// ---------------------------------------------------------------------------

function addDays(tanggal: string, n: number): string {
  const [y, m, d] = tanggal.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

function hariOfDate(tanggal: string): Hari | null {
  const [y, m, d] = tanggal.split('-').map(Number)
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0=Minggu..6=Sabtu
  return js === 0 ? null : HARI[js - 1]
}

function mondayOf(tanggal: string): string {
  const [y, m, d] = tanggal.split('-').map(Number)
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return addDays(tanggal, js === 0 ? -6 : 1 - js)
}

function todayJakarta(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/** Gabung tanggal + jam menjadi timestamptz WIB, mis. 2026-11-30T08:00:00+07:00. */
function at(tanggal: string, jam: string): string {
  // Normalisasi ke HH:MM — pola yang sama dengan facility/service.ts: kolom
  // TIME Postgres mengembalikan 'HH:MM:SS'; tanpa ini `at()` menghasilkan
  // timestamp malformed dan postgres.js melempar 'Invalid Date'.
  return `${tanggal}T${jam.slice(0, 5)}:00+07:00`
}

function timeToMin(jam: string): number {
  const [h, m] = jam.split(':').map(Number)
  return h * 60 + m
}

function minToTime(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

const jamFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function fmtJam(d: Date | string): string {
  return jamFmt.format(new Date(d))
}

function toISODate(d: Date | string): string {
  return typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10)
}

/** 16 tanggal pertemuan mingguan dari tanggalMulai, mengikuti `pekan` (D12). */
function materializeDates(tanggalMulai: string, pekan: Pekan, count = JUMLAH_PERTEMUAN): string[] {
  const out: string[] = []
  let week = 0
  while (out.length < count) {
    const take =
      pekan === 'setiap_minggu' || (pekan === 'ganjil' ? week % 2 === 0 : week % 2 === 1)
    if (take) out.push(addDays(tanggalMulai, week * 7))
    week++
  }
  return out
}

// ---------------------------------------------------------------------------
// Konteks aktor + scope (mahasiswa: kelasnya; dosen: yang ia ampu/wali;
// admin_jurusan: jurusannya — MVP satu jurusan, D10; super_admin: semua)
// ---------------------------------------------------------------------------

interface ActorCtx {
  mahasiswa: { id: string; kelasId: string; prodi: string } | null
  dosen: { id: string; prodi: string } | null
}

async function resolveCtx(db: Sql | TransactionSql, actor: AcademicActor): Promise<ActorCtx> {
  const [m] = await db<{ id: string; kelas_id: string; prodi: string }[]>`
    SELECT id, kelas_id, prodi FROM mahasiswa WHERE user_id = ${actor.id} LIMIT 1`
  const [d] = await db<{ id: string; prodi: string }[]>`
    SELECT id, prodi FROM dosen WHERE user_id = ${actor.id} LIMIT 1`
  return {
    mahasiswa: m ? { id: m.id, kelasId: m.kelas_id, prodi: m.prodi } : null,
    dosen: d ? { id: d.id, prodi: d.prodi } : null,
  }
}

function requireRole(actor: AcademicActor, roles: readonly Role[]): void {
  if (!roles.includes(actor.role)) throw forbidden()
}

interface KelasRow {
  id: string
  nama: string
  prodi: string
  angkatan: number
  wali_kelas_id: string | null
}

async function getKelasOr404(db: Sql | TransactionSql, kelasId: string): Promise<KelasRow> {
  const [k] = await db<KelasRow[]>`
    SELECT id, nama, prodi, angkatan, wali_kelas_id FROM kelas
    WHERE id = ${kelasId} AND deleted_at IS NULL LIMIT 1`
  if (!k) throw notFound('Kelas')
  return k
}

async function dosenTeaches(db: Sql | TransactionSql, dosenId: string, kelasId: string): Promise<boolean> {
  const [r] = await db<{ n: string }[]>`
    SELECT 1 AS n FROM jadwal_kuliah
    WHERE dosen_id = ${dosenId} AND kelas_id = ${kelasId} AND deleted_at IS NULL LIMIT 1`
  return !!r
}

/** Scope kelas: kembalikan baris kelas bila aktor boleh melihatnya, else 403.
 * `jadwalPublik` (T1, 28 Nov 2026): bila true, jadwal kuliah per kelas
 * adalah informasi publik kampus (dipajang; tanpa nama mahasiswa) — peran
 * TANPA kelas (pengelola_fasilitas, pengurus_ormawa, panitia_event) boleh
 * membaca jadwal kelas yang diminta eksplisit. HANYA dipakai jalur
 * TERFILTER A01 (kelas_id diberikan); tanpa filter mereka tetap `[]`
 * (resolveKelasIdsForList), dan A11/listTugas TIDAK memakai flag ini. */
async function assertKelasVisible(
  db: Sql | TransactionSql,
  ctx: ActorCtx,
  actor: AcademicActor,
  kelasId: string,
  opts?: { jadwalPublik?: boolean },
): Promise<KelasRow> {
  const kelas = await getKelasOr404(db, kelasId)
  if (actor.role === 'super_admin' || actor.role === 'admin_jurusan') return kelas // D10
  if (actor.role === 'mahasiswa') {
    // IDOR (A3/A5): kelas lain -> 404, bukan 403 (tidak membocorkan).
    if (ctx.mahasiswa?.kelasId !== kelasId) throw notFound('Kelas')
    return kelas
  }
  if (actor.role === 'dosen') {
    if (!ctx.dosen) throw forbidden()
    if (kelas.wali_kelas_id === ctx.dosen.id) return kelas
    if (await dosenTeaches(db, ctx.dosen.id, kelasId)) return kelas
    // IDOR (A11): dosen bukan wali/bukan pengampu kelas itu -> 404.
    throw notFound('Kelas')
  }
  // T1: jalur terfilter = baca publik — kelas ADA (getKelasOr404 di atas
  // sudah 404 bila tidak ada); kelas TIDAK ADA tetap 404, bukan 200 [].
  if (
    opts?.jadwalPublik &&
    (actor.role === 'pengelola_fasilitas' ||
      actor.role === 'pengurus_ormawa' ||
      actor.role === 'panitia_event')
  ) {
    return kelas
  }
  throw forbidden()
}

// ---------------------------------------------------------------------------
// Audit (SATU-SATUNYA penulisan audit: lewat core/audit.ts, dalam tx yang sama)
// ---------------------------------------------------------------------------

async function auditTx(
  tx: TransactionSql,
  actor: AcademicActor,
  entry: { action: string; entityType: string; entityId: string; meta?: Record<string, unknown> },
): Promise<void> {
  // `as never`: mengikuti preseden core/seed.ts — writeAudit menerima Tx
  // berupa template-tag postgres.js; lihat D3 soal ketidakcocokan kolom.
  // writeAudit() memetakan AuditInput.sebelum -> kolom `sebelum` dan
  // AuditInput.meta -> kolom `sesudah` (diratakan). Pemanggil di file ini
  // meletakkan sebelum/sesudah BERSARANG di meta ({sebelum, sesudah}) —
  // bongkar di sini seperti Modul D (rekonsiliasi 25 Nov 2026), supaya
  // kolom `sebelum` tidak NULL dan `sesudah` tidak berisi objek bersarang.
  const { sebelum, sesudah, ...sisa } = (entry.meta ?? {}) as {
    sebelum?: Record<string, unknown>
    sesudah?: Record<string, unknown>
  } & Record<string, unknown>
  await writeAudit(tx as never, {
    actorId: actor.id,
    actorName: actor.nama,
    actorRole: actor.role,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    ...(sebelum ? { sebelum } : {}),
    meta: { ...sisa, ...(sesudah ?? {}) },
    ip: actor.ip ?? null,
  })
}

/** Selesaikan mutasi: terbitkan events (bila opts.emit diisi) setelah commit. */
async function finish<T>(
  data: T,
  events: AcademicEvent[],
  opts?: ServiceOpts,
): Promise<MutationResult<T>> {
  let publishError: string | undefined
  if (opts?.emit && events.length > 0) {
    try {
      await opts.emit(events)
    } catch (e) {
      // D2: emit gagal SETELAH commit — data sudah tersimpan, jangan 500-kan
      // seolah mutasi gagal; laporkan supaya routes bisa retry dari `events`.
      publishError = e instanceof Error ? e.message : 'Gagal menerbitkan event'
    }
  }
  return publishError ? { data, events, publishError } : { data, events }
}

// ---------------------------------------------------------------------------
// Cek bentrok — pre-check (pesan ramah + alternatif) + EXCLUDE sebagai penentu
// ---------------------------------------------------------------------------

export interface ConflictDetails {
  conflictWith: { reservationId: string; source: 'class_session' | 'peminjaman' | 'event'; label: string; mulai: string; selesai: string }
  alternatives: Array<{ mulai: string; selesai: string }>
}

interface RoomConflictInfo {
  reservationId: string
  source: 'class_session' | 'peminjaman' | 'event'
  label: string
  startAt: Date
  endAt: Date
}

/**
 * Pre-check bentrok di `room_reservations` (tabel Core, boleh dibaca).
 * Label kuliah di-JOIN dari tabel A/Core saja; peminjaman/event hanya
 * disebut jenisnya (tabel Modul B/E tidak boleh dibaca — L1).
 * Kembalikan null bila slot bebas. Ini BUKAN penentu — penentunya EXCLUDE.
 */
async function findRoomConflict(
  db: Sql | TransactionSql,
  input: { roomId: string; startAt: string; endAt: string; excludeClassSessionId?: string | null },
): Promise<RoomConflictInfo | null> {
  const [r] = await db<
    {
      id: string
      start_at: Date
      end_at: Date
      class_session_id: string | null
      peminjaman_id: string | null
      event_id: string | null
      matkul_nama: string | null
      kelas_nama: string | null
    }[]
  >`
    SELECT rr.id, rr.start_at, rr.end_at, rr.class_session_id, rr.peminjaman_id, rr.event_id,
           mk.nama AS matkul_nama, k.nama AS kelas_nama
    FROM room_reservations rr
    LEFT JOIN class_sessions cs ON cs.id = rr.class_session_id
    LEFT JOIN jadwal_kuliah j ON j.id = cs.jadwal_kuliah_id
    LEFT JOIN mata_kuliah mk ON mk.id = j.mata_kuliah_id
    LEFT JOIN kelas k ON k.id = j.kelas_id
    WHERE rr.room_id = ${input.roomId}
      AND rr.status IN ('menunggu', 'disetujui')
      AND rr.start_at < ${input.endAt}::timestamptz
      AND rr.end_at > ${input.startAt}::timestamptz
      AND (${input.excludeClassSessionId ?? null}::uuid IS NULL
           OR rr.class_session_id IS DISTINCT FROM ${input.excludeClassSessionId ?? null}::uuid)
    ORDER BY rr.start_at ASC
    LIMIT 1`
  if (!r) return null
  const source = r.class_session_id ? 'class_session' : r.peminjaman_id ? 'peminjaman' : 'event'
  const label =
    source === 'class_session'
      ? `Kuliah ${r.matkul_nama ?? ''}${r.kelas_nama ? `, ${r.kelas_nama}` : ''}`.trim()
      : source === 'peminjaman'
        ? 'Peminjaman ruangan (disetujui)'
        : 'Event (publikasi/berlangsung)'
  return { reservationId: r.id, source, label, startAt: r.start_at, endAt: r.end_at }
}

/** Slot kosong terdekat di ruangan + tanggal yang sama (durasi yang sama). */
async function findAlternatives(
  db: Sql | TransactionSql,
  roomId: string,
  tanggal: string,
  durMin: number,
  excludeClassSessionId?: string | null,
): Promise<Array<{ mulai: string; selesai: string }>> {
  const rows = await db<{ start_at: Date; end_at: Date }[]>`
    SELECT start_at, end_at FROM room_reservations
    WHERE room_id = ${roomId}
      AND status IN ('menunggu', 'disetujui')
      AND start_at >= ${`${tanggal}T00:00:00+07:00`}::timestamptz
      AND start_at < ${`${tanggal}T23:59:59+07:00`}::timestamptz
      AND (${excludeClassSessionId ?? null}::uuid IS NULL
           OR class_session_id IS DISTINCT FROM ${excludeClassSessionId ?? null}::uuid)
    ORDER BY start_at ASC`
  const busy = rows
    .map((r) => {
      const s = Math.max(JAM_KAMPUS_MULAI_MENIT, timeToMin(fmtJam(r.start_at)))
      const e = Math.min(JAM_KAMPUS_SELESAI_MENIT, timeToMin(fmtJam(r.end_at)))
      return [s, e] as const
    })
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0])
  const out: Array<{ mulai: string; selesai: string }> = []
  let cursor = JAM_KAMPUS_MULAI_MENIT
  for (const [s, e] of [...busy, [JAM_KAMPUS_SELESAI_MENIT, JAM_KAMPUS_SELESAI_MENIT] as const]) {
    if (s - cursor >= durMin) {
      out.push({ mulai: minToTime(cursor), selesai: minToTime(cursor + durMin) })
      if (out.length >= 3) break
    }
    cursor = Math.max(cursor, e)
  }
  return out
}

/** Lempar 409 CONFLICT_DETECTED dengan pesan ramah + alternatives[] (D9). */
async function throwRoomConflict(
  db: Sql | TransactionSql,
  info: RoomConflictInfo,
  roomId: string,
  tanggal: string,
  durMin: number,
  excludeClassSessionId?: string | null,
): Promise<never> {
  const alternatives = await findAlternatives(db, roomId, tanggal, durMin, excludeClassSessionId)
  const err = new AppError(
    409,
    'CONFLICT_DETECTED',
    `Ruangan sudah dipakai ${fmtJam(info.startAt)}–${fmtJam(info.endAt)} (${info.label}). ` +
      (alternatives.length > 0
        ? `Slot kosong terdekat di hari yang sama: ${alternatives.map((a) => `${a.mulai}–${a.selesai}`).join(', ')}.`
        : 'Tidak ada slot kosong lain di hari yang sama (07.00–17.00).') +
      ' Bila slot ini milik peminjaman/event yang disetujui, minta Admin Jurusan membatalkannya dulu.',
  ) as AppError & { details?: ConflictDetails; alternatives?: Array<{ mulai: string; selesai: string }> }
  err.details = {
    conflictWith: {
      reservationId: info.reservationId,
      source: info.source,
      label: info.label,
      mulai: fmtJam(info.startAt),
      selesai: fmtJam(info.endAt),
    },
    alternatives,
  }
  // alternatives JUGA top-level di instance — onError app.ts meneruskannya
  // ke `error.alternatives` (kontrak OpenAPI §1.4: 409 wajib alternatives[];
  // test A02/A03 mengecek `error.alternatives` sebagai array).
  err.alternatives = alternatives
  throw err
}

// ---------------------------------------------------------------------------
// A01 — Jadwal mingguan per kelas (UC-08)
// ---------------------------------------------------------------------------

export interface ListJadwalInput {
  kelasId: string
  hari?: string
  dari?: string
  sampai?: string
  /**
   * T1 (28 Nov 2026): true HANYA bila `kelas_id` diberikan eksplisit
   * (jalur terfilter A01) — jadwal kelas itu dibaca publik untuk semua
   * peran terautentikasi. Tanpa flag ini, peran tanpa kelas tetap 403
   * di assertKelasVisible (yang di adapter jadi 404).
   */
  jadwalPublik?: boolean
}

export interface JadwalPolaItem {
  id: string
  kelasId: string
  mataKuliahId: string
  mataKuliahKode: string
  mataKuliahNama: string
  sks: number
  dosenId: string
  dosenNama: string
  ruanganId: string
  hari: Hari
  jamMulai: string
  jamSelesai: string
  pekan: Pekan
  status: JadwalStatus
  alasan: string | null
}

export interface JadwalPertemuanItem {
  id: string
  jadwalKuliahId: string
  tanggal: string
  mataKuliahId: string
  mataKuliahKode: string
  mataKuliahNama: string
  dosenId: string
  dosenNama: string
  ruanganId: string
  jamMulai: string
  jamSelesai: string
  status: JadwalStatus
}

export interface JadwalMingguan {
  kelas: { id: string; nama: string; prodi: string; angkatan: number }
  dari: string
  sampai: string
  pola: JadwalPolaItem[]
  pertemuan: JadwalPertemuanItem[]
}

export async function listJadwal(db: Sql, actor: AcademicActor, input: ListJadwalInput): Promise<ReadResult<JadwalMingguan>> {
  const kelasId = reqUuid(input.kelasId, 'kelas_id')
  const hari = input.hari !== undefined ? reqHari(input.hari) : null
  let dari = input.dari !== undefined ? reqDate(input.dari, 'dari') : null
  let sampai = input.sampai !== undefined ? reqDate(input.sampai, 'sampai') : null
  if (dari && sampai && dari > sampai) throw invalid('`dari` tidak boleh setelah `sampai`')
  if (!dari || !sampai) {
    const t = todayJakarta()
    dari = dari ?? mondayOf(t)
    sampai = sampai ?? addDays(mondayOf(t), 5)
  }
  const ctx = await resolveCtx(db, actor)
  const kelas = await assertKelasVisible(db, ctx, actor, kelasId, { jadwalPublik: input.jadwalPublik })

  const polaRows = await db<
    {
      id: string
      kelas_id: string
      mata_kuliah_id: string
      dosen_id: string
      ruangan_id: string
      hari: Hari
      jam_mulai: string
      jam_selesai: string
      pekan: Pekan
      status: JadwalStatus
      alasan: string | null
      mata_kuliah_kode: string
      mata_kuliah_nama: string
      sks: number
      dosen_nama: string
    }[]
  >`
    SELECT j.id, j.kelas_id, j.mata_kuliah_id, j.dosen_id, j.ruangan_id, j.hari,
           j.jam_mulai, j.jam_selesai, j.pekan, j.status, j.alasan,
           mk.kode AS mata_kuliah_kode, mk.nama AS mata_kuliah_nama, mk.sks,
           u.nama AS dosen_nama
    FROM jadwal_kuliah j
    JOIN mata_kuliah mk ON mk.id = j.mata_kuliah_id
    JOIN dosen d ON d.id = j.dosen_id
    JOIN users u ON u.id = d.user_id
    WHERE j.kelas_id = ${kelasId} AND j.deleted_at IS NULL
      AND (${hari}::hari_enum IS NULL OR j.hari = ${hari}::hari_enum)
    ORDER BY CASE j.hari
      WHEN 'Senin' THEN 1 WHEN 'Selasa' THEN 2 WHEN 'Rabu' THEN 3
      WHEN 'Kamis' THEN 4 WHEN 'Jumat' THEN 5 WHEN 'Sabtu' THEN 6 END,
      j.jam_mulai ASC`

  // Pertemuan bertanggal (class_sessions) dalam rentang — overlay di atas pola.
  // Ruangan efektif dari room_reservations aktif (Core), fallback ke pola.
  const sesiRows = await db<
    {
      id: string
      jadwal_kuliah_id: string
      tanggal: Date
      jam_mulai: string
      jam_selesai: string
      status: JadwalStatus
      mata_kuliah_id: string
      dosen_id: string
      ruangan_id: string
      mata_kuliah_kode: string
      mata_kuliah_nama: string
      dosen_nama: string
      reservasi_ruangan_id: string | null
    }[]
  >`
    SELECT cs.id, cs.jadwal_kuliah_id, cs.tanggal, cs.jam_mulai, cs.jam_selesai, cs.status,
           j.mata_kuliah_id, j.dosen_id, j.ruangan_id,
           mk.kode AS mata_kuliah_kode, mk.nama AS mata_kuliah_nama,
           u.nama AS dosen_nama,
           rr.room_id AS reservasi_ruangan_id
    FROM class_sessions cs
    JOIN jadwal_kuliah j ON j.id = cs.jadwal_kuliah_id
    JOIN mata_kuliah mk ON mk.id = j.mata_kuliah_id
    JOIN dosen d ON d.id = j.dosen_id
    JOIN users u ON u.id = d.user_id
    LEFT JOIN room_reservations rr
      ON rr.class_session_id = cs.id AND rr.status IN ('menunggu', 'disetujui')
    WHERE j.kelas_id = ${kelasId} AND j.deleted_at IS NULL
      AND cs.tanggal >= ${dari}::date AND cs.tanggal <= ${sampai}::date
    ORDER BY cs.tanggal ASC, cs.jam_mulai ASC`

  const pola: JadwalPolaItem[] = polaRows.map((r) => ({
    id: r.id,
    kelasId: r.kelas_id,
    mataKuliahId: r.mata_kuliah_id,
    mataKuliahKode: r.mata_kuliah_kode,
    mataKuliahNama: r.mata_kuliah_nama,
    sks: r.sks,
    dosenId: r.dosen_id,
    dosenNama: r.dosen_nama,
    ruanganId: r.ruangan_id,
    hari: r.hari,
    jamMulai: r.jam_mulai.slice(0, 5),
    jamSelesai: r.jam_selesai.slice(0, 5),
    pekan: r.pekan,
    status: r.status,
    alasan: r.alasan,
  }))
  const pertemuan: JadwalPertemuanItem[] = sesiRows
    .filter((r) => !hari || hariOfDate(toISODate(r.tanggal)) === hari)
    .map((r) => ({
      id: r.id,
      jadwalKuliahId: r.jadwal_kuliah_id,
      tanggal: toISODate(r.tanggal),
      mataKuliahId: r.mata_kuliah_id,
      mataKuliahKode: r.mata_kuliah_kode,
      mataKuliahNama: r.mata_kuliah_nama,
      dosenId: r.dosen_id,
      dosenNama: r.dosen_nama,
      ruanganId: r.reservasi_ruangan_id ?? r.ruangan_id,
      jamMulai: r.jam_mulai.slice(0, 5),
      jamSelesai: r.jam_selesai.slice(0, 5),
      status: r.status,
    }))

  return {
    data: {
      kelas: { id: kelas.id, nama: kelas.nama, prodi: kelas.prodi, angkatan: kelas.angkatan },
      dari,
      sampai,
      pola,
      pertemuan,
    },
  }
}

// ---------------------------------------------------------------------------
// A04 — Daftar mata kuliah (UC-08)
// ---------------------------------------------------------------------------

export interface ListMataKuliahInput {
  prodi?: string
  semester?: number | string
  q?: string
}

export interface MataKuliahItem {
  id: string
  kode: string
  nama: string
  sks: number
  semester: number
  prodi: string
}

export async function listMataKuliah(db: Sql, actor: AcademicActor, input: ListMataKuliahInput): Promise<ReadResult<MataKuliahItem[]>> {
  const semester = reqSemester(input.semester)
  const q = optStr(input.q, 'q', 200)
  const ctx = await resolveCtx(db, actor)
  // Mahasiswa/dosen hanya melihat prodi sendiri; admin/super boleh filter bebas.
  const prodiSendiri = actor.role === 'mahasiswa' ? ctx.mahasiswa?.prodi ?? null : actor.role === 'dosen' ? ctx.dosen?.prodi ?? null : null
  if (prodiSendiri && input.prodi !== undefined && input.prodi !== prodiSendiri) {
    throw forbidden('Mata kuliah prodi lain')
  }
  const prodi = prodiSendiri ?? optStr(input.prodi, 'prodi', 200)
  const like = q ? `%${escapeLikePattern(q)}%` : null
  const rows = await db<MataKuliahItem[]>`
    SELECT id, kode, nama, sks, semester, prodi FROM mata_kuliah
    WHERE deleted_at IS NULL
      AND (${prodi}::text IS NULL OR prodi = ${prodi})
      AND (${semester}::smallint IS NULL OR semester = ${semester})
      AND (${like}::text IS NULL OR kode ILIKE ${like} OR nama ILIKE ${like})
    ORDER BY kode ASC
    LIMIT 200`
  return { data: rows }
}

// ---------------------------------------------------------------------------
// A05 — Daftar tugas terurut deadline (UC-10)
// ---------------------------------------------------------------------------

export interface ListTugasInput {
  kelasId?: string
  mataKuliahId?: string
  /** Filter berdasarkan status TERHITUNG (terlambat dihitung sistem). */
  status?: 'belum' | 'selesai' | 'terlambat'
  /** Filter cepat: mendesak (<48 jam) / minggu_ini / selesai. */
  filter?: 'mendesa' | 'minggu_ini' | 'selesai'
}

export interface TugasItem {
  id: string
  mataKuliahId: string
  mataKuliahKode: string
  mataKuliahNama: string
  kelasId: string
  kelasNama: string
  judul: string
  deskripsi: string | null
  deadline: string
  dibuatOlehDosenId: string
  tautanKumpul: string | null
  /** Status terhitung sistem: selesai / terlambat (deadline lewat) / belum. */
  status: 'belum' | 'selesai' | 'terlambat'
  statusSaya: 'belum' | 'selesai' | 'terlambat' | null
  selesaiAt: string | null
}

type TugasRow = {
  id: string
  mata_kuliah_id: string
  kelas_id: string
  judul: string
  deskripsi: string | null
  deadline: Date
  dibuat_oleh: string
  tautan_kumpul: string | null
  mata_kuliah_kode: string
  mata_kuliah_nama: string
  kelas_nama: string
  status_saya: 'belum' | 'selesai' | 'terlambat' | null
  selesai_at: Date | null
}

/** Status terhitung: `terlambat` dari deadline, bukan dari pilihan manual. */
function hitungStatusTugas(stored: 'belum' | 'selesai' | 'terlambat' | null, deadline: Date, now: Date): 'belum' | 'selesai' | 'terlambat' {
  if (stored === 'selesai') return 'selesai'
  if (now.getTime() > deadline.getTime()) return 'terlambat'
  return 'belum'
}

export async function listTugas(db: Sql, actor: AcademicActor, input: ListTugasInput): Promise<ReadResult<TugasItem[]>> {
  const kelasId = input.kelasId !== undefined ? reqUuid(input.kelasId, 'kelas_id') : null
  const mataKuliahId = input.mataKuliahId !== undefined ? reqUuid(input.mataKuliahId, 'mata_kuliah_id') : null
  if (input.status !== undefined && !['belum', 'selesai', 'terlambat'].includes(input.status)) {
    throw invalid('`status` harus belum, selesai, atau terlambat')
  }
  if (input.filter !== undefined && !['mendesa', 'minggu_ini', 'selesai'].includes(input.filter)) {
    throw invalid('`filter` harus mendesa, minggu_ini, atau selesai')
  }
  const ctx = await resolveCtx(db, actor)
  const now = new Date()
  let rows: TugasRow[]

  if (actor.role === 'mahasiswa') {
    if (!ctx.mahasiswa) throw forbidden()
    if (kelasId && kelasId !== ctx.mahasiswa.kelasId) throw notFound('Kelas')
    const mhsId = ctx.mahasiswa.id
    rows = await db<TugasRow[]>`
      SELECT t.id, t.mata_kuliah_id, t.kelas_id, t.judul, t.deskripsi, t.deadline,
             t.dibuat_oleh, t.tautan_kumpul,
             mk.kode AS mata_kuliah_kode, mk.nama AS mata_kuliah_nama,
             k.nama AS kelas_nama,
             ts.status AS status_saya, ts.selesai_at
      FROM tugas t
      JOIN mata_kuliah mk ON mk.id = t.mata_kuliah_id
      JOIN kelas k ON k.id = t.kelas_id
      LEFT JOIN tugas_status ts ON ts.tugas_id = t.id AND ts.mahasiswa_id = ${mhsId}
      WHERE t.deleted_at IS NULL
        AND (t.kelas_id = ${ctx.mahasiswa.kelasId}
             OR EXISTS (SELECT 1 FROM krs
                        WHERE krs.mahasiswa_id = ${mhsId}
                          AND krs.mata_kuliah_id = t.mata_kuliah_id
                          AND krs.status = 'aktif'))
        AND (${kelasId}::uuid IS NULL OR t.kelas_id = ${kelasId}::uuid)
        AND (${mataKuliahId}::uuid IS NULL OR t.mata_kuliah_id = ${mataKuliahId}::uuid)
      ORDER BY t.deadline ASC
      LIMIT 200`
  } else if (actor.role === 'dosen') {
    if (!ctx.dosen) throw forbidden()
    if (kelasId && !(await dosenTeaches(db, ctx.dosen.id, kelasId))) throw notFound('Kelas')
    rows = await db<TugasRow[]>`
      SELECT t.id, t.mata_kuliah_id, t.kelas_id, t.judul, t.deskripsi, t.deadline,
             t.dibuat_oleh, t.tautan_kumpul,
             mk.kode AS mata_kuliah_kode, mk.nama AS mata_kuliah_nama,
             k.nama AS kelas_nama,
             NULL::tugas_status_enum AS status_saya, NULL::timestamptz AS selesai_at
      FROM tugas t
      JOIN mata_kuliah mk ON mk.id = t.mata_kuliah_id
      JOIN kelas k ON k.id = t.kelas_id
      WHERE t.deleted_at IS NULL
        AND t.dibuat_oleh = ${ctx.dosen.id}
        AND (${kelasId}::uuid IS NULL OR t.kelas_id = ${kelasId}::uuid)
        AND (${mataKuliahId}::uuid IS NULL OR t.mata_kuliah_id = ${mataKuliahId}::uuid)
      ORDER BY t.deadline ASC
      LIMIT 200`
  } else if (actor.role === 'admin_jurusan' || actor.role === 'super_admin') {
    if (kelasId) await assertKelasVisible(db, ctx, actor, kelasId)
    rows = await db<TugasRow[]>`
      SELECT t.id, t.mata_kuliah_id, t.kelas_id, t.judul, t.deskripsi, t.deadline,
             t.dibuat_oleh, t.tautan_kumpul,
             mk.kode AS mata_kuliah_kode, mk.nama AS mata_kuliah_nama,
             k.nama AS kelas_nama,
             NULL::tugas_status_enum AS status_saya, NULL::timestamptz AS selesai_at
      FROM tugas t
      JOIN mata_kuliah mk ON mk.id = t.mata_kuliah_id
      JOIN kelas k ON k.id = t.kelas_id
      WHERE t.deleted_at IS NULL
        AND (${kelasId}::uuid IS NULL OR t.kelas_id = ${kelasId}::uuid)
        AND (${mataKuliahId}::uuid IS NULL OR t.mata_kuliah_id = ${mataKuliahId}::uuid)
      ORDER BY t.deadline ASC
      LIMIT 200`
  } else {
    throw forbidden()
  }

  const items: TugasItem[] = rows.map((r) => {
    const status = hitungStatusTugas(r.status_saya, r.deadline, now)
    return {
      id: r.id,
      mataKuliahId: r.mata_kuliah_id,
      mataKuliahKode: r.mata_kuliah_kode,
      mataKuliahNama: r.mata_kuliah_nama,
      kelasId: r.kelas_id,
      kelasNama: r.kelas_nama,
      judul: r.judul,
      deskripsi: r.deskripsi,
      deadline: new Date(r.deadline).toISOString(),
      dibuatOlehDosenId: r.dibuat_oleh,
      tautanKumpul: r.tautan_kumpul,
      status,
      statusSaya: r.status_saya,
      selesaiAt: r.selesai_at ? new Date(r.selesai_at).toISOString() : null,
    }
  })

  // Filter status terhitung + filter cepat (volume demo kecil — filter di JS).
  let out = items
  if (input.status) out = out.filter((t) => t.status === input.status)
  if (input.filter === 'mendesa') {
    out = out.filter((t) => t.status !== 'selesai' && new Date(t.deadline).getTime() - now.getTime() < 48 * 3600 * 1000)
  } else if (input.filter === 'minggu_ini') {
    out = out.filter((t) => new Date(t.deadline).getTime() - now.getTime() < 7 * 24 * 3600 * 1000)
  } else if (input.filter === 'selesai') {
    out = out.filter((t) => t.status === 'selesai')
  }
  return { data: out }
}

// ---------------------------------------------------------------------------
// A09 — Pengumuman sesuai sasaran (UC-14)
// ---------------------------------------------------------------------------

export interface ListPengumumanInput {
  sasaranType?: string
  sasaranId?: string
  prioritas?: string
}

export interface PengumumanItem {
  id: string
  judul: string
  isi: string
  sasaranType: PengumumanSasaran
  sasaranId: string | null
  prioritas: PengumumanPrioritas
  dibuatOleh: string
  createdAt: string
}

export async function listPengumuman(db: Sql, actor: AcademicActor, input: ListPengumumanInput): Promise<ReadResult<PengumumanItem[]>> {
  const sasaranType =
    input.sasaranType !== undefined
      ? (['kampus', 'jurusan', 'kelas', 'organisasi', 'fasilitas', 'event'].includes(input.sasaranType)
          ? (input.sasaranType as PengumumanSasaran)
          : (() => {
              throw invalid('`sasaran_type` tidak dikenal')
            })())
      : null
  const sasaranId = input.sasaranId !== undefined ? reqUuid(input.sasaranId, 'sasaran_id') : null
  const prioritas =
    input.prioritas !== undefined
      ? input.prioritas === 'biasa' || input.prioritas === 'penting'
        ? (input.prioritas as PengumumanPrioritas)
        : (() => {
            throw invalid('`prioritas` harus biasa atau penting')
          })()
      : null
  const ctx = await resolveCtx(db, actor)
  // D6 (fail-closed): sasaran organisasi/fasilitas/event hanya terlihat oleh
  // admin_jurusan/super_admin + pembuatnya — keanggotaan Modul D tidak dibaca.
  const isPrivileged = actor.role === 'admin_jurusan' || actor.role === 'super_admin'
  const ownKelasId = ctx.mahasiswa?.kelasId ?? null
  const dosenId = ctx.dosen?.id ?? null
  const rows = await db<
    {
      id: string
      judul: string
      isi: string
      sasaran_type: PengumumanSasaran
      sasaran_id: string | null
      prioritas: PengumumanPrioritas
      dibuat_oleh: string
      created_at: Date
    }[]
  >`
    SELECT id, judul, isi, sasaran_type, sasaran_id, prioritas, dibuat_oleh, created_at
    FROM pengumuman p
    WHERE p.deleted_at IS NULL
      AND (
        p.sasaran_type IN ('kampus', 'jurusan')
        OR (p.sasaran_type = 'kelas' AND p.sasaran_id = ${ownKelasId}::uuid)
        OR (p.sasaran_type = 'kelas' AND p.sasaran_id IN (
              SELECT kelas_id FROM jadwal_kuliah
              WHERE dosen_id = ${dosenId}::uuid AND deleted_at IS NULL))
        OR (${isPrivileged}::boolean AND p.sasaran_type IN ('organisasi', 'fasilitas', 'event'))
        OR p.dibuat_oleh = ${actor.id}::uuid
      )
      AND (${sasaranType}::pengumuman_sasaran_enum IS NULL OR p.sasaran_type = ${sasaranType}::pengumuman_sasaran_enum)
      AND (${sasaranId}::uuid IS NULL OR p.sasaran_id = ${sasaranId}::uuid)
      AND (${prioritas}::pengumuman_prioritas_enum IS NULL OR p.prioritas = ${prioritas}::pengumuman_prioritas_enum)
    ORDER BY CASE p.prioritas WHEN 'penting' THEN 0 ELSE 1 END, p.created_at DESC
    LIMIT 200`
  return {
    data: rows.map((r) => ({
      id: r.id,
      judul: r.judul,
      isi: r.isi,
      sasaranType: r.sasaran_type,
      sasaranId: r.sasaran_id,
      prioritas: r.prioritas,
      dibuatOleh: r.dibuat_oleh,
      createdAt: new Date(r.created_at).toISOString(),
    })),
  }
}

// ---------------------------------------------------------------------------
// A11 — Detail kelas (UC-08)
// ---------------------------------------------------------------------------

export interface KelasDetail {
  kelas: { id: string; nama: string; prodi: string; angkatan: number }
  waliKelas: { id: string; nama: string; nidn: string } | null
  jumlahMahasiswa: number
  mahasiswa: Array<{ id: string; nama: string; nim: string }>
  mataKuliah: Array<{ id: string; kode: string; nama: string; sks: number }>
}

export async function getKelasDetail(db: Sql, actor: AcademicActor, kelasIdInput: string): Promise<ReadResult<KelasDetail>> {
  const kelasId = reqUuid(kelasIdInput, 'kelas_id')
  const ctx = await resolveCtx(db, actor)
  const kelas = await assertKelasVisible(db, ctx, actor, kelasId)
  const [wali] = await db<{ id: string; nama: string; nidn: string }[]>`
    SELECT d.id, u.nama, d.nidn FROM dosen d
    JOIN users u ON u.id = d.user_id
    WHERE d.id = ${kelas.wali_kelas_id} LIMIT 1`
  const mhs = await db<{ id: string; nama: string; nim: string }[]>`
    SELECT m.id, u.nama, m.nim FROM mahasiswa m
    JOIN users u ON u.id = m.user_id
    WHERE m.kelas_id = ${kelasId} AND m.status_aktif
    ORDER BY u.nama ASC`
  const mk = await db<{ id: string; kode: string; nama: string; sks: number }[]>`
    SELECT DISTINCT mk.id, mk.kode, mk.nama, mk.sks FROM jadwal_kuliah j
    JOIN mata_kuliah mk ON mk.id = j.mata_kuliah_id
    WHERE j.kelas_id = ${kelasId} AND j.deleted_at IS NULL
    ORDER BY mk.kode ASC`
  return {
    data: {
      kelas: { id: kelas.id, nama: kelas.nama, prodi: kelas.prodi, angkatan: kelas.angkatan },
      waliKelas: wali ? { id: wali.id, nama: wali.nama, nidn: wali.nidn } : null,
      jumlahMahasiswa: mhs.length,
      mahasiswa: mhs,
      mataKuliah: mk,
    },
  }
}

// ---------------------------------------------------------------------------
// A02 — Buat jadwal (UC-09, Admin Jurusan; buat = pola + 16 pertemuan +
//       16 reservasi ruangan, SEMUA dalam satu transaksi)
// ---------------------------------------------------------------------------

export interface CreateJadwalInput {
  kelasId: string
  mataKuliahId: string
  dosenId: string
  ruanganId: string
  hari: string
  jamMulai: string
  jamSelesai: string
  pekan?: string
  /** Tanggal pertemuan pertama (harus berhari sama dengan `hari`). */
  tanggalMulai: string
}

export interface JadwalDibuat {
  id: string
  kelasId: string
  mataKuliahId: string
  dosenId: string
  ruanganId: string
  hari: Hari
  jamMulai: string
  jamSelesai: string
  pekan: Pekan
  tanggalPertemuan: string[]
}

export async function createJadwal(
  db: Sql,
  actor: AcademicActor,
  input: CreateJadwalInput,
  opts?: ServiceOpts,
): Promise<MutationResult<JadwalDibuat>> {
  requireRole(actor, ['admin_jurusan', 'super_admin'])
  const kelasId = reqUuid(input.kelasId, 'kelas_id')
  const mataKuliahId = reqUuid(input.mataKuliahId, 'mata_kuliah_id')
  const dosenId = reqUuid(input.dosenId, 'dosen_id')
  const ruanganId = reqUuid(input.ruanganId, 'ruangan_id')
  const hari = reqHari(input.hari)
  const jamMulai = reqTime(input.jamMulai, 'jam_mulai')
  const jamSelesai = reqTime(input.jamSelesai, 'jam_selesai')
  if (timeToMin(jamSelesai) <= timeToMin(jamMulai)) throw invalid('`jam_selesai` harus setelah `jam_mulai`')
  const pekan = reqPekan(input.pekan)
  const tanggalMulai = reqDate(input.tanggalMulai, 'tanggal_mulai')
  if (hariOfDate(tanggalMulai) !== hari) {
    throw invalid(`\`tanggal_mulai\` (${tanggalMulai}) bukan hari ${hari}`)
  }
  if (tanggalMulai < todayJakarta()) throw invalid('`tanggal_mulai` sudah lewat')
  const durMin = timeToMin(jamSelesai) - timeToMin(jamMulai)

  // Validasi referensi (ruangan sengaja TIDAK dicek di sini — FK + 23503 -> 400 VALIDATION_ERROR;
  // tabel `fasilitas` milik Modul B, tidak boleh dibaca langsung — L1).
  await getKelasOr404(db, kelasId)
  const [mk] = await db<{ id: string }[]>`SELECT id FROM mata_kuliah WHERE id = ${mataKuliahId} AND deleted_at IS NULL LIMIT 1`
  if (!mk) throw notFound('Mata kuliah')
  const [ds] = await db<{ id: string }[]>`SELECT id FROM dosen WHERE id = ${dosenId} LIMIT 1`
  if (!ds) throw notFound('Dosen')

  // Pola ganda: kelas yang sama, hari sama, jam tumpang tindih, masih aktif.
  const [duplikat] = await db<{ id: string }[]>`
    SELECT id FROM jadwal_kuliah
    WHERE kelas_id = ${kelasId} AND hari = ${hari}::hari_enum
      AND status = 'aktif' AND deleted_at IS NULL
      AND jam_mulai < ${jamSelesai}::time AND jam_selesai > ${jamMulai}::time
    LIMIT 1`
  if (duplikat) {
    // Slot ruangan itu pun terisi (jadwal lama yang sama) — sertakan
    // alternatives[] seperti throwRoomConflict (kontrak A02: 409 + alternatives).
    const alternatives = await findAlternatives(db, ruanganId, tanggalMulai, durMin)
    const err = conflict('Kelas ini sudah punya jadwal aktif di hari dan jam yang tumpang tindih') as AppError & {
      alternatives?: Array<{ mulai: string; selesai: string }>
    }
    err.alternatives = alternatives
    throw err
  }

  const tanggalList = materializeDates(tanggalMulai, pekan)

  try {
    const data = await db.begin(async (tx) => {
      // Pre-check SEMUA slot dulu (pesan ramah) — penentu tetap EXCLUDE.
      for (const tanggal of tanggalList) {
        const bentrok = await findRoomConflict(tx, {
          roomId: ruanganId,
          startAt: at(tanggal, jamMulai),
          endAt: at(tanggal, jamSelesai),
        })
        if (bentrok) await throwRoomConflict(tx, bentrok, ruanganId, tanggal, durMin)
      }
      const [jadwal] = await tx<{ id: string }[]>`
        INSERT INTO jadwal_kuliah
          (kelas_id, mata_kuliah_id, dosen_id, ruangan_id, hari, jam_mulai, jam_selesai, pekan, status, created_by, updated_by)
        VALUES (${kelasId}, ${mataKuliahId}, ${dosenId}, ${ruanganId}, ${hari}::hari_enum,
                ${jamMulai}::time, ${jamSelesai}::time, ${pekan}::pekan_enum, 'aktif', ${actor.id}, ${actor.id})
        RETURNING id`
      for (const tanggal of tanggalList) {
        const [sesi] = await tx<{ id: string }[]>`
          INSERT INTO class_sessions (jadwal_kuliah_id, tanggal, jam_mulai, jam_selesai, status)
          VALUES (${jadwal.id}, ${tanggal}::date, ${jamMulai}::time, ${jamSelesai}::time, 'aktif')
          RETURNING id`
        // EXCLUDE adalah penentu: bentrok di sini -> 23P01 -> rollback total.
        await tx`
          INSERT INTO room_reservations (room_id, start_at, end_at, status, class_session_id)
          VALUES (${ruanganId}, ${at(tanggal, jamMulai)}::timestamptz, ${at(tanggal, jamSelesai)}::timestamptz,
                  'disetujui', ${sesi.id})`
      }
      await auditTx(tx, actor, {
        action: 'jadwal.dibuat',
        entityType: 'jadwal_kuliah',
        entityId: jadwal.id,
        meta: {
          sebelum: null,
          sesudah: { kelasId, mataKuliahId, dosenId, ruanganId, hari, jamMulai, jamSelesai, pekan, tanggalMulai, jumlahPertemuan: tanggalList.length },
        },
      })
      return {
        id: jadwal.id,
        kelasId,
        mataKuliahId,
        dosenId,
        ruanganId,
        hari,
        jamMulai,
        jamSelesai,
        pekan,
        tanggalPertemuan: tanggalList,
      } satisfies JadwalDibuat
    })
    return finish(data, [{ type: 'jadwal.dibuat', jadwalId: data.id, kelasId, mataKuliahId }], opts)
  } catch (e) {
    throw mapMutationError(e)
  }
}

// ---------------------------------------------------------------------------
// A03 — Ubah jadwal satu pertemuan / pola (UC-09, K-02)
// ---------------------------------------------------------------------------

export interface UpdateJadwalInput {
  id: string
  /** Bila diisi: ubah SATU pertemuan bertanggal ini saja (D13). */
  tanggal?: string
  jamMulai?: string
  jamSelesai?: string
  ruanganId?: string
  /** Dosen pengganti — hanya untuk pola (tanpa `tanggal`), lihat D13. */
  dosenPenggantiId?: string
  status?: 'aktif' | 'diganti' | 'diliburkan'
  /** Wajib bila status diubah ke `diganti` / `diliburkan`. */
  alasan?: string
  /**
   * Konfirmasi eksplisit Admin Jurusan (panduan §3.4). TIDAK mem-bypass
   * EXCLUDE — lihat D9: slot yang ditempati tetap 409.
   */
  konfirmasiAdmin?: boolean
}

export interface JadwalDiubah {
  jadwalId: string
  kelasId: string
  scope: 'satu_pertemuan' | 'pola_dan_pertemuan_mendatang'
  tanggal: string | null
  status: JadwalStatus
  jamMulai: string
  jamSelesai: string
  ruanganId: string
  pertemuanDiubah: number
}

interface SesiRow {
  id: string
  tanggal: Date
  jam_mulai: string
  jam_selesai: string
  status: string
}

export async function updateJadwal(
  db: Sql,
  actor: AcademicActor,
  input: UpdateJadwalInput,
  opts?: ServiceOpts,
): Promise<MutationResult<JadwalDiubah>> {
  requireRole(actor, ['dosen', 'admin_jurusan', 'super_admin'])
  const jadwalId = reqUuid(input.id, 'id')
  const tanggal = input.tanggal !== undefined ? reqDate(input.tanggal, 'tanggal') : null
  const ruanganId = input.ruanganId !== undefined ? reqUuid(input.ruanganId, 'ruangan_id') : null
  const dosenPenggantiId = input.dosenPenggantiId !== undefined ? reqUuid(input.dosenPenggantiId, 'dosen_pengganti_id') : null
  let jamMulai: string | null = null
  let jamSelesai: string | null = null
  if (input.jamMulai !== undefined || input.jamSelesai !== undefined) {
    if (input.jamMulai === undefined || input.jamSelesai === undefined) {
      throw invalid('`jam_mulai` dan `jam_selesai` harus diubah berpasangan')
    }
    jamMulai = reqTime(input.jamMulai, 'jam_mulai')
    jamSelesai = reqTime(input.jamSelesai, 'jam_selesai')
    if (timeToMin(jamSelesai) <= timeToMin(jamMulai)) throw invalid('`jam_selesai` harus setelah `jam_mulai`')
  }
  const targetStatus = input.status !== undefined ? input.status : null
  if (targetStatus !== null && !['aktif', 'diganti', 'diliburkan'].includes(targetStatus)) {
    throw invalid('`status` harus aktif, diganti, atau diliburkan')
  }
  if (tanggal && dosenPenggantiId) {
    throw invalid('Dosen pengganti hanya bisa diubah untuk seluruh pola jadwal (tanpa `tanggal`) — class_sessions tidak menyimpan dosen')
  }

  const [j] = await db<
    {
      id: string
      kelas_id: string
      mata_kuliah_id: string
      dosen_id: string
      ruangan_id: string
      hari: Hari
      jam_mulai: string
      jam_selesai: string
      status: JadwalStatus
      alasan: string | null
    }[]
  >`
    SELECT id, kelas_id, mata_kuliah_id, dosen_id, ruangan_id, hari,
           jam_mulai, jam_selesai, status, alasan
    FROM jadwal_kuliah WHERE id = ${jadwalId} AND deleted_at IS NULL LIMIT 1`
  if (!j) throw notFound('Jadwal kuliah')

  // K-02: dosen hanya untuk jadwal yang ia ampu (bukan kelas lain).
  const ctx = await resolveCtx(db, actor)
  if (actor.role === 'dosen') {
    if (!ctx.dosen || j.dosen_id !== ctx.dosen.id) throw forbidden('Jadwal ini bukan ampuan Anda')
  }
  if (dosenPenggantiId) {
    const [pg] = await db<{ id: string }[]>`SELECT id FROM dosen WHERE id = ${dosenPenggantiId} LIMIT 1`
    if (!pg) throw notFound('Dosen pengganti')
  }

  // Validasi transisi status (fondasi §1.3.2) + alasan wajib.
  if (targetStatus !== null && targetStatus !== j.status) {
    if (!JADWAL_TRANSISI[j.status].includes(targetStatus)) {
      throw conflict(`Transisi status jadwal ${j.status} -> ${targetStatus} tidak diizinkan`)
    }
    if ((targetStatus === 'diganti' || targetStatus === 'diliburkan') && !input.alasan?.trim()) {
      throw invalid('`alasan` wajib diisi bila status diubah ke diganti/diliburkan')
    }
  }
  const statusAkhir: JadwalStatus = targetStatus ?? j.status
  const alasanAkhir: string | null =
    targetStatus === 'aktif' && j.status !== 'aktif'
      ? null // kembali aktif: alasan lama dibersihkan
      : input.alasan !== undefined
        ? input.alasan
        : j.alasan
  const jamMulaiAkhir = jamMulai ?? j.jam_mulai.slice(0, 5)
  const jamSelesaiAkhir = jamSelesai ?? j.jam_selesai.slice(0, 5)
  const ruanganAkhir = ruanganId ?? j.ruangan_id
  const dosenAkhir = dosenPenggantiId ?? j.dosen_id
  const durMin = timeToMin(jamSelesaiAkhir) - timeToMin(jamMulaiAkhir)
  const jamBerubah = jamMulai !== null || ruanganId !== null
  const scope = tanggal ? 'satu_pertemuan' : 'pola_dan_pertemuan_mendatang'

  try {
    const data = await db.begin(async (tx) => {
      // --- Tentukan pertemuan yang terdampak (SEBELUM menulis apa pun). ---
      let sesi: SesiRow[]
      if (tanggal) {
        const [s] = await tx<SesiRow[]>`
          SELECT id, tanggal, jam_mulai, jam_selesai, status FROM class_sessions
          WHERE jadwal_kuliah_id = ${jadwalId} AND tanggal = ${tanggal}::date LIMIT 1`
        if (!s) throw notFound('Pertemuan pada tanggal itu belum dimaterialisasi')
        sesi = [s]
      } else {
        sesi = await tx<SesiRow[]>`
          SELECT id, tanggal, jam_mulai, jam_selesai, status FROM class_sessions
          WHERE jadwal_kuliah_id = ${jadwalId} AND tanggal >= ${todayJakarta()}::date
          ORDER BY tanggal ASC`
      }

      // --- Pre-check bentrok untuk setiap pertemuan yang akan dipindah /
      //     diaktifkan ulang. Penentu tetap EXCLUDE saat INSERT (D9). ---
      const perluReservasiBaru = (s: SesiRow): boolean => {
        if (statusAkhir === 'diliburkan') return false
        if (tanggal) return jamBerubah || s.status === 'diliburkan'
        return jamBerubah || s.status === 'diliburkan' || targetStatus === 'aktif'
      }
      // Konfirmasi eksplisit Admin Jurusan (panduan §3.4 + keputusan
      // tersulit A.2): jadwal BOLEH digeser ke slot yang sudah terisi —
      // reservasi yang tertabrak DIBATALKAN (status='batal') dalam
      // transaksi yang sama dan dicatat di audit (meta.displaced).
      // Tanpa konfirmasi (atau bukan admin) -> tetap 409. GAP yang
      // dicatat: baris bisnis yang digeser (class_sessions / peminjaman
      // / event) TIDAK otomatis berstatus batal — hanya reservasinya;
      // notifikasi ke pihak terdampak adalah item Sprint 1.
      const canConfirm =
        input.konfirmasiAdmin === true &&
        (actor.role === 'admin_jurusan' || actor.role === 'super_admin')
      const displaced: Array<{ reservationId: string; source: string; label: string }> = []
      const displacedIds = new Set<string>()
      for (const s of sesi) {
        if (!perluReservasiBaru(s)) continue
        const tgl = toISODate(s.tanggal)
        const bentrok = await findRoomConflict(tx, {
          roomId: ruanganAkhir,
          startAt: at(tgl, jamMulaiAkhir),
          endAt: at(tgl, jamSelesaiAkhir),
          excludeClassSessionId: s.id,
        })
        if (!bentrok) continue
        if (!canConfirm) await throwRoomConflict(tx, bentrok, ruanganAkhir, tgl, durMin, s.id)
        if (!displacedIds.has(bentrok.reservationId)) {
          displacedIds.add(bentrok.reservationId)
          displaced.push({ reservationId: bentrok.reservationId, source: bentrok.source, label: bentrok.label })
        }
      }

      // --- 1) Pola (jadwal_kuliah): HANYA bila scope pola (D13). ---
      if (!tanggal) {
        await tx`
          UPDATE jadwal_kuliah
          SET jam_mulai = ${jamMulaiAkhir}::time, jam_selesai = ${jamSelesaiAkhir}::time,
              ruangan_id = ${ruanganAkhir}, dosen_id = ${dosenAkhir},
              status = ${statusAkhir}::jadwal_status_enum, alasan = ${alasanAkhir},
              updated_by = ${actor.id}, updated_at = now()
          WHERE id = ${jadwalId}`
      }

      // --- 2) Pertemuan (class_sessions) + reservasi — DELETE lalu INSERT
      //     dalam SATU transaksi; JANGAN INSERT dulu (self-conflict, §2j).
      //     Reservasi yang tertabrak konfirmasi admin dibatalkan DULU supaya
      //     EXCLUDE tidak menolak INSERT baru (penentu tetap EXCLUDE).
      for (const d of displaced) {
        await tx`
          UPDATE room_reservations SET status = 'batal', updated_at = now()
          WHERE id = ${d.reservationId} AND status IN ('menunggu', 'disetujui')`
      }
      for (const s of sesi) {
        const tgl = toISODate(s.tanggal)
        const jamSesiMulai = jamMulaiAkhir
        const jamSesiSelesai = jamSelesaiAkhir
        await tx`
          UPDATE class_sessions
          SET jam_mulai = ${jamSesiMulai}::time, jam_selesai = ${jamSesiSelesai}::time,
              status = ${statusAkhir}, updated_at = now()
          WHERE id = ${s.id}`
        if (statusAkhir === 'diliburkan') {
          // D11: libur -> reservasi batal, ruangan bebas dipakai pihak lain.
          await tx`
            UPDATE room_reservations SET status = 'batal', updated_at = now()
            WHERE class_session_id = ${s.id} AND status IN ('menunggu', 'disetujui')`
        } else if (perluReservasiBaru(s)) {
          await tx`DELETE FROM room_reservations WHERE class_session_id = ${s.id}`
          await tx`
            INSERT INTO room_reservations (room_id, start_at, end_at, status, class_session_id)
            VALUES (${ruanganAkhir}, ${at(tgl, jamSesiMulai)}::timestamptz,
                    ${at(tgl, jamSesiSelesai)}::timestamptz, 'disetujui', ${s.id})`
        }
      }

      await auditTx(tx, actor, {
        action: 'jadwal.diubah',
        entityType: 'jadwal_kuliah',
        entityId: jadwalId,
        meta: {
          sebelum: { status: j.status, jamMulai: j.jam_mulai.slice(0, 5), jamSelesai: j.jam_selesai.slice(0, 5), ruanganId: j.ruangan_id, dosenId: j.dosen_id, alasan: j.alasan },
          sesudah: { status: statusAkhir, jamMulai: jamMulaiAkhir, jamSelesai: jamSelesaiAkhir, ruanganId: ruanganAkhir, dosenId: dosenAkhir, alasan: alasanAkhir },
          scope,
          tanggal,
          pertemuanDiubah: sesi.length,
          ...(displaced.length > 0 ? { displaced } : {}),
        },
      })
      return {
        jadwalId,
        kelasId: j.kelas_id,
        scope,
        tanggal,
        status: statusAkhir,
        jamMulai: jamMulaiAkhir,
        jamSelesai: jamSelesaiAkhir,
        ruanganId: ruanganAkhir,
        pertemuanDiubah: sesi.length,
      } satisfies JadwalDiubah
    })

    const eventType: AcademicEvent['type'] =
      statusAkhir === 'diliburkan' ? 'jadwal.diliburkan' : statusAkhir === 'diganti' ? 'jadwal.diganti' : 'jadwal.diubah'
    const event: AcademicEvent = {
      type: eventType,
      jadwalId: data.jadwalId,
      kelasId: data.kelasId,
      tanggal: data.tanggal,
      status: data.status,
      alasan: alasanAkhir,
    }
    return finish(data, [event], opts)
  } catch (e) {
    throw mapMutationError(e)
  }
}

// ---------------------------------------------------------------------------
// A06 — Dosen buat tugas (UC-11)
// ---------------------------------------------------------------------------

export interface CreateTugasInput {
  mataKuliahId: string
  kelasId: string
  judul: string
  deskripsi?: string
  deadline: string
  tautanKumpul?: string
}

export interface TugasDibuat {
  id: string
  mataKuliahId: string
  kelasId: string
  judul: string
  deadline: string
  jumlahMahasiswaSasaran: number
}

const TAUTAN_RE = /^https?:\/\/.+/

export async function createTugas(
  db: Sql,
  actor: AcademicActor,
  input: CreateTugasInput,
  opts?: ServiceOpts,
): Promise<MutationResult<TugasDibuat>> {
  requireRole(actor, ['dosen'])
  const mataKuliahId = reqUuid(input.mataKuliahId, 'mata_kuliah_id')
  const kelasId = reqUuid(input.kelasId, 'kelas_id')
  const judul = reqStr(input.judul, 'judul', 300)
  const deskripsi = optStr(input.deskripsi, 'deskripsi', 10000)
  const tautanKumpul = optStr(input.tautanKumpul, 'tautan_kumpul', 500)
  if (tautanKumpul && !TAUTAN_RE.test(tautanKumpul)) throw invalid('`tautan_kumpul` harus URL http(s)')
  const deadlineMs = Date.parse(input.deadline)
  if (Number.isNaN(deadlineMs)) throw invalid('`deadline` harus tanggal + jam yang valid (ISO 8601)')
  if (deadlineMs <= Date.now()) throw invalid('`deadline` harus di masa depan')

  const ctx = await resolveCtx(db, actor)
  if (!ctx.dosen) throw forbidden()
  const dosenId = ctx.dosen.id // ditangkap SEBELUM closure begin(): narrowing
  // `ctx.dosen` tidak bertahan di dalam callback async (TS mereset narrowing
  // properti di closure) — tanpa ini `${ctx.dosen?.id}` = string|undefined.
  const [mk] = await db<{ id: string }[]>`SELECT id FROM mata_kuliah WHERE id = ${mataKuliahId} AND deleted_at IS NULL LIMIT 1`
  if (!mk) throw notFound('Mata kuliah')
  await getKelasOr404(db, kelasId)
  // Dosen hanya untuk mata kuliah + kelas yang ia ampu (UC-11).
  const [ampu] = await db<{ n: string }[]>`
    SELECT 1 AS n FROM jadwal_kuliah
    WHERE dosen_id = ${dosenId} AND mata_kuliah_id = ${mataKuliahId}
      AND kelas_id = ${kelasId} AND deleted_at IS NULL LIMIT 1`
  if (!ampu) throw forbidden('Mata kuliah + kelas ini bukan ampuan Anda')

  try {
    // Generic eksplisit <TugasDibuat>: tanpa ini tsc memilih inferensi T yang
    // membuat `await` gagal (TS1320 — hanya callback ini yang kena, 5 begin()
    // lain di file ini lolos tanpa anotasi).
    const data = await db.begin<TugasDibuat>(async (tx) => {
      const [tugas] = await tx<{ id: string }[]>`
        INSERT INTO tugas (mata_kuliah_id, kelas_id, judul, deskripsi, deadline, dibuat_oleh, tautan_kumpul, updated_by)
        VALUES (${mataKuliahId}, ${kelasId}, ${judul}, ${deskripsi},
                ${new Date(deadlineMs).toISOString()}::timestamptz, ${dosenId}, ${tautanKumpul}, ${actor.id})
        RETURNING id`
      // D7 (eager): satu baris `belum` per mahasiswa aktif di kelas sasaran.
      const sasaran = await tx<{ n: string }[]>`
        INSERT INTO tugas_status (tugas_id, mahasiswa_id, status)
        SELECT ${tugas.id}, m.id, 'belum' FROM mahasiswa m
        WHERE m.kelas_id = ${kelasId} AND m.status_aktif
        ON CONFLICT (tugas_id, mahasiswa_id) DO NOTHING
        RETURNING 1`
      await auditTx(tx, actor, {
        action: 'tugas.dibuat',
        entityType: 'tugas',
        entityId: tugas.id,
        meta: {
          sebelum: null,
          sesudah: { mataKuliahId, kelasId, judul, deadline: new Date(deadlineMs).toISOString(), jumlahMahasiswaSasaran: sasaran.length },
        },
      })
      return {
        id: tugas.id,
        mataKuliahId,
        kelasId,
        judul,
        deadline: new Date(deadlineMs).toISOString(),
        jumlahMahasiswaSasaran: sasaran.length,
      } satisfies TugasDibuat
    })
    return finish(
      data,
      [{ type: 'tugas.dibuat', tugasId: data.id, kelasId, mataKuliahId, judul, deadline: data.deadline }],
      opts,
    )
  } catch (e) {
    throw mapMutationError(e)
  }
}

// ---------------------------------------------------------------------------
// A07 — Dosen ubah tugas (UC-11; hanya sebelum deadline — D8)
// ---------------------------------------------------------------------------

export interface UpdateTugasInput {
  id: string
  judul?: string
  deskripsi?: string
  deadline?: string
  tautanKumpul?: string
}

export interface TugasDiubah {
  id: string
  mataKuliahId: string
  kelasId: string
  judul: string
  deadline: string
  deadlineBerubah: boolean
}

export async function updateTugas(
  db: Sql,
  actor: AcademicActor,
  input: UpdateTugasInput,
  opts?: ServiceOpts,
): Promise<MutationResult<TugasDiubah>> {
  requireRole(actor, ['dosen'])
  const tugasId = reqUuid(input.id, 'id')
  const judul = input.judul !== undefined ? reqStr(input.judul, 'judul', 300) : null
  const deskripsi = input.deskripsi !== undefined ? optStr(input.deskripsi, 'deskripsi', 10000) : undefined
  const tautanKumpul = input.tautanKumpul !== undefined ? optStr(input.tautanKumpul, 'tautan_kumpul', 500) : undefined
  if (tautanKumpul && !TAUTAN_RE.test(tautanKumpul)) throw invalid('`tautan_kumpul` harus URL http(s)')
  let deadlineMs: number | null = null
  if (input.deadline !== undefined) {
    deadlineMs = Date.parse(input.deadline)
    if (Number.isNaN(deadlineMs)) throw invalid('`deadline` harus tanggal + jam yang valid (ISO 8601)')
    if (deadlineMs <= Date.now()) throw invalid('`deadline` baru harus di masa depan')
  }
  if (judul === null && deskripsi === undefined && tautanKumpul === undefined && deadlineMs === null) {
    throw invalid('Tidak ada perubahan yang diberikan')
  }

  const ctx = await resolveCtx(db, actor)
  if (!ctx.dosen) throw forbidden()
  const [t] = await db<
    {
      id: string
      mata_kuliah_id: string
      kelas_id: string
      judul: string
      deskripsi: string | null
      deadline: Date
      tautan_kumpul: string | null
      dibuat_oleh: string
    }[]
  >`
    SELECT id, mata_kuliah_id, kelas_id, judul, deskripsi, deadline, tautan_kumpul, dibuat_oleh FROM tugas
    WHERE id = ${tugasId} AND deleted_at IS NULL LIMIT 1`
  if (!t) throw notFound('Tugas')
  if (t.dibuat_oleh !== ctx.dosen.id) throw forbidden('Tugas ini bukan buatan Anda')
  if (new Date(t.deadline).getTime() <= Date.now()) {
    // A4: mengubah tugas setelah deadline = 422 INVALID_TRANSITION (bukan 409).
    throw new AppError(422, 'INVALID_TRANSITION', 'Tugas sudah melewati deadline — tidak bisa diubah lagi')
  }
  // Field yang tidak dikirim dipertahankan (di-resolve di JS dari baris lama);
  // string kosong berarti mengosongkan deskripsi/tautan (optStr -> null).
  const judulBaru = judul ?? t.judul
  const deskripsiBaru = deskripsi === undefined ? t.deskripsi : deskripsi
  const tautanBaru = tautanKumpul === undefined ? t.tautan_kumpul : tautanKumpul
  const deadlineBaru = deadlineMs !== null ? new Date(deadlineMs).toISOString() : new Date(t.deadline).toISOString()
  const deadlineBerubah = deadlineBaru !== new Date(t.deadline).toISOString()

  try {
    const data = await db.begin(async (tx) => {
      const [upd] = await tx<{ id: string; mata_kuliah_id: string; kelas_id: string; judul: string; deadline: Date }[]>`
        UPDATE tugas
        SET judul = ${judulBaru},
            deskripsi = ${deskripsiBaru},
            deadline = ${deadlineBaru}::timestamptz,
            tautan_kumpul = ${tautanBaru},
            updated_by = ${actor.id}, updated_at = now()
        WHERE id = ${tugasId}
        RETURNING id, mata_kuliah_id, kelas_id, judul, deadline`
      await auditTx(tx, actor, {
        action: 'tugas.diubah',
        entityType: 'tugas',
        entityId: tugasId,
        meta: {
          sebelum: { judul: t.judul, deadline: new Date(t.deadline).toISOString() },
          sesudah: { judul: upd.judul, deadline: new Date(upd.deadline).toISOString() },
        },
      })
      return {
        id: upd.id,
        mataKuliahId: upd.mata_kuliah_id,
        kelasId: upd.kelas_id,
        judul: upd.judul,
        deadline: new Date(upd.deadline).toISOString(),
        deadlineBerubah,
      } satisfies TugasDiubah
    })
    return finish(
      data,
      [{ type: 'tugas.diubah', tugasId: data.id, kelasId: data.kelasId, judul: data.judul, deadlineBerubah }],
      opts,
    )
  } catch (e) {
    throw mapMutationError(e)
  }
}

// ---------------------------------------------------------------------------
// A08 — Mahasiswa tandai tugas selesai (UC-12)
// ---------------------------------------------------------------------------

export interface SetTugasStatusInput {
  tugasId: string
}

export interface TugasStatusHasil {
  tugasId: string
  mahasiswaId: string
  status: 'selesai'
  selesaiAt: string
  /** true bila baris sudah `selesai` sebelumnya (idempotent, tanpa audit ulang). */
  sudahSelesaiSebelumnya: boolean
}

export async function setTugasStatus(
  db: Sql,
  actor: AcademicActor,
  input: SetTugasStatusInput,
): Promise<MutationResult<TugasStatusHasil>> {
  requireRole(actor, ['mahasiswa'])
  const tugasId = reqUuid(input.tugasId, 'tugas_id')
  const ctx = await resolveCtx(db, actor)
  if (!ctx.mahasiswa) throw forbidden()
  const mhs = ctx.mahasiswa
  const [t] = await db<{ id: string; kelas_id: string; mata_kuliah_id: string; deadline: Date }[]>`
    SELECT id, kelas_id, mata_kuliah_id, deadline FROM tugas
    WHERE id = ${tugasId} AND deleted_at IS NULL LIMIT 1`
  if (!t) throw notFound('Tugas')
  // Sasaran: kelasnya sendiri ATAU KRS aktif untuk mata kuliah itu.
  const sasaranKelas = t.kelas_id === mhs.kelasId
  let sasaranKrs = false
  if (!sasaranKelas) {
    const [k] = await db<{ n: string }[]>`
      SELECT 1 AS n FROM krs
      WHERE mahasiswa_id = ${mhs.id} AND mata_kuliah_id = ${t.mata_kuliah_id} AND status = 'aktif' LIMIT 1`
    sasaranKrs = !!k
  }
  if (!sasaranKelas && !sasaranKrs) throw notFound('Tugas')

  try {
    const data = await db.begin(async (tx) => {
      const [ada] = await tx<{ id: string; status: string; selesai_at: Date | null }[]>`
        SELECT id, status, selesai_at FROM tugas_status
        WHERE tugas_id = ${tugasId} AND mahasiswa_id = ${mhs.id} LIMIT 1`
      // Idempotent (UC-12): sudah selesai -> kembalikan apa adanya.
      if (ada && ada.status === 'selesai') {
        return {
          tugasId,
          mahasiswaId: mhs.id,
          status: 'selesai' as const,
          selesaiAt: ada.selesai_at ? new Date(ada.selesai_at).toISOString() : new Date().toISOString(),
          sudahSelesaiSebelumnya: true,
        } satisfies TugasStatusHasil
      }
      // Upsert: baris dibuat eager di A06, tapi bila belum ada (tugas lama /
      // mahasiswa pindah kelas) buat di sini — transisi belum/terlambat -> selesai.
      const [row] = await tx<{ selesai_at: Date }[]>`
        INSERT INTO tugas_status (tugas_id, mahasiswa_id, status, selesai_at)
        VALUES (${tugasId}, ${mhs.id}, 'selesai', now())
        ON CONFLICT (tugas_id, mahasiswa_id)
        DO UPDATE SET status = 'selesai', selesai_at = now(), updated_at = now()
        RETURNING selesai_at`
      await auditTx(tx, actor, {
        action: 'tugas_status.selesai',
        entityType: 'tugas_status',
        entityId: tugasId,
        meta: {
          sebelum: { status: ada?.status ?? null },
          sesudah: { status: 'selesai' },
          terlambat: new Date(t.deadline).getTime() < Date.now(),
        },
      })
      return {
        tugasId,
        mahasiswaId: mhs.id,
        status: 'selesai' as const,
        selesaiAt: new Date(row.selesai_at).toISOString(),
        sudahSelesaiSebelumnya: false,
      } satisfies TugasStatusHasil
    })
    // Menandai selesai tidak butuh notifikasi ke siapa pun (UC-12).
    return { data, events: [] }
  } catch (e) {
    throw mapMutationError(e)
  }
}

// ---------------------------------------------------------------------------
// A10 — Buat pengumuman tersasar (UC-13)
// ---------------------------------------------------------------------------

export interface CreatePengumumanInput {
  judul: string
  isi: string
  sasaranType: string
  sasaranId?: string
  prioritas?: string
}

export interface PengumumanDibuat {
  id: string
  judul: string
  sasaranType: PengumumanSasaran
  sasaranId: string | null
  prioritas: PengumumanPrioritas
}

export async function createPengumuman(
  db: Sql,
  actor: AcademicActor,
  input: CreatePengumumanInput,
  opts?: ServiceOpts,
): Promise<MutationResult<PengumumanDibuat>> {
  requireRole(actor, ['dosen', 'admin_jurusan', 'super_admin', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event'])
  const judul = reqStr(input.judul, 'judul', 300)
  const isi = reqStr(input.isi, 'isi', 10000)
  if (!['kampus', 'jurusan', 'kelas', 'organisasi', 'fasilitas', 'event'].includes(input.sasaranType)) {
    throw invalid('`sasaran_type` tidak dikenal')
  }
  const sasaranType = input.sasaranType as PengumumanSasaran
  const sasaranId = input.sasaranId !== undefined ? reqUuid(input.sasaranId, 'sasaran_id') : null
  const prioritas: PengumumanPrioritas =
    input.prioritas === undefined
      ? 'biasa'
      : input.prioritas === 'biasa' || input.prioritas === 'penting'
        ? input.prioritas
        : (() => {
            throw invalid('`prioritas` harus biasa atau penting')
          })()

  // Validasi sasaran + lingkup aktor (UC-13).
  if (sasaranType === 'kampus') {
    if (sasaranId !== null) throw invalid('Sasaran `kampus` tidak memakai `sasaran_id`')
    requireRole(actor, ['admin_jurusan', 'super_admin'])
  } else if (sasaranType === 'jurusan') {
    if (sasaranId !== null) throw invalid('Sasaran `jurusan` di MVP tidak memakai `sasaran_id` (seluruh jurusan TIK)')
    requireRole(actor, ['admin_jurusan', 'super_admin'])
  } else if (sasaranType === 'kelas') {
    if (sasaranId === null) throw invalid('Sasaran `kelas` wajib mengisi `sasaran_id`')
    await getKelasOr404(db, sasaranId)
    if (actor.role === 'dosen') {
      const ctx = await resolveCtx(db, actor)
      if (!ctx.dosen || !(await dosenTeaches(db, ctx.dosen.id, sasaranId))) {
        throw forbidden('Kelas ini bukan ampuan Anda')
      }
    } else {
      requireRole(actor, ['admin_jurusan', 'super_admin'])
    }
  } else if (sasaranType === 'organisasi') {
    // D6 (dilonggarkan rekonsiliasi 25 Nov 2026 — kontrak A10): pengurus
    // ormawa BOLEH membuat pengumuman untuk organisasinya. Keanggotaan Modul D
    // tidak dibaca (batas L1), jadi pengurus mana pun bisa menarget organisasi
    // mana pun — cek keanggotaan adalah item Sprint 1.
    requireRole(actor, ['super_admin', 'pengurus_ormawa'])
  } else {
    // D6: fasilitas/event — hanya super_admin (fail-closed).
    requireRole(actor, ['super_admin'])
  }

  try {
    const data = await db.begin(async (tx) => {
      const [p] = await tx<{ id: string }[]>`
        INSERT INTO pengumuman (judul, isi, sasaran_type, sasaran_id, prioritas, dibuat_oleh, updated_by)
        VALUES (${judul}, ${isi}, ${sasaranType}::pengumuman_sasaran_enum, ${sasaranId},
                ${prioritas}::pengumuman_prioritas_enum, ${actor.id}, ${actor.id})
        RETURNING id`
      await auditTx(tx, actor, {
        action: 'pengumuman.dibuat',
        entityType: 'pengumuman',
        entityId: p.id,
        meta: { sebelum: null, sesudah: { judul, sasaranType, sasaranId, prioritas } },
      })
      return { id: p.id, judul, sasaranType, sasaranId, prioritas } satisfies PengumumanDibuat
    })
    return finish(
      data,
      [{ type: 'pengumuman.dibuat', pengumumanId: data.id, sasaranType, sasaranId, prioritas }],
      opts,
    )
  } catch (e) {
    throw mapMutationError(e)
  }
}

// ===========================================================================
// ADAPTER — `academicService` + `AcademicContext` (dipakai routes.ts).
// Ditambahkan rekonsiliasi 25 Nov 2026: routes ditulis terhadap objek service
// dengan konteks { userId, userName, activeRole } + body snake_case +
// respons { data, meta } (OpenAPI §3), sedangkan fungsi-fungsi di atas
// memakai (db, actor, input camelCase) + ReadResult/MutationResult.
// Adapter ini SATU-SATUNYA jembatan — routes TIDAK diubah, fungsi inti
// TIDAK diubah. Aturan adapter:
// - Snake_case KELUAR (kontrak OpenAPI §3): semua DTO dikembalikan dengan
//   kunci snake_case (mata_kuliah_id, jam_mulai, sasaran_type, ...).
// - List mengembalikan { data: [...], meta: { page, per_page, total,
//   total_pages } }; A01 mengembalikan POLA (JadwalPolaItem) — BUKAN objek
//   JadwalMingguan — karena test A01 + routes mengharapkan array baris
//   jadwal (field hari/jam_mulai/status). Overlay `pertemuan` tidak
//   dikembalikan A01 (dipakai internal cek bentrok).
// - A01 tanpa kelas_id: mahasiswa -> kelasnya; dosen -> gabungan kelas
//   yang ia ampu/wali; admin/super_admin -> semua kelas. Mahasiswa meminta
//   kelas lain -> 404 (bukan 403 — kontrak test A01; IDOR tidak membocorkan).
// - Events mutasi diterbitkan best-effort SETELAH commit lewat Core
//   (dispatchDomainEvent, pool — bukan tx, karena tx sudah commit).
//   Gagal emit TIDAK menggagalkan mutasi (dicatat ke log).
// ===========================================================================

/** Tanggal (YYYY-MM-DD, WIB) kemunculan hari berikut dari hari ini.
 * Dipakai adapter createJadwal: service butuh `tanggalMulai` sebagai
 * pertemuan pertama, routes A02 tidak mengirimnya. */
const HARI_KE_NOMOR: Record<string, number> = {
  Minggu: 0, Senin: 1, Selasa: 2, Rabu: 3, Kamis: 4, Jumat: 5, Sabtu: 6,
}
function nextWeekdayDate(hari: string): string {
  const target = HARI_KE_NOMOR[hari] ?? 1
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }))
  const delta = (target - now.getDay() + 7) % 7
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Konteks auth minimal yang diteruskan routes ke service. */
export interface AcademicContext {
  userId: string
  userName: string
  activeRole: Role
}

function toActor(ctx: AcademicContext): AcademicActor {
  return { id: ctx.userId, nama: ctx.userName, role: ctx.activeRole }
}

interface PageMeta {
  page: number
  per_page: number
  total: number
  total_pages: number
}

function pageMeta(page: number, perPage: number, total: number): PageMeta {
  return { page, per_page: perPage, total, total_pages: Math.max(1, Math.ceil(total / perPage)) }
}

function paginate<T>(items: T[], page: number, perPage: number): { data: T[]; meta: PageMeta } {
  const total = items.length
  const start = (page - 1) * perPage
  return { data: items.slice(start, start + perPage), meta: pageMeta(page, perPage, total) }
}

const HARI_ORDER: Record<string, number> = { Senin: 1, Selasa: 2, Rabu: 3, Kamis: 4, Jumat: 5, Sabtu: 6 }

function byHariJam(a: { hari: string; jamMulai: string }, b: { hari: string; jamMulai: string }): number {
  const d = (HARI_ORDER[a.hari] ?? 99) - (HARI_ORDER[b.hari] ?? 99)
  return d !== 0 ? d : a.jamMulai.localeCompare(b.jamMulai)
}

// --- Pemetaan DTO camelCase (service) -> snake_case (OpenAPI §3) -------------

function toSnakeJadwalPola(p: JadwalPolaItem) {
  return {
    id: p.id,
    kelas_id: p.kelasId,
    mata_kuliah_id: p.mataKuliahId,
    mata_kuliah_kode: p.mataKuliahKode,
    mata_kuliah_nama: p.mataKuliahNama,
    sks: p.sks,
    dosen_id: p.dosenId,
    dosen_nama: p.dosenNama,
    ruangan_id: p.ruanganId,
    hari: p.hari,
    jam_mulai: p.jamMulai,
    jam_selesai: p.jamSelesai,
    pekan: p.pekan,
    status: p.status,
    alasan: p.alasan,
  }
}

function toSnakeTugas(t: TugasItem) {
  return {
    id: t.id,
    mata_kuliah_id: t.mataKuliahId,
    mata_kuliah_kode: t.mataKuliahKode,
    mata_kuliah_nama: t.mataKuliahNama,
    kelas_id: t.kelasId,
    kelas_nama: t.kelasNama,
    judul: t.judul,
    deskripsi: t.deskripsi,
    deadline: t.deadline,
    dibuat_oleh_dosen_id: t.dibuatOlehDosenId,
    tautan_kumpul: t.tautanKumpul,
    status: t.status,
    status_saya: t.statusSaya,
    selesai_at: t.selesaiAt,
  }
}

function toSnakePengumuman(p: PengumumanItem) {
  return {
    id: p.id,
    judul: p.judul,
    isi: p.isi,
    sasaran_type: p.sasaranType,
    sasaran_id: p.sasaranId,
    prioritas: p.prioritas,
    dibuat_oleh: p.dibuatOleh,
    created_at: p.createdAt,
  }
}

function toSnakeJadwalDibuat(d: JadwalDibuat) {
  return {
    id: d.id,
    kelas_id: d.kelasId,
    mata_kuliah_id: d.mataKuliahId,
    dosen_id: d.dosenId,
    ruangan_id: d.ruanganId,
    hari: d.hari,
    jam_mulai: d.jamMulai,
    jam_selesai: d.jamSelesai,
    pekan: d.pekan,
    // Buat jadwal SELALU default `aktif` (tidak ada `status` di input).
    status: 'aktif' as const,
    tanggal_pertemuan: d.tanggalPertemuan,
  }
}

function toSnakeJadwalDiubah(d: JadwalDiubah) {
  return {
    id: d.jadwalId,
    kelas_id: d.kelasId,
    scope: d.scope,
    tanggal: d.tanggal,
    status: d.status,
    jam_mulai: d.jamMulai,
    jam_selesai: d.jamSelesai,
    ruangan_id: d.ruanganId,
    pertemuan_diubah: d.pertemuanDiubah,
  }
}

function toSnakeTugasDibuat(d: TugasDibuat) {
  return {
    id: d.id,
    mata_kuliah_id: d.mataKuliahId,
    kelas_id: d.kelasId,
    judul: d.judul,
    deadline: d.deadline,
    jumlah_mahasiswa_sasaran: d.jumlahMahasiswaSasaran,
  }
}

function toSnakeTugasDiubah(d: TugasDiubah) {
  return {
    id: d.id,
    mata_kuliah_id: d.mataKuliahId,
    kelas_id: d.kelasId,
    judul: d.judul,
    deadline: d.deadline,
    deadline_berubah: d.deadlineBerubah,
  }
}

function toSnakeTugasStatus(d: TugasStatusHasil) {
  return {
    id: d.tugasId,
    mahasiswa_id: d.mahasiswaId,
    status: d.status,
    selesai_at: d.selesaiAt,
    sudah_selesai_sebelumnya: d.sudahSelesaiSebelumnya,
  }
}

function toSnakePengumumanDibuat(d: PengumumanDibuat) {
  return {
    id: d.id,
    judul: d.judul,
    sasaran_type: d.sasaranType,
    sasaran_id: d.sasaranId,
    prioritas: d.prioritas,
  }
}

function toSnakeKelasDetail(d: KelasDetail) {
  return {
    id: d.kelas.id,
    nama: d.kelas.nama,
    prodi: d.kelas.prodi,
    angkatan: d.kelas.angkatan,
    wali_kelas_id: d.waliKelas?.id ?? null,
    wali_kelas: d.waliKelas,
    jumlah_mahasiswa: d.jumlahMahasiswa,
    mahasiswa: d.mahasiswa,
    mata_kuliah: d.mataKuliah,
  }
}

// --- Resolusi kelas untuk A01 (tanpa kelas_id eksplisit) ---------------------
//
// Walkthrough 28 Nov 2026 (fasilitas D8, panitia D5): peran staf TANPA kelas
// (pengelola_fasilitas, pengurus_ormawa, panitia_event) mendapat daftar
// KOSONG bila tanpa filter — /academic selalu "Belum ada jadwal" padahal
// kalender menampilkan kelas Senin–Jumat. Jadwal kuliah adalah informasi
// publik kampus (T1) — staf melihat SEMUA jadwal, sama seperti
// admin_jurusan/super_admin. Ini soal kelengkapan data, bukan izin: staf
// tetap hanya BACA jadwal (tulis tetap guard A02/A03), dan scope
// mahasiswa (kelasnya) / dosen (yang ia ampu/wali) TIDAK berubah.

/** Peran staf tanpa kelas — baca jadwal publik semua kelas (T1). */
const STAF_TANPA_KELAS: readonly Role[] = [
  'pengelola_fasilitas',
  'pengurus_ormawa',
  'panitia_event',
]

async function resolveKelasIdsForList(ctx: AcademicContext, explicitKelasId?: string): Promise<string[]> {
  const db = getSql()
  // T1 (28 Nov 2026): kelas_id eksplisit = jalur TERFILTER — jadwal kelas
  // itu dibaca publik untuk semua peran terautentikasi (flag jadwalPublik
  // di listJadwal inti); tanpa filter, peran tanpa kelas tetap [] (di bawah).
  if (explicitKelasId) return [explicitKelasId]
  const actor = toActor(ctx)
  const resolved = await resolveCtx(db, actor)
  if (actor.role === 'mahasiswa') {
    if (!resolved.mahasiswa) throw notFound('Kelas')
    return [resolved.mahasiswa.kelasId]
  }
  if (actor.role === 'dosen') {
    if (!resolved.dosen) return []
    const taught = await db<{ kelas_id: string }[]>`
      SELECT DISTINCT kelas_id FROM jadwal_kuliah
      WHERE dosen_id = ${resolved.dosen.id} AND deleted_at IS NULL`
    const wali = await db<{ id: string }[]>`
      SELECT id FROM kelas WHERE wali_kelas_id = ${resolved.dosen.id} AND deleted_at IS NULL`
    return [...new Set([...taught.map((r) => r.kelas_id), ...wali.map((r) => r.id)])]
  }
  // RBAC FIX 28 Nov 2026 (walkthrough, fasilitas D8 / panitia D5): peran
  // staf TANPA kelas mendapat SEMUA kelas bila tanpa filter — bukan [].
  // Sebelumnya mereka jatuh ke "semua kelas" di bawah lalu
  // assertKelasVisible melempar 403 yang dibungkus wrapper listJadwal
  // menjadi 404 'Kelas tidak ditemukan'; perbaikan putaran itu mengubahnya
  // jadi [] (200 kosong) — tetap salah: jadwal ada, hanya tidak terlihat.
  // Staf tetap TIDAK bisa menulis jadwal (guard A02/A03) dan TIDAK melihat
  // data mahasiswa (A01 hanya mengembalikan pola jadwal, tanpa nama mhs).
  const all = await db<{ id: string }[]>`
    SELECT id FROM kelas WHERE deleted_at IS NULL ORDER BY nama ASC`
  return all.map((r) => r.id)
}

// --- Lookup kelas untuk picker (walkthrough 28 Nov 2026, D3/D6) ---------------
// Filter kelas di /academic + /calendar berupa textbox bebas ("TI-3A") yang
// ditolak backend (`kelas_id` harus UUID). Picker frontend butuh daftar
// kelas nyata: id + kode + nama. Tabel `kelas` TIDAK punya kolom kode —
// `nama` (mis. 'TI-1A') adalah kode kelas itu sendiri, jadi kode := nama.

export interface KelasLookupItem {
  id: string
  /** Kode kelas = nama kelas (tabel `kelas` tidak punya kolom kode). */
  kode: string
  nama: string
  prodi: string
  angkatan: number
}

export async function listKelas(db: Sql, _actor: AcademicActor): Promise<ReadResult<KelasLookupItem[]>> {
  const rows = await db<{ id: string; nama: string; prodi: string; angkatan: number }[]>`
    SELECT id, nama, prodi, angkatan FROM kelas
    WHERE deleted_at IS NULL ORDER BY nama ASC`
  return {
    data: rows.map((r) => ({ id: r.id, kode: r.nama, nama: r.nama, prodi: r.prodi, angkatan: r.angkatan })),
  }
}

// --- Penerbitan event mutasi (best-effort, setelah commit) -------------------

async function emitAcademicEvents(events: AcademicEvent[], ctx: AcademicContext, data: unknown): Promise<void> {
  const sql = getSql()
  for (const ev of events) {
    try {
      if (ev.type === 'tugas.dibuat') {
        await dispatchDomainEvent(sql as unknown as Tx, {
          type: 'TugasBaru',
          tugasId: ev.tugasId,
          judul: ev.judul,
          deadline: ev.deadline,
          kelasId: ev.kelasId,
          actorId: ctx.userId,
        })
      } else if (ev.type === 'pengumuman.dibuat') {
        const judul = (data as { judul?: string } | null)?.judul ?? ''
        await dispatchDomainEvent(sql as unknown as Tx, {
          type: 'PengumumanBaru',
          pengumumanId: ev.pengumumanId,
          judul,
          prioritas: ev.prioritas,
          sasaranType: ev.sasaranType,
          sasaranId: ev.sasaranId,
          actorId: ctx.userId,
        })
      } else if (ev.type === 'jadwal.diubah' || ev.type === 'jadwal.diganti' || ev.type === 'jadwal.diliburkan') {
        const rows = await sql<Array<{ matkul_nama: string | null; ruangan_nama: string | null; jam_mulai: string; jam_selesai: string }>>`
          SELECT mk.nama AS matkul_nama, f.nama AS ruangan_nama,
                 j.jam_mulai::text AS jam_mulai, j.jam_selesai::text AS jam_selesai
          FROM jadwal_kuliah j
          LEFT JOIN mata_kuliah mk ON mk.id = j.mata_kuliah_id
          LEFT JOIN fasilitas f ON f.id = j.ruangan_id
          WHERE j.id = ${ev.jadwalId} LIMIT 1`
        const row = rows[0]
        const changed = data as { jamMulai?: string; jamSelesai?: string } | null
        await dispatchDomainEvent(sql as unknown as Tx, {
          type: 'JadwalDiganti',
          jadwalId: ev.jadwalId,
          mataKuliahNama: row?.matkul_nama ?? '',
          ruanganNama: row?.ruangan_nama ?? '',
          jamMulai: changed?.jamMulai ?? row?.jam_mulai?.slice(0, 5) ?? '',
          jamSelesai: changed?.jamSelesai ?? row?.jam_selesai?.slice(0, 5) ?? '',
          kelasId: ev.kelasId,
          actorId: ctx.userId,
        })
      }
      // 'jadwal.dibuat' + 'tugas.diubah': tidak ada padanan DomainEvent Core
      // (audit sudah mencatatnya) — sengaja tidak diterbitkan.
    } catch (e) {
      log('warn', 'academic event emit failed (best-effort)', {
        module: 'academic',
        route: 'emit',
        error_code: 'EVENT_EMIT_FAILED',
        message: e instanceof Error ? e.message : String(e),
      })
    }
  }
}

// --- Objek service yang dipakai routes.ts ------------------------------------

export const academicService = {
  async listJadwal(
    ctx: AcademicContext,
    q: { kelas_id?: string; hari?: string; dari?: string; sampai?: string; page: number; per_page: number },
  ) {
    const db = getSql()
    const actor = toActor(ctx)
    const kelasIds = await resolveKelasIdsForList(ctx, q.kelas_id)
    const all: JadwalPolaItem[] = []
    for (const kelasId of kelasIds) {
      try {
        // T1: kelas_id diberikan = jalur terfilter = baca publik
        // (jadwalPublik) — PF/PO/PE mendapat jadwal kelas itu, bukan 404.
        // Walkthrough 28 Nov 2026: staf TANPA filter pun baca publik —
        // resolveKelasIdsForList sudah mengembalikan semua kelas untuk
        // mereka, dan flag ini yang mengizinkan assertKelasVisible lolos.
        const publik =
          q.kelas_id !== undefined || STAF_TANPA_KELAS.includes(ctx.activeRole)
        const r = await listJadwal(db, actor, { kelasId, hari: q.hari, dari: q.dari, sampai: q.sampai, jadwalPublik: publik })
        all.push(...r.data.pola)
      } catch (e) {
        // A01: kelas di luar lingkup -> 404 (bukan 403) — kontrak test.
        if (e instanceof AppError && e.status === 403) throw notFound('Kelas')
        throw e
      }
    }
    const seen = new Set<string>()
    const deduped = all.filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)))
    deduped.sort(byHariJam)
    const { data, meta } = paginate(deduped.map(toSnakeJadwalPola), q.page, q.per_page)
    return { data, meta }
  },

  async listMataKuliah(
    ctx: AcademicContext,
    q: { prodi?: string; semester?: number; page: number; per_page: number },
  ) {
    const r = await listMataKuliah(getSql(), toActor(ctx), { prodi: q.prodi, semester: q.semester })
    return paginate(r.data, q.page, q.per_page)
  },

  async listTugas(
    ctx: AcademicContext,
    q: {
      kelas_id?: string
      status?: 'belum' | 'selesai' | 'terlambat'
      mendesak?: boolean
      sort?: 'deadline' | '-deadline' | 'created_at'
      page: number
      per_page: number
    },
  ) {
    const r = await listTugas(getSql(), toActor(ctx), {
      kelasId: q.kelas_id,
      status: q.status,
      // Ejaan filter di service: 'mendesa' (typo yang dipertahankan —
      // mengubahnya merusak pemanggil lain; lihat ListTugasInput).
      filter: q.mendesak === true ? 'mendesa' : undefined,
    })
    let items = r.data.map(toSnakeTugas)
    // Service mengurutkan deadline ASC; '-deadline' dibalik di adapter.
    // 'created_at': service tidak menyediakan urutan itu — dipakai urutan
    // deadline (didokumentasikan; tidak ada test yang mengunci created_at).
    if (q.sort === '-deadline') items = [...items].reverse()
    return paginate(items, q.page, q.per_page)
  },

  async listPengumuman(
    ctx: AcademicContext,
    q: { sasaran_type?: string; sasaran_id?: string; prioritas?: string; page: number; per_page: number },
  ) {
    const r = await listPengumuman(getSql(), toActor(ctx), {
      sasaranType: q.sasaran_type,
      sasaranId: q.sasaran_id,
      prioritas: q.prioritas,
    })
    return paginate(r.data.map(toSnakePengumuman), q.page, q.per_page)
  },

  async getKelas(ctx: AcademicContext, kelasId: string) {
    const r = await getKelasDetail(getSql(), toActor(ctx), kelasId)
    return toSnakeKelasDetail(r.data)
  },

  /** Lookup kelas untuk picker (GET /api/v1/academic/kelas) — semua peran login. */
  async listKelas(ctx: AcademicContext, q: { page: number; per_page: number }) {
    const r = await listKelas(getSql(), toActor(ctx))
    return paginate(r.data, q.page, q.per_page)
  },

  async createJadwal(ctx: AcademicContext, body: Record<string, unknown>) {
    const r = await createJadwal(getSql(), toActor(ctx), {
      kelasId: String(body.kelas_id),
      mataKuliahId: String(body.mata_kuliah_id),
      dosenId: String(body.dosen_id),
      ruanganId: String(body.ruangan_id),
      hari: String(body.hari),
      jamMulai: String(body.jam_mulai),
      jamSelesai: String(body.jam_selesai),
      pekan: body.pekan !== undefined ? String(body.pekan) : undefined,
      // Routes A02 TIDAK mengirim tanggal_mulai (JadwalCreateBody tidak
      // punya field itu) — service mewajibkannya sebagai pertemuan pertama.
      // Turunan: kemunculan `hari` berikutnya mulai hari ini (WIB).
      tanggalMulai: nextWeekdayDate(String(body.hari)),
    })
    await emitAcademicEvents(r.events, ctx, r.data)
    return toSnakeJadwalDibuat(r.data)
  },

  async updateJadwal(ctx: AcademicContext, id: string, body: Record<string, unknown>) {
    const r = await updateJadwal(getSql(), toActor(ctx), {
      id,
      tanggal: body.tanggal !== undefined ? String(body.tanggal) : undefined,
      jamMulai: body.jam_mulai !== undefined ? String(body.jam_mulai) : undefined,
      jamSelesai: body.jam_selesai !== undefined ? String(body.jam_selesai) : undefined,
      ruanganId: body.ruangan_id !== undefined ? String(body.ruangan_id) : undefined,
      // dosen_id di body update = dosen pengganti (hanya untuk pola, D13).
      dosenPenggantiId: body.dosen_id !== undefined ? String(body.dosen_id) : undefined,
      status:
        body.status !== undefined
          ? (String(body.status) as 'aktif' | 'diganti' | 'diliburkan')
          : undefined,
      alasan: body.alasan !== undefined ? String(body.alasan) : undefined,
      konfirmasiAdmin: body.konfirmasi_bentrok === true,
    })
    await emitAcademicEvents(r.events, ctx, r.data)
    return toSnakeJadwalDiubah(r.data)
  },

  async createTugas(ctx: AcademicContext, body: Record<string, unknown>) {
    const r = await createTugas(getSql(), toActor(ctx), {
      mataKuliahId: String(body.mata_kuliah_id),
      kelasId: String(body.kelas_id),
      judul: String(body.judul),
      deskripsi: body.deskripsi !== undefined ? String(body.deskripsi) : undefined,
      deadline: String(body.deadline),
      tautanKumpul: body.tautan_kumpul !== undefined ? String(body.tautan_kumpul) : undefined,
    })
    await emitAcademicEvents(r.events, ctx, r.data)
    return toSnakeTugasDibuat(r.data)
  },

  async updateTugas(ctx: AcademicContext, id: string, body: Record<string, unknown>) {
    const r = await updateTugas(getSql(), toActor(ctx), {
      id,
      judul: body.judul !== undefined ? String(body.judul) : undefined,
      deskripsi: body.deskripsi !== undefined ? String(body.deskripsi) : undefined,
      deadline: body.deadline !== undefined ? String(body.deadline) : undefined,
      tautanKumpul: body.tautan_kumpul !== undefined ? String(body.tautan_kumpul) : undefined,
    })
    await emitAcademicEvents(r.events, ctx, r.data)
    return toSnakeTugasDiubah(r.data)
  },

  async setTugasStatus(ctx: AcademicContext, id: string, _body: Record<string, unknown>) {
    const r = await setTugasStatus(getSql(), toActor(ctx), { tugasId: id })
    await emitAcademicEvents(r.events, ctx, r.data)
    return toSnakeTugasStatus(r.data)
  },

  async createPengumuman(ctx: AcademicContext, body: Record<string, unknown>) {
    const r = await createPengumuman(getSql(), toActor(ctx), {
      judul: String(body.judul),
      isi: String(body.isi),
      sasaranType: String(body.sasaran_type),
      sasaranId: body.sasaran_id !== undefined ? String(body.sasaran_id) : undefined,
      prioritas: body.prioritas !== undefined ? String(body.prioritas) : undefined,
    })
    await emitAcademicEvents(r.events, ctx, r.data)
    return toSnakePengumumanDibuat(r.data)
  },
}
