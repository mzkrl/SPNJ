// SuperPNJ — Modul B Fasilitas — service.ts (B01–B12, UC-15–UC-21).
// Implementasi kontrak `FacilityService` di ./routes.ts (mirror OpenAPI §3).
// Satu-satunya penulis tabel `peminjaman` / `jadwal_maintenance` dari Modul B;
// `room_reservations` ditulis di sini (INSERT peminjaman + reservasi dalam
// SATU transaksi — penentu bentrok adalah SATU EXCLUDE constraint, D-5).
//
// ATURAN YANG DITEGAKKAN FILE INI (fondasi §1.3.1/§1.3.3/§1.3.5, panduan §3.2):
// - Cek bentrok DUA LAPIS: pre-check service (pesan ramah + alternatives[])
//   + EXCLUDE USING gist di `room_reservations` (penentu; 23P01 -> 409).
//   Self-conflict tidak ada di sini (satu INSERT per pengajuan, bukan geser).
// - Transisi peminjaman TERTUTUP (fondasi §1.3.5): menunggu -> disetujui /
//   ditolak -> dipakai -> selesai; menunggu/disetujui -> batal. Selain itu
//   422 INVALID_TRANSITION. Setiap transisi menulis audit_log + notifikasi
//   DALAM transaksi yang sama (P0-05): status + audit + notifikasi
//   commit/rollback BERSAMA. Tanpa `sql.begin()` audit.write menolak (L4).
// - `disetujui` MENGULANG cek bentrok di dalam transaksi yang sama (row lock
//   FOR UPDATE + re-check): bentrok -> 409 dan status TETAP `menunggu`.
// - Scope peran (service, lapis kedua setelah guard routes; panduan §3.2
//   keputusan 2): mahasiswa / pengurus ormawa / panitia_event HANYA
//   miliknya (peminjam_id dipaksa ke mahasiswa pemanggil; get/cancel di
//   luar miliknya -> null -> 404, bukan 403 — IDOR tidak membocorkan
//   keberadaan baris). Dosen / pengelola / admin jurusan / super_admin
//   melihat semua — ASUMSI: skema TIDAK PUNYA tabel pemetaan
//   pengelola<->fasilitas maupun fasilitas<->jurusan, jadi "fasilitas
//   kelolaannya" / "jurusannya" tidak bisa dipersempit dari data; bila tabel
//   penugasan ditambahkan, persempit scopeWhere di sini (satu tempat).
//   (RBAC FIX 28 Nov 2026: ormawa/panitia ditambahkan ke scope "miliknya",
//   dosen ke "melihat semua" — matriks §3 `reservation.read` = semua peran.)
// - Idempotency-Key (B05): klaim di TABEL `idempotency_keys` (scope
//   `peminjaman`, resource `create`) — klaim INSERT ... ON CONFLICT DO
//   NOTHING berjalan DI DALAM transaksi yang sama dengan INSERT peminjaman
//   (pola C102, putaran 9 MEDIUM-1). Pola lama (Map in-memory per proses +
//   idemPut SETELAH commit) membiarkan dua request paralel dengan key sama
//   TAPI fasilitas/tanggal berbeda sama-sama INSERT sukses — EXCLUDE
//   `room_reservations` tidak menangkap karena slot berbeda — dan restart
//   backend menghapus store. Kini hanya SATU pemenang yang bisa INSERT;
//   yang kalah mem-poll hasil pemenang lalu me-replay 201 + id pertama;
//   bila poll habis, klaim ulang (maks. 3 percobaan).
// - Waktu: semua jam dalam WIB (Asia/Jakarta). `room_reservations` memakai
//   TIMESTAMPTZ `${tanggal}T${jam}:00+07:00`; label jam diformat lewat
//   Intl.DateTimeFormat Asia/Jakarta (bukan toISOString/UTC).
// - `alternatives[]` menumpang di `details` AppError (pola academic/service.ts
//   `throwRoomConflict`) DAN sebagai properti top-level pada instance error
//   (onError app.ts meneruskannya ke `error.alternatives`). Jadi: err.details
//   = { conflictWith, alternatives } dan err.alternatives = alternatives.
// - B09 rusak: `kondisi_kembali` mengandung kata rusak/pecah/hilang/cacat
//   -> fasilitas jadi `maintenance` + satu baris `jadwal_maintenance`
//   otomatis (tanggal + jam peminjaman, alasan = kondisi) + notifikasi ke
//   pengelola (panduan §3.2 keputusan 3). Fasilitas rusak TIDAK PERNAH
//   tetap `tersedia`.
// - B11 maintenance: bentrok dengan reservasi aktif APA PUN (kuliah /
//   peminjaman / event) -> 409 KERAS, jangan menimpa diam-diam; maintenance
//   tidak masuk `room_reservations` (tabel sendiri), tapi dibaca B03 sebagai
//   pemblokir kalender + dihitung di findAlternatives. createMaintenance
//   menulis audit MAINTENANCE_CREATED dalam tx yang sama (putaran 9,
//   LOW-2) — jadwal maintenance adalah slot waktu (bukan perubahan status
//   fasilitas: status fasilitas TIDAK diubah B11; yang mengubah status ke
//   `maintenance` adalah B09 saat fasilitas rusak — tercakup audit
//   ROOM_RETURNED dengan meta rusak).
//
// KETERGANTUNGAN: getSql (pool, maks 5) + sql.begin untuk transaksi;
// write (core/audit.ts, kolom kanonik aktor_id/aksi/…) + dispatchDomainEvent
// (core/notifications.ts). TIDAK ADA akses tabel lintas modul langsung
// selain baca JOIN untuk label (mata_kuliah/kelas/event — baca saja, L1–L6).

import { getSql } from '../../core/db'
import { write as writeAudit, type AuditTx } from '../../core/audit'
import {
  idempotencyClaimTx,
  idempotencyFillTx,
  idempotencyGet,
} from '../../core/idempotency'
import { dispatchDomainEvent, type Tx } from '../../core/notifications'
import { AppError, mapPgError, notFound } from '../../errors'
import type {
  AvailabilityDTO,
  AvailabilitySlot,
  FacilityService,
  FasilitasDTO,
  FasilitasJenis,
  FasilitasStatus,
  MaintenanceDTO,
  PeminjamanDTO,
  PeminjamanStatus,
  RiwayatPeminjamanEntry,
  ServiceAuth,
} from './routes'

// ---------------------------------------------------------------------------
// Konstanta + util waktu (WIB)
// ---------------------------------------------------------------------------

/** Jam operasional kampus untuk ketersediaan/alternatives (routes GAP 5). */
const JAM_MULAI_MIN = 7 * 60 // 07:00
const JAM_SELESAI_MIN = 21 * 60 // 21:00

const jamFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function fmtJam(d: Date | string): string {
  return jamFmt.format(new Date(d))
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

/** Gabung tanggal + jam menjadi timestamptz WIB, mis. 2027-05-17T10:00:00+07:00.
 * Jam DINORMALISASI ke HH:MM dulu: kolom TIME Postgres mengembalikan
 * 'HH:MM:SS' sedangkan input route 'HH:MM' — tanpa normalisasi, `at()` lama
 * menghasilkan '...T13:00:00:00+07:00' (malformed) dan postgres.js melempar
 * RangeError 'Invalid Date' saat serialisasi parameter ::timestamptz
 * (ditemukan di B07 decidePeminjaman, 25 Nov 2026 — approve 500). */
function at(tanggal: string, jam: string): string {
  return `${tanggal}T${jam.slice(0, 5)}:00+07:00`
}

/** true bila slot (tanggal + jam_mulai) sudah lewat (dibanding sekarang, WIB). */
function isPast(tanggal: string, jamMulai: string): boolean {
  return new Date(at(tanggal, jamMulai)).getTime() < Date.now()
}

function iso(v: unknown): string | null {
  if (v == null) return null
  if (v instanceof Date) return v.toISOString()
  return String(v)
}

/** Kata kunci kondisi kembali yang berarti fasilitas rusak (panduan §3.2 kep. 3).
 * Dicocokkan sebagai KATA UTUH (`\b…\b`), BUKAN substring: substring
 * menandai "Baik, tidak ada kerusakan." sebagai rusak ("kerusakan"
 * mengandung "rusak") dan mengunci fasilitas ke maintenance secara keliru
 * (temuan fixer wave 1, walkthrough 28 Nov 2026). Sengaja TIDAK memakai
 * kata "kerusakan": kata benda itu muncul di frasa negasi "tidak ada
 * kerusakan" — kondisi rusak harus dinyatakan eksplisit ("rusak", "pecah",
 * "hilang", "cacat"). Keterbatasan yang disadari: "tidak rusak" masih
 * terdeteksi rusak (negasi kata kerja tidak dipahami) — kondisi kembali
 * adalah teks bebas, bukan enum. */
export function isRusak(kondisi: string): boolean {
  return /\b(rusak|pecah|hilang|cacat)\b/i.test(kondisi)
}

// ---------------------------------------------------------------------------
// Error helpers (OpenAPI §1.4: VALIDATION_ERROR = 400, INVALID_TRANSITION = 422)
// ---------------------------------------------------------------------------

function validationError(message: string, details?: unknown): AppError {
  const err = new AppError(400, 'VALIDATION_ERROR', message)
  if (details !== undefined) (err as AppError & { details?: unknown }).details = details
  return err
}

function invalidTransition(message: string): AppError {
  return new AppError(422, 'INVALID_TRANSITION', message)
}

/** Cast tx postgres.js (punya .savepoint) ke tipe template-tag Core. */
const asTx = (tx: unknown): Tx => tx as Tx
const asAuditTx = (tx: unknown): AuditTx => tx as AuditTx

// ---------------------------------------------------------------------------
// Idempotency B05 — klaim di tabel `idempotency_keys` (scope `peminjaman`,
// resource `create`, pola C102 — lihat header). Kunci TIDAK mengikat
// fasilitas/tanggal: satu kunci = satu peminjaman, apa pun slot yang
// diminta request kedua — replay mengembalikan hasil pertama.
// ---------------------------------------------------------------------------

/**
 * Sentinel klaim-kunci kalah (pola C102 complaint/service.ts): dilempar di
 * dalam `sql.begin` supaya transaksi (klaim + INSERT peminjaman) ROLLBACK,
 * lalu ditangkap pemanggil untuk mem-poll hasil pemenang. BUKAN AppError —
 * tidak boleh sampai ke klien.
 */
const IDEMPOTENCY_CONFLICT = Symbol('idempotency-conflict')

/**
 * Poll hasil replay pemenang klaim (pola C102 — jeda [0,15,30,60,120,240]):
 * null = pemenang rollback (klaim ikut batal) atau pemenang belum selesai —
 * pemanggil klaim ulang.
 */
async function pollPeminjamanReplay(userId: string, key: string): Promise<PeminjamanDTO | null> {
  for (const delayMs of [0, 15, 30, 60, 120, 240]) {
    if (delayMs > 0) await Bun.sleep(delayMs)
    const hit = await idempotencyGet('peminjaman', userId, 'create', key)
    if (hit) return hit.body as PeminjamanDTO
  }
  return null
}

// ---------------------------------------------------------------------------
// Baris DB -> DTO (tanggal/jam diambil ::text supaya DTO mengembalikan string)
// ---------------------------------------------------------------------------

interface FasilitasRow {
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

interface PeminjamanRow {
  id: string
  fasilitas_id: string
  fasilitas_nama: string | null
  peminjam_id: string
  /** Nama peminjam (users.nama via mahasiswa) — NULL bila baris mahasiswa/
   *  user tidak ketemu (LEFT JOIN). Walkthrough 28 Nov 2026 #1: kolom ini
   *  TIDAK PERNAH di-SELECT sebelumnya, jadi semua tampilan peminjam
   *  jatuh ke fallback 'Nama tidak tersedia'. */
  peminjam_nama?: string | null
  tanggal: string
  jam_mulai: string
  jam_selesai: string
  keperluan: string
  jumlah_orang: number
  status: PeminjamanStatus
  disetujui_oleh: string | null
  /** Nama approver (users.nama via disetujui_oleh) — NULL bila belum
   *  diputuskan / user approver tidak ketemu (LEFT JOIN). Walkthrough
   *  28 Nov 2026 verifikasi ulang: "Disetujui oleh" menampilkan UUID
   *  mentah 44444444-… karena kolom ini tidak pernah di-resolve. */
  disetujui_oleh_nama?: string | null
  catatan_pengelola: string | null
  kondisi_kembali: string | null
  diputuskan_at?: Date | string | null
  updated_at?: Date | string
  created_at: Date | string
  riwayat?: RiwayatPeminjamanEntry[]
}

interface MaintenanceRow {
  id: string
  fasilitas_id: string
  tanggal: string
  jam_mulai: string
  jam_selesai: string
  alasan: string
  status: 'aktif' | 'batal'
  dibuat_oleh: string
  created_at: Date | string
}

function toFasilitasDTO(r: FasilitasRow): FasilitasDTO {
  return {
    id: r.id,
    kode: r.kode,
    nama: r.nama,
    jenis: r.jenis,
    gedung: r.gedung,
    kapasitas: r.kapasitas,
    deskripsi: r.deskripsi,
    foto_url: r.foto_url,
    status: r.status,
  }
}

function toPeminjamanDTO(r: PeminjamanRow): PeminjamanDTO {
  return {
    id: r.id,
    fasilitas_id: r.fasilitas_id,
    fasilitas_nama: r.fasilitas_nama,
    peminjam_id: r.peminjam_id,
    peminjam_nama: r.peminjam_nama ?? null,
    tanggal: r.tanggal,
    jam_mulai: r.jam_mulai,
    jam_selesai: r.jam_selesai,
    keperluan: r.keperluan,
    jumlah_orang: r.jumlah_orang,
    status: r.status,
    disetujui_oleh: r.disetujui_oleh,
    disetujui_oleh_nama: r.disetujui_oleh_nama ?? null,
    catatan_pengelola: r.catatan_pengelola,
    kondisi_kembali: r.kondisi_kembali,
    created_at: iso(r.created_at) ?? '',
    ...(r.riwayat !== undefined ? { riwayat: r.riwayat } : {}),
  }
}

function toMaintenanceDTO(r: MaintenanceRow): MaintenanceDTO {
  return {
    id: r.id,
    fasilitas_id: r.fasilitas_id,
    tanggal: r.tanggal,
    jam_mulai: r.jam_mulai,
    jam_selesai: r.jam_selesai,
    alasan: r.alasan,
    status: r.status,
    dibuat_oleh: r.dibuat_oleh,
    created_at: iso(r.created_at) ?? '',
  }
}

// ---------------------------------------------------------------------------
// Resolver identitas
// ---------------------------------------------------------------------------

/** users.id -> mahasiswa.id (peminjam_id). null bila user bukan mahasiswa terdaftar. */
async function resolveMahasiswaId(userId: string): Promise<string | null> {
  const sql = getSql()
  const rows = await sql<Array<{ id: string }>>`
    SELECT id FROM mahasiswa WHERE user_id = ${userId} LIMIT 1`
  return rows[0]?.id ?? null
}

/** Nama peminjam (users.nama) + nama kelas — untuk isi notifikasi PeminjamanDiajukan. */
async function resolvePeminjamInfo(
  tx: unknown,
  mahasiswaId: string,
): Promise<{ nama: string; kelasNama: string }> {
  const t = asTx(tx)
  const rows = (await t`
    SELECT u.nama AS nama, k.nama AS kelas_nama
    FROM mahasiswa m
    JOIN users u ON u.id = m.user_id
    JOIN kelas k ON k.id = m.kelas_id
    WHERE m.id = ${mahasiswaId} LIMIT 1`) as Array<{ nama: string; kelas_nama: string }>
  return { nama: rows[0]?.nama ?? 'Mahasiswa', kelasNama: rows[0]?.kelas_nama ?? '-' }
}

// ---------------------------------------------------------------------------
// Cek bentrok — pre-check service (EXCLUDE tetap penentu)
// ---------------------------------------------------------------------------

interface ConflictInfo {
  reservationId: string | null
  source: 'class_session' | 'peminjaman' | 'event' | 'maintenance'
  label: string
  mulai: string
  selesai: string
}

import type { Sql, TransactionSql } from 'postgres'

type Db = Sql | TransactionSql

/**
 * Satu reservasi/maintenance yang menabrak rentang [tanggal jam_mulai, jam_selesai)
 * di ruangan itu (paling awal dulu). null bila tidak ada penabrak.
 * Dipakai pre-check B05/B07/B11 — BUKAN pengganti EXCLUDE.
 * `db` boleh pool (pre-check) atau tx (re-check B07 di dalam transaksi).
 */
async function findConflict(
  db: Db,
  roomId: string,
  tanggal: string,
  jamMulai: string,
  jamSelesai: string,
  excludePeminjamanId?: string | null,
): Promise<ConflictInfo | null> {
  const rows = await db<Array<{
    id: string
    start_at: Date
    end_at: Date
    class_session_id: string | null
    peminjaman_id: string | null
    event_id: string | null
    matkul_nama: string | null
    kelas_nama: string | null
    keperluan: string | null
    event_judul: string | null
  }>>`
    SELECT rr.id, rr.start_at, rr.end_at, rr.class_session_id, rr.peminjaman_id, rr.event_id,
           mk.nama AS matkul_nama, k.nama AS kelas_nama,
           p.keperluan AS keperluan, e.judul AS event_judul
    FROM room_reservations rr
    LEFT JOIN class_sessions cs ON cs.id = rr.class_session_id
    LEFT JOIN jadwal_kuliah j ON j.id = cs.jadwal_kuliah_id
    LEFT JOIN mata_kuliah mk ON mk.id = j.mata_kuliah_id
    LEFT JOIN kelas k ON k.id = j.kelas_id
    LEFT JOIN peminjaman p ON p.id = rr.peminjaman_id
    LEFT JOIN event e ON e.id = rr.event_id
    WHERE rr.room_id = ${roomId}
      AND rr.status IN ('menunggu', 'disetujui')
      AND rr.start_at < ${at(tanggal, jamSelesai)}::timestamptz
      AND rr.end_at > ${at(tanggal, jamMulai)}::timestamptz
      AND (${excludePeminjamanId ?? null}::uuid IS NULL
           OR rr.peminjaman_id IS DISTINCT FROM ${excludePeminjamanId ?? null}::uuid)
    ORDER BY rr.start_at ASC
    LIMIT 1`
  if (rows[0]) {
    const r = rows[0]
    const source = r.class_session_id ? 'class_session' : r.peminjaman_id ? 'peminjaman' : 'event'
    const label =
      source === 'class_session'
        ? `Kuliah ${r.matkul_nama ?? ''}${r.kelas_nama ? `, ${r.kelas_nama}` : ''}`.trim()
        : source === 'peminjaman'
          ? `Peminjaman: ${r.keperluan ?? ''}`.trim()
          : `Event: ${r.event_judul ?? ''}`.trim()
    return { reservationId: r.id, source, label, mulai: fmtJam(r.start_at), selesai: fmtJam(r.end_at) }
  }
  // Maintenance tidak ada di room_reservations — cek tabelnya sendiri.
  // LOW-3 (putaran 11): filter deleted_at IS NULL supaya konsisten dengan
  // predikat EXCLUDE migrasi 017 (status='aktif' AND deleted_at IS NULL) —
  // maintenance yang sudah dihapus (soft-delete) tidak boleh memblokir slot.
  const mrows = await db<Array<{ jam_mulai: string; jam_selesai: string; alasan: string }>>`
    SELECT jam_mulai::text AS jam_mulai, jam_selesai::text AS jam_selesai, alasan
    FROM jadwal_maintenance
    WHERE fasilitas_id = ${roomId} AND status = 'aktif' AND deleted_at IS NULL AND tanggal = ${tanggal}
      AND jam_mulai < ${jamSelesai} AND jam_selesai > ${jamMulai}
    ORDER BY jam_mulai ASC
    LIMIT 1`
  if (mrows[0]) {
    const m = mrows[0]
    return { reservationId: null, source: 'maintenance', label: `Maintenance: ${m.alasan}`, mulai: m.jam_mulai, selesai: m.jam_selesai }
  }
  return null
}

/** Slot kosong terdekat di ruangan + tanggal yang sama (durasi yang sama, maks 3). */
async function findAlternatives(
  db: Db,
  roomId: string,
  tanggal: string,
  durMin: number,
  excludePeminjamanId?: string | null,
): Promise<Array<{ mulai: string; selesai: string }>> {
  const rrows = await db<Array<{ start_at: Date; end_at: Date }>>`
    SELECT start_at, end_at FROM room_reservations
    WHERE room_id = ${roomId}
      AND status IN ('menunggu', 'disetujui')
      AND start_at >= ${`${tanggal}T00:00:00+07:00`}::timestamptz
      AND start_at < ${`${tanggal}T23:59:59+07:00`}::timestamptz
      AND (${excludePeminjamanId ?? null}::uuid IS NULL
           OR peminjaman_id IS DISTINCT FROM ${excludePeminjamanId ?? null}::uuid)
    ORDER BY start_at ASC`
  const mrows = await db<Array<{ jam_mulai: string; jam_selesai: string }>>`
    SELECT jam_mulai::text AS jam_mulai, jam_selesai::text AS jam_selesai
    FROM jadwal_maintenance
    WHERE fasilitas_id = ${roomId} AND status = 'aktif' AND deleted_at IS NULL AND tanggal = ${tanggal}
    ORDER BY jam_mulai ASC`
  const busy = [
    ...rrows.map((r) => {
      const s = Math.max(JAM_MULAI_MIN, timeToMin(fmtJam(r.start_at)))
      const e = Math.min(JAM_SELESAI_MIN, timeToMin(fmtJam(r.end_at)))
      return [s, e] as const
    }),
    ...mrows.map((m) => {
      const s = Math.max(JAM_MULAI_MIN, timeToMin(m.jam_mulai))
      const e = Math.min(JAM_SELESAI_MIN, timeToMin(m.jam_selesai))
      return [s, e] as const
    }),
  ]
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0])
  const out: Array<{ mulai: string; selesai: string }> = []
  let cursor = JAM_MULAI_MIN
  for (const [s, e] of [...busy, [JAM_SELESAI_MIN, JAM_SELESAI_MIN] as const]) {
    if (s - cursor >= durMin) {
      out.push({ mulai: minToTime(cursor), selesai: minToTime(cursor + durMin) })
      if (out.length >= 3) break
    }
    cursor = Math.max(cursor, e)
  }
  return out
}

