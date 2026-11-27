// SuperPNJ — src/core/auth/service.ts — logika auth + session (tanpa Elysia,
// tanpa SQL langsung). Semua akses data lewat AuthStore (types.ts) sehingga
// bisa dites dengan fake in-memory.
//
// Aturan yang ditegakkan di sini (panduan §2c, security.md §2a A-01–A-07):
// - bcrypt cost 10 (P0-01, DIUBAH dari cost 12). Verify via Bun.password.
// - Pesan 401 GENERIK + sama persis untuk "email tidak ada" dan "password
//   salah" (A-03): bila email tidak ada, tetap jalankan SATU kali verify
//   terhadap DUMMY_HASH supaya waktu respons tidak membocorkan keberadaan email.
// - Rotasi session saat login berhasil (A-05): session lama dihapus store.
// - Lockout A-03: 5× gagal berturut-turut -> kunci 15 menit -> 429.
// - Switch-role hanya ke peran yang dimiliki (A-07) -> bila tidak, 403
//   FORBIDDEN. Peran aktif TIDAK PERNAH diambil dari header/body.
// - Session 24 jam (A-05). TIDAK ADA JWT stateless, TIDAK ADA refresh token
//   (D-9: refresh_token_hash tidak perlu — rotasi token_hash saja).
// - Audit LOGIN_SUCCESS / LOGIN_FAILED / ROLE_SWITCHED ditulis best-effort
//   lewat AuditSink — kegagalan audit tidak menggagalkan login (lihat index.ts).

import { AppError } from '../../errors'
import { sha256Hex } from '../crypto'
import { log } from '../logger'
import { metrics } from '../metrics'
import type { AuditSink, AuthStore, OwnedRole, Role, SessionContext } from './types'

export const SESSION_MAX_AGE_SECONDS = 86400 // 24 jam (A-05)
export const MAX_FAILED_LOGINS = 5 // A-03
export const LOCKOUT_MINUTES = 15 // A-03

// Hash bcrypt cost 10 dari password acak yang TIDAK PERNAH dipakai / diketahui
// siapa pun (dibangkitkan sekali saat penulisan modul). BUKAN secret —
// plaintext-nya tidak ada yang tahu dan tidak ada akun yang memakainya.
// Fungsinya satu-satunya: membuat verify() gagal dalam waktu yang sama
// seperti password salah, supaya timing tidak membocorkan email terdaftar.
const DUMMY_HASH = '$2b$10$1wztu94mY45ZCbWBI6DPae5E5TNVDGCPXj7Ek4ctRtIA1E/04/hmS'

const invalidCredentials = () =>
  new AppError(401, 'UNAUTHORIZED', 'Email atau password salah')

export interface LoginInput {
  email: string
  password: string
  ip: string | null
  device: string | null
}

export interface LoginResult {
  token: string
  expiresAt: Date
  user: { id: string; nama: string; email: string }
  activeRole: Role
  roles: OwnedRole[]
}

/** Peran aktif default saat login: users.role_aktif bila dimiliki,
 *  bila tidak, peran pertama yang dimiliki (pengguna_peran.aktif). */
export function pickDefaultRole(primaryRole: Role, owned: OwnedRole[]): Role {
  if (owned.some((r) => r.role === primaryRole)) return primaryRole
  return owned[0]?.role ?? primaryRole
}

