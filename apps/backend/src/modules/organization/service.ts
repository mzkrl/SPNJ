// SuperPNJ — modules/organization/service.ts — Modul D Organisasi (UC-27–UC-33, D01–D14).
//
// CAKUPAN: service + query + transaksi + audit SAJA. Routes milik agen lain.
// Fungsi murni: (db, actor, input) -> { data } atau throw AppError.
// TIDAK depend pada objek request Elysia; TIDAK import internal modul lain (L2);
// TIDAK baca/tulis tabel modul lain (L1). Yang dibaca di luar tabel Modul D
// hanyalah tabel CORE identitas/RBAC/notifikasi/audit: users, mahasiswa, dosen,
// pengguna_peran, notifikasi, audit_log.
//
// SUMBER KEBENARAN (bila bertentangan, panduan menang):
// - panduan-implementasi-teknis.md §3.6 (Modul D, urutan D01–D14, keputusan
//   tersulit D1–D3) + §2l (error 422 INVALID_TRANSITION untuk lompatan tingkat).
// - fondasi-sistem.md §1.3.6 (transisi status/proposal/tugas), §1.3.7 (hapus
//   fisik hanya draft; audit sebelum/sesudah), UC-27–UC-33, K-07.
// - openapi-integrasi.md D01–D14 (endpoint + aktor per endpoint).
// - database-schema.sql (kolom, CHECK, UNIQUE, enum — TIDAK ada enum baru).
//
// K-07: tahap proposal TETAP `menunggu_jurusan` (enum tidak berubah). Untuk
// ormawa tingkat politeknik (organisasi.jurusan kosong/NULL — mis. BEM),
// service mengembalikan field TAMPILAN `proposal_tahap_label` =
// "menunggu Wakil Direktur III" (+ `proposal_penanggung_tahap: 'wadirt_iii'`).
// Itu label, bukan nilai enum, bukan peran baru.
//
// QUERY: postgres.js (sql``) lewat client yang sama dengan yang dibungkus
// Drizzle di core/db.ts (pool maks. 5 — D-8, diatur di core/db.ts, bukan di
// sini). TIDAK ada skema Drizzle (pgTable) di sprint0 — tidak ada satu pun
// modul yang mendefinisikannya — jadi query ditulis mentah dengan parameter
// binding postgres.js (bukan interpolasi string), sesuai pola yang sudah ada
// di core/auth.ts, core/reservations.ts, dan core/audit.ts. Bila skema
// Drizzle ditambahkan nanti, fungsi di sini yang diganti lapis query-nya
// saja; signature + aturan transisi tidak berubah.
//
// AUDIT: setiap mutasi menulis audit_log DALAM TRANSAKSI YANG SAMA via
// core/audit.ts writeAudit(). meta membawa { sebelum, sesudah } (fondasi
// §1.3.7) + konteks (organisasi_id, catatan, tahap).
//   (DITUTUP rekonsiliasi 25 Nov 2026): core/audit.ts writeAudit() kini
//   INSERT ke kolom audit_log kanonik persis (aktor_id/aksi/entitas/
//   entitas_id/modul/sebelum/sesudah/ip_address/user_agent). Service ini
//   tetap memanggil writeAudit() sesuai instruksi tugas.
//   (DITUTUP rekonsiliasi 25 Nov 2026): hal yang sama berlaku untuk kode
//   error — `INVALID_TRANSITION` (422) kini ADA di daftar tertutup OpenAPI
//   §1.4 (via @superpnj/shared); cast lokal di invalidTransition() boleh
//   dihapus saat service ini disentuh lagi, bukan sekarang.
// NOTIFIKASI: fondasi §1.3.7 + UC-30/UC-32 mewajibkan notifikasi in-app untuk
// tugas baru, pengajuan proposal, dan keputusan proposal. Service menyisipkan
// baris notifikasi DALAM transaksi yang sama, hanya ke penerima yang dapat
// ditentukan pasti (PJ tugas, pembimbing, pengurus organisasi itu). Bila
// agen route ingin mematikan notifikasi, hapus blok notifyInTx() saja.

import postgres from 'postgres'
import { AppError, forbidden, notFound } from '../../errors'
import { writeAudit } from '../../core/audit'
import { escapeLikePattern } from '../../core/db'
import type { Role } from '../../core/auth'
import { insertNotification } from '../../core/notifications'

export type Db = postgres.Sql
export type Tx = postgres.TransactionSql

// ---------------------------------------------------------------------------
// Tipe aktor & enum (menyalin nilai kanonik dari DDL — tanpa enum baru)
// ---------------------------------------------------------------------------

export interface Actor {
  id: string
  nama: string
  activeRole: Role
}

export type OrganisasiJenis = 'MPM' | 'BEM' | 'HMJ' | 'UKM' | 'KSM' | 'BO' | 'SMPK'
export type ProposalStatus = 'draft' | 'menunggu_pembimbing' | 'menunggu_jurusan' | 'disetujui' | 'ditolak'
export type ProkerStatus = 'rencana' | 'berjalan' | 'selesai' | 'dibatalkan'
export type TugasProkerStatus = 'belum' | 'berjalan' | 'selesai'
export type DokumentasiJenis = 'foto' | 'dokumen' | 'lainnya'

export interface OrganizationSummary {
  id: string
  nama: string
  jenis: OrganisasiJenis
  jurusan: string | null
  deskripsi: string | null
  logo_url: string | null
  anggota_aktif: number
}

export interface AnggotaOrganisasi {
  id: string
  organisasi_id: string
  mahasiswa_id: string
  nama: string
  jabatan: string
  periode: string
  status_aktif: boolean
}

export interface OrganizationDetail extends OrganizationSummary {
  /** Alias jumlah anggota aktif (kontrak D02 membaca `jumlah_anggota_aktif`
   *  (atau `jumlah_anggota`); nilainya = `anggota_aktif` dari ringkasan). */
  jumlah_anggota_aktif: number
  jumlah_anggota: number
  anggota: AnggotaOrganisasi[]
}

export interface ProkerSummary {
  id: string
  organisasi_id: string
  organisasi_nama: string
  organisasi_jenis: OrganisasiJenis
  organisasi_jurusan: string | null
  nama: string
  deskripsi: string | null
  tanggal_mulai: string
  tanggal_selesai: string
  status: ProkerStatus
  penanggung_jawab_id: string
  penanggung_jawab_nama: string | null
  proposal_status: ProposalStatus
  /** Label tampilan tahap proposal — K-07: 'menunggu_jurusan' pada ormawa
   *  tingkat politeknik dibaca 'menunggu Wakil Direktur III'. BUKAN enum. */
  proposal_tahap_label: string
  /** Penanggung tahap saat ini (tampilan saja): 'pembimbing' | 'jurusan' |
   *  'wadirt_iii' | null (draft/disetujui/ditolak tidak menunggu siapa pun). */
  proposal_penanggung_tahap: 'pembimbing' | 'jurusan' | 'wadirt_iii' | null
  proposal_catatan: string | null
  pembimbing_id: string | null
  progres_persen: number
  /** Alias `progres_persen` — kontrak D06/D08 membaca field `progres`. */
  progres: number
  total_tugas: number
  tugas_selesai: number
}

export interface TugasProker {
  id: string
  proker_id: string
  judul: string
  penanggung_jawab_id: string
  penanggung_jawab_nama: string | null
  deadline: string
  status: TugasProkerStatus
  selesai_at: string | null
}

export interface Dokumentasi {
  id: string
  proker_id: string
  judul: string
  berkas_url: string
  jenis: DokumentasiJenis
  ukuran_bytes: number | null
  mime_type: string | null
  diunggah_oleh: string
  created_at: string
}

export interface ProkerDetail extends ProkerSummary {
  tugas: TugasProker[]
  dokumentasi: Dokumentasi[]
}

// ---------------------------------------------------------------------------
// Helper validasi & error
// ---------------------------------------------------------------------------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PERIODE_RE = /^(\d{4})\/(\d{4})$/

function validation(message: string): AppError {
  return new AppError(400, 'VALIDATION_ERROR', message)
}

function conflict(message: string): AppError {
  return new AppError(409, 'CONFLICT_DETECTED', message)
}

/**
 * Duplikat deterministik (bukan bentrok sumber daya): 409 DUPLICATE — kode
 * tertutup OpenAPI §1.4 (mis. tambah anggota yang sudah aktif di periode
 * itu, UC-28). BEDA dari CONFLICT_DETECTED (bentrok jadwal/ruang).
 */
function duplicate(message: string): AppError {
  return new AppError(409, 'DUPLICATE', message)
}

/**
 * ID path (param URL) yang BUKAN UUID -> 404 NOT_FOUND, bukan 400.
 * Kontrak Modul D (test D02): "id bukan UUID -> 404 NOT_FOUND (bukan 500)".
 * Alasan: id path mengidentifikasi resource; format yang tidak bisa menjadi
 * id tidak pernah cocok dengan baris mana pun, jadi 404. ID di BODY tetap
 * memakai requireUuid() -> 400 VALIDATION_ERROR.
 */
function requireUuidPath(value: string, label: string): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) throw notFound(label)
  return value
}

/**
 * Lompatan tingkat yang dilarang HARUS 422 INVALID_TRANSITION (panduan §3.6
 * keputusan tersulit D1: "draft→disetujui langsung harus 422
 * INVALID_TRANSITION"). Kode itu kini ada di daftar tertutup OpenAPI §1.4
 * (via @superpnj/shared). Jangan ganti kode ini menjadi VALIDATION_ERROR
 * diam-diam.
 */
function invalidTransition(message: string): AppError {
  return new AppError(422, 'INVALID_TRANSITION' as AppError['code'], message)
}

function requireUuid(value: string, label: string): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) throw validation(`${label} tidak valid`)
  return value
}

function requireText(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw validation(`${label} wajib diisi`)
  const v = value.trim()
  if (v.length > max) throw validation(`${label} maksimal ${max} karakter`)
  return v
}

function optionalText(value: unknown, label: string, max: number): string | null {
  if (value === undefined || value === null || value === '') return null
  return requireText(value, label, max)
}

function requireDateOnly(value: unknown, label: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw validation(`${label} harus tanggal format YYYY-MM-DD`)
  }
  const d = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw validation(`${label} bukan tanggal yang valid`)
  }
  return value
}

function requireDateTime(value: unknown, label: string): Date {
  const d = value instanceof Date ? value : new Date(String(value ?? ''))
  if (Number.isNaN(d.getTime())) throw validation(`${label} harus tanggal/waktu yang valid`)
  return d
}

function clampLimit(limit?: number): number {
  if (limit === undefined || limit === null) return 50
  if (!Number.isFinite(limit) || limit < 1) return 50
  return Math.min(Math.floor(limit), 100)
}

function clampOffset(offset?: number): number {
  if (offset === undefined || offset === null || !Number.isFinite(offset) || offset < 0) return 0
  return Math.floor(offset)
}

