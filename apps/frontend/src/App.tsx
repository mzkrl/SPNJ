// SuperPNJ — App.tsx — router + AuthProvider (Sprint 0).
// Pola frontend-development skill: lazy load per rute + Suspense boundary +
// skeleton (tanpa early-return spinner di tiap layar).
// Struktur route (panduan §1.3 langkah 10 + design-system §3.0/§6):
// - Publik (tanpa login): /login, /attend, /verify/:code (+ /verify form),
//   /status, /forbidden.
// - Terproteksi (RequireAuth → AppShell): /dashboard, /calendar, /profile,
//   /academic, /facility, /complaint, /organization, /event (+ sub-rute).
// - Layar modul adalah milik agen layar masing-masing — file ini HANYA
//   mendaftarkan route-nya (lazy). Jalur kanonik memakai nama Inggris
//   (/facility, /complaint, /organization) sesuai penugasan shell; jalur
//   Indonesia yang didokumentasikan agen modul (/fasilitas, /pengaduan,
//   /organisasi) dipasang sebagai ALIAS supaya tautan mereka tetap jalan.
// - / → /dashboard. Tidak dikenal → halaman 404 (X-02) dengan tombol kembali.

import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, RequireAuth } from '@/lib/auth'
import { ROUTES } from '@/lib/routes'
import { AppShell } from '@/components/layout'
import { ForbiddenPage, NotFoundPage } from '@/routes/ErrorPages'
import { facilityRoutes } from '@/routes/facility/facilityRoutes'
import { libraryRoutes } from '@/routes/library/libraryRoutes'
import { academiaRoutes } from '@/routes/academia/academiaRoutes'
import { repositoryRoutes } from '@/routes/repository/repositoryRoutes'
import { elearningRoutes } from '@/routes/elearning/elearningRoutes'
// Wiring Fase 1 — modul baru.
import { suratRoutes } from '@/routes/surat/suratRoutes'
import { beasiswaRoutes } from '@/routes/beasiswa/beasiswaRoutes'
import { dokumenRoutes } from '@/routes/dokumen/dokumenRoutes'
import { jurusanRoutes } from '@/routes/jurusan/jurusanRoutes'

const Login = lazy(() => import('@/routes/Login'))
const Dashboard = lazy(() => import('@/routes/Dashboard'))
const Calendar = lazy(() => import('@/routes/Calendar'))
const Profile = lazy(() => import('@/routes/Profile'))
const Notifications = lazy(() => import('@/routes/Notifications'))
const AttendPage = lazy(() => import('@/routes/attend/AttendPage'))
const Verify = lazy(() => import('@/routes/Verify'))
const VerifyCertificate = lazy(() => import('@/routes/event/VerifyCertificate'))
const Status = lazy(() => import('@/routes/Status'))
const HealthPage = lazy(() => import('@/routes/Health'))

// Modul A — Akademik
const JadwalPage = lazy(() => import('@/routes/academic/JadwalPage'))
const KalenderPage = lazy(() => import('@/routes/academic/KalenderPage'))
const KelasDetailPage = lazy(() => import('@/routes/academic/KelasDetailPage'))
const UbahJadwalPage = lazy(() => import('@/routes/academic/UbahJadwalPage'))

// Modul B — Fasilitas
const Katalog = lazy(() => import('@/routes/facility/Katalog'))
const DetailFasilitas = lazy(() => import('@/routes/facility/Detail'))
const Ajukan = lazy(() => import('@/routes/facility/Ajukan'))
const Antrean = lazy(() => import('@/routes/facility/Antrean'))
const PeminjamanSaya = lazy(() => import('@/routes/facility/PeminjamanSaya'))
const PeminjamanDetail = lazy(() => import('@/routes/facility/PeminjamanDetail'))

// Modul C — Pengaduan (komponen <Routes> bersarang milik agen Modul C)
const ComplaintRoutes = lazy(() => import('@/routes/complaint/routes'))

