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
import { AppShell } from '@/components/layout'
import { ForbiddenPage, NotFoundPage } from '@/routes/ErrorPages'
import { facilityRoutes } from '@/routes/facility/facilityRoutes'

const Login = lazy(() => import('@/routes/Login'))
const Dashboard = lazy(() => import('@/routes/Dashboard'))
const Calendar = lazy(() => import('@/routes/Calendar'))
const Profile = lazy(() => import('@/routes/Profile'))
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
            <Route path="/login" element={<Login />} />
            <Route path="/attend" element={<AttendPage />} />
            <Route path="/verify/:code" element={<Verify />} />
            <Route path="/verify" element={<VerifyCertificate />} />
            <Route path="/status" element={<Status />} />
            <Route path="/forbidden" element={<ForbiddenPage />} />
            {/* Probe Sprint 0 (FE <-> BE) — dipertahankan sampai Dashboard stabil. */}
            <Route path="/health" element={<HealthPage />} />

            <Route path="/" element={<Navigate to="/dashboard" replace />} />

            {/* --- Terproteksi: wajib login, di dalam App Shell --- */}
            <Route element={<RequireAuth />}>
              <Route element={<AppShell />}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/calendar" element={<Calendar />} />
                <Route path="/profile" element={<Profile />} />

                {/* Modul A — Akademik */}
                <Route path="/academic" element={<JadwalPage />} />
                <Route path="/academic/jadwal" element={<JadwalPage />} />
                <Route path="/academic/kalender" element={<KalenderPage />} />
                <Route path="/academic/jadwal/:id/ubah" element={<UbahJadwalPage />} />
                <Route path="/academic/kelas/:kelasId" element={<KelasDetailPage />} />

                {/* Modul B — Fasilitas (kanonik) */}
                <Route path="/facility" element={<Katalog />} />
                <Route path="/facility/antrean" element={<Antrean />} />
                <Route path="/facility/:id" element={<DetailFasilitas />} />
                <Route path="/facility/:id/ajukan" element={<Ajukan />} />
                {/* Alias Indonesia milik agen Modul B (+ /peminjaman). */}
                {facilityRoutes}

                {/* Modul C — Pengaduan (kanonik + alias) */}
                <Route path="/complaint/*" element={<ComplaintRoutes />} />
                <Route path="/pengaduan/*" element={<ComplaintRoutes />} />

                {/* Modul D — Organisasi (kanonik; statis SEBELUM :id) */}
                <Route path="/organization" element={<OrganizationList />} />
                <Route path="/organization/proposal" element={<ProposalQueue />} />
                <Route path="/organization/proker/:prokerId" element={<ProkerDetail />} />
                <Route path="/organization/proker/:prokerId/proposal" element={<ProposalForm />} />
                <Route path="/organization/:id/proker/baru" element={<ProkerForm />} />
                <Route path="/organization/:id" element={<OrganizationDetail />} />
                {/* Alias Indonesia milik agen Modul D. */}
                <Route path="/organisasi" element={<OrganizationList />} />
                <Route path="/organisasi/proposal" element={<ProposalQueue />} />
                <Route path="/organisasi/proker/:prokerId" element={<ProkerDetail />} />
                <Route path="/organisasi/proker/:prokerId/proposal" element={<ProposalForm />} />
                <Route path="/organisasi/:id/proker/baru" element={<ProkerForm />} />
                <Route path="/organisasi/:id" element={<OrganizationDetail />} />

                {/* Modul E — Event (statis SEBELUM :id) */}
                <Route path="/event" element={<EventList />} />
                <Route path="/event/baru" element={<EventCreate />} />
                <Route path="/event/panitia" element={<OrganizerDashboard />} />
                <Route path="/event/registrasi" element={<MyRegistrations />} />
                <Route path="/event/sertifikat" element={<MyCertificates />} />
                <Route path="/event/:id" element={<EventDetail />} />
              </Route>
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  )
}
