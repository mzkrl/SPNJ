// SuperPNJ — routes/Profile.tsx — profil + ganti peran + keluar (UC-05).
// Target bottom nav "Profil" (design-system §3.0). Peran aktif diganti lewat
// POST /api/v1/auth/switch-role — hanya ke peran yang dimiliki; bila tidak
// dimiliki server mengembalikan 403 dan ditampilkan apa adanya + Kode req.

import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError } from '@/api/client'
import { ROLE_LABELS, useAuth } from '@/lib/auth'
import { ROUTES } from '@/lib/routes'

export default function Profile() {
  const { me, switchRole, logout } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (!me) return null

  const owned = me.peran_dimiliki.length > 0 ? me.peran_dimiliki : [me.role_aktif]

  return (
    <div className="max-w-xl">
      <div className="flex items-center gap-4">
        <span
          aria-hidden
          className="flex h-16 w-16 items-center justify-center rounded-full bg-primary-100 text-2xl font-semibold text-primary-700"
        >
          {me.nama.charAt(0).toUpperCase()}
        </span>
        <div>
          <h2 className="text-2xl font-bold">{me.nama}</h2>
          <p className="text-slate-600">{me.email}</p>
          {me.profil?.nim ? <p className="text-slate-600">NIM {me.profil.nim}</p> : null}
          {me.profil?.kelas ? <p className="text-slate-600">Kelas {me.profil.kelas}</p> : null}
        </div>
      </div>

      <section className="mt-8 rounded-xl border border-slate-200 p-4">
        <h3 className="font-semibold">Peran aktif</h3>
        <p className="mt-1 text-slate-600">Peran aktif Anda: {ROLE_LABELS[me.role_aktif]}</p>
        {owned.length > 1 ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {owned.map((role) => (
              <button
                key={role}
                type="button"
                disabled={busy || role === me.role_aktif}
                onClick={async () => {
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
                className={`rounded-full px-4 py-2 text-base font-medium ${
                  role === me.role_aktif
                    ? 'bg-primary-700 text-white'
                    : 'border border-slate-300 text-slate-700 hover:bg-slate-100'
                } disabled:opacity-50`}
              >
                {ROLE_LABELS[role]}
              </button>
            ))}
          </div>
        ) : (
          <p className="mt-3 font-medium text-primary-700">{ROLE_LABELS[me.role_aktif]}</p>
        )}
        {error ? (
          <p role="alert" className="mt-3 text-red-700">
            {error}
          </p>
        ) : null}
      </section>

      {/* Wiring Fase 1 — Kunci API (di bawah "Peran aktif", sebelum Keluar). */}
      <section className="mt-6 rounded-xl border border-slate-200 p-4">
        <h3 className="font-semibold">Kunci API</h3>
        <p className="mt-1 text-slate-600">
          Buat kunci untuk program atau automasi kamu sendiri.
        </p>
        <Link
          to={ROUTES.settingsApiKeys}
          className="mt-3 inline-block rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700 hover:bg-slate-100"
        >
          Kelola Kunci API
        </Link>
      </section>

      <button
        type="button"
        onClick={async () => {
          await logout()
          navigate(ROUTES.login)
        }}
        className="mt-6 rounded-lg border border-red-300 px-5 py-3 font-medium text-red-700 hover:bg-red-50"
      >
        Keluar
      </button>
    </div>
  )
}
