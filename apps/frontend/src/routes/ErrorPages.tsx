// SuperPNJ — routes/ErrorPages.tsx — halaman error (design-system X-02).
// De-slop: request_id hanya tampil sebagai "Kode laporan" + kalimat helpdesk,
// dan disembunyikan bila 'req_unknown' atau kosong (error_code mentah tidak tampil).
// Pesan memakai `message` dari server apa adanya (Bahasa Indonesia).

import { Link, useLocation } from 'react-router-dom'
import { ApiError } from '@/api/client'
import { tampilKodeLaporan } from '@/lib/format'
import { ROUTES } from '@/lib/routes'

export function ErrorCode({ error }: { error: unknown }) {
  if (!(error instanceof ApiError)) return null
  const requestId = error.requestId
  if (!requestId || requestId === 'req_unknown') return null
  return (
    <>
      <p className="mt-2 font-mono text-sm text-slate-500">Kode laporan: {tampilKodeLaporan(requestId)}</p>
      <p className="mt-1 text-sm text-slate-500">Sebutkan kode ini bila menghubungi layanan bantuan.</p>
    </>
  )
}

/** Blok error generik untuk dipakai di dalam layar (bukan halaman penuh). */
export function ErrorBlock({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  const message =
    error instanceof ApiError ? error.message : 'Terjadi kesalahan. Coba lagi.'
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4">
      <p className="font-medium text-red-800">{message}</p>
      <ErrorCode error={error} />
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 rounded-lg bg-red-700 px-4 py-2 text-base font-medium text-white hover:bg-red-800"
        >
          Coba lagi
        </button>
      ) : null}
    </div>
  )
}

export function NotFoundPage() {
  const location = useLocation()
  return (
    <main className="mx-auto max-w-[1120px] px-6 py-16 text-center">
      <h1 className="text-3xl font-bold">Halaman tidak ditemukan</h1>
      <p className="mt-2 text-slate-600">
        Alamat <code className="font-mono">{location.pathname}</code> tidak ada di SuperPNJ.
        Periksa kembali tautan yang Anda buka.
      </p>
      <p className="mt-6">
        <Link to={ROUTES.dashboard} className="rounded-lg bg-primary-700 px-5 py-3 font-medium text-white">
          Kembali ke Beranda
        </Link>
      </p>
    </main>
  )
}

export function ForbiddenPage() {
  return (
    <main className="mx-auto max-w-[1120px] px-6 py-16 text-center">
      <h1 className="text-3xl font-bold">Tidak punya izin</h1>
      <p className="mt-2 text-slate-600">
        Peran aktif Anda tidak boleh membuka halaman ini. Bila Anda punya peran
        lain, ganti peran aktif dari menu profil — atau hubungi Admin Jurusan.
      </p>
      <p className="mt-6">
        <Link to={ROUTES.dashboard} className="rounded-lg bg-primary-700 px-5 py-3 font-medium text-white">
          Kembali ke Beranda
        </Link>
      </p>
    </main>
  )
}

/** Halaman error penuh (dipakai Error Boundary di main.tsx). */
export function GenericErrorPage({ error, onReset }: { error: unknown; onReset: () => void }) {
  return (
    <main className="mx-auto max-w-[1120px] px-6 py-16 text-center">
      <h1 className="text-3xl font-bold">Terjadi kesalahan</h1>
      <p className="mt-2 text-slate-600">
        {error instanceof ApiError
          ? error.message
          : 'Aplikasi mengalami masalah. Coba muat ulang halaman.'}
      </p>
      <ErrorCode error={error} />
      <div className="mt-6 flex justify-center gap-3">
        <button
          type="button"
          onClick={onReset}
          className="rounded-lg bg-primary-700 px-5 py-3 font-medium text-white"
        >
          Muat ulang halaman
        </button>
        <Link
          to={ROUTES.dashboard}
          className="rounded-lg border border-slate-300 px-5 py-3 font-medium text-slate-700"
        >
          Ke Beranda
        </Link>
      </div>
    </main>
  )
}
