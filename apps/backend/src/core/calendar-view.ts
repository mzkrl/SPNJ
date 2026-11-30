// SuperPNJ — core/calendar-view.ts — kalender terpadu + dashboard + pencarian
// global + cek bentrok (C06–C08, C12; panduan §2j butir 5, §3.1).
//
// - KALENDER (C07) BUKAN tabel — satu query gabungan UNION ALL (jadwal kuliah
//   + peminjaman disetujui/dipakai + event publikasi/berlangsung + maintenance
//   aktif). `buildCalendarQuery` murni (string + values) supaya bisa diuji
//   tanpa DB; `getCalendar` hanya mengeksekusinya lewat `sql.unsafe`.
// - DASHBOARD (C06) agregasi read-only: SATU query per sumber (kuliah hari
//   ini, tugas <48 jam, pengumuman terbaru, pengajuan saya, event minggu ini,
//   notifikasi + unread-count), dijalankan paralel (Promise.all) lalu digabung
//   di service. BUKAN N+1 per widget.
// - PENCARIAN GLOBAL (C12): satu query per sumber (jadwal, tugas, pengumuman,
//   fasilitas, event, organisasi), masing-masing LIMIT 5 — semua dalam lingkup
//   peran pemanggil.
// - CEK BENTROK (C08): SATU query ke `room_reservations` (tabel bersama +
//   EXCLUDE, D-5) — penentu bentrok adalah constraint, pre-check ini hanya
//   untuk pesan ramah + `alternatives[]` (panduan §2j butir 2).
//
// LINGKUP PERAN (P0-02, §2d) — diterapkan di SEMUA query baca di file ini:
// - mahasiswa: kelasnya sendiri + peminjamannya sendiri; event/maintenance publik.
// - dosen: kelas yang diajar/diampu wali + tugas yang dibuatnya.
// - admin_jurusan: kelas & peminjaman dengan prodi yang sama (prodi diambil
//   dari baris dosen/staf user itu; bila tidak ketemu → lingkup KOSONG,
//   default-deny — JANGAN fallback ke "semua").
// - pengelola_fasilitas / super_admin: semua (pengelola memang mengurus semua fasilitas).
// - pengurus_ormawa / panitia_event: event + maintenance publik + peminjaman
//   sendiri (bila juga mahasiswa); tanpa kelas.
// - pengumuman sasaran 'jurusan' ditampilkan ke SEMUA login (paritas A09:
//   `listPengumuman` memakai `sasaran_type IN ('kampus', 'jurusan')` tanpa
//   pencocokan sasaran_id — sasaran_id jurusan di seed hanya UUID kelas
//   pertama jurusan itu ("identitas jurusan"), BUKAN kelas pemanggil, jadi
//   tidak bisa dicocokkan ke lingkup kelas. Dashboard/pencarian menampilkan
//   himpunan yang sama dengan halaman Jurusan — tanpa eksposur baru.
//   (Walkthrough 28 Nov 2026 #17: sebelum ini C06 hanya memakai 'kampus' +
//   'kelas', padahal SEMUA pengumuman seed adalah 'jurusan' — dashboard
//   selalu "Belum ada pengumuman".)
// - pekan 'ganjil'/'genap' pada jadwal_kuliah TIDAK dihitung (semua pekan
//   dianggap mingguan) — materialisasi per pekan adalah pekerjaan modul A.

import { Elysia, t } from 'elysia'
import { auth, type Role } from './auth'
import { getSql } from './db'
import { AppError } from '../errors'
import {
  ConflictsResponse,
  Dashboard,
  DataEnvelope,
  SearchResponse,
} from '../lib/response-schemas'

// --- Skema respons C07 lokal (walkthrough 28 Nov 2026, #4) ---
// Frontend (routes/academic/shared.tsx JENIS_META + KalenderPage.tsx:162)
// membaca `item.jenis` dengan nilai 'jadwal_kuliah' | 'peminjaman' |
// 'event' | 'maintenance'. Backend selama ini hanya mengembalikan `sumber`
// ('jadwal' | 'peminjaman' | 'event' | 'maintenance') — `it.jenis` selalu
// undefined sehingga semua badge tampil "Jenis tidak diketahui".
// Perbaikan ADITIF di sumber (file ini): tiap item membawa `jenis` dengan
// nilai kontrak frontend, `sumber` TETAP dipertahankan (kompatibel).
// Skema didefinisikan lokal di sini karena lib/response-schemas.ts di luar
// modul yang boleh diubah — dan validasi respons Elysia itu ketat: field
// yang tidak ada di skema DIHAPUS dari respons HTTP (lihat header dto
// academia), jadi `jenis` wajib ada di skema route ini, bukan hanya di handler.
const CalendarJenis = t.Union([
  t.Literal('jadwal_kuliah'),
  t.Literal('peminjaman'),
  t.Literal('event'),
  t.Literal('maintenance'),
])
const CalendarNullableString = t.Union([t.String(), t.Null()])
const CalendarItemWithJenis = t.Object({
  sumber: t.String(),
  jenis: CalendarJenis,
  id: t.String(),
  judul: CalendarNullableString,
  tanggal: CalendarNullableString,
  jam_mulai: CalendarNullableString,
  jam_selesai: CalendarNullableString,
  fasilitas_id: CalendarNullableString,
  fasilitas_nama: CalendarNullableString,
  kelas_id: CalendarNullableString,
  kelas_nama: CalendarNullableString,
  status: CalendarNullableString,
  referensi_id: CalendarNullableString,
})
const CalendarResponseWithJenis = t.Object({
  data: t.Array(CalendarItemWithJenis),
  meta: t.Object({
    dari: t.String(),
    sampai: t.String(),
    total: t.Integer(),
  }),
})

