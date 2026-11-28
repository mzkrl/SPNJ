// SuperPNJ — core/audit.ts — SATU-SATUNYA penulis audit_log (L4).
// Modul bisnis DILARANG INSERT langsung ke audit_log — mereka memanggil
// audit.write(tx, ...) di dalam transaksi yang sama dengan mutasi mereka
// (panduan-implementasi-teknis.md §2e; security.md §2f F-07, §4.1 P0-09).
// Verifikasi: grep `INSERT INTO audit_log` — hasilnya HANYA file ini.
//
// KONTRAK PENULISAN (mengikat):
//  1. Tulis audit DALAM transaksi yang sama dengan mutasi (bukan setelahnya,
//     bukan di proses terpisah). Bila commit gagal, audit + mutasi batal
//     bersama — tidak ada mutasi tanpa jejak, tidak ada jejak tanpa mutasi.
//  2. `write` HANYA menerima tx dari `sql.begin(...)`. Penegakannya di
//     RUNTIME lewat `tx.savepoint` (hanya client transaksi postgres.js yang
//     memilikinya — pool client `getSql()` tidak — lihat `sql.begin` di
//     postgres.js); pemanggil dari luar transaksi DITOLAK sebelum INSERT
//     apa pun. Tipe `AuditTx` sengaja struktural (fungsi template-literal,
//     seperti `Tx` lama) supaya semua pemanggil yang sudah ada
//     (core/seed.ts, core/notifications.ts, modules/organization/service.ts)
//     tetap ter-typecheck — JANGAN diperketat ke `postgres.TransactionSql`,
//     itu memecahkan typecheck kedua file tersebut (di luar area ini).
//  3. Kolom audit_log TANPA FK ke tabel lain: `aktor_id` / `entitas_id`
//     adalah UUID mentah, boleh NULL — supaya LOGIN_FAILED (aktor belum
//     diketahui) dan SEED_RESET (aktor sistem) tetap bisa dicatat, dan
//     supaya seed-reset yang me-TRUNCATE tabel bisnis tidak menyentuh audit.
//  4. Aksi HANYA dari daftar tertutup `AUDIT_ACTIONS` (konsisten dengan
//     endpoint OpenAPI / alur pemakaian). Aksi di luar daftar ditolak.
//
// SKEMA YANG DITARGETKAN — database-schema.sql (KANONIK, rekonsiliasi
// 25 Nov 2026 — INSERT di bawah memakai kolom skema ini PERSIS; kolom
// `aktor_role` dan `meta` TIDAK ADA di skema, jadi keduanya dilipat ke
// `sesudah` (JSONB): sesudah = { ...meta, aktor_role: role }):
//   CREATE TABLE audit_log (
//     id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
//     aktor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
//     aksi VARCHAR(100) NOT NULL,
//     entitas VARCHAR(100) NOT NULL,
//     entitas_id UUID NOT NULL,
//     modul VARCHAR(10),                -- kode modul pemilik entitas (di bawah)
//     sebelum JSONB,                    -- state sebelum (bila ada)
//     sesudah JSONB,                    -- detail sesudah + aktor_role
//     ip_address INET,
//     user_agent TEXT,
//     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
//   );
//
// PENYIMPANGAN YANG TERSISA vs database-schema.sql (bukan diubah di sini —
// file skema di luar area kerja ini; pemilik skema yang merevisi):
//  (a) (DITUTUP putaran 5 Fase 2, migrasi 014): `aktor_id` / `entitas_id`
//      kini NULLABLE + tanpa FK — LOGIN_FAILED / SEED_RESET (aktor NULL)
//      sudah bisa ditulis. Mirror Drizzle (db/schema.ts) ikut diperbarui.
//  (b) (DITUTUP 25 Nov 2026, rekonsiliasi): kolom INSERT kini persis skema
//      — `aktor_role`/`meta` dilipat ke `sesudah`, `modul` diisi dari entitas.
//  (c) (DITUTUP putaran 6 Fase 2, migrasi 015 — db/migrations/
//      015-audit-log-no-truncate.sql; DIPERKETAT putaran 7 Fase 2, migrasi
//      016 — db/migrations/016-audit-log-no-truncate-owner.sql): trigger
//      `audit_no_truncate` (BEFORE TRUNCATE, fungsi
//      public.forbid_audit_mutation) + REVOKE UPDATE, DELETE, TRUNCATE +
//      GRANT SELECT, INSERT untuk superpnj_app (dan superpnj_test, peran
//      aplikasi di test-DB) kini ADA. SATU penyimpangan dari SQL di bawah
//      yang DITULIS di header migrasi 015: fungsi trigger mengecualikan
//      PEMILIK TABEL — pengecualian itu DICABUT 016, karena di Neon backend
//      connect sebagai neondb_owner = tableowner sehingga TRUNCATE lolos
//      dengan kredensial aplikasi (dibuktikan scanner putaran 7). Sejak
//      016, fungsi SELALU melempar — tanpa pengecualian siapa pun. Harness
//      putaran 7 tidak lagi me-TRUNCATE audit_log (RESET_TABLES di
//      scripts/test-fixtures.ts), jadi pencabutan ini tidak mematahkan
//      reset. Trigger UPDATE/DELETE lama (trg_audit_log_immutable) tidak
//      disentuh. SQL di bawah ini dipertahankan sebagai rujukan historis —
//      JANGAN dijalankan dari aplikasi; migrasi 016 adalah sumber
//      kebenarannya.
//  (d) Seed reset TIDAK PERNAH me-truncate `audit_log` (panduan §2e
//      butir 5; sudah ditegakkan di core/seed.ts) — audit dari demo
//      sebelumnya tetap ada.

