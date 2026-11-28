// SuperPNJ — routes/Verify.tsx — verifikasi sertifikat PUBLIK (UC-06).
// Route: /verify/:code — tautan langsung dari sertifikat PDF / QR.
// GET /api/v1/verify/certificate/{kode} (publik, tanpa login, read-only).
// Hanya menampilkan nama peserta + nama event + status valid — TANPA NIM,
// TANPA email (panduan §2i butir 4). 404 yang SAMA untuk kode tidak ada /
// sudah dicabut: pesan generik, tidak membedakan keduanya. Error menampilkan
// "Kode laporan: …" tanpa prefiks req_ (tampilKodeLaporan, panduan §4.2).
// Versi form (ketik kode) ada di modul Event
// (/verify) — halaman ini untuk tautan langsung berkode.

import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError, api } from '@/api/client'
import type { CertificateVerification } from '@/api/types'
import { ErrorBlock } from './ErrorPages'
import { ROUTES } from '@/lib/routes'

export default function Verify() {
  const { code } = useParams<{ code: string }>()
  const [result, setResult] = useState<CertificateVerification | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!code) {
      setLoading(false)
      return
    }
    let cancelled = false
    api
      .getData<CertificateVerification>(`/api/v1/verify/certificate/${encodeURIComponent(code)}`)
      .then((r) => {
        if (!cancelled) setResult(r)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof ApiError ? e : null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [code])

  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <h1 className="text-2xl font-bold">Verifikasi Sertifikat</h1>
      <p className="mt-1 font-mono text-slate-500">{code ?? '—'}</p>

      {loading ? (
        <div className="mt-6 h-32 animate-pulse rounded-xl bg-slate-100" aria-busy="true" aria-label="Memeriksa sertifikat" />
      ) : error ? (
        <div className="mt-6">
          <ErrorBlock
            error={
              error.status === 404
                ? new ApiError(404, 'NOT_FOUND', error.requestId, 'Sertifikat tidak ditemukan atau tidak berlaku.')
                : error
            }
          />
        </div>
      ) : result ? (
        <div className="mt-6 rounded-xl border border-slate-200 p-6">
          <p
            className={`inline-flex rounded-full px-3 py-1 text-sm font-medium ${
              result.valid ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
            }`}
          >
            {result.valid ? 'Sertifikat asli ✓' : 'Sertifikat tidak berlaku'}
          </p>
          <dl className="mt-4 space-y-3">
            <div>
              <dt className="text-sm text-slate-500">Nama peserta</dt>
              <dd className="text-lg font-medium">{result.nama_peserta ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-sm text-slate-500">Event</dt>
              <dd className="text-lg font-medium">{result.nama_event ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-sm text-slate-500">Status</dt>
              <dd className="text-lg font-medium">{result.valid ? 'Asli' : 'Tidak berlaku'}</dd>
            </div>
          </dl>
        </div>
      ) : null}

      <p className="mt-8 text-sm text-slate-500">
        Halaman ini hanya menampilkan nama peserta dan nama event — tanpa NIM
        dan tanpa email.{' '}
        <Link to={ROUTES.login} className="font-medium text-primary-700 underline">
          Masuk ke SuperPNJ
        </Link>
      </p>
    </main>
  )
}