// Modul D — Organisasi
const OrganizationList = lazy(() => import('@/routes/organization/OrganizationList'))
const OrganizationDetail = lazy(() => import('@/routes/organization/OrganizationDetail'))
const ProkerForm = lazy(() => import('@/routes/organization/ProkerForm'))
const ProkerDetail = lazy(() => import('@/routes/organization/ProkerDetail'))
const ProposalForm = lazy(() => import('@/routes/organization/ProposalForm'))
const ProposalQueue = lazy(() => import('@/routes/organization/ProposalQueue'))

// Modul E — Event
const EventList = lazy(() => import('@/routes/event/EventList'))
const EventDetail = lazy(() => import('@/routes/event/EventDetail'))
const EventCreate = lazy(() => import('@/routes/event/EventCreate'))
const MyRegistrations = lazy(() => import('@/routes/event/MyRegistrations'))
const MyCertificates = lazy(() => import('@/routes/event/MyCertificates'))
const OrganizerDashboard = lazy(() => import('@/routes/event/OrganizerDashboard'))

// Direktori Layanan (Core)
const Directory = lazy(() => import('@/routes/directory/Directory'))

// Halaman Admin (read-only, Super Admin) — walkthrough 28 Nov 2026 super
// admin 19. Path literal '/admin': ROUTES (lib/routes.ts) di luar cakupan
// file fixer ini.
const AdminPage = lazy(() => import('@/routes/admin/AdminPage'))

