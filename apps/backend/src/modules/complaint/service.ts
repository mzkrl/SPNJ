// SuperPNJ — Modul C Pengaduan — SERVICE (Sprint 1).
// Implementasi ComplaintService (kontrak di routes.ts — interface + bentuk
// Laporan/LaporanDetail/LaporanUpdate/LaporanAnalytics).
//
// Aturan yang ditegakkan (fondasi §1.3.4, OpenAPI §2.4/§3, security P0-05):
// - Status flow kanonik: diajukan -> diverifikasi/ditolak;
//   diverifikasi -> ditindaklanjuti/ditolak; ditindaklanjuti -> selesai;
//   selesai/ditolak terminal. Status SAMA + pesan (D-8) = tambah catatan
//   tanpa pindah status. Lompat/mundur -> 422 INVALID_TRANSITION.
// - Scope baca (IDOR -> 404, bukan 403 — panduan §2d): mahasiswa hanya
//   laporan miliknya; admin_jurusan semua antrean; pengelola_fasilitas hanya
//   laporan yang petugas_id-nya = staf miliknya.
// - Setiap mutasi dalam sql.begin(): mutasi + laporan_update + audit_log
//   (core/audit.write — kolom `sebelum`/`sesudah` terisi) + notifikasi
//   (Core dispatchDomainEvent) — commit/rollback bersama (P0-05). Modul
//   TIDAK PERNAH INSERT langsung ke audit_log/notifikasi (L4).
// - Anti-duplikasi C102 (UC-22): Idempotency-Key (core/idempotency, 24 jam,
//   replay hasil pertama) + sidik-jari isi (60 detik) -> 409 DUPLICATE.
// - `pelapor_id` (mahasiswa.id) TIDAK PERNAH keluar di respons Laporan
//   (interface routes.ts tidak memuatnya): mahasiswa.id != users.id, dan
//   test C101 membandingkan pelapor_id (bila ada) dengan users.id.
// - Lampiran: foto_url/lampiran_url adalah object key MinIO (routes yang
//   meng-upload via core/upload.ts); service hanya menyimpan + me-resolve
//   key untuk download (routes yang men-stream via streamFromMinio).
import { createHash } from 'node:crypto'
import { write as auditWrite, type AuditTx } from '../../core/audit'
import { escapeLikePattern, getSql } from '../../core/db'
import {
  idempotencyClaimTx,
  idempotencyFillTx,
  idempotencyGet,
  type IdempotentResponse,
} from '../../core/idempotency'
import { dispatchDomainEvent, type Tx as CoreTx } from '../../core/notifications'
import { AppError, notFound } from '../../errors'
import type {
  ComplaintService,
  Laporan,
  LaporanAnalytics,
  LaporanDetail,
  LaporanKategori,
  LaporanStatus,
  LaporanUpdate,
  Petugas,
} from './routes'

/** Transisi maju yang diizinkan — fondasi §1.3.4 (bukan tabel Core). */
const TRANSITIONS: Record<LaporanStatus, LaporanStatus[]> = {
  diajukan: ['diverifikasi', 'ditolak'],
  diverifikasi: ['ditindaklanjuti', 'ditolak'],
  ditindaklanjuti: ['selesai'],
  selesai: [],
  ditolak: [],
}

/** Jendela anti-duplikasi isi (klik ganda / retry jaringan) — 60 detik. */
const DEDUPE_TTL_MS = 60_000
const recentCreates = new Map<string, number>()

function dedupeFingerprint(args: {
  pelaporUserId: string
  kategori: LaporanKategori
  lokasi: string
  fasilitasId?: string | null
  deskripsi: string
  fotoUrl?: string | null
}): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        args.pelaporUserId,
        args.kategori,
        args.lokasi,
        args.fasilitasId ?? null,
        args.deskripsi,
        args.fotoUrl ?? null,
      ]),
    )
    .digest('hex')
}

function dedupeCheck(fingerprint: string): void {
  const at = recentCreates.get(fingerprint)
  if (at !== undefined && Date.now() - at < DEDUPE_TTL_MS) {
    throw new AppError(
      409,
      'DUPLICATE',
      'Laporan yang sama sudah dikirim baru saja — kirim ganda ditolak (UC-22).',
    )
  }
}

function dedupeRemember(fingerprint: string): void {
  if (recentCreates.size > 1000) {
    const now = Date.now()
    for (const [k, at] of recentCreates) if (now - at >= DEDUPE_TTL_MS) recentCreates.delete(k)
  }
  recentCreates.set(fingerprint, Date.now())
}

/**
 * Sentinel klaim-kunci kalah (putaran 8, C102): dilempar di dalam
 * `sql.begin` supaya transaksi (klaim + INSERT laporan) ROLLBACK, lalu
 * ditangkap pemanggil untuk mem-poll hasil pemenang. BUKAN AppError —
 * tidak boleh sampai ke klien.
 */
const IDEMPOTENCY_CONFLICT = Symbol('idempotency-conflict')