/** Map error Postgres yang umum di Modul D -> AppError (jangan bocorkan pesan DB mentah). */
function mapOrgPgError(e: unknown): unknown {
  const code = (e as { code?: string })?.code
  if (code === '23505') return duplicate('Data sudah tercatat (duplikat tidak diizinkan)')
  if (code === '23503') return validation('Referensi tidak ditemukan (data terkait sudah tidak ada)')
  if (code === '23514') return validation('Data melanggar aturan validasi database (cek tanggal/status/catatan)')
  return e
}

// ---------------------------------------------------------------------------
// K-07 — label tahap proposal (tampilan saja, enum tetap)
// ---------------------------------------------------------------------------

/**
 * Penanda ormawa tingkat politeknik: organisasi.jurusan kosong/NULL
 * (fondasi §1.3.6: "jurusan kosong = tingkat politeknik (mis. BEM)").
 * Tahap `menunggu_jurusan` pada ormawa seperti itu dibaca sebagai
 * "menunggu Wakil Direktur III" — tanpa nilai enum baru.
 */
export function isTingkatPoliteknik(jurusan: string | null | undefined): boolean {
  return jurusan === null || jurusan === undefined || jurusan.trim() === ''
}

export function proposalTahapLabel(
  status: ProposalStatus,
  jurusan: string | null | undefined,
): { label: string; penanggung_tahap: 'pembimbing' | 'jurusan' | 'wadirt_iii' | null } {
  switch (status) {
    case 'draft':
      return { label: 'Draft', penanggung_tahap: null }
    case 'menunggu_pembimbing':
      return { label: 'Menunggu Pembimbing', penanggung_tahap: 'pembimbing' }
    case 'menunggu_jurusan':
      return isTingkatPoliteknik(jurusan)
        ? { label: 'Menunggu Wakil Direktur III', penanggung_tahap: 'wadirt_iii' }
        : { label: 'Menunggu Jurusan', penanggung_tahap: 'jurusan' }
    case 'disetujui':
      return { label: 'Disetujui', penanggung_tahap: null }
    case 'ditolak':
      return { label: 'Ditolak', penanggung_tahap: null }
  }
}

// ---------------------------------------------------------------------------
// Audit + notifikasi dalam transaksi yang sama
// ---------------------------------------------------------------------------

/** Adapter tipe: writeAudit() menerima Tx generik; TransactionSql postgres.js cocok. */
type AuditTx = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>

async function auditInTx(
  tx: Tx,
  actor: Actor,
  action: string,
  entityType: string,
  entityId: string,
  meta: Record<string, unknown>,
): Promise<void> {
  // writeAudit() memetakan AuditInput.sebelum -> kolom `sebelum` dan
  // AuditInput.meta -> kolom `sesudah` (diratakan). Service ini selama ini
  // meletakkan sebelum/sesudah BERSARANG di dalam meta, sehingga kolom
  // `sebelum` NULL dan `sesudah` berisi {sebelum, sesudah} bersarang —
  // test audit D09/D12/D13 (yang membaca r.sebelum/r.sesudah) gagal.
  // Bongkar di sini: sebelum -> top-level, sesudah -> diratakan ke meta.
  const { sebelum, sesudah, ...sisa } = meta as {
    sebelum?: Record<string, unknown>
    sesudah?: Record<string, unknown>
  } & Record<string, unknown>
  await writeAudit(tx as unknown as AuditTx, {
    actorId: actor.id,
    actorName: actor.nama,
    actorRole: actor.activeRole,
    action,
    entityType,
    entityId,
    ...(sebelum ? { sebelum } : {}),
    meta: { ...sisa, ...(sesudah ?? {}) },
  })
}

async function notifyInTx(
  tx: Tx,
  userId: string,
  judul: string,
  isi: string,
  referensiId: string,
): Promise<void> {
  // L4 (rekonsiliasi 25 Nov 2026): modul TIDAK BOLEH INSERT langsung ke
  // tabel Core `notifikasi` — satu-satunya penulis adalah
  // core/notifications.ts `insertNotification()` (plus guard dedupe:
  // satu peristiwa = satu notifikasi per penerima).
  await insertNotification(tx as never, {
    userId,
    judul,
    isi,
    tipe: 'proker',
    referensiModul: 'D',
    referensiId,
  })
}

/** Semua user pengurus aktif organisasi itu (penerima notifikasi keputusan proposal / tugas selesai). */
async function listPengurusUserIds(db: Db | Tx, organisasiId: string): Promise<string[]> {
  const rows = await db`
    SELECT user_id FROM pengguna_peran
    WHERE role = 'pengurus_ormawa' AND konteks_type = 'organisasi'
      AND konteks_id = ${organisasiId} AND aktif
  `
  return rows.map((r) => r.user_id as string)
}

// ---------------------------------------------------------------------------
// Resolver identitas (tabel CORE — bukan modul lain) & scope
// ---------------------------------------------------------------------------

async function resolveMahasiswaId(db: Db | Tx, userId: string): Promise<string | null> {
  const [row] = await db`SELECT id FROM mahasiswa WHERE user_id = ${userId}`
  return row ? (row.id as string) : null
}

async function resolveDosenId(db: Db | Tx, userId: string): Promise<string | null> {
  const [row] = await db`SELECT id FROM dosen WHERE user_id = ${userId}`
  return row ? (row.id as string) : null
}

async function isPengurusOfOrg(db: Db | Tx, userId: string, organisasiId: string): Promise<boolean> {
  if (!userId || !organisasiId) return false
  const [row] = await db`
    SELECT 1 AS ok FROM pengguna_peran
    WHERE user_id = ${userId} AND role = 'pengurus_ormawa'
      AND konteks_type = 'organisasi' AND konteks_id = ${organisasiId} AND aktif
  `
  return Boolean(row)
}

/**
 * Pengurus organisasi MANA PUN (konteks apa pun) — dipakai aturan IDOR:
 * pengurus org LAIN yang mengakses resource org ini mendapat 404
 * (keberadaan disembunyikan), BUKAN 403. Yang bukan pengurus sama sekali
 * tetap 403. Lihat header kontrak Modul D (test D03/D04/D05/D07/D08/D09/
 * D10/D11/D12/D14) + pola seed-reset SEC-09.
 */
async function isPengurusOfAnyOrg(db: Db | Tx, userId: string): Promise<boolean> {
  if (!userId) return false
  const [row] = await db`
    SELECT 1 AS ok FROM pengguna_peran
    WHERE user_id = ${userId} AND role = 'pengurus_ormawa'
      AND konteks_type = 'organisasi' AND konteks_id IS NOT NULL AND aktif
  `
  return Boolean(row)
}

async function isActiveMemberOfOrg(db: Db | Tx, userId: string, organisasiId: string): Promise<boolean> {
  const [row] = await db`
    SELECT 1 AS ok FROM anggota_organisasi a
    JOIN mahasiswa m ON m.id = a.mahasiswa_id
    WHERE a.organisasi_id = ${organisasiId} AND m.user_id = ${userId} AND a.status_aktif
  `
  return Boolean(row)
}

async function isSuperAdmin(actor: Actor): Promise<boolean> {
  return actor.activeRole === 'super_admin'
}

/** Hanya pengurus organisasi itu (atau super_admin). Dipakai semua mutasi D03–D14 kecuali D11/D13.
 * IDOR: pengurus org LAIN -> 404 (bukan 403); yang bukan pengurus -> 403. */
async function requirePengurusOfOrg(db: Db | Tx, actor: Actor, organisasiId: string): Promise<void> {
  if (await isSuperAdmin(actor)) return
  if (actor.activeRole !== 'pengurus_ormawa') throw forbidden('organisasi.kelola')
  if (!(await isPengurusOfOrg(db, actor.id, organisasiId))) {
    if (await isPengurusOfAnyOrg(db, actor.id)) throw notFound('Organisasi')
    throw forbidden('Hanya pengurus organisasi itu yang boleh melakukan ini')
  }
}

/** Baca direktori anggota (D03): pengurus org itu, anggota org itu, dosen, admin jurusan, super_admin.
 * IDOR: pengurus org LAIN -> 404; yang lain (bukan pengurus/anggota) -> 403. */
async function requireCanViewMembers(db: Db | Tx, actor: Actor, organisasiId: string): Promise<void> {
  if (await isSuperAdmin(actor)) return
  if (actor.activeRole === 'dosen' || actor.activeRole === 'admin_jurusan') return
  if (actor.activeRole === 'pengurus_ormawa' && (await isPengurusOfOrg(db, actor.id, organisasiId))) return
  if (await isActiveMemberOfOrg(db, actor.id, organisasiId)) return
  if (await isPengurusOfAnyOrg(db, actor.id)) throw notFound('Organisasi')
  throw forbidden('Hanya pengurus/anggota organisasi itu, dosen, atau admin jurusan yang boleh melihat anggota')
}

/** Baca proker (D06/D08/D14): pengurus/anggota org itu, pembimbing proker, dosen, admin jurusan, super_admin.
 * IDOR: pengurus org LAIN -> 404; yang lain (bukan pengurus/anggota) -> 403. */
async function requireCanViewProker(
  db: Db | Tx,
  actor: Actor,
  proker: { organisasi_id: string; pembimbing_id: string | null },
): Promise<void> {
  if (await isSuperAdmin(actor)) return
  if (actor.activeRole === 'dosen' || actor.activeRole === 'admin_jurusan') return
  if (actor.activeRole === 'pengurus_ormawa' && (await isPengurusOfOrg(db, actor.id, proker.organisasi_id))) return
  if (await isActiveMemberOfOrg(db, actor.id, proker.organisasi_id)) return
  if (await isPengurusOfAnyOrg(db, actor.id)) throw notFound('Organisasi')
  throw forbidden('Hanya pengurus/anggota organisasi itu, pembimbing, dosen, atau admin jurusan yang boleh melihat proker ini')
}

// ---------------------------------------------------------------------------
// Loader baris (404 bila tidak ada / sudah dihapus lunak)
// ---------------------------------------------------------------------------

interface OrganisasiRow {
  id: string
  nama: string
  jenis: OrganisasiJenis
  jurusan: string | null
  deskripsi: string | null
  logo_url: string | null
  anggota_aktif: number
}

async function getOrganisasiRow(db: Db | Tx, organisasiId: string): Promise<OrganisasiRow> {
  const [row] = await db`
    SELECT o.id, o.nama, o.jenis, o.jurusan, o.deskripsi, o.logo_url,
           (SELECT COUNT(*)::int FROM anggota_organisasi a
             WHERE a.organisasi_id = o.id AND a.status_aktif) AS anggota_aktif
    FROM organisasi o WHERE o.id = ${organisasiId} AND o.deleted_at IS NULL
  `
  if (!row) throw notFound('Organisasi')
  return {
    id: row.id as string,
    nama: row.nama as string,
    jenis: row.jenis as OrganisasiJenis,
    jurusan: row.jurusan as string | null,
    deskripsi: row.deskripsi as string | null,
    logo_url: row.logo_url as string | null,
    anggota_aktif: Number(row.anggota_aktif ?? 0),
  }
}