function LoadingFallback() {
  return (
    <div className="mx-auto max-w-[1120px] px-6 py-10" aria-busy="true" aria-label="Memuat halaman">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-slate-200" />
      <div className="mt-6 h-32 animate-pulse rounded-xl bg-slate-100" />
      <p className="mt-4 text-slate-500">Memuat…</p>
    </div>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<LoadingFallback />}>
          <Routes>
            {/* --- Publik --- */}
            <Route path={ROUTES.login} element={<Login />} />
            <Route path={ROUTES.attend} element={<AttendPage />} />
            <Route path={ROUTES.verifyCode} element={<Verify />} />
            <Route path={ROUTES.verify} element={<VerifyCertificate />} />
            {/* D1/D2 (walkthrough 28 Nov 2026): alias verifikasi di bawah /event.
                Publik seperti /verify (komponen sama). Rute statis — react-router
                v7 menempatkan segmen statis di atas :id, jadi /event/verifikasi
                TIDAK lagi ditangkap /event/:id; didaftarkan di sini (sebelum
                blok terproteksi) supaya urutannya eksplisit. */}
            <Route path={ROUTES.eventVerifikasi} element={<VerifyCertificate />} />
            <Route path={ROUTES.eventSertifikatVerifikasi} element={<VerifyCertificate />} />
            <Route path={ROUTES.status} element={<Status />} />
            <Route path={ROUTES.forbidden} element={<ForbiddenPage />} />
            {/* Probe Sprint 0 (FE <-> BE) — dipertahankan sampai Dashboard stabil. */}
            <Route path={ROUTES.health} element={<HealthPage />} />

            <Route path={ROUTES.root} element={<Navigate to={ROUTES.dashboard} replace />} />

            {/* --- Terproteksi: wajib login, di dalam App Shell --- */}
            <Route element={<RequireAuth />}>
              <Route element={<AppShell />}>
                <Route path={ROUTES.dashboard} element={<Dashboard />} />
                <Route path={ROUTES.calendar} element={<Calendar />} />
                <Route path={ROUTES.profile} element={<Profile />} />
                <Route path={ROUTES.notifikasi} element={<Notifications />} />

                {/* Modul A — Akademik */}
                <Route path={ROUTES.academic} element={<JadwalPage />} />
                <Route path={ROUTES.academicJadwal} element={<JadwalPage />} />
                <Route path={ROUTES.academicKalender} element={<KalenderPage />} />
                <Route path={ROUTES.academicJadwalUbah} element={<UbahJadwalPage />} />
                <Route path={ROUTES.academicKelas} element={<KelasDetailPage />} />

                {/* Modul B — Fasilitas (kanonik) */}
                <Route path={ROUTES.facility} element={<Katalog />} />
                <Route path={ROUTES.facilityAntrean} element={<Antrean />} />
                <Route path={ROUTES.facilityDetail} element={<DetailFasilitas />} />
                <Route path={ROUTES.facilityAjukan} element={<Ajukan />} />
                {/* Alias Indonesia milik agen Modul B (+ /peminjaman). */}
                {facilityRoutes}

                {/* Modul C — Pengaduan (kanonik + alias) */}
                <Route path={`${ROUTES.complaint}/*`} element={<ComplaintRoutes />} />
                <Route path={`${ROUTES.pengaduan}/*`} element={<ComplaintRoutes />} />

                {/* Modul D — Organisasi (kanonik; statis SEBELUM :id) */}
                <Route path={ROUTES.organization} element={<OrganizationList />} />
                <Route path={ROUTES.organizationProposal} element={<ProposalQueue />} />
                <Route path={ROUTES.organizationProkerDetail} element={<ProkerDetail />} />
                <Route path={ROUTES.organizationProkerProposal} element={<ProposalForm />} />
                <Route path={ROUTES.organizationProkerBaru} element={<ProkerForm />} />
                <Route path={ROUTES.organizationDetail} element={<OrganizationDetail />} />
                {/* Alias Indonesia milik agen Modul D. */}
                <Route path={ROUTES.organisasi} element={<OrganizationList />} />
                <Route path={ROUTES.organisasiProposal} element={<ProposalQueue />} />
                <Route path={ROUTES.organisasiProkerDetail} element={<ProkerDetail />} />
                <Route path={ROUTES.organisasiProkerProposal} element={<ProposalForm />} />
                <Route path={ROUTES.organisasiProkerBaru} element={<ProkerForm />} />
                <Route path={ROUTES.organisasiDetail} element={<OrganizationDetail />} />

                {/* Modul E — Event (statis SEBELUM :id) */}
                <Route path={ROUTES.event} element={<EventList />} />
                <Route path={ROUTES.eventBaru} element={<EventCreate />} />
                <Route path={ROUTES.eventPanitia} element={<OrganizerDashboard />} />
                <Route path={ROUTES.eventRegistrations} element={<MyRegistrations />} />
                <Route path={ROUTES.eventCertificates} element={<MyCertificates />} />
                <Route path={ROUTES.eventDetail} element={<EventDetail />} />

                {/* Modul F — Perpustakaan (kanonik + alias Indonesia) */}
                {libraryRoutes}
                {/* Wiring Fase 1 — Beasiswa (C2, setelah Perpustakaan). */}
                {beasiswaRoutes}
                {/* Wiring Fase 1 — Jurusan (F1–F8, dekat Perpustakaan). */}
                {jurusanRoutes}
                {academiaRoutes}
                {/* Wiring Fase 1 — Surat Keterangan (B7, setelah Academia). */}
                {suratRoutes}
                {repositoryRoutes}
                {/* D15 (walkthrough 28 Nov 2026): alias /e-learning → /elearning. */}
                <Route path={ROUTES.elearningAlias} element={<Navigate to={ROUTES.elearning} replace />} />
                {elearningRoutes}
                {/* Wiring Fase 1 — Dokumen (G9/G14/G21/G22, setelah E-Learning). */}
                {dokumenRoutes}

                {/* Direktori Layanan (Core) */}
                <Route path={ROUTES.directory} element={<Directory />} />

                {/* Halaman Admin (read-only, Super Admin saja). */}
                <Route path="/admin" element={<AdminPage />} />
              </Route>
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  )
}
