// SuperPNJ — components/layout/AppShell.tsx — kerangka yang sama di semua
// layar setelah login (design-system §3.0).
// - Desktop (≥1024px): sidebar kiri 240px + konten maks. 1120px, dipusatkan.
// - HP (<640px): header ringkas + bottom nav MAKS. 5 item (Beranda, Kalender,
//   Pengaduan, Event, Profil) — modul lain dari Beranda (kartu modul) atau
//   drawer ☰. Urutan bottom nav SAMA dengan urutan sidebar.
// - Sidebar: logo di atas, menu modul di tengah (urutan tetap: Dashboard,
//   Kalender, Akademik, Jurusan, Fasilitas, Pengaduan, Organisasi, Event,
//   Perpustakaan, Academia, Repository, E-Learning, Surat Keterangan,
//   Beasiswa, Dokumen, Direktori Layanan), pemilih peran aktif di
//   bawah (UC-05 — ganti peran = ganti menu + scope query).
// - Header: judul halaman + lonceng notifikasi + avatar (tautan ke Profil).
// - Menu yang tidak boleh dibuka peran aktif DISEMBUNYIKAN (design-system
//   §3.0) — daftar `roles` per item di bawah; layar penolakan akses ada di
//   /forbidden (CORE-06). Bila matriks RBAC per layar berubah, ubah di sini.
// - Yang TIDAK ada di App Shell: banner iklan, carousel, widget cuaca/berita.

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Archive,
  Award,
  Bell,
  BookOpen,
  Braces,
  Building2,
  CalendarDays,
  ClipboardCheck,
  FileText,
  Globe,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  MonitorPlay,
  School,
  ShieldCheck,
  Sparkles,
  Star,
  User,
  Users,
  X,
} from 'lucide-react'
import { ROLE_LABELS, useAuth } from '@/lib/auth'
import { ApiError, API_URL } from '@/api/client'
import type { Role } from '@superpnj/shared'
import { ROUTES } from '@/lib/routes'
import {
  fetchNotifikasiRingkasan,
  formatWaktuNotifikasi,
  TIPE_LABEL,
  type NotifikasiRingkasan,
} from '@/routes/Notifications'

interface NavItem {
  to: string
  label: string
  icon: ReactNode
  /** Bila diisi: hanya peran ini yang melihat menu. Kosong = semua peran. */
  roles?: Role[]
  /** Tampil di bottom nav HP (maks. 5 item). */
  bottomNav?: boolean
  /** Tautan eksternal (dibuka di tab baru, bukan route internal). */
  external?: boolean
}