interface ProkerRow {
  id: string
  organisasi_id: string
  organisasi_nama: string
  organisasi_jenis: OrganisasiJenis
  organisasi_jurusan: string | null
  nama: string
  deskripsi: string | null
  tanggal_mulai: string
  tanggal_selesai: string
  status: ProkerStatus
  penanggung_jawab_id: string
  penanggung_jawab_nama: string | null
  proposal_status: ProposalStatus
  proposal_catatan: string | null
  pembimbing_id: string | null
  total_tugas: number
  tugas_selesai: number
}

async function getProkerRow(db: Db | Tx, prokerId: string): Promise<ProkerRow> {
  const [row] = await db`
    SELECT p.id, p.organisasi_id, o.nama AS organisasi_nama, o.jenis AS organisasi_jenis,
           o.jurusan AS organisasi_jurusan, p.nama, p.deskripsi,
           p.tanggal_mulai::text, p.tanggal_selesai::text, p.status,
           p.penanggung_jawab_id, u.nama AS penanggung_jawab_nama,
           p.proposal_status, p.proposal_catatan, p.pembimbing_id,
           (SELECT COUNT(*)::int FROM tugas_proker t WHERE t.proker_id = p.id) AS total_tugas,
           (SELECT COUNT(*)::int FROM tugas_proker t WHERE t.proker_id = p.id AND t.status = 'selesai') AS tugas_selesai
    FROM proker p
    JOIN organisasi o ON o.id = p.organisasi_id
    LEFT JOIN mahasiswa m ON m.id = p.penanggung_jawab_id
    LEFT JOIN users u ON u.id = m.user_id
    WHERE p.id = ${prokerId} AND p.deleted_at IS NULL
  `
  if (!row) throw notFound('Proker')
  return {
    id: row.id as string,
    organisasi_id: row.organisasi_id as string,
    organisasi_nama: row.organisasi_nama as string,
    organisasi_jenis: row.organisasi_jenis as OrganisasiJenis,
    organisasi_jurusan: row.organisasi_jurusan as string | null,
    nama: row.nama as string,
    deskripsi: row.deskripsi as string | null,
    tanggal_mulai: row.tanggal_mulai as string,
    tanggal_selesai: row.tanggal_selesai as string,
    status: row.status as ProkerStatus,
    penanggung_jawab_id: row.penanggung_jawab_id as string,
    penanggung_jawab_nama: row.penanggung_jawab_nama as string | null,
    proposal_status: row.proposal_status as ProposalStatus,
    proposal_catatan: row.proposal_catatan as string | null,
    pembimbing_id: row.pembimbing_id as string | null,
    total_tugas: Number(row.total_tugas ?? 0),
    tugas_selesai: Number(row.tugas_selesai ?? 0),
  }
}

function toProkerSummary(row: ProkerRow): ProkerSummary {
  const tahap = proposalTahapLabel(row.proposal_status, row.organisasi_jurusan)
  const progres =
    row.total_tugas === 0 ? 0 : Math.round((row.tugas_selesai / row.total_tugas) * 1000) / 10
  return {
    id: row.id,
    organisasi_id: row.organisasi_id,
    organisasi_nama: row.organisasi_nama,
    organisasi_jenis: row.organisasi_jenis,
    organisasi_jurusan: row.organisasi_jurusan,
    nama: row.nama,
    deskripsi: row.deskripsi,
    tanggal_mulai: row.tanggal_mulai,
    tanggal_selesai: row.tanggal_selesai,
    status: row.status,
    penanggung_jawab_id: row.penanggung_jawab_id,
    penanggung_jawab_nama: row.penanggung_jawab_nama,
    proposal_status: row.proposal_status,
    proposal_tahap_label: tahap.label,
    proposal_penanggung_tahap: tahap.penanggung_tahap,
    proposal_catatan: row.proposal_catatan,
    pembimbing_id: row.pembimbing_id,
    progres_persen: progres,
    progres,
    total_tugas: row.total_tugas,
    tugas_selesai: row.tugas_selesai,
  }
}

async function assertActiveMember(
  db: Db | Tx,
  organisasiId: string,
  mahasiswaId: string,
  label = 'Penanggung jawab',
): Promise<void> {
  const [row] = await db`
    SELECT 1 AS ok FROM anggota_organisasi
    WHERE organisasi_id = ${organisasiId} AND mahasiswa_id = ${mahasiswaId} AND status_aktif
  `
  if (!row) throw validation(`${label} harus anggota aktif organisasi itu`)
}

// ---------------------------------------------------------------------------
// READ — D01/D02 direktori organisasi (UC-27)
// ---------------------------------------------------------------------------

export interface ListOrganizationsInput {
  jenis?: OrganisasiJenis
  jurusan?: string
  q?: string
  limit?: number
  offset?: number
}

const ORGANISASI_JENIS: readonly OrganisasiJenis[] = ['MPM', 'BEM', 'HMJ', 'UKM', 'KSM', 'BO', 'SMPK']

/** D01 — Direktori organisasi. Semua peran yang login boleh membaca. */
export async function listOrganizations(
  db: Db,
  _actor: Actor,
  input: ListOrganizationsInput = {},
): Promise<{ data: OrganizationSummary[] }> {
  const limit = clampLimit(input.limit)
  const offset = clampOffset(input.offset)
  const jenis = input.jenis !== undefined ? input.jenis : null
  if (jenis !== null && !ORGANISASI_JENIS.includes(jenis)) throw validation('jenis organisasi tidak valid')
  const jurusan = input.jurusan?.trim() ? input.jurusan.trim() : null
  const q = input.q?.trim() ? `%${escapeLikePattern(input.q.trim())}%` : null
  const rows = await db`
    SELECT o.id, o.nama, o.jenis, o.jurusan, o.deskripsi, o.logo_url,
           (SELECT COUNT(*)::int FROM anggota_organisasi a
             WHERE a.organisasi_id = o.id AND a.status_aktif) AS anggota_aktif
    FROM organisasi o
    WHERE o.deleted_at IS NULL
      AND (${jenis}::organisasi_jenis_enum IS NULL OR o.jenis = ${jenis})
      AND (${jurusan}::text IS NULL OR o.jurusan = ${jurusan})
      AND (${q}::text IS NULL OR o.nama ILIKE ${q} OR COALESCE(o.deskripsi, '') ILIKE ${q})
    ORDER BY o.nama ASC
    LIMIT ${limit} OFFSET ${offset}
  `
  return {
    data: rows.map((r) => ({
      id: r.id as string,
      nama: r.nama as string,
      jenis: r.jenis as OrganisasiJenis,
      jurusan: r.jurusan as string | null,
      deskripsi: r.deskripsi as string | null,
      logo_url: r.logo_url as string | null,
      anggota_aktif: Number(r.anggota_aktif ?? 0),
    })),
  }
}

/**
 * TOTAL untuk meta paginasi D01 (routes butuh `meta.total` — OpenAPI §1.5).
 * WHERE-nya PERSIS listOrganizations di atas — bila filter berubah, ubah
 * keduanya bersama.
 */
export async function countOrganizations(
  db: Db,
  input: Omit<ListOrganizationsInput, 'limit' | 'offset'> = {},
): Promise<number> {
  const jenis = input.jenis !== undefined ? input.jenis : null
  if (jenis !== null && !ORGANISASI_JENIS.includes(jenis)) throw validation('jenis organisasi tidak valid')
  const jurusan = input.jurusan?.trim() ? input.jurusan.trim() : null
  const q = input.q?.trim() ? `%${escapeLikePattern(input.q.trim())}%` : null
  const rows = (await db`
    SELECT COUNT(*)::int AS total
    FROM organisasi o
    WHERE o.deleted_at IS NULL
      AND (${jenis}::organisasi_jenis_enum IS NULL OR o.jenis = ${jenis})
      AND (${jurusan}::text IS NULL OR o.jurusan = ${jurusan})
      AND (${q}::text IS NULL OR o.nama ILIKE ${q} OR COALESCE(o.deskripsi, '') ILIKE ${q})
  `) as unknown as Array<{ total: number }>
  return rows[0]?.total ?? 0
}

/**
 * TOTAL untuk meta paginasi D06. Logika scope disalin APA ADANYA dari
 * listProker di bawah (bukan refactor — listProker adalah jalur yang
 * diuji; menduplikasi 20 baris lebih aman daripada mengubahnya).
 * Bila scope listProker berubah, ubah keduanya bersama.
 */
export async function countProker(
  db: Db,
  actor: Actor,
  input: Omit<ListProkerInput, 'limit' | 'offset'> = {},
): Promise<number> {
  const status = input.status !== undefined ? input.status : null
  if (status !== null && !PROKER_STATUS.includes(status)) throw validation('status proker tidak valid')
  const proposalStatus = input.proposalStatus !== undefined ? input.proposalStatus : null
  if (proposalStatus !== null && !PROPOSAL_STATUS.includes(proposalStatus)) {
    throw validation('proposal_status tidak valid')
  }
  let organisasiId: string | null = null
  if (input.organisasiId !== undefined) {
    organisasiId = requireUuid(input.organisasiId, 'organisasi_id')
    const org = await getOrganisasiRow(db, organisasiId)
    void org
    if (!(await isSuperAdmin(actor)) && actor.activeRole !== 'dosen' && actor.activeRole !== 'admin_jurusan') {
      const okPengurus = await isPengurusOfOrg(db, actor.id, organisasiId)
      const okAnggota = okPengurus ? true : await isActiveMemberOfOrg(db, actor.id, organisasiId)
      if (!okAnggota) {
        // IDOR (D06): pengurus org LAIN -> 404; bukan pengurus/anggota -> 403.
        if (await isPengurusOfAnyOrg(db, actor.id)) throw notFound('Organisasi')
        throw forbidden('Hanya pengurus/anggota organisasi itu yang boleh melihat proker ini')
      }
    }
  }
  let orgScope: string[] | null = null
  if (
    organisasiId === null &&
    !(await isSuperAdmin(actor)) &&
    actor.activeRole !== 'dosen' &&
    actor.activeRole !== 'admin_jurusan'
  ) {
    const rows = await db`
      SELECT DISTINCT organisasi_id FROM (
        SELECT a.organisasi_id FROM anggota_organisasi a
        JOIN mahasiswa m ON m.id = a.mahasiswa_id
        WHERE m.user_id = ${actor.id} AND a.status_aktif
        UNION
        SELECT konteks_id AS organisasi_id FROM pengguna_peran
        WHERE user_id = ${actor.id} AND role = 'pengurus_ormawa'
          AND konteks_type = 'organisasi' AND aktif
      ) s WHERE organisasi_id IS NOT NULL
    `
    orgScope = rows.map((r) => r.organisasi_id as string)
    if (orgScope.length === 0) return 0
  }
  const rows = (await db`
    SELECT COUNT(*)::int AS total
    FROM proker p
    WHERE p.deleted_at IS NULL
      AND (${organisasiId}::uuid IS NULL OR p.organisasi_id = ${organisasiId})
      AND (${orgScope}::uuid[] IS NULL OR p.organisasi_id = ANY(${orgScope}::uuid[]))
      AND (${status}::proker_status_enum IS NULL OR p.status = ${status})
      AND (${proposalStatus}::proposal_status_enum IS NULL OR p.proposal_status = ${proposalStatus})
  `) as unknown as Array<{ total: number }>
  return rows[0]?.total ?? 0
}

