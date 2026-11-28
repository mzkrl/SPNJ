// SuperPNJ — routes/event/MyCertificates.tsx — E11 sertifikat saya + E13
// unduh PDF (E-04 langkah 4). Sertifikat hanya ada untuk registrasi `hadir`
// (gerbang dua lapis §2i butir 3) — layar ini tidak pernah "menerbitkan"
// sendiri, hanya menampilkan yang sudah terbit + mengunduh via streaming
// backend. Unduh gagal → pesan + "Kode laporan" (request_id via tampilKodeLaporan di ApiErrorBox).

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ROLE_LABELS, useAuth } from '@/lib/auth'
import type { Role } from '@superpnj/shared'
import { eventApi } from './api'
import { ApiErrorBox, PageHeader } from './components/EventUi'
import { formatWaktu, sertifikatEventName } from './helpers'
import type { Sertifikat } from './types'
import { ROUTES, verifyKode } from '@/lib/routes'

export type SertifikatView = 'milik-saya' | 'panitia' | 'diblokir-peran' | 'belum-login'

/**
 * Keputusan tampilan /event/sertifikat per peran (putaran perbaikan 2):
 * mahasiswa -> sertifikat sendiri (/sertifikat/me); panitia + Super Admin ->
 * sertifikat event yang diselenggarakan (/sertifikat/panitia); peran lain ->
 * pesan peran yang jelas, TANPA memanggil API (dulu semua peran non-mahasiswa
 * menembak /me dan mendapat error merah mentah 403). Belum login -> jalur
 * lama (myCertificates) supaya loading auth tidak menampilkan pesan blokir.
 */
export function sertifikatViewForRole(role: Role | undefined): SertifikatView {
  if (!role) return 'belum-login'
  if (role === 'panitia_event' || role === 'super_admin') return 'panitia'
  if (role === 'mahasiswa') return 'milik-saya'
  return 'diblokir-peran'
}

export default function MyCertificates() {
  const { me } = useAuth()
  const [certs, setCerts] = useState<Sertifikat[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [actionError, setActionError] = useState<unknown>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  // Peran yang boleh membuka halaman ini — selain itu tampilkan pesan peran
  // yang jelas TANPA memanggil API (putaran perbaikan 2): sebelumnya semua
  // peran non-mahasiswa menembak /sertifikat/me dan mendapat error merah
  // mentah "Tidak punya izin: peran … tidak berhak".
  const role = me?.role_aktif
  const view = sertifikatViewForRole(role)
  const isOrganizerView = view === 'panitia'
  const isBlockedRole = view === 'diblokir-peran'

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      if (view === 'panitia') {
        setCerts(await eventApi.myOrganizerCertificates())
      } else if (view === 'diblokir-peran') {
        setCerts([])
      } else {
        setCerts(await eventApi.myCertificates())
      }
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [view])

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
        <PageHeader
          title={isOrganizerView ? 'Sertifikat event saya' : 'Sertifikat saya'}
          desc={
            isOrganizerView
              ? 'Sertifikat yang terbit untuk peserta event yang Anda selenggarakan.'
              : 'Sertifikat hanya terbit untuk kehadiran yang tercatat (registrasi berstatus hadir).'
          }
        />
      </div>
      {actionError ? <div className="mb-4"><ApiErrorBox error={actionError} /></div> : null}
      {isBlockedRole ? (
        <p className="rounded-xl border border-amber-300 bg-amber-50 p-6 text-base text-amber-900">
          Halaman ini untuk peserta dan panitia event. Peran Anda saat ini ({role ? ROLE_LABELS[role] : 'tidak diketahui'}) tidak memiliki sertifikat di SuperPNJ — sertifikat hanya diterbitkan untuk peserta yang tercatat hadir, dan panitia melihat sertifikat event yang diselenggarakannya.
        </p>
      ) : error ? <ApiErrorBox error={error} /> : null}
      {isBlockedRole ? null : loading ? (
        <p className="text-base text-slate-600" aria-live="polite">Memuat sertifikat Anda…</p>
      ) : certs.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-base text-slate-600">
          {isOrganizerView
            ? 'Belum ada sertifikat untuk event Anda. Sertifikat terbit otomatis setelah acara ditutup — hanya untuk peserta yang tercatat hadir.'
            : 'Belum ada sertifikat. Sertifikat terbit otomatis setelah acara ditutup — hanya untuk peserta yang tercatat hadir.'}
          {' '}Cek status kehadiran di <Link to={ROUTES.eventRegistrations} className="font-medium text-primary-700 hover:underline">Pendaftaran saya</Link>.
        </p>
      ) : (
        <ul className="space-y-4">
          {certs.map((cert) => (
            <li key={cert.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-slate-900">{sertifikatEventName(cert)}</h2>
              {isOrganizerView && (cert.nama_peserta ?? cert.nama_peserta_snapshot) ? (
                <p className="mt-1 text-base text-slate-600">Peserta: {cert.nama_peserta ?? cert.nama_peserta_snapshot}</p>
              ) : null}
              <p className="mt-1 text-base text-slate-600">Diterbitkan {formatWaktu(cert.diterbitkan_at)}</p>
              <p className="mt-1 text-base text-slate-600">
                Kode verifikasi: <code className="font-mono text-base text-slate-900">{cert.kode_verifikasi}</code>
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button onClick={() => void handleDownload(cert)} disabled={busyId === cert.id}>
                  {busyId === cert.id ? 'Mengunduh…' : 'Unduh PDF'}
                </Button>
                <Link to={verifyKode(cert.kode_verifikasi)} className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-5 text-base font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50">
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