const NAV_ITEMS: NavItem[] = [
  { to: ROUTES.dashboard, label: 'Beranda', icon: <LayoutDashboard aria-hidden />, bottomNav: true },
  { to: ROUTES.calendar, label: 'Kalender', icon: <CalendarDays aria-hidden />, bottomNav: true },
  { to: ROUTES.academic, label: 'Jadwal Kuliah', icon: <GraduationCap aria-hidden /> },
  // Wiring Fase 1 — Jurusan dekat Akademik (ikon GraduationCap).
  { to: ROUTES.jurusan, label: 'Jurusan', icon: <GraduationCap aria-hidden /> },
  { to: ROUTES.facility, label: 'Fasilitas', icon: <Building2 aria-hidden /> },
  { to: ROUTES.complaint, label: 'Pengaduan', icon: <Megaphone aria-hidden />, bottomNav: true },
  { to: ROUTES.organization, label: 'Organisasi', icon: <Users aria-hidden /> },
  { to: ROUTES.event, label: 'Event', icon: <Sparkles aria-hidden />, bottomNav: true },
  { to: ROUTES.library, label: 'Perpustakaan', icon: <BookOpen aria-hidden /> },
  { to: ROUTES.academia, label: 'Nilai & Wisuda', icon: <School aria-hidden /> },
  // Walkthrough 28 Nov 2026 dosen D12: Presensi + EDOM tidak ada di mana pun
  // untuk dosen (route sudah ada di academiaRoutes, hanya belum ter-link).
  // Wisuda: mahasiswa + dosen + admin (halaman Wisuda melayani ketiganya).
  // super_admin ikut sebagai superset admin (konsisten dengan halaman
  // Presensi/Edom yang melayani super_admin sebagai admin).
  {
    to: ROUTES.academiaPresensi,
    label: 'Presensi',
    icon: <ClipboardCheck aria-hidden />,
    roles: ['dosen', 'admin_jurusan', 'super_admin'],
  },
  {
    to: ROUTES.academiaEdom,
    label: 'EDOM',
    icon: <Star aria-hidden />,
    roles: ['dosen', 'admin_jurusan', 'super_admin'],
  },
  {
    to: ROUTES.academiaWisuda,
    label: 'Wisuda',
    icon: <GraduationCap aria-hidden />,
    roles: ['mahasiswa', 'dosen', 'admin_jurusan', 'super_admin'],
  },
  { to: ROUTES.repository, label: 'Repositori', icon: <Archive aria-hidden /> },
  // E-Learning: hanya peran yang diizinkan backend (mahasiswa, dosen,
  // admin_jurusan, super_admin) — pengelola_fasilitas / pengurus_ormawa /
  // panitia_event mendapat 403 dari API, jadi menunya disembunyikan.
  {
    to: ROUTES.elearning,
    label: 'E-Learning',
    icon: <MonitorPlay aria-hidden />,
    roles: ['mahasiswa', 'dosen', 'admin_jurusan', 'super_admin'],
  },
  // Wiring Fase 1 — modul baru (Beasiswa JANGAN GraduationCap — sudah dipakai Akademik).
  { to: ROUTES.surat, label: 'Surat Keterangan', icon: <Mail aria-hidden /> },
  { to: ROUTES.beasiswa, label: 'Beasiswa', icon: <Award aria-hidden /> },
  { to: ROUTES.dokumen, label: 'Dokumen', icon: <FileText aria-hidden /> },
  { to: ROUTES.directory, label: 'Direktori Layanan', icon: <Globe aria-hidden /> },
  // Admin (walkthrough 28 Nov 2026 super admin 19): metrik + access log
  // hanya untuk Super Admin.
  { to: ROUTES.admin, label: 'Admin', icon: <ShieldCheck aria-hidden />, roles: ['super_admin'] },
  // Profil — di sidebar desktop (di HP sudah ada di bottom nav).
  { to: ROUTES.profile, label: 'Profil', icon: <User aria-hidden /> },
  // Dokumentasi API — tautan eksternal ke Scalar UI OpenAPI live
  // (bukan route internal, bukan JSON mentah): dibuka di tab baru.
  {
    to: `${API_URL}/openapi`,
    label: 'Dokumentasi API',
    icon: <Braces aria-hidden />,
    external: true,
  },
]

const BOTTOM_PROFILE: NavItem = {
  to: ROUTES.profile,
  label: 'Profil',
  icon: <User aria-hidden />,
  bottomNav: true,
}

const PAGE_TITLES: Record<string, string> = {
  [ROUTES.dashboard]: 'Beranda',
  [ROUTES.calendar]: 'Kalender',
  [ROUTES.academic]: 'Jadwal Kuliah',
  [ROUTES.facility]: 'Fasilitas',
  [ROUTES.complaint]: 'Pengaduan',
  [ROUTES.organization]: 'Organisasi',
  [ROUTES.event]: 'Event',
  [ROUTES.library]: 'Perpustakaan',
  [ROUTES.academia]: 'Nilai & Wisuda',
  [ROUTES.academiaPresensi]: 'Presensi',
  [ROUTES.academiaNilai]: 'Nilai & Wisuda',
  [ROUTES.academiaTranskrip]: 'Transkrip',
  [ROUTES.academiaEdom]: 'EDOM — Evaluasi Dosen',
  [ROUTES.academiaWisuda]: 'Wisuda',
  [ROUTES.repository]: 'Repositori',
  [ROUTES.elearning]: 'E-Learning',
  [ROUTES.repositoryUnggah]: 'Unggah Karya',
  // Wiring Fase 1 — modul baru.
  [ROUTES.surat]: 'Surat Keterangan',
  [ROUTES.beasiswa]: 'Beasiswa',
  [ROUTES.dokumen]: 'Dokumen',
  [ROUTES.jurusan]: 'Jurusan',
  [ROUTES.directory]: 'Direktori Layanan',
  [ROUTES.profile]: 'Profil',
  [ROUTES.admin]: 'Admin',
  [ROUTES.status]: 'Status Layanan',
}

