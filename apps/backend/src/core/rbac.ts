// SuperPNJ — core/rbac.ts — RBAC macro + scope + default-deny (B-02, B-03, P0-02).
// Sumber kanonik: panduan-implementasi-teknis.md §2d + §2l D-1, security.md §2b
// (B-02/B-03/B-04), stakeholder-mapping.md §3 (matriks RBAC 14 objek × 7 peran).
//
// EVIDENSI SPIKE (Elysia 2.0.0-rc.4, diuji 25 Nov 2026, bun — BUKAN dari blog):
//  1. Macro `can` BERFUNGSI — baik di instance yang sama maupun lewat
//     `.use(plugin)` (probe: mahasiswa -> 200, dosen -> 403). Macro adalah
//     pola UTAMA. Fallback `requirePerm()` (factory beforeHandle) juga
//     terverifikasi lewat pola route (path, hook, handler).
//  2. Hook prefix `on*` benar (D-1): `derive`, `onBeforeHandle`, `onError`.
//  3. PENYIMPANGAN DARI PANDUAN §2d — `guard({ schema: 'standalone' })`
//     DITOLAK rc.4 saat runtime:
//       "[Elysia] Invalid guard schema \"standalone\", expected 'merge' or
//        'override' (1.x 'standalone' is 'merge')"
//     Panduan §2d butir 2 menulis `schema: 'standalone'` eksplisit — itu
//     SALAH untuk rc.4. Guard per modul HARUS memakai `schema: 'merge'`
//     (atau 'override' bila memang mau menimpa). Aturan panduan "hasil spike
//     test yang menang" berlaku di sini. JANGAN pakai 'standalone'.
//  4. `derive` yang me-return `status(401, ...)` (pola auth.ts) TERBUKTI
//     short-circuit: request tanpa token -> 401 sebelum handler.
//  5. Urutan registrasi (Gemini, §2d): hook global HARUS didaftarkan SEBELUM
//     `.use(childModule)` — atau pakai scope `{ as: 'global' }`.
//
// IDOR (B-02/B-03/B-04) — BACA INI SEBELUM MENULIS ROUTE:
//  `can` HANYA memeriksa TIPE peran aktif — ia TIDAK tahu apakah baris data
//  itu milik pemanggil. Kepemilikan dicek di QUERY lewat `scopeWhere()` +
//  `requireOwnedOr404()`:
//    - List: tambahkan filter dari `scopeWhere(roleAktif, user, resource)`
//      ke setiap query (mahasiswa hanya baris miliknya/kelasnya, pengelola
//      hanya fasilitasnya, admin hanya jurusannya).
//    - Detail: ambil objek dulu (dengan filter scope), lalu
//      `requireOwnedOr404(row, filter)` — objek orang lain -> 404, BUKAN 403
//      (B-04: 403 membocorkan bahwa objek itu ada).
//  JANGAN PERNAH: proses dulu lalu periksa; atau percaya `role_aktif` dari
//  body/header (B-05 — hanya `active_role` di tabel `sessions` yang dipercaya).
//
// CATATAN DUPLIKASI (untuk koordinator): `core/auth.ts` sudah mengekspor
// `PERMS` (hanya 5 izin) + plugin `rbac` (macro `can` minimal). File ini
// adalah peta LENGKAP dari matriks §3 dan menjadi sumber kebenaran RBAC.
// Konsolidasi (hapus PERMS/rbac dari auth.ts, import dari sini) HARUS
// dilakukan pemilik auth.ts — file ini TIDAK boleh mengimpor `rbac` dari
// auth.ts (dependensi sirkular) dan pekerja ini dilarang menyentuh auth.ts.

import { Elysia } from 'elysia'
import { auth, type Role } from './auth'
import { forbidden, notFound } from '../errors'
import { forbiddenResponse } from '../lib/error-responses'

// ---------------------------------------------------------------------------
// Peran (7 peran — sama dengan `Role` di core/auth.ts + CHECK sessions)
// ---------------------------------------------------------------------------

export const ROLES = [
  'mahasiswa',
  'dosen',
  'admin_jurusan',
  'pengelola_fasilitas',
  'pengurus_ormawa',
  'panitia_event',
  'super_admin',
] as const satisfies readonly Role[]

export type { Role }