/**
 * Poll hasil replay pemenang klaim (putaran 8, C102 — pola jeda E06,
 * routes event: pemenang PUT tepat setelah tx-nya commit, dan satu cek
 * langsung masih bisa mendahului commit itu). null = pemenang rollback
 * (klaim ikut batal) atau pemenang belum selesai — pemanggil klaim ulang.
 */
async function pollIdempotencyReplay(userId: string, key: string): Promise<IdempotentResponse | null> {
  for (const delayMs of [0, 15, 30, 60, 120, 240]) {
    if (delayMs > 0) await Bun.sleep(delayMs)
    const hit = await idempotencyGet('laporan', userId, 'create', key)
    if (hit) return hit
  }
  return null
}

// ---------------------------------------------------------------------------
// Baris DB -> bentuk API (interface routes.ts)
// ---------------------------------------------------------------------------

interface LaporanRow {
  id: string
  kategori: LaporanKategori
  lokasi: string
  fasilitas_id: string | null
  deskripsi: string
  foto_url: string | null
  status: LaporanStatus
  petugas_id: string | null
  /** Nama petugas (users.nama via staf) — NULL bila belum ditugaskan/tidak
   *  ter-resolve. Walkthrough 28 Nov 2026 #3: tanpa field ini detail
   *  menampilkan 'Petugas belum tercatat' padahal petugas_id terisi. */
  petugas_nama?: string | null
  /** Nama pelapor (users.nama via mahasiswa) — NULL bila mask (lihat
   *  PELAPOR_NAMA_SEE_ROLES) atau tidak ter-resolve. */
  pelapor_nama?: string | null
  pelapor_id?: string
  pelapor_user_id?: string | null
  eta: Date | string | null
  created_at: Date | string
  updated_at: Date | string
}

interface LaporanUpdateRow {
  id: string
  laporan_id: string
  penulis_id: string
  /** Nama penulis update (users.nama) — NULL bila tidak ter-resolve. */
  penulis_nama?: string | null
  status_baru: LaporanStatus
  pesan: string
  lampiran_url: string | null
  created_at: Date | string
}

const iso = (v: Date | string | null): string | null =>
  v === null ? null : v instanceof Date ? v.toISOString() : new Date(v).toISOString()

/**
 * Walkthrough 28 Nov 2026 #3 — siapa yang boleh melihat nama asli pelapor:
 * petugas (pengelola_fasilitas — akun demo petugas@demo.pnj.ac.id sendiri
 * ber-role admin_jurusan, jadi ketiganya tercakup), super_admin, dan
 * admin_jurusan, PLUS pelapor sendiri (dicek via mahasiswa_id di pemanggil).
 * Peran lain yang boleh membaca laporan (dosen, mahasiswa/pengurus ormawa
 * bukan pemilik) mendapat `pelapor_nama: null` — mask, bukan 403/404.
 * Aturan ini KONSERVATIF dan sengaja: nama pelapor adalah data pribadi;
 * bila koordinator memutuskan dosen juga boleh melihat, tambahkan 'dosen'
 * ke set ini (satu tempat).
 */
const PELAPOR_NAMA_SEE_ROLES: ReadonlySet<string> = new Set([
  'pengelola_fasilitas',
  'super_admin',
  'admin_jurusan',
])

function toLaporan(r: LaporanRow, showPelaporNama: boolean): Laporan {
  return {
    id: r.id,
    kategori: r.kategori,
    lokasi: r.lokasi,
    fasilitas_id: r.fasilitas_id,
    deskripsi: r.deskripsi,
    foto_url: r.foto_url,
    status: r.status,
    petugas_id: r.petugas_id,
    petugas_nama: r.petugas_nama ?? null,
    // Mask: null (bukan string kosong) supaya frontend jatuh ke placeholder
    // 'Pelapor (nama disembunyikan bila bukan petugas)' — perilaku yang
    // memang diinginkan untuk viewer yang tidak berhak.
    pelapor_nama: showPelaporNama ? (r.pelapor_nama ?? null) : null,
    eta: iso(r.eta),
    created_at: iso(r.created_at) as string,
    updated_at: iso(r.updated_at) as string,
  }
}

function toLaporanUpdate(r: LaporanUpdateRow): LaporanUpdate {
  return {
    id: r.id,
    laporan_id: r.laporan_id,
    penulis_id: r.penulis_id,
    penulis_nama: r.penulis_nama ?? null,
    status_baru: r.status_baru,
    pesan: r.pesan,
    lampiran_url: r.lampiran_url,
    created_at: iso(r.created_at) as string,
  }
}

/** users.id -> users.nama (satu baris). null bila user tidak ada. */
async function userNameOf(userId: string): Promise<string | null> {
  const rows = (await getSql()`SELECT nama FROM users WHERE id = ${userId} LIMIT 1`) as Array<{
    nama: string
  }>
  return rows[0]?.nama ?? null
}