function pageTitle(pathname: string): string {
  if (PAGE_TITLES[pathname]) return PAGE_TITLES[pathname]
  if (pathname.startsWith('/verify/')) return 'Verifikasi Sertifikat'
  if (pathname.startsWith('/attend')) return 'Presensi'
  if (pathname.startsWith('/akademia/')) return 'Nilai & Wisuda'
  if (pathname.startsWith(ROUTES.admin)) return 'Admin'
  if (pathname.startsWith('/repository/')) return 'Detail Karya'
  if (pathname.startsWith('/elearning/')) return 'E-Learning'
  // Wiring Fase 1 — judul halaman detail modul baru.
  if (pathname.startsWith('/surat')) return 'Surat Keterangan'
  if (pathname.startsWith('/beasiswa')) return 'Beasiswa'
  if (pathname.startsWith('/dokumen')) return 'Dokumen'
  if (pathname.startsWith('/jurusan')) return 'Jurusan'
  return 'SuperPNJ'
}

function visibleNav(me: { role_aktif: Role } | null): NavItem[] {
  if (!me) return NAV_ITEMS
  return NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(me.role_aktif))
}

function RoleSwitcher() {
  const { me, switchRole } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!me) return null
  const owned = me.peran_dimiliki.length > 0 ? me.peran_dimiliki : [me.role_aktif]
  if (owned.length <= 1) {
    return (
      <p className="rounded-lg bg-primary-50 px-3 py-2 text-sm font-medium text-primary-700">
        Peran: {ROLE_LABELS[me.role_aktif]}
      </p>
    )
  }
  return (
    <div>
      <label htmlFor="role-switcher" className="mb-1 block text-xs font-medium text-slate-500">
        Peran aktif
      </label>
      <select
        id="role-switcher"
        value={me.role_aktif}
        disabled={busy}
        onChange={async (e) => {
          const role = e.target.value as Role
          if (role === me.role_aktif) return
          setError(null)
          setBusy(true)
          try {
            await switchRole(role)
          } catch (err) {
            setError(err instanceof ApiError ? err.message : 'Gagal mengganti peran')
          } finally {
            setBusy(false)
          }
        }}
        className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 focus:outline-2 focus:outline-primary-700"
      >
        {owned.map((role) => (
          <option key={role} value={role}>
            {ROLE_LABELS[role]}
          </option>
        ))}
      </select>
      {error ? (
        <p role="alert" className="mt-1 text-sm text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { me, logout } = useAuth()
  const navigate = useNavigate()
  const items = visibleNav(me)
  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-4 pt-5">
        <p className="text-xl font-bold text-primary-700">SuperPNJ</p>
        <p className="text-sm text-slate-500">Satu Portal untuk Semua Urusan Kampus.</p>
      </div>
      <nav aria-label="Navigasi utama" className="flex-1 overflow-y-auto px-3">
        <ul className="space-y-1">
          {items.map((item) => (
            <li key={item.to}>
              {item.external ? (
                <a
                  href={item.to}
                  target="_blank"
                  rel="noreferrer"
                  onClick={onNavigate}
                  className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-base font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-100"
                >
                  {item.icon}
                  {item.label}
                </a>
              ) : (
                <NavLink
                  to={item.to}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-2.5 text-base font-medium transition-colors duration-150 ${
                      isActive
                        ? 'bg-primary-50 text-primary-700'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`
                  }
                >
                  {item.icon}
                  {item.label}
                </NavLink>
              )}
            </li>
          ))}
        </ul>
      </nav>
      <div className="space-y-3 border-t border-slate-200 px-5 py-4">
        <RoleSwitcher />
        {me ? (
          <div className="flex items-center gap-3">
            <NavLink
              to={ROUTES.profile}
              onClick={onNavigate}
              aria-label="Profil"
              className="flex min-w-0 flex-1 items-center gap-3 rounded-lg focus:outline-2 focus:outline-primary-700"
            >
              <span
                aria-hidden
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-100 text-base font-semibold text-primary-700"
              >
                {me.nama.charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-base font-medium text-slate-900">{me.nama}</p>
                <p className="truncate text-sm text-slate-500">{me.email}</p>
              </div>
            </NavLink>
            <button
              type="button"
              onClick={async () => {
                await logout()
                navigate(ROUTES.login)
              }}
              aria-label="Keluar"
              title="Keluar"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus:outline-2 focus:outline-primary-700"
            >
              <LogOut aria-hidden />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  )
}

function NotificationBell() {
  const [open, setOpen] = useState(false)
  const [ringkasan, setRingkasan] = useState<NotifikasiRingkasan | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const location = useLocation()

  const muat = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      // SUMBER KANONIK (walkthrough 28 Nov 2026 putaran 2, item 8):
      // C09 + unread-count — endpoint/query yang SAMA dengan halaman
      // /notifikasi (lihat fetchNotifikasiRingkasan di Notifications.tsx).
      // Sebelumnya popover ini TIDAK PERNAH fetch: hanya teks deskripsi +
      // tautan, tanpa lencana/list sama sekali.
      setRingkasan(await fetchNotifikasiRingkasan())
    } catch (err) {
      setError(err)
    } finally {
      setLoading(false)
    }
  }, [])

  // Lonceng hidup di AppShell (tidak pernah unmount saat navigasi), jadi
  // hitungan dari mount pertama bisa basi: fetch ulang tiap kali rute
  // berubah (mis. kembali dari /notifikasi setelah "Tandai Semua Dibaca"),
  // tiap kali tab kembali terlihat, dan tiap kali popover dibuka — supaya
  // lonceng, Dashboard, dan /notifikasi tidak pernah berbeda untuk user
  // yang sama. Gagal fetch TIDAK diam-diam jadi 0: lencana lama dipertahankan
  // dan popover menampilkan error + "Coba lagi".
  useEffect(() => {
    void muat()
  }, [muat, location.pathname])
  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden) void muat()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [muat])

  const unread = ringkasan?.unread ?? 0
  const items = ringkasan?.items ?? []

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open
          setOpen(next)
          if (next) void muat()
        }}
        aria-label={unread > 0 ? `Notifikasi, ${unread} belum dibaca` : 'Notifikasi, tidak ada yang belum dibaca'}
        aria-expanded={open}
        className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus:outline-2 focus:outline-primary-700"
      >
        <Bell aria-hidden />
        {unread > 0 ? (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary-700 px-1 text-xs font-bold text-white"
          >
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="absolute right-0 z-20 mt-2 w-80 max-w-[90vw] rounded-xl border border-slate-200 bg-white p-4 shadow-lg">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-base font-medium text-slate-900">Notifikasi</p>
            {unread > 0 ? (
              <p className="text-sm font-semibold text-primary-700">{unread} belum dibaca</p>
            ) : (
              <p className="text-sm text-slate-500">Tidak ada yang belum dibaca</p>
            )}
          </div>
          {loading && items.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500" role="status">
              Memuat notifikasi…
            </p>
          ) : error && items.length === 0 ? (
            <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3">
              <p className="text-sm font-medium text-red-900">
                Notifikasi belum bisa dimuat: {error instanceof ApiError ? error.message : 'Terjadi kesalahan.'}
              </p>
              <button
                type="button"
                onClick={() => void muat()}
                className="mt-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-slate-100 focus:outline-2 focus:outline-primary-700"
              >
                Coba lagi
              </button>
            </div>
          ) : items.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">Tidak ada notifikasi.</p>
          ) : (
            <ul className="mt-3 max-h-80 space-y-2 overflow-y-auto">
              {items.map((n) => (
                <li
                  key={n.id}
                  className={`rounded-lg border px-3 py-2 ${n.sudah_dibaca ? 'border-slate-200' : 'border-primary-700 bg-primary-50/40'}`}
                >
                  <p className="text-sm font-semibold text-slate-900">{n.judul ?? 'Notifikasi'}</p>
                  {n.isi ? <p className="mt-0.5 line-clamp-2 text-sm text-slate-600">{n.isi}</p> : null}
                  <p className="mt-1 text-xs text-slate-500">
                    {n.tipe ? `${TIPE_LABEL[n.tipe] ?? 'Tidak diketahui'} · ` : ''}
                    {formatWaktuNotifikasi(n.created_at)}
                    {n.sudah_dibaca ? '' : ' · Belum dibaca'}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <NavLink
            to={ROUTES.notifikasi}
            onClick={() => setOpen(false)}
            className="mt-3 inline-block rounded-lg bg-primary-700 px-3 py-2 text-base font-medium text-white hover:bg-primary-800"
          >
            Lihat Semua Notifikasi
          </NavLink>
        </div>
      ) : null}
    </div>
  )
}

export default function AppShell() {
  const { me } = useAuth()
  const location = useLocation()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const bottomItems = [...visibleNav(me).filter((i) => i.bottomNav), BOTTOM_PROFILE]

  return (
    <div className="min-h-dvh bg-white text-slate-900">
      {/* Sidebar desktop */}
      <aside className="fixed inset-y-0 left-0 hidden w-60 border-r border-slate-200 bg-white lg:block">
        <SidebarContent />
      </aside>

      {/* Drawer HP */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-30 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button
            type="button"
            aria-label="Tutup menu"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-slate-900/40"
          />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-white shadow-xl">
            <div className="flex justify-end p-2">
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Tutup menu"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus:outline-2 focus:outline-primary-700"
              >
                <X aria-hidden />
              </button>
            </div>
            <div className="h-[calc(100%-3rem)]">
              <SidebarContent onNavigate={() => setDrawerOpen(false)} />
            </div>
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-60">
        <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-3">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Buka menu"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden"
          >
            <Menu aria-hidden />
          </button>
          <h1 className="flex-1 truncate text-xl font-bold">{pageTitle(location.pathname)}</h1>
          <NotificationBell />
          {me ? (
            <NavLink
              to={ROUTES.profile}
              aria-label="Profil"
              title={`${me.nama} — ${ROLE_LABELS[me.role_aktif]}`}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-100 text-base font-semibold text-primary-700 hover:bg-primary-200 focus:outline-2 focus:outline-primary-700"
            >
              {me.nama.charAt(0).toUpperCase()}
            </NavLink>
          ) : null}
        </header>

        <main className="mx-auto w-full max-w-[1120px] px-4 pb-24 pt-6 lg:px-6 lg:pb-10">
          <Outlet />
        </main>
      </div>

      {/* Bottom nav HP — maks. 5 item, urutan sama dengan sidebar */}
      <nav
        aria-label="Navigasi bawah"
        className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white lg:hidden"
      >
        <ul className="grid grid-cols-5">
          {bottomItems.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                className={({ isActive }) =>
                  `flex flex-col items-center gap-1 px-1 py-2 text-xs font-medium ${
                    isActive ? 'text-primary-700' : 'text-slate-500'
                  }`
                }
              >
                {item.icon}
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