async function listActiveMembers(db: Db | Tx, organisasiId: string): Promise<AnggotaOrganisasi[]> {
  // Privasi UC-27: direktori hanya menampilkan nama + jabatan (+ periode).
  // NIM/email mahasiswa TIDAK pernah dipilih di sini.
  const rows = await db`
    SELECT a.id, a.organisasi_id, a.mahasiswa_id, u.nama, a.jabatan, a.periode, a.status_aktif
    FROM anggota_organisasi a
    JOIN mahasiswa m ON m.id = a.mahasiswa_id
    JOIN users u ON u.id = m.user_id
    WHERE a.organisasi_id = ${organisasiId} AND a.status_aktif
    ORDER BY a.jabatan ASC, u.nama ASC
  `
  return rows.map((r) => ({
    id: r.id as string,
    organisasi_id: r.organisasi_id as string,
    mahasiswa_id: r.mahasiswa_id as string,
    nama: r.nama as string,
    jabatan: r.jabatan as string,
    periode: r.periode as string,
    status_aktif: Boolean(r.status_aktif),
  }))
}

/** D02 — Detail organisasi + anggota aktif. Semua peran yang login boleh membaca. */
export async function getOrganization(
  db: Db,
  _actor: Actor,
  organisasiId: string,
): Promise<{ data: OrganizationDetail }> {
  requireUuidPath(organisasiId, 'organisasi_id')
  const org = await getOrganisasiRow(db, organisasiId)
  const anggota = await listActiveMembers(db, organisasiId)
  return {
    data: {
      ...org,
      jumlah_anggota_aktif: org.anggota_aktif,
      jumlah_anggota: org.anggota_aktif,
      anggota,
    },
  }
}

// ---------------------------------------------------------------------------
// READ — D03 anggota (UC-27/UC-28)
// ---------------------------------------------------------------------------

/** D03 — Daftar anggota (termasuk yang nonaktif, bila diminta). Scope: lihat requireCanViewMembers(). */
export async function listMembers(
  db: Db,
  actor: Actor,
  organisasiId: string,
  input: { aktifOnly?: boolean } = {},
): Promise<{ data: AnggotaOrganisasi[] }> {
  requireUuidPath(organisasiId, 'organisasi_id')
  await getOrganisasiRow(db, organisasiId)
  await requireCanViewMembers(db, actor, organisasiId)
  const aktifOnly = input.aktifOnly !== false
  const rows = await db`
    SELECT a.id, a.organisasi_id, a.mahasiswa_id, u.nama, a.jabatan, a.periode, a.status_aktif
    FROM anggota_organisasi a
    JOIN mahasiswa m ON m.id = a.mahasiswa_id
    JOIN users u ON u.id = m.user_id
    WHERE a.organisasi_id = ${organisasiId}
      AND (${aktifOnly} = FALSE OR a.status_aktif)
    ORDER BY a.status_aktif DESC, u.nama ASC
  `
  return {
    data: rows.map((r) => ({
      id: r.id as string,
      organisasi_id: r.organisasi_id as string,
      mahasiswa_id: r.mahasiswa_id as string,
      nama: r.nama as string,
      jabatan: r.jabatan as string,
      periode: r.periode as string,
      status_aktif: Boolean(r.status_aktif),
    })),
  }
}

// ---------------------------------------------------------------------------
// MUTASI ANGGOTA — D04/D05 (UC-28)
// ---------------------------------------------------------------------------

export interface AddMemberInput {
  mahasiswaId: string
  jabatan: string
  periode: string
}

/**
 * D04 — Tambah anggota. Hanya pengurus organisasi itu (requirePengurusOfOrg).
 * Validasi: mahasiswa ada + aktif; jabatan wajib; periode format YYYY/YYYY
 * dengan tahun kedua = tahun pertama + 1 (DDL hanya memeriksa format).
 * Duplikat (organisasi, mahasiswa, periode): bila baris sudah ada tapi
 * nonaktif -> diaktifkan kembali (bukan INSERT baru — UNIQUE melarangnya);
 * bila sudah aktif -> 409.
 */
export async function addMember(
  db: Db,
  actor: Actor,
  organisasiId: string,
  input: AddMemberInput,
): Promise<{ data: AnggotaOrganisasi }> {
  requireUuidPath(organisasiId, 'organisasi_id')
  const mahasiswaId = requireUuid(input.mahasiswaId, 'mahasiswa_id')
  const jabatan = requireText(input.jabatan, 'jabatan', 100)
  const periode = requireText(input.periode, 'periode', 20)
  const m = PERIODE_RE.exec(periode)
  if (!m || Number(m[2]) !== Number(m[1]) + 1) {
    throw validation('periode harus format YYYY/YYYY dengan tahun kedua = tahun pertama + 1 (mis. 2025/2026)')
  }
  await getOrganisasiRow(db, organisasiId)
  await requirePengurusOfOrg(db, actor, organisasiId)
  try {
    return await db.begin(async (tx) => {
      const [mhs] = await tx`SELECT id FROM mahasiswa WHERE id = ${mahasiswaId} AND status_aktif`
      if (!mhs) throw notFound('Mahasiswa')
      const [existing] = await tx`
        SELECT id, status_aktif FROM anggota_organisasi
        WHERE organisasi_id = ${organisasiId} AND mahasiswa_id = ${mahasiswaId} AND periode = ${periode}
      `
      let anggotaId: string
      if (existing) {
        if (existing.status_aktif) throw duplicate('Mahasiswa itu sudah menjadi anggota aktif organisasi ini pada periode tersebut')
        await tx`
          UPDATE anggota_organisasi SET jabatan = ${jabatan}, status_aktif = TRUE, updated_at = now()
          WHERE id = ${existing.id as string}
        `
        anggotaId = existing.id as string
      } else {
        const [ins] = await tx`
          INSERT INTO anggota_organisasi (organisasi_id, mahasiswa_id, jabatan, periode, status_aktif)
          VALUES (${organisasiId}, ${mahasiswaId}, ${jabatan}, ${periode}, TRUE)
          RETURNING id
        `
        anggotaId = ins.id as string
      }
      const [row] = await tx`
        SELECT a.id, a.organisasi_id, a.mahasiswa_id, u.nama, a.jabatan, a.periode, a.status_aktif
        FROM anggota_organisasi a
        JOIN mahasiswa mh ON mh.id = a.mahasiswa_id
        JOIN users u ON u.id = mh.user_id
        WHERE a.id = ${anggotaId}
      `
      await auditInTx(tx, actor, 'organisasi.anggota.tambah', 'anggota_organisasi', anggotaId, {
        organisasi_id: organisasiId,
        mahasiswa_id: mahasiswaId,
        jabatan,
        periode,
        reaktivasi: Boolean(existing),
      })
      return {
        data: {
          id: row.id as string,
          organisasi_id: row.organisasi_id as string,
          mahasiswa_id: row.mahasiswa_id as string,
          nama: row.nama as string,
          jabatan: row.jabatan as string,
          periode: row.periode as string,
          status_aktif: Boolean(row.status_aktif),
        },
      }
    })
  } catch (e) {
    throw mapOrgPgError(e)
  }
}

export interface UpdateMemberInput {
  jabatan?: string
  statusAktif?: boolean
}

/**
 * D05 — Ubah jabatan / nonaktifkan anggota (TIDAK ada hapus fisik — fondasi
 * §1.3.7; riwayat proker yang merujuk anggota tetap utuh). Hanya pengurus
 * organisasi itu. UC-28: menonaktifkan diri sendiri sebagai ketua tanpa
 * pengganti -> sistem memberi PERINGATAN (bukan melarang diam-diam); warning
 * dikembalikan di field `warning`, mutasi tetap jalan.
 */
export async function updateMember(
  db: Db,
  actor: Actor,
  organisasiId: string,
  anggotaId: string,
  input: UpdateMemberInput,
): Promise<{ data: AnggotaOrganisasi; warning?: string }> {
  requireUuidPath(organisasiId, 'organisasi_id')
  requireUuidPath(anggotaId, 'anggota_id')
  const jabatan = input.jabatan !== undefined ? requireText(input.jabatan, 'jabatan', 100) : null
  if (jabatan === null && input.statusAktif === undefined) {
    throw validation('Tidak ada perubahan yang diminta (isi jabatan dan/atau statusAktif)')
  }
  await getOrganisasiRow(db, organisasiId)
  await requirePengurusOfOrg(db, actor, organisasiId)
  try {
    return await db.begin(async (tx) => {
      const [row] = await tx`
        SELECT a.id, a.organisasi_id, a.mahasiswa_id, u.nama, a.jabatan, a.periode, a.status_aktif
        FROM anggota_organisasi a
        JOIN mahasiswa mh ON mh.id = a.mahasiswa_id
        JOIN users u ON u.id = mh.user_id
        WHERE a.id = ${anggotaId} AND a.organisasi_id = ${organisasiId}
      `
      if (!row) throw notFound('Anggota organisasi')
      const sebelum = { jabatan: row.jabatan as string, status_aktif: Boolean(row.status_aktif) }
      const statusAktif = input.statusAktif !== undefined ? Boolean(input.statusAktif) : sebelum.status_aktif
      const jabatanBaru = jabatan ?? sebelum.jabatan
      let warning: string | undefined
      if (input.statusAktif === false && sebelum.status_aktif) {
        const actorMhsId = await resolveMahasiswaId(tx, actor.id)
        const isSelf = actorMhsId !== null && actorMhsId === (row.mahasiswa_id as string)
        const isKetua = /^ketua/i.test(sebelum.jabatan)
        if (isSelf && isKetua) {
          const [lain] = await tx`
            SELECT COUNT(*)::int AS n FROM anggota_organisasi
            WHERE organisasi_id = ${organisasiId} AND id <> ${anggotaId}
              AND status_aktif AND jabatan ILIKE 'ketua%'
          `
          if (Number(lain.n ?? 0) === 0) {
            warning =
              'Anda menonaktifkan diri sendiri sebagai ketua dan belum ada ketua pengganti yang aktif di organisasi ini. Pastikan ada pengganti sebelum periode berakhir.'
          }
        }
      }
      await tx`
        UPDATE anggota_organisasi
        SET jabatan = ${jabatanBaru}, status_aktif = ${statusAktif}, updated_at = now()
        WHERE id = ${anggotaId}
      `
      await auditInTx(tx, actor, 'organisasi.anggota.ubah', 'anggota_organisasi', anggotaId, {
        organisasi_id: organisasiId,
        sebelum,
        sesudah: { jabatan: jabatanBaru, status_aktif: statusAktif },
      })
      return {
        data: {
          id: row.id as string,
          organisasi_id: row.organisasi_id as string,
          mahasiswa_id: row.mahasiswa_id as string,
          nama: row.nama as string,
          jabatan: jabatanBaru,
          periode: row.periode as string,
          status_aktif: statusAktif,
        },
        ...(warning ? { warning } : {}),
      }
    })
  } catch (e) {
    throw mapOrgPgError(e)
  }
}