// ---------------------------------------------------------------------------
// PERMS — permission -> peran yang boleh (matriks stakeholder-mapping §3).
// Aturan emas §3: (1) tidak ada peran mengubah data di luar lingkupnya;
// (2) approve/tolak/ubah status selalu menulis audit_log; (3) bila ragu,
// jawabannya TIDAK BOLEH. `*` di matriks = super_admin (kelola penuh).
// Tambah izin baru = tambah baris di sini + di matriks §3.
// ---------------------------------------------------------------------------

const ALL: readonly Role[] = ROLES

export const PERMS = {
  // Dashboard Hari Ini — R untuk semua peran (lingkup dibatasi scopeWhere)
  'dashboard.read': ALL,

  // Jadwal kuliah — R semua; U hanya dosen (kelasnya) + admin + super
  'schedule.read': ALL,
  'schedule.write': ['dosen', 'admin_jurusan', 'super_admin'],

  // Tugas — R kelasnya + tandai selesai (mahasiswa); C/U dosen
  'task.read': ['mahasiswa', 'dosen', 'admin_jurusan', 'super_admin'],
  'task.write': ['dosen', 'super_admin'],
  'task.complete': ['mahasiswa', 'super_admin'],

  // Pengumuman — R semua (sasarannya); C semua kecuali mahasiswa
  'announcement.read': ALL,
  'announcement.write': ['dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'super_admin'],

  // Fasilitas (katalog) — R semua; C/U pengelola + super
  'facility.read': ALL,
  'facility.write': ['pengelola_fasilitas', 'super_admin'],

  // Peminjaman — C/R miliknya (mahasiswa); R semua peran; A pengelola + super
  'reservation.read': ALL,
  'reservation.create': ['mahasiswa', 'super_admin'],
  'reservation.decide': ['pengelola_fasilitas', 'super_admin'],

  // Laporan — C/R miliknya (mahasiswa); R kecuali panitia; triage admin + pengelola
  'complaint.read': ['mahasiswa', 'dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'super_admin'],
  'complaint.create': ['mahasiswa', 'super_admin'],
  'complaint.triage': ['admin_jurusan', 'pengelola_fasilitas', 'super_admin'],

  // Organisasi / anggota — R kecuali pengelola; C/U pengurus (orgnya)
  'organization.read': ['mahasiswa', 'dosen', 'admin_jurusan', 'pengurus_ormawa', 'panitia_event', 'super_admin'],
  'organization.write': ['pengurus_ormawa', 'super_admin'],

  // Proker / tugas proker — R kecuali pengelola + panitia; C/U pengurus
  'proker.read': ['mahasiswa', 'dosen', 'admin_jurusan', 'pengurus_ormawa', 'super_admin'],
  'proker.write': ['pengurus_ormawa', 'super_admin'],
  'proker.task.update': ['mahasiswa', 'pengurus_ormawa', 'super_admin'],

  // Proposal kegiatan — R kecuali pengelola + panitia; C pengurus; A dosen + admin
  'proposal.read': ['mahasiswa', 'dosen', 'admin_jurusan', 'pengurus_ormawa', 'super_admin'],
  'proposal.create': ['pengurus_ormawa', 'super_admin'],
  'proposal.approve': ['dosen', 'admin_jurusan', 'super_admin'],

  // Event — R + daftar (mahasiswa); C/U panitia (eventnya)
  'event.read': ALL,
  'event.write': ['panitia_event', 'super_admin'],
  'event.register': ['mahasiswa', 'super_admin'],

  // Presensi / sertifikat — R miliknya (mahasiswa); C/U panitia; R admin
  'attendance.read': ['mahasiswa', 'admin_jurusan', 'panitia_event', 'super_admin'],
  'attendance.mark': ['panitia_event', 'super_admin'],
  'certificate.read': ['mahasiswa', 'admin_jurusan', 'panitia_event', 'super_admin'],
  'certificate.issue': ['panitia_event', 'super_admin'],

  // Notifikasi — R miliknya, semua peran
  'notification.read': ALL,

  // Audit log — R admin (jurusan) + pengelola (fasilitasnya) + super
  'audit.read': ['admin_jurusan', 'pengelola_fasilitas', 'super_admin'],

  // Admin — metrik in-memory (observabilitas); seed-reset TIDAK di sini
  // (seed-reset memakai X-Api-Key custom, BUKAN peran — lihat core/seed.ts)
  'admin.metrics': ['super_admin'],

  // Alias kompatibilitas dengan PERMS minimal di core/auth.ts (5 izin) —
  // nama lama tetap jalan, arti sama dengan padanan matriksnya.
  'room.book': ['mahasiswa', 'super_admin'], // = reservation.create
  'room.approve': ['pengelola_fasilitas', 'super_admin'], // = reservation.decide
} as const satisfies Record<string, readonly Role[]>

export type Perm = keyof typeof PERMS

/** Peran aktif boleh memakai izin ini? (murni fungsi — dipakai macro + test). */
export function hasPerm(role: Role | undefined, perm: Perm): boolean {
  if (!role) return false
  return (PERMS[perm] as readonly Role[]).includes(role)
}

// ---------------------------------------------------------------------------
// Guard: macro `can` (UTAMA) + factory `requirePerm` (FALLBACK).
// Keduanya menandai fungsi guard-nya dengan properti `__rbacGuard` supaya
// `auditRoutes()` bisa membuktikan sebuah route TERGUARD dari `app.routes`
// (default-deny). Guard gaya `.guard()` HARUS memakai `markGuard()` juga.
// ---------------------------------------------------------------------------

/** Nama properti penanda pada fungsi guard (dibaca `auditRoutes`). */
export const RBAC_GUARD_MARKER = '__rbacGuard'

export function markGuard<T extends (...args: never[]) => unknown>(fn: T, perm: Perm): T {
  ;(fn as unknown as Record<string, string>)[RBAC_GUARD_MARKER] = perm
  return fn
}

type GuardCtx = {
  activeRole: Role
  status: (code: number, body: unknown) => unknown
  request: Request
}

/**
 * Factory beforeHandle — FALLBACK bila macro `can` bermasalah di rc.x.
 * Dipakai sebagai hook route: `.get(path, requirePerm('room.book'), handler)`
 * atau di dalam `.guard({ schema: 'merge' }, ...)`.
 * JANGAN pakai `schema: 'standalone'` di guard — ditolak rc.4 (lihat header).
 */
export function requirePerm(perm: Perm): {
  beforeHandle: (ctx: GuardCtx) => unknown
} {
  const guard = ({ activeRole, status, request }: GuardCtx) => {
    if (!hasPerm(activeRole, perm)) {
      return status(403, forbiddenResponse(request, `Tidak punya izin: ${perm}`))
    }
  }
  return { beforeHandle: markGuard(guard, perm) }
}

/** Plugin RBAC macro-only (TANPA auth) — untuk modul yang sudah `.use(auth)`. */
export const rbacGuard = new Elysia({ name: 'rbac-guard' })
  .macro({
    can: (perm: Perm) => requirePerm(perm),
  })
  .as('plugin')

/**
 * Plugin RBAC lengkap: auth (derive user + activeRole dari cookie
 * `__Host-sid`, core/auth.ts) + macro `can`.
 * Pemakaian di modul (PENTING — urutan registrasi, panduan §2d):
 *   export const facilityModule = new Elysia({ name: 'facility' })
 *     .use(rbac) // SEBELUM route yang memakai `can`
 *     .get('/peminjaman', { can: 'reservation.read' }, handler)
 *   dan di app.ts: `.use(coreDenganAuth)` SEBELUM `.use(childModule)`.
 */
export const rbac = new Elysia({ name: 'rbac' })
  .use(auth)
  .use(rbacGuard)
  .as('plugin')

// ---------------------------------------------------------------------------
// scopeWhere — kondisi WHERE tambahan per peran (B-03).
// Mengembalikan deskriptor (BUKAN string SQL) supaya bisa dipakai Drizzle
// (`eq`/`inArray`) maupun postgres.js template — dan bisa diuji tanpa DB.
// Service MENERJEMAHKAN deskriptor ini ke query; JANGAN membangun SQL
// dengan interpolasi string dari input (B-07).
// ---------------------------------------------------------------------------

export interface ScopeUser {
  id: string
  kelasId?: string | null
  kelasIds?: string[]
  jurusanId?: string | null
  fasilitasIds?: string[]
  organisasiIds?: string[]
  eventIds?: string[]
}

/** 14 objek matriks §3 + 'dashboard' (default — lihat scopeWhere). */
export type ScopeResource =
  | 'dashboard'
  | 'jadwal'
  | 'tugas'
  | 'pengumuman'
  | 'fasilitas'
  | 'peminjaman'
  | 'laporan'
  | 'organisasi'
  | 'proker'
  | 'proposal'
  | 'event'
  | 'presensi'
  | 'sertifikat'
  | 'notifikasi'
  | 'audit_log'

export interface ScopeCondition {
  column: string
  op: 'eq' | 'in'
  value: string | string[]
}

export type ScopeFilter =
  | { kind: 'all' } // tanpa batasan (super_admin; katalog publik)
  | { kind: 'none' } // tidak ada baris yang boleh terlihat (— di matriks)
  | { kind: 'filter'; conditions: ScopeCondition[] }

type ScopeRule = 'all' | 'none' | 'own' | 'kelas' | 'jurusan' | 'fasilitas' | 'organisasi' | 'event'

/** Kolom kepemilikan per resource (dipakai aturan 'own'). */
const OWNER_COLUMN: Record<ScopeResource, string> = {
  dashboard: 'user_id',
  jadwal: 'kelas_id',
  tugas: 'kelas_id',
  pengumuman: 'kelas_id',
  fasilitas: 'fasilitas_id',
  peminjaman: 'peminjam_id',
  laporan: 'pelapor_id',
  organisasi: 'organisasi_id',
  proker: 'organisasi_id',
  proposal: 'organisasi_id',
  event: 'event_id',
  presensi: 'user_id',
  sertifikat: 'user_id',
  notifikasi: 'user_id',
  audit_log: 'jurusan_id',
}

const KELAS_COLUMN: Partial<Record<ScopeResource, string>> = {
  dashboard: 'kelas_id',
  jadwal: 'kelas_id',
  tugas: 'kelas_id',
  pengumuman: 'kelas_id',
}

/**
 * Aturan lingkup baca per peran × resource — diturunkan dari matriks §3.
 * 'all' = katalog/daftar yang memang terbuka untuk peran itu; 'none' = `—`
 * di matriks (fail-closed: tidak ada baris yang terlihat, BUKAN 403).
 */
const SCOPE_RULES: Record<Role, Record<ScopeResource, ScopeRule>> = {
  mahasiswa: {
    dashboard: 'own', jadwal: 'kelas', tugas: 'kelas', pengumuman: 'kelas',
    fasilitas: 'all', peminjaman: 'own', laporan: 'own', organisasi: 'organisasi',
    proker: 'organisasi', proposal: 'organisasi', event: 'all', presensi: 'own',
    sertifikat: 'own', notifikasi: 'own', audit_log: 'none',
  },
  dosen: {
    dashboard: 'kelas', jadwal: 'kelas', tugas: 'kelas', pengumuman: 'kelas',
    fasilitas: 'all', peminjaman: 'jurusan', laporan: 'jurusan', organisasi: 'jurusan',
    proker: 'jurusan', proposal: 'jurusan', event: 'all', presensi: 'none',
    sertifikat: 'none', notifikasi: 'own', audit_log: 'none',
  },
  admin_jurusan: {
    dashboard: 'jurusan', jadwal: 'jurusan', tugas: 'jurusan', pengumuman: 'all',
    fasilitas: 'all', peminjaman: 'jurusan', laporan: 'jurusan', organisasi: 'jurusan',
    proker: 'jurusan', proposal: 'jurusan', event: 'all', presensi: 'jurusan',
    sertifikat: 'jurusan', notifikasi: 'own', audit_log: 'jurusan',
  },
  pengelola_fasilitas: {
    dashboard: 'fasilitas', jadwal: 'fasilitas', tugas: 'none', pengumuman: 'all',
    fasilitas: 'fasilitas', peminjaman: 'fasilitas', laporan: 'fasilitas', organisasi: 'none',
    proker: 'none', proposal: 'none', event: 'all', presensi: 'none',
    sertifikat: 'none', notifikasi: 'own', audit_log: 'fasilitas',
  },
  pengurus_ormawa: {
    dashboard: 'organisasi', jadwal: 'kelas', tugas: 'none', pengumuman: 'all',
    fasilitas: 'all', peminjaman: 'own', laporan: 'own', organisasi: 'organisasi',
    proker: 'organisasi', proposal: 'organisasi', event: 'all', presensi: 'none',
    sertifikat: 'none', notifikasi: 'own', audit_log: 'none',
  },
  panitia_event: {
    dashboard: 'event', jadwal: 'all', tugas: 'none', pengumuman: 'all',
    fasilitas: 'all', peminjaman: 'own', laporan: 'none', organisasi: 'all',
    proker: 'none', proposal: 'none', event: 'event', presensi: 'event',
    sertifikat: 'event', notifikasi: 'own', audit_log: 'none',
  },
  super_admin: {
    dashboard: 'all', jadwal: 'all', tugas: 'all', pengumuman: 'all',
    fasilitas: 'all', peminjaman: 'all', laporan: 'all', organisasi: 'all',
    proker: 'all', proposal: 'all', event: 'all', presensi: 'all',
    sertifikat: 'all', notifikasi: 'all', audit_log: 'all',
  },
}

/**
 * Kondisi WHERE tambahan untuk peran aktif.
 * Default resource 'dashboard' = ringkasan tugas: mahasiswa hanya baris
 * miliknya, dosen kelasnya, pengelola fasilitasnya, admin jurusannya,
 * pengurus orgnya, panitia eventnya, super_admin tanpa batas.
 * Peran tak dikenal / data lingkup kosong -> { kind: 'none' } (fail-closed).
 */
export function scopeWhere(
  role: Role | undefined,
  user: ScopeUser,
  resource: ScopeResource = 'dashboard',
): ScopeFilter {
  if (!role || !(role in SCOPE_RULES)) return { kind: 'none' }
  const rule = SCOPE_RULES[role][resource]
  switch (rule) {
    case 'all':
      return { kind: 'all' }
    case 'none':
      return { kind: 'none' }
    case 'own':
      return { kind: 'filter', conditions: [{ column: OWNER_COLUMN[resource], op: 'eq', value: user.id }] }
    case 'kelas': {
      const column = KELAS_COLUMN[resource] ?? 'kelas_id'
      if (user.kelasIds?.length) return { kind: 'filter', conditions: [{ column, op: 'in', value: user.kelasIds }] }
      if (user.kelasId) return { kind: 'filter', conditions: [{ column, op: 'eq', value: user.kelasId }] }
      return { kind: 'none' }
    }
    case 'jurusan':
      return user.jurusanId
        ? { kind: 'filter', conditions: [{ column: 'jurusan_id', op: 'eq', value: user.jurusanId }] }
        : { kind: 'none' }
    case 'fasilitas':
      return user.fasilitasIds?.length
        ? { kind: 'filter', conditions: [{ column: 'fasilitas_id', op: 'in', value: user.fasilitasIds }] }
        : { kind: 'none' }
    case 'organisasi':
      return user.organisasiIds?.length
        ? { kind: 'filter', conditions: [{ column: 'organisasi_id', op: 'in', value: user.organisasiIds }] }
        : { kind: 'none' }
    case 'event':
      return user.eventIds?.length
        ? { kind: 'filter', conditions: [{ column: 'event_id', op: 'in', value: user.eventIds }] }
        : { kind: 'none' }
  }
}

/** Apakah satu baris (hasil query) terlihat di bawah filter scope ini? */
export function isRowVisible(filter: ScopeFilter, row: Record<string, unknown>): boolean {
  if (filter.kind === 'all') return true
  if (filter.kind === 'none') return false
  return filter.conditions.every((c) =>
    c.op === 'eq' ? row[c.column] === c.value : (c.value as string[]).includes(row[c.column] as string),
  )
}

// ---------------------------------------------------------------------------
// IDOR — detail endpoint: ambil objek dulu, periksa hak, baru proses (B-02).
// Objek tidak ada ATAU di luar lingkup -> 404 yang SAMA (B-04), bukan 403.
// ---------------------------------------------------------------------------

/**
 * Kembalikan baris bila ada DAN terlihat oleh pemanggil; bila tidak, lempar
 * AppError 404 NOT_FOUND (bentuk OpenAPI §1.4). Dipakai handler detail:
 *   const row = await findById(id) // query SUDAH difilter scopeWhere
 *   return requireOwnedOr404(row, scopeWhere(roleAktif, user, 'peminjaman'))
 */
export function requireOwnedOr404<T extends Record<string, unknown> | null | undefined>(
  row: T,
  filter: ScopeFilter,
  what = 'Resource',
): NonNullable<T> {
  if (!row || !isRowVisible(filter, row)) throw notFound(what)
  return row as NonNullable<T>
}

// ---------------------------------------------------------------------------
// Default-deny — auditRoutes(app): semua route di luar whitelist HARUS punya
// guard (P0-02). Dipakai test default-deny + bisa dipakai di CI/startup.
// ---------------------------------------------------------------------------

/** Route publik tanpa auth (B-01: hanya endpoint ini yang boleh tanpa token). */
export const PUBLIC_ROUTES = [
  '/api/v1/health',
  '/api/v1/health/ready',
  '/api/v1/auth/login',
  '/api/v1/status/summary',
  // Daftar event publik (landing page, tanpa login — lihat publicEventRoutes
  // di modules/event; ditambahkan rekonsiliasi 25 Nov 2026).
  '/api/v1/public/events',
] as const

/** Prefix publik (pola `*`): verifikasi sertifikat publik + halaman publik. */
export const PUBLIC_ROUTE_PREFIXES = ['/api/v1/verify/'] as const

export function isPublicRoute(path: string): boolean {
  if ((PUBLIC_ROUTES as readonly string[]).includes(path)) return true
  return PUBLIC_ROUTE_PREFIXES.some((p) => path.startsWith(p))
}

export interface AuditViolation {
  method: string
  path: string
  reason: string
}

export interface AuditableRoute {
  method: string
  path: string
  hooks?: unknown
}

export interface AuditRoutesOptions {
  /** Rute tambahan yang dianggap publik (mis. dokumentasi /openapi di dev). */
  extraPublic?: readonly string[]
  /**
   * Predikat tambahan: route dianggap TERGUARD bila true — untuk guard yang
   * tidak memakai `can`/`requirePerm`, mis. seed-reset (X-Api-Key, SEC-09)
   * dan /status (X-Status-Key). Guard gaya `.guard()` HARUS menandai fungsi
   * cek-nya dengan `markGuard(fn, perm)` supaya terdeteksi otomatis.
   */
  isGuarded?: (route: AuditableRoute) => boolean
}

function routeHasRbacGuard(route: AuditableRoute): boolean {
  const hooks = route.hooks as { beforeHandle?: unknown; request?: unknown } | undefined
  if (!hooks) return false
  const fns: unknown[] = []
  for (const key of ['beforeHandle', 'request'] as const) {
    const v = hooks[key]
    if (Array.isArray(v)) fns.push(...v)
    else if (typeof v === 'function') fns.push(v)
  }
  return fns.some(
    (fn) =>
      typeof fn === 'function' &&
      (fn as unknown as Record<string, unknown>)[RBAC_GUARD_MARKER] !== undefined,
  )
}

/**
 * Periksa `app.routes`: kembalikan daftar route yang MELANGGAR default-deny
 * (di luar whitelist DAN tanpa guard `can`/`requirePerm`/`markGuard`).
 * Daftar kosong = semua route terlindungi. Daftar TIDAK kosong = JANGAN
 * deploy — guard dulu route itu (atau matikan route-nya, P0-02).
 */
export function auditRoutes(
  app: { routes: readonly AuditableRoute[] },
  opts: AuditRoutesOptions = {},
): AuditViolation[] {
  const extraPublic = new Set(opts.extraPublic ?? [])
  const violations: AuditViolation[] = []
  for (const route of app.routes) {
    const path = route.path
    // OPTIONS /* adalah preflight CORS (bukan route API) — bukan pelanggaran.
    if (route.method === 'OPTIONS') continue
    if (isPublicRoute(path) || extraPublic.has(path)) continue
    if (routeHasRbacGuard(route)) continue
    if (opts.isGuarded?.(route)) continue
    violations.push({
      method: route.method,
      path,
      reason: 'tanpa guard RBAC (can/requirePerm) dan bukan rute publik — default-deny (P0-02)',
    })
  }
  return violations
}

/** Error 403 standar (dipakai ulang handler yang menulis guard manual). */
export const forbiddenError = (perm?: Perm) => forbidden(perm)