/** POST /api/v1/auth/login — logika penuh (dipanggil handler di index.ts). */
export async function login(
  store: AuthStore,
  audit: AuditSink,
  input: LoginInput,
): Promise<LoginResult> {
  const email = input.email.trim().toLowerCase()
  // Lockout per identifier (A-03) — dicek SEBELUM lookup user, supaya email
  // yang tidak ada pun terkunci setelah 5× gagal (tidak membocorkan apakah
  // akun terdaftar). Pesan 429 SAMA dengan lockout per baris users.
  const idLock = await store.checkLoginLock(email)
  if (idLock.locked) {
    throw new AppError(429, 'RATE_LIMITED', 'Terlalu banyak percobaan login. Coba lagi nanti.')
  }
  const user = await store.findUserByEmail(email)

  // Akun terkunci (A-03) — 429 + Retry-After ditangani handler (butuh header).
  if (user?.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    throw new AppError(429, 'RATE_LIMITED', 'Terlalu banyak percobaan login. Coba lagi nanti.')
  }

  // Verify SELALU dijalankan sekali — terhadap hash asli bila user ada,
  // terhadap DUMMY_HASH bila tidak — supaya waktu respons sama (A-03).
  const ok = user
    ? await Bun.password.verify(input.password, user.passwordHash)
    : await Bun.password.verify(input.password, DUMMY_HASH)

  if (!ok || !user || !user.isActive) {
    if (user) {
      // Putaran 7 — DESYNC RESIDUAL (LOW #2): kedua counter gagal dicatat
      // dalam SATU transaksi store (recordLoginFailureBoth). Sebelumnya
      // dua statement terpisah (users, lalu audit, lalu identifier):
      // bila statement kedua gagal, counter users maju sendirian dan
      // gejala putaran 6 kembali satu siklus. Store lama tanpa metode
      // gabungan memakai jalur dua panggilan (fallback di bawah).
      const { userJustLocked, emailJustLocked } = store.recordLoginFailureBoth
        ? await store.recordLoginFailureBoth(user.id, email)
        : await (async () => {
            const res = await store.recordLoginFailure(user.id)
            return { userJustLocked: res.justLocked, emailJustLocked: await store.recordLoginFailureByEmail(email) }
          })()
      await audit
        .write('LOGIN_FAILED', {
          actorId: user.id,
          actorName: user.nama,
          actorRole: user.roleAktif,
          entityId: user.id,
          ip: input.ip,
        })
        .catch(() => {})
      // Putaran 6 — DESYNC DUA COUNTER (temuan HIGH): pencatatan identifier
      // WAJIB selesai SEBELUM cabang justLocked melempar 429. Sebelumnya
      // throw terjadi dulu, sehingga counter identifier tertinggal di 4
      // (tidak pernah terkunci) sementara baris users terkunci di 5 —
      // setelah kunci users kedaluwarsa, 1× gagal lagi mengunci ulang
      // lewat identifier (429 padahal seharusnya 401 + hitungan baru).
      // Kini kedua counter selalu bergerak bersama: gagal ke-5 mengunci
      // keduanya sekaligus (putaran 7: dalam satu transaksi).
      if (userJustLocked || emailJustLocked) {
        throw new AppError(429, 'RATE_LIMITED', 'Terlalu banyak percobaan login. Coba lagi nanti.')
      }
    } else {
      // Email tidak ada: audit tanpa actor (tidak membocorkan keberadaan).
      await audit
        .write('LOGIN_FAILED', {
          actorId: null,
          actorName: null,
          actorRole: 'system',
          entityId: null,
          ip: input.ip,
        })
        .catch(() => {})
      // Catat kegagalan per identifier — BERLAKU JUGA untuk email yang tidak
      // ada (satu-satunya jalan lockout bekerja tanpa baris users). Percobaan
      // ke-5 -> 429 (bukan 401), percobaan ke-6 dicegat checkLoginLock di atas.
      const justLockedByEmail = await store.recordLoginFailureByEmail(email)
      if (justLockedByEmail) {
        throw new AppError(429, 'RATE_LIMITED', 'Terlalu banyak percobaan login. Coba lagi nanti.')
      }
    }
    // Pesan SAMA untuk email tidak ada / password salah / akun nonaktif.
    throw invalidCredentials()
  }

  const roles = await store.listRoles(user.id)
  const activeRole = pickDefaultRole(user.roleAktif, roles)
  // Putaran 6 — sesi + reset hitungan gagal dalam SATU transaksi store
  // (createSessionAndRecordSuccess) bila store menyediakannya: sebelumnya
  // createSession commit dulu lalu recordLoginSuccess / clearLoginFailures
  // di luar transaksi — bila salah satunya throw, handler 500 padahal baris
  // sesi valid sudah ada (token yatim, tidak pernah sampai ke klien).
  // Store lama tanpa metode gabungan memakai jalur lama (tiga panggilan).
  const { token, expiresAt } = store.createSessionAndRecordSuccess
    ? await store.createSessionAndRecordSuccess(
        {
          userId: user.id,
          activeRole,
          ip: input.ip,
          device: input.device,
          maxAgeSeconds: SESSION_MAX_AGE_SECONDS,
        },
        email,
      )
    : await (async () => {
        const s = await store.createSession({
          userId: user.id,
          activeRole,
          ip: input.ip,
          device: input.device,
          maxAgeSeconds: SESSION_MAX_AGE_SECONDS,
        })
        await store.recordLoginSuccess(user.id)
        // Login sukses mereset hitungan gagal per identifier juga (supaya 4× gagal
        // lalu 1× benar tidak meninggalkan akun selangkah dari kunci).
        await store.clearLoginFailuresByEmail(email)
        return s
      })()
  await audit
    .write('LOGIN_SUCCESS', {
      actorId: user.id,
      actorName: user.nama,
      actorRole: activeRole,
      entityId: user.id,
      ip: input.ip,
    })
    .catch(() => {})

  return {
    token,
    expiresAt,
    user: { id: user.id, nama: user.nama, email: user.email },
    activeRole,
    roles,
  }
}