/** Lempar 409 CONFLICT_DETECTED dengan pesan ramah + details { conflictWith, alternatives }
 * DAN properti top-level `alternatives` pada instance (pola academic/service.ts —
 * onError app.ts meneruskannya ke `error.alternatives`). */
async function throwRoomConflict(
  db: Db,
  roomId: string,
  tanggal: string,
  jamMulai: string,
  jamSelesai: string,
  excludePeminjamanId?: string | null,
): Promise<never> {
  const conflict = await findConflict(db, roomId, tanggal, jamMulai, jamSelesai, excludePeminjamanId)
  const durMin = timeToMin(jamSelesai) - timeToMin(jamMulai)
  const alternatives = await findAlternatives(db, roomId, tanggal, durMin, excludePeminjamanId)
  const err = new AppError(
    409,
    'CONFLICT_DETECTED',
    conflict
      ? `Ruangan sudah dipakai ${conflict.mulai}–${conflict.selesai} (${conflict.label}). ` +
        (alternatives.length > 0
          ? `Slot kosong terdekat di hari yang sama: ${alternatives.map((a) => `${a.mulai}–${a.selesai}`).join(', ')}.`
          : 'Tidak ada slot kosong lain di hari yang sama (07.00–21.00).')
      : 'Ruangan sudah dipakai pada slot waktu tersebut.',
  ) as AppError & { details?: unknown; alternatives?: unknown }
  err.details = {
    ...(conflict ? { conflictWith: conflict } : {}),
    alternatives,
  }
  err.alternatives = alternatives
  throw err
}

// ---------------------------------------------------------------------------
// Query daftar peminjaman — dipakai B04 + B12 (satu WHERE, scope di pemanggil)
// ---------------------------------------------------------------------------

const PEMINJAMAN_SELECT = `
  SELECT p.id, p.fasilitas_id, f.nama AS fasilitas_nama, p.peminjam_id,
         u.nama AS peminjam_nama,
         p.tanggal::text AS tanggal, p.jam_mulai::text AS jam_mulai,
         p.jam_selesai::text AS jam_selesai, p.keperluan, p.jumlah_orang,
         p.status, p.disetujui_oleh, ua.nama AS disetujui_oleh_nama,
         p.catatan_pengelola, p.kondisi_kembali,
         p.diputuskan_at, p.updated_at, p.created_at
  FROM peminjaman p
  LEFT JOIN fasilitas f ON f.id = p.fasilitas_id
  LEFT JOIN mahasiswa m ON m.id = p.peminjam_id
  LEFT JOIN users u ON u.id = m.user_id
  LEFT JOIN users ua ON ua.id = p.disetujui_oleh`

// ---------------------------------------------------------------------------
// Riwayat status peminjaman (B06) — walkthrough 28 Nov 2026 #2.
// Frontend membangun riwayat SYNTHETIC bila field `riwayat` tidak ada, dan
// memakai status mentah 'Diajukan' (bukan enum) -> STATUS_LABEL tidak kenal
// -> 'Status tidak diketahui'. Service kini mengembalikan riwayat dengan
// nilai status ENUM kanonik (menunggu/disetujui/...), dibangun dari audit_log
// (satu-satunya jejak transisi yang atomik dengan mutasi, P0-05).
// Baris seed/lama tanpa audit mendapat entri sintetis yang JUJUR: 'menunggu'
// di created_at (semua peminjaman lahir menunggu) + status saat ini di
// diputuskan_at/updated_at — tanpa itu timeline kehilangan langkah awal.
// ---------------------------------------------------------------------------

/** audit_log.aksi -> status peminjaman (aksi di luar daftar ini diabaikan). */
const RIWAYAT_ACTION_STATUS: Record<string, PeminjamanStatus> = {
  ROOM_BOOKED: 'menunggu',
  ROOM_APPROVED: 'disetujui',
  ROOM_REJECTED: 'ditolak',
  ROOM_CHECKED_OUT: 'dipakai',
  ROOM_RETURNED: 'selesai',
  ROOM_BOOKING_CANCELLED: 'batal',
}

async function buildRiwayat(db: Db, row: PeminjamanRow): Promise<RiwayatPeminjamanEntry[]> {
  const rows = await db<Array<{
    aksi: string
    created_at: Date | string
    oleh_nama: string | null
    catatan: string | null
  }>>`
    SELECT a.aksi, a.created_at, u.nama AS oleh_nama, a.sesudah->>'catatan_pengelola' AS catatan
    FROM audit_log a
    LEFT JOIN users u ON u.id = a.aktor_id
    WHERE a.entitas = 'peminjaman' AND a.entitas_id = ${row.id}
    ORDER BY a.created_at ASC`
  const entries: RiwayatPeminjamanEntry[] = []
  for (const r of rows) {
    const status = RIWAYAT_ACTION_STATUS[r.aksi]
    if (!status) continue
    entries.push({
      status,
      at: iso(r.created_at) ?? '',
      oleh: r.oleh_nama ?? null,
      catatan: r.catatan ?? null,
    })
  }
  // Entri awal 'menunggu' WAJIB ada — baris seed/lama (dibuat sebelum audit
  // P0-05 / tanpa audit) tidak punya ROOM_BOOKED; tanpa ini langkah pertama
  // timeline hilang dan frontend jatuh ke fallback 'Diajukan'.
  if (!entries.some((e) => e.status === 'menunggu')) {
    entries.unshift({ status: 'menunggu', at: iso(row.created_at) ?? '', oleh: null, catatan: null })
  }
  // Status saat ini WAJIB tercermin — baris seed/lama tanpa audit (mis.
  // seed 15151515 'disetujui' tanpa ROOM_APPROVED) tidak boleh menampilkan
  // riwayat yang berhenti di 'menunggu'.
  if (!entries.some((e) => e.status === row.status)) {
    entries.push({
      status: row.status,
      at: iso(row.diputuskan_at ?? row.updated_at ?? row.created_at) ?? '',
      oleh: null,
      catatan: row.catatan_pengelola ?? null,
    })
  }
  return entries
}

/**
 * Baca SATU peminjaman lewat PEMINJAMAN_SELECT (ikut `peminjam_nama`) +
 * riwayat status bila diminta. Satu-satunya jalan DTO tunggal keluar dari
 * service — mutasi (B07/B08/B09/B10) membaca ulang lewat sini supaya respons
 * mereka juga membawa nama peminjam + riwayat, bukan NULL.
 */
async function readPeminjamanDTO(
  db: Db,
  id: string,
  withRiwayat: boolean,
): Promise<PeminjamanDTO | null> {
  const rows = await db<Array<PeminjamanRow>>`
    ${db.unsafe(PEMINJAMAN_SELECT)}
    WHERE p.id = ${id} LIMIT 1`
  const row = rows[0]
  if (!row) return null
  const dto = toPeminjamanDTO(row)
  if (withRiwayat) dto.riwayat = await buildRiwayat(db, row)
  return dto
}

