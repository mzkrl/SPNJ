// SuperPNJ — routes/event/VerifyCertificate.tsx — UC-06 verifikasi sertifikat
// PUBLIK (tanpa login). Hanya menampilkan nama peserta + nama event + status
// valid — TANPA NIM, TANPA email (§2i butir 4). Rate limit 60/menit/IP ditegakkan
// server (B-14); 429 ditampilkan lewat ApiErrorBox (pesan + "Kode laporan", tanpa error_code mentah).
// 404 yang SAMA untuk kode tidak ada / sudah dicabut: pesan generik
// "tidak ditemukan atau tidak valid" — layar ini TIDAK membedakan keduanya.

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { eventApi } from './api'
import { ApiErrorBox, PageHeader } from './components/EventUi'
import { isKodeVerifikasiFormat, normalizeKodeVerifikasi } from './helpers'
import type { VerifikasiSertifikat } from './types'
import { ROUTES } from '@/lib/routes'

export default function VerifyCertificate() {
  const [params] = useSearchParams()
  const [kode, setKode] = useState(params.get('kode') ?? '')
  const [result, setResult] = useState<VerifikasiSertifikat | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // SEDANG-1 (putaran 11): penjaga auto-submit sekali (StrictMode memanggil
  // efek 2x di dev — tanpa ini ?kode= valid bisa terperiksa dua kali).
  const autoSubmittedRef = useRef(false)

  async function verifyKode(normalized: string) {
    setFormError(null)
    setError(null)
    setResult(null)
    setNotFound(false)
    setBusy(true)
    try {
      const res = await eventApi.verifyCertificate(normalized)
      setResult(res)
    } catch (err) {
      // 404 = kode tidak ada ATAU sudah dicabut — pesan yang sama, tanpa bedakan.
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true)
      } else {
        setError(err)
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const normalized = normalizeKodeVerifikasi(kode)
    if (!isKodeVerifikasiFormat(normalized)) {
      setFormError('Format kode: SUPERPNJ-XXXX-XXXX (4 huruf atau angka, 2 kelompok).')
      return
    }
    await verifyKode(normalized)
  }

  // SEDANG-1 (putaran 11): tautan dari "Sertifikat saya" membawa ?kode= —
  // periksa sekali otomatis agar hasil tampil tanpa klik "Periksa" kedua.
  // Hanya bila format kode valid; kode tidak valid dibiarkan untuk dikoreksi
  // manual. Ketikan manual tidak pernah memicu efek ini (hanya ?kode= awal).
  useEffect(() => {
    if (autoSubmittedRef.current) return
    const fromQuery = normalizeKodeVerifikasi(params.get('kode') ?? '')
    if (!isKodeVerifikasiFormat(fromQuery)) return
    autoSubmittedRef.current = true
    void verifyKode(fromQuery)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <main className="mx-auto max-w-2xl px-6 py-8">
      <Link to={ROUTES.event} className="text-base text-primary-700 hover:underline">← Kembali ke daftar event</Link>
      <div className="mt-4">
        <PageHeader title="Verifikasi sertifikat" desc="Periksa keaslian sertifikat SuperPNJ — tanpa login. Yang ditampilkan hanya nama peserta, nama event, dan status keasliannya." />
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-5">
        <label className="block text-base font-medium text-slate-700">
          Kode verifikasi
          <input
            value={kode}
            onChange={(e) => setKode(e.target.value.toUpperCase())}
            className="mt-1 block h-12 w-full rounded-lg border border-slate-300 px-3 font-mono text-lg tracking-wider"
            placeholder="SUPERPNJ-XXXX-XXXX"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        {formError ? <p role="alert" className="mt-3 text-base text-red-700">{formError}</p> : null}
        <Button type="submit" className="mt-4" disabled={busy}>
          {busy ? 'Memeriksa…' : 'Periksa'}
        </Button>
        <p className="mt-3 text-sm text-slate-500">Halaman publik — tidak meminta NIM, email, atau data pribadi lainnya.</p>
      </form>

      <div className="mt-6">
        {error ? <ApiErrorBox error={error} /> : null}
        {notFound ? (
          <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-5">
            <h2 className="text-lg font-semibold text-red-800">Kode tidak ditemukan</h2>
            <p className="mt-1 text-base text-red-700">Kode tidak ditemukan atau sudah dicabut. Periksa kembali ketikan Anda.</p>
          </div>
        ) : null}
        {result ? (
          <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-5">
            <h2 className="text-lg font-semibold text-emerald-900">{result.valid ? 'Sertifikat asli ✓' : 'Sertifikat tidak berlaku'}</h2>
            {result.valid ? (
              <dl className="mt-3 space-y-2 text-base text-emerald-900">
                <div>
                  <dt className="text-slate-600">Nama peserta</dt>
                  <dd className="font-medium">{result.nama_peserta ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-slate-600">Nama event</dt>
                  <dd className="font-medium">{result.nama_event ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-slate-600">Kode verifikasi</dt>
                  <dd><code className="font-mono">{result.kode_verifikasi}</code></dd>
                </div>
              </dl>
            ) : (
              <p className="mt-1 text-base text-emerald-900">Kode ini sudah tidak berlaku.</p>
            )}
          </div>
        ) : null}
      </div>
    </main>
  )
}