/** POST /api/v1/auth/logout — cabut session di DB (A-06) + audit LOGOUT.
 *  Idempotent: token tidak dikenal pun tetap "sukses" (cookie tetap
 *  dibersihkan handler) dan TIDAK menulis baris audit (tidak ada aktor yang
 *  bisa dipertanggungjawabkan). Sesi di-resolve dulu best-effort supaya
 *  baris LOGOUT membawa actorId/userId yang benar.
 *  Audit LOGOUT tetap best-effort — revoke + audit TIDAK digabung dalam
 *  satu transaksi (putaran 7, LOW #3: bila tx gagal, sesi tidak tercabut
 *  sementara klien mengira logout berhasil). Tapi kegagalan audit kini
 *  meninggalkan jejak yang memadai (bukan `.catch(()=>{})` diam-diam):
 *  warn DENGAN actorId + counter `audit_write_failed` (core/metrics.ts).
 *  Discord hanya alert status >=500, jadi kegagalan audit TIDAK memicu
 *  alert — cek via metric / log warn 'audit write failed (auth)'. */
export async function logout(
  store: AuthStore,
  audit: AuditSink,
  token: string | undefined,
  ip: string | null,
): Promise<boolean> {
  if (!token) return false
  const tokenHash = sha256Hex(token)
  // Putaran 7 (LOW #3): resolve yang gagal DULU diam-diam (catch -> null
  // tanpa jejak). Kini dicatat warn — tanpa itu, logout yang gagal resolve
  // (DB hiccup sesaat) tidak bisa dibedakan dari token tak dikenal.
  const ctx = await store.findSessionByTokenHash(tokenHash).catch((err) => {
    log('warn', 'logout session resolve failed', {
      module: 'auth',
      route: 'logout',
      error_code: 'LOGOUT_RESOLVE_FAILED',
      message: err instanceof Error ? err.message : String(err),
    })
    return null
  })
  const revoked = await store.revokeSessionByTokenHash(tokenHash)
  if (ctx) {
    try {
      await audit.write('LOGOUT', {
        actorId: ctx.userId,
        actorName: ctx.userNama,
        actorRole: ctx.activeRole,
        entityId: ctx.userId,
        ip,
      })
    } catch (err) {
      metrics.recordAuditWriteFailed()
      log('warn', 'audit write failed (auth)', {
        module: 'auth',
        route: 'logout',
        action: 'LOGOUT',
        user_id: ctx.userId,
        error_code: 'AUDIT_WRITE_FAILED',
        message: err instanceof Error ? err.message : String(err),
      })
    }
  }
  return revoked
}

/** Resolve session dari token mentah cookie. Dipakai derive di index.ts.
 *  401 bila token tidak ada / kedaluwarsa / dicabut; 403 FORBIDDEN
 *  bila active_role session tidak lagi dimiliki user. */
export async function resolveSession(store: AuthStore, token: string | undefined): Promise<SessionContext> {
  if (!token) {
    throw new AppError(401, 'UNAUTHORIZED', 'Belum login')
  }
  const ctx = await store.findSessionByTokenHash(sha256Hex(token))
  if (!ctx) {
    throw new AppError(401, 'UNAUTHORIZED', 'Sesi tidak valid')
  }
  if (!ctx.roles.some((r) => r.role === ctx.activeRole)) {
    throw new AppError(403, 'FORBIDDEN', 'Peran tidak dimiliki')
  }
  return ctx
}

/**
 * GET /api/v1/auth/me — profil + peran aktif + daftar peran yang dimiliki.
 *
 * Bentuk KONTRAK (OpenAPI §1.4 + skema User frontend): amplop `{ data: User }`
 * dengan User DATAR — `{ id, nama, email, role_aktif, peran_dimiliki: Role[],
 * profil }`. JANGAN kembalikan bentuk bersarang `{ user, role_aktif, roles }`:
 * `api.getData` membuka amplop `{ data }` lalu `normalizeMe` membaca `id`
 * top-level — bentuk bersarang membuat normalizeMe mengembalikan null dan
 * pengguna yang sudah login dianggap belum login di semua layar (bug yang
 * diperbaiki 26 Nov 2026).
 */
export function me(ctx: SessionContext) {
  return {
    data: {
      id: ctx.userId,
      nama: ctx.userNama,
      email: ctx.userEmail,
      role_aktif: ctx.activeRole,
      peran_dimiliki: ctx.roles.map((r) => r.role),
      profil: null,
    },
  }
}

/** POST /api/v1/auth/switch-role — hanya ke peran yang dimiliki (A-07). */
export async function switchRole(
  store: AuthStore,
  audit: AuditSink,
  ctx: SessionContext,
  role: Role,
  ip: string | null,
): Promise<{ activeRole: Role; roles: OwnedRole[] }> {
  if (!ctx.roles.some((r) => r.role === role)) {
    throw new AppError(403, 'FORBIDDEN', 'Peran tidak dimiliki')
  }
  if (role === ctx.activeRole) {
    return { activeRole: ctx.activeRole, roles: ctx.roles }
  }
  await store.updateSessionRole(ctx.sessionId, role)
  await audit
    .write('ROLE_SWITCHED', {
      actorId: ctx.userId,
      actorName: ctx.userNama,
      actorRole: role,
      entityId: ctx.userId,
      ip,
    })
    .catch(() => {})
  return { activeRole: role, roles: ctx.roles }
}