import { isIP } from 'node:net'
import { Elysia, t } from 'elysia'
import { auth, type Role } from './auth'
import { getSql } from './db'
import { forbidden } from '../errors'
import { AuditRow, PagedEnvelope } from '../lib/response-schemas'

/**
 * Tx transaksi — fungsi template-literal postgres.js. Di runtime, `write`
 * menuntut objek ini membawa `.savepoint` (tanda client dari `sql.begin`);
 * pool client tidak memilikinya dan ditolak. Tipe ini sengaja TIDAK
 * `postgres.TransactionSql` (lihat butir 2 di header).
 */
export type AuditTx = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>

// Peran yang boleh tercatat sebagai aktor. 'system' = aksi tanpa pengguna
// (seed reset, job sistem). Daftar peran = Role di core/auth.ts.
const AUDIT_ROLES = [
  'mahasiswa',
  'dosen',
  'admin_jurusan',
  'pengelola_fasilitas',
  'pengurus_ormawa',
  'panitia_event',
  'super_admin',
  'system',
] as const

/**
 * Daftar aksi standar (tertutup). Nama memakai kata kerja lampau Inggris
 * supaya konsisten di semua modul; pemetaan ke endpoint OpenAPI:
 * - Auth C01–C05: LOGIN_SUCCESS, LOGIN_FAILED, LOGOUT, ROLE_SWITCHED
 *   (ROLE_SWITCHED = POST /auth/switch-role; LOGIN_FAILED dicatat
 *   best-effort lewat pgAuditSink — transaksi SENDIRI, bukan transaksi
 *   yang sama dengan penambahan hitungan login — putaran 5).
 * - Akademik A02/A03/A06/A08: SCHEDULE_CREATED, SCHEDULE_UPDATED,
 *   TASK_CREATED, TASK_STATUS_CHANGED.
 * - Fasilitas B05/B07/B08/B09: ROOM_BOOKED (POST /peminjaman),
 *   ROOM_APPROVED / ROOM_REJECTED (PATCH /peminjaman/{id}/keputusan),
 *   ROOM_CHECKED_OUT (serah-terima), ROOM_RETURNED (kembalikan),
 *   ROOM_BOOKING_CANCELLED, MAINTENANCE_CREATED (POST
 *   /fasilitas/{id}/maintenance — putaran 9, LOW-2: sebelumnya
 *   createMaintenance membuat jadwal_maintenance tanpa audit).
 * - Pengaduan C102/C104/C105: COMPLAINT_CREATED, COMPLAINT_STATUS_CHANGED,
 *   COMPLAINT_UPDATE_ADDED.
 * - Organisasi D04/D05/D07/D09: MEMBER_ADDED, MEMBER_UPDATED,
 *   PROPOSAL_CREATED, PROPOSAL_STATUS_CHANGED.
 * - Event E02/E04/E05/E06/E07/E09: EVENT_CREATED, EVENT_UPDATED,
 *   EVENT_PUBLISHED, EVENT_CANCELLED, EVENT_REGISTERED,
 *   EVENT_REGISTRATION_CANCELLED, ATTENDANCE_MARKED (presensi),
 *   CERTIFICATE_ISSUED.
 * - Perpustakaan F: BUKU_DIPINJAM (POST /perpustakaan/pinjam),
 *   BUKU_DIKEMBALIKAN (POST /perpustakaan/pinjaman/{id}/kembali),
 *   BUKU_HILANG (POST /perpustakaan/pinjaman/{id}/hilang),
 *   USULAN_BUKU_DIPUTUSKAN (PATCH /perpustakaan/usulan/{id}).
 * - Academia G: PRESENSI_DICATAT, NILAI_DIINPUT, WISUDA_DIPUTUSKAN.
 * - Repository H: KARYA_DIUNGGAH, KARYA_DIKURASI.
 * - E-Learning I: KUIS_DIBUAT, KUIS_DIJAWAB, LAB_DINILAI.
 * - Wiring Fase 1: API_KEY_CREATED, API_KEY_REVOKED (Kunci API);
 *   SURAT_DIAJUKAN, SURAT_DIPUTUSKAN (Surat B7); BEASISWA_DIAJUKAN,
 *   BEASISWA_DIPUTUSKAN (Beasiswa C2); DOKUMEN_DIBUAT, DOKUMEN_DIUBAH,
 *   DOKUMEN_DIHAPUS (Dokumen G9/G14/G21/G22).
 * - Upload (G-01): FILE_UPLOADED — dicatat dalam transaksi yang sama
 *   dengan INSERT baris file/dokumentasi (bukan setelah upload ke MinIO).
 * - Admin S01: SEED_RESET — dicatat dalam transaksi reset itu sendiri
 *   (core/seed.ts; audit_log TIDAK di-truncate saat reset).
 * Tambah aksi baru = tambah di sini + di dokumen alur/OpenAPI — jangan
 * menulis string aksi bebas di modul.
 */
