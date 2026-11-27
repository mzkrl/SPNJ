// SuperPNJ — Modul I E-Learning — service.ts.
// Implementasi kontrak `ElearningService` di ./routes.ts.
// Satu-satunya penulis tabel `kursus`, `materi_kursus`, `kuis`,
// `soal_kuis`, `percobaan_kuis`, `lab`, `pengumpulan_lab`
// dari Modul I.
//
// ATURAN YANG DITEGAKKAN FILE INI:
// - Kursus: non-admin HANYA melihat status 'aktif'; admin boleh memfilter
//   status (null = semua). Filter status non-admin DIABAIKAN (bukan 403).
// - Konten kursus (materi / kuis / lab / nilai lab): dosen PENGAMPU kursus
//   itu atau admin — dosen lain 403 (kepemilikan dicek service, bukan
//   guard route). Buat kursus: dosen menjadi pengampu (dosen_id = pembuat);
//   admin wajib mengisi dosen_id (harus dosen aktif).
// - Kuis: soal minimal 1 (skema route + service); dibuka_at < ditutup_at
//   bila keduanya diisi. Jawab: kuis harus status 'dibuka' DAN belum
//   melewati ditutup_at (draft/ditutup/lewat tenggat → 422); satu percobaan
//   per mahasiswa (UNIQUE → 409). Nilai otomatis
//   benar/total_bobot*100, dibulatkan 2 desimal; soal tanpa jawaban = salah.
// - Detail kuis: mahasiswa melihat soal TANPA kunci (kunci: null);
//   dosen/admin melihat kunci asli.
// - Hasil kuis: mahasiswa → mode 'saya' (percobaan + rincian miliknya);
//   dosen/admin → mode 'rekap' (semua peserta + rata-rata nilai selesai).
// - Lab (pengganti VPL): TIDAK ADA eksekusi kode otomatis — kode hanya
//   disimpan sebagai teks dan dinilai manual dosen. Sandbox runner di
//   luar scope hackathon. Bahasa pengumpulan HARUS sama dengan lab.bahasa
//   (beda → 400); sudah dinilai → 422 (tidak bisa submit ulang);
//   belum dinilai → upsert (UPDATE kode, status tetap 'dikumpulkan').
// - Nilai lab 0..100; nilai kedua (sudah dinilai) → 422.
// - Audit (dalam transaksi yang sama): KUIS_DIBUAT, KUIS_DIJAWAB,
//   LAB_DINILAI. Materi/kursus/lab dibuat TIDAK diaudit (kontrak hanya
//   meminta tiga aksi itu).
// - Materi tipe 'file': `isi` HANYA URL/teks — modul ini TIDAK punya
//   upload file biner.
//
// PERHATIAN — WIRING AUDIT (koordinator, SEBELUM modul ini di-mount):
//   Pemanggilan audit di bawah memakai aksi 'KUIS_DIBUAT' / 'KUIS_DIJAWAB'
//   / 'LAB_DINILAI' + entitas 'kuis' / 'percobaan_kuis' /
//   'pengumpulan_lab' yang BELUM ADA di core/audit.ts (file shared —
//   modul ini DILARANG mengubahnya). Supaya typecheck tetap hijau,
//   semuanya di-cast (`as AuditAction` / `as AuditEntity`). Di RUNTIME,
//   audit.write() MENOLAK aksi/entitas di luar daftar tertutup — jadi
//   SAMPAI koordinator menambahkan:
//     AUDIT_ACTIONS += 'KUIS_DIBUAT', 'KUIS_DIJAWAB', 'LAB_DINILAI'
//     AUDIT_ENTITIES += 'kuis', 'percobaan_kuis', 'pengumpulan_lab'
//     modulForEntity: 'kuis' / 'percobaan_kuis' / 'pengumpulan_lab'
//       → 'elearning' (kolom modul VARCHAR(10) — 'elearning' tepat 9
//       karakter, muat)
//   ...POST kuis, POST jawab, dan PATCH nilai pengumpulan akan 500
//   ('audit.write: aksi tidak dikenal') dan transaksinya rollback penuh
//   (tidak ada mutasi tanpa jejak audit). Itu perilaku yang BENAR menurut
//   kontrak L4 — bukan bug modul ini.

import { getSql } from '../../core/db'
import { write as writeAudit, type AuditAction, type AuditEntity, type AuditTx } from '../../core/audit'
import { AppError, mapPgError, notFound } from '../../errors'
import type {
  ElearningService,
  HasilKuisDTO,
  KuisRingkasDTO,
  KursusDTO,
  KursusDetailDTO,
  KuisDetailDTO,
  LabDTO,
  LabRingkasDTO,
  MateriKursusDTO,
  OpsiKunci,
  PengumpulanLabDTO,
  PercobaanHasilDTO,
  RincianJawabanDTO,
  ServiceAuth,
  SoalKuisDTO,
} from './routes'

// ---------------------------------------------------------------------------
// Konstanta
// ---------------------------------------------------------------------------