async function queryPeminjamanList(opts: {
  status?: PeminjamanStatus
  fasilitasId?: string
  tanggal?: string
  peminjamId?: string
  page: number
  perPage: number
}): Promise<{ items: PeminjamanDTO[]; total: number }> {
  const sql = getSql()
  const { status, fasilitasId, tanggal, peminjamId, page, perPage } = opts
  // Pola `(${param}::tipe IS NULL OR kolom = ${param})` — filter mati bila
  // param null — menghindari pembangunan SQL dinamis (tanpa sql.unsafe).
  // WHERE ditulis dua kali (SELECT + COUNT) supaya tetap parameterisasi.
  const rows = await sql<Array<PeminjamanRow>>`
    ${sql.unsafe(PEMINJAMAN_SELECT)}
    WHERE (${status ?? null}::text IS NULL OR p.status = ${status ?? null})
      AND (${fasilitasId ?? null}::uuid IS NULL OR p.fasilitas_id = ${fasilitasId ?? null})
      AND (${tanggal ?? null}::date IS NULL OR p.tanggal = ${tanggal ?? null})
      AND (${peminjamId ?? null}::uuid IS NULL OR p.peminjam_id = ${peminjamId ?? null})
    ORDER BY p.tanggal DESC, p.jam_mulai DESC
    LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`
  const counted = await sql<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM peminjaman p
    WHERE (${status ?? null}::text IS NULL OR p.status = ${status ?? null})
      AND (${fasilitasId ?? null}::uuid IS NULL OR p.fasilitas_id = ${fasilitasId ?? null})
      AND (${tanggal ?? null}::date IS NULL OR p.tanggal = ${tanggal ?? null})
      AND (${peminjamId ?? null}::uuid IS NULL OR p.peminjam_id = ${peminjamId ?? null})`
  return { items: rows.map(toPeminjamanDTO), total: counted[0]?.n ?? 0 }
}

// ---------------------------------------------------------------------------
// Service — 12 method kontrak FacilityService
// ---------------------------------------------------------------------------

async function requirePengelola(auth: ServiceAuth): Promise<void> {
  if (auth.activeRole !== 'pengelola_fasilitas' && auth.activeRole !== 'super_admin') {
    throw new AppError(403, 'FORBIDDEN', 'Hanya Pengelola Fasilitas yang boleh memproses peminjaman ini')
  }
}

export const facilityService: FacilityService = {
  // --- B01 — katalog fasilitas (semua peran login, tanpa scope) ---
  async listFacilities(_auth, query) {
    const sql = getSql()
    const rows = await sql<Array<FasilitasRow>>`
      SELECT id, kode, nama, jenis, gedung, kapasitas, deskripsi, foto_url, status
      FROM fasilitas
      WHERE (${query.jenis ?? null}::text IS NULL OR jenis = ${query.jenis ?? null})
        AND (${query.gedung ?? null}::text IS NULL OR gedung = ${query.gedung ?? null})
        AND (${query.status ?? null}::text IS NULL OR status = ${query.status ?? null})
      ORDER BY kode ASC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM fasilitas
      WHERE (${query.jenis ?? null}::text IS NULL OR jenis = ${query.jenis ?? null})
        AND (${query.gedung ?? null}::text IS NULL OR gedung = ${query.gedung ?? null})
        AND (${query.status ?? null}::text IS NULL OR status = ${query.status ?? null})`
    return { items: rows.map(toFasilitasDTO), total: counted[0]?.n ?? 0 }
  },

  // --- B02 — detail fasilitas ---
  async getFacility(_auth, id) {
    const sql = getSql()
    const rows = await sql<Array<FasilitasRow>>`
      SELECT id, kode, nama, jenis, gedung, kapasitas, deskripsi, foto_url, status
      FROM fasilitas WHERE id = ${id} LIMIT 1`
    return rows[0] ? toFasilitasDTO(rows[0]) : null
  },

  // --- B03 — kalender ketersediaan per jam (slot 1 jam, [dari, sampai)) ---
  async getAvailability(_auth, id, query) {
    const sql = getSql()
    const facRows = await sql<Array<FasilitasRow>>`
      SELECT id, kode, nama, jenis, gedung, kapasitas, deskripsi, foto_url, status
      FROM fasilitas WHERE id = ${id} LIMIT 1`
    const fac = facRows[0]
    if (!fac) return null
    const { tanggal, dari, sampai } = query
    const dariMin = timeToMin(dari)
    const sampaiMin = timeToMin(sampai)

    // Penabrak dari room_reservations (kuliah / peminjaman / event, menunggu+disetujui).
    const rrows = await sql<Array<{
      start_at: Date
      end_at: Date
      class_session_id: string | null
      peminjaman_id: string | null
      event_id: string | null
      matkul_nama: string | null
      kelas_nama: string | null
      keperluan: string | null
      event_judul: string | null
    }>>`
      SELECT rr.start_at, rr.end_at, rr.class_session_id, rr.peminjaman_id, rr.event_id,
             mk.nama AS matkul_nama, k.nama AS kelas_nama,
             p.keperluan AS keperluan, e.judul AS event_judul
      FROM room_reservations rr
      LEFT JOIN class_sessions cs ON cs.id = rr.class_session_id
      LEFT JOIN jadwal_kuliah j ON j.id = cs.jadwal_kuliah_id
      LEFT JOIN mata_kuliah mk ON mk.id = j.mata_kuliah_id
      LEFT JOIN kelas k ON k.id = j.kelas_id
      LEFT JOIN peminjaman p ON p.id = rr.peminjaman_id
      LEFT JOIN event e ON e.id = rr.event_id
      WHERE rr.room_id = ${id}
        AND rr.status IN ('menunggu', 'disetujui')
        AND rr.start_at < ${at(tanggal, sampai)}::timestamptz
        AND rr.end_at > ${at(tanggal, dari)}::timestamptz
      ORDER BY rr.start_at ASC`
    // Penabrak dari jadwal_maintenance (tidak ada di room_reservations).
    const mrows = await sql<Array<{ jam_mulai: string; jam_selesai: string; alasan: string }>>`
      SELECT jam_mulai::text AS jam_mulai, jam_selesai::text AS jam_selesai, alasan
      FROM jadwal_maintenance
      WHERE fasilitas_id = ${id} AND status = 'aktif' AND deleted_at IS NULL AND tanggal = ${tanggal}
        AND jam_mulai < ${sampai} AND jam_selesai > ${dari}
      ORDER BY jam_mulai ASC`

    interface Blocker {
      s: number
      e: number
      label: string
    }
    const blockers: Blocker[] = [
      ...rrows.map((r) => {
        const source = r.class_session_id ? 'class_session' : r.peminjaman_id ? 'peminjaman' : 'event'
        const label =
          source === 'class_session'
            ? `Kuliah ${r.matkul_nama ?? ''}${r.kelas_nama ? `, ${r.kelas_nama}` : ''}`.trim()
            : source === 'peminjaman'
              ? `Peminjaman: ${r.keperluan ?? ''}`.trim()
              : `Event: ${r.event_judul ?? ''}`.trim()
        return { s: timeToMin(fmtJam(r.start_at)), e: timeToMin(fmtJam(r.end_at)), label }
      }),
      ...mrows.map((m) => ({
        s: timeToMin(m.jam_mulai),
        e: timeToMin(m.jam_selesai),
        label: `Maintenance: ${m.alasan}`,
      })),
    ]

    // Fasilitas maintenance/nonaktif memblokir SEMUA slot (fondasi §1.3.1 butir 6).
    const facilityBlocked =
      fac.status === 'maintenance'
        ? 'Fasilitas sedang maintenance'
        : fac.status === 'nonaktif'
          ? 'Fasilitas nonaktif'
          : null

    const slot: AvailabilitySlot[] = []
    for (let s = dariMin; s + 60 <= sampaiMin; s += 60) {
      const e = s + 60
      const jamMulai = minToTime(s)
      const jamSelesai = minToTime(e)
      if (facilityBlocked) {
        slot.push({ jam_mulai: jamMulai, jam_selesai: jamSelesai, status: 'terisi', penyebab: facilityBlocked })
        continue
      }
      const hit = blockers.find((b) => s < b.e && e > b.s)
      slot.push({
        jam_mulai: jamMulai,
        jam_selesai: jamSelesai,
        status: hit ? 'terisi' : 'kosong',
        penyebab: hit ? hit.label : null,
      })
    }
    return { fasilitas_id: id, tanggal, slot }
  },

  // --- B04 — daftar peminjaman ter-scope peran ---
  async listPeminjaman(auth, query) {
    let peminjamId = query.peminjam_id
    // RBAC FIX 28 Nov 2026: mahasiswa/ormawa/panitia dipaksa ke miliknya
    // sendiri (peminjam_id = baris mahasiswa pemanggil; tanpa baris
    // mahasiswa -> daftar kosong). Dosen/admin/pengelola/super melihat
    // semua (jurusan tidak bisa dipersempit — lihat komentar scope di atas).
    if (
      auth.activeRole === 'mahasiswa' ||
      auth.activeRole === 'pengurus_ormawa' ||
      auth.activeRole === 'panitia_event'
    ) {
      const own = await resolveMahasiswaId(auth.userId)
      if (!own) return { items: [], total: 0 }
      peminjamId = own
    }
    return queryPeminjamanList({
      status: query.status,
      fasilitasId: query.fasilitas_id,
      tanggal: query.tanggal,
      peminjamId,
      page: query.page,
      perPage: query.perPage,
    })
  },

  // --- B06 — detail peminjaman (scope: mahasiswa/ormawa/panitia hanya miliknya) ---
  async getPeminjaman(auth, id) {
    const dto = await readPeminjamanDTO(getSql(), id, true)
    if (!dto) return null
    // RBAC FIX 28 Nov 2026: ormawa/panitia sama seperti mahasiswa — di luar
    // miliknya -> null -> 404 (IDOR). Dosen/admin/pengelola/super: semua.
    if (
      auth.activeRole === 'mahasiswa' ||
      auth.activeRole === 'pengurus_ormawa' ||
      auth.activeRole === 'panitia_event'
    ) {
      const own = await resolveMahasiswaId(auth.userId)
      if (!own || dto.peminjam_id !== own) return null
    }
    return dto
  },

  // --- B05 — ajukan peminjaman (mahasiswa saja; gerbang bentrok) ---
  async createPeminjaman(auth, input) {
    if (auth.activeRole !== 'mahasiswa') {
      throw new AppError(403, 'FORBIDDEN', 'Hanya mahasiswa yang boleh mengajukan peminjaman')
    }
    // Idempotency-Key sama -> hasil pertama (24 jam, tabel DB), bukan baris kedua.
    if (input.idempotencyKey) {
      const hit = await idempotencyGet('peminjaman', auth.userId, 'create', input.idempotencyKey)
      if (hit) return hit.body as PeminjamanDTO
    }
    const mahasiswaId = await resolveMahasiswaId(auth.userId)
    if (!mahasiswaId) throw notFound('Mahasiswa')
    const sql = getSql()
    const facRows = await sql<Array<FasilitasRow>>`
      SELECT id, kode, nama, jenis, gedung, kapasitas, deskripsi, foto_url, status
      FROM fasilitas WHERE id = ${input.fasilitas_id} LIMIT 1`
    const fac = facRows[0]
    if (!fac) throw notFound('Fasilitas')
    if (fac.status !== 'tersedia') {
      throw validationError(`Fasilitas berstatus ${fac.status} — tidak bisa dipinjam`, [
        { field: 'fasilitas_id', issue: `status fasilitas ${fac.status}` },
      ])
    }
    if (input.jumlah_orang > fac.kapasitas) {
      throw validationError(`jumlah_orang (${input.jumlah_orang}) melebihi kapasitas (${fac.kapasitas})`, [
        { field: 'jumlah_orang', issue: `melebihi kapasitas ${fac.kapasitas}` },
      ])
    }
    if (isPast(input.tanggal, input.jam_mulai)) {
      throw validationError('Tidak bisa meminjam slot yang sudah lewat', [
        { field: 'tanggal', issue: 'slot sudah lewat' },
      ])
    }
    // Pre-check bentrok (pesan ramah) — EXCLUDE di dalam transaksi tetap penentu.
    const preConflict = await findConflict(sql, input.fasilitas_id, input.tanggal, input.jam_mulai, input.jam_selesai)
    if (preConflict) {
      await throwRoomConflict(sql, input.fasilitas_id, input.tanggal, input.jam_mulai, input.jam_selesai)
    }

    // Klaim kunci + INSERT peminjaman dalam SATU transaksi (putaran 9,
    // MEDIUM-1 — pola C102): klaim INSERT ... ON CONFLICT DO NOTHING
    // (core/idempotency.idempotencyClaimTx) berjalan di tx yang sama dengan
    // INSERT peminjaman — hanya SATU pemenang yang bisa INSERT, MESKIPUN
    // request kedua meminta fasilitas/tanggal BERBEDA (EXCLUDE tidak
    // menangkap slot berbeda — itulah celah pola lama). Yang kalah
    // membatalkan tx-nya (sentinel IDEMPOTENCY_CONFLICT -> rollback) lalu
    // mem-poll idempotencyGet sampai hasil pemenang ter-commit dan
    // mengembalikan hasil itu (201 + id pertama, kontrak replay P-API-07);
    // bila poll habis tanpa hasil, pemenang rollback -> klaim ulang
    // (maks. 3 percobaan). Hasil replay ditulis idempotencyFillTx di tx
    // yang sama, jadi TIDAK ada lagi idemPut pasca-commit di jalur ini.
    const key = input.idempotencyKey
    for (let idemAttempt = 1; idemAttempt <= 3; idemAttempt++) {
      try {
        // Deadlock 40P01 (F5, 26 Nov 2026): dua pengajuan paralel ke slot yang
        // sama bisa deadlock di GiST EXCLUDE — pola yang sama seperti F1 di
        // core/reservations.ts. Seluruh isi transaksi (klaim + peminjaman +
        // reservasi + audit + domain event) berada DALAM tx, jadi percobaan
        // yang deadlock tidak menyimpan apa pun dan aman diulang; klaim ikut
        // rollback bersama tx, jadi retry mengklaim ulang dari awal. Setelah
        // backoff singkat pemenang sudah commit dan percobaan ulang mendapat
        // 23P01 -> 409 yang benar.
        let result: PeminjamanDTO | null = null
        for (let attempt = 0; attempt < 3; attempt++) {
          // Penanda klaim selesai — untuk membedakan 55P03 dari statement
          // klaim (kalah klaim -> sentinel, poll + klaim ulang) vs dari
          // INSERT reservasi (bentrok slot -> retry seperti 40P01).
          const claimState = { done: false }
          try {
            result = await sql.begin(async (tx) => {
              // Batasi penantian lock di tx ini (pola registerForEvent,
              // LOW-3 putaran 10): penantian FOR UPDATE fasilitas >2 detik
              // -> 55P03 -> retry di bawah, bukan gantung tanpa batas.
              // Bila ada Idempotency-Key, klaim di bawah memasang batas
              // yang sama (dan tidak me-resetnya lagi).
              await tx`SET LOCAL lock_timeout = '2s'`
              if (key) {
                const claimed = await idempotencyClaimTx(tx, 'peminjaman', auth.userId, 'create', key)
                if (!claimed) throw IDEMPOTENCY_CONFLICT
                claimState.done = true
              }
              // LOW-1 (putaran 10): cek ulang status fasilitas DI DALAM tx
              // dengan row lock — cek di luar tx (di atas) bisa basi:
              // pengelola bisa mengubah status jadi maintenance/nonaktif di
              // antara cek dan INSERT. Bila sudah tidak tersedia -> 409
              // (bukan 400: ini kontensi status, bukan input salah).
              // FOR UPDATE juga menyeragamkan pengajuan bersamaan ke
              // fasilitas yang sama (yang kedua menunggu, lalu melihat
              // status terbaru).
              const facLocked = (await tx`
                SELECT status FROM fasilitas WHERE id = ${input.fasilitas_id} FOR UPDATE`) as Array<{
                status: string
              }>
              if (!facLocked[0]) throw notFound('Fasilitas')
              if (facLocked[0].status !== 'tersedia') {
                throw new AppError(
                  409,
                  'CONFLICT_DETECTED',
                  `Fasilitas berstatus ${facLocked[0].status} — tidak bisa dipinjam`,
                )
              }
              // LOW-2 (putaran 11, race B05 vs B11): pre-check findConflict
              // di LUAR tx (di atas) bisa basi — slot maintenance yang dibuat
              // B11 di antara pre-check dan INSERT akan lolos (maintenance
              // tidak ada di room_reservations, jadi EXCLUDE INSERT reservasi
              // tidak menangkapnya) dan peminjaman 'menunggu' terbentuk di
              // slot maintenance. Re-check DI DALAM tx, setelah row lock
              // fasilitas — bentrok -> 409 + alternatives, baris TIDAK
              // tersimpan. (Pola yang sama seperti re-check B07/B11.)
              const conflictTx = await findConflict(
                tx,
                input.fasilitas_id,
                input.tanggal,
                input.jam_mulai,
                input.jam_selesai,
              )
              if (conflictTx) {
                await throwRoomConflict(
                  tx,
                  input.fasilitas_id,
                  input.tanggal,
                  input.jam_mulai,
                  input.jam_selesai,
                )
              }
              const inserted = (await tx`
                INSERT INTO peminjaman (fasilitas_id, peminjam_id, tanggal, jam_mulai, jam_selesai, keperluan, jumlah_orang, status)
                VALUES (${input.fasilitas_id}, ${mahasiswaId}, ${input.tanggal}, ${input.jam_mulai}, ${input.jam_selesai},
                        ${input.keperluan}, ${input.jumlah_orang}, 'menunggu')
                RETURNING id, created_at`) as Array<{ id: string; created_at: Date }>
              const row = inserted[0]
              if (!row) throw new Error('INSERT peminjaman tidak mengembalikan baris')
              // Reservasi ruangan DALAM transaksi yang sama — 23P01 me-rollback
              // peminjaman juga (tidak ada baris peminjaman tanpa reservasi).
              await tx`
                INSERT INTO room_reservations (room_id, start_at, end_at, status, peminjaman_id)
                VALUES (${input.fasilitas_id}, ${at(input.tanggal, input.jam_mulai)}, ${at(input.tanggal, input.jam_selesai)},
                        'menunggu', ${row.id})`
              await writeAudit(asAuditTx(tx), {
                actor: auth.userId,
                role: auth.activeRole,
                action: 'ROOM_BOOKED',
                entity: 'peminjaman',
                entityId: row.id,
                meta: {
                  fasilitas_id: input.fasilitas_id,
                  tanggal: input.tanggal,
                  jam_mulai: input.jam_mulai,
                  jam_selesai: input.jam_selesai,
                  jumlah_orang: input.jumlah_orang,
                  keperluan: input.keperluan,
                },
              })
              const info = await resolvePeminjamInfo(tx, mahasiswaId)
              await dispatchDomainEvent(asTx(tx), {
                type: 'PeminjamanDiajukan',
                peminjamanId: row.id,
                fasilitasNama: fac.nama,
                tanggal: input.tanggal,
                jamMulai: input.jam_mulai,
                jamSelesai: input.jam_selesai,
                peminjamNama: info.nama,
                kelasNama: info.kelasNama,
                actorId: auth.userId,
              })
              // Baca balik baris dalam tx yang sama (bentuk DTO persis
              // getPeminjaman, lengkap dengan peminjam_nama + riwayat)
              // supaya hasil replay tersimpan atomik bersama INSERT —
              // tidak ada re-read pasca-commit.
              const dto = await readPeminjamanDTO(tx, row.id, true)
              if (!dto) throw new Error('Peminjaman baru tidak ditemukan setelah INSERT')
              if (key) {
                await idempotencyFillTx(tx, 'peminjaman', auth.userId, 'create', key, {
                  status: 201,
                  body: dto,
                })
              }
              return dto
            })
            break
          } catch (inner) {
            if (inner === IDEMPOTENCY_CONFLICT) throw inner
            // 55P03 dari statement klaim (klaim belum selesai): pemenang
            // masih memegang kunci -> perlakukan seperti kalah klaim.
            if ((inner as { code?: string })?.code === '55P03' && key && !claimState.done) {
              throw IDEMPOTENCY_CONFLICT
            }
            if (
              ((inner as { code?: string })?.code === '40P01' ||
                (inner as { code?: string })?.code === '55P03') &&
              attempt < 2
            ) {
              await new Promise((r) => setTimeout(r, 25 * (attempt + 1)))
              continue
            }
            throw inner
          }
        }
        if (!result) throw new Error('createPeminjaman: percobaan transaksi habis tanpa hasil')
        return result
      } catch (e) {
        if (e === IDEMPOTENCY_CONFLICT) {
          const replay = await pollPeminjamanReplay(auth.userId, key!)
          if (replay) return replay
          continue // pemenang rollback — klaim ulang
        }
        // EXCLUDE menang atas pre-check (race dua pengajuan bersamaan): tx sudah
        // rollback, baris peminjaman TIDAK tersimpan — lempar 409 + alternatives.
        // LOW-2 (putaran 10): 40P01/55P03 yang tersisa setelah 3x percobaan
        // TIDAK otomatis 409 — deadlock/kontensi BUKAN bukti konflik.
        // Cek ulang apakah slot itu BENAR-BENAR dipakai sekarang: bila ya
        // -> 409 + alternatives (throwRoomConflict); bila TIDAK ada konflik
        // nyata -> 503 UPSTREAM_UNAVAILABLE retryable (klien boleh coba
        // lagi), bukan 409 yang menyesatkan. Pola lama melempar 409 untuk
        // kedua kasus.
        const code = (e as { code?: string })?.code
        if (code === '40P01' || code === '55P03') {
          const conflict = await findConflict(sql, input.fasilitas_id, input.tanggal, input.jam_mulai, input.jam_selesai)
          if (conflict) {
            await throwRoomConflict(sql, input.fasilitas_id, input.tanggal, input.jam_mulai, input.jam_selesai)
          }
          throw new AppError(
            503,
            'UPSTREAM_UNAVAILABLE',
            'Slot sedang diperebutkan — coba lagi sebentar.',
          )
        }
        const mapped = mapPgError(e)
        if (mapped instanceof AppError && mapped.code === 'CONFLICT_DETECTED') {
          await throwRoomConflict(sql, input.fasilitas_id, input.tanggal, input.jam_mulai, input.jam_selesai)
        }
        throw mapped
      }
    }
    // 3x kalah klaim tanpa replay: pemenang tidak kunjung commit/rollback —
    // JUJUR sebagai 503 retryable (bukan 409 menyesatkan; pola LOW-3 C102).
    throw new AppError(
      503,
      'UPSTREAM_UNAVAILABLE',
      'Peminjaman belum bisa dipastikan — coba lagi sebentar.',
    )
  },

  // --- B07 — pengelola setujui / tolak (hanya dari `menunggu`) ---
  async decidePeminjaman(auth, id, input) {
    await requirePengelola(auth)
    const sql = getSql()
    const existing = await sql<Array<{ id: string; status: string }>>`
      SELECT id, status FROM peminjaman WHERE id = ${id} LIMIT 1`
    if (!existing[0]) return null
    if (input.keputusan === 'ditolak' && !input.catatan_pengelola?.trim()) {
      throw validationError('catatan_pengelola wajib diisi bila keputusan ditolak', [
        { field: 'catatan_pengelola', issue: 'wajib diisi bila keputusan ditolak' },
      ])
    }
    const updated = await sql.begin(async (tx) => {
      // Putaran 13 (item 8): batasi penantian lock — FOR UPDATE peminjaman
      // + fasilitas yang menabrak lock_timeout -> 55P03 -> 503 (mapPgError
      // di .catch bawah), bukan gantung tanpa batas.
      await tx`SET LOCAL lock_timeout = '2s'`
      const rows = (await tx`
        SELECT p.id, p.fasilitas_id, p.peminjam_id, p.tanggal::text AS tanggal,
               p.jam_mulai::text AS jam_mulai, p.jam_selesai::text AS jam_selesai,
               p.keperluan, p.jumlah_orang, p.status, p.disetujui_oleh,
               p.catatan_pengelola, p.kondisi_kembali, p.created_at, f.nama AS fasilitas_nama
        FROM peminjaman p
        LEFT JOIN fasilitas f ON f.id = p.fasilitas_id
        -- FOR UPDATE OF p (bukan FOR UPDATE polos): Postgres menolak
        -- FOR UPDATE pada sisi nullable LEFT JOIN (fasilitas) — "FOR UPDATE
        -- cannot be applied to the nullable side of an outer join".
        -- Yang dikunci hanya baris peminjaman; fasilitas hanya dibaca.
        WHERE p.id = ${id} FOR UPDATE OF p`) as Array<PeminjamanRow>
      const row = rows[0]
      if (!row) return null
      if (row.status !== 'menunggu') {
        throw invalidTransition(
          `Peminjaman berstatus ${row.status} — hanya yang masih menunggu yang bisa diputuskan`,
        )
      }
      // `disetujui` mengulang cek bentrok DALAM transaksi yang sama (row lock
      // + re-check): bentrok -> 409 dan status TETAP `menunggu`.
      if (input.keputusan === 'disetujui') {
        // Putaran 12 (SEDANG-1): kunci JUGA baris fasilitas (FOR UPDATE)
        // sebelum re-check — pola yang sama dengan B05 (FOR UPDATE fasilitas
        // + re-check findConflict). Tanpa ini, B11 createMaintenance yang
        // berjalan bersamaan tidak menunggu B07: B11 tidak mengunci baris
        // peminjaman, jadi re-check B07 bisa lolos bersamaan dengan INSERT
        // maintenance B11 (dan sebaliknya). Dengan lock fasilitas, B07 dan
        // B11 saling menunggu di baris yang sama; yang kedua melihat hasil
        // yang pertama.
        // Putaran 13 (item 4): re-cek status fasilitas DI DALAM tx, sama
        // seperti B05 — fasilitas yang sudah tidak 'tersedia' (maintenance
        // / nonaktif) tidak bisa disetujui -> 409.
        const facLocked = (await tx`
          SELECT status FROM fasilitas WHERE id = ${row.fasilitas_id} FOR UPDATE`) as Array<{ status: string }>
        if (facLocked[0] && facLocked[0].status !== 'tersedia') {
          throw new AppError(
            409,
            'CONFLICT_DETECTED',
            `Fasilitas berstatus ${facLocked[0].status} — peminjaman tidak bisa disetujui`,
          )
        }
        const conflict = await findConflict(tx, row.fasilitas_id, row.tanggal, row.jam_mulai, row.jam_selesai, row.id)
        if (conflict) {
          await throwRoomConflict(tx, row.fasilitas_id, row.tanggal, row.jam_mulai, row.jam_selesai, row.id)
        }
      }
      const nowIso = new Date().toISOString()
      const updatedRows = (await tx`
        UPDATE peminjaman
        SET status = ${input.keputusan}, disetujui_oleh = ${auth.userId}, diputuskan_at = ${nowIso},
            catatan_pengelola = ${input.catatan_pengelola ?? null}, updated_at = ${nowIso}
        WHERE id = ${id}
        RETURNING id, fasilitas_id, peminjam_id, tanggal::text AS tanggal,
                  jam_mulai::text AS jam_mulai, jam_selesai::text AS jam_selesai,
                  keperluan, jumlah_orang, status, disetujui_oleh, catatan_pengelola,
                  kondisi_kembali, created_at`) as Array<PeminjamanRow>
      // Lepas / kunci reservasi ruangan mengikuti putusan.
      await tx`
        UPDATE room_reservations
        SET status = ${input.keputusan === 'disetujui' ? 'disetujui' : 'batal'}
        WHERE peminjaman_id = ${id}`
      const fasilitasNama = row.fasilitas_nama
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: input.keputusan === 'disetujui' ? 'ROOM_APPROVED' : 'ROOM_REJECTED',
        entity: 'peminjaman',
        entityId: id,
        meta: {
          dari: 'menunggu',
          ke: input.keputusan,
          catatan_pengelola: input.catatan_pengelola ?? null,
        },
        sebelum: { status: 'menunggu' },
      })
      await dispatchDomainEvent(asTx(tx), {
        type: 'PeminjamanDiputuskan',
        peminjamanId: id,
        fasilitasNama: fasilitasNama ?? '',
        tanggal: row.tanggal,
        jamMulai: row.jam_mulai,
        jamSelesai: row.jam_selesai,
        disetujui: input.keputusan === 'disetujui',
        catatan: input.catatan_pengelola ?? null,
        actorId: auth.userId,
      })
      // Baca ulang lewat SELECT kanonik supaya respons membawa
      // peminjam_nama + riwayat (RETURNING di atas tidak me-resolve nama).
      if (!updatedRows[0]) return null
      return readPeminjamanDTO(tx, id, true)
    }).catch((e) => {
      // Putaran 13 (item 8): 55P03 (lock_timeout habis) -> 503 retryable
      // + 40P01 -> 409 via mapPgError — tanpa ini keduanya jatuh ke 500
      // generik di onError global (onError tidak memetakan kode PG).
      throw mapPgError(e)
    })
    return updated
  },

  // --- B08 — serah terima (disetujui -> dipakai) ---
  async handoverPeminjaman(auth, id) {
    await requirePengelola(auth)
    const sql = getSql()
    const updated = await sql.begin(async (tx) => {
      const rows = (await tx`
        SELECT p.id, p.fasilitas_id, f.nama AS fasilitas_nama, p.peminjam_id,
               p.tanggal::text AS tanggal, p.jam_mulai::text AS jam_mulai,
               p.jam_selesai::text AS jam_selesai, p.keperluan, p.jumlah_orang,
               p.status, p.disetujui_oleh, p.catatan_pengelola, p.kondisi_kembali, p.created_at
        FROM peminjaman p
        LEFT JOIN fasilitas f ON f.id = p.fasilitas_id
        WHERE p.id = ${id} FOR UPDATE OF p`) as Array<PeminjamanRow>
      const row = rows[0]
      if (!row) return null
      if (row.status !== 'disetujui') {
        throw invalidTransition(
          `Peminjaman berstatus ${row.status} — hanya yang disetujui yang bisa diserahterimakan`,
        )
      }
      const nowIso = new Date().toISOString()
      const updatedRows = (await tx`
        UPDATE peminjaman SET status = 'dipakai', updated_at = ${nowIso} WHERE id = ${id}
        RETURNING id, fasilitas_id, peminjam_id, tanggal::text AS tanggal,
                  jam_mulai::text AS jam_mulai, jam_selesai::text AS jam_selesai,
                  keperluan, jumlah_orang, status, disetujui_oleh, catatan_pengelola,
                  kondisi_kembali, created_at`) as Array<PeminjamanRow>
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: 'ROOM_CHECKED_OUT',
        entity: 'peminjaman',
        entityId: id,
        meta: { dari: 'disetujui', ke: 'dipakai' },
        sebelum: { status: 'disetujui' },
      })
      // Baca ulang lewat SELECT kanonik supaya respons membawa
      // peminjam_nama + riwayat (RETURNING di atas tidak me-resolve nama).
      if (!updatedRows[0]) return null
      return readPeminjamanDTO(tx, id, true)
    })
    return updated
  },

  // --- B09 — pengembalian (dipakai -> selesai) + tindak lanjut bila rusak ---
  async returnPeminjaman(auth, id, input) {
    await requirePengelola(auth)
    const sql = getSql()
    const updated = await sql.begin(async (tx) => {
      const rows = (await tx`
        SELECT p.id, p.fasilitas_id, f.nama AS fasilitas_nama, p.peminjam_id,
               p.tanggal::text AS tanggal, p.jam_mulai::text AS jam_mulai,
               p.jam_selesai::text AS jam_selesai, p.keperluan, p.jumlah_orang,
               p.status, p.disetujui_oleh, p.catatan_pengelola, p.kondisi_kembali, p.created_at
        FROM peminjaman p
        LEFT JOIN fasilitas f ON f.id = p.fasilitas_id
        WHERE p.id = ${id} FOR UPDATE OF p`) as Array<PeminjamanRow>
      const row = rows[0]
      if (!row) return null
      if (row.status !== 'dipakai') {
        throw invalidTransition(
          `Peminjaman berstatus ${row.status} — hanya yang sedang dipakai yang bisa dikembalikan`,
        )
      }
      const rusak = isRusak(input.kondisi_kembali)
      const nowIso = new Date().toISOString()
      const updatedRows = (await tx`
        UPDATE peminjaman
        SET status = 'selesai', kondisi_kembali = ${input.kondisi_kembali}, updated_at = ${nowIso}
        WHERE id = ${id}
        RETURNING id, fasilitas_id, peminjam_id, tanggal::text AS tanggal,
                  jam_mulai::text AS jam_mulai, jam_selesai::text AS jam_selesai,
                  keperluan, jumlah_orang, status, disetujui_oleh, catatan_pengelola,
                  kondisi_kembali, created_at`) as Array<PeminjamanRow>
      // MEDIUM-2 (putaran 10): bebaskan reservasi ruangan — status
      // 'disetujui' tetap dihitung EXCLUDE (hanya 'menunggu'/'disetujui'
      // yang dihitung), jadi tanpa ini slot sisa hari yang sama tidak bisa
      // dipinjam lagi meski peminjaman sudah selesai. 'batal' adalah nilai
      // yang TIDAK dihitung EXCLUDE (CHECK room_reservations hanya
      // mengizinkan menunggu/disetujui/batal — tidak ada 'selesai').
      await tx`
        UPDATE room_reservations SET status = 'batal', updated_at = now()
        WHERE peminjaman_id = ${id} AND status IN ('menunggu', 'disetujui')`
      // LOW-4 (putaran 11): INSERT maintenance di bawah bisa kena 23P01
      // (EXCLUDE migrasi 017) bila slot itu sudah ada maintenance aktif —
      // mis. pengelola sudah menjadwalkan maintenance untuk slot yang sama
      // sebelum pengembalian rusak. Pengembalian TETAP sukses (peminjaman
      // selesai + reservasi dibatalkan + fasilitas dikunci `maintenance`);
      // maintenance yang bentrok dilewati dan dicatat di audit.
      // PENTING: INSERT dibungkus `tx.savepoint` — error query di dalam
      // `sql.begin` postgres.js MEMBATALKAN seluruh transaksi meski sudah
      // di-catch (tanpa savepoint, catch 23P01 lalu lanjut query = tx
      // abort + 23P01 tetap lolos ke pemanggil). Dengan savepoint, catch
      // memicu ROLLBACK TO SAVEPOINT dan tx lanjut normal.
      let maintenanceDilewati = false
      if (rusak) {
        // Fasilitas rusak: JANGAN tetap `tersedia` — kunci + catat maintenance.
        await tx`
          UPDATE fasilitas SET status = 'maintenance', updated_at = ${nowIso}
          WHERE id = ${row.fasilitas_id}`
        try {
          await tx.savepoint(async (sp) => {
            await sp`
              INSERT INTO jadwal_maintenance (fasilitas_id, tanggal, jam_mulai, jam_selesai, alasan, dibuat_oleh, status)
              VALUES (${row.fasilitas_id}, ${row.tanggal}, ${row.jam_mulai}, ${row.jam_selesai},
                      ${`Kondisi kembali: ${input.kondisi_kembali}`}, ${auth.userId}, 'aktif')`
          })
        } catch (e) {
          if ((e as { code?: string })?.code === '23P01') {
            // Slot sudah punya maintenance aktif — lewati, jangan gagalkan return.
            maintenanceDilewati = true
          } else {
            throw e
          }
        }
        const info = await resolvePeminjamInfo(tx, row.peminjam_id)
        await dispatchDomainEvent(asTx(tx), {
          type: 'PeminjamanKembaliRusak',
          peminjamanId: id,
          fasilitasNama: row.fasilitas_nama ?? '',
          kondisi: input.kondisi_kembali,
          peminjamNama: info.nama,
          actorId: auth.userId,
        })
      }
      // Audit ROOM_RETURNED ditulis SETELAH blok rusak supaya meta bisa
      // mencatat maintenance yang dilewati karena bentrok (LOW-4) — tetap
      // dalam tx yang sama, jadi tetap atomik dengan pengembalian.
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: 'ROOM_RETURNED',
        entity: 'peminjaman',
        entityId: id,
        meta: {
          dari: 'dipakai',
          ke: 'selesai',
          kondisi_kembali: input.kondisi_kembali,
          rusak,
          ...(maintenanceDilewati ? { maintenance_dilewati_bentrok: true } : {}),
        },
        sebelum: { status: 'dipakai' },
      })
      // Baca ulang lewat SELECT kanonik supaya respons membawa
      // peminjam_nama + riwayat (RETURNING di atas tidak me-resolve nama).
      if (!updatedRows[0]) return null
      return readPeminjamanDTO(tx, id, true)
    })
    return updated
  },

  // --- B10 — peminjam batalkan (menunggu/disetujui -> batal) ---
  async cancelPeminjaman(auth, id, input) {
    if (auth.activeRole !== 'mahasiswa' && auth.activeRole !== 'super_admin') {
      throw new AppError(403, 'FORBIDDEN', 'Hanya peminjam yang boleh membatalkan peminjaman ini')
    }
    const sql = getSql()
    const existing = await sql<Array<{ id: string; peminjam_id: string; status: string }>>`
      SELECT id, peminjam_id, status FROM peminjaman WHERE id = ${id} LIMIT 1`
    const row0 = existing[0]
    if (!row0) return null
    if (auth.activeRole === 'mahasiswa') {
      const own = await resolveMahasiswaId(auth.userId)
      if (!own || row0.peminjam_id !== own) return null
    }
    const updated = await sql.begin(async (tx) => {
      const rows = (await tx`
        SELECT p.id, p.fasilitas_id, f.nama AS fasilitas_nama, p.peminjam_id,
               p.tanggal::text AS tanggal, p.jam_mulai::text AS jam_mulai,
               p.jam_selesai::text AS jam_selesai, p.keperluan, p.jumlah_orang,
               p.status, p.disetujui_oleh, p.catatan_pengelola, p.kondisi_kembali, p.created_at
        FROM peminjaman p
        LEFT JOIN fasilitas f ON f.id = p.fasilitas_id
        WHERE p.id = ${id} FOR UPDATE OF p`) as Array<PeminjamanRow>
      const row = rows[0]
      if (!row) return null
      if (row.status !== 'menunggu' && row.status !== 'disetujui') {
        throw invalidTransition(
          `Peminjaman berstatus ${row.status} — hanya menunggu/disetujui yang bisa dibatalkan`,
        )
      }
      const nowIso = new Date().toISOString()
      const updatedRows = (await tx`
        UPDATE peminjaman
        SET status = 'batal', alasan_pembatalan = ${input.alasan_pembatalan ?? null}, updated_at = ${nowIso}
        WHERE id = ${id}
        RETURNING id, fasilitas_id, peminjam_id, tanggal::text AS tanggal,
                  jam_mulai::text AS jam_mulai, jam_selesai::text AS jam_selesai,
                  keperluan, jumlah_orang, status, disetujui_oleh, catatan_pengelola,
                  kondisi_kembali, created_at`) as Array<PeminjamanRow>
      // Lepas reservasi ruangan (EXCLUDE tidak lagi menghitungnya).
      await tx`
        UPDATE room_reservations SET status = 'batal' WHERE peminjaman_id = ${id}`
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: 'ROOM_BOOKING_CANCELLED',
        entity: 'peminjaman',
        entityId: id,
        meta: { dari: row.status, ke: 'batal', alasan_pembatalan: input.alasan_pembatalan ?? null },
        sebelum: { status: row.status },
      })
      await dispatchDomainEvent(asTx(tx), {
        type: 'PeminjamanDibatalkan',
        peminjamanId: id,
        fasilitasNama: row.fasilitas_nama ?? '',
        tanggal: row.tanggal,
        jamMulai: row.jam_mulai,
        jamSelesai: row.jam_selesai,
        olehPeminjam: true,
        actorId: auth.userId,
      })
      // Baca ulang lewat SELECT kanonik supaya respons membawa
      // peminjam_nama + riwayat (RETURNING di atas tidak me-resolve nama).
      if (!updatedRows[0]) return null
      return readPeminjamanDTO(tx, id, true)
    })
    return updated
  },

  // --- B11 — buat slot jadwal maintenance (pengelola saja) ---
  async createMaintenance(auth, fasilitasId, input) {
    await requirePengelola(auth)
    const sql = getSql()
    const facRows = await sql<Array<FasilitasRow>>`
      SELECT id, kode, nama, jenis, gedung, kapasitas, deskripsi, foto_url, status
      FROM fasilitas WHERE id = ${fasilitasId} LIMIT 1`
    if (!facRows[0]) return null
    const fac = facRows[0]
    // LOW-4 (putaran 10): tolak tanggal/jam lampau — sama seperti B05
    // (isPast, :129). Maintenance untuk slot yang sudah lewat tidak bermakna.
    if (isPast(input.tanggal, input.jam_mulai)) {
      throw validationError('Tidak bisa membuat jadwal maintenance untuk slot yang sudah lewat', [
        { field: 'tanggal', issue: 'slot sudah lewat' },
      ])
    }
    // Bentrok dengan reservasi aktif APA PUN (kuliah/peminjaman/event) -> 409
    // keras — maintenance tidak boleh menimpa jadwal yang sudah disetujui.
    const conflict = await findConflict(sql, fasilitasId, input.tanggal, input.jam_mulai, input.jam_selesai)
    if (conflict) {
      await throwRoomConflict(sql, fasilitasId, input.tanggal, input.jam_mulai, input.jam_selesai)
    }
    // Putaran 9, LOW-2: INSERT jadwal + audit MAINTENANCE_CREATED dalam SATU
    // transaksi — sebelumnya baris maintenance dibuat tanpa jejak audit
    // (satu-satunya mutasi Modul B tanpa audit). Entitas audit adalah baris
    // jadwal_maintenance itu sendiri (bukan fasilitas: B11 tidak mengubah
    // status fasilitas — slot maintenance bersifat sementara).
    // MEDIUM-3 (putaran 10): pre-check di atas check-then-act — dua
    // createMaintenance paralel bisa sama-sama lolos lalu INSERT tumpang
    // tindih. Karena itu: (a) RE-CHECK di dalam tx sebelum INSERT, dan
    // (b) backstop DB: EXCLUDE constraint tumpang tindih di
    // jadwal_maintenance (migrasi 017) — 23P01 dari INSERT ditangkap di
    // bawah dan dipetakan ke 409 + alternatives, bukan 500.
    let created: MaintenanceRow | null = null
    try {
      created = await sql.begin(async (tx) => {
        // Putaran 12 (SEDANG-1): B11 TIDAK PERNAH mengunci baris fasilitas —
        // re-check findConflict di dalam tx saja tidak cukup: B05 yang
        // sedang berjalan sudah memegang FOR UPDATE fasilitas, tapi B11
        // tidak ikut antre di lock itu, sehingga re-check B11 bisa membaca
        // (dan lolos) bersamaan dengan INSERT peminjaman B05. Kunci baris
        // fasilitas DULU (dengan lock_timeout 2 detik yang sama seperti
        // B05) — B05 dan B11 kini saling menunggu di lock yang sama, dan
        // yang kedua me-re-check sesudah yang pertama commit.
        await tx`SET LOCAL lock_timeout = '2s'`
        const facLocked = (await tx`
          SELECT id, status FROM fasilitas WHERE id = ${fasilitasId} FOR UPDATE`) as Array<{ id: string; status: string }>
        if (!facLocked[0]) throw notFound('Fasilitas')
        const conflictTx = await findConflict(tx, fasilitasId, input.tanggal, input.jam_mulai, input.jam_selesai)
        if (conflictTx) {
          await throwRoomConflict(tx, fasilitasId, input.tanggal, input.jam_mulai, input.jam_selesai)
        }
        const rows = (await tx`
          INSERT INTO jadwal_maintenance (fasilitas_id, tanggal, jam_mulai, jam_selesai, alasan, dibuat_oleh, status)
          VALUES (${fasilitasId}, ${input.tanggal}, ${input.jam_mulai}, ${input.jam_selesai},
                  ${input.alasan}, ${auth.userId}, 'aktif')
          RETURNING id, fasilitas_id, tanggal::text AS tanggal, jam_mulai::text AS jam_mulai,
                    jam_selesai::text AS jam_selesai, alasan, status, dibuat_oleh, created_at`) as unknown as MaintenanceRow[]
        const row = rows[0]
        if (!row) throw new Error('INSERT jadwal_maintenance tidak mengembalikan baris')
        await writeAudit(asAuditTx(tx), {
          actor: auth.userId,
          role: auth.activeRole,
          action: 'MAINTENANCE_CREATED',
          entity: 'jadwal_maintenance',
          entityId: row.id,
          meta: {
            fasilitas_id: fasilitasId,
            fasilitas_nama: fac.nama,
            tanggal: input.tanggal,
            jam_mulai: input.jam_mulai,
            jam_selesai: input.jam_selesai,
            alasan: input.alasan,
          },
          sebelum: { status_fasilitas: fac.status },
        })
        return row
      })
    } catch (e) {
      // Backstop EXCLUDE (migrasi 017): balapan yang lolos re-check di dalam
      // tx ditolak Postgres dengan 23P01 — tx sudah rollback, jadi bangun
      // 409 ramah + alternatives dari pool (bukan dari tx yang batal).
      if ((e as { code?: string })?.code === '23P01') {
        await throwRoomConflict(sql, fasilitasId, input.tanggal, input.jam_mulai, input.jam_selesai)
      }
      throw mapPgError(e)
    }
    return created ? toMaintenanceDTO(created) : null
  },

  // --- B13 — pulihkan status fasilitas (putaran 12, SEDANG-3) ---
  // B09 returnPeminjaman (rusak) mengunci fasilitas ke 'maintenance' dan
  // getAvailability memblokir semua slot selama status itu — tanpa endpoint
  // ini fasilitas tidak pernah bisa dipakai lagi lewat API. HANYA transisi
  // 'maintenance' -> 'tersedia' yang diizinkan: fasilitas 'tersedia' yang
  // di-PATCH ke 'tersedia' (no-op) ditolak 400 juga (bukan transisi), dan
  // 'nonaktif' tidak bisa dihidupkan lewat jalur ini (butuh keputusan
  // admin terpisah — sengaja tidak dibuka di H-1 final).
  async setFasilitasStatus(auth, fasilitasId, status) {
    await requirePengelola(auth)
    if (status !== 'tersedia') {
      throw validationError('Hanya transisi maintenance -> tersedia yang diizinkan lewat endpoint ini', [
        { field: 'status', issue: 'hanya nilai tersedia yang diterima' },
      ])
    }
    const sql = getSql()
    const updated = await sql.begin(async (tx) => {
      // Putaran 13 (item 8): batasi penantian lock — sama seperti B11/B05.
      await tx`SET LOCAL lock_timeout = '2s'`
      const rows = (await tx`
        SELECT id, kode, nama, jenis, gedung, kapasitas, deskripsi, foto_url, status
        FROM fasilitas WHERE id = ${fasilitasId} FOR UPDATE`) as Array<FasilitasRow>
      const row = rows[0]
      if (!row) return null
      if (row.status !== 'maintenance') {
        throw validationError(
          `Fasilitas berstatus ${row.status} — hanya fasilitas maintenance yang bisa dipulihkan ke tersedia`,
          [{ field: 'status', issue: `status saat ini ${row.status}` }],
        )
      }
      const nowIso = new Date().toISOString()
      const out = (await tx`
        UPDATE fasilitas SET status = 'tersedia', updated_at = ${nowIso}
        WHERE id = ${fasilitasId}
        RETURNING id, kode, nama, jenis, gedung, kapasitas, deskripsi, foto_url, status`) as Array<FasilitasRow>
      // Putaran 13 (item 9): pulih ke 'tersedia' JUGA membatalkan slot
      // maintenance AKTIF fasilitas ini — kalau tidak, slot maintenance
      // tetap memblokir kalender/B05/checkRoomConflict padahal fasilitas
      // sudah dinyatakan tersedia. Pilihan: status = 'batal' (enum
      // maintenance_status_enum = ('aktif','batal') — konsisten dengan
      // skema); deleted_at TIDAK dipakai (itu soft-delete baris, bukan
      // pembatalan slot).
      const batal = (await tx`
        UPDATE jadwal_maintenance SET status = 'batal', updated_at = now()
        WHERE fasilitas_id = ${fasilitasId} AND status = 'aktif' AND deleted_at IS NULL
        RETURNING id`) as Array<{ id: string }>
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: 'FACILITY_STATUS_RESTORED',
        entity: 'fasilitas',
        entityId: fasilitasId,
        meta: { dari: 'maintenance', ke: 'tersedia', maintenance_dibatalkan: batal.length },
        sebelum: { status: 'maintenance' },
      })
      return out[0] ? toFasilitasDTO(out[0]) : null
    }).catch((e) => {
      // Putaran 13 (item 8): 55P03 (lock_timeout habis) -> 503 retryable
      // via mapPgError (onError global tidak memetakan kode PG).
      throw mapPgError(e)
    })
    return updated
  },

  // --- B12 — riwayat pemakaian fasilitas ---
  async listRiwayat(_auth, fasilitasId, query) {
    const sql = getSql()
    const facRows = await sql<Array<{ id: string }>>`
      SELECT id FROM fasilitas WHERE id = ${fasilitasId} LIMIT 1`
    if (!facRows[0]) return null
    return queryPeminjamanList({
      status: query.status,
      fasilitasId,
      page: query.page,
      perPage: query.perPage,
    })
  },
}

// Re-export tipe kontrak supaya pemanggil service tidak perlu mengimpor routes.
export type { FacilityService, ServiceAuth }
export type { FasilitasDTO, PeminjamanDTO, AvailabilityDTO, MaintenanceDTO }
