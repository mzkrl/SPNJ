// SuperPNJ — lib/auth.tsx — konteks user + peran aktif + guard route.
// Session: cookie __Host-sid (HttpOnly) — frontend TIDAK PERNAH membaca token
// dan TIDAK PERNAH menyimpan token di localStorage (panduan §2c).
// Peran aktif: dari server (GET /api/v1/auth/me → User.role_aktif), BUKAN
// dari localStorage. Ganti peran: POST /api/v1/auth/switch-role (C05) —
// server memvalidasi ke pengguna_peran; peran yang tidak dimiliki → 403.
// Multi-tab: BroadcastChannel 'superpnj-auth' (login/logout/ganti-peran di
// satu tab langsung menyegarkan tab lain). Bila BroadcastChannel tidak ada,
// auth tetap jalan di tab itu (sinkronisasi saja yang hilang).

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { ROUTES } from '@/lib/routes'
import { ApiError, api, onSessionExpired } from '@/api/client'
import type { User } from '@/api/types'
import type { Role } from '@superpnj/shared'

export const AUTH_CHANNEL = 'superpnj-auth'

export type AuthMessageType = 'login' | 'logout' | 'role-changed'
export interface AuthMessage {
  type: AuthMessageType
}

/** Label peran untuk UI (stakeholder-mapping §3). */
export const ROLE_LABELS: Record<Role, string> = {
  mahasiswa: 'Mahasiswa',
  dosen: 'Dosen',
  admin_jurusan: 'Admin Jurusan',
  pengelola_fasilitas: 'Pengelola Fasilitas',
  pengurus_ormawa: 'Pengurus Ormawa',
  panitia_event: 'Panitia Event',
  super_admin: 'Admin Utama',
}

/** Bentuk user yang dipakai UI — sama dengan skema User OpenAPI (snake_case). */
export type Me = User

interface AuthCtx {
  me: Me | null
  loading: boolean
  /** Muat ulang /auth/me (dipakai setelah login/switch-role/pesan antar-tab). */
  refresh: () => Promise<void>
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  switchRole: (role: Role) => Promise<void>
  hasRole: (role: Role) => boolean
}

export const AuthContext = createContext<AuthCtx | null>(null)

/**
 * Normalisasi respons /auth/me: amplop { data: User } dibuka di client
 * (api.getData), tapi terima juga bentuk mentah — backend Sprint 0 masih
 * ditulis, jadi toleransi di sini mencegah layar pecah karena bentuk.
 * Mengabaikan token apa pun di respons login (cookie yang dipakai).
 */
export function normalizeMe(input: unknown): Me | null {
  if (!input || typeof input !== 'object') return null
  const raw = input as Record<string, unknown>
  const id = typeof raw.id === 'string' ? raw.id : ''
  const nama = typeof raw.nama === 'string' ? raw.nama : ''
  const email = typeof raw.email === 'string' ? raw.email : ''
  const roleAktif =
    (typeof raw.role_aktif === 'string' ? raw.role_aktif : undefined) ??
    (typeof raw.activeRole === 'string' ? raw.activeRole : undefined)
  const peranDimiliki =
    (Array.isArray(raw.peran_dimiliki) ? raw.peran_dimiliki : undefined) ??
    (Array.isArray(raw.roles) ? raw.roles : undefined) ??
    []
  if (!id || !nama || !roleAktif) return null
  return {
    id,
    nama,
    email,
    role_aktif: roleAktif as Role,
    peran_dimiliki: peranDimiliki as Role[],
    profil: (raw.profil as Me['profil']) ?? null,
  }
}

function openAuthChannel(onMessage: (msg: AuthMessage) => void): (() => void) | null {
  try {
    if (typeof BroadcastChannel === 'undefined') return null
    const ch = new BroadcastChannel(AUTH_CHANNEL)
    ch.onmessage = (ev: MessageEvent<AuthMessage>) => {
      if (ev.data && typeof ev.data.type === 'string') onMessage(ev.data)
    }
    return () => ch.close()
  } catch {
    return null
  }
}