// ---------------------------------------------------------------------------
// READ — D06/D08 proker (UC-29/UC-30)
// ---------------------------------------------------------------------------

export interface ListProkerInput {
  organisasiId?: string
  status?: ProkerStatus
  proposalStatus?: ProposalStatus
  limit?: number
  offset?: number
}

const PROKER_STATUS: readonly ProkerStatus[] = ['rencana', 'berjalan', 'selesai', 'dibatalkan']
const PROPOSAL_STATUS: readonly ProposalStatus[] = [
  'draft',
  'menunggu_pembimbing',
  'menunggu_jurusan',
  'disetujui',
  'ditolak',
]

/**
 * D06 — Daftar proker + progres (dihitung: % tugas selesai; 0 tugas -> 0%,
 * bukan error — panduan §3.6 keputusan D2) + label tahap proposal (K-07).
 * Scope: admin_jurusan/super_admin/dosen melihat semua (dosen: semua proker
 * yang ia bimbing + org yang ia ikuti — disederhanakan ke semua, karena dosen
 * adalah pembaca lintas org di UC-27); mahasiswa/pengurus hanya proker
 * organisasi yang mereka ikuti/kepalai. Bila organisasiId diisi, scope dicek
 * terhadap organisasi itu.
 */
export async function listProker(
  db: Db,
  actor: Actor,
  input: ListProkerInput = {},
): Promise<{ data: ProkerSummary[] }> {
  const limit = clampLimit(input.limit)
  const offset = clampOffset(input.offset)
  const status = input.status !== undefined ? input.status : null
  if (status !== null && !PROKER_STATUS.includes(status)) throw validation('status proker tidak valid')
  const proposalStatus = input.proposalStatus !== undefined ? input.proposalStatus : null
  if (proposalStatus !== null && !PROPOSAL_STATUS.includes(proposalStatus)) {
    throw validation('proposal_status tidak valid')
  }
  let organisasiId: string | null = null
  if (input.organisasiId !== undefined) {
    organisasiId = requireUuid(input.organisasiId, 'organisasi_id')
    const org = await getOrganisasiRow(db, organisasiId)
    void org
    if (!(await isSuperAdmin(actor)) && actor.activeRole !== 'dosen' && actor.activeRole !== 'admin_jurusan') {
      const okPengurus = await isPengurusOfOrg(db, actor.id, organisasiId)
      const okAnggota = okPengurus ? true : await isActiveMemberOfOrg(db, actor.id, organisasiId)
      if (!okAnggota) {
        // IDOR (D06): pengurus org LAIN -> 404; bukan pengurus/anggota -> 403.
        if (await isPengurusOfAnyOrg(db, actor.id)) throw notFound('Organisasi')
        throw forbidden('Hanya pengurus/anggota organisasi itu yang boleh melihat proker ini')
      }
    }
  }
  // Organisasi yang boleh dilihat mahasiswa/pengurus (tanpa filter org eksplisit).
  let orgScope: string[] | null = null
  if (
    organisasiId === null &&
    !(await isSuperAdmin(actor)) &&
    actor.activeRole !== 'dosen' &&
    actor.activeRole !== 'admin_jurusan'
  ) {
    const rows = await db`
      SELECT DISTINCT organisasi_id FROM (
        SELECT a.organisasi_id FROM anggota_organisasi a
        JOIN mahasiswa m ON m.id = a.mahasiswa_id
        WHERE m.user_id = ${actor.id} AND a.status_aktif
        UNION
        SELECT konteks_id AS organisasi_id FROM pengguna_peran
        WHERE user_id = ${actor.id} AND role = 'pengurus_ormawa'
          AND konteks_type = 'organisasi' AND aktif
      ) s WHERE organisasi_id IS NOT NULL
    `
    orgScope = rows.map((r) => r.organisasi_id as string)
    if (orgScope.length === 0) return { data: [] }
  }
  const rows = await db`
    SELECT p.id, p.organisasi_id, o.nama AS organisasi_nama, o.jenis AS organisasi_jenis,
           o.jurusan AS organisasi_jurusan, p.nama, p.deskripsi,
           p.tanggal_mulai::text, p.tanggal_selesai::text, p.status,
           p.penanggung_jawab_id, u.nama AS penanggung_jawab_nama,
           p.proposal_status, p.proposal_catatan, p.pembimbing_id,
           (SELECT COUNT(*)::int FROM tugas_proker t WHERE t.proker_id = p.id) AS total_tugas,
           (SELECT COUNT(*)::int FROM tugas_proker t WHERE t.proker_id = p.id AND t.status = 'selesai') AS tugas_selesai
    FROM proker p
    JOIN organisasi o ON o.id = p.organisasi_id
    LEFT JOIN mahasiswa m ON m.id = p.penanggung_jawab_id
    LEFT JOIN users u ON u.id = m.user_id
    WHERE p.deleted_at IS NULL
      AND (${organisasiId}::uuid IS NULL OR p.organisasi_id = ${organisasiId})
      AND (${orgScope}::uuid[] IS NULL OR p.organisasi_id = ANY(${orgScope}::uuid[]))
      AND (${status}::proker_status_enum IS NULL OR p.status = ${status})
      AND (${proposalStatus}::proposal_status_enum IS NULL OR p.proposal_status = ${proposalStatus})
    ORDER BY p.tanggal_mulai DESC, p.created_at DESC
    LIMIT ${limit} OFFSET ${offset}
  `
  return {
    data: rows.map((r) =>
      toProkerSummary({
        id: r.id as string,
        organisasi_id: r.organisasi_id as string,
        organisasi_nama: r.organisasi_nama as string,
        organisasi_jenis: r.organisasi_jenis as OrganisasiJenis,
        organisasi_jurusan: r.organisasi_jurusan as string | null,
        nama: r.nama as string,
        deskripsi: r.deskripsi as string | null,
        tanggal_mulai: r.tanggal_mulai as string,
        tanggal_selesai: r.tanggal_selesai as string,
        status: r.status as ProkerStatus,
        penanggung_jawab_id: r.penanggung_jawab_id as string,
        penanggung_jawab_nama: r.penanggung_jawab_nama as string | null,
        proposal_status: r.proposal_status as ProposalStatus,
        proposal_catatan: r.proposal_catatan as string | null,
        pembimbing_id: r.pembimbing_id as string | null,
        total_tugas: Number(r.total_tugas ?? 0),
        tugas_selesai: Number(r.tugas_selesai ?? 0),
      }),
    ),
  }
}

function mapTugasRow(r: Record<string, unknown>): TugasProker {
  return {
    id: r.id as string,
    proker_id: r.proker_id as string,
    judul: r.judul as string,
    penanggung_jawab_id: r.penanggung_jawab_id as string,
    penanggung_jawab_nama: (r.penanggung_jawab_nama as string | null) ?? null,
    deadline: r.deadline instanceof Date ? r.deadline.toISOString() : String(r.deadline),
    status: r.status as TugasProkerStatus,
    selesai_at:
      r.selesai_at instanceof Date ? r.selesai_at.toISOString() : (r.selesai_at as string | null) ?? null,
  }
}

function mapDokumentasiRow(r: Record<string, unknown>): Dokumentasi {
  return {
    id: r.id as string,
    proker_id: r.proker_id as string,
    judul: r.judul as string,
    berkas_url: r.berkas_url as string,
    jenis: r.jenis as DokumentasiJenis,
    ukuran_bytes: r.ukuran_bytes === null || r.ukuran_bytes === undefined ? null : Number(r.ukuran_bytes),
    mime_type: (r.mime_type as string | null) ?? null,
    diunggah_oleh: r.diunggah_oleh as string,
    created_at: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  }
}

/** D08 — Detail proker + tugas + dokumentasi + proposal_status (+ label K-07, + progres dihitung). */
export async function getProker(
  db: Db,
  actor: Actor,
  prokerId: string,
): Promise<{ data: ProkerDetail }> {
  requireUuidPath(prokerId, 'proker_id')
  const row = await getProkerRow(db, prokerId)
  await requireCanViewProker(db, actor, row)
  const tugasRows = await db`
    SELECT t.id, t.proker_id, t.judul, t.penanggung_jawab_id, u.nama AS penanggung_jawab_nama,
           t.deadline, t.status, t.selesai_at
    FROM tugas_proker t
    LEFT JOIN mahasiswa m ON m.id = t.penanggung_jawab_id
    LEFT JOIN users u ON u.id = m.user_id
    WHERE t.proker_id = ${prokerId}
    ORDER BY t.deadline ASC, t.created_at ASC
  `
  const dokRows = await db`
    SELECT id, proker_id, judul, berkas_url, jenis, ukuran_bytes, mime_type, diunggah_oleh, created_at
    FROM dokumentasi WHERE proker_id = ${prokerId} AND deleted_at IS NULL
    ORDER BY created_at DESC
  `
  return {
    data: {
      ...toProkerSummary(row),
      tugas: tugasRows.map((r) => mapTugasRow(r as Record<string, unknown>)),
      dokumentasi: dokRows.map((r) => mapDokumentasiRow(r as Record<string, unknown>)),
    },
  }
}

/** Daftar dokumentasi satu proker (bagian baca D14). Scope sama dengan getProker. */
export async function listDokumentasi(
  db: Db,
  actor: Actor,
  prokerId: string,
): Promise<{ data: Dokumentasi[] }> {
  requireUuidPath(prokerId, 'proker_id')
  const row = await getProkerRow(db, prokerId)
  await requireCanViewProker(db, actor, row)
  const rows = await db`
    SELECT id, proker_id, judul, berkas_url, jenis, ukuran_bytes, mime_type, diunggah_oleh, created_at
    FROM dokumentasi WHERE proker_id = ${prokerId} AND deleted_at IS NULL
    ORDER BY created_at DESC
  `
  return { data: rows.map((r) => mapDokumentasiRow(r as Record<string, unknown>)) }
}