/** Aksi audit Modul I — BELUM ADA di core/audit.ts (lihat header). */
const AUDIT_KUIS_DIBUAT = 'KUIS_DIBUAT' as AuditAction
const AUDIT_KUIS_DIJAWAB = 'KUIS_DIJAWAB' as AuditAction
const AUDIT_LAB_DINILAI = 'LAB_DINILAI' as AuditAction
/** Entitas audit Modul I — BELUM ADA di core/audit.ts (lihat header). */
const ENTITY_KUIS = 'kuis' as AuditEntity
const ENTITY_PERCOBAAN = 'percobaan_kuis' as AuditEntity
const ENTITY_PENGUMPULAN = 'pengumpulan_lab' as AuditEntity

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
const asAuditTx = (tx: unknown): AuditTx => tx as AuditTx

function isAdmin(auth: ServiceAuth): boolean {
  return auth.activeRole === 'admin_jurusan' || auth.activeRole === 'super_admin'
}

function isDosen(auth: ServiceAuth): boolean {
  return auth.activeRole === 'dosen'
}

function iso(v: unknown): string | null {
  if (v == null) return null
  if (v instanceof Date) return v.toISOString()
  return String(v)
}

/** NUMERIC(5,2) dibaca postgres.js sebagai string — konversi ke number. */
function num(v: unknown): number | null {
  if (v == null) return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

function round2(x: number): number {
  return Math.round(x * 100) / 100
}

function parseDate(s: string | undefined, field: string): Date | null {
  if (!s) return null
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) throw validationError(`${field} bukan tanggal ISO yang valid`)
  return d
}

// ---------------------------------------------------------------------------
// Baris DB -> DTO
// ---------------------------------------------------------------------------

interface KursusRow {
  id: string
  mata_kuliah_id: string
  mata_kuliah_kode: string
  mata_kuliah_nama: string
  judul: string
  deskripsi: string | null
  dosen_id: string
  dosen_nama: string
  status: KursusDTO['status']
  created_at: Date | string
  updated_at: Date | string
}

interface MateriRow {
  id: string
  kursus_id: string
  judul: string
  tipe: MateriKursusDTO['tipe']
  isi: string
  urutan: number
  created_at: Date | string
  updated_at: Date | string
}

interface KuisRow {
  id: string
  kursus_id: string
  kursus_judul: string
  judul: string
  deskripsi: string | null
  durasi_menit: number | null
  dibuka_at: Date | string | null
  ditutup_at: Date | string | null
  status: KuisDetailDTO['status']
  jumlah_soal: number
  created_at: Date | string
  updated_at: Date | string
}

interface SoalRow {
  id: string
  kuis_id: string
  pertanyaan: string
  opsi_a: string
  opsi_b: string
  opsi_c: string
  opsi_d: string
  kunci: string
  bobot: number
  urutan: number
}

interface PercobaanRow {
  id: string
  kuis_id: string
  mahasiswa_id: string
  mahasiswa_nama: string
  jawaban: Record<string, string>
  nilai: string | number | null
  status: PercobaanHasilDTO['status']
  dimulai_at: Date | string
  selesai_at: Date | string | null
}

interface LabRow {
  id: string
  kursus_id: string
  kursus_judul: string
  judul: string
  deskripsi: string | null
  bahasa: string
  deadline: Date | string | null
  created_at: Date | string
  updated_at: Date | string
}

interface PengumpulanRow {
  id: string
  lab_id: string
  mahasiswa_id: string
  mahasiswa_nama: string
  kode: string
  status: PengumpulanLabDTO['status']
  nilai: string | number | null
  komentar_dosen: string | null
  dinilai_oleh: string | null
  created_at: Date | string
  updated_at: Date | string
}

function toKursusDTO(r: KursusRow): KursusDTO {
  return {
    id: r.id,
    mata_kuliah_id: r.mata_kuliah_id,
    mata_kuliah_kode: r.mata_kuliah_kode,
    mata_kuliah_nama: r.mata_kuliah_nama,
    judul: r.judul,
    deskripsi: r.deskripsi,
    dosen_id: r.dosen_id,
    dosen_nama: r.dosen_nama,
    status: r.status,
    created_at: iso(r.created_at) ?? '',
    updated_at: iso(r.updated_at) ?? '',
  }
}

function toMateriDTO(r: MateriRow): MateriKursusDTO {
  return {
    id: r.id,
    kursus_id: r.kursus_id,
    judul: r.judul,
    tipe: r.tipe,
    isi: r.isi,
    urutan: r.urutan,
    created_at: iso(r.created_at) ?? '',
    updated_at: iso(r.updated_at) ?? '',
  }
}

function toKuisRingkas(r: KuisRow): KuisRingkasDTO {
  return {
    id: r.id,
    kursus_id: r.kursus_id,
    judul: r.judul,
    deskripsi: r.deskripsi,
    durasi_menit: r.durasi_menit,
    dibuka_at: iso(r.dibuka_at),
    ditutup_at: iso(r.ditutup_at),
    status: r.status,
    jumlah_soal: r.jumlah_soal,
  }
}

