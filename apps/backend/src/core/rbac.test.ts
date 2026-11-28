// SuperPNJ — core/rbac.test.ts — test RBAC macro + scope + default-deny.
// Dijalankan: `bun --filter backend test` (env dummy diisi script `test`).
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha.
//
// Auth di sini STUB (header x-test-role) — BUKAN cookie + Postgres, supaya
// test jalan tanpa DB. Yang diuji adalah lapisan RBAC (macro/scope/audit),
// bukan login. Pola derive-401 yang dipakai stub ini SAMA dengan core/auth.ts
// (derive me-return status(401) -> short-circuit, terverifikasi di rc.4).

import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'
import {
  PERMS,
  RBAC_GUARD_MARKER,
  auditRoutes,
  hasPerm,
  isPublicRoute,
  isRowVisible,
  markGuard,
  rbacGuard,
  requireOwnedOr404,
  requirePerm,
  scopeWhere,
  type Perm,
  type Role,
  type ScopeUser,
} from './rbac'
import { AppError } from '../errors'

// --- Stub auth: tiru core/auth.ts (derive user + activeRole, tanpa DB) ---
// Route publik (whitelist) dilewati derive — cermin perilaku app nyata
// (onRequest pra-cek + PUBLIC_ROUTES di app.ts); tanpa ini, /health dan
// /verify/:kode ikut 401 dan test "whitelist tetap 200" tidak mungkin lolos.
const testAuth = new Elysia({ name: 'test-auth' })
  .derive(({ headers, request, status }: any) => {
    if (isPublicRoute(new URL(request.url).pathname)) return {}
    const role = headers['x-test-role'] as string | undefined
    if (!role) {
      return status(401, { error: { code: 'UNAUTHORIZED', message: 'Belum login' } })
    }
    return {
      activeRole: role as Role,
      user: {
        id: (headers['x-test-user'] as string | undefined) ?? 'u-mhs-1',
        kelasId: 'TI-3A',
        jurusanId: 'TIK',
        fasilitasIds: ['lab-1'],
        organisasiIds: ['hmj-ti'],
        eventIds: ['ev-1'],
      } as ScopeUser,
    }
  })
  .as('plugin')

// --- Toko data demo untuk uji IDOR (in-memory, BUKAN DB) ---
const PEMINJAMAN = [
  { id: 'pm-1', peminjam_id: 'u-mhs-1', fasilitas_id: 'lab-1', jurusan_id: 'TIK' },
  { id: 'pm-2', peminjam_id: 'u-mhs-2', fasilitas_id: 'lab-1', jurusan_id: 'TIK' },
]

function buildTestApp() {
  return (
    new Elysia()
      .use(testAuth)
      .use(rbacGuard)
      // onError minimal (cermin app.ts): AppError -> status + bentuk OpenAPI §1.4
      .onError(({ error, set }: any) => {
        if (error instanceof AppError) {
          set.status = error.status
          return { error: { code: error.code, message: error.message } }
        }
      })
      .get('/api/v1/health', () => ({ ok: true }))
      .get('/api/v1/verify/:kode', ({ params }: any) => ({ kode: params.kode, valid: true }))
      .get('/api/v1/peminjaman', { can: 'reservation.read' }, () => ({ data: PEMINJAMAN }))
      .post('/api/v1/peminjaman', { can: 'reservation.create' }, () => ({ id: 'pm-3' }))
      .patch('/api/v1/peminjaman/:id/keputusan', { can: 'reservation.decide' }, () => ({ ok: true }))
      .get('/api/v1/admin/audit', { can: 'audit.read' }, () => ({ data: [] }))
      // Fallback factory (tanpa macro) — pola yang sama, hook eksplisit.
      // Cast: derive stub test ini bertipe `any` sehingga konteks route
      // tidak membawa `activeRole` di tingkat tipe (runtime tetap ada —
      // test lain di file ini membuktikannya); cast hanya di test.
      .get('/api/v1/fallback', requirePerm('reservation.decide') as { beforeHandle: (ctx: any) => unknown }, () => ({ ok: true }))
      // Detail + IDOR: scope di query, 404 bila bukan miliknya (B-04):
      .get(
        '/api/v1/peminjaman/:id',
        { can: 'reservation.read' },
        ({ params, activeRole, user }: any) => {
          const filter = scopeWhere(activeRole as Role, user as ScopeUser, 'peminjaman')
          const row = PEMINJAMAN.find((r) => r.id === params.id)
          return requireOwnedOr404(row, filter, 'Peminjaman')
        },
      )
      // SENGAJA tanpa guard — lubang yang HARUS ditangkap auditRoutes:
      .get('/api/v1/terbuka', () => ({ rahasia: 'ini harusnya tidak bisa diakses' }))
  )
}