/**
 * Baca dokumentasi satu organisasi (arsip semua proker organisasi itu).
 * Putaran perbaikan 2 (28 Nov 2026, temuan walkthrough #10): sebelumnya
 * dokumentasi hanya bisa dibaca lewat detail proker (D08) — tidak ada
 * endpoint daftar per organisasi, sehingga halaman detail organisasi tidak
 * bisa menampilkan tab Dokumentasi.
 * Scope SAMA dengan D06 (listProker dengan organisasiId): pengurus/anggota
 * org itu, dosen, admin jurusan, super_admin. IDOR: pengurus org LAIN ->
 * 404; yang lain (bukan pengurus/anggota) -> 403 dengan pesan yang jelas.
 */
async function requireCanViewDokumentasiOrganisasi(
  db: Db,
  actor: Actor,
  organisasiId: string,
): Promise<void> {
  if (await isSuperAdmin(actor)) return
  if (actor.activeRole === 'dosen' || actor.activeRole === 'admin_jurusan') return
  if (actor.activeRole === 'pengurus_ormawa' && (await isPengurusOfOrg(db, actor.id, organisasiId))) return
  if (await isActiveMemberOfOrg(db, actor.id, organisasiId)) return
  if (await isPengurusOfAnyOrg(db, actor.id)) throw notFound('Organisasi')
  throw forbidden(
    'Hanya pengurus/anggota organisasi itu, dosen, atau admin jurusan yang boleh melihat dokumentasi organisasi ini',
  )
}

export interface ListDokumentasiOrganisasiInput {
  limit?: number
  offset?: number
}

export async function listDokumentasiOrganisasi(
  db: Db,
  actor: Actor,
  organisasiId: string,
  input: ListDokumentasiOrganisasiInput = {},
): Promise<{ data: Dokumentasi[] }> {
  requireUuidPath(organisasiId, 'organisasi_id')
  await getOrganisasiRow(db, organisasiId)
  await requireCanViewDokumentasiOrganisasi(db, actor, organisasiId)
  const limit = clampLimit(input.limit)
  const offset = clampOffset(input.offset)
  const rows = await db`
    SELECT d.id, d.proker_id, d.judul, d.berkas_url, d.jenis, d.ukuran_bytes, d.mime_type, d.diunggah_oleh, d.created_at
    FROM dokumentasi d
    JOIN proker p ON p.id = d.proker_id
    WHERE p.organisasi_id = ${organisasiId} AND d.deleted_at IS NULL AND p.deleted_at IS NULL
    ORDER BY d.created_at DESC
    LIMIT ${limit} OFFSET ${offset}
  `
  return { data: rows.map((r) => mapDokumentasiRow(r as Record<string, unknown>)) }
}

/** TOTAL untuk meta paginasi dokumentasi organisasi (WHERE persis listDokumentasiOrganisasi). */
export async function countDokumentasiOrganisasi(
  db: Db,
  actor: Actor,
  organisasiId: string,
): Promise<number> {
  requireUuidPath(organisasiId, 'organisasi_id')
  await getOrganisasiRow(db, organisasiId)
  await requireCanViewDokumentasiOrganisasi(db, actor, organisasiId)
  const rows = (await db`
    SELECT COUNT(*)::int AS total
    FROM dokumentasi d
    JOIN proker p ON p.id = d.proker_id
    WHERE p.organisasi_id = ${organisasiId} AND d.deleted_at IS NULL AND p.deleted_at IS NULL
  `) as unknown as Array<{ total: number }>
  return rows[0]?.total ?? 0
}

// ---------------------------------------------------------------------------
// MUTASI PROKER — D07/D09 (UC-29)
// ---------------------------------------------------------------------------

export interface CreateProkerInput {
  organisasiId: string
  nama: string
  deskripsi?: string | null
  tanggalMulai: string
  tanggalSelesai: string
  penanggungJawabId: string
}

/**
 * D07 — Buat proker. Hanya pengurus organisasi itu. Disimpan dengan
 * status = 'rencana' + proposal_status = 'draft' (fondasi UC-29).
 * Penanggung jawab HARUS anggota aktif organisasi itu (dicek di service).
 * tanggal_selesai < tanggal_mulai -> 400 VALIDATION_ERROR.
 */
export async function createProker(
  db: Db,
  actor: Actor,
  input: CreateProkerInput,
): Promise<{ data: ProkerSummary }> {
  const organisasiId = requireUuid(input.organisasiId, 'organisasi_id')
  const nama = requireText(input.nama, 'nama', 300)
  const deskripsi = optionalText(input.deskripsi, 'deskripsi', 10000)
  const tanggalMulai = requireDateOnly(input.tanggalMulai, 'tanggal_mulai')
  const tanggalSelesai = requireDateOnly(input.tanggalSelesai, 'tanggal_selesai')
  if (tanggalSelesai < tanggalMulai) throw validation('tanggal_selesai harus >= tanggal_mulai')
  const penanggungJawabId = requireUuid(input.penanggungJawabId, 'penanggung_jawab_id')
  await getOrganisasiRow(db, organisasiId)
  await requirePengurusOfOrg(db, actor, organisasiId)
  try {
    return await db.begin(async (tx) => {
      const [mhs] = await tx`SELECT id FROM mahasiswa WHERE id = ${penanggungJawabId} AND status_aktif`
      if (!mhs) throw notFound('Mahasiswa penanggung jawab')
      await assertActiveMember(tx, organisasiId, penanggungJawabId)
      const [ins] = await tx`
        INSERT INTO proker (organisasi_id, nama, deskripsi, tanggal_mulai, tanggal_selesai,
                            status, penanggung_jawab_id, proposal_status, created_by)
        VALUES (${organisasiId}, ${nama}, ${deskripsi}, ${tanggalMulai}, ${tanggalSelesai},
                'rencana', ${penanggungJawabId}, 'draft', ${actor.id})
        RETURNING id
      `
      const prokerId = ins.id as string
      await auditInTx(tx, actor, 'organisasi.proker.buat', 'proker', prokerId, {
        organisasi_id: organisasiId,
        sesudah: { nama, status: 'rencana', proposal_status: 'draft', penanggung_jawab_id: penanggungJawabId },
      })
      const row = await getProkerRow(tx, prokerId)
      return { data: toProkerSummary(row) }
    })
  } catch (e) {
    throw mapOrgPgError(e)
  }
}

export interface UpdateProkerInput {
  nama?: string
  deskripsi?: string | null
  tanggalMulai?: string
  tanggalSelesai?: string
  status?: ProkerStatus
}

const PROKER_TRANSITIONS: Record<ProkerStatus, readonly ProkerStatus[]> = {
  rencana: ['berjalan', 'dibatalkan'],
  berjalan: ['selesai', 'dibatalkan'],
  selesai: [],
  dibatalkan: [],
}

/**
 * D09 — Ubah proker / ubah status. Hanya pengurus organisasi itu.
 * Transisi status (fondasi §1.3.6): rencana -> berjalan -> selesai;
 * rencana/berjalan -> dibatalkan; selesai/dibatalkan terminal. Pelanggaran
 * -> 422 INVALID_TRANSITION. Perubahan tanggal tetap harus memenuhi
 * tanggal_selesai >= tanggal_mulai.
 */
export async function updateProker(
  db: Db,
  actor: Actor,
  prokerId: string,
  input: UpdateProkerInput,
): Promise<{ data: ProkerSummary }> {
  requireUuidPath(prokerId, 'proker_id')
  const nama = input.nama !== undefined ? requireText(input.nama, 'nama', 300) : null
  const deskripsi =
    input.deskripsi !== undefined ? optionalText(input.deskripsi, 'deskripsi', 10000) : undefined
  const tanggalMulai = input.tanggalMulai !== undefined ? requireDateOnly(input.tanggalMulai, 'tanggal_mulai') : null
  const tanggalSelesai =
    input.tanggalSelesai !== undefined ? requireDateOnly(input.tanggalSelesai, 'tanggal_selesai') : null
  const status = input.status !== undefined ? input.status : null
  if (status !== null && !PROKER_STATUS.includes(status)) throw validation('status proker tidak valid')
  if (nama === null && deskripsi === undefined && tanggalMulai === null && tanggalSelesai === null && status === null) {
    throw validation('Tidak ada perubahan yang diminta')
  }
  try {
    return await db.begin(async (tx) => {
      const row = await getProkerRow(tx, prokerId)
      await requirePengurusOfOrg(tx, actor, row.organisasi_id)
      const mulaiBaru = tanggalMulai ?? row.tanggal_mulai
      const selesaiBaru = tanggalSelesai ?? row.tanggal_selesai
      if (selesaiBaru < mulaiBaru) throw validation('tanggal_selesai harus >= tanggal_mulai')
      if (status !== null && status !== row.status) {
        if (!PROKER_TRANSITIONS[row.status].includes(status)) {
          throw invalidTransition(
            `Status proker tidak bisa berubah dari '${row.status}' ke '${status}'`,
          )
        }
      }
      const statusBaru = status ?? row.status
      const [upd] = await tx`
        UPDATE proker
        SET nama = ${nama ?? row.nama},
            deskripsi = ${deskripsi === undefined ? row.deskripsi : deskripsi},
            tanggal_mulai = ${mulaiBaru}, tanggal_selesai = ${selesaiBaru},
            status = ${statusBaru}, updated_at = now()
        WHERE id = ${prokerId}
        RETURNING id
      `
      void upd
      await auditInTx(tx, actor, 'organisasi.proker.ubah', 'proker', prokerId, {
        organisasi_id: row.organisasi_id,
        sebelum: {
          nama: row.nama,
          deskripsi: row.deskripsi,
          tanggal_mulai: row.tanggal_mulai,
          tanggal_selesai: row.tanggal_selesai,
          status: row.status,
        },
        sesudah: {
          nama: nama ?? row.nama,
          deskripsi: deskripsi === undefined ? row.deskripsi : deskripsi,
          tanggal_mulai: mulaiBaru,
          tanggal_selesai: selesaiBaru,
          status: statusBaru,
        },
      })
      const fresh = await getProkerRow(tx, prokerId)
      return { data: toProkerSummary(fresh) }
    })
  } catch (e) {
    throw mapOrgPgError(e)
  }
}

/**
 * Hapus fisik proker — HANYA bila status = 'rencana' DAN proposal_status =
 * 'draft' (fondasi §1.3.7 butir 2), hanya pengurus organisasi itu / super_admin.
 * Tugas + dokumentasi ikut terhapus via ON DELETE CASCADE. Audit ditulis
 * dalam transaksi yang sama sebelum commit (audit_log tanpa FK ke proker,
 * jadi entitas_id tetap valid setelah baris proker hilang).
 */
export async function deleteProkerDraft(
  db: Db,
  actor: Actor,
  prokerId: string,
): Promise<{ data: { id: string; deleted: true } }> {
  requireUuidPath(prokerId, 'proker_id')
  try {
    return await db.begin(async (tx) => {
      const row = await getProkerRow(tx, prokerId)
      await requirePengurusOfOrg(tx, actor, row.organisasi_id)
      if (row.status !== 'rencana' || row.proposal_status !== 'draft') {
        throw invalidTransition(
          'Hanya proker draft (status rencana + proposal draft) yang boleh dihapus fisik',
        )
      }
      await tx`DELETE FROM proker WHERE id = ${prokerId}`
      await auditInTx(tx, actor, 'organisasi.proker.hapus_draft', 'proker', prokerId, {
        organisasi_id: row.organisasi_id,
        sebelum: { nama: row.nama, status: row.status, proposal_status: row.proposal_status },
      })
      return { data: { id: prokerId, deleted: true as const } }
    })
  } catch (e) {
    throw mapOrgPgError(e)
  }
}