export const AUDIT_ACTIONS = [
  'LOGIN_SUCCESS',
  'LOGIN_FAILED',
  'LOGOUT',
  'ROLE_SWITCHED',
  'SCHEDULE_CREATED',
  'SCHEDULE_UPDATED',
  'TASK_CREATED',
  'TASK_UPDATED',
  'TASK_STATUS_CHANGED',
  'PENGUMUMAN_CREATED',
  'ROOM_BOOKED',
  'ROOM_APPROVED',
  'ROOM_REJECTED',
  'ROOM_CHECKED_OUT',
  'ROOM_RETURNED',
  'ROOM_BOOKING_CANCELLED',
  'MAINTENANCE_CREATED',
  'FACILITY_STATUS_RESTORED',
  'COMPLAINT_CREATED',
  'COMPLAINT_STATUS_CHANGED',
  'COMPLAINT_UPDATE_ADDED',
  'MEMBER_ADDED',
  'MEMBER_UPDATED',
  'PROKER_CREATED',
  'PROKER_UPDATED',
  'PROKER_DELETED',
  'TUGAS_PROKER_CREATED',
  'TUGAS_PROKER_STATUS_CHANGED',
  'PROPOSAL_CREATED',
  'PROPOSAL_STATUS_CHANGED',
  'PROPOSAL_SUBMITTED',
  'PROPOSAL_DECIDED',
  'PROPOSAL_RETURNED_TO_DRAFT',
  'DOKUMENTASI_UPLOADED',
  'EVENT_CREATED',
  'EVENT_UPDATED',
  'EVENT_PUBLISHED',
  'EVENT_CANCELLED',
  'EVENT_REGISTERED',
  'EVENT_REGISTRATION_CANCELLED',
  'ATTENDANCE_MARKED',
  'CERTIFICATE_ISSUED',
  'BUKU_DIPINJAM',
  'BUKU_DIKEMBALIKAN',
  'BUKU_HILANG',
  'USULAN_BUKU_DIPUTUSKAN',
  'PRESENSI_DICATAT',
  'NILAI_DIINPUT',
  'WISUDA_DIPUTUSKAN',
  'KARYA_DIUNGGAH',
  'KARYA_DIKURASI',
  'KUIS_DIBUAT',
  'KUIS_DIJAWAB',
  'LAB_DINILAI',
  // Wiring Fase 1 — modul baru (API key, Surat, Beasiswa, Dokumen).
  'API_KEY_CREATED',
  'API_KEY_REVOKED',
  'SURAT_DIAJUKAN',
  'SURAT_DIPUTUSKAN',
  'BEASISWA_DIAJUKAN',
  'BEASISWA_DIPUTUSKAN',
  'DOKUMEN_DIBUAT',
  'DOKUMEN_DIUBAH',
  'DOKUMEN_DIHAPUS',
  'QR_TOKEN_CREATED',
  'QR_TOKEN_ROTATED',
  'QR_TOKEN_REVOKED',
  'FILE_UPLOADED',
  'SEED_RESET',
] as const
export type AuditAction = (typeof AUDIT_ACTIONS)[number]

