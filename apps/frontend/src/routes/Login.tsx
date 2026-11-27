// SuperPNJ — routes/Login.tsx — halaman login (UC-01).
// POST /api/v1/auth/login (C01) → cookie __Host-sid diset server; frontend
// TIDAK PERNAH menyimpan token. Pesan error login SAMA untuk email tidak ada
// dan password salah (401 generik, panduan §2c) — tampilkan apa adanya +
// "Kode: req_…" bila ada. details[] menandai field form yang salah.

import { useEffect, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '@/api/client'
import { useAuth } from '@/lib/auth'
import { formatDurasi } from '@/lib/format'

export default function Login() {
  const { login, me } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/dashboard'

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)

  // Sudah login (mis. buka /login langsung) → kembali ke halaman asal.
  useEffect(() => {
    if (me) navigate(from, { replace: true })
  }, [me, from, navigate])

  const fieldError = (field: string) =>
    error?.details?.find((d) => d.field === field)?.issue

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await login(email.trim(), password)
      navigate(from, { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'INTERNAL_ERROR', 'req_unknown', 'Terjadi kesalahan'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10">
      <h1 className="text-3xl font-bold text-primary-700">SuperPNJ</h1>
      <p className="mt-1 text-slate-600">Satu Portal untuk Semua Urusan Kampus.</p>

      <form onSubmit={onSubmit} className="mt-8 space-y-5" noValidate>
        <div>
          <label htmlFor="login-email" className="mb-1 block font-medium">
            Email
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={Boolean(fieldError('email'))}
            className="h-12 w-full rounded-lg border border-slate-300 px-3 text-base focus:outline-2 focus:outline-primary-700"
          />
          {fieldError('email') ? (
            <p className="mt-1 text-sm text-red-700">{fieldError('email')}</p>
          ) : null}
        </div>
        <div>
          <label htmlFor="login-password" className="mb-1 block font-medium">
            Kata sandi
          </label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={Boolean(fieldError('password'))}
            className="h-12 w-full rounded-lg border border-slate-300 px-3 text-base focus:outline-2 focus:outline-primary-700"
          />
          {fieldError('password') ? (
            <p className="mt-1 text-sm text-red-700">{fieldError('password')}</p>
          ) : null}
        </div>

        {error ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4">
            <p className="font-medium text-red-800">{error.message}</p>
            {error.requestId && error.requestId !== 'req_unknown' ? (
              <>
                <p className="mt-1 font-mono text-sm text-slate-500">Kode laporan: {error.requestId}</p>
                <p className="mt-1 text-sm text-slate-500">Sebutkan kode ini bila menghubungi layanan bantuan.</p>
              </>
            ) : null}
            {error.code === 'RATE_LIMITED' && error.retryAfter ? (
              <p className="mt-1 text-sm text-red-700">
                Terlalu banyak percobaan. Coba lagi setelah {formatDurasi(error.retryAfter)}.
              </p>
            ) : null}
          </div>
        ) : null}

        <button
          type="submit"
          disabled={busy}
          className="h-12 w-full rounded-lg bg-primary-700 text-base font-medium text-white hover:bg-primary-600 disabled:opacity-50"
        >
          {busy ? 'Memeriksa…' : 'Masuk'}
        </button>
      </form>

      <p className="mt-6 text-sm text-slate-500">
        Gunakan akun demo yang diberikan panitia. Akun demo dinonaktifkan setelah
        final bila tautan demo tetap hidup.
      </p>
    </main>
  )
}