/** SELECT laporan + nama pelapor/petugas (dipakai detail + reread pasca-mutasi). */
const LAPORAN_ENRICHED_SELECT = `
  SELECT l.id, l.kategori, l.lokasi, l.fasilitas_id, l.deskripsi, l.foto_url,
         l.status, l.petugas_id, l.eta, l.created_at, l.updated_at, l.pelapor_id,
         up.nama AS pelapor_nama, ut.nama AS petugas_nama, m.user_id AS pelapor_user_id
  FROM laporan l
  LEFT JOIN mahasiswa m ON m.id = l.pelapor_id
  LEFT JOIN users up ON up.id = m.user_id
  LEFT JOIN staf s ON s.id = l.petugas_id
  LEFT JOIN users ut ON ut.id = s.user_id`

async function readLaporanEnriched(id: string): Promise<LaporanRow | null> {
  const sql = getSql()
  const rows = (await sql`
    ${sql.unsafe(LAPORAN_ENRICHED_SELECT)}
    WHERE l.id = ${id} LIMIT 1`) as unknown as LaporanRow[]
  return rows[0] ?? null
}

// ---------------------------------------------------------------------------
// Resolver identitas (users.id -> mahasiswa.id / staf.id)
// ---------------------------------------------------------------------------

async function mahasiswaIdOf(userId: string): Promise<string | null> {
  const rows = (await getSql()`SELECT id FROM mahasiswa WHERE user_id = ${userId}`) as Array<{
    id: string
  }>
  return rows[0]?.id ?? null
}

async function stafIdOf(userId: string): Promise<string | null> {
  const rows = (await getSql()`SELECT id FROM staf WHERE user_id = ${userId}`) as Array<{
    id: string
  }>
  return rows[0]?.id ?? null
}