async function req(
  app: ReturnType<typeof buildTestApp>,
  path: string,
  opts: { role?: Role; user?: string; method?: string } = {},
) {
  const headers: Record<string, string> = {}
  if (opts.role) headers['x-test-role'] = opts.role
  if (opts.user) headers['x-test-user'] = opts.user
  const res = await app.handle(new Request(`http://localhost${path}`, { method: opts.method ?? 'GET', headers }))
  const text = await res.text()
  let body: unknown = text
  try {
    body = JSON.parse(text)
  } catch {
    /* biarkan teks mentah */
  }
  return { status: res.status, body }
}

describe('PERMS — matriks stakeholder-mapping §3', () => {
  test('audit.read hanya admin_jurusan + pengelola_fasilitas + super_admin', () => {
    expect(PERMS['audit.read']).toEqual(['admin_jurusan', 'pengelola_fasilitas', 'super_admin'])
  })
  test('reservation.decide hanya pengelola_fasilitas + super_admin', () => {
    expect(PERMS['reservation.decide']).toEqual(['pengelola_fasilitas', 'super_admin'])
  })
  test('event.write hanya panitia_event + super_admin', () => {
    expect(PERMS['event.write']).toEqual(['panitia_event', 'super_admin'])
  })
  test('proposal.approve: dosen + admin_jurusan + super_admin (mahasiswa TIDAK)', () => {
    expect(hasPerm('mahasiswa', 'proposal.approve')).toBe(false)
    expect(hasPerm('dosen', 'proposal.approve')).toBe(true)
    expect(hasPerm('admin_jurusan', 'proposal.approve')).toBe(true)
  })
  test('hasPerm: peran tak dikenal / undefined -> false (fail-closed)', () => {
    expect(hasPerm(undefined, 'reservation.read')).toBe(false)
    expect(hasPerm('bukan-peran' as Role, 'reservation.read')).toBe(false)
  })
  test('alias lama room.book/room.approve tetap jalan', () => {
    expect(hasPerm('mahasiswa', 'room.book' as Perm)).toBe(true)
    expect(hasPerm('mahasiswa', 'room.approve' as Perm)).toBe(false)
    expect(hasPerm('pengelola_fasilitas', 'room.approve' as Perm)).toBe(true)
  })
})