/** Executor query berparameter — `sql.unsafe(text, values)` di produksi. */
export type SqlExec = (text: string, values: unknown[]) => Promise<Array<Record<string, unknown>>>

const execDefault: SqlExec = (text, values) =>
  getSql().unsafe(text, values as never[]) as Promise<Array<Record<string, unknown>>>

export interface CalendarScope {
  role: Role
  userId: string
  mahasiswaId: string | null
  kelasIds: string[]
  dosenId: string | null
  /** Prodi admin jurusan (dari baris dosen/staf). null = tidak ketemu = lingkup kosong. */
  prodi: string | null
  canSeeAll: boolean
}

/** Tanggal hari ini (YYYY-MM-DD) di Asia/Jakarta. */
export function todayJakarta(d = new Date()): string {
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })
}

/** Nama hari Indonesia untuk tanggal YYYY-MM-DD. Perhatian: bisa "Minggu"
 * (hari libur, tidak ada di hari_enum Senin–Sabtu) — pemanggil TIDAK BOLEH
 * meng-bind hasilnya ke kolom hari_enum. */
export function hariIndonesia(tanggal: string): string {
  const name = new Intl.DateTimeFormat('id-ID', { weekday: 'long', timeZone: 'Asia/Jakarta' }).format(
    new Date(`${tanggal}T12:00:00+07:00`),
  )
  return name.charAt(0).toUpperCase() + name.slice(1)
}