function toSoalDTO(r: SoalRow, kunciTerlihat: boolean): SoalKuisDTO {
  return {
    id: r.id,
    kuis_id: r.kuis_id,
    pertanyaan: r.pertanyaan,
    opsi_a: r.opsi_a,
    opsi_b: r.opsi_b,
    opsi_c: r.opsi_c,
    opsi_d: r.opsi_d,
    kunci: kunciTerlihat ? r.kunci : null,
    bobot: r.bobot,
    urutan: r.urutan,
  }
}

function toLabDTO(r: LabRow): LabDTO {
  return {
    id: r.id,
    kursus_id: r.kursus_id,
    kursus_judul: r.kursus_judul,
    judul: r.judul,
    deskripsi: r.deskripsi,
    bahasa: r.bahasa,
    deadline: iso(r.deadline),
    created_at: iso(r.created_at) ?? '',
    updated_at: iso(r.updated_at) ?? '',
  }
}

function toPengumpulanDTO(r: PengumpulanRow): PengumpulanLabDTO {
  return {
    id: r.id,
    lab_id: r.lab_id,
    mahasiswa_id: r.mahasiswa_id,
    mahasiswa_nama: r.mahasiswa_nama,
    kode: r.kode,
    status: r.status,
    nilai: num(r.nilai),
    komentar_dosen: r.komentar_dosen,
    dinilai_oleh: r.dinilai_oleh,
    created_at: iso(r.created_at) ?? '',
    updated_at: iso(r.updated_at) ?? '',
  }
}

/** Rincian benar/salah per soal untuk satu percobaan (kunci selalu terlihat di sini). */
function buildRincian(soal: SoalRow[], jawaban: Record<string, string>): RincianJawabanDTO[] {
  return soal.map((s) => {
    const jawab = jawaban[s.id] ?? null
    return {
      soal_id: s.id,
      pertanyaan: s.pertanyaan,
      jawaban: jawab,
      kunci: s.kunci,
      benar: jawab === s.kunci,
      bobot: s.bobot,
    }
  })
}

function toPercobaanDTO(r: PercobaanRow, soal: SoalRow[]): PercobaanHasilDTO {
  return {
    id: r.id,
    kuis_id: r.kuis_id,
    mahasiswa_id: r.mahasiswa_id,
    mahasiswa_nama: r.mahasiswa_nama,
    jawaban: r.jawaban ?? {},
    nilai: num(r.nilai),
    status: r.status,
    dimulai_at: iso(r.dimulai_at) ?? '',
    selesai_at: iso(r.selesai_at),
    rincian: buildRincian(soal, r.jawaban ?? {}),
  }
}

// ---------------------------------------------------------------------------
// Fragmen SELECT
// ---------------------------------------------------------------------------

const KURSUS_SELECT = `
  SELECT k.id, k.mata_kuliah_id, mk.kode AS mata_kuliah_kode, mk.nama AS mata_kuliah_nama,
         k.judul, k.deskripsi, k.dosen_id, u.nama AS dosen_nama, k.status,
         k.created_at, k.updated_at
  FROM kursus k
  JOIN mata_kuliah mk ON mk.id = k.mata_kuliah_id
  JOIN users u ON u.id = k.dosen_id`

const KUIS_SELECT = `
  SELECT q.id, q.kursus_id, k.judul AS kursus_judul, q.judul, q.deskripsi,
         q.durasi_menit, q.dibuka_at, q.ditutup_at, q.status,
         (SELECT count(*)::int FROM soal_kuis s WHERE s.kuis_id = q.id) AS jumlah_soal,
         q.created_at, q.updated_at
  FROM kuis q
  JOIN kursus k ON k.id = q.kursus_id`

const LAB_SELECT = `
  SELECT l.id, l.kursus_id, k.judul AS kursus_judul, l.judul, l.deskripsi,
         l.bahasa, l.deadline, l.created_at, l.updated_at
  FROM lab l
  JOIN kursus k ON k.id = l.kursus_id`

const PENGUMPULAN_SELECT = `
  SELECT p.id, p.lab_id, p.mahasiswa_id, u.nama AS mahasiswa_nama,
         p.kode, p.status, p.nilai, p.komentar_dosen, p.dinilai_oleh,
         p.created_at, p.updated_at
  FROM pengumpulan_lab p
  JOIN users u ON u.id = p.mahasiswa_id`

// ---------------------------------------------------------------------------
// Helper internal
// ---------------------------------------------------------------------------

/** Kursus mentah (tanpa JOIN label) — untuk cek kepemilikan pengampu. */
async function getKursusRaw(id: string): Promise<{ id: string; dosen_id: string } | null> {
  const sql = getSql()
  const rows = await sql<Array<{ id: string; dosen_id: string }>>`
    SELECT id, dosen_id FROM kursus WHERE id = ${id} LIMIT 1`
  return rows[0] ?? null
}

/** Dosen harus pengampu kursus itu; admin selalu lolos. */
function requirePengampu(auth: ServiceAuth, kursus: { dosen_id: string }): void {
  if (isAdmin(auth)) return
  if (isDosen(auth) && kursus.dosen_id === auth.userId) return
  throw new AppError(403, 'FORBIDDEN', 'Hanya dosen pengampu kursus ini atau Admin Jurusan yang boleh melakukannya')
}