describe('macro can (Elysia 2 rc.4)', () => {
  test('role benar lolos: mahasiswa GET /peminjaman -> 200', async () => {
    const app = buildTestApp()
    const res = await req(app, '/api/v1/peminjaman', { role: 'mahasiswa' })
    expect(res.status).toBe(200)
  })
  test('role salah -> 403: mahasiswa PATCH keputusan -> 403', async () => {
    const app = buildTestApp()
    const res = await req(app, '/api/v1/peminjaman/pm-1/keputusan', { role: 'mahasiswa', method: 'PATCH' })
    expect(res.status).toBe(403)
    expect((res.body as any).error.code).toBe('FORBIDDEN')
  })
  test('role benar lolos: pengelola PATCH keputusan -> 200', async () => {
    const app = buildTestApp()
    const res = await req(app, '/api/v1/peminjaman/pm-1/keputusan', { role: 'pengelola_fasilitas', method: 'PATCH' })
    expect(res.status).toBe(200)
  })
  test('role salah -> 403: dosen GET /admin/audit -> 403', async () => {
    const app = buildTestApp()
    const res = await req(app, '/api/v1/admin/audit', { role: 'dosen' })
    expect(res.status).toBe(403)
  })
  test('tanpa token -> 401 (derive auth short-circuit)', async () => {
    const app = buildTestApp()
    const res = await req(app, '/api/v1/peminjaman')
    expect(res.status).toBe(401)
    expect((res.body as any).error.code).toBe('UNAUTHORIZED')
  })
  test('fallback requirePerm jalan sebagai hook route (tanpa macro)', async () => {
    const app = buildTestApp()
    const ok = await req(app, '/api/v1/fallback', { role: 'super_admin' })
    expect(ok.status).toBe(200)
    const no = await req(app, '/api/v1/fallback', { role: 'mahasiswa' })
    expect(no.status).toBe(403)
  })
  test("guard schema 'standalone' DITOLAK rc.4 — pakai 'merge' (penyimpangan panduan §2d)", () => {
    expect(() =>
      new Elysia().guard({ schema: 'standalone' } as never, (a: any) => a.get('/z', () => ({}))),
    ).toThrow(/Invalid guard schema/)
    // ...dan 'merge' diterima:
    const app = new Elysia().guard({ schema: 'merge' }, (a: any) => a.get('/z', () => ({ ok: true })))
    expect(app.routes.length).toBe(1)
  })
  test('markGuard menandai fungsi guard untuk auditRoutes', () => {
    const fn = () => {}
    markGuard(fn, 'audit.read')
    expect((fn as any)[RBAC_GUARD_MARKER]).toBe('audit.read')
  })
})

describe('scopeWhere — lingkup di query (B-03)', () => {
  const mhs: ScopeUser = { id: 'u-mhs-1', kelasId: 'TI-3A', jurusanId: 'TIK' }
  const pengelola: ScopeUser = { id: 'u-pgl-1', fasilitasIds: ['lab-1', 'lab-2'] }
  const admin: ScopeUser = { id: 'u-adm-1', jurusanId: 'TIK' }
  const superUser: ScopeUser = { id: 'u-sup-1' }

  test('mahasiswa peminjaman -> hanya baris miliknya (peminjam_id = id)', () => {
    expect(scopeWhere('mahasiswa', mhs, 'peminjaman')).toEqual({
      kind: 'filter',
      conditions: [{ column: 'peminjam_id', op: 'eq', value: 'u-mhs-1' }],
    })
  })
  test('pengelola peminjaman -> hanya fasilitasnya (fasilitas_id IN ...)', () => {
    expect(scopeWhere('pengelola_fasilitas', pengelola, 'peminjaman')).toEqual({
      kind: 'filter',
      conditions: [{ column: 'fasilitas_id', op: 'in', value: ['lab-1', 'lab-2'] }],
    })
  })
  test('admin peminjaman -> hanya jurusannya (jurusan_id = ...)', () => {
    expect(scopeWhere('admin_jurusan', admin, 'peminjaman')).toEqual({
      kind: 'filter',
      conditions: [{ column: 'jurusan_id', op: 'eq', value: 'TIK' }],
    })
  })
  test('super_admin -> tanpa batas (all)', () => {
    expect(scopeWhere('super_admin', superUser, 'peminjaman')).toEqual({ kind: 'all' })
  })
  test('mahasiswa audit_log -> none (— di matriks)', () => {
    expect(scopeWhere('mahasiswa', mhs, 'audit_log')).toEqual({ kind: 'none' })
  })
  test('pengelola tanpa fasilitas -> none (fail-closed, bukan all)', () => {
    expect(scopeWhere('pengelola_fasilitas', { id: 'u-pgl-9' }, 'peminjaman')).toEqual({ kind: 'none' })
  })
  test('dosen jadwal -> kelasnya; mahasiswa jadwal -> kelasnya', () => {
    expect(scopeWhere('dosen', { id: 'u-dos-1', kelasIds: ['TI-3A', 'TI-3B'] }, 'jadwal')).toEqual({
      kind: 'filter',
      conditions: [{ column: 'kelas_id', op: 'in', value: ['TI-3A', 'TI-3B'] }],
    })
    expect(scopeWhere('mahasiswa', mhs, 'jadwal')).toEqual({
      kind: 'filter',
      conditions: [{ column: 'kelas_id', op: 'eq', value: 'TI-3A' }],
    })
  })
  test('isRowVisible: baris orang lain tidak terlihat mahasiswa', () => {
    const filter = scopeWhere('mahasiswa', mhs, 'peminjaman')
    expect(isRowVisible(filter, PEMINJAMAN[0])).toBe(true)
    expect(isRowVisible(filter, PEMINJAMAN[1])).toBe(false)
    expect(isRowVisible({ kind: 'none' }, PEMINJAMAN[0])).toBe(false)
    expect(isRowVisible({ kind: 'all' }, PEMINJAMAN[1])).toBe(true)
  })
})

