// SuperPNJ — Modul G Academia — service.ts.
// Implementasi kontrak `AcademiaService` di ./routes.ts.
// Satu-satunya penulis tabel `presensi` / `nilai` / `edom` / `wisuda`
// dari Modul G (SPIRIT Academia: presensi, nilai/transkrip, EDOM, wisuda).
//
// ATURAN YANG DITEGAKKAN FILE INI:
// - Presensi: UNIQUE (class_session_id, mahasiswa_id) adalah penentu
//   duplikat; 23505 -> 409. Mahasiswa HANYA boleh check-in dirinya sendiri
//   dan HANYA untuk sesi HARI INI (WIB); dosen/admin mencatat siapa pun,
//   sesi mana pun. Sesi harus ada (404), mahasiswa harus ada (404).
// - Nilai: UPSERT lewat UNIQUE (mahasiswa_id, mata_kuliah_id, semester) —
//   input baru 201, ubah yang sudah ada 200 (penanda `(xmax = 0)`).
//   nilai_angka kosong -> diturunkan dari nilai_huruf (A=4.00, A-=3.75,
//   B+=3.50, B=3.00, B-=2.75, C+=2.50, C=2.00, D=1.00, E=0.00).
//   IPK = SUM(nilai_angka * sks) / SUM(sks), dibulatkan 2 desimal.
// - EDOM: UNIQUE (mahasiswa, dosen, matkul, semester) — duplikat 409.
//   Agregat dosen HANYA rata-rata + jumlah responden (tanpa komentar
//   per-mahasiswa, tanpa nama pengisi).
// - Wisuda: transisi TERTUTUP diajukan -> diverifikasi/ditolak;
//   diverifikasi -> disetujui/ditolak; disetujui/ditolak terminal.
//   Selain itu 422 INVALID_TRANSITION.
// - Scope peran (service, lapis kedua setelah guard routes): mahasiswa
//   HANYA miliknya (di luar miliknya -> null -> 404, bukan 403 — IDOR tidak
//   membocorkan keberadaan baris); dosen melihat agregat EDOM-nya sendiri
//   saja; admin melihat semua rekap.
// - Waktu: semua tanggal dalam WIB (Asia/Jakarta).
//
// ASUMSI YANG DISEDERHANAKAN (kontrak meminta didokumentasikan):
//  A1. DOSEN PENGAMPU TIDAK DICEK. Kontrak meminta "hanya dosen pengampu
//      mata kuliah itu atau admin" lalu membolehkan penyederhanaan "dosen
//      mana pun boleh input". Yang dipakai: dosen mana pun boleh input nilai
//      matkul apa pun. Alasan: pemetaan dosen->matkul hanya ada implisit di
//      jadwal_kuliah (satu dosen per jadwal per kelas) dan tidak andal untuk
//      semua matkul/semester; menegakkannya dari jadwal akan menolak input
//      yang sah (mis. dosen pengganti, matkul lintas kelas). Bila pemilik
//      wiring mau menegakkan, cek di inputNilai: ada jadwal_kuliah dengan
//      (mata_kuliah_id, dosen_id = dosen row user ini) ATAU peran admin.
//  A2. TIDAK ADA NOTIFIKASI. Library mengirim notifikasi domain; kontrak
//      Modul G hanya meminta audit — tidak ada event notifikasi di sini.
//  A3. CHECK-IN BUTUH class_session_id. Tidak ada endpoint "sesi hari ini":
//      mahasiswa memasukkan ID sesi dari jadwal kuliah (atau dari dosen).
//
// AUDIT — PERHATIAN UNTUK PEMILIK WIRING (file ini TIDAK BOLEH jalan penuh
// sebelum audit.ts dilengkapi — pemanggilan di bawah sudah ditulis dengan
// nama aksi/entitas final, tinggal tambah ke daftar tertutup):
//  - core/audit.ts AUDIT_ACTIONS += 'PRESENSI_DICATAT', 'NILAI_DIINPUT',
//    'WISUDA_DIPUTUSKAN'.
//  - core/audit.ts AUDIT_ENTITIES += 'presensi', 'nilai', 'wisuda'.
//  - core/audit.ts modulForEntity(): 'presensi' | 'nilai' | 'wisuda' ->
//    'academia' (kolom modul VARCHAR(10); 'academia' = 8 karakter, muat).
//  Sampai ketiganya ditambah, writeAudit() MENOLAK di runtime ("aksi tidak
//  dikenal") sehingga POST presensi / POST nilai / PATCH wisuda akan 500 —
//  itu sengaja (mutasi tanpa jejak audit DILARANG, P0-05): JANGAN jalankan
//  test DB Modul G sebelum audit.ts dilengkapi. Cast `as AuditAction` /
//  `as AuditEntity` di bawah hanya supaya file ini lolos typecheck sebelum
//  wiring; cast HARUS tetap ada sesudah wiring (tipe union di audit.ts
//  baru mengenal nama-nama itu setelah ditambah — cast tidak merugikan).

import { escapeLikePattern, getSql } from '../../core/db'
import { write as writeAudit, type AuditAction, type AuditEntity, type AuditTx } from '../../core/audit'
import { AppError, mapPgError, notFound } from '../../errors'
import type {
  AcademiaService,
  EdomAgregatDTO,
  EdomDTO,
  NilaiDTO,
  NilaiSayaDTO,
  PresensiDTO,
  PresensiSayaDTO,
  ServiceAuth,
  TranskripDTO,
  WisudaDTO,
} from './routes'

// ---------------------------------------------------------------------------
// Konstanta + util waktu (WIB) + util angka
// ---------------------------------------------------------------------------

/** Nilai angka per huruf (dipakai bila nilai_angka tidak dikirim). */
const NILAI_ANGKA: Record<string, number> = {
  A: 4.0,
  'A-': 3.75,
  'B+': 3.5,
  B: 3.0,
  'B-': 2.75,
  'C+': 2.5,
  C: 2.0,
  D: 1.0,
  E: 0.0,
}

/** Transisi wisuda yang diizinkan (tertutup). */
const WISUDA_TRANSITIONS: Record<string, string[]> = {
  diajukan: ['diverifikasi', 'ditolak'],
  diverifikasi: ['disetujui', 'ditolak'],
  disetujui: [],
  ditolak: [],
}

const wibDateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Hari ini (WIB) sebagai 'YYYY-MM-DD'. */
function todayWib(): string {
  return wibDateFmt.format(new Date())
}

function iso(v: unknown): string | null {
  if (v == null) return null
  if (v instanceof Date) return v.toISOString()
  return String(v)
}

