// SuperPNJ — core/auth.ts — auth + RBAC server-side (D-2, D-3).
// Pola: credentials + session Postgres + cookie `__Host-sid`
// (HttpOnly; Secure; SameSite=Lax, host-only di api.<domain>, TANPA atribut Domain).
// `active_role` ada di tabel `sessions` (server-authoritative) + endpoint
// POST /auth/switch-role. BUKAN "Auth.js" — Auth.js adalah library Next.js dan
// TIDAK dipakai di Elysia 2; yang dipakai adalah POLANYA, manual.
// Hash: bcrypt cost 10 (P0-01 — DIUBAH dari cost 12, kesepakatan Claude + Gemini).
// CSRF: TIDAK ada cek Origin global di onRequest (audit 27 Nov 2026 —
// komentar lama yang mengklaim sebaliknya salah). Yang benar-benar jalan:
// plugin auth memeriksa Origin hanya untuk POST /api/v1/auth/*; endpoint
// lain mengandalkan cookie SameSite=Lax + CORS allowlist. Fallback darurat
// bila frontend di *.pages.dev (cross-site): Bearer di memory + refresh
// flow, ATAU SameSite=None (risiko Safari ITP) — dan saat itu CSRF token
// menjadi wajib (P1-03).
//
// PERINGATAN PENAMAAN (kanonik vs jawaban AI): skema kanonik memakai tabel
// `pengguna_peran` + `role_enum` (database-schema.sql) — BUKAN `user_roles`.
// Kode di bawah memakai nama kanonik. Bila jawaban Claude/Gemini menulis
// `user_roles`, itu nama yang sama maksudnya, beda label.

import { Elysia, t } from 'elysia'
import { getSql } from './db'
import { env } from '../env'
import { forbidden } from '../errors'
import { verifyApiKey } from './api-keys-auth'

// `Role` kanonik tinggal di SATU tempat: ./auth/types.ts (union yang sama
// dengan yang dulu didefinisikan di sini — rekonsiliasi 25 Nov 2026,
// Keputusan 5: dua definisi identik disatukan lewat re-export supaya tidak
// ada dua sumber kebenaran yang bisa menyimpang). Semua importir
// (`../../core/auth`) tetap bekerja tanpa perubahan.
import type { Role } from './auth/types'
export type { Role }

// Matriks izin (PERMS) — sumber kebenaran RBAC. Tambah izin baru = tambah baris
// di sini + di stakeholder-mapping.md (matriks RBAC 14 objek × 7 peran).
export const PERMS = {
  'room.book': ['mahasiswa', 'dosen', 'pengurus_ormawa'],
  'room.approve': ['pengelola_fasilitas', 'super_admin'],
  'complaint.create': ['mahasiswa', 'dosen'],
  'complaint.triage': ['pengelola_fasilitas', 'super_admin'],
  'audit.read': ['super_admin'],
} as const satisfies Record<string, readonly Role[]>
export type Perm = keyof typeof PERMS

export const sha256 = (s: string) => new Bun.CryptoHasher('sha256').update(s).digest('hex')

/** Hash password — bcrypt cost 10 (P0-01). JANGAN cost 12, JANGAN Argon2id default 64 MiB. */
export const hashPassword = (pw: string) => Bun.password.hash(pw, { algorithm: 'bcrypt', cost: 10 })
export const verifyPassword = (pw: string, hash: string) => Bun.password.verify(pw, hash)

/** Buat session baru + set cookie __Host-sid. Dipanggil dari handler login. */
export async function createSession(
  userId: string,
  activeRole: Role,
  opts: { ip?: string; device?: string } = {},
) {
  const token = crypto.randomUUID()
  const sql = getSql()
  await sql`
    INSERT INTO sessions (user_id, token_hash, active_role, ip, device, expires_at)
    VALUES (${userId}, ${sha256(token)}, ${activeRole}, ${opts.ip ?? null}, ${opts.device ?? null}, now() + interval '7 days')
  `
  return token
}

/** Bentuk yang derive auth janjikan ke handler: user + activeRole SELALU ada
 *  (derive 401/403 lebih dulu bila tidak ada sesi). Bypass path (seed-reset,
 *  login) mengembalikan {} saat runtime — dicast ke bentuk ini supaya rantai
 *  tipe Elysia tidak menganggap user/activeRole opsional di SEMUA handler
 *  (union {} | {user, activeRole} membuat 59 error TS18048/TS2345 di
 *  calendar-view, notifications, complaint, facility, organization —
 *  muncul setelah bypass ditambahkan, commit c720b1c/26273d5).
 *  Handler seed-reset/login tidak memakai user/activeRole, jadi {} aman. */