describe('IDOR — ganti ID milik orang lain -> 404, BUKAN 403 (B-04)', () => {
  test('mahasiswa buka peminjaman miliknya -> 200', async () => {
    const app = buildTestApp()
    const res = await req(app, '/api/v1/peminjaman/pm-1', { role: 'mahasiswa', user: 'u-mhs-1' })
    expect(res.status).toBe(200)
    expect((res.body as any).id).toBe('pm-1')
  })
  test('mahasiswa buka peminjaman orang lain -> 404 (bukan 403)', async () => {
    const app = buildTestApp()
    const res = await req(app, '/api/v1/peminjaman/pm-2', { role: 'mahasiswa', user: 'u-mhs-1' })
    expect(res.status).toBe(404)
    expect((res.body as any).error.code).toBe('NOT_FOUND')
  })
  test('super_admin buka peminjaman siapa saja -> 200', async () => {
    const app = buildTestApp()
    const res = await req(app, '/api/v1/peminjaman/pm-2', { role: 'super_admin', user: 'u-sup-1' })
    expect(res.status).toBe(200)
  })
  test('requireOwnedOr404: baris null -> 404; baris di luar scope -> 404', () => {
    const filter = scopeWhere('mahasiswa', { id: 'u-mhs-1' }, 'peminjaman')
    expect(() => requireOwnedOr404(null, filter, 'Peminjaman')).toThrow(AppError)
    try {
      requireOwnedOr404(PEMINJAMAN[1], filter, 'Peminjaman')
      throw new Error('seharusnya 404')
    } catch (e) {
      expect(e).toBeInstanceOf(AppError)
      expect((e as AppError).status).toBe(404)
    }
  })
})

describe('default-deny — auditRoutes (P0-02)', () => {
  test('route publik dikenali (whitelist + prefix /verify/*)', () => {
    expect(isPublicRoute('/api/v1/health')).toBe(true)
    expect(isPublicRoute('/api/v1/health/ready')).toBe(true)
    expect(isPublicRoute('/api/v1/auth/login')).toBe(true)
    expect(isPublicRoute('/api/v1/status/summary')).toBe(true)
    expect(isPublicRoute('/api/v1/public/events')).toBe(true)
    expect(isPublicRoute('/api/v1/verify/SUPERPNJ-AAAA-BBBB')).toBe(true)
    expect(isPublicRoute('/api/v1/peminjaman')).toBe(false)
  })
  test('auditRoutes: hanya /api/v1/terbuka yang melanggar di app test', () => {
    const app = buildTestApp()
    const violations = auditRoutes(app as never)
    expect(violations).toEqual([
      {
        method: 'GET',
        path: '/api/v1/terbuka',
        reason: 'tanpa guard RBAC (can/requirePerm) dan bukan rute publik — default-deny (P0-02)',
      },
    ])
  })
  test('default-deny HTTP: semua route non-whitelist tanpa token -> 401', async () => {
    const app = buildTestApp()
    for (const path of ['/api/v1/peminjaman', '/api/v1/admin/audit', '/api/v1/fallback']) {
      const res = await req(app, path)
      expect(res.status).toBe(401)
    }
    // ...kecuali whitelist (tanpa token tetap 200) dan route tanpa guard (lubang):
    expect((await req(app, '/api/v1/health')).status).toBe(200)
    expect((await req(app, '/api/v1/verify/ABC')).status).toBe(200)
    // /terbuka TANPA token tetap 401 (derive auth berlaku untuk semua route);
    // lubangnya adalah TANPA OTORISASI: role apa pun lolos — itu yang
    // ditangkap auditRoutes di atas, bukan oleh 401.
    expect((await req(app, '/api/v1/terbuka')).status).toBe(401)
    expect((await req(app, '/api/v1/terbuka', { role: 'mahasiswa' })).status).toBe(200)
  })
})