function broadcastAuth(type: AuthMessageType): void {
  try {
    if (typeof BroadcastChannel === 'undefined') return
    const ch = new BroadcastChannel(AUTH_CHANNEL)
    ch.postMessage({ type } satisfies AuthMessage)
    ch.close()
  } catch {
    // Sinkronisasi antar-tab adalah pelengkap — kegagalannya tidak boleh
    // menggagalkan login/logout.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)
  // Mencegah race: refresh lama yang selesai belakangan tidak menimpa state baru.
  const refreshSeq = useRef(0)

  const refresh = useCallback(async () => {
    const seq = ++refreshSeq.current
    try {
      const user = await api.getData<User>('/api/v1/auth/me')
      if (seq !== refreshSeq.current) return
      setMe(normalizeMe(user))
    } catch (err) {
      if (seq !== refreshSeq.current) return
      // 401 = belum login — itu keadaan normal di halaman publik, bukan error.
      setMe(null)
      if (!(err instanceof ApiError && err.status === 401) && import.meta.env.DEV) {
        console.warn('[SuperPNJ] refresh /auth/me gagal:', err)
      }
    } finally {
      if (seq === refreshSeq.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    // Pesan dari tab lain (login/logout/ganti peran di tab lain) → muat ulang me.
    // openAuthChannel mengembalikan null bila BroadcastChannel tidak tersedia —
    // useEffect tidak boleh mengembalikan null (EffectCallback), jadi `?? undefined`.
    const close = openAuthChannel((msg) => {
      if (msg.type === 'logout') setMe(null)
      void refresh()
    })
    // Sesi mati di tengah pemakaian (Fase 4): request() yang mendapat 401 lalu
    // revalidasi gagal memberi tahu lewat sini — me=null membuat RequireAuth
    // mengarahkan ke /login (dengan state.from) alih-alih halaman menampilkan
    // "Sesi tidak valid" + tombol "Coba lagi" yang mustahil berhasil.
    // Tidak ada loop: refresh() sendiri memanggil /auth/me yang dikecualikan
    // dari notifikasi (isAuthEndpoint di api/client.ts).
    const unsubscribeSessionExpired = onSessionExpired(() => setMe(null))
    return () => {
      unsubscribeSessionExpired()
      close?.()
    }
  }, [refresh])

  const login = useCallback(
    async (email: string, password: string) => {
      // Respons login MUNGKIN berisi token (OpenAPI LoginResponse lama) —
      // abaikan: session dipakai lewat cookie __Host-sid, bukan token.
      await api.post('/api/v1/auth/login', { email, password })
      await refresh()
      broadcastAuth('login')
    },
    [refresh],
  )

  const logout = useCallback(async () => {
    try {
      await api.post('/api/v1/auth/logout', {})
    } catch {
      // Sesi mungkin sudah mati di server — logout lokal tetap jalan.
    }
    setMe(null)
    broadcastAuth('logout')
  }, [])

  const switchRole = useCallback(
    async (role: Role) => {
      await api.post('/api/v1/auth/switch-role', { role })
      await refresh()
      broadcastAuth('role-changed')
    },
    [refresh],
  )

  const hasRole = useCallback((role: Role) => me?.role_aktif === role, [me])

  const value = useMemo<AuthCtx>(
    () => ({ me, loading, refresh, login, logout, switchRole, hasRole }),
    [me, loading, refresh, login, logout, switchRole, hasRole],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthCtx {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth harus di dalam <AuthProvider>')
  return ctx
}

// --- Guard route (dipakai sebagai layout route di App.tsx) -----------------

export type GuardDecision = 'loading' | 'allow' | 'login' | 'forbidden'

/**
 * Keputusan guard — fungsi MURNI supaya bisa diuji tanpa DOM (bun test):
 * - loading → tampilkan skeleton (bukan redirect — /auth/me belum selesai).
 * - tanpa user → redirect /login (ingat halaman asal di state.from).
 * - peran aktif tidak ada di daftar → /forbidden (bukan halaman kosong).
 */
export function getGuardDecision(
  me: Me | null,
  loading: boolean,
  requiredRoles?: Role[],
): GuardDecision {
  if (loading) return 'loading'
  if (!me) return 'login'
  if (requiredRoles && requiredRoles.length > 0 && !requiredRoles.includes(me.role_aktif)) {
    return 'forbidden'
  }
  return 'allow'
}

/** Route terproteksi: wajib login (semua peran). */
export function RequireAuth() {
  const { me, loading } = useAuth()
  const location = useLocation()
  const decision = getGuardDecision(me, loading)
  if (decision === 'loading') return <AuthLoading />
  if (decision === 'login') return <Navigate to={ROUTES.login} replace state={{ from: location.pathname }} />
  return <Outlet />
}

/** Route terproteksi + peran aktif harus salah satu dari daftar. */
export function RequireRole({ roles, children }: { roles: Role[]; children?: ReactNode }) {
  const { me, loading } = useAuth()
  const location = useLocation()
  const decision = getGuardDecision(me, loading, roles)
  if (decision === 'loading') return <AuthLoading />
  if (decision === 'login') return <Navigate to={ROUTES.login} replace state={{ from: location.pathname }} />
  if (decision === 'forbidden') return <Navigate to={ROUTES.forbidden} replace />
  return children ? <>{children}</> : <Outlet />
}

/** Skeleton saat /auth/me dimuat — tanpa early-return spinner di layar. */
export function AuthLoading() {
  return (
    <div className="mx-auto max-w-[1120px] px-6 py-10" aria-busy="true" aria-label="Memuat sesi">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-slate-200" />
      <div className="mt-6 space-y-3">
        <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
        <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
      </div>
      <p className="mt-4 text-slate-500">Memuat sesi…</p>
    </div>
  )
}