export type DerivedAuth = { user: { id: string; nama: string }; activeRole: Role }

/** Plugin auth: derive user + active_role dari cookie. Jalan di beforeHandle (2.x). */
export const auth = new Elysia({ name: 'auth' })
  .derive(async ({ cookie, status, request }) => {
    // SEC-09: seed-reset TIDAK BOLEH lewat derive auth. Route itu sengaja
    // 404 tanpa key, dan derive dari plugin lain (auditLog, .use() sebelum
    // seedAdmin) "bocor" ke route ini lewat rantai hook parent sehingga
    // tanpa bypass ia 401 sebelum handler-nya sempat 404 (app.test.ts
    // merah). Bypass ini path-eksak; tidak ada route lain yang terpengaruh.
    // Handler seed-reset tidak memakai `user`/`activeRole`, jadi {} aman.
    if (new URL(request.url).pathname === '/api/v1/admin/seed/reset') return {} as DerivedAuth
    // Login JUGA dilewati — route ini yang MEMBUAT session, jadi ia tidak
    // boleh mensyaratkan cookie session. Tanpa bypass, derive auth yang
    // "bocor" dari auditLog (.use() di app.ts SEBELUM authRoutes) 401
    // 'Belum login' untuk SETIAP percobaan login — termasuk alur lockout
    // (security.test.ts skenario 3 tidak pernah mencapai service). Handler
    // login tidak memakai `user`/`activeRole`, jadi {} aman.
    const pathname = new URL(request.url).pathname
    if (pathname === '/api/v1/auth/login') return {} as DerivedAuth
    // Route PUBLIK event juga dilewati — publicEventRoutes SENGAJA tanpa
    // .use(auth) (routes.ts:751), tapi derive auth dari auditLog (.use() di
    // app.ts SEBELUM eventModule) "bocor" ke route yang didaftarkan setelahnya
    // lewat rantai hook parent (bukti empiris 25 Nov 2026) sehingga tanpa
    // bypass, GET /public/events + /verify/certificate/* 401 'Belum login'
    // padahal kontraknya publik (UC-06 + landing page). Handler-handler ini
    // tidak memakai `user`/`activeRole`, jadi {} aman.
    if (pathname === '/api/v1/public/events' || pathname.startsWith('/api/v1/verify/'))
      return {} as DerivedAuth
    // status() di derive TIDAK lewat onError global — jadi request_id top-level
    // (observabilitas §2.3.2) harus disertakan manual di sini, kalau tidak
    // 401/403 dari derive tidak punya request_id (expectError test merah).
    const reqId = (request as unknown as { _reqId?: string })._reqId ?? 'req_unknown'
    // Wiring Fase 1 — Bearer spnj_…: key per-user berlaku sebagai pengganti
    // cookie session. SETELAH semua bypass di atas (seed-reset tetap 404
    // tanpa key-nya sendiri — key TIDAK PERNAH berlaku untuk seed-reset).
    // URUTAN (Fase 2, putaran 1): cookie DULU, Bearer HANYA bila tidak ada
    // cookie yang valid — cookie didahulukan bila keduanya ada (sesi menang).
    // Sebelumnya Bearer diperiksa dulu sehingga cookie valid + Bearer
    // invalid -> 401, bertentangan dengan komentar ini.
    // Cookie yang ADA tapi tidak valid TIDAK langsung 401: Bearer masih
    // dicoba (bila ada), dan hanya bila keduanya gagal barulah 401 cookie
    // ('Sesi tidak valid') yang dikembalikan.
    const token = cookie['__Host-sid']?.value as string | undefined
    if (token) {
      const sql = getSql()
      const [s] = await sql`
        SELECT u.id, u.nama, u.role_aktif AS primary_role, s.active_role,
               COALESCE(jsonb_agg(pp.role) FILTER (WHERE pp.role IS NOT NULL), '[]') AS roles
        FROM sessions s
        JOIN users u ON u.id = s.user_id AND u.is_active
        LEFT JOIN pengguna_peran pp ON pp.user_id = u.id AND pp.aktif
        WHERE s.token_hash = ${sha256(token)}
          AND s.expires_at > now() AND s.revoked_at IS NULL
        GROUP BY u.id, s.active_role`
      if (s) {
        // active_role HARUS ada di pengguna_peran user itu — header/body tidak dipercaya.
        if (!(s.roles as Role[]).includes(s.active_role as Role)) {
          return status(403, { error: { code: 'FORBIDDEN', message: 'Peran tidak dimiliki' }, request_id: reqId })
        }
        return { user: { id: s.id as string, nama: s.nama as string }, activeRole: s.active_role as Role }
      }
      // Cookie tidak valid (kedaluwarsa / dicabut / tidak dikenal): jatuh
      // ke Bearer di bawah; bila tidak ada Bearer, 401 'Sesi tidak valid'.
    }
    const authHeader = request.headers.get('authorization')
    if (authHeader?.startsWith('Bearer spnj_')) {
      const identity = await verifyApiKey(authHeader)
      if (identity) {
        // Logging akses API (core/access-log.ts): teruskan identitas key ke
        // konteks request supaya onAfterResponse bisa mencatat key_id +
        // key_prefix (HANYA prefix 12 karakter — raw key TIDAK PERNAH
        // diteruskan; prefix = 12 karakter pertama key yang dipresentasikan,
        // sama seperti generateApiKey di core/api-keys-auth.ts). JANGAN ubah
        // logika auth di sini — ini hanya penempelan metadata untuk logger.
        const presented = authHeader.slice('Bearer '.length).trim()
        ;(request as unknown as { _apiKey?: { keyId: string; keyPrefix: string } })._apiKey = {
          keyId: identity.keyId,
          keyPrefix: presented.slice(0, 12),
        }
        return { user: identity.user, activeRole: identity.activeRole }
      }
    }
    if (!token)
      return status(401, { error: { code: 'UNAUTHORIZED', message: 'Belum login' }, request_id: reqId })
    return status(401, { error: { code: 'UNAUTHORIZED', message: 'Sesi tidak valid' }, request_id: reqId })
  })
  // Macro guard peran `role` — SATU definisi di sini (dipindah dari
  // modules/event/routes.ts, rekonsiliasi 25 Nov 2026). Dua plugin route
  // event masing-masing mendefinisikan macro `role` sendiri sehingga
  // Elysia rc.4 melempar "Macro role can be only define once" saat
  // eventModule menggabungkan keduanya. Semua modul SUDAH .use(auth),
  // jadi macro ini tersedia di semua route tanpa definisi lokal lagi.
  // (Macro `can` yang lebih halus — izin PERMS — tetap di `rbac`.)
  // beforeHandle-nya DITANDAI `__rbacGuard` (nilai sama dengan
  // RBAC_GUARD_MARKER di core/rbac.ts — TIDAK diimpor karena rbac.ts
  // mengimpor auth.ts, jadi impor balik = circular) supaya auditRoutes()
  // mengenalinya sebagai guard RBAC (rekonsiliasi 25 Nov 2026; sebelumnya
  // semua route `role:` ditandai pelanggaran default-deny oleh auditor).
  .macro({
    role: (roles: readonly Role[]) => {
      const check = ({ activeRole }: { activeRole: Role }) => {
        if (!roles.includes(activeRole)) {
          throw forbidden(`peran ${activeRole} tidak berhak`)
        }
      }
      ;(check as unknown as Record<string, unknown>).__rbacGuard = `role:${roles.join(',')}`
      return { beforeHandle: check }
    },
  })
  .as('plugin')