/** Bulatkan ke 2 desimal (IPK / rata-rata EDOM). */
function round2(x: number): number {
  return Math.round((x + Number.EPSILON) * 100) / 100
}

/** IPK berbobot SKS dari baris nilai (nilai_angka + sks). */
function hitungIpk(rows: Array<{ nilai_angka: number; sks: number }>): { ipk: number | null; total_sks: number } {
  let totalSks = 0
  let totalBobot = 0
  for (const r of rows) {
    totalSks += r.sks
    totalBobot += r.nilai_angka * r.sks
  }
  return { ipk: totalSks > 0 ? round2(totalBobot / totalSks) : null, total_sks: totalSks }
}

// ---------------------------------------------------------------------------
// Error helpers (OpenAPI §1.4: VALIDATION_ERROR = 400, INVALID_TRANSITION = 422)
// ---------------------------------------------------------------------------

function validationError(message: string, details?: unknown): AppError {
  const err = new AppError(400, 'VALIDATION_ERROR', message)
  if (details !== undefined) (err as AppError & { details?: unknown }).details = details
  return err
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ---------------------------------------------------------------------------
// Resolve nama -> id (walkthrough 28 Nov 2026, dosen D6 / admin D3 /
// petugas D14): form + placeholder memakai NAMA ("Algoritma & Pemrograman",
// nama mahasiswa), bukan UUID mentah. Bila input bukan UUID, resolve
// server-side: cocok persis dulu (nama, tak peduli kapital; mahasiswa juga
// NIM), lalu cocok sebagian (ILIKE %...%). Tidak ketemu atau ambigu ->
// 400 VALIDATION_ERROR dengan pesan yang membantu (bukan error mentah
// "must match format uuid" dari TypeBox). UUID tetap diterima apa adanya
// (kompatibel dengan pemanggil lama + API key).
// ---------------------------------------------------------------------------

type SqlFn = import('postgres').Sql

interface NamaRow {
  id: string
  nama: string
  kode?: string | null
}

function namaTidakKetemu(label: string, nama: string, contoh: string): AppError {
  return validationError(
    `${label} "${nama}" tidak ditemukan. ${contoh}`,
  )
}

function namaAmbigu(label: string, nama: string, cocok: NamaRow[]): AppError {
  const daftar = cocok
    .slice(0, 5)
    .map((r) => (r.kode ? `${r.nama} (${r.kode})` : r.nama))
    .join(', ')
  return validationError(
    `${label} "${nama}" cocok dengan ${cocok.length} ${label.toLowerCase()}: ${daftar}. Tulis nama lengkap atau ID-nya.`,
  )
}

/** Resolve mahasiswa: UUID -> apa adanya; nama/NIM -> id baris mahasiswa. */
async function resolveMahasiswaId(sql: SqlFn, raw: string): Promise<string> {
  const nama = raw.trim()
  if (UUID_RE.test(nama)) return nama
  if (nama.length === 0) throw validationError('mahasiswa_id wajib diisi')
  const literal = escapeLikePattern(nama)
  // 1) Cocok persis: nama (case-insensitive) atau NIM.
  const exact = (await sql`
    SELECT u.id, u.nama FROM users u JOIN mahasiswa m ON m.user_id = u.id
    WHERE u.nama ILIKE ${literal} OR m.nim ILIKE ${literal}`) as unknown as NamaRow[]
  if (exact.length === 1) return exact[0].id
  if (exact.length > 1) throw namaAmbigu('Mahasiswa', nama, exact)
  // 2) Cocok sebagian pada nama.
  const like = `%${literal}%`
  const partial = (await sql`
    SELECT u.id, u.nama FROM users u JOIN mahasiswa m ON m.user_id = u.id
    WHERE u.nama ILIKE ${like} ORDER BY u.nama ASC`) as unknown as NamaRow[]
  if (partial.length === 1) return partial[0].id
  if (partial.length > 1) throw namaAmbigu('Mahasiswa', nama, partial)
  throw namaTidakKetemu(
    'Mahasiswa',
    nama,
    'Tulis nama lengkap mahasiswa (sesuai data kampus) atau ID mahasiswa.',
  )
}

/** Resolve mata kuliah: UUID -> apa adanya; nama/kode -> id mata_kuliah. */
async function resolveMataKuliahId(sql: SqlFn, raw: string): Promise<string> {
  const nama = raw.trim()
  if (UUID_RE.test(nama)) return nama
  if (nama.length === 0) throw validationError('mata_kuliah_id wajib diisi')
  const literal = escapeLikePattern(nama)
  // 1) Cocok persis: nama atau kode (case-insensitive).
  const exact = (await sql`
    SELECT id, kode, nama FROM mata_kuliah
    WHERE deleted_at IS NULL AND (nama ILIKE ${literal} OR kode ILIKE ${literal})`) as unknown as NamaRow[]
  if (exact.length === 1) return exact[0].id
  if (exact.length > 1) throw namaAmbigu('Mata kuliah', nama, exact)
  // 2) Cocok sebagian pada nama atau kode.
  const like = `%${literal}%`
  const partial = (await sql`
    SELECT id, kode, nama FROM mata_kuliah
    WHERE deleted_at IS NULL AND (nama ILIKE ${like} OR kode ILIKE ${like})
    ORDER BY kode ASC`) as unknown as NamaRow[]
  if (partial.length === 1) return partial[0].id
  if (partial.length > 1) throw namaAmbigu('Mata kuliah', nama, partial)
  throw namaTidakKetemu(
    'Mata kuliah',
    nama,
    'Tulis nama/kode lengkap mata kuliah (mis. "Algoritma & Pemrograman" atau "TI102") atau ID mata kuliah.',
  )
}

function invalidTransition(message: string): AppError {
  return new AppError(422, 'INVALID_TRANSITION', message)
}

/** Cast tx postgres.js (punya .savepoint) ke tipe template-tag Core. */
const asAuditTx = (tx: unknown): AuditTx => tx as AuditTx

function isAdmin(auth: ServiceAuth): boolean {
  return auth.activeRole === 'admin_jurusan' || auth.activeRole === 'super_admin'
}

function isDosen(auth: ServiceAuth): boolean {
  return auth.activeRole === 'dosen'
}

function isMahasiswa(auth: ServiceAuth): boolean {
  return auth.activeRole === 'mahasiswa'
}

async function requireDosenAdmin(auth: ServiceAuth): Promise<void> {
  if (!isDosen(auth) && !isAdmin(auth)) {
    throw new AppError(403, 'FORBIDDEN', 'Hanya dosen dan admin yang boleh melakukan aksi ini')
  }
}

async function requireAdmin(auth: ServiceAuth): Promise<void> {
  if (!isAdmin(auth)) {
    throw new AppError(403, 'FORBIDDEN', 'Hanya admin yang boleh melakukan aksi ini')
  }
}

async function requireMahasiswa(auth: ServiceAuth): Promise<void> {
  if (!isMahasiswa(auth)) {
    throw new AppError(403, 'FORBIDDEN', 'Hanya mahasiswa yang boleh melakukan aksi ini')
  }
}

// ---------------------------------------------------------------------------
// Baris DB -> DTO
// ---------------------------------------------------------------------------

interface PresensiRow {
  id: string
  class_session_id: string
  tanggal: string
  mata_kuliah_kode: string | null
  mata_kuliah_nama: string | null
  jam_mulai: string | null
  jam_selesai: string | null
  mahasiswa_id: string
  mahasiswa_nama: string | null
  status: PresensiDTO['status']
  dicatat_oleh: string
  dicatat_oleh_nama: string | null
  catatan: string | null
  waktu_presensi: Date | string
  created_at: Date | string
}

interface NilaiRow {
  id: string
  mahasiswa_id: string
  mahasiswa_nama: string | null
  mata_kuliah_id: string
  mata_kuliah_kode: string | null
  mata_kuliah_nama: string | null
  sks: number
  semester: string
  nilai_huruf: NilaiDTO['nilai_huruf']
  nilai_angka: number | string
  diinput_oleh: string
  created_at: Date | string
  updated_at: Date | string
}

interface EdomRow {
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
  created_at: Date | string
}

interface WisudaRow {
  id: string
  mahasiswa_id: string
  mahasiswa_nama: string | null
  nim: string | null
  periode: string
  status: WisudaDTO['status']
  catatan: string | null
  created_at: Date | string
  updated_at: Date | string
}

function toPresensiDTO(r: PresensiRow): PresensiDTO {
  return {
    id: r.id,
    class_session_id: r.class_session_id,
    tanggal: r.tanggal,
    mata_kuliah_kode: r.mata_kuliah_kode,
    mata_kuliah_nama: r.mata_kuliah_nama,
    jam_mulai: r.jam_mulai,
    jam_selesai: r.jam_selesai,
    mahasiswa_id: r.mahasiswa_id,
    mahasiswa_nama: r.mahasiswa_nama,
    status: r.status,
    dicatat_oleh: r.dicatat_oleh,
    dicatat_oleh_nama: r.dicatat_oleh_nama,
    catatan: r.catatan,
    waktu_presensi: iso(r.waktu_presensi) ?? '',
    created_at: iso(r.created_at) ?? '',
  }
}

function toNilaiDTO(r: NilaiRow): NilaiDTO {
  return {
    id: r.id,
    mahasiswa_id: r.mahasiswa_id,
    mahasiswa_nama: r.mahasiswa_nama,
    mata_kuliah_id: r.mata_kuliah_id,
    mata_kuliah_kode: r.mata_kuliah_kode,
    mata_kuliah_nama: r.mata_kuliah_nama,
    sks: r.sks,
    semester: r.semester,
    nilai_huruf: r.nilai_huruf,
    nilai_angka: typeof r.nilai_angka === 'string' ? Number(r.nilai_angka) : r.nilai_angka,
    diinput_oleh: r.diinput_oleh,
    created_at: iso(r.created_at) ?? '',
    updated_at: iso(r.updated_at) ?? '',
  }
}

function toEdomDTO(r: EdomRow): EdomDTO {
  return {
    id: r.id,
    mahasiswa_id: r.mahasiswa_id,
    dosen_id: r.dosen_id,
    dosen_nama: r.dosen_nama,
    mata_kuliah_id: r.mata_kuliah_id,
    mata_kuliah_kode: r.mata_kuliah_kode,
    mata_kuliah_nama: r.mata_kuliah_nama,
    semester: r.semester,
    skor_1: r.skor_1,
    skor_2: r.skor_2,
    skor_3: r.skor_3,
    skor_4: r.skor_4,
    skor_5: r.skor_5,
    komentar: r.komentar,
    created_at: iso(r.created_at) ?? '',
  }
}

function toWisudaDTO(r: WisudaRow): WisudaDTO {
  return {
    id: r.id,
    mahasiswa_id: r.mahasiswa_id,
    mahasiswa_nama: r.mahasiswa_nama,
    nim: r.nim,
    periode: r.periode,
    status: r.status,
    catatan: r.catatan,
    created_at: iso(r.created_at) ?? '',
    updated_at: iso(r.updated_at) ?? '',
  }
}

// ---------------------------------------------------------------------------
// Fragmen SELECT (dipakai list + single-getter; JOIN hanya untuk label)
// ---------------------------------------------------------------------------

const PRESENSI_SELECT = `
  SELECT p.id, p.class_session_id, cs.tanggal::text AS tanggal,
         mk.kode AS mata_kuliah_kode, mk.nama AS mata_kuliah_nama,
         to_char(cs.jam_mulai, 'HH24:MI') AS jam_mulai,
         to_char(cs.jam_selesai, 'HH24:MI') AS jam_selesai,
         p.mahasiswa_id, um.nama AS mahasiswa_nama, p.status,
         p.dicatat_oleh, ud.nama AS dicatat_oleh_nama, p.catatan,
         p.waktu_presensi, p.created_at
  FROM presensi p
  JOIN class_sessions cs ON cs.id = p.class_session_id
  JOIN jadwal_kuliah jk ON jk.id = cs.jadwal_kuliah_id
  LEFT JOIN mata_kuliah mk ON mk.id = jk.mata_kuliah_id
  JOIN users um ON um.id = p.mahasiswa_id
  JOIN users ud ON ud.id = p.dicatat_oleh`

const NILAI_SELECT = `
  SELECT n.id, n.mahasiswa_id, u.nama AS mahasiswa_nama,
         n.mata_kuliah_id, mk.kode AS mata_kuliah_kode, mk.nama AS mata_kuliah_nama,
         mk.sks, n.semester, n.nilai_huruf, n.nilai_angka::float AS nilai_angka,
         n.diinput_oleh, n.created_at, n.updated_at
  FROM nilai n
  JOIN mata_kuliah mk ON mk.id = n.mata_kuliah_id
  JOIN users u ON u.id = n.mahasiswa_id`

const EDOM_SELECT = `
  SELECT e.id, e.mahasiswa_id, e.dosen_id, ud.nama AS dosen_nama,
         e.mata_kuliah_id, mk.kode AS mata_kuliah_kode, mk.nama AS mata_kuliah_nama,
         e.semester, e.skor_1, e.skor_2, e.skor_3, e.skor_4, e.skor_5,
         e.komentar, e.created_at
  FROM edom e
  JOIN mata_kuliah mk ON mk.id = e.mata_kuliah_id
  JOIN users ud ON ud.id = e.dosen_id`

const WISUDA_SELECT = `
  SELECT w.id, w.mahasiswa_id, u.nama AS mahasiswa_nama, m.nim,
         w.periode, w.status, w.catatan, w.created_at, w.updated_at
  FROM wisuda w
  JOIN users u ON u.id = w.mahasiswa_id
  LEFT JOIN mahasiswa m ON m.user_id = w.mahasiswa_id`

// --- Pembaca ulang satu baris (dipakai setelah INSERT/UPDATE dalam service) ---

async function fetchPresensiRow(id: string): Promise<PresensiDTO | null> {
  const sql = getSql()
  const rows = await sql<Array<PresensiRow>>`
    ${sql.unsafe(PRESENSI_SELECT)}
    WHERE p.id = ${id} LIMIT 1`
  return rows[0] ? toPresensiDTO(rows[0]) : null
}

async function fetchNilaiRow(id: string): Promise<NilaiDTO | null> {
  const sql = getSql()
  const rows = await sql<Array<NilaiRow>>`
    ${sql.unsafe(NILAI_SELECT)}
    WHERE n.id = ${id} LIMIT 1`
  return rows[0] ? toNilaiDTO(rows[0]) : null
}

async function fetchEdomRow(id: string): Promise<EdomDTO | null> {
  const sql = getSql()
  const rows = await sql<Array<EdomRow>>`
    ${sql.unsafe(EDOM_SELECT)}
    WHERE e.id = ${id} LIMIT 1`
  return rows[0] ? toEdomDTO(rows[0]) : null
}

async function fetchWisudaRow(id: string): Promise<WisudaDTO | null> {
  const sql = getSql()
  const rows = await sql<Array<WisudaRow>>`
    ${sql.unsafe(WISUDA_SELECT)}
    WHERE w.id = ${id} LIMIT 1`
  return rows[0] ? toWisudaDTO(rows[0]) : null
}

// ---------------------------------------------------------------------------
// Service — 14 method kontrak AcademiaService
// ---------------------------------------------------------------------------

export const academiaService: AcademiaService = {
  // --- G01 — catat presensi (dosen/admin siapa pun; mahasiswa diri sendiri, sesi hari ini) ---
  async recordPresensi(auth, input) {
    const sql = getSql()
    // Sesi harus ada.
    const sesi = await sql<Array<{ id: string; tanggal: string }>>`
      SELECT id, tanggal::text AS tanggal FROM class_sessions
      WHERE id = ${input.class_session_id} LIMIT 1`
    const row = sesi[0]
    if (!row) throw notFound('Sesi kuliah')

    let mahasiswaId: string
    if (isMahasiswa(auth)) {
      // Mahasiswa: hanya dirinya sendiri, hanya sesi hari ini (WIB).
      if (input.mahasiswa_id && input.mahasiswa_id !== auth.userId) {
        throw new AppError(403, 'FORBIDDEN', 'Mahasiswa hanya boleh check-in untuk dirinya sendiri')
      }
      mahasiswaId = auth.userId
      if (row.tanggal !== todayWib()) {
        throw validationError('Check-in mandiri hanya untuk sesi hari ini', [
          { field: 'class_session_id', issue: 'sesi bukan hari ini' },
        ])
      }
    } else {
      // Dosen/admin: mahasiswa_id wajib (mencatat untuk siapa).
      if (!input.mahasiswa_id) {
        throw validationError('mahasiswa_id wajib diisi dosen/admin', [
          { field: 'mahasiswa_id', issue: 'wajib diisi' },
        ])
      }
      mahasiswaId = input.mahasiswa_id
    }
    // Mahasiswa target harus ada (FK akan menolak, tapi 404 lebih ramah dari 500).
    const target = await sql<Array<{ id: string }>>`
      SELECT id FROM users WHERE id = ${mahasiswaId} LIMIT 1`
    if (!target[0]) throw notFound('Mahasiswa')

    let presensiId = ''
    try {
      presensiId = await sql.begin(async (tx) => {
        const inserted = (await tx`
          INSERT INTO presensi (class_session_id, mahasiswa_id, status, dicatat_oleh, catatan)
          VALUES (${input.class_session_id}, ${mahasiswaId}, ${input.status}, ${auth.userId}, ${input.catatan ?? null})
          RETURNING id`) as Array<{ id: string }>
        const created = inserted[0]
        if (!created) throw new Error('INSERT presensi tidak mengembalikan baris')
        await writeAudit(asAuditTx(tx), {
          actor: auth.userId,
          role: auth.activeRole,
          action: 'PRESENSI_DICATAT' as AuditAction,
          entity: 'presensi' as AuditEntity,
          entityId: created.id,
          meta: {
            class_session_id: input.class_session_id,
            mahasiswa_id: mahasiswaId,
            status: input.status,
            tanggal: row.tanggal,
          },
        })
        return created.id
      })
    } catch (e) {
      // Duplikat (class_session_id, mahasiswa_id): UNIQUE menang.
      if ((e as { code?: string })?.code === '23505') {
        throw new AppError(409, 'CONFLICT_DETECTED', 'Presensi sudah dicatat untuk sesi ini')
      }
      throw mapPgError(e)
    }
    const created = await fetchPresensiRow(presensiId)
    if (!created) throw new Error('Presensi baru tidak ditemukan setelah commit')
    return created
  },

  // --- G02 — rekap presensi satu sesi (dosen/admin) ---
  async listPresensiBySession(auth, classSessionId, query) {
    await requireDosenAdmin(auth)
    const sql = getSql()
    const rows = await sql<Array<PresensiRow>>`
      ${sql.unsafe(PRESENSI_SELECT)}
      WHERE p.class_session_id = ${classSessionId}
      ORDER BY p.waktu_presensi DESC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM presensi
      WHERE class_session_id = ${classSessionId}`
    return { items: rows.map(toPresensiDTO), total: counted[0]?.n ?? 0 }
  },

  // --- G03 — riwayat presensi saya + ringkasan (mahasiswa) ---
  async myPresensi(auth): Promise<PresensiSayaDTO> {
    await requireMahasiswa(auth)
    const sql = getSql()
    const rows = await sql<Array<PresensiRow>>`
      ${sql.unsafe(PRESENSI_SELECT)}
      WHERE p.mahasiswa_id = ${auth.userId}
      ORDER BY cs.tanggal DESC, p.waktu_presensi DESC
      LIMIT 100`
    const counts = await sql<Array<{ status: PresensiDTO['status']; n: number }>>`
      SELECT status, count(*)::int AS n FROM presensi
      WHERE mahasiswa_id = ${auth.userId}
      GROUP BY status`
    const ringkasan: PresensiSayaDTO['ringkasan'] = { hadir: 0, izin: 0, sakit: 0, alpa: 0, total: 0 }
    for (const c of counts) {
      ringkasan[c.status] = c.n
      ringkasan.total += c.n
    }
    return { items: rows.map(toPresensiDTO), ringkasan }
  },

  // --- G04 — daftar nilai saya + IPK (mahasiswa) ---
  async myNilai(auth) {
    await requireMahasiswa(auth)
    const sql = getSql()
    const rows = await sql<Array<NilaiRow>>`
      ${sql.unsafe(NILAI_SELECT)}
      WHERE n.mahasiswa_id = ${auth.userId}
      ORDER BY n.semester DESC, mk.nama ASC`
    const items = rows.map(toNilaiDTO)
    const { ipk, total_sks } = hitungIpk(items)
    return { items, ipk, total_sks }
  },

  // --- G05 — input/ubah nilai (dosen/admin; UPSERT) ---
  async inputNilai(auth, input) {
    await requireDosenAdmin(auth)
    const sql = getSql()
    // Walkthrough 28 Nov 2026: terima NAMA, bukan hanya UUID.
    const mahasiswaId = await resolveMahasiswaId(sql, input.mahasiswa_id)
    const mataKuliahId = await resolveMataKuliahId(sql, input.mata_kuliah_id)
    // Mahasiswa + matkul harus ada (404 lebih ramah dari 500 FK).
    const mhs = await sql<Array<{ id: string }>>`
      SELECT id FROM users WHERE id = ${mahasiswaId} LIMIT 1`
    if (!mhs[0]) throw notFound('Mahasiswa')
    const mk = await sql<Array<{ id: string }>>`
      SELECT id FROM mata_kuliah WHERE id = ${mataKuliahId} LIMIT 1`
    if (!mk[0]) throw notFound('Mata kuliah')
    const nilaiAngka = input.nilai_angka ?? NILAI_ANGKA[input.nilai_huruf]
    if (nilaiAngka === undefined) {
      throw validationError(`nilai_huruf tidak dikenal: ${input.nilai_huruf}`, [
        { field: 'nilai_huruf', issue: 'tidak dikenal' },
      ])
    }

    let result: { id: string; dibuat_baru: boolean }
    try {
      result = await sql.begin(async (tx) => {
        const rows = (await tx`
          INSERT INTO nilai (mahasiswa_id, mata_kuliah_id, semester, nilai_huruf, nilai_angka, diinput_oleh)
          VALUES (${mahasiswaId}, ${mataKuliahId}, ${input.semester},
                  ${input.nilai_huruf}, ${nilaiAngka}, ${auth.userId})
          ON CONFLICT (mahasiswa_id, mata_kuliah_id, semester)
          DO UPDATE SET nilai_huruf = EXCLUDED.nilai_huruf,
                        nilai_angka = EXCLUDED.nilai_angka,
                        diinput_oleh = EXCLUDED.diinput_oleh,
                        updated_at = now()
          RETURNING id, (xmax = 0) AS dibuat_baru`) as Array<{ id: string; dibuat_baru: boolean }>
        const created = rows[0]
        if (!created) throw new Error('UPSERT nilai tidak mengembalikan baris')
        await writeAudit(asAuditTx(tx), {
          actor: auth.userId,
          role: auth.activeRole,
          action: 'NILAI_DIINPUT' as AuditAction,
          entity: 'nilai' as AuditEntity,
          entityId: created.id,
          meta: {
            mahasiswa_id: mahasiswaId,
            mata_kuliah_id: mataKuliahId,
            semester: input.semester,
            nilai_huruf: input.nilai_huruf,
            nilai_angka: nilaiAngka,
            dibuat_baru: created.dibuat_baru,
          },
        })
        return created
      })
    } catch (e) {
      throw mapPgError(e)
    }
    const nilai = await fetchNilaiRow(result.id)
    if (!nilai) throw new Error('Nilai baru tidak ditemukan setelah commit')
    return { nilai, dibuat_baru: result.dibuat_baru }
  },

  // --- G06 — rekap nilai satu mata kuliah (dosen/admin) ---
  async listNilaiKelas(auth, query) {
    await requireDosenAdmin(auth)
    const sql = getSql()
    // Walkthrough 28 Nov 2026: rekap menerima NAMA matkul, bukan hanya UUID.
    const mataKuliahId = await resolveMataKuliahId(sql, query.mata_kuliah_id)
    const rows = await sql<Array<NilaiRow>>`
      ${sql.unsafe(NILAI_SELECT)}
      WHERE n.mata_kuliah_id = ${mataKuliahId}
        AND (${query.semester ?? null}::text IS NULL OR n.semester = ${query.semester ?? null})
      ORDER BY u.nama ASC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM nilai n
      WHERE n.mata_kuliah_id = ${mataKuliahId}
        AND (${query.semester ?? null}::text IS NULL OR n.semester = ${query.semester ?? null})`
    return { items: rows.map(toNilaiDTO), total: counted[0]?.n ?? 0 }
  },

  // --- Daftar nilai per peran (walkthrough 28 Nov 2026, #5) ---
  // /akademia/nilai KOSONG untuk semua role non-mahasiswa (ormawa 9,
  // fasilitas D4, panitia D4): halaman hanya punya 2 form untuk
  // dosen/admin dan tidak ada daftar apa pun untuk peran lain.
  //   mahasiswa      -> nilainya sendiri (+ IPK, sama seperti G04)
  //   dosen          -> nilai mata kuliah yang ia ampu (via jadwal_kuliah)
  //   admin_jurusan / super_admin -> semua nilai (jurusan = semua, MVP)
  //   peran lain     -> 200, list kosong, lingkup 'tanpa-lingkup-nilai'
  //                     (BUKAN 403/500 — halaman boleh render empty state).
  // IPK (putaran perbaikan 2, item 6): dihitung untuk SEMUA lingkup yang
  // punya nilai, dengan rumus yang sama seperti G04/myNilai — berbobot
  // SKS, SUM(nilai_angka * sks) / SUM(sks), 2 desimal. Sebelumnya IPK
  // hanya dihitung untuk mahasiswa (non-mahasiswa selalu null) sehingga
  // /akademia/nilai super admin menampilkan 6 nilai + 18 SKS tanpa angka
  // IPK di mana pun. Untuk lingkup jurusan (semua nilai demo mahasiswa)
  // hasilnya sama dengan IPK mahasiswa itu (3.63); untuk dosen, IPK
  // agregat nilai kelas yang ia ampu.
  async listNilaiPeran(auth, query) {
    const sql = getSql()
    let rows: NilaiRow[]
    let lingkup: string
    if (isMahasiswa(auth)) {
      lingkup = 'milik-sendiri'
      rows = await sql<Array<NilaiRow>>`
        ${sql.unsafe(NILAI_SELECT)}
        WHERE n.mahasiswa_id = ${auth.userId}
        ORDER BY n.semester DESC, mk.nama ASC`
    } else if (isDosen(auth)) {
      lingkup = 'kelas-diampu'
      const d = await sql<Array<{ id: string }>>`
        SELECT id FROM dosen WHERE user_id = ${auth.userId} LIMIT 1`
      if (!d[0]) return { items: [], total: 0, lingkup, ipk: null, total_sks: 0 }
      rows = await sql<Array<NilaiRow>>`
        ${sql.unsafe(NILAI_SELECT)}
        WHERE n.mata_kuliah_id IN (
          SELECT DISTINCT mata_kuliah_id FROM jadwal_kuliah
          WHERE dosen_id = ${d[0].id} AND deleted_at IS NULL)
        ORDER BY u.nama ASC, mk.nama ASC`
    } else if (isAdmin(auth)) {
      lingkup = 'jurusan'
      rows = await sql<Array<NilaiRow>>`
        ${sql.unsafe(NILAI_SELECT)}
        ORDER BY u.nama ASC, mk.nama ASC`
    } else {
      return { items: [], total: 0, lingkup: 'tanpa-lingkup-nilai', ipk: null, total_sks: 0 }
    }
    const items = rows.map(toNilaiDTO)
    const { ipk, total_sks } = hitungIpk(items)
    const total = items.length
    const start = (query.page - 1) * query.perPage
    return { items: items.slice(start, start + query.perPage), total, lingkup, ipk, total_sks }
  },

  // --- Lookup picker (putaran perbaikan 2, item 4/9/14) ---
  // Endpoint minimal mengikuti pola modul ini (PagedEnvelope, guard peran
  // di routes). CATATAN ID: `mahasiswa.id` (tabel mahasiswa) BUKAN
  // `users.id` — sedangkan nilai/presensi/EDOM memakai users.id sebagai
  // mahasiswa_id. Karena itu lookup ini mengembalikan users.id sebagai
  // `id` (bukan mahasiswa.id seperti A11 GET /kelas/:id yang mengembalikan
  // m.id) — nilai yang dipilih picker langsung bisa dipakai POST nilai /
  // presensi tanpa resolve tambahan. Hal yang sama untuk dosen: `id` =
  // users.id (bukan dosen.id), sesuai yang dipakai EDOM (dosen_id).
  async listMahasiswa(auth, query) {
    await requireDosenAdmin(auth)
    const sql = getSql()
    const rows = await sql<Array<{
      id: string
      nama: string
      nim: string
      kelas_id: string
      kelas_nama: string | null
      prodi: string
    }>>`
      SELECT u.id, u.nama, m.nim, m.kelas_id, k.nama AS kelas_nama, m.prodi
      FROM mahasiswa m
      JOIN users u ON u.id = m.user_id
      LEFT JOIN kelas k ON k.id = m.kelas_id
      WHERE m.status_aktif
        AND (${query.kelasId ?? null}::uuid IS NULL OR m.kelas_id = ${query.kelasId ?? null})
      ORDER BY u.nama ASC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM mahasiswa m
      WHERE m.status_aktif
        AND (${query.kelasId ?? null}::uuid IS NULL OR m.kelas_id = ${query.kelasId ?? null})`
    return { items: rows, total: counted[0]?.n ?? 0 }
  },

  async listDosen(auth, query) {
    // Semua peran Academia boleh baca (mahasiswa butuh untuk form EDOM).
    if (!isMahasiswa(auth) && !isDosen(auth) && !isAdmin(auth)) {
      throw new AppError(403, 'FORBIDDEN', 'Hanya mahasiswa, dosen, dan admin yang boleh melihat daftar dosen')
    }
    const sql = getSql()
    const rows = await sql<Array<{ id: string; nama: string; nidn: string; prodi: string }>>`
      SELECT u.id, u.nama, d.nidn, d.prodi
      FROM dosen d
      JOIN users u ON u.id = d.user_id
      JOIN pengguna_peran pp ON pp.user_id = u.id AND pp.role = 'dosen' AND pp.aktif = true
      ORDER BY u.nama ASC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM dosen d
      JOIN users u ON u.id = d.user_id
      JOIN pengguna_peran pp ON pp.user_id = u.id AND pp.role = 'dosen' AND pp.aktif = true`
    return { items: rows, total: counted[0]?.n ?? 0 }
  },

  // Sesi kuliah bertanggal (class_sessions) untuk picker presensi —
  // label membawa matkul + kelas + tanggal + jam supaya dosen/mahasiswa
  // memilih sesi yang benar, bukan menebak UUID. Lingkup: mahasiswa hanya
  // kelasnya sendiri (kelas_id param diabaikan); dosen hanya jadwal yang
  // ia ampu; admin semua. Urutan tanggal naik (sesi terdekat dulu).
  async listSesi(auth, query) {
    const sql = getSql()
    let kelasFilter: string | null = query.kelasId ?? null
    let dosenFilter: string | null = null
    if (isMahasiswa(auth)) {
      const m = await sql<Array<{ kelas_id: string }>>`
        SELECT kelas_id FROM mahasiswa WHERE user_id = ${auth.userId} LIMIT 1`
      if (!m[0]) return { items: [], total: 0 }
      kelasFilter = String(m[0].kelas_id)
    } else if (isDosen(auth)) {
      const d = await sql<Array<{ id: string }>>`
        SELECT id FROM dosen WHERE user_id = ${auth.userId} LIMIT 1`
      if (!d[0]) return { items: [], total: 0 }
      dosenFilter = String(d[0].id)
    } else if (!isAdmin(auth)) {
      throw new AppError(403, 'FORBIDDEN', 'Hanya mahasiswa, dosen, dan admin yang boleh melihat sesi kuliah')
    }
    const rows = await sql<Array<{
      id: string
      tanggal: string
      jam_mulai: string | null
      jam_selesai: string | null
      mata_kuliah_id: string
      mata_kuliah_kode: string | null
      mata_kuliah_nama: string | null
      kelas_id: string
      kelas_nama: string | null
      dosen_nama: string | null
      status: string
    }>>`
      SELECT cs.id, cs.tanggal::text AS tanggal,
             to_char(cs.jam_mulai, 'HH24:MI') AS jam_mulai,
             to_char(cs.jam_selesai, 'HH24:MI') AS jam_selesai,
             jk.mata_kuliah_id, mk.kode AS mata_kuliah_kode, mk.nama AS mata_kuliah_nama,
             jk.kelas_id, k.nama AS kelas_nama, ud.nama AS dosen_nama, cs.status
      FROM class_sessions cs
      JOIN jadwal_kuliah jk ON jk.id = cs.jadwal_kuliah_id
      LEFT JOIN mata_kuliah mk ON mk.id = jk.mata_kuliah_id
      LEFT JOIN kelas k ON k.id = jk.kelas_id
      LEFT JOIN dosen d ON d.id = jk.dosen_id
      LEFT JOIN users ud ON ud.id = d.user_id
      WHERE (${kelasFilter ?? null}::uuid IS NULL OR jk.kelas_id = ${kelasFilter ?? null})
        AND (${dosenFilter ?? null}::uuid IS NULL OR jk.dosen_id = ${dosenFilter ?? null})
        AND (${query.dari ?? null}::date IS NULL OR cs.tanggal >= ${query.dari ?? null})
        AND (${query.sampai ?? null}::date IS NULL OR cs.tanggal <= ${query.sampai ?? null})
      ORDER BY cs.tanggal ASC, cs.jam_mulai ASC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM class_sessions cs
      JOIN jadwal_kuliah jk ON jk.id = cs.jadwal_kuliah_id
      WHERE (${kelasFilter ?? null}::uuid IS NULL OR jk.kelas_id = ${kelasFilter ?? null})
        AND (${dosenFilter ?? null}::uuid IS NULL OR jk.dosen_id = ${dosenFilter ?? null})
        AND (${query.dari ?? null}::date IS NULL OR cs.tanggal >= ${query.dari ?? null})
        AND (${query.sampai ?? null}::date IS NULL OR cs.tanggal <= ${query.sampai ?? null})`
    return { items: rows, total: counted[0]?.n ?? 0 }
  },

  // Daftar semester yang sudah ada di data (nilai + EDOM), terbaru dulu —
  // untuk picker semester (bukan free-text). String 'YYYY/YYYY-ganjil/
  // genap' terurut kronologis menurun dengan ORDER BY DESC biasa.
  async listSemester(auth) {
    if (!isMahasiswa(auth) && !isDosen(auth) && !isAdmin(auth)) {
      throw new AppError(403, 'FORBIDDEN', 'Hanya mahasiswa, dosen, dan admin yang boleh melihat daftar semester')
    }
    const sql = getSql()
    const rows = await sql<Array<{ semester: string }>>`
      SELECT DISTINCT semester FROM (
        SELECT semester FROM nilai
        UNION
        SELECT semester FROM edom
      ) s
      ORDER BY semester DESC`
    return rows.map((r) => r.semester)
  },

  // --- G07 — transkrip saya (mahasiswa): per semester + IPK kumulatif ---
  async myTranskrip(auth): Promise<TranskripDTO> {
    await requireMahasiswa(auth)
    const sql = getSql()
    const rows = await sql<Array<NilaiRow>>`
      ${sql.unsafe(NILAI_SELECT)}
      WHERE n.mahasiswa_id = ${auth.userId}
      ORDER BY n.semester ASC, mk.nama ASC`
    const items = rows.map(toNilaiDTO)
    // Kelompokkan per semester (urutan semester ASC, sesuai ORDER BY).
    const perSemester = new Map<string, NilaiDTO[]>()
    for (const it of items) {
      const list = perSemester.get(it.semester) ?? []
      list.push(it)
      perSemester.set(it.semester, list)
    }
    const semester = [...perSemester.entries()].map(([sem, list]) => {
      const { ipk, total_sks } = hitungIpk(list)
      return { semester: sem, items: list, ipk, total_sks }
    })
    const { ipk: ipk_kumulatif, total_sks } = hitungIpk(items)
    return { semester, ipk_kumulatif, total_sks }
  },

  // --- G08 — isi EDOM (mahasiswa; satu kali per kombinasi) ---
  async submitEdom(auth, input) {
    await requireMahasiswa(auth)
    const sql = getSql()
    // Dosen harus ada + benar-benar dosen aktif (pengguna_peran).
    const dosen = await sql<Array<{ user_id: string }>>`
      SELECT user_id FROM pengguna_peran
      WHERE user_id = ${input.dosen_id} AND role = 'dosen' AND aktif = true
      LIMIT 1`
    if (!dosen[0]) {
      throw validationError('dosen_id bukan dosen aktif', [
        { field: 'dosen_id', issue: 'bukan dosen aktif' },
      ])
    }
    const mk = await sql<Array<{ id: string }>>`
      SELECT id FROM mata_kuliah WHERE id = ${input.mata_kuliah_id} LIMIT 1`
    if (!mk[0]) throw notFound('Mata kuliah')
    let edomId = ''
    try {
      edomId = await sql.begin(async (tx) => {
        const inserted = (await tx`
          INSERT INTO edom (mahasiswa_id, dosen_id, mata_kuliah_id, semester,
                            skor_1, skor_2, skor_3, skor_4, skor_5, komentar)
          VALUES (${auth.userId}, ${input.dosen_id}, ${input.mata_kuliah_id}, ${input.semester},
                  ${input.skor_1}, ${input.skor_2}, ${input.skor_3}, ${input.skor_4}, ${input.skor_5},
                  ${input.komentar ?? null})
          RETURNING id`) as Array<{ id: string }>
        const created = inserted[0]
        if (!created) throw new Error('INSERT edom tidak mengembalikan baris')
        return created.id
      })
    } catch (e) {
      // Duplikat (mahasiswa, dosen, matkul, semester): UNIQUE menang.
      if ((e as { code?: string })?.code === '23505') {
        throw new AppError(409, 'CONFLICT_DETECTED', 'Evaluasi sudah diisi untuk kombinasi ini')
      }
      throw mapPgError(e)
    }
    const created = await fetchEdomRow(edomId)
    if (!created) throw new Error('EDOM baru tidak ditemukan setelah commit')
    return created
  },

  // --- G09 — EDOM yang sudah saya isi (mahasiswa) ---
  async myEdom(auth, query) {
    await requireMahasiswa(auth)
    const sql = getSql()
    const rows = await sql<Array<EdomRow>>`
      ${sql.unsafe(EDOM_SELECT)}
      WHERE e.mahasiswa_id = ${auth.userId}
      ORDER BY e.created_at DESC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM edom WHERE mahasiswa_id = ${auth.userId}`
    return { items: rows.map(toEdomDTO), total: counted[0]?.n ?? 0 }
  },

  // --- G10 — agregat EDOM satu dosen (dosen ybs / admin; agregat saja) ---
  async edomDosenSummary(auth, dosenId, semester): Promise<EdomAgregatDTO> {
    // Dosen hanya boleh melihat agregat dirinya sendiri.
    if (isDosen(auth) && dosenId !== auth.userId) {
      throw new AppError(403, 'FORBIDDEN', 'Dosen hanya boleh melihat agregat EDOM dirinya sendiri')
    }
    if (!isDosen(auth) && !isAdmin(auth)) {
      throw new AppError(403, 'FORBIDDEN', 'Hanya dosen yang bersangkutan dan admin yang boleh melihat agregat EDOM')
    }
    const sql = getSql()
    const dosen = await sql<Array<{ id: string; nama: string | null }>>`
      SELECT id, nama FROM users WHERE id = ${dosenId} LIMIT 1`
    const agg = await sql<
      Array<{
        jumlah: number
        r1: number | null
        r2: number | null
        r3: number | null
        r4: number | null
        r5: number | null
      }>
    >`
      SELECT count(*)::int AS jumlah,
             AVG(skor_1)::float AS r1, AVG(skor_2)::float AS r2,
             AVG(skor_3)::float AS r3, AVG(skor_4)::float AS r4,
             AVG(skor_5)::float AS r5
      FROM edom
      WHERE dosen_id = ${dosenId}
        AND (${semester ?? null}::text IS NULL OR semester = ${semester ?? null})`
    const a = agg[0]
    const rata = (v: number | null): number | null => (v === null ? null : round2(v))
    const r1 = rata(a?.r1 ?? null)
    const r2 = rata(a?.r2 ?? null)
    const r3 = rata(a?.r3 ?? null)
    const r4 = rata(a?.r4 ?? null)
    const r5 = rata(a?.r5 ?? null)
    const semua = [r1, r2, r3, r4, r5].filter((v): v is number => v !== null)
    return {
      dosen_id: dosenId,
      dosen_nama: dosen[0]?.nama ?? null,
      semester: semester ?? null,
      jumlah_responden: a?.jumlah ?? 0,
      rata_rata: {
        skor_1: r1,
        skor_2: r2,
        skor_3: r3,
        skor_4: r4,
        skor_5: r5,
        keseluruhan: semua.length > 0 ? round2(semua.reduce((s, v) => s + v, 0) / semua.length) : null,
      },
    }
  },

  // --- G11 — daftar wisuda (mahasiswa; satu kali per periode) ---
  async daftarWisuda(auth, input) {
    await requireMahasiswa(auth)
    const sql = getSql()
    const periode = input.periode.trim()
    let wisudaId = ''
    try {
      wisudaId = await sql.begin(async (tx) => {
        const inserted = (await tx`
          INSERT INTO wisuda (mahasiswa_id, periode, status)
          VALUES (${auth.userId}, ${periode}, 'diajukan')
          RETURNING id`) as Array<{ id: string }>
        const created = inserted[0]
        if (!created) throw new Error('INSERT wisuda tidak mengembalikan baris')
        return created.id
      })
    } catch (e) {
      // Duplikat (mahasiswa_id, periode): UNIQUE menang.
      if ((e as { code?: string })?.code === '23505') {
        throw new AppError(409, 'CONFLICT_DETECTED', 'Sudah mendaftar wisuda untuk periode ini')
      }
      throw mapPgError(e)
    }
    const created = await fetchWisudaRow(wisudaId)
    if (!created) throw new Error('Pendaftaran wisuda baru tidak ditemukan setelah commit')
    return created
  },

  // --- G12 — pendaftaran wisuda saya (mahasiswa) ---
  async myWisuda(auth, query) {
    await requireMahasiswa(auth)
    const sql = getSql()
    const rows = await sql<Array<WisudaRow>>`
      ${sql.unsafe(WISUDA_SELECT)}
      WHERE w.mahasiswa_id = ${auth.userId}
      ORDER BY w.created_at DESC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM wisuda WHERE mahasiswa_id = ${auth.userId}`
    return { items: rows.map(toWisudaDTO), total: counted[0]?.n ?? 0 }
  },

  // --- G13 — semua pendaftar wisuda (admin) ---
  async listWisuda(auth, query) {
    await requireAdmin(auth)
    const sql = getSql()
    const rows = await sql<Array<WisudaRow>>`
      ${sql.unsafe(WISUDA_SELECT)}
      WHERE (${query.status ?? null}::text IS NULL OR w.status = ${query.status ?? null})
      ORDER BY w.created_at DESC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM wisuda w
      WHERE (${query.status ?? null}::text IS NULL OR w.status = ${query.status ?? null})`
    return { items: rows.map(toWisudaDTO), total: counted[0]?.n ?? 0 }
  },

  // --- G14 — putuskan pendaftaran wisuda (admin; transisi tertutup) ---
  async decideWisuda(auth, id, input) {
    await requireAdmin(auth)
    const sql = getSql()
    const updated = await sql.begin(async (tx) => {
      const rows = (await tx`
        SELECT w.id, w.mahasiswa_id, u.nama AS mahasiswa_nama, m.nim,
               w.periode, w.status, w.catatan, w.created_at, w.updated_at
        FROM wisuda w
        JOIN users u ON u.id = w.mahasiswa_id
        LEFT JOIN mahasiswa m ON m.user_id = w.mahasiswa_id
        WHERE w.id = ${id} FOR UPDATE OF w`) as Array<WisudaRow>
      const row = rows[0]
      if (!row) return null
      const allowed = WISUDA_TRANSITIONS[row.status] ?? []
      if (!allowed.includes(input.status)) {
        throw invalidTransition(
          `Pendaftaran wisuda berstatus ${row.status} — tidak bisa diubah ke ${input.status}`,
        )
      }
      const updatedRows = (await tx`
        UPDATE wisuda
        SET status = ${input.status}, catatan = ${input.catatan ?? null}, updated_at = now()
        WHERE id = ${id}
        RETURNING id`) as Array<{ id: string }>
      if (!updatedRows[0]) return null
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: 'WISUDA_DIPUTUSKAN' as AuditAction,
        entity: 'wisuda' as AuditEntity,
        entityId: id,
        meta: { dari: row.status, ke: input.status, periode: row.periode, catatan: input.catatan ?? null },
        sebelum: { status: row.status },
      })
      return id
    })
    if (!updated) return null
    return fetchWisudaRow(updated)
  },
}

// Re-export tipe kontrak supaya pemanggil service tidak perlu mengimpor routes.
export type { AcademiaService, ServiceAuth }
export type { PresensiDTO, NilaiDTO, EdomDTO, WisudaDTO, TranskripDTO, PresensiSayaDTO, NilaiSayaDTO, EdomAgregatDTO }