async function assertDosenAktif(userId: string): Promise<void> {
  const sql = getSql()
  const rows = await sql<Array<{ user_id: string }>>`
    SELECT user_id FROM pengguna_peran
    WHERE user_id = ${userId} AND role = 'dosen' AND aktif = TRUE LIMIT 1`
  if (!rows[0]) {
    throw validationError('Dosen pengampu harus dosen aktif yang terdaftar', [
      { field: 'dosen_id', issue: 'bukan dosen aktif' },
    ])
  }
}

// ---------------------------------------------------------------------------
// Service — 16 method kontrak ElearningService
// ---------------------------------------------------------------------------

export const elearningService: ElearningService = {
  // --- I01 — daftar kursus (non-admin dipaksa 'aktif') ---
  async listKursus(auth, query) {
    const sql = getSql()
    const statusFilter = isAdmin(auth) ? (query.status ?? null) : 'aktif'
    const rows = await sql<Array<KursusRow>>`
      ${sql.unsafe(KURSUS_SELECT)}
      WHERE (${statusFilter}::text IS NULL OR k.status = ${statusFilter}::kursus_status_enum)
      ORDER BY k.created_at DESC, k.id DESC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM kursus k
      WHERE (${statusFilter}::text IS NULL OR k.status = ${statusFilter}::kursus_status_enum)`
    return { items: rows.map(toKursusDTO), total: counted[0]?.n ?? 0 }
  },

  // --- I02 — detail kursus (materi + kuis ringkas + lab ringkas) ---
  async getKursusDetail(auth, id) {
    const sql = getSql()
    const rows = await sql<Array<KursusRow>>`
      ${sql.unsafe(KURSUS_SELECT)}
      WHERE k.id = ${id} LIMIT 1`
    const row = rows[0]
    if (!row) return null
    const materi = await sql<Array<MateriRow>>`
      SELECT id, kursus_id, judul, tipe, isi, urutan, created_at, updated_at
      FROM materi_kursus WHERE kursus_id = ${id} ORDER BY urutan ASC, created_at ASC`
    const kuis = await sql<Array<KuisRow>>`
      ${sql.unsafe(KUIS_SELECT)}
      WHERE q.kursus_id = ${id} ORDER BY q.created_at ASC`
    const lab = await sql<Array<LabRow>>`
      ${sql.unsafe(LAB_SELECT)}
      WHERE l.kursus_id = ${id} ORDER BY l.created_at ASC`
    const detail: KursusDetailDTO = {
      kursus: toKursusDTO(row),
      materi: materi.map(toMateriDTO),
      kuis: kuis.map(toKuisRingkas),
      lab: lab.map((l): LabRingkasDTO => ({
        id: l.id,
        kursus_id: l.kursus_id,
        judul: l.judul,
        deskripsi: l.deskripsi,
        bahasa: l.bahasa,
        deadline: iso(l.deadline),
      })),
    }
    return detail
  },

  // --- I03 — buat kursus (dosen = pengampu; admin wajib isi dosen_id) ---
  async createKursus(auth, input) {
    const sql = getSql()
    const matkul = await sql<Array<{ id: string }>>`
      SELECT id FROM mata_kuliah WHERE id = ${input.mata_kuliah_id} LIMIT 1`
    if (!matkul[0]) {
      throw validationError('Mata kuliah tidak ditemukan', [{ field: 'mata_kuliah_id', issue: 'tidak ada' }])
    }
    let dosenId: string
    if (isDosen(auth)) {
      dosenId = auth.userId
    } else {
      if (!input.dosen_id) {
        throw validationError('Admin wajib mengisi dosen pengampu kursus', [{ field: 'dosen_id', issue: 'wajib diisi' }])
      }
      await assertDosenAktif(input.dosen_id)
      dosenId = input.dosen_id
    }
    const id = crypto.randomUUID()
    const inserted = (await sql`
      INSERT INTO kursus (id, mata_kuliah_id, judul, deskripsi, dosen_id, status)
      VALUES (${id}, ${input.mata_kuliah_id}, ${input.judul}, ${input.deskripsi ?? null},
              ${dosenId}, ${input.status ?? 'aktif'})
      RETURNING id`) as Array<{ id: string }>
    if (!inserted[0]) throw new Error('INSERT kursus tidak mengembalikan baris')
    const created = await sql<Array<KursusRow>>`
      ${sql.unsafe(KURSUS_SELECT)}
      WHERE k.id = ${id} LIMIT 1`
    if (!created[0]) throw new Error('Kursus baru tidak ditemukan setelah commit')
    return toKursusDTO(created[0])
  },

  // --- I04 — daftar materi kursus ---
  async listMateri(auth, kursusId, query) {
    const sql = getSql()
    const kursus = await getKursusRaw(kursusId)
    if (!kursus) throw notFound('Kursus')
    const rows = await sql<Array<MateriRow>>`
      SELECT id, kursus_id, judul, tipe, isi, urutan, created_at, updated_at
      FROM materi_kursus WHERE kursus_id = ${kursusId}
      ORDER BY urutan ASC, created_at ASC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM materi_kursus WHERE kursus_id = ${kursusId}`
    return { items: rows.map(toMateriDTO), total: counted[0]?.n ?? 0 }
  },

  // --- I05 — tambah materi (pengampu/admin) ---
  async createMateri(auth, kursusId, input) {
    const sql = getSql()
    const kursus = await getKursusRaw(kursusId)
    if (!kursus) throw notFound('Kursus')
    requirePengampu(auth, kursus)
    const id = crypto.randomUUID()
    const inserted = (await sql`
      INSERT INTO materi_kursus (id, kursus_id, judul, tipe, isi, urutan)
      VALUES (${id}, ${kursusId}, ${input.judul}, ${input.tipe}, ${input.isi}, ${input.urutan ?? 0})
      RETURNING id, kursus_id, judul, tipe, isi, urutan, created_at, updated_at`) as Array<MateriRow>
    if (!inserted[0]) throw new Error('INSERT materi_kursus tidak mengembalikan baris')
    return toMateriDTO(inserted[0])
  },

  // --- I06 — daftar kuis kursus ---
  async listKuis(auth, kursusId, query) {
    const sql = getSql()
    const kursus = await getKursusRaw(kursusId)
    if (!kursus) throw notFound('Kursus')
    const rows = await sql<Array<KuisRow>>`
      ${sql.unsafe(KUIS_SELECT)}
      WHERE q.kursus_id = ${kursusId}
      ORDER BY q.created_at ASC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM kuis WHERE kursus_id = ${kursusId}`
    return { items: rows.map(toKuisRingkas), total: counted[0]?.n ?? 0 }
  },

  // --- I07 — buat kuis + soal sekaligus (pengampu/admin; audit dalam tx) ---
  async createKuis(auth, kursusId, input) {
    const sql = getSql()
    const kursus = await getKursusRaw(kursusId)
    if (!kursus) throw notFound('Kursus')
    requirePengampu(auth, kursus)
    if (!input.soal || input.soal.length < 1) {
      throw validationError('Kuis wajib punya minimal 1 soal', [{ field: 'soal', issue: 'minimal 1 soal' }])
    }
    const dibukaAt = parseDate(input.dibuka_at, 'dibuka_at')
    const ditutupAt = parseDate(input.ditutup_at, 'ditutup_at')
    if (dibukaAt && ditutupAt && dibukaAt >= ditutupAt) {
      throw validationError('dibuka_at harus sebelum ditutup_at', [{ field: 'ditutup_at', issue: 'harus setelah dibuka_at' }])
    }
    const id = crypto.randomUUID()
    try {
      await sql.begin(async (tx) => {
        await tx`
          INSERT INTO kuis (id, kursus_id, judul, deskripsi, durasi_menit, dibuka_at, ditutup_at, status)
          VALUES (${id}, ${kursusId}, ${input.judul}, ${input.deskripsi ?? null},
                  ${input.durasi_menit ?? null}, ${dibukaAt}, ${ditutupAt}, ${input.status ?? 'draft'})`
        for (let i = 0; i < input.soal.length; i++) {
          const s = input.soal[i]
          await tx`
            INSERT INTO soal_kuis (id, kuis_id, pertanyaan, opsi_a, opsi_b, opsi_c, opsi_d, kunci, bobot, urutan)
            VALUES (${crypto.randomUUID()}, ${id}, ${s.pertanyaan}, ${s.opsi_a}, ${s.opsi_b}, ${s.opsi_c}, ${s.opsi_d},
                    ${s.kunci}, ${s.bobot ?? 1}, ${s.urutan ?? i + 1})`
        }
        await writeAudit(asAuditTx(tx), {
          actor: auth.userId,
          role: auth.activeRole,
          action: AUDIT_KUIS_DIBUAT,
          entity: ENTITY_KUIS,
          entityId: id,
          meta: { judul: input.judul, kursus_id: kursusId, jumlah_soal: input.soal.length, status: input.status ?? 'draft' },
        })
      })
    } catch (e) {
      throw mapPgError(e)
    }
    const created = await elearningService.getKuis(auth, id)
    if (!created) throw new Error('Kuis baru tidak ditemukan setelah commit')
    return created
  },

  // --- I08 — detail kuis + soal (kunci null untuk mahasiswa) ---
  async getKuis(auth, id) {
    const sql = getSql()
    const rows = await sql<Array<KuisRow>>`
      ${sql.unsafe(KUIS_SELECT)}
      WHERE q.id = ${id} LIMIT 1`
    const row = rows[0]
    if (!row) return null
    const soal = await sql<Array<SoalRow>>`
      SELECT id, kuis_id, pertanyaan, opsi_a, opsi_b, opsi_c, opsi_d, kunci, bobot, urutan
      FROM soal_kuis WHERE kuis_id = ${id} ORDER BY urutan ASC, created_at ASC`
    const kunciTerlihat = auth.activeRole !== 'mahasiswa'
    const detail: KuisDetailDTO = {
      id: row.id,
      kursus_id: row.kursus_id,
      kursus_judul: row.kursus_judul,
      judul: row.judul,
      deskripsi: row.deskripsi,
      durasi_menit: row.durasi_menit,
      dibuka_at: iso(row.dibuka_at),
      ditutup_at: iso(row.ditutup_at),
      status: row.status,
      soal: soal.map((s) => toSoalDTO(s, kunciTerlihat)),
      created_at: iso(row.created_at) ?? '',
      updated_at: iso(row.updated_at) ?? '',
    }
    return detail
  },

  // --- I09 — jawab kuis (mahasiswa; nilai otomatis; audit dalam tx) ---
  async jawabKuis(auth, id, input) {
    const sql = getSql()
    const kuisRows = await sql<Array<KuisRow>>`
      ${sql.unsafe(KUIS_SELECT)}
      WHERE q.id = ${id} LIMIT 1`
    const kuis = kuisRows[0]
    if (!kuis) throw notFound('Kuis')
    if (kuis.status !== 'dibuka') {
      throw invalidTransition(`Kuis berstatus ${kuis.status} — hanya kuis yang dibuka yang bisa dijawab`)
    }
    if (kuis.ditutup_at && new Date(String(kuis.ditutup_at)).getTime() < Date.now()) {
      throw invalidTransition('Kuis sudah melewati batas waktu penutupan')
    }
    const soal = await sql<Array<SoalRow>>`
      SELECT id, kuis_id, pertanyaan, opsi_a, opsi_b, opsi_c, opsi_d, kunci, bobot, urutan
      FROM soal_kuis WHERE kuis_id = ${id} ORDER BY urutan ASC, created_at ASC`
    if (soal.length < 1) {
      throw invalidTransition('Kuis ini belum punya soal')
    }
    const soalIds = new Set(soal.map((s) => s.id))
    for (const key of Object.keys(input.jawaban ?? {})) {
      if (!soalIds.has(key)) {
        throw validationError('Jawaban mengandung soal yang bukan milik kuis ini', [
          { field: 'jawaban', issue: `soal ${key} tidak ada di kuis ini` },
        ])
      }
    }
    const totalBobot = soal.reduce((a, s) => a + s.bobot, 0)
    const benarBobot = soal.reduce((a, s) => a + ((input.jawaban ?? {})[s.id] === s.kunci ? s.bobot : 0), 0)
    const nilai = totalBobot > 0 ? round2((benarBobot / totalBobot) * 100) : 0
    const percobaanId = crypto.randomUUID()
    try {
      await sql.begin(async (tx) => {
        const existing = (await tx`
          SELECT id FROM percobaan_kuis WHERE kuis_id = ${id} AND mahasiswa_id = ${auth.userId} LIMIT 1`) as Array<{ id: string }>
        if (existing[0]) {
          throw new AppError(409, 'CONFLICT_DETECTED', 'Kuis ini sudah pernah dijawab — satu percobaan per mahasiswa')
        }
        await tx`
          INSERT INTO percobaan_kuis (id, kuis_id, mahasiswa_id, jawaban, nilai, status, selesai_at)
          VALUES (${percobaanId}, ${id}, ${auth.userId}, ${sql.json(input.jawaban ?? {})},
                  ${nilai}, 'selesai', now())`
        await writeAudit(asAuditTx(tx), {
          actor: auth.userId,
          role: auth.activeRole,
          action: AUDIT_KUIS_DIJAWAB,
          entity: ENTITY_PERCOBAAN,
          entityId: percobaanId,
          meta: { kuis_id: id, nilai, benar_bobot: benarBobot, total_bobot: totalBobot },
        })
      })
    } catch (e) {
      throw mapPgError(e)
    }
    const rows = await sql<Array<PercobaanRow>>`
      SELECT p.id, p.kuis_id, p.mahasiswa_id, u.nama AS mahasiswa_nama,
             p.jawaban, p.nilai, p.status, p.dimulai_at, p.selesai_at
      FROM percobaan_kuis p
      JOIN users u ON u.id = p.mahasiswa_id
      WHERE p.id = ${percobaanId} LIMIT 1`
    const row = rows[0]
    if (!row) throw new Error('Percobaan tidak ditemukan setelah commit')
    return toPercobaanDTO(row, soal)
  },

  // --- I10 — hasil kuis (mahasiswa: 'saya'; dosen/admin: 'rekap') ---
  async getHasilKuis(auth, id) {
    const sql = getSql()
    const kuisRows = await sql<Array<KuisRow>>`
      ${sql.unsafe(KUIS_SELECT)}
      WHERE q.id = ${id} LIMIT 1`
    if (!kuisRows[0]) return null
    const soal = await sql<Array<SoalRow>>`
      SELECT id, kuis_id, pertanyaan, opsi_a, opsi_b, opsi_c, opsi_d, kunci, bobot, urutan
      FROM soal_kuis WHERE kuis_id = ${id} ORDER BY urutan ASC, created_at ASC`
    if (auth.activeRole === 'mahasiswa') {
      const rows = await sql<Array<PercobaanRow>>`
        SELECT p.id, p.kuis_id, p.mahasiswa_id, u.nama AS mahasiswa_nama,
               p.jawaban, p.nilai, p.status, p.dimulai_at, p.selesai_at
        FROM percobaan_kuis p
        JOIN users u ON u.id = p.mahasiswa_id
        WHERE p.kuis_id = ${id} AND p.mahasiswa_id = ${auth.userId} LIMIT 1`
      const hasil: HasilKuisDTO = {
        kuis_id: id,
        mode: 'saya',
        percobaan: rows[0] ? toPercobaanDTO(rows[0], soal) : null,
        rekap: null,
      }
      return hasil
    }
    const peserta = await sql<Array<PercobaanRow>>`
      SELECT p.id, p.kuis_id, p.mahasiswa_id, u.nama AS mahasiswa_nama,
             p.jawaban, p.nilai, p.status, p.dimulai_at, p.selesai_at
      FROM percobaan_kuis p
      JOIN users u ON u.id = p.mahasiswa_id
      WHERE p.kuis_id = ${id} ORDER BY p.selesai_at ASC NULLS LAST, p.dimulai_at ASC`
    const nilaiSelesai = peserta.map((p) => num(p.nilai)).filter((n): n is number => n !== null)
    const rataRata = nilaiSelesai.length > 0
      ? round2(nilaiSelesai.reduce((a, b) => a + b, 0) / nilaiSelesai.length)
      : null
    const hasil: HasilKuisDTO = {
      kuis_id: id,
      mode: 'rekap',
      percobaan: null,
      rekap: {
        kuis_id: id,
        jumlah_peserta: peserta.length,
        rata_rata: rataRata,
        peserta: peserta.map((p) => ({
          mahasiswa_id: p.mahasiswa_id,
          mahasiswa_nama: p.mahasiswa_nama,
          nilai: num(p.nilai),
          status: p.status,
          selesai_at: iso(p.selesai_at),
        })),
      },
    }
    return hasil
  },

  // --- I11 — daftar lab kursus ---
  async listLab(auth, kursusId, query) {
    const sql = getSql()
    const kursus = await getKursusRaw(kursusId)
    if (!kursus) throw notFound('Kursus')
    const rows = await sql<Array<LabRow>>`
      ${sql.unsafe(LAB_SELECT)}
      WHERE l.kursus_id = ${kursusId}
      ORDER BY l.created_at ASC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM lab WHERE kursus_id = ${kursusId}`
    return { items: rows.map(toLabDTO), total: counted[0]?.n ?? 0 }
  },

  // --- I13 — detail satu lab ---
  async getLab(auth, id) {
    const sql = getSql()
    const rows = await sql<Array<LabRow>>`
      ${sql.unsafe(LAB_SELECT)}
      WHERE l.id = ${id} LIMIT 1`
    const row = rows[0]
    if (!row) return null
    return toLabDTO(row)
  },

  // --- I12 — buat lab (pengampu/admin) ---
  async createLab(auth, kursusId, input) {
    const sql = getSql()
    const kursus = await getKursusRaw(kursusId)
    if (!kursus) throw notFound('Kursus')
    requirePengampu(auth, kursus)
    const deadline = parseDate(input.deadline, 'deadline')
    const id = crypto.randomUUID()
    const inserted = (await sql`
      INSERT INTO lab (id, kursus_id, judul, deskripsi, bahasa, deadline)
      VALUES (${id}, ${kursusId}, ${input.judul}, ${input.deskripsi ?? null}, ${input.bahasa}, ${deadline})
      RETURNING id`) as Array<{ id: string }>
    if (!inserted[0]) throw new Error('INSERT lab tidak mengembalikan baris')
    const created = await elearningService.getLab(auth, id)
    if (!created) throw new Error('Lab baru tidak ditemukan setelah commit')
    return created
  },

  // --- I14 — kumpulkan kode lab (mahasiswa; upsert sebelum dinilai) ---
  async kumpulkanLab(auth, labId, input) {
    const sql = getSql()
    const labRows = await sql<Array<LabRow>>`
      ${sql.unsafe(LAB_SELECT)}
      WHERE l.id = ${labId} LIMIT 1`
    const lab = labRows[0]
    if (!lab) throw notFound('Lab')
    if (input.bahasa.trim().toLowerCase() !== lab.bahasa.trim().toLowerCase()) {
      throw validationError(`Bahasa pengumpulan harus ${lab.bahasa} (lab ini memakai ${lab.bahasa})`, [
        { field: 'bahasa', issue: `harus ${lab.bahasa}` },
      ])
    }
    const existing = await sql<Array<PengumpulanRow>>`
      SELECT p.id, p.lab_id, p.mahasiswa_id, u.nama AS mahasiswa_nama,
             p.kode, p.status, p.nilai, p.komentar_dosen, p.dinilai_oleh,
             p.created_at, p.updated_at
      FROM pengumpulan_lab p
      JOIN users u ON u.id = p.mahasiswa_id
      WHERE p.lab_id = ${labId} AND p.mahasiswa_id = ${auth.userId} LIMIT 1`
    const row = existing[0]
    if (row && row.status === 'dinilai') {
      throw invalidTransition('Pengumpulan sudah dinilai — tidak bisa mengumpulkan ulang')
    }
    if (row) {
      const updated = (await sql`
        UPDATE pengumpulan_lab SET kode = ${input.kode}, updated_at = now()
        WHERE id = ${row.id}
        RETURNING id`) as Array<{ id: string }>
      if (!updated[0]) throw new Error('UPDATE pengumpulan_lab tidak mengembalikan baris')
      const fresh = await sql<Array<PengumpulanRow>>`
        ${sql.unsafe(PENGUMPULAN_SELECT)}
        WHERE p.id = ${row.id} LIMIT 1`
      if (!fresh[0]) throw new Error('Pengumpulan tidak ditemukan setelah update')
      return toPengumpulanDTO(fresh[0])
    }
    const id = crypto.randomUUID()
    const inserted = (await sql`
      INSERT INTO pengumpulan_lab (id, lab_id, mahasiswa_id, kode, status)
      VALUES (${id}, ${labId}, ${auth.userId}, ${input.kode}, 'dikumpulkan')
      RETURNING id`) as Array<{ id: string }>
    if (!inserted[0]) throw new Error('INSERT pengumpulan_lab tidak mengembalikan baris')
    const created = await sql<Array<PengumpulanRow>>`
      ${sql.unsafe(PENGUMPULAN_SELECT)}
      WHERE p.id = ${id} LIMIT 1`
    if (!created[0]) throw new Error('Pengumpulan tidak ditemukan setelah commit')
    return toPengumpulanDTO(created[0])
  },

  // --- I15 — daftar pengumpulan lab (dosen/admin: semua; mahasiswa: miliknya) ---
  async listPengumpulan(auth, labId, query) {
    const sql = getSql()
    const labRows = await sql<Array<{ id: string }>>`
      SELECT id FROM lab WHERE id = ${labId} LIMIT 1`
    if (!labRows[0]) throw notFound('Lab')
    const ownOnly = auth.activeRole === 'mahasiswa'
    const rows = await sql<Array<PengumpulanRow>>`
      ${sql.unsafe(PENGUMPULAN_SELECT)}
      WHERE p.lab_id = ${labId}
        AND (${ownOnly}::boolean IS FALSE OR p.mahasiswa_id = ${auth.userId})
      ORDER BY p.created_at ASC
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`
    const counted = await sql<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM pengumpulan_lab p
      WHERE p.lab_id = ${labId}
        AND (${ownOnly}::boolean IS FALSE OR p.mahasiswa_id = ${auth.userId})`
    return { items: rows.map(toPengumpulanDTO), total: counted[0]?.n ?? 0 }
  },

  // --- I16 — nilai pengumpulan lab (pengampu/admin; audit dalam tx) ---
  async nilaiPengumpulan(auth, id, input) {
    const sql = getSql()
    const updated = await sql.begin(async (tx) => {
      const rows = (await tx`
        SELECT p.id, p.lab_id, p.mahasiswa_id, u.nama AS mahasiswa_nama,
               p.kode, p.status, p.nilai, p.komentar_dosen, p.dinilai_oleh,
               p.created_at, p.updated_at
        FROM pengumpulan_lab p
        JOIN users u ON u.id = p.mahasiswa_id
        WHERE p.id = ${id} FOR UPDATE OF p`) as Array<PengumpulanRow>
      const row = rows[0]
      if (!row) return null
      if (row.status === 'dinilai') {
        throw invalidTransition('Pengumpulan sudah dinilai — tidak bisa dinilai ulang')
      }
      const labRows = (await tx`
        SELECT l.id, l.kursus_id, k.dosen_id FROM lab l
        JOIN kursus k ON k.id = l.kursus_id
        WHERE l.id = ${row.lab_id} LIMIT 1`) as Array<{ id: string; kursus_id: string; dosen_id: string }>
      const lab = labRows[0]
      if (!lab) throw notFound('Lab')
      requirePengampu(auth, { dosen_id: lab.dosen_id })
      await tx`
        UPDATE pengumpulan_lab
        SET nilai = ${input.nilai}, komentar_dosen = ${input.komentar_dosen ?? null},
            status = 'dinilai', dinilai_oleh = ${auth.userId}, updated_at = now()
        WHERE id = ${id}`
      await writeAudit(asAuditTx(tx), {
        actor: auth.userId,
        role: auth.activeRole,
        action: AUDIT_LAB_DINILAI,
        entity: ENTITY_PENGUMPULAN,
        entityId: id,
        meta: { lab_id: row.lab_id, mahasiswa_id: row.mahasiswa_id, nilai: input.nilai },
        sebelum: { status: row.status, nilai: num(row.nilai) },
      })
      return id
    })
    if (!updated) return null
    const fresh = await sql<Array<PengumpulanRow>>`
      ${sql.unsafe(PENGUMPULAN_SELECT)}
      WHERE p.id = ${id} LIMIT 1`
    if (!fresh[0]) return null
    return toPengumpulanDTO(fresh[0])
  },
}

// Re-export tipe kontrak supaya pemanggil service tidak perlu mengimpor routes.
export type { ElearningService, ServiceAuth }
export type { KursusDTO, KuisDetailDTO, LabDTO, PengumpulanLabDTO, PercobaanHasilDTO }