// Test app nyata: auditRoutes harus jalan di app asli; pelanggaran yang ada
// HANYA boleh berasal dari himpunan yang sudah diketahui di bawah. Bila route
// baru tanpa guard muncul, test ini GAGAL — sesuai tujuan default-deny.
// CATATAN (rekonsiliasi 25 Nov 2026): auditor statis ini HANYA mengenali
// guard `can`/`requirePerm`/marked-beforeHandle. Route modul memakai pola
// guard lain yang SAH tapi tidak terlihat auditor:
//   - macro `role:` (event) — DITANDAI __rbacGuard, jadi dikenali auditor
//     (semua route event LOLOS audit; tidak ada di daftar ini).
//   - cek peran di SERVICE (academic/facility/organization): otorisasi
//     ownership-aware (mis. mahasiswa hanya baris miliknya) yang TIDAK BISA
//     diungkapkan macro `can` yang hanya role — penegakan benar ada di
//     service; cakupan 403-nya diuji contract test tiap modul.
//   - cek peran di HANDLER (audit-log) + derive session (auth logout/me/
//     switch-role): penegakan ada, auditor tidak melihatnya.
//   - complaint: otorisasi peran + scope di SERVICE (service.ts, Sprint 1)
//     — sama seperti academic/facility/organization di atas.
// Daftar di bawah eksplisit per route (bukan prefix) supaya route BARU tanpa
// guard tetap gagal — jangan ganti dengan prefix blanket.
describe('default-deny — app nyata (sprint0)', () => {
  test('auditRoutes(app): tidak ada pelanggaran di luar himpunan yang diketahui', async () => {
    const { app } = await import('../app')
    const violations = auditRoutes(app as never, {
      isGuarded: (route) =>
        route.path === '/api/v1/status' || route.path === '/api/v1/admin/seed/reset',
    })
    const known = new Set([
      // Dokumentasi publik (bukan permukaan API).
      'GET /openapi',
      'GET /openapi/json',
      // Handler-level: core/audit.ts (super_admin + admin_jurusan).
      'GET /api/v1/audit-log',
      // Pra-cek global app.ts (default-deny P0-02): tanpa cookie sesi /
      // Bearer spnj_… -> 401 — penegakan ada di onRequest app.ts, auditor
      // statis tidak melihatnya (seperti audit-log di atas). BUKAN publik.
      // Route ini ikut terdaftar karena observabilityPlugin ter-wire di
      // app.ts (Fase 2, putaran 2). SEJAK putaran 3: derive `auth` JUGA
      // dipasang di route ini (cookie/Bearer palsu -> 401 dari derive,
      // bukan 202) — tapi auditor ini HANYA mendeteksi guard `can`/
      // requirePerm (`__rbacGuard`), BUKAN derive, jadi entri ini tetap
      // diperlukan di himpunan yang diketahui.
      'POST /api/v1/telemetry/client-error',
      // Service-layer: modules/academic/service.ts (actor + ownership).
      'GET /api/v1/academic/jadwal-kuliah',
      'GET /api/v1/academic/pengumuman',
      'POST /api/v1/academic/jadwal-kuliah',
      'PATCH /api/v1/academic/jadwal-kuliah/:id',
      'GET /api/v1/academic/kelas/:kelasId',
      'GET /api/v1/academic/mata-kuliah',
      'GET /api/v1/academic/tugas',
      'POST /api/v1/academic/tugas',
      'PATCH /api/v1/academic/tugas/:id',
      'PATCH /api/v1/academic/tugas/:id/status',
      'POST /api/v1/academic/pengumuman',
      // DEVIASI D1 (rekonsiliasi 25 Nov 2026): route akademik yang sama
      // dipasang JUGA di prefix kanonik /api/v1 (tanpa /academic) — handler
      // + guard-nya identik, otorisasi tetap di service-layer.
      'GET /api/v1/jadwal-kuliah',
      'GET /api/v1/pengumuman',
      'POST /api/v1/jadwal-kuliah',
      'PATCH /api/v1/jadwal-kuliah/:id',
      'GET /api/v1/kelas/:kelasId',
      'GET /api/v1/mata-kuliah',
      'GET /api/v1/tugas',
      'POST /api/v1/tugas',
      'PATCH /api/v1/tugas/:id',
      'PATCH /api/v1/tugas/:id/status',
      'POST /api/v1/pengumuman',
      // Service-layer: modules/facility/service.ts (actor + ownership).
      'GET /api/v1/fasilitas',
      'GET /api/v1/fasilitas/:id',
      'GET /api/v1/fasilitas/:id/availability',
      'GET /api/v1/peminjaman',
      'GET /api/v1/peminjaman/:id',
      'POST /api/v1/peminjaman',
      'PATCH /api/v1/peminjaman/:id/keputusan',
      'PATCH /api/v1/peminjaman/:id/serah-terima',
      'PATCH /api/v1/peminjaman/:id/kembalikan',
      'POST /api/v1/fasilitas/:id/maintenance',
      // B13 (putaran 12, SEDANG-3): guard onBeforeHandle PENGELOLA di grup
      // yang sama dengan B07–B11 — auditor statis tidak melihat onBeforeHandle
      // (hanya `can`/requirePerm), jadi dicatat di sini seperti route B lain.
      'PATCH /api/v1/fasilitas/:id/status',
      'PATCH /api/v1/peminjaman/:id/batal',
      'GET /api/v1/fasilitas/:id/riwayat',
      // Modul C selesai (Sprint 1): otorisasi peran + scope di service
      // (service.ts), auditor statis tidak melihatnya — sama seperti
      // service-layer akademik/fasilitas/organisasi di atas.
      'GET /api/v1/laporan/',
      'POST /api/v1/laporan/',
      'GET /api/v1/laporan/analitik',
      // Putaran 2 walkthrough 28 Nov 2026 #3: picker assign C104 —
      // onBeforeHandle routes.ts (admin_jurusan + super_admin saja);
      // penegakan DIBUKTIKAN complaint.walkthrough-28nov.test.ts
      // (super_admin/admin 200, mahasiswa/panitia 403).
      'GET /api/v1/laporan/petugas',
      'PATCH /api/v1/laporan/:id/status',
      'GET /api/v1/laporan/:id',
      'POST /api/v1/laporan/:id/updates',
      'GET /api/v1/laporan/:id/lampiran',
      // Handler-level: core/notifications.ts (C09–C11) — HANYA baris milik
      // user.id sendiri (WHERE user_id = user.id); dipasang di app.ts
      // Sprint 1 (sebelumnya plugin tidak pernah .use(), lonceng mati).
      'GET /api/v1/notifications',
      'GET /api/v1/notifications/unread-count',
      'PATCH /api/v1/notifications/:id/read',
      'POST /api/v1/notifications/read-all',
      // Service-layer: modules/organization/service.ts (actor + ownership).
      'GET /api/v1/organisasi',
      'GET /api/v1/organisasi/:id',
      'GET /api/v1/organisasi/:id/anggota',
      'GET /api/v1/proker',
      'GET /api/v1/proker/:id',
      'POST /api/v1/organisasi/:id/anggota',
      'PATCH /api/v1/organisasi/:id/anggota/:anggotaId',
      'POST /api/v1/proker',
      'PATCH /api/v1/proker/:id',
      'POST /api/v1/proker/:id/tugas',
      'POST /api/v1/proker/:id/proposal/ajukan',
      'POST /api/v1/proker/:id/dokumentasi',
      // Putaran perbaikan 2 (28 Nov 2026): tab Dokumentasi detail organisasi
      // — guard onBeforeHandle MEMBER_ROLES routes.ts + scope service
      // requireCanViewDokumentasiOrganisasi; penegakan DIBUKTIKAN
      // organization.test.ts (D15: 200 pengurus/anggota/dosen/admin, 403
      // mahasiswa luar + fasilitas, 404 pengurus org lain).
      'GET /api/v1/organisasi/:id/dokumentasi',
      'PATCH /api/v1/tugas-proker/:id',
      'POST /api/v1/proker/:id/proposal/keputusan',
      // Modul F–I (27 Nov 2026): otorisasi peran + scope di SERVICE (sama
      // seperti academic/facility/organization/complaint di atas) — auditor
      // statis tidak melihatnya, jadi route-route ini masuk himpunan known.
      // Penegakan DIBUKTIKAN contract test tiap modul (kasus 403 + 404
      // ownership lolos di CI) — ini BUKAN pengecualian buta. Bila route
      // baru Modul F–I ditambah TANPA penegakan service, test ini gagal.
      // Modul F Perpustakaan — service.ts (403 admin/peran + scope milik).
      'GET /api/v1/perpustakaan/buku',
      'GET /api/v1/perpustakaan/buku/:id',
      'POST /api/v1/perpustakaan/buku',
      'POST /api/v1/perpustakaan/pinjam',
      'GET /api/v1/perpustakaan/pinjaman',
      'GET /api/v1/perpustakaan/pinjaman/:id',
      'POST /api/v1/perpustakaan/pinjaman/:id/kembali',
      'POST /api/v1/perpustakaan/pinjaman/:id/hilang',
      'POST /api/v1/perpustakaan/usulan',
      'GET /api/v1/perpustakaan/usulan',
      'PATCH /api/v1/perpustakaan/usulan/:id',
      // Modul G Academia — service.ts requireRole() + scope milik/prodi.
      'POST /api/v1/akademia/presensi',
      'GET /api/v1/akademia/presensi',
      'GET /api/v1/akademia/presensi/saya',
      'GET /api/v1/akademia/nilai/saya',
      'GET /api/v1/akademia/transkrip',
      'POST /api/v1/akademia/nilai',
      'GET /api/v1/akademia/nilai/kelas',
      'POST /api/v1/akademia/edom',
      'GET /api/v1/akademia/edom/saya',
      'GET /api/v1/akademia/edom/dosen/:dosen_id',
      'POST /api/v1/akademia/wisuda/daftar',
      'GET /api/v1/akademia/wisuda/saya',
      'GET /api/v1/akademia/wisuda',
      'PATCH /api/v1/akademia/wisuda/:id',
      // Modul H Repository — guard peran routes.ts + scope di service.
      'GET /api/v1/repository/karya',
      'GET /api/v1/repository/karya/saya',
      'GET /api/v1/repository/karya/:id',
      'POST /api/v1/repository/karya',
      'GET /api/v1/repository/karya/:id/unduh',
      'PATCH /api/v1/repository/karya/:id/kurasi',
      // Modul I E-Learning — service.ts + routes.ts (403 dosen pengampu/admin).
      'GET /api/v1/elearning/kursus',
      'GET /api/v1/elearning/kursus/:id',
      'GET /api/v1/elearning/kursus/:id/materi',
      'GET /api/v1/elearning/kursus/:id/kuis',
      'GET /api/v1/elearning/kuis/:id',
      'GET /api/v1/elearning/kuis/:id/hasil',
      'GET /api/v1/elearning/kursus/:id/lab',
      'GET /api/v1/elearning/lab/:id',
      'GET /api/v1/elearning/lab/:id/pengumpulan',
      'POST /api/v1/elearning/kursus',
      'POST /api/v1/elearning/kursus/:id/materi',
      'POST /api/v1/elearning/kursus/:id/kuis',
      'POST /api/v1/elearning/kursus/:id/lab',
      'PATCH /api/v1/elearning/pengumpulan/:id/nilai',
      'POST /api/v1/elearning/kuis/:id/jawab',
      'POST /api/v1/elearning/lab/:id/kumpulkan',
      // Wiring Fase 1 (28 Nov 2026) — modul baru: otorisasi peran + scope di
      // onBeforeHandle routes.ts / service (sama seperti Modul F–I di atas)
      // — auditor statis tidak melihatnya, jadi route-route ini masuk
      // himpunan known. Penegakan DIBUKTIKAN contract test tiap modul
      // (kasus 401/403/404 lolos: api-keys 18, surat 16, beasiswa 12,
      // dokumen 8 — termasuk 4 test Bearer e2e api-keys).
      // Modul Kunci API — service.ts (scope milik user; lintas user -> 404,
      // super_admin boleh mencabut key user lain).
      'POST /api/v1/api-keys',
      'GET /api/v1/api-keys',
      'DELETE /api/v1/api-keys/:id',
      // Modul B7 Surat Keterangan — onBeforeHandle routes.ts (mahasiswa /
      // admin_jurusan + scope pemohon/pemutus).
      'POST /api/v1/surat',
      'GET /api/v1/surat/me',
      'GET /api/v1/surat',
      'GET /api/v1/surat/:id',
      'GET /api/v1/surat/:id/unduh',
      'PATCH /api/v1/surat/:id/putuskan',
      // Modul C2 Beasiswa — onBeforeHandle routes.ts (semua peran login
      // baca; ajukan mahasiswa saja; putuskan admin_jurusan).
      'GET /api/v1/beasiswa',
      'GET /api/v1/beasiswa/:id',
      'POST /api/v1/beasiswa/:id/ajukan',
      'GET /api/v1/beasiswa/pengajuan/me',
      'GET /api/v1/beasiswa/pengajuan',
      'PATCH /api/v1/beasiswa/pengajuan/:id/putuskan',
      // Modul Dokumen — onBeforeHandle routes.ts (baca semua peran login;
      // kelola admin_jurusan; hapus super_admin).
      'GET /api/v1/dokumen',
      'GET /api/v1/dokumen/:id',
      'POST /api/v1/dokumen',
      'PATCH /api/v1/dokumen/:id',
      'DELETE /api/v1/dokumen/:id',
      // Modul Access Logs (28 Nov 2026, migrasi 013) — guard .guard() +
      // peran dicek di handler (PEMBACA = super_admin + admin_jurusan;
      // 403 peran lain, 401 tanpa login). Penegakan DIBUKTIKAN
      // access-logs.test.ts (18 pass — RBAC + filter endpoint admin).
      'GET /api/v1/admin/access-logs',
      // Derive session: core/auth/index.ts (resolveSession 401; switch-role
      // dicek service terhadap peran yang dimiliki).
      'POST /api/v1/auth/logout',
      'GET /api/v1/auth/me',
      'POST /api/v1/auth/switch-role',
      // Derive session + scope di handler: core/calendar-view.ts (C06–C08,
      // C12) — dipasang di app.ts 26 Nov 2026 (audit OpenAPI, Tugas B);
      // sebelumnya plugin tidak pernah .use() sehingga keempat route ini
      // 404. Lingkup dihitung per request via resolveScope, penegakan
      // ada di handler — auditor statis tidak melihatnya.
      'GET /api/v1/dashboard',
      'GET /api/v1/calendar',
      'GET /api/v1/calendar/conflicts',
      'GET /api/v1/search',
      // Fase 3 GraphQL v2 (28 Nov 2026) — POST /api/v2/graphql: auth via
      // derive yang sama (cookie __Host-sid / Bearer spnj_…) + pra-cek
      // onRequest app.ts (tanpa kredensial -> 401, dibuktikan
      // graphql.test.ts) dan RBAC per-field di resolver (requireRole —
      // 403 per query/mutasi, dibuktikan graphql.test.ts). Auditor statis
      // tidak melihat derive maupun resolver, jadi dicatat di sini.
      'POST /api/v2/graphql',
    ])
    const unknown = violations.filter((v) => !known.has(`${v.method} ${v.path}`))
    expect(unknown).toEqual([])
  })
})