// ---------------------------------------------------------------------------
// TUGAS PROKER — D10/D11 (UC-30/UC-31)
// ---------------------------------------------------------------------------

export interface CreateTugasProkerInput {
  judul: string
  penanggungJawabId: string
  deadline: string | Date
}

/**
 * D10 — Pecah proker jadi tugas. Hanya pengurus organisasi itu. Penanggung
 * jawab HARUS anggota aktif organisasi itu. Notifikasi in-app ke PJ ditulis
 * dalam transaksi yang sama (fondasi §1.3.7 butir 5).
 */
export async function createTugasProker(
  db: Db,
  actor: Actor,
  prokerId: string,
  input: CreateTugasProkerInput,
): Promise<{ data: TugasProker }> {
  requireUuidPath(prokerId, 'proker_id')
  const judul = requireText(input.judul, 'judul', 300)
  const penanggungJawabId = requireUuid(input.penanggungJawabId, 'penanggung_jawab_id')
  const deadline = requireDateTime(input.deadline, 'deadline')
  try {
    return await db.begin(async (tx) => {
      const proker = await getProkerRow(tx, prokerId)
      await requirePengurusOfOrg(tx, actor, proker.organisasi_id)
      if (proker.status === 'selesai' || proker.status === 'dibatalkan') {
        throw invalidTransition(`Tidak bisa menambah tugas ke proker yang sudah '${proker.status}'`)
      }
      await assertActiveMember(tx, proker.organisasi_id, penanggungJawabId)
      const [ins] = await tx`
        INSERT INTO tugas_proker (proker_id, judul, penanggung_jawab_id, deadline, status)
        VALUES (${prokerId}, ${judul}, ${penanggungJawabId}, ${deadline.toISOString()}, 'belum')
        RETURNING id, proker_id, judul, penanggung_jawab_id, deadline, status, selesai_at
      `
      const [pj] = await tx`
        SELECT u.id AS user_id FROM mahasiswa m JOIN users u ON u.id = m.user_id
        WHERE m.id = ${penanggungJawabId}
      `
      if (pj) {
        await notifyInTx(
          tx,
          pj.user_id as string,
          `Tugas baru: ${judul}`,
          `Anda ditugasi pada proker "${proker.nama}" (${proker.organisasi_nama}). Tenggat: ${deadline.toISOString().slice(0, 10)}.`,
          prokerId,
        )
      }
      await auditInTx(tx, actor, 'organisasi.tugas.buat', 'tugas_proker', ins.id as string, {
        organisasi_id: proker.organisasi_id,
        proker_id: prokerId,
        sesudah: { judul, penanggung_jawab_id: penanggungJawabId, deadline: deadline.toISOString() },
      })
      const [row] = await tx`
        SELECT t.id, t.proker_id, t.judul, t.penanggung_jawab_id, u.nama AS penanggung_jawab_nama,
               t.deadline, t.status, t.selesai_at
        FROM tugas_proker t
        LEFT JOIN mahasiswa m ON m.id = t.penanggung_jawab_id
        LEFT JOIN users u ON u.id = m.user_id
        WHERE t.id = ${ins.id as string}
      `
      return { data: mapTugasRow(row as Record<string, unknown>) }
    })
  } catch (e) {
    throw mapOrgPgError(e)
  }
}

const TUGAS_TRANSITIONS: Record<TugasProkerStatus, readonly TugasProkerStatus[]> = {
  belum: ['berjalan'],
  berjalan: ['selesai'],
  selesai: [],
}

/**
 * D11 — Penanggung jawab ubah status tugas (bertahap: belum -> berjalan ->
 * selesai; selesai terminal — fondasi §1.3.6). HANYA PJ tugas itu (atau
 * super_admin sebagai override darurat). Bukan pengurus lain, bukan anggota
 * lain — UC-31: "Anggota mencoba mengubah tugas orang lain -> ditolak".
 * Saat menjadi 'selesai', selesai_at diisi dan pengurus organisasi
 * diberitahu (dalam transaksi yang sama).
 */
export async function updateTugasProkerStatus(
  db: Db,
  actor: Actor,
  tugasId: string,
  input: { status: TugasProkerStatus },
): Promise<{ data: TugasProker }> {
  requireUuidPath(tugasId, 'tugas_id')
  const status = input.status
  if (!['belum', 'berjalan', 'selesai'].includes(status)) throw validation('status tugas tidak valid')
  try {
    return await db.begin(async (tx) => {
      const [t] = await tx`
        SELECT t.id, t.proker_id, t.judul, t.penanggung_jawab_id, t.status, p.organisasi_id
        FROM tugas_proker t JOIN proker p ON p.id = t.proker_id
        WHERE t.id = ${tugasId} AND p.deleted_at IS NULL
      `
      if (!t) throw notFound('Tugas proker')
      if (!(await isSuperAdmin(actor))) {
        // IDOR (D11): pengurus org LAIN -> 404 (keberadaan tugas disembunyikan);
        // pengurus org yang sama tapi bukan PJ -> 403 (dicek di bawah).
        if (
          actor.activeRole === 'pengurus_ormawa' &&
          !(await isPengurusOfOrg(tx, actor.id, t.organisasi_id as string))
        ) {
          throw notFound('Tugas proker')
        }
        const actorMhsId = await resolveMahasiswaId(tx, actor.id)
        if (actorMhsId === null || actorMhsId !== (t.penanggung_jawab_id as string)) {
          throw forbidden('Hanya penanggung jawab tugas ini yang boleh mengubah statusnya')
        }
      }
      const statusLama = t.status as TugasProkerStatus
      if (status !== statusLama && !TUGAS_TRANSITIONS[statusLama].includes(status)) {
        throw invalidTransition(`Status tugas tidak bisa berubah dari '${statusLama}' ke '${status}'`)
      }
      const selesaiAt = status === 'selesai' ? new Date() : null
      await tx`
        UPDATE tugas_proker
        SET status = ${status},
            selesai_at = ${status === 'selesai' ? selesaiAt?.toISOString() ?? null : null},
            updated_at = now()
        WHERE id = ${tugasId}
      `
      if (status === 'selesai' && statusLama !== 'selesai') {
        const pengurusIds = await listPengurusUserIds(tx, t.organisasi_id as string)
        for (const uid of pengurusIds) {
          await notifyInTx(
            tx,
            uid,
            `Tugas selesai: ${t.judul as string}`,
            `Tugas "${t.judul as string}" pada proker telah ditandai selesai.`,
            t.proker_id as string,
          )
        }
      }
      await auditInTx(tx, actor, 'organisasi.tugas.status', 'tugas_proker', tugasId, {
        organisasi_id: t.organisasi_id as string,
        proker_id: t.proker_id as string,
        sebelum: { status: statusLama },
        sesudah: { status },
      })
      const [row] = await tx`
        SELECT t.id, t.proker_id, t.judul, t.penanggung_jawab_id, u.nama AS penanggung_jawab_nama,
               t.deadline, t.status, t.selesai_at
        FROM tugas_proker t
        LEFT JOIN mahasiswa m ON m.id = t.penanggung_jawab_id
        LEFT JOIN users u ON u.id = m.user_id
        WHERE t.id = ${tugasId}
      `
      return { data: mapTugasRow(row as Record<string, unknown>) }
    })
  } catch (e) {
    throw mapOrgPgError(e)
  }
}

// ---------------------------------------------------------------------------
// PROPOSAL — D12/D13 (UC-32) + ajukan-ulang dari ditolak
// ---------------------------------------------------------------------------

export interface SubmitProposalInput {
  pembimbingId: string
}

/**
 * D12 — Ajukan proposal: draft -> menunggu_pembimbing. Hanya pengurus
 * organisasi itu. pembimbing_id WAJIB diisi saat pengajuan (CHECK DDL:
 * proposal_status <> 'draft' mensyaratkan pembimbing_id NOT NULL).
 * Notifikasi ke pembimbing dalam transaksi yang sama.
 */
export async function submitProposal(
  db: Db,
  actor: Actor,
  prokerId: string,
  input: SubmitProposalInput,
): Promise<{ data: ProkerSummary }> {
  requireUuidPath(prokerId, 'proker_id')
  const pembimbingId = requireUuid(input.pembimbingId, 'pembimbing_id')
  try {
    return await db.begin(async (tx) => {
      const proker = await getProkerRow(tx, prokerId)
      await requirePengurusOfOrg(tx, actor, proker.organisasi_id)
      if (proker.proposal_status !== 'draft') {
        throw invalidTransition(
          `Proposal hanya bisa diajukan dari 'draft' (saat ini '${proker.proposal_status}')`,
        )
      }
      const [dosen] = await tx`SELECT id, user_id FROM dosen WHERE id = ${pembimbingId}`
      if (!dosen) throw notFound('Dosen pembimbing')
      await tx`
        UPDATE proker
        SET proposal_status = 'menunggu_pembimbing', pembimbing_id = ${pembimbingId},
            proposal_catatan = NULL, updated_at = now()
        WHERE id = ${prokerId}
      `
      await notifyInTx(
        tx,
        dosen.user_id as string,
        `Proposal menunggu persetujuan: ${proker.nama}`,
        `Proker "${proker.nama}" (${proker.organisasi_nama}) diajukan dan menunggu keputusan Anda sebagai pembimbing.`,
        prokerId,
      )
      await auditInTx(tx, actor, 'organisasi.proposal.ajukan', 'proker', prokerId, {
        organisasi_id: proker.organisasi_id,
        sebelum: { proposal_status: 'draft' },
        sesudah: { proposal_status: 'menunggu_pembimbing', pembimbing_id: pembimbingId },
      })
      const fresh = await getProkerRow(tx, prokerId)
      return { data: toProkerSummary(fresh) }
    })
  } catch (e) {
    throw mapOrgPgError(e)
  }
}

export interface DecideProposalInput {
  keputusan: 'setuju' | 'tolak'
  catatan?: string | null
}