async function stafUserIdOf(stafId: string): Promise<string | null> {
  const rows = (await getSql()`SELECT user_id FROM staf WHERE id = ${stafId}`) as Array<{
    user_id: string
  }>
  return rows[0]?.user_id ?? null
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

/**
 * Putaran 11 (SEDANG-2) — salinan lokal dari `isInternalObjectKey` di
 * routes.ts (service TIDAK boleh mengimpor routes — batas modul; predikatnya
 * kecil dan diduplikasi sengaja, sama seperti pola duplikasi yang
 * didokumentasikan di repo). `foto_url` HANYA boleh object key MinIO
 * internal (`laporan/<uuid>.jpg`); URL eksternal tidak pernah boleh
 * diperlakukan sebagai S3 key di `getLampiran`.
 */
function isInternalObjectKey(value: string): boolean {
  if (!value || value.trim() !== value) return false
  if (value.startsWith('/') || value.startsWith('\\') || value.startsWith('//')) return false
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return false
  if (/[\s\\?#]/.test(value)) return false
  if (value.split('/').includes('..')) return false
  return true
}

export const complaintService: ComplaintService = {
  async listReports(args) {
    const sql = getSql()
    // Scope baca (RBAC FIX 28 Nov 2026 — matriks §3 `complaint.read`):
    // - mahasiswa / pengurus ormawa: HANYA laporan miliknya (pelapor_id =
    //   baris mahasiswa pemanggil; tanpa baris mahasiswa -> daftar kosong).
    // - pengelola fasilitas: HANYA laporan terkait fasilitas (fasilitas_id
    //   NOT NULL). Skema TIDAK PUNYA pemetaan pengelola<->fasilitas, jadi
    //   "fasilitas kelolaannya" tidak bisa dipersempit lebih jauh (asumsi
    //   yang sama seperti facility/service.ts); JANGAN buka semua laporan.
    // - dosen / admin jurusan / super_admin: semua (dosen = lingkup
    //   jurusannya; tidak bisa dipersempit dari data laporan).
    const needsOwn =
      args.activeRole === 'mahasiswa' || args.activeRole === 'pengurus_ormawa'
    const mahasiswaId = needsOwn ? await mahasiswaIdOf(args.userId) : null
    if (needsOwn && !mahasiswaId) {
      return { items: [], total: 0 }
    }
    const scope = needsOwn
      ? sql`AND pelapor_id = ${mahasiswaId}`
      : args.activeRole === 'pengelola_fasilitas'
        ? sql`AND fasilitas_id IS NOT NULL`
        : sql``
    const byKategori =
      args.kategori !== undefined ? sql`AND kategori = ${args.kategori}` : sql``
    const byStatus =
      args.status !== undefined ? sql`AND status = ${args.status}` : sql``
    const byFasilitas =
      args.fasilitasId !== undefined && args.fasilitasId !== null
        ? sql`AND fasilitas_id = ${args.fasilitasId}`
        : sql``
    const byLokasi =
      args.lokasi !== undefined && args.lokasi.trim() !== ''
        ? sql`AND lokasi ILIKE ${`%${escapeLikePattern(args.lokasi.trim())}%`}`
        : sql``
    const order =
      args.sort === 'created_at' ? sql`l.created_at ASC` : sql`l.created_at DESC`
    const offset = (args.page - 1) * args.perPage
    const totalRows = (await sql`
      SELECT COUNT(*)::int AS total FROM laporan
      WHERE 1 = 1 ${scope} ${byKategori} ${byStatus} ${byFasilitas} ${byLokasi}`) as Array<{ total: number }>
    // SELECT diperkaya nama pelapor/petugas (JOIN, bukan N+1): kolom
    // `pelapor_id` ikut di-SELECT untuk uji kepemilikan per baris (mask).
    // ORDER BY dikualifikasi `l.` — JOIN ke users membuat `created_at`
    // ambigu bila tidak dikualifikasi.
    const rows = (await sql`
      SELECT l.id, l.kategori, l.lokasi, l.fasilitas_id, l.deskripsi, l.foto_url, l.status, l.petugas_id, l.eta, l.created_at, l.updated_at, l.pelapor_id,
             up.nama AS pelapor_nama, ut.nama AS petugas_nama
      FROM laporan l
      LEFT JOIN mahasiswa m ON m.id = l.pelapor_id
      LEFT JOIN users up ON up.id = m.user_id
      LEFT JOIN staf s ON s.id = l.petugas_id
      LEFT JOIN users ut ON ut.id = s.user_id
      WHERE 1 = 1 ${scope} ${byKategori} ${byStatus} ${byFasilitas} ${byLokasi}
      ORDER BY ${order} LIMIT ${args.perPage} OFFSET ${offset}`) as unknown as LaporanRow[]
    // Mask pelapor per baris: peran staf-trio + pelapor sendiri melihat nama
    // asli; viewer lain (dosen, mahasiswa bukan pemilik) mendapat null.
    const showByRole = PELAPOR_NAMA_SEE_ROLES.has(args.activeRole)
    return {
      items: rows.map((r) =>
        toLaporan(r, showByRole || (mahasiswaId !== null && r.pelapor_id === mahasiswaId)),
      ),
      total: totalRows[0]?.total ?? 0,
    }
  },

  async createReport(args) {
    const sql = getSql()
    // 1) Idempotency-Key: replay hasil pertama (24 jam, core/idempotency — tabel DB migrasi 004).
    if (args.idempotencyKey) {
      const hit = await idempotencyGet('laporan', args.pelaporUserId, 'create', args.idempotencyKey)
      if (hit) return hit.body as Laporan
    }
    // 2) Sidik-jari isi: kirim ganda tanpa kunci -> 409 DUPLICATE.
    const fingerprint = dedupeFingerprint(args)
    dedupeCheck(fingerprint)
    const mahasiswaId = await mahasiswaIdOf(args.pelaporUserId)
    if (!mahasiswaId) throw notFound('Data mahasiswa')
    // Nama pelapor untuk DTO + badan replay idempotency (pelapor selalu
    // melihat namanya sendiri — tanpa lookup ini `pelapor_nama` NULL di
    // respons create).
    const namaPelapor = await userNameOf(args.pelaporUserId)
    if (args.fasilitasId) {
      const f = (await sql`SELECT id FROM fasilitas WHERE id = ${args.fasilitasId}`) as Array<{
        id: string
      }>
      if (f.length === 0) throw notFound('Fasilitas')
    }
    // 3) Klaim kunci + INSERT laporan dalam SATU transaksi (putaran 8,
    //    C102 — pendekatan (a): klaim di dalam tx). Pola lama check-then-act
    //    (idempotencyGet -> INSERT -> idempotencyPutBestEffort) membiarkan
    //    dua request paralel dengan key sama sama-sama miss di GET, lalu
    //    keduanya INSERT laporan (PUT kedua no-op ON CONFLICT DO NOTHING)
    //    -> 2 baris laporan. Kini klaim INSERT ... ON CONFLICT DO NOTHING
    //    (core/idempotency.idempotencyClaimTx, PRIMARY KEY idempotency_keys,
    //    migrasi 004) berjalan di tx yang sama dengan INSERT laporan —
    //    hanya SATU pemenang yang bisa INSERT laporan. Yang kalah
    //    membatalkan tx-nya (sentinel IDEMPOTENCY_CONFLICT -> rollback)
    //    lalu mem-poll idempotencyGet sampai hasil pemenang ter-commit dan
    //    mengembalikan hasil itu (201 + id pertama, kontrak replay
    //    P-API-07); bila poll habis tanpa hasil, pemenang rollback -> klaim
    //    ulang (maks. 3 percobaan). Hasil replay ditulis idempotencyFillTx
    //    di tx yang sama, jadi TIDAK ada lagi PUT best-effort pasca-tx di
    //    jalur ini (E06 tetap memakai PUT best-effort — di sana tidak ada
    //    klaim dalam tx karena UNIQUE (event_id, mahasiswa_id) yang
    //    menangkap balapan).
    const key = args.idempotencyKey
    for (let attempt = 1; attempt <= 3; attempt++) {
      // Penanda klaim selesai — untuk membedakan 55P03 dari statement klaim
      // (kalah klaim -> poll + klaim ulang) vs dari statement lain di tx.
      const claimState = { done: false }
      try {
        const created = await sql.begin(async (tx) => {
          if (key) {
            const claimed = await idempotencyClaimTx(tx, 'laporan', args.pelaporUserId, 'create', key)
            if (!claimed) throw IDEMPOTENCY_CONFLICT
            claimState.done = true
          }
          const t = tx as unknown as AuditTx
          const rows = (await tx`
            INSERT INTO laporan (pelapor_id, kategori, lokasi, fasilitas_id, deskripsi, foto_url)
            VALUES (${mahasiswaId}, ${args.kategori}, ${args.lokasi}, ${args.fasilitasId ?? null},
                    ${args.deskripsi}, ${args.fotoUrl ?? null})
            RETURNING id, kategori, lokasi, fasilitas_id, deskripsi, foto_url, status, petugas_id, eta, created_at, updated_at`) as unknown as LaporanRow[]
          const lap = rows[0]
          await tx`
            INSERT INTO laporan_update (laporan_id, penulis_id, status_baru, pesan)
            VALUES (${lap.id}, ${args.pelaporUserId}, 'diajukan', 'Laporan dibuat.')`
          await auditWrite(t, {
            actor: args.pelaporUserId,
            role: 'mahasiswa',
            action: 'COMPLAINT_CREATED',
            entity: 'laporan',
            entityId: lap.id,
            meta: { kategori: args.kategori, lokasi: args.lokasi, status: 'diajukan' },
          })
          await dispatchDomainEvent(tx as unknown as CoreTx, {
            type: 'LaporanDibuat',
            laporanId: lap.id,
            kategori: args.kategori,
            lokasi: args.lokasi,
            actorId: args.pelaporUserId,
          })
          if (key) {
            await idempotencyFillTx(tx, 'laporan', args.pelaporUserId, 'create', key, {
              status: 201,
              body: toLaporan({ ...lap, pelapor_nama: namaPelapor, petugas_nama: null }, true),
            })
          }
          return lap
        })
        const out = toLaporan({ ...created, pelapor_nama: namaPelapor, petugas_nama: null }, true)
        dedupeRemember(fingerprint)
        return out
      } catch (e) {
        // Kalah klaim (sentinel) ATAU klaim menabrak lock_timeout 2 detik
        // (55P03, putaran 9 LOW-3 (b) — pemenang masih memegang kunci):
        // poll hasil pemenang; bila ada, replay; bila tidak, klaim ulang.
        if (
          e === IDEMPOTENCY_CONFLICT ||
          ((e as { code?: string })?.code === '55P03' && key && !claimState.done)
        ) {
          const replay = await pollIdempotencyReplay(args.pelaporUserId, key!)
          if (replay) return replay.body as Laporan
          continue // pemenang rollback — klaim ulang
        }
        throw e
      }
    }
    // Putaran 9, LOW-3 (a): 3x kalah klaim tanpa replay BUKAN "laporan yang
    // sama sedang diproses" (409 DUPLICATE menyesatkan — belum ada laporan
    // yang tercipta, dan 409 membuat klien mengira duplikatnya ditolak).
    // JUJUR sebagai 503 retryable dengan kode tertutup yang sudah ada
    // (UPSTREAM_UNAVAILABLE, OpenAPI §1.4 — daftar tertutup di
    // packages/shared/src/error-codes.ts; TIDAK ada kode baru): pemenang
    // tidak kunjung commit/rollback — klien boleh retry dengan kunci sama.
    throw new AppError(
      503,
      'UPSTREAM_UNAVAILABLE',
      'Laporan belum bisa dipastikan — coba lagi sebentar.',
    )
  },

  async getReportDetail(args) {
    const sql = getSql()
    const rows = (await sql`
      ${sql.unsafe(LAPORAN_ENRICHED_SELECT)}
      WHERE l.id = ${args.id}`) as unknown as Array<LaporanRow>
    const lap = rows[0]
    if (!lap) throw notFound('Laporan')
    // Scope detail (RBAC FIX 28 Nov 2026):
    // - mahasiswa / pengurus ormawa: hanya laporan miliknya (IDOR -> 404).
    // - pengelola fasilitas: petugas yang menangani ATAU laporan terkait
    //   fasilitas (fasilitas_id NOT NULL) — konsisten dengan scope list.
    // - dosen / admin_jurusan / super_admin: semua. Peran lain sudah
    //   ditahan guard routes.
    // `viewerMhsId` dipakai ulang di bawah untuk uji kepemilikan mask.
    let viewerMhsId: string | null = null
    if (args.activeRole === 'mahasiswa' || args.activeRole === 'pengurus_ormawa') {
      viewerMhsId = await mahasiswaIdOf(args.userId)
      if (lap.pelapor_id !== viewerMhsId) throw notFound('Laporan')
    } else if (args.activeRole === 'pengelola_fasilitas') {
      const stafId = await stafIdOf(args.userId)
      const ditugaskan = lap.petugas_id !== null && lap.petugas_id === stafId
      const terkaitFasilitas = lap.fasilitas_id !== null
      if (!ditugaskan && !terkaitFasilitas) throw notFound('Laporan')
    }
    const updates = (await sql`
      SELECT lu.id, lu.laporan_id, lu.penulis_id, u.nama AS penulis_nama,
             lu.status_baru, lu.pesan, lu.lampiran_url, lu.created_at
      FROM laporan_update lu
      LEFT JOIN users u ON u.id = lu.penulis_id
      WHERE lu.laporan_id = ${args.id}
      ORDER BY lu.created_at ASC`) as unknown as LaporanUpdateRow[]
    const showPelapor =
      PELAPOR_NAMA_SEE_ROLES.has(args.activeRole) ||
      (viewerMhsId !== null && viewerMhsId === lap.pelapor_id)
    const riwayat = updates.map(toLaporanUpdate)
    // Walkthrough 28 Nov 2026 #3 ('Lacak Status'): laporan seed 24242424
    // berstatus 'diverifikasi' tapi SATU-SATUNYA baris laporan_update-nya
    // ber-status_baru 'diverifikasi' — TIDAK ADA baris 'diajukan' — jadi
    // frontend menampilkan 'Diajukan (menunggu)' padahal laporan sudah
    // diverifikasi. Sintesis entri awal 'diajukan' (fakta: semua laporan
    // lahir 'diajukan' di created_at-nya) bila riwayat tidak memuatnya.
    // BUKAN fabrikasi transisi lain: langkah yang belum terjadi tetap
    // '(menunggu)' / 'sedang diproses' dari status laporan saat ini.
    if (!riwayat.some((u) => u.status_baru === 'diajukan')) {
      riwayat.unshift({
        id: `sintesis-diajukan-${lap.id}`,
        laporan_id: lap.id,
        penulis_id: lap.pelapor_user_id ?? '',
        penulis_nama: showPelapor ? (lap.pelapor_nama ?? null) : null,
        status_baru: 'diajukan',
        pesan: 'Laporan dibuat.',
        lampiran_url: null,
        created_at: iso(lap.created_at) as string,
      })
    }
    const detail: LaporanDetail = { ...toLaporan(lap, showPelapor), riwayat }
    return detail
  },

  async changeStatus(args) {
    const sql = getSql()
    if (args.petugasId) {
      const s = (await sql`SELECT id FROM staf WHERE id = ${args.petugasId}`) as Array<{
        id: string
      }>
      if (s.length === 0) throw notFound('Petugas')
    }
    const updated = await sql.begin(async (tx) => {
      const t = tx as unknown as AuditTx
      const rows = (await tx`
        SELECT id, kategori, lokasi, fasilitas_id, deskripsi, foto_url, status, petugas_id, eta, created_at, updated_at, pelapor_id FROM laporan WHERE id = ${args.id} FOR UPDATE`) as unknown as Array<
        LaporanRow & { pelapor_id: string }
      >
      const lap = rows[0]
      if (!lap) throw notFound('Laporan')
      const statusLama = lap.status
      const pesan = args.pesan.trim()
      if (!pesan) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Perubahan status wajib disertai pesan')
      }
      // D-8: status SAMA + pesan = catatan tanpa pindah status (200).
      if (args.status === statusLama) {
        await tx`
          INSERT INTO laporan_update (laporan_id, penulis_id, status_baru, pesan)
          VALUES (${lap.id}, ${args.userId}, ${statusLama}, ${pesan})`
        await auditWrite(t, {
          actor: args.userId,
          role: args.activeRole,
          action: 'COMPLAINT_STATUS_CHANGED',
          entity: 'laporan',
          entityId: lap.id,
          sebelum: { status: statusLama },
          meta: { status: statusLama, catatan: true },
        })
        return lap
      }
      const allowed = TRANSITIONS[statusLama] ?? []
      if (!allowed.includes(args.status)) {
        throw new AppError(
          422,
          'INVALID_TRANSITION',
          `Transisi status laporan tidak diizinkan: ${statusLama} → ${args.status}. Dari '${statusLama}' hanya boleh ke: ${allowed.join(', ') || '— (status akhir)'}.`,
        )
      }
      if (args.status === 'ditolak' && (!args.alasanPenolakan || !args.alasanPenolakan.trim())) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Laporan ditolak wajib disertai alasan penolakan.')
      }
      const petugasId = args.petugasId ?? lap.petugas_id
      if ((args.status === 'ditindaklanjuti' || args.status === 'selesai') && !petugasId) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          `Status '${args.status}' wajib ada petugas yang ditugaskan.`,
        )
      }
      const selesaiAt = args.status === 'selesai' ? new Date().toISOString() : null
      const eta = args.eta ?? (lap.eta === null ? null : iso(lap.eta))
      const after = (await tx`
        UPDATE laporan
        SET status = ${args.status},
            petugas_id = ${petugasId},
            eta = ${eta},
            alasan_penolakan = ${args.status === 'ditolak' ? args.alasanPenolakan!.trim() : null},
            selesai_at = ${selesaiAt},
            updated_at = now()
        WHERE id = ${args.id}
        RETURNING id, kategori, lokasi, fasilitas_id, deskripsi, foto_url, status, petugas_id, eta, created_at, updated_at`) as unknown as LaporanRow[]
      await tx`
        INSERT INTO laporan_update (laporan_id, penulis_id, status_baru, pesan)
        VALUES (${lap.id}, ${args.userId}, ${args.status}, ${pesan})`
      await auditWrite(t, {
        actor: args.userId,
        role: args.activeRole,
        action: 'COMPLAINT_STATUS_CHANGED',
        entity: 'laporan',
        entityId: lap.id,
        sebelum: { status: statusLama },
        meta: { status: args.status, petugas_id: petugasId },
      })
      const petugasUserId = petugasId ? await stafUserIdOf(petugasId) : null
      await dispatchDomainEvent(tx as unknown as CoreTx, {
        type: 'LaporanStatusBerubah',
        laporanId: lap.id,
        statusLama,
        statusBaru: args.status,
        lokasi: lap.lokasi,
        pesan,
        petugasUserId,
        actorId: args.userId,
      })
      return after[0]
    })
    // Baca ulang lewat SELECT diperkaya supaya respons membawa nama pelapor
    // (mask sesuai viewer) + nama petugas (RETURNING di atas tidak
    // me-resolve nama). Fallback ke baris tx bila reread gagal.
    const enriched = await readLaporanEnriched(args.id)
    if (!enriched) return toLaporan(updated, PELAPOR_NAMA_SEE_ROLES.has(args.activeRole))
    const viewerMhsId =
      args.activeRole === 'mahasiswa' || args.activeRole === 'pengurus_ormawa'
        ? await mahasiswaIdOf(args.userId)
        : null
    const showPelapor =
      PELAPOR_NAMA_SEE_ROLES.has(args.activeRole) ||
      (viewerMhsId !== null && viewerMhsId === enriched.pelapor_id)
    return toLaporan(enriched, showPelapor)
  },

  async addUpdate(args) {
    const sql = getSql()
    const rows = (await sql`
      SELECT id, kategori, lokasi, fasilitas_id, deskripsi, foto_url, status, petugas_id, eta, created_at, updated_at, pelapor_id FROM laporan WHERE id = ${args.id}`) as unknown as Array<
      LaporanRow & { pelapor_id: string }
    >
    const lap = rows[0]
    if (!lap) throw notFound('Laporan')
    // C105: mahasiswa pelapor -> 403 (peran tidak boleh), mahasiswa lain -> 404
    // (IDOR, demi privasi). Pengelola yang bukan petugas -> 404. Admin: semua.
    if (args.activeRole === 'mahasiswa') {
      const mahasiswaId = await mahasiswaIdOf(args.userId)
      if (lap.pelapor_id === mahasiswaId) {
        throw new AppError(403, 'FORBIDDEN', 'Pelapor tidak boleh menambah update penanganan')
      }
      throw notFound('Laporan')
    }
    if (args.activeRole === 'pengelola_fasilitas') {
      const stafId = await stafIdOf(args.userId)
      if (lap.petugas_id === null || lap.petugas_id !== stafId) throw notFound('Laporan')
    }
    const pesan = args.pesan.trim()
    if (!pesan) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Pesan update wajib diisi')
    }
    const created = await sql.begin(async (tx) => {
      const t = tx as unknown as AuditTx
      if (args.eta) {
        await tx`UPDATE laporan SET eta = ${args.eta}, updated_at = now() WHERE id = ${lap.id}`
      }
      const ins = (await tx`
        INSERT INTO laporan_update (laporan_id, penulis_id, status_baru, pesan, lampiran_url)
        VALUES (${lap.id}, ${args.userId}, ${lap.status}, ${pesan}, ${args.lampiranUrl ?? null})
        RETURNING id, laporan_id, penulis_id, status_baru, pesan, lampiran_url, created_at`) as unknown as LaporanUpdateRow[]
      await auditWrite(t, {
        actor: args.userId,
        role: args.activeRole,
        action: 'COMPLAINT_UPDATE_ADDED',
        entity: 'laporan',
        entityId: lap.id,
        meta: { status: lap.status },
      })
      await dispatchDomainEvent(tx as unknown as CoreTx, {
        type: 'LaporanUpdateDitambahkan',
        laporanId: lap.id,
        lokasi: lap.lokasi,
        pesan,
        actorId: args.userId,
      })
      return ins[0]
    })
    // Nama penulis update (walkthrough #3: 'oleh Pengguna' bila kosong).
    const namaPenulis = await userNameOf(args.userId)
    return toLaporanUpdate({ ...created, penulis_nama: namaPenulis })
  },

  /**
   * Daftar petugas (staf) untuk picker assign C104 — putaran 2 walkthrough
   * 28 Nov 2026 #3. RBAC ditegakkan di routes (admin_jurusan + super_admin
   * saja); service hanya membaca. Urut nama supaya picker stabil.
   */
  async listPetugas(): Promise<Petugas[]> {
    const sql = getSql()
    const rows = (await sql`
      SELECT s.id, u.nama, s.unit, s.jabatan
      FROM staf s JOIN users u ON u.id = s.user_id
      ORDER BY u.nama ASC`) as Array<{
      id: string
      nama: string
      unit: string | null
      jabatan: string | null
    }>
    return rows.map((r) => ({ id: r.id, nama: r.nama, unit: r.unit, jabatan: r.jabatan }))
  },

  async getAnalytics() {
    const sql = getSql()
    const totalRows = (await sql`SELECT COUNT(*)::int AS total FROM laporan`) as Array<{
      total: number
    }>
    const perStatusRows = (await sql`
      SELECT status, COUNT(*)::int AS jumlah FROM laporan GROUP BY status`) as Array<{
      status: LaporanStatus
      jumlah: number
    }>
    const perKategoriRows = (await sql`
      SELECT kategori, COUNT(*)::int AS jumlah FROM laporan GROUP BY kategori`) as Array<{
      kategori: LaporanKategori
      jumlah: number
    }>
    const lokasiRows = (await sql`
      SELECT lokasi, COUNT(*)::int AS jumlah FROM laporan
      GROUP BY lokasi ORDER BY jumlah DESC, lokasi ASC LIMIT 5`) as Array<{
      lokasi: string
      jumlah: number
    }>
    const rataRows = (await sql`
      SELECT AVG(EXTRACT(EPOCH FROM (selesai_at - created_at)) / 3600)::float AS rata
      FROM laporan WHERE status = 'selesai' AND selesai_at IS NOT NULL`) as Array<{
      rata: number | null
    }>
    const perStatus: Array<{ status: LaporanStatus; jumlah: number }> = (
      ['diajukan', 'diverifikasi', 'ditindaklanjuti', 'selesai', 'ditolak'] as LaporanStatus[]
    ).map((status) => ({
      status,
      jumlah: perStatusRows.find((r) => r.status === status)?.jumlah ?? 0,
    }))
    const perKategori: Array<{ kategori: LaporanKategori; jumlah: number }> = (
      ['kerusakan_fasilitas', 'kebersihan', 'pelayanan_administrasi', 'lainnya'] as LaporanKategori[]
    ).map((kategori) => ({
      kategori,
      jumlah: perKategoriRows.find((r) => r.kategori === kategori)?.jumlah ?? 0,
    }))
    const analytics: LaporanAnalytics = {
      total_laporan: totalRows[0]?.total ?? 0,
      per_status: perStatus,
      per_kategori: perKategori,
      lokasi_terbanyak: lokasiRows,
      rata_rata_waktu_penyelesaian_jam: rataRows[0]?.rata ?? null,
    }
    return analytics
  },

  async getLampiran(args) {
    const sql = getSql()
    const rows = (await sql`
      SELECT id, pelapor_id, petugas_id, fasilitas_id, foto_url FROM laporan WHERE id = ${args.id}`) as Array<{
      id: string
      pelapor_id: string
      petugas_id: string | null
      fasilitas_id: string | null
      foto_url: string | null
    }>
    const lap = rows[0]
    if (!lap) throw notFound('Laporan')
    // Scope unduh = scope detail (RBAC FIX 28 Nov 2026 — keputusan
    // koordinator: keterbacaan lampiran mengikuti keterbacaan detail;
    // D-5 lama "hanya pelapor + petugas" dicabut untuk baca):
    // - mahasiswa / pengurus ormawa: hanya lampiran laporan miliknya.
    // - pengelola fasilitas: petugas yang menangani ATAU laporan terkait
    //   fasilitas.
    // - dosen / admin_jurusan / super_admin: semua.
    // Di luar lingkup -> 404 'Laporan' (IDOR, jangan bocorkan keberadaan).
    if (args.activeRole === 'mahasiswa' || args.activeRole === 'pengurus_ormawa') {
      const mahasiswaId = await mahasiswaIdOf(args.userId)
      if (lap.pelapor_id !== mahasiswaId) throw notFound('Laporan')
    } else if (args.activeRole === 'pengelola_fasilitas') {
      const stafId = await stafIdOf(args.userId)
      const ditugaskan = lap.petugas_id !== null && lap.petugas_id === stafId
      const terkaitFasilitas = lap.fasilitas_id !== null
      if (!ditugaskan && !terkaitFasilitas) throw notFound('Laporan')
    } else if (
      args.activeRole !== 'dosen' &&
      args.activeRole !== 'admin_jurusan' &&
      args.activeRole !== 'super_admin'
    ) {
      throw notFound('Laporan')
    }
    // 13(a): laporan ADA tapi lampiran TIDAK ADA -> 404 'Lampiran' untuk
    // SEMUA peran (sebelumnya admin_jurusan mendapat 'Laporan tidak
    // ditemukan' di kondisi yang sama — pesan menyesatkan, laporan-nya ada).
    if (!lap.foto_url) throw notFound('Lampiran')
    // Putaran 11 (SEDANG-2): pintu masuk (routes resolveAttachment) sudah
    // menolak URL eksternal dengan 400, tapi JANGAN pernah memperlakukan
    // nilai yang lolos sebagai S3 key bila bentuknya URL — baris lama yang
    // menyimpan URL eksternal (sebelum perbaikan) harus ditolak 400 di sini,
    // bukan di-stream dari MinIO dengan key `https://…`.
    if (!isInternalObjectKey(lap.foto_url)) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Lampiran tersimpan bukan object key MinIO internal',
      )
    }
    const key = lap.foto_url
    const ext = key.split('.').pop()?.toLowerCase() ?? ''
    const mimeByExt: Record<string, string> = {
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      pdf: 'application/pdf',
    }
    const mime = mimeByExt[ext] ?? 'application/octet-stream'
    return { key, mime, filename: `laporan-${lap.id.slice(0, 8)}.${ext || 'bin'}` }
  },
}