function addDays(tanggal: string, n: number): string {
  const d = new Date(`${tanggal}T12:00:00+07:00`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function validDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false
  const d = new Date(`${s}T12:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

function toTanggal(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (typeof v === 'string') return v.slice(0, 10)
  return null
}

function toJam(v: unknown): string | null {
  return typeof v === 'string' ? v.slice(0, 5) : null
}

// ---------------------------------------------------------------------------
// Lingkup peran (resolve sekali per request, dipakai semua query)
// ---------------------------------------------------------------------------

export async function resolveScope(exec: SqlExec, userId: string, role: Role): Promise<CalendarScope> {
  const scope: CalendarScope = {
    role,
    userId,
    mahasiswaId: null,
    kelasIds: [],
    dosenId: null,
    prodi: null,
    canSeeAll: role === 'super_admin' || role === 'pengelola_fasilitas',
  }
  const mhs = await exec(`SELECT id, kelas_id, prodi FROM mahasiswa WHERE user_id = $1`, [userId])
  if (mhs[0]) {
    scope.mahasiswaId = String(mhs[0].id)
    scope.kelasIds = [String(mhs[0].kelas_id)]
    scope.prodi = typeof mhs[0].prodi === 'string' ? mhs[0].prodi : null
  }
  const dsn = await exec(`SELECT id, prodi FROM dosen WHERE user_id = $1`, [userId])
  if (dsn[0]) {
    scope.dosenId = String(dsn[0].id)
    if (!scope.prodi && typeof dsn[0].prodi === 'string') scope.prodi = dsn[0].prodi
    const kelas = await exec(
      `SELECT DISTINCT kelas_id AS id FROM jadwal_kuliah WHERE dosen_id = $1
       UNION SELECT id FROM kelas WHERE wali_kelas_id = $1`,
      [scope.dosenId],
    )
    scope.kelasIds = [...new Set([...scope.kelasIds, ...kelas.map((r) => String(r.id))])]
  }
  if (role === 'admin_jurusan') {
    if (!scope.prodi) {
      const staf = await exec(`SELECT unit FROM staf WHERE user_id = $1`, [userId])
      if (staf[0] && typeof staf[0].unit === 'string') scope.prodi = staf[0].unit
    }
    if (scope.prodi) {
      const kelas = await exec(`SELECT id FROM kelas WHERE prodi = $1 AND deleted_at IS NULL`, [scope.prodi])
      scope.kelasIds = kelas.map((r) => String(r.id))
    } else {
      scope.kelasIds = [] // prodi admin tidak ketemu → default-deny
    }
  }
  return scope
}

// ---------------------------------------------------------------------------
// C07 — Kalender terpadu (UNION ALL, bukan tabel)
// ---------------------------------------------------------------------------

export interface CalendarQueryOpts {
  dari: string
  sampai: string
  fasilitasId?: string | null
  kelasId?: string | null
  scope: CalendarScope
}

/**
 * Bangun SATU query UNION ALL kalender. Posisi parameter TETAP supaya semua
 * cabang memakai $ yang sama:
 *   $1 dari, $2 sampai, $3 canSeeAll, $4 kelasIds, $5 fasilitasId,
 *   $6 kelasId, $7 mahasiswaId, $8 prodi
 * Cabang jadwal memakai generate_series: pola mingguan (hari_enum) dipetakan
 * ke tanggal konkret lewat isodow — tanpa tabel kalender, tanpa materialisasi
 * di aplikasi.
 */
export function buildCalendarQuery(opts: CalendarQueryOpts): { text: string; values: unknown[] } {
  const values: unknown[] = [
    opts.dari,
    opts.sampai,
    opts.scope.canSeeAll,
    opts.scope.kelasIds,
    opts.fasilitasId ?? null,
    opts.kelasId ?? null,
    opts.scope.mahasiswaId,
    opts.scope.prodi,
  ]
  const jadwal = `
    SELECT 'jadwal' AS sumber, j.id::text AS id, mk.nama AS judul,
      d::date AS tanggal, j.jam_mulai::text AS jam_mulai, j.jam_selesai::text AS jam_selesai,
      j.ruangan_id AS fasilitas_id, f.nama AS fasilitas_nama,
      j.kelas_id AS kelas_id, k.nama AS kelas_nama, j.status::text AS status, j.id AS referensi_id
    FROM generate_series($1::date, $2::date, interval '1 day') AS d
    JOIN jadwal_kuliah j
      ON j.hari = (CASE extract(isodow FROM d)
        WHEN 1 THEN 'Senin' WHEN 2 THEN 'Selasa' WHEN 3 THEN 'Rabu'
        WHEN 4 THEN 'Kamis' WHEN 5 THEN 'Jumat' WHEN 6 THEN 'Sabtu' END)::hari_enum
    JOIN mata_kuliah mk ON mk.id = j.mata_kuliah_id
    JOIN kelas k ON k.id = j.kelas_id
    LEFT JOIN fasilitas f ON f.id = j.ruangan_id
    WHERE j.status = 'aktif' AND j.deleted_at IS NULL
      AND ($3::boolean OR j.kelas_id = ANY($4::uuid[]))
      AND ($5::uuid IS NULL OR j.ruangan_id = $5)
      AND ($6::uuid IS NULL OR j.kelas_id = $6)`
  const peminjaman = `
    SELECT 'peminjaman' AS sumber, p.id::text AS id, f.nama AS judul,
      p.tanggal AS tanggal, p.jam_mulai::text AS jam_mulai, p.jam_selesai::text AS jam_selesai,
      p.fasilitas_id AS fasilitas_id, f.nama AS fasilitas_nama,
      m.kelas_id AS kelas_id, k.nama AS kelas_nama, p.status::text AS status, p.id AS referensi_id
    FROM peminjaman p
    JOIN fasilitas f ON f.id = p.fasilitas_id
    JOIN mahasiswa m ON m.id = p.peminjam_id
    LEFT JOIN kelas k ON k.id = m.kelas_id
    WHERE p.tanggal BETWEEN $1::date AND $2::date
      AND p.status IN ('disetujui', 'dipakai')
      AND ($3::boolean OR p.peminjam_id = $7 OR m.prodi = $8)
      AND ($5::uuid IS NULL OR p.fasilitas_id = $5)
      AND ($6::uuid IS NULL OR m.kelas_id = $6)`
  const event = `
    SELECT 'event' AS sumber, e.id::text AS id, e.judul AS judul,
      e.tanggal AS tanggal, e.jam_mulai::text AS jam_mulai, e.jam_selesai::text AS jam_selesai,
      e.ruangan_id AS fasilitas_id, f.nama AS fasilitas_nama,
      NULL::uuid AS kelas_id, NULL::text AS kelas_nama, e.status::text AS status, e.id AS referensi_id
    FROM event e
    LEFT JOIN fasilitas f ON f.id = e.ruangan_id
    WHERE e.tanggal BETWEEN $1::date AND $2::date
      AND e.status IN ('publikasi', 'berlangsung') AND e.deleted_at IS NULL
      AND ($5::uuid IS NULL OR e.ruangan_id = $5)`
  const maintenance = `
    SELECT 'maintenance' AS sumber, jm.id::text AS id, ('Maintenance: ' || f.nama) AS judul,
      jm.tanggal AS tanggal, jm.jam_mulai::text AS jam_mulai, jm.jam_selesai::text AS jam_selesai,
      jm.fasilitas_id AS fasilitas_id, f.nama AS fasilitas_nama,
      NULL::uuid AS kelas_id, NULL::text AS kelas_nama, jm.status::text AS status, jm.id AS referensi_id
    FROM jadwal_maintenance jm
    JOIN fasilitas f ON f.id = jm.fasilitas_id
    WHERE jm.tanggal BETWEEN $1::date AND $2::date
      AND jm.status = 'aktif' AND jm.deleted_at IS NULL
      AND ($5::uuid IS NULL OR jm.fasilitas_id = $5)`
  const text = `(${jadwal}) UNION ALL (${peminjaman}) UNION ALL (${event}) UNION ALL (${maintenance})
    ORDER BY tanggal, jam_mulai, sumber`
  return { text, values }
}

export interface CalendarItem {
  sumber: string
  /** Jenis kontrak frontend (JENIS_META): 'jadwal_kuliah' untuk sumber
   *  'jadwal', selain itu sama dengan `sumber`. */
  jenis: CalendarJenis
  id: string
  judul: string | null
  tanggal: string | null
  jam_mulai: string | null
  jam_selesai: string | null
  fasilitas_id: string | null
  fasilitas_nama: string | null
  kelas_id: string | null
  kelas_nama: string | null
  status: string | null
  referensi_id: string | null
}

export function validateCalendarRange(dari: string | undefined, sampai: string | undefined): { dari: string; sampai: string } {
  const today = todayJakarta()
  const d = dari ?? today
  const s = sampai ?? addDays(today, 6)
  if (!validDate(d) || !validDate(s)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Filter tanggal harus format YYYY-MM-DD yang valid.')
  }
  if (d > s) {
    throw new AppError(400, 'VALIDATION_ERROR', '`dari` tidak boleh sesudah `sampai`.')
  }
  const days = Math.round((new Date(`${s}T12:00:00Z`).getTime() - new Date(`${d}T12:00:00Z`).getTime()) / 86400000) + 1
  if (days > 31) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Rentang kalender maksimal 31 hari.')
  }
  return { dari: d, sampai: s }
}

/** Jenis kalender kontrak frontend (JENIS_META di routes/academic/shared.tsx). */
export type CalendarJenis = 'jadwal_kuliah' | 'peminjaman' | 'event' | 'maintenance'

/** `sumber` (nilai UNION ALL) -> `jenis` (kontrak frontend JENIS_META).
 *  Hanya 'jadwal' yang berubah nama ('jadwal_kuliah'); sisanya identik. */
const JENIS_DARI_SUMBER: Record<string, CalendarJenis> = {
  jadwal: 'jadwal_kuliah',
  peminjaman: 'peminjaman',
  event: 'event',
  maintenance: 'maintenance',
}

export async function getCalendar(
  exec: SqlExec,
  opts: { dari?: string; sampai?: string; fasilitasId?: string | null; kelasId?: string | null; scope: CalendarScope },
): Promise<{ items: CalendarItem[]; dari: string; sampai: string }> {
  const { dari, sampai } = validateCalendarRange(opts.dari, opts.sampai)
  const { text, values } = buildCalendarQuery({ dari, sampai, fasilitasId: opts.fasilitasId, kelasId: opts.kelasId, scope: opts.scope })
  const rows = await exec(text, values)
  return {
    items: rows.map((r) => ({
      sumber: String(r.sumber),
      // Fallback 'event' tidak terjangkau: UNION ALL hanya menghasilkan
      // keempat sumber di atas. Dipakai supaya tipe tetap CalendarJenis.
      jenis: JENIS_DARI_SUMBER[String(r.sumber)] ?? 'event',
      id: String(r.id),
      judul: typeof r.judul === 'string' ? r.judul : null,
      tanggal: toTanggal(r.tanggal),
      jam_mulai: toJam(r.jam_mulai),
      jam_selesai: toJam(r.jam_selesai),
      fasilitas_id: r.fasilitas_id ? String(r.fasilitas_id) : null,
      fasilitas_nama: typeof r.fasilitas_nama === 'string' ? r.fasilitas_nama : null,
      kelas_id: r.kelas_id ? String(r.kelas_id) : null,
      kelas_nama: typeof r.kelas_nama === 'string' ? r.kelas_nama : null,
      status: typeof r.status === 'string' ? r.status : null,
      referensi_id: r.referensi_id ? String(r.referensi_id) : null,
    })),
    dari,
    sampai,
  }
}

// ---------------------------------------------------------------------------
// C08 — Cek bentrok (pre-check; penentu tetap EXCLUDE di room_reservations)
// ---------------------------------------------------------------------------

export interface ConflictHit {
  sumber: 'peminjaman' | 'event' | 'jadwal'
  label: string
  jam_mulai: string | null
  jam_selesai: string | null
}

export async function checkConflicts(
  exec: SqlExec,
  opts: { fasilitasId: string; tanggal: string; jamMulai: string; jamSelesai: string; excludePeminjamanId?: string | null },
): Promise<{ bentrok: boolean; penabrak: ConflictHit[]; alternatives: Array<{ tanggal: string; jam_mulai: string; jam_selesai: string }> }> {
  if (!UUID_RE.test(opts.fasilitasId) || !validDate(opts.tanggal) || !TIME_RE.test(opts.jamMulai) || !TIME_RE.test(opts.jamSelesai)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Parameter cek bentrok tidak valid (fasilitas_id UUID, tanggal YYYY-MM-DD, jam HH:mm).')
  }
  if (opts.jamMulai >= opts.jamSelesai) {
    throw new AppError(400, 'VALIDATION_ERROR', '`jam_mulai` harus sebelum `jam_selesai`.')
  }
  const startAt = `${opts.tanggal}T${opts.jamMulai}:00+07:00`
  const endAt = `${opts.tanggal}T${opts.jamSelesai}:00+07:00`
  const overlap = async (start: string, end: string) =>
    exec(
      `SELECT rr.id, rr.peminjaman_id, rr.event_id, rr.class_session_id,
              rr.start_at, rr.end_at,
              p.keperluan AS peminjaman_label, f.nama AS fasilitas_nama,
              e.judul AS event_judul
       FROM room_reservations rr
       LEFT JOIN peminjaman p ON p.id = rr.peminjaman_id
       LEFT JOIN fasilitas f ON f.id = rr.room_id
       LEFT JOIN event e ON e.id = rr.event_id
       WHERE rr.room_id = $1 AND rr.status IN ('menunggu', 'disetujui')
         AND tstzrange(rr.start_at, rr.end_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')
         AND ($4::uuid IS NULL OR rr.peminjaman_id IS DISTINCT FROM $4)`,
      [opts.fasilitasId, start, end, opts.excludePeminjamanId ?? null],
    )
  const rows = await overlap(startAt, endAt)
  const penabrak: ConflictHit[] = rows.map((r) => {
    const jamMulai = r.start_at instanceof Date ? r.start_at.toISOString().slice(11, 16) : null
    const jamSelesai = r.end_at instanceof Date ? r.end_at.toISOString().slice(11, 16) : null
    if (r.peminjaman_id) {
      return { sumber: 'peminjaman', label: `Peminjaman ${String(r.fasilitas_nama ?? '')} (${String(r.peminjaman_label ?? '')})`.trim(), jam_mulai: jamMulai, jam_selesai: jamSelesai }
    }
    if (r.event_id) {
      return { sumber: 'event', label: `Event ${String(r.event_judul ?? '')}`.trim(), jam_mulai: jamMulai, jam_selesai: jamSelesai }
    }
    return { sumber: 'jadwal', label: `Jadwal kuliah (sesi ${String(r.class_session_id ?? '').slice(0, 8)})`, jam_mulai: jamMulai, jam_selesai: jamSelesai }
  })
  // alternatives[]: slot yang sama durasinya, mulai saat slot yang diminta
  // selesai (+60/+120 menit), lalu besok di jam yang sama. Dicek ulang dengan
  // query bentrok yang sama — hanya yang benar-benar kosong yang dikembalikan.
  // Aritmetika dalam menit lokal (HH:mm), BUKAN Date/toISOString — supaya jam
  // alternatif tetap WIB, bukan UTC.
  const alternatives: Array<{ tanggal: string; jam_mulai: string; jam_selesai: string }> = []
  if (penabrak.length > 0) {
    const toMin = (hhmm: string): number => {
      const [h, m] = hhmm.split(':').map(Number)
      return h * 60 + m
    }
    const toJam = (mins: number): string =>
      `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
    const durMin = toMin(opts.jamSelesai) - toMin(opts.jamMulai)
    const endMin = toMin(opts.jamSelesai)
    const candidates: Array<{ tanggal: string; jam_mulai: string; jam_selesai: string }> = [
      { tanggal: opts.tanggal, jam_mulai: toJam(endMin), jam_selesai: toJam(endMin + durMin) },
      { tanggal: opts.tanggal, jam_mulai: toJam(endMin + 60), jam_selesai: toJam(endMin + 60 + durMin) },
      { tanggal: opts.tanggal, jam_mulai: toJam(endMin + 120), jam_selesai: toJam(endMin + 120 + durMin) },
      { tanggal: addDays(opts.tanggal, 1), jam_mulai: opts.jamMulai, jam_selesai: opts.jamSelesai },
    ]
    for (const c of candidates) {
      if (alternatives.length >= 3) break
      // Jangan tawarkan slot yang melewati tengah malam.
      if (toMin(c.jam_selesai) > 24 * 60 || toMin(c.jam_mulai) >= 24 * 60) continue
      const clash = await overlap(`${c.tanggal}T${c.jam_mulai}:00+07:00`, `${c.tanggal}T${c.jam_selesai}:00+07:00`)
      if (clash.length === 0) {
        alternatives.push({ tanggal: c.tanggal, jam_mulai: c.jam_mulai, jam_selesai: c.jam_selesai })
      }
    }
  }
  return { bentrok: penabrak.length > 0, penabrak, alternatives }
}

// ---------------------------------------------------------------------------
// C06 — Dashboard Hari Ini (satu query per sumber, gabung di service)
// ---------------------------------------------------------------------------

export interface Dashboard {
  tanggal: string
  kuliah_hari_ini: Array<Record<string, unknown>>
  tugas_mendesak: Array<Record<string, unknown>>
  pengumuman_terbaru: Array<Record<string, unknown>>
  pengajuan_saya: Array<Record<string, unknown>>
  event_minggu_ini: Array<Record<string, unknown>>
  notifikasi_terbaru: Array<Record<string, unknown>>
  unread_count: number
}

/**
 * Enam sumber, masing-masing TEPAT SATU query — kecuali sumber yang tidak
 * berlaku untuk peran itu (dikembalikan [] tanpa query). Dijalankan paralel,
 * digabung di sini (bukan N+1 per widget).
 */
export async function getDashboard(exec: SqlExec, scope: CalendarScope, now = new Date()): Promise<Dashboard> {
  const today = todayJakarta(now)
  const hari = hariIndonesia(today)
  const in48h = new Date(now.getTime() + 48 * 3600 * 1000).toISOString()
  const nowIso = now.toISOString()
  const mingguDepan = addDays(today, 6)

  // 1 — kuliah hari ini (kelas dalam lingkup; canSeeAll = semua kelas).
  // Hari Minggu tidak ada kuliah: hari_enum hanya Senin–Sabtu, jadi "Minggu"
  // TIDAK BOLEH di-bind ke j.hari — Postgres menolaknya (invalid input value
  // for enum hari_enum) dan dashboard 500 setiap hari Minggu (CI 29 Nov 2026:
  // 5 dari 7 fail). Di hari Minggu kembalikan [] tanpa query.
  let qKuliah: Promise<Array<Record<string, unknown>>> = Promise.resolve([])
  if (hari !== 'Minggu') {
    qKuliah = exec(
      `SELECT j.id, mk.nama AS mata_kuliah, k.nama AS kelas, f.nama AS ruangan,
            j.jam_mulai::text AS jam_mulai, j.jam_selesai::text AS jam_selesai, j.status::text AS status
     FROM jadwal_kuliah j
     JOIN mata_kuliah mk ON mk.id = j.mata_kuliah_id
     JOIN kelas k ON k.id = j.kelas_id
     LEFT JOIN fasilitas f ON f.id = j.ruangan_id
     WHERE j.status = 'aktif' AND j.deleted_at IS NULL AND j.hari = $1
       AND ($2::boolean OR j.kelas_id = ANY($3::uuid[]))
     ORDER BY j.jam_mulai`,
      [hari, scope.canSeeAll, scope.kelasIds],
    )
  }

  // 2 — tugas mendesak <48 jam (mahasiswa: yang belum dikerjakan; dosen: yang dibuatnya).
  let qTugas: Promise<Array<Record<string, unknown>>> = Promise.resolve([])
  if (scope.mahasiswaId) {
    qTugas = exec(
      `SELECT t.id, t.judul, mk.nama AS mata_kuliah, t.deadline, ts.status::text AS status
       FROM tugas t
       JOIN mata_kuliah mk ON mk.id = t.mata_kuliah_id
       JOIN tugas_status ts ON ts.tugas_id = t.id AND ts.mahasiswa_id = $1
       WHERE t.deleted_at IS NULL AND ts.status = 'belum'
         AND t.deadline > $2::timestamptz AND t.deadline <= $3::timestamptz
       ORDER BY t.deadline LIMIT 10`,
      [scope.mahasiswaId, nowIso, in48h],
    )
  } else if (scope.dosenId) {
    qTugas = exec(
      `SELECT t.id, t.judul, mk.nama AS mata_kuliah, t.deadline
       FROM tugas t JOIN mata_kuliah mk ON mk.id = t.mata_kuliah_id
       WHERE t.deleted_at IS NULL AND t.dibuat_oleh = $1
         AND t.deadline > $2::timestamptz AND t.deadline <= $3::timestamptz
       ORDER BY t.deadline LIMIT 10`,
      [scope.dosenId, nowIso, in48h],
    )
  }

  // 3 — pengumuman terbaru (sasaran kampus + jurusan + kelas dalam lingkup;
  // 'jurusan' tanpa pencocokan sasaran_id, paritas A09 — lihat header file).
  const qPengumuman = exec(
    `SELECT id, judul, isi, sasaran_type::text AS sasaran_type, prioritas::text AS prioritas, created_at
     FROM pengumuman
     WHERE deleted_at IS NULL
       AND (sasaran_type = 'kampus' OR sasaran_type = 'jurusan' OR (sasaran_type = 'kelas' AND sasaran_id = ANY($1::uuid[])))
     ORDER BY created_at DESC LIMIT 5`,
    [scope.kelasIds],
  )

  // 4 — pengajuan saya (mahasiswa: peminjaman sendiri; pengelola: antrean
  // menunggu; admin jurusan: peminjaman prodi-nya; peran lain: kosong).
  let qPengajuan: Promise<Array<Record<string, unknown>>> = Promise.resolve([])
  if (scope.mahasiswaId && scope.role === 'mahasiswa') {
    qPengajuan = exec(
      `SELECT p.id, f.nama AS fasilitas, p.tanggal, p.jam_mulai::text AS jam_mulai,
              p.jam_selesai::text AS jam_selesai, p.status::text AS status, p.created_at
       FROM peminjaman p JOIN fasilitas f ON f.id = p.fasilitas_id
       WHERE p.peminjam_id = $1 ORDER BY p.created_at DESC LIMIT 5`,
      [scope.mahasiswaId],
    )
  } else if (scope.role === 'pengelola_fasilitas' || scope.canSeeAll) {
    qPengajuan = exec(
      `SELECT p.id, f.nama AS fasilitas, p.tanggal, p.jam_mulai::text AS jam_mulai,
              p.jam_selesai::text AS jam_selesai, p.status::text AS status, p.created_at
       FROM peminjaman p JOIN fasilitas f ON f.id = p.fasilitas_id
       WHERE p.status = 'menunggu' ORDER BY p.created_at DESC LIMIT 5`,
      [],
    )
  } else if (scope.role === 'admin_jurusan' && scope.prodi) {
    qPengajuan = exec(
      `SELECT p.id, f.nama AS fasilitas, p.tanggal, p.jam_mulai::text AS jam_mulai,
              p.jam_selesai::text AS jam_selesai, p.status::text AS status, p.created_at
       FROM peminjaman p JOIN fasilitas f ON f.id = p.fasilitas_id
       JOIN mahasiswa m ON m.id = p.peminjam_id
       WHERE m.prodi = $1 ORDER BY p.created_at DESC LIMIT 5`,
      [scope.prodi],
    )
  }

  // 5 — event minggu ini (publikasi/berlangsung) + hitungan pendaftar dari
  // v_event_kuota (sama seperti listEvents E01: terdaftar + hadir memakan
  // kuota; frontend Dashboard menampilkan "terdaftar / kuota").
  const qEvent = exec(
    `SELECT e.id, e.judul, e.tanggal, e.jam_mulai::text AS jam_mulai, e.jam_selesai::text AS jam_selesai,
            e.kuota, e.status::text AS status,
            COALESCE(v.terdaftar, 0)::int AS terdaftar, COALESCE(v.hadir, 0)::int AS hadir
     FROM event e
     LEFT JOIN v_event_kuota v ON v.event_id = e.id
     WHERE e.tanggal BETWEEN $1::date AND $2::date
       AND e.status IN ('publikasi', 'berlangsung') AND e.deleted_at IS NULL
     ORDER BY e.tanggal, e.jam_mulai LIMIT 5`,
    [today, mingguDepan],
  )

  // 6 — notifikasi terbaru + unread-count dalam SATU query (window COUNT).
  const qNotif = exec(
    `SELECT id, judul, isi, tipe::text AS tipe, referensi_modul::text AS referensi_modul,
            referensi_id, sudah_dibaca, created_at,
            count(*) FILTER (WHERE sudah_dibaca = FALSE) OVER () AS unread_count
     FROM notifikasi WHERE user_id = $1 ORDER BY created_at DESC LIMIT 5`,
    [scope.userId],
  )

  const [kuliah, tugas, pengumuman, pengajuan, events, notif] = await Promise.all([
    qKuliah,
    qTugas,
    qPengumuman,
    qPengajuan,
    qEvent,
    qNotif,
  ])

  const mapRows = (rows: Array<Record<string, unknown>>) =>
    rows.map((r) => {
      const out: Record<string, unknown> = { ...r }
      if (r.created_at instanceof Date) out.created_at = r.created_at.toISOString()
      if (r.deadline instanceof Date) out.deadline = r.deadline.toISOString()
      if (r.tanggal !== undefined) out.tanggal = toTanggal(r.tanggal)
      if (typeof r.jam_mulai === 'string') out.jam_mulai = r.jam_mulai.slice(0, 5)
      if (typeof r.jam_selesai === 'string') out.jam_selesai = r.jam_selesai.slice(0, 5)
      return out
    })

  const unreadCount = notif[0] ? Number(notif[0].unread_count ?? 0) : 0
  const notifRows = notif.map((r) => {
    const { unread_count: _u, ...rest } = r
    return rest
  })

  return {
    tanggal: today,
    kuliah_hari_ini: mapRows(kuliah),
    tugas_mendesak: mapRows(tugas),
    pengumuman_terbaru: mapRows(pengumuman),
    pengajuan_saya: mapRows(pengajuan),
    event_minggu_ini: mapRows(events),
    notifikasi_terbaru: mapRows(notifRows),
    unread_count: unreadCount,
  }
}

// ---------------------------------------------------------------------------
// C12 — Pencarian global (hanya dalam lingkup peran; LIMIT 5 per sumber)
// ---------------------------------------------------------------------------

export interface SearchResults {
  q: string
  jadwal: Array<Record<string, unknown>>
  tugas: Array<Record<string, unknown>>
  pengumuman: Array<Record<string, unknown>>
  fasilitas: Array<Record<string, unknown>>
  event: Array<Record<string, unknown>>
  organisasi: Array<Record<string, unknown>>
}

/**
 * C12 — TIDAK dipotong: enam sumber, satu query per sumber, masing-masing
 * `ILIKE %q%` + LIMIT 5, semua dalam lingkup peran pemanggil.
 */
export async function searchGlobal(exec: SqlExec, scope: CalendarScope, q: string): Promise<SearchResults> {
  const query = q.trim()
  if (query.length < 2 || query.length > 100) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Pencarian global butuh `q` 2–100 karakter.')
  }
  const like = `%${query.replace(/[%_\\]/g, (c) => `\\${c}`)}%`

  const qJadwal = exec(
    `SELECT j.id, mk.nama AS mata_kuliah, k.nama AS kelas, j.hari::text AS hari,
            j.jam_mulai::text AS jam_mulai, j.jam_selesai::text AS jam_selesai
     FROM jadwal_kuliah j
     JOIN mata_kuliah mk ON mk.id = j.mata_kuliah_id
     JOIN kelas k ON k.id = j.kelas_id
     WHERE j.status = 'aktif' AND j.deleted_at IS NULL
       AND ($1::boolean OR j.kelas_id = ANY($2::uuid[]))
       AND (mk.nama ILIKE $3 OR k.nama ILIKE $3)
     LIMIT 5`,
    [scope.canSeeAll, scope.kelasIds, like],
  )
  let qTugas: Promise<Array<Record<string, unknown>>> = Promise.resolve([])
  if (scope.mahasiswaId) {
    qTugas = exec(
      `SELECT t.id, t.judul, mk.nama AS mata_kuliah, t.deadline
       FROM tugas t JOIN mata_kuliah mk ON mk.id = t.mata_kuliah_id
       JOIN tugas_status ts ON ts.tugas_id = t.id AND ts.mahasiswa_id = $1
       WHERE t.deleted_at IS NULL AND t.judul ILIKE $2 LIMIT 5`,
      [scope.mahasiswaId, like],
    )
  } else if (scope.dosenId) {
    qTugas = exec(
      `SELECT t.id, t.judul, mk.nama AS mata_kuliah, t.deadline
       FROM tugas t JOIN mata_kuliah mk ON mk.id = t.mata_kuliah_id
       WHERE t.deleted_at IS NULL AND t.dibuat_oleh = $1 AND t.judul ILIKE $2 LIMIT 5`,
      [scope.dosenId, like],
    )
  }
  const qPengumuman = exec(
    `SELECT id, judul, prioritas::text AS prioritas, created_at
     FROM pengumuman
     WHERE deleted_at IS NULL
       AND (sasaran_type = 'kampus' OR sasaran_type = 'jurusan' OR (sasaran_type = 'kelas' AND sasaran_id = ANY($1::uuid[])))
       AND (judul ILIKE $2 OR isi ILIKE $2)
     ORDER BY created_at DESC LIMIT 5`,
    [scope.kelasIds, like],
  )
  const qFasilitas = exec(
    `SELECT id, kode, nama, jenis::text AS jenis, gedung, kapasitas
     FROM fasilitas
     WHERE deleted_at IS NULL AND status <> 'nonaktif'
       AND (nama ILIKE $1 OR kode ILIKE $1)
     LIMIT 5`,
    [like],
  )
  const qEvent = exec(
    `SELECT id, judul, tanggal, jam_mulai::text AS jam_mulai, status::text AS status
     FROM event
     WHERE deleted_at IS NULL AND status IN ('publikasi', 'berlangsung')
       AND judul ILIKE $1
     ORDER BY tanggal LIMIT 5`,
    [like],
  )
  const qOrganisasi = exec(
    `SELECT id, nama, jenis::text AS jenis, jurusan FROM organisasi
     WHERE deleted_at IS NULL AND nama ILIKE $1 LIMIT 5`,
    [like],
  )

  const [jadwal, tugas, pengumuman, fasilitas, event, organisasi] = await Promise.all([
    qJadwal,
    qTugas,
    qPengumuman,
    qFasilitas,
    qEvent,
    qOrganisasi,
  ])
  const mapRows = (rows: Array<Record<string, unknown>>) =>
    rows.map((r) => {
      const out: Record<string, unknown> = { ...r }
      if (r.created_at instanceof Date) out.created_at = r.created_at.toISOString()
      if (r.deadline instanceof Date) out.deadline = r.deadline.toISOString()
      if (r.tanggal !== undefined) out.tanggal = toTanggal(r.tanggal)
      if (typeof r.jam_mulai === 'string') out.jam_mulai = r.jam_mulai.slice(0, 5)
      if (typeof r.jam_selesai === 'string') out.jam_selesai = r.jam_selesai.slice(0, 5)
      return out
    })
  return {
    q: query,
    jadwal: mapRows(jadwal),
    tugas: mapRows(tugas),
    pengumuman: mapRows(pengumuman),
    fasilitas: mapRows(fasilitas),
    event: mapRows(event),
    organisasi: mapRows(organisasi),
  }
}

// ---------------------------------------------------------------------------
// Route C06–C08 + C12 — hanya login (auth), baca dalam lingkup peran
// ---------------------------------------------------------------------------

/**
 * Plugin kalender/dashboard/pencarian. DIDAFTARKAN di app.ts lewat
 * `.use(calendarViewPlugin)` (di luar area file ini — koordinator menambahkan
 * satu baris itu). Semua route memakai `auth`; lingkup dihitung per request
 * lewat `resolveScope` — TIDAK PERNAH dari query/body client.
 */
export const calendarViewPlugin = new Elysia({ name: 'calendar-view' })
  .use(auth)
  // C07 — kalender terpadu.
  .get(
    '/api/v1/calendar',
    {
      detail: { tags: ['Kalender'], summary: 'C07 — Kalender terpadu' },
      query: t.Object({
        dari: t.Optional(t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })),
        sampai: t.Optional(t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })),
        fasilitas_id: t.Optional(t.String({ format: 'uuid' })),
        kelas_id: t.Optional(t.String({ format: 'uuid' })),
      }),
      response: { 200: CalendarResponseWithJenis },
    },
    async ({ query, user, activeRole }) => {
      const scope = await resolveScope(execDefault, user.id, activeRole)
      const { items, dari, sampai } = await getCalendar(execDefault, {
        dari: query.dari,
        sampai: query.sampai,
        fasilitasId: query.fasilitas_id,
        kelasId: query.kelas_id,
        scope,
      })
      return { data: items, meta: { dari, sampai, total: items.length } }
    },
  )
  // C08 — cek bentrok (pre-check; penentu tetap EXCLUDE room_reservations).
  .get(
    '/api/v1/calendar/conflicts',
    {
      detail: { tags: ['Kalender'], summary: 'C08 — Cek bentrok jadwal/ruangan' },
      query: t.Object({
        fasilitas_id: t.String({ format: 'uuid' }),
        tanggal: t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }),
        jam_mulai: t.String({ pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),
        jam_selesai: t.String({ pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),
        exclude_peminjaman_id: t.Optional(t.String({ format: 'uuid' })),
      }),
      response: { 200: ConflictsResponse },
    },
    async ({ query }) => {
      const result = await checkConflicts(execDefault, {
        fasilitasId: query.fasilitas_id,
        tanggal: query.tanggal,
        jamMulai: query.jam_mulai,
        jamSelesai: query.jam_selesai,
        excludePeminjamanId: query.exclude_peminjaman_id,
      })
      return { data: result }
    },
  )
  // C06 — dashboard hari ini.
  .get('/api/v1/dashboard', { detail: { tags: ['Kalender'], summary: 'C06 — Dashboard hari ini' }, response: { 200: DataEnvelope(Dashboard) } }, async ({ user, activeRole }) => {
    const scope = await resolveScope(execDefault, user.id, activeRole)
    const dashboard = await getDashboard(execDefault, scope)
    return { data: dashboard }
  })
  // C12 — pencarian global (dalam lingkup peran).
  .get(
    '/api/v1/search',
    {
      detail: { tags: ['Kalender'], summary: 'C12 — Pencarian global' },
      query: t.Object({ q: t.String({ minLength: 2, maxLength: 100 }) }),
      response: { 200: SearchResponse },
    },
    async ({ query, user, activeRole }) => {
      const scope = await resolveScope(execDefault, user.id, activeRole)
      const results = await searchGlobal(execDefault, scope, query.q)
      return { data: results }
    },
  )
  .as('plugin')