/** Jenis entitas yang boleh diaudit — nama tabel/entitas kanonik. */
export const AUDIT_ENTITIES = [
  'user',
  'session',
  'auth',
  'jadwal_kuliah',
  'tugas',
  'tugas_status',
  'pengumuman',
  'peminjaman',
  'jadwal_maintenance',
  'fasilitas',
  'laporan',
  'organisasi',
  'anggota_organisasi',
  'proker',
  'tugas_proker',
  'dokumentasi',
  'event',
  'registrasi_event',
  'qr_token_event',
  'presensi_event',
  'sertifikat',
  'buku',
  'peminjaman_buku',
  'usulan_buku',
  'presensi',
  'nilai',
  'edom',
  'wisuda',
  'karya_ilmiah',
  'kuis',
  'percobaan_kuis',
  'pengumpulan_lab',
  // Wiring Fase 1 — modul baru.
  'api_keys',
  'surat_keterangan',
  'beasiswa',
  'pengajuan_beasiswa',
  'dokumen',
  'file',
  'system',
] as const
export type AuditEntity = (typeof AUDIT_ENTITIES)[number]

export interface AuditInput {
  /** users.id aktor, atau null (login gagal / aksi sistem). UUID mentah, tanpa FK. */
  actor: string | null
  /** Peran AKTIF saat aksi terjadi (dari sessions.active_role), atau 'system'. */
  role: Role | 'system'
  /** Aksi — wajib salah satu dari AUDIT_ACTIONS. */
  action: AuditAction
  /** Jenis entitas yang dikenai aksi. */
  entity: AuditEntity
  /** ID entitas, atau null (mis. LOGIN_FAILED, SEED_RESET). UUID mentah, tanpa FK. */
  entityId: string | null
  /** Detail bebas (nilai lama/baru, alasan, dsb.) — disimpan sebagai JSONB di `sesudah`. */
  meta?: Record<string, unknown>
  /** State sebelum perubahan (bila ada) — disimpan sebagai JSONB di `sebelum`. */
  sebelum?: Record<string, unknown>
  /** IP pemanggil (dari CF-Connecting-IP / X-Real-IP) — disimpan sebagai INET. */
  ip?: string | null
  /** User-Agent pemanggil — disimpan sebagai TEXT di `user_agent`. */
  userAgent?: string | null
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function assertTransaction(tx: unknown): asserts tx is AuditTx {
  // postgres.js: hanya client transaksi (dari sql.begin) yang punya
  // `.savepoint`; pool client (getSql()) tidak memilikinya. Tolak sebelum
  // INSERT apa pun — audit di luar transaksi = mutasi tanpa jejak atomik.
  if (typeof tx !== 'function' || typeof (tx as { savepoint?: unknown }).savepoint !== 'function') {
    throw new Error(
      'audit.write wajib dipanggil dengan tx dari sql.begin(...) — audit tidak boleh ditulis di luar transaksi (panduan §2e butir 3)',
    )
  }
}

function validate(input: AuditInput): void {
  if (!AUDIT_ACTIONS.includes(input.action)) {
    throw new Error(`audit.write: aksi tidak dikenal: ${String(input.action)} — tambah ke AUDIT_ACTIONS dulu`)
  }
  if (!(AUDIT_ENTITIES as readonly string[]).includes(input.entity)) {
    throw new Error(`audit.write: entitas tidak dikenal: ${String(input.entity)}`)
  }
  if (!(AUDIT_ROLES as readonly string[]).includes(input.role)) {
    throw new Error(`audit.write: peran tidak dikenal: ${String(input.role)}`)
  }
  if (input.actor !== null && !UUID_RE.test(input.actor)) {
    throw new Error(`audit.write: actor bukan UUID: ${input.actor}`)
  }
  if (input.entityId !== null && !UUID_RE.test(input.entityId)) {
    throw new Error(`audit.write: entityId bukan UUID: ${input.entityId}`)
  }
  if (input.meta !== undefined && (typeof input.meta !== 'object' || input.meta === null || Array.isArray(input.meta))) {
    throw new Error('audit.write: meta harus berupa objek (bukan array/null)')
  }
  if (input.ip != null && isIP(input.ip) === 0) {
    throw new Error(`audit.write: ip tidak valid: ${input.ip}`)
  }
}

/**
 * Kode modul pemilik entitas — kolom `modul` VARCHAR(10) di audit_log.
 * 'organisasi' dan 'repository' tepat 10 karakter (batas kolom); yang lain lebih pendek.
 */
export function modulForEntity(entity: AuditEntity): string {
  switch (entity) {
    case 'jadwal_kuliah':
    case 'tugas':
    case 'tugas_status':
    case 'pengumuman':
      return 'academic'
    case 'peminjaman':
    case 'jadwal_maintenance':
    case 'fasilitas':
      return 'facility'
    case 'laporan':
      return 'complaint'
    case 'organisasi':
    case 'anggota_organisasi':
    case 'proker':
    case 'tugas_proker':
    case 'dokumentasi':
      return 'organisasi'
    case 'event':
    case 'registrasi_event':
    case 'qr_token_event':
    case 'presensi_event':
    case 'sertifikat':
      return 'event'
    case 'buku':
    case 'peminjaman_buku':
    case 'usulan_buku':
      return 'library'
    case 'presensi':
    case 'nilai':
    case 'edom':
    case 'wisuda':
      return 'academia'
    case 'karya_ilmiah':
      return 'repository'
    case 'kuis':
    case 'percobaan_kuis':
    case 'pengumpulan_lab':
      return 'elearning'
    // Wiring Fase 1 — modul baru (nama modul ≤10 karakter, VARCHAR(10)).
    case 'api_keys':
      return 'api-keys'
    case 'surat_keterangan':
      return 'surat'
    case 'beasiswa':
    case 'pengajuan_beasiswa':
      return 'beasiswa'
    case 'dokumen':
      return 'dokumen'
    default:
      return 'core'
  }
}

/**
 * SATU-SATUNYA penulis audit_log. Panggil dengan tx dari `sql.begin(...)`
 * di dalam transaksi yang sama dengan mutasi bisnisnya:
 *
 *   await sql.begin(async (tx) => {
 *     await tx`UPDATE peminjaman SET status = 'disetujui' WHERE id = ${id}`
 *     await write(tx, { actor: userId, role, action: 'ROOM_APPROVED',
 *       entity: 'peminjaman', entityId: id, meta: { dari: 'menunggu', ke: 'disetujui' }, ip })
 *   })
 *
 * Kolom INSERT persis database-schema.sql (rekonsiliasi 25 Nov 2026):
 * aktor_id, aksi, entitas, entitas_id, modul, sebelum, sesudah, ip_address,
 * user_agent. `role` + `meta` dilipat ke `sesudah` sebagai JSONB
 * ({ ...meta, aktor_role: role }) karena skema tidak punya kolom keduanya.
 *
 * JANGAN pernah memanggil dengan pool client (`getSql()`) dan JANGAN pernah
 * INSERT langsung ke audit_log dari modul bisnis (L4).
 */
export async function write(tx: AuditTx, input: AuditInput): Promise<void> {
  assertTransaction(tx)
  validate(input)
  // `sebelum` hanya diisi bila pemanggil memberi state sebelum; `sesudah`
  // selalu membawa detail + peran aktif (satu-satunya tempat peran tercatat,
  // karena skema tidak punya kolom aktor_role).
  const sesudah = { ...(input.meta ?? {}), aktor_role: input.role }
  await tx`
    INSERT INTO audit_log (aktor_id, aksi, entitas, entitas_id, modul, sebelum, sesudah, ip_address, user_agent)
    VALUES (${input.actor}, ${input.action}, ${input.entity}, ${input.entityId},
            ${modulForEntity(input.entity)},
            ${input.sebelum ? JSON.stringify(input.sebelum) : null}::jsonb,
            ${JSON.stringify(sesudah)}::jsonb,
            ${input.ip ?? null}::inet, ${input.userAgent ?? null})
  `
}

/** Bentuk parameter lama (dipakai core/seed.ts + modules/organization/service.ts) — shim kompatibilitas. */
export interface LegacyAuditEntry {
  actorId: string | null
  actorName?: string | null
  actorRole: Role | 'system'
  /** String bebas — diterjemahkan ke aksi standar (lihat LEGACY_ACTION_ALIASES) atau ditolak. */
  action: string
  /** String bebas — harus salah satu AuditEntity, atau ditolak. */
  entityType: string
  entityId: string | null
  meta?: Record<string, unknown>
  /** State sebelum perubahan — diteruskan ke kolom `sebelum` (DITAMBAH
   *  rekonsiliasi 25 Nov 2026: shim ini sebelumnya MEMBUANG sebelum —
   *  kolom `sebelum` selalu NULL untuk semua pemanggil legacy, dan test
   *  audit D09/D12/D13 gagal karena itu). */
  sebelum?: Record<string, unknown>
  ip?: string | null
}

/**
 * Aksi lama bertitik (dipakai modules/organization/service.ts) → aksi standar.
 * Penulisan baru WAJIB memakai nama standar; alias ini hanya supaya pemanggil
 * lama tetap jalan sambil menormalisasi isi log ke satu kosakata.
 * Rekonsiliasi 25 Nov 2026: tiap modul menulis kosakatanya sendiri saat
 * build paralel (dotted Modul A/C, UPPER_SNAKE Modul E) — semuanya dipetakan
 * di sini supaya mutasi TIDAK 500 di langkah audit. Bila modul baru
 * menambah aksi, tambah dulu aksi standarnya di AUDIT_ACTIONS + aliasnya
 * di sini — JANGAN menulis string aksi bebas di modul.
 */
const LEGACY_ACTION_ALIASES: Record<string, AuditAction> = {
  'organisasi.anggota.tambah': 'MEMBER_ADDED',
  'organisasi.anggota.ubah': 'MEMBER_UPDATED',
  // Modul A — dotted.
  'jadwal.dibuat': 'SCHEDULE_CREATED',
  'jadwal.diubah': 'SCHEDULE_UPDATED',
  'tugas.dibuat': 'TASK_CREATED',
  'tugas.diubah': 'TASK_UPDATED',
  'tugas_status.selesai': 'TASK_STATUS_CHANGED',
  'pengumuman.dibuat': 'PENGUMUMAN_CREATED',
  // Modul C — gerbang perubahan status laporan (core/notifications.ts).
  'laporan.status': 'COMPLAINT_STATUS_CHANGED',
  // Modul D — dotted.
  'organisasi.proker.buat': 'PROKER_CREATED',
  'organisasi.proker.ubah': 'PROKER_UPDATED',
  'organisasi.proker.hapus_draft': 'PROKER_DELETED',
  'organisasi.tugas.buat': 'TUGAS_PROKER_CREATED',
  'organisasi.tugas.status': 'TUGAS_PROKER_STATUS_CHANGED',
  'organisasi.proposal.ajukan': 'PROPOSAL_SUBMITTED',
  'organisasi.proposal.keputusan': 'PROPOSAL_DECIDED',
  'organisasi.proposal.ke_draft': 'PROPOSAL_RETURNED_TO_DRAFT',
  'organisasi.dokumentasi.unggah': 'DOKUMENTASI_UPLOADED',
  // Modul E — UPPER_SNAKE (ejaan sendiri, bukan kanonik).
  EVENT_CREATE: 'EVENT_CREATED',
  EVENT_PUBLISH: 'EVENT_PUBLISHED',
  EVENT_UPDATE: 'EVENT_UPDATED',
  EVENT_DELETE_DRAFT: 'EVENT_CANCELLED',
  EVENT_REGISTER: 'EVENT_REGISTERED',
  EVENT_REGISTER_REPEAT: 'EVENT_REGISTERED',
  EVENT_CANCEL_REGISTRATION: 'EVENT_REGISTRATION_CANCELLED',
  EVENT_WAITING_PROMOTED: 'EVENT_REGISTERED',
  EVENT_QR_TOKEN_CREATE: 'QR_TOKEN_CREATED',
  EVENT_QR_TOKEN_ROTATE: 'QR_TOKEN_ROTATED',
  EVENT_QR_TOKEN_REVOKE: 'QR_TOKEN_REVOKED',
  EVENT_ATTENDANCE: 'ATTENDANCE_MARKED',
  CERTIFICATE_ISSUE: 'CERTIFICATE_ISSUED',
}

/**
 * Alias lama `writeAudit` — dipertahankan supaya core/seed.ts dan
 * modules/organization/service.ts tetap jalan tanpa perubahan. `actorName`
 * (snapshot nama aktor) tidak punya kolom di audit_log, jadi dilipat ke
 * `sesudah.actor_name` bila diisi. Kode baru wajib memakai `write` (bukan
 * alias ini).
 */
export async function writeAudit(tx: AuditTx, e: LegacyAuditEntry): Promise<void> {
  const action =
    (AUDIT_ACTIONS as readonly string[]).includes(e.action)
      ? (e.action as AuditAction)
      : LEGACY_ACTION_ALIASES[e.action]
  if (!action) {
    throw new Error(`audit.writeAudit: aksi tidak dikenal: ${e.action} — tambah ke AUDIT_ACTIONS dulu`)
  }
  const meta = { ...(e.meta ?? {}) }
  if (e.actorName != null && meta.actor_name === undefined) meta.actor_name = e.actorName
  await write(tx, {
    actor: e.actorId,
    role: e.actorRole,
    action,
    entity: e.entityType as AuditEntity,
    entityId: e.entityId,
    meta: Object.keys(meta).length > 0 ? meta : undefined,
    ...(e.sebelum ? { sebelum: e.sebelum } : {}),
    ip: e.ip,
  })
}

// ---------------------------------------------------------------------------
// S02 — GET /api/v1/audit-log (read-only, OpenAPI §2.7).
// Dibangun rekonsiliasi 25 Nov 2026: endpoint ini TIDAK ADA sebelumya dan
// test S02 di academic.contract.test.ts gagal 404 sampai ia mendarat.
// - Siapa: Super Admin + Admin Jurusan (semua modul, boleh filter ?modul=)
//   + Pengelola Fasilitas — HANYA modul 'facility' (RBAC FIX 28 Nov 2026,
//   matriks §3 `audit.read` = "audit log fasilitasnya"). Pengelola TIDAK
//   bisa membaca modul lain: ?modul= yang ia kirim DIABAIKAN dan dipaksa
//   ke 'facility'. Alias Indonesia ?modul=fasilitas diterima semua peran
//   dan dinormalisasi ke 'facility' (nilai kolom, lihat modulForEntity).
//   Peran lain tetap 403.
// - Filter: ?entitas=…&entitas_id=…&modul=… (semuanya opsional; entitas /
//   modul tak dikenal mengembalikan daftar kosong, bukan 400) +
//   ?page=&per_page= (default 1/20, per_page maks 100, pola PaginationQuery
//   academic/routes.ts).
// - Bentuk: { data: [...], meta: { page, per_page, total, total_pages } } —
//   baris apa adanya dari tabel (aktor_id, aksi, entitas, entitas_id, modul,
//   sebelum, sesudah, ip_address, user_agent, created_at). `sebelum` NULL
//   bila mutasi tidak memberi state sebelum (test S02 hanya meminta
//   `toBeDefined()` — null lolos, undefined tidak).
// - Urutan: created_at DESC (baris mutasi terbaru dulu — S02 memeriksa
//   rows[0] tepat setelah mutasi).
// ---------------------------------------------------------------------------
export const auditLog = new Elysia({ name: 'audit-log' })
  .use(auth)
  // Guard grouping (tanpa onBeforeHandle — peran dicek di handler): pola yang
  // sama dipakai semua modul; derive `user`/`activeRole` dari .use(auth) hanya
  // ter-typecheck penuh lewat callback guard di rc.4 (direct .get() sesudah
  // .use() memberi konteks `any` — TS7031).
  .guard({ schema: 'merge' }, (app) =>
    app.get(
      '/api/v1/audit-log',
      {
        detail: { tags: ['Audit'], summary: 'Daftar audit log (Super Admin / Admin Jurusan)' },
        query: t.Object({
          entitas: t.Optional(t.String({ minLength: 1 })),
          entitas_id: t.Optional(t.String({ format: 'uuid' })),
          modul: t.Optional(t.String({ minLength: 1 })),
          page: t.Optional(t.Numeric({ minimum: 1 })),
          per_page: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })),
        }),
        response: { 200: PagedEnvelope(AuditRow) },
      },
      async ({ query, activeRole }) => {
        // RBAC FIX 28 Nov 2026 (matriks §3 `audit.read`): pengelola
        // fasilitas boleh membaca audit log FASILITASNYA saja — dipaksa ke
        // modul 'facility' (nilai kolom `modul` untuk entitas peminjaman,
        // lihat modulForEntity di atas; alias Indonesia 'fasilitas'
        // diterima dan dinormalisasi ke 'facility'). ?modul= yang ia kirim
        // DIABAIKAN (dipaksa), supaya ia tidak bisa membaca modul lain.
        const isPengelola = activeRole === 'pengelola_fasilitas'
        if (activeRole !== 'super_admin' && activeRole !== 'admin_jurusan' && !isPengelola) {
          throw forbidden()
        }
        const modulParam = query.modul === 'fasilitas' ? 'facility' : (query.modul ?? null)
        const modul = isPengelola ? 'facility' : modulParam
        const sql = getSql()
        const page = Math.max(1, query.page ?? 1)
        const perPage = Math.min(100, Math.max(1, query.per_page ?? 20))
        const offset = (page - 1) * perPage
        const rows = (await sql`
          SELECT id, aktor_id, aksi, entitas, entitas_id, modul, sebelum, sesudah,
                 ip_address, user_agent, created_at
          FROM audit_log
          WHERE (${query.entitas ?? null}::text IS NULL OR entitas = ${query.entitas ?? null})
            AND (${query.entitas_id ?? null}::uuid IS NULL OR entitas_id = ${query.entitas_id ?? null}::uuid)
            AND (${modul}::text IS NULL OR modul = ${modul})
          ORDER BY created_at DESC, id DESC
          LIMIT ${perPage} OFFSET ${offset}
        `) as unknown as Array<Record<string, unknown>>
        const totalRows = (await sql`
          SELECT COUNT(*)::int AS total
          FROM audit_log
          WHERE (${query.entitas ?? null}::text IS NULL OR entitas = ${query.entitas ?? null})
            AND (${query.entitas_id ?? null}::uuid IS NULL OR entitas_id = ${query.entitas_id ?? null}::uuid)
            AND (${modul}::text IS NULL OR modul = ${modul})
        `) as unknown as Array<{ total: number }>
        const total = totalRows[0]?.total ?? 0
        return {
          data: rows,
          meta: { page, per_page: perPage, total, total_pages: Math.max(1, Math.ceil(total / perPage)) },
        }
      },
    ),
  )
  .as('plugin')
