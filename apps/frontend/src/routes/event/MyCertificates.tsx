// SuperPNJ — routes/event/MyCertificates.tsx — E11 sertifikat saya + E13
// unduh PDF (E-04 langkah 4). Sertifikat hanya ada untuk registrasi `hadir`
// (gerbang dua lapis §2i butir 3) — layar ini tidak pernah "menerbitkan"
// sendiri, hanya menampilkan yang sudah terbit + mengunduh via streaming
// backend. Unduh gagal → pesan + "Kode laporan" (request_id via tampilKodeLaporan di ApiErrorBox).

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { eventApi } from './api'
import { ApiErrorBox, PageHeader } from './components/EventUi'
import { formatWaktu, sertifikatEventName } from './helpers'
import type { Sertifikat } from './types'
import { ROUTES } from '@/lib/routes'

export default function MyCertificates() {
  const [certs, setCerts] = useState<Sertifikat[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [actionError, setActionError] = useState<unknown>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setCerts(await eventApi.myCertificates())
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function handleDownload(cert: Sertifikat) {
    setBusyId(cert.id)
    setActionError(null)
    try {
      await eventApi.downloadCertificate(cert)
    } catch (e) {
      setActionError(e)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-8">
      <Link to={ROUTES.event} className="text-base text-primary-700 hover:underline">← Kembali ke daftar event</Link>
      <div className="mt-4">
        <PageHeader title="Sertifikat saya" desc="Sertifikat hanya terbit untuk kehadiran yang tercatat (registrasi berstatus hadir)." />
      </div>
      {actionError ? <div className="mb-4"><ApiErrorBox error={actionError} /></div> : null}
      {error ? <ApiErrorBox error={error} /> : null}
      {loading ? (
        <p className="text-base text-slate-600" aria-live="polite">Memuat sertifikat Anda…</p>
      ) : certs.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-base text-slate-600">
          Belum ada sertifikat. Sertifikat terbit otomatis setelah acara ditutup — hanya untuk peserta yang tercatat hadir.
          Cek status kehadiran di <Link to={ROUTES.eventRegistrations} className="font-medium text-primary-700 hover:underline">Pendaftaran saya</Link>.
        </p>
      ) : (
        <ul className="space-y-4">
          {certs.map((cert) => (
            <li key={cert.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-slate-900">{sertifikatEventName(cert)}</h2>
              <p className="mt-1 text-base text-slate-600">Diterbitkan {formatWaktu(cert.diterbitkan_at)}</p>
              <p className="mt-1 text-base text-slate-600">
                Kode verifikasi: <code className="font-mono text-base text-slate-900">{cert.kode_verifikasi}</code>
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button onClick={() => void handleDownload(cert)} disabled={busyId === cert.id}>
                  {busyId === cert.id ? 'Mengunduh…' : 'Unduh PDF'}
                </Button>
                <Link to={`${ROUTES.verify}?kode=${encodeURIComponent(cert.kode_verifikasi)}`} className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-5 text-base font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50">
                  Periksa kode ini
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