/**
 * D13 — Keputusan proposal. HANYA penanggung tahap itu yang boleh memutuskan:
 *  - tahap 'menunggu_pembimbing': aktor harus dosen yang id-nya =
 *    proker.pembimbing_id (bukan sembarang dosen). Setuju -> 'menunggu_jurusan';
 *    tolak -> 'ditolak' (+ catatan wajib).
 *  - tahap 'menunggu_jurusan': aktor harus activeRole 'admin_jurusan'
 *    (super_admin diizinkan sebagai override). Setuju -> 'disetujui';
 *    tolak -> 'ditolak' (+ catatan wajib).
 *    K-07: pada ormawa tingkat politeknik tahap ini BERLABEL "menunggu Wakil
 *    Direktur III" — tetapi penandanya tetap 'menunggu_jurusan', penandatangan
 *    di MVP tetap peran admin_jurusan, TANPA enum/peran baru.
 *  - tahap lain (draft/disetujui/ditolak) -> 422 INVALID_TRANSITION.
 *    TIDAK ADA jalan pintas draft -> disetujui (fondasi §1.3.6, panduan §3.6).
 *  Tolak -> kembali ke pengaju dengan catatan (proposal_catatan terisi;
 *  CHECK DDL: 'ditolak' mensyaratkan catatan NOT NULL). Pengaju dapat
 *  mengembalikan ke 'draft' via resetProposalToDraft() lalu mengajukan ulang
 *  dari awal — tidak ada lompatan 'ditolak' -> 'menunggu_*' (UC-32).
 */
export async function decideProposal(
  db: Db,
  actor: Actor,
  prokerId: string,
  input: DecideProposalInput,
): Promise<{ data: ProkerSummary }> {
  requireUuidPath(prokerId, 'proker_id')
  if (input.keputusan !== 'setuju' && input.keputusan !== 'tolak') {
    throw validation("keputusan harus 'setuju' atau 'tolak'")
  }
  const catatan = input.catatan?.trim() ? input.catatan.trim() : null
  if (input.keputusan === 'tolak' && !catatan) {
    throw validation('Penolakan wajib disertai catatan (alasan) untuk pengaju')
  }
  if (catatan !== null && catatan.length > 10000) throw validation('catatan maksimal 10000 karakter')
  try {
    return await db.begin(async (tx) => {
      const proker = await getProkerRow(tx, prokerId)
      const tahap = proposalTahapLabel(proker.proposal_status, proker.organisasi_jurusan)
      let statusBaru: ProposalStatus
      let tahapLabel: string
      if (proker.proposal_status === 'menunggu_pembimbing') {
        // LOMPAT TAHAP (D13): Admin Jurusan memutuskan selagi tahap masih
        // menunggu pembimbing = melewatkan satu tahap -> 422 INVALID_TRANSITION
        // (bukan 403). Sebaliknya, pembimbing yang memutuskan di tahap jurusan
        // justru 403 (penanggung tahap lain — lihat cabang di bawah).
        if (actor.activeRole === 'admin_jurusan' && !(await isSuperAdmin(actor))) {
          throw invalidTransition(
            'Proposal masih menunggu pembimbing — Admin Jurusan belum bisa memutuskan tahap ini',
          )
        }
        if (actor.activeRole !== 'dosen' && !(await isSuperAdmin(actor))) {
          throw forbidden('Hanya dosen pembimbing proker ini yang boleh memutuskan tahap ini')
        }
        if (!(await isSuperAdmin(actor))) {
          const dosenId = await resolveDosenId(tx, actor.id)
          if (dosenId === null || dosenId !== proker.pembimbing_id) {
            throw forbidden('Hanya pembimbing yang ditunjuk pada proker ini yang boleh memutuskan tahap ini')
          }
        }
        statusBaru = input.keputusan === 'setuju' ? 'menunggu_jurusan' : 'ditolak'
        tahapLabel = tahap.label
      } else if (proker.proposal_status === 'menunggu_jurusan') {
        if (actor.activeRole !== 'admin_jurusan' && !(await isSuperAdmin(actor))) {
          throw forbidden(
            'Hanya Admin Jurusan yang boleh memutuskan tahap ini' +
              (tahap.penanggung_tahap === 'wadirt_iii'
                ? ' (tahap ini adalah "menunggu Wakil Direktur III" untuk ormawa tingkat politeknik)'
                : ''),
          )
        }
        statusBaru = input.keputusan === 'setuju' ? 'disetujui' : 'ditolak'
        tahapLabel = tahap.label
      } else {
        throw invalidTransition(
          `Proposal dengan status '${proker.proposal_status}' tidak bisa diputuskan pada tahap ini`,
        )
      }
      await tx`
        UPDATE proker
        SET proposal_status = ${statusBaru}, proposal_catatan = ${catatan}, updated_at = now()
        WHERE id = ${prokerId}
      `
      // Beritahu pengurus organisasi (dan pembimbing bila keputusan final).
      const pengurusIds = await listPengurusUserIds(tx, proker.organisasi_id)
      const hasil =
        statusBaru === 'disetujui'
          ? 'disetujui'
          : statusBaru === 'ditolak'
            ? `ditolak${catatan ? `: ${catatan}` : ''}`
            : `lanjut ke tahap berikutnya (${proposalTahapLabel(statusBaru, proker.organisasi_jurusan).label})`
      for (const uid of pengurusIds) {
        await notifyInTx(
          tx,
          uid,
          `Proposal ${proker.nama}: ${statusBaru}`,
          `Proposal proker "${proker.nama}" ${hasil}. Tahap sebelumnya: ${tahapLabel}.`,
          prokerId,
        )
      }
      if ((statusBaru === 'disetujui' || statusBaru === 'ditolak') && proker.pembimbing_id) {
        const [dosen] = await tx`SELECT user_id FROM dosen WHERE id = ${proker.pembimbing_id}`
        if (dosen) {
          await notifyInTx(
            tx,
            dosen.user_id as string,
            `Proposal ${proker.nama}: ${statusBaru}`,
            `Proposal proker "${proker.nama}" ${hasil}.`,
            prokerId,
          )
        }
      }
      await auditInTx(tx, actor, 'organisasi.proposal.keputusan', 'proker', prokerId, {
        organisasi_id: proker.organisasi_id,
        tahap: tahapLabel,
        keputusan: input.keputusan,
        catatan,
        sebelum: { proposal_status: proker.proposal_status },
        sesudah: { proposal_status: statusBaru },
      })
      const fresh = await getProkerRow(tx, prokerId)
      return { data: toProkerSummary(fresh) }
    })
  } catch (e) {
    throw mapOrgPgError(e)
  }
}

/**
 * Ajukan-ulang dari 'ditolak' (UC-32 alternatif): pengurus mengembalikan
 * proposal ke 'draft' (catatan penolakan dihapus dari kolom — jejaknya tetap
 * ada di audit_log), lalu mengajukan ulang via submitProposal() dari awal.
 * TIDAK ada transisi 'ditolak' -> 'menunggu_*' langsung.
 */
export async function resetProposalToDraft(
  db: Db,
  actor: Actor,
  prokerId: string,
): Promise<{ data: ProkerSummary }> {
  requireUuidPath(prokerId, 'proker_id')
  try {
    return await db.begin(async (tx) => {
      const proker = await getProkerRow(tx, prokerId)
      await requirePengurusOfOrg(tx, actor, proker.organisasi_id)
      if (proker.proposal_status !== 'ditolak') {
        throw invalidTransition(
          `Hanya proposal 'ditolak' yang bisa dikembalikan ke 'draft' (saat ini '${proker.proposal_status}')`,
        )
      }
      await tx`
        UPDATE proker
        SET proposal_status = 'draft', proposal_catatan = NULL, updated_at = now()
        WHERE id = ${prokerId}
      `
      await auditInTx(tx, actor, 'organisasi.proposal.ke_draft', 'proker', prokerId, {
        organisasi_id: proker.organisasi_id,
        sebelum: { proposal_status: 'ditolak', proposal_catatan: proker.proposal_catatan },
        sesudah: { proposal_status: 'draft' },
      })
      const fresh = await getProkerRow(tx, prokerId)
      return { data: toProkerSummary(fresh) }
    })
  } catch (e) {
    throw mapOrgPgError(e)
  }
}

// ---------------------------------------------------------------------------
// DOKUMENTASI — D14 (UC-33, P2 — opsi potong: tautan teks, bukan upload)
// ---------------------------------------------------------------------------

export interface CreateDokumentasiInput {
  judul: string
  berkasUrl: string
  jenis: DokumentasiJenis
  ukuranBytes?: number | null
  mimeType?: string | null
}

/**
 * D14 — Catat arsip dokumentasi/LPJ proker. Hanya pengurus organisasi itu.
 * Proker harus 'berjalan' atau 'selesai' (UC-33). `berkas_url` adalah tautan
 * teks (opsi potong panduan §3.6: dokumentasi dicatat sebagai tautan, bukan
 * upload file) — bila route memakai upload, berkas lewat backend proxy
 * core/upload.ts dan URL hasilnya yang disimpan di sini. Berkas LPJ adalah
 * file privat: route TIDAK boleh mengembalikan URL publik mentah — streaming
 * lewat backend (panduan §3.6). Service ini hanya menyimpan + memeriksa scope.
 */
export async function createDokumentasi(
  db: Db,
  actor: Actor,
  prokerId: string,
  input: CreateDokumentasiInput,
): Promise<{ data: Dokumentasi }> {
  requireUuidPath(prokerId, 'proker_id')
  const judul = requireText(input.judul, 'judul', 300)
  const berkasUrl = requireText(input.berkasUrl, 'berkas_url', 500)
  if (!['foto', 'dokumen', 'lainnya'].includes(input.jenis)) throw validation('jenis dokumentasi tidak valid')
  if (input.ukuranBytes !== undefined && input.ukuranBytes !== null) {
    if (!Number.isInteger(input.ukuranBytes) || input.ukuranBytes <= 0) {
      throw validation('ukuran_bytes harus bilangan bulat positif')
    }
  }
  const mimeType = optionalText(input.mimeType, 'mime_type', 100)
  try {
    return await db.begin(async (tx) => {
      const proker = await getProkerRow(tx, prokerId)
      await requirePengurusOfOrg(tx, actor, proker.organisasi_id)
      if (proker.status !== 'berjalan' && proker.status !== 'selesai') {
        throw invalidTransition(
          `Dokumentasi hanya bisa diunggah untuk proker 'berjalan' atau 'selesai' (saat ini '${proker.status}')`,
        )
      }
      const [ins] = await tx`
        INSERT INTO dokumentasi (proker_id, judul, berkas_url, jenis, ukuran_bytes, mime_type, diunggah_oleh)
        VALUES (${prokerId}, ${judul}, ${berkasUrl}, ${input.jenis},
                ${input.ukuranBytes ?? null}, ${mimeType}, ${actor.id})
        RETURNING id, proker_id, judul, berkas_url, jenis, ukuran_bytes, mime_type, diunggah_oleh, created_at
      `
      await auditInTx(tx, actor, 'organisasi.dokumentasi.unggah', 'dokumentasi', ins.id as string, {
        organisasi_id: proker.organisasi_id,
        proker_id: prokerId,
        sesudah: { judul, jenis: input.jenis },
      })
      return { data: mapDokumentasiRow(ins as Record<string, unknown>) }
    })
  } catch (e) {
    throw mapOrgPgError(e)
  }
}
