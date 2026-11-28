// B-01 — Katalog Fasilitas + filter (UC-15, design-system B-01 P0).
// Kartu per fasilitas: foto (streaming backend), kode, jenis, gedung,
// kapasitas, status. Fasilitas nonaktif/maintenance ditandai tidak bisa dipinjam.

import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ROLE_LABELS, useAuth } from '@/lib/auth'
import { listFasilitas, FacilityApiError } from './api'
import type { Fasilitas } from './types'
import { formatGedung } from './format'
import { formatJumlahOrang } from '@/lib/format'
import { ErrorAlert, FacilityPhoto, FasilitasStatusBadge, JENIS_LABEL, PageShell, toApiError } from './ui'
import { ROUTES, fasilitasAjukan, fasilitasDetail } from '@/lib/routes'

/** Nilai `jenis` yang sah di query string (selain itu diabaikan). */
const JENIS_VALID = ['lab', 'ruang_kelas', 'aula', 'perangkat'] as const

export default function KatalogFasilitas() {
  const { me } = useAuth()
  // Role-gating (walkthrough 28 Nov 2026 defect #8/D4/D8/D13/D14): backend
  // peminjaman hanya mengizinkan mahasiswa + super_admin (Ajukan.tsx gate +
  // facility/routes.ts PEMINJAM). Jangan tawarkan tombol yang baru ditolak di
  // halaman gate sesudah klik. me null (auth belum termuat) = jangan gate dulu.
  const bisaMengajukan = !me || me.role_aktif === 'mahasiswa' || me.role_aktif === 'super_admin'
  const [items, setItems] = useState<Fasilitas[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<FacilityApiError | null>(null)
  // Wiring Fase 1 §16 (G11 The Venue): baca `?jenis=aula` dari URL supaya
  // deep-link Direktori Layanan memfilter katalog. Nilai awal diambil sekali
  // dari query string; sesudahnya dropdown yang mengendalikan (state lokal).
  const [searchParams] = useSearchParams()
  const jenisAwal = searchParams.get('jenis') ?? ''
  const [jenis, setJenis] = useState(
    (JENIS_VALID as readonly string[]).includes(jenisAwal) ? jenisAwal : '',
  )
  const [status, setStatus] = useState('')
  const [gedung, setGedung] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setItems(await listFasilitas({ jenis: jenis || undefined, status: status || undefined, gedung: gedung || undefined }))
    } catch (e) {
      setError(toApiError(e))
    } finally {
      setLoading(false)
    }
  }, [jenis, status, gedung])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <PageShell
      title="Fasilitas"
      subtitle="Katalog ruangan dan perangkat yang bisa dipinjam — pilih fasilitas untuk melihat ketersediaan per jam."
      actions={
        <Link to={ROUTES.peminjaman}>
          <Button variant="outline">Peminjaman Saya</Button>
        </Link>
      }
    >
      <form
        className="flex flex-wrap gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void load()
        }}
      >
        <label className="flex flex-col gap-1 text-sm font-medium">
          Jenis
          <select value={jenis} onChange={(e) => setJenis(e.target.value)} className="h-11 rounded-lg border border-slate-300 bg-white px-3">
            <option value="">Semua jenis</option>
            <option value="lab">Lab</option>
            <option value="ruang_kelas">Ruang Kelas</option>
            <option value="aula">Aula</option>
            <option value="perangkat">Perangkat</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="h-11 rounded-lg border border-slate-300 bg-white px-3">
            <option value="">Semua status</option>
            <option value="tersedia">Tersedia</option>
            <option value="maintenance">Perawatan</option>
            <option value="nonaktif">Nonaktif</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Gedung
          <input
            value={gedung}
            onChange={(e) => setGedung(e.target.value)}
            placeholder="mis. TIK"
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          />
        </label>
        <span className="flex items-end">
          <Button type="submit">Terapkan filter</Button>
        </span>
      </form>

      <div className="mt-6" aria-live="polite">
        {loading ? (
          <p>Memuat katalog…</p>
        ) : error ? (
          <ErrorAlert error={error} onRetry={() => void load()} />
        ) : items.length === 0 ? (
          <p className="text-slate-600">Tidak ada fasilitas yang cocok dengan filter.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((f) => {
              const bisaDipinjam = f.status === 'tersedia'
              return (
                <li key={f.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <FacilityPhoto fotoUrl={f.foto_url} nama={f.nama} className="h-44 w-full" />
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-lg font-semibold">{f.nama}</h2>
                      <FasilitasStatusBadge status={f.status} />
                    </div>
                    <p className="mt-1 text-sm text-slate-600">
                      {JENIS_LABEL[f.jenis] ?? 'Jenis tidak diketahui'} · {f.kode}
                      {f.gedung ? ` · ${formatGedung(f.gedung)}` : ''} · {(f.kode === 'AULA-VENUE' || f.kode === 'AULA-01') ? `Kapasitas ±${formatJumlahOrang(f.kapasitas)}` : `Kapasitas ${formatJumlahOrang(f.kapasitas)}`}
                    </p>
                    {f.deskripsi ? <p className="mt-2 text-slate-700">{f.deskripsi}</p> : null}
                    {!bisaDipinjam ? (
                      <p className="mt-2 text-sm font-medium text-amber-700">
                        {f.status === 'maintenance' ? 'Perawatan — tidak bisa dipinjam.' : 'Nonaktif — tidak bisa dipinjam.'}
                      </p>
                    ) : null}
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Link to={fasilitasDetail(f.id)}>
                        <Button variant="outline" size="sm">
                          Lihat ketersediaan
                        </Button>
                      </Link>
                      {bisaDipinjam && bisaMengajukan ? (
                        <Link to={fasilitasAjukan(f.id)}>
                          <Button size="sm">Ajukan peminjaman</Button>
                        </Link>
                      ) : bisaDipinjam ? (
                        <span className="flex flex-col gap-1">
                          <Button size="sm" disabled>
                            Ajukan peminjaman
                          </Button>
                          <span className="text-xs text-slate-600">
                            Peminjaman fasilitas hanya untuk mahasiswa — kamu masuk sebagai{' '}
                            {me ? ROLE_LABELS[me.role_aktif] : 'Tidak diketahui'}.
                          </span>
                        </span>
                      ) : null}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </PageShell>
  )
}