/** Plugin RBAC: macro `can` — izin dideklarasikan di opsi route, sebelum handler. */
export const rbac = new Elysia({ name: 'rbac' })
  .use(auth)
  .macro({
    can: (perm: Perm) => ({
      // NOTE: nama `beforeHandle` di DALAM objek macro adalah bentuk yang benar
      // di rc.4 (berbeda dengan .beforeHandle() di instance — itu TIDAK ADA,
      // pakai .onBeforeHandle). Bila macro bermasalah di spike E-05, fallback:
      // factory beforeHandle requirePerm('room.book').
      beforeHandle({ activeRole, status, request }: { activeRole: Role; status: (code: number, body: unknown) => unknown; request: Request }) {
        if (!(PERMS[perm] as readonly Role[]).includes(activeRole)) {
          const reqId = (request as unknown as { _reqId?: string })._reqId ?? 'req_unknown'
          return status(403, { error: { code: 'FORBIDDEN', message: `Tidak punya izin: ${perm}` }, request_id: reqId })
        }
      },
    }),
  })
  .as('plugin')

/** Skema body login — dipakai route POST /auth/login (bukan di seed.ts). */
export const LoginBody = t.Object({
  email: t.String({ maxLength: 254 }),
  password: t.String({ minLength: 1, maxLength: 128 }),
})

export const SwitchRoleBody = t.Object({
  role: t.Union([
    t.Literal('mahasiswa'),
    t.Literal('dosen'),
    t.Literal('admin_jurusan'),
    t.Literal('pengelola_fasilitas'),
    t.Literal('pengurus_ormawa'),
    t.Literal('panitia_event'),
    t.Literal('super_admin'),
  ]),
})

export { env }
