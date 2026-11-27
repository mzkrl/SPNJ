// SuperPNJ — src/core/auth/types.ts — tipe + kontrak store auth.
// Kanonik: role_enum (database-schema.sql §1) = 7 peran (termasuk super_admin).
// Nama tabel kanonik: `pengguna_peran` (BUKAN `user_roles` — itu label jawaban AI).
// `AuthStore` adalah seam antara logika auth (service.ts, murni + mudah dites)
// dan Postgres (session.ts). Test memakai fake in-memory yang mengimplementasi
// interface yang sama — tidak ada query SQL di service.

export type Role =
  | 'mahasiswa'
  | 'dosen'
  | 'admin_jurusan'
  | 'pengelola_fasilitas'
  | 'pengurus_ormawa'
  | 'panitia_event'
  | 'super_admin'

export const ROLES: readonly Role[] = [
  'mahasiswa',
  'dosen',
  'admin_jurusan',
  'pengelola_fasilitas',
  'pengurus_ormawa',
  'panitia_event',
  'super_admin',
]

export function isRole(v: unknown): v is Role {
  return typeof v === 'string' && (ROLES as readonly string[]).includes(v)
}

/** Satu baris pengguna_peran (aktif) — peran yang DIMILIKI user. */
export interface OwnedRole {
  role: Role
  konteksType: string | null
  konteksId: string | null
}

/** Baris users yang dibutuhkan login (tanpa data sensitif lain). */
export interface UserRow {
  id: string
  nama: string
  email: string
  passwordHash: string
  roleAktif: Role
  isActive: boolean
  failedLoginAttempts: number
  lockedUntil: Date | null
}

/** Hasil resolve session: user + peran aktif + semua peran yang dimiliki. */
export interface SessionContext {
  sessionId: string
  userId: string
  userNama: string
  userEmail: string
  activeRole: Role
  roles: OwnedRole[]
  expiresAt: Date
}

export interface CreateSessionInput {
  userId: string
  activeRole: Role
  ip: string | null
  device: string | null
  /** Masa berlaku detik. Default 86400 (24 jam, A-05). */
  maxAgeSeconds?: number
}

/** Hasil recordLoginFailure — dipakai service untuk memutuskan 429 vs 401. */
export interface LoginFailureResult {
  /** true bila percobaan ini mencapai batas dan akun terkunci. */
  justLocked: boolean
  lockedUntil: Date | null
}

/** Hasil recordLoginFailureBoth — kedua counter bergerak bersama. */
export interface LoginFailureBothResult {
  /** true bila percobaan ini mengunci baris users (5×). */
  userJustLocked: boolean
  /** true bila percobaan ini mengunci catatan identifier (5×). */
  emailJustLocked: boolean
}

/** Kontrak penyimpanan auth. Implementasi Postgres: session.ts.
 *  Implementasi tes: fake in-memory di auth.test.ts. */
export interface AuthStore {
  findUserByEmail(email: string): Promise<UserRow | null>
  listRoles(userId: string): Promise<OwnedRole[]>
  /** Rotasi: HAPUS semua session lama user, lalu INSERT session baru.
   *  Mengembalikan token MENTAH (hanya sekali ini token terlihat). */
  createSession(input: CreateSessionInput): Promise<{ token: string; expiresAt: Date }>
  /** Putaran 6 — gabungan atomik createSession + recordLoginSuccess +
   *  clearLoginFailuresByEmail dalam SATU transaksi store (login sukses
   *  tidak boleh meninggalkan sesi yatim bila reset hitungan gagal).
   *  Opsional supaya store lama/fake lain tetap jalan lewat jalur tiga
   *  panggilan di service.login(); pgStore + FakeStore auth.test.ts
   *  mengimplementasikannya. `email` = identifier lowercase (sama seperti
   *  clearLoginFailuresByEmail). */
  createSessionAndRecordSuccess?(
    input: CreateSessionInput,
    email: string,
  ): Promise<{ token: string; expiresAt: Date }>
  /** null bila token tidak ada / kedaluwarsa / dicabut / user nonaktif. */
  findSessionByTokenHash(tokenHash: string): Promise<SessionContext | null>
  /** true bila ada session yang dicabut. */
  revokeSessionByTokenHash(tokenHash: string): Promise<boolean>
  updateSessionRole(sessionId: string, role: Role): Promise<void>
  /** Login sukses: reset failed_login_attempts + locked_until, set last_login_at. */
  recordLoginSuccess(userId: string): Promise<void>
  /** Login gagal: +1 percobaan; kunci 15 menit bila mencapai 5× (A-03). */
  recordLoginFailure(userId: string): Promise<LoginFailureResult>
  /** Putaran 7 — gabungan ATOMIK recordLoginFailure + recordLoginFailureByEmail
   *  dalam SATU transaksi store: kedua counter gagal harus bergerak bersama
   *  atau tidak sama sekali. Dua statement terpisah (jalur putaran 6) masih
   *  menyisakan jendela desync: bila statement kedua gagal, counter users
   *  maju sendirian dan gejala putaran 6 kembali satu siklus. Opsional
   *  supaya store lama/fake lain tetap jalan lewat dua panggilan di
   *  service.login(); pgStore + FakeStore auth.test.ts mengimplementasikannya.
   *  `email` = identifier lowercase (sama seperti recordLoginFailureByEmail). */
  recordLoginFailureBoth?(userId: string, email: string): Promise<LoginFailureBothResult>
  // ---- Lockout per identifier (A-03) — tabel login_attempts (migrasi 002).
  // Berbeda dari recordLoginFailure(userId): kunci per EMAIL (lowercase),
  // sehingga email yang TIDAK ADA pun ikut terkunci setelah 5× gagal —
  // tanpa membocorkan apakah akun terdaftar. Semantik lengkap (kunci
  // kedaluwarsa -> hitungan dari 1; gagal saat terkunci tidak memperpanjang)
  // didokumentasikan di session.ts — SATU-SATUNYA implementasi lockout
  // (putaran 5 menghapus core/rate-limit.ts + fungsi DB lib/rate-limit.ts).
  /** Cek apakah identifier (email lowercase) sedang terkunci. */
  checkLoginLock(email: string): Promise<{ locked: boolean; retryAfterSec?: number }>
  /** Catat 1 kegagalan untuk identifier; true bila BARU terkunci (5×). */
  recordLoginFailureByEmail(email: string): Promise<boolean>
  /** Bersihkan catatan gagal identifier (dipanggil saat login sukses). */
  clearLoginFailuresByEmail(email: string): Promise<void>
}

/** Sink audit best-effort. Implementasi produksi memanggil core/audit.ts
 *  (writeAudit) di dalam try/catch — audit TIDAK BOLEH menggagalkan login. */
export interface AuditSink {
  write(action: string, entry: {
    actorId: string | null
    actorName: string | null
    actorRole: Role | 'system'
    entityId: string | null
    ip: string | null
  }): Promise<void>
}

/** Sink audit yang tidak melakukan apa-apa (dipakai bila audit dimatikan). */
export const noopAudit: AuditSink = { async write() {} }
