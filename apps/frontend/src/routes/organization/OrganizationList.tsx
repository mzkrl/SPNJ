// SuperPNJ — routes/organization/OrganizationList.tsx — D-01 Direktori Organisasi.
// Alur D-01 (baca): daftar ormawa + filter jenis + pencarian. Klik kartu → detail.
// Endpoint D01: GET /api/v1/organisasi?jenis=&jurusan=
// Pola daftar design-system §3.2: judul + pencarian + filter chip, kartu bisa diklik.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '@/api/client'
import { listOrganisasi } from './api'
import { EmptyState, ErrorBox, LoadingSkeleton, ORGANISASI_JENIS } from './helpers'
import type { Organisasi, OrganisasiJenis } from './types'
import { ORGANISASI_JENIS_LABEL } from './types'
import { organisasiDetail } from '@/lib/routes'

export default function OrganizationList() {
  const [items, setItems] = useState<Organisasi[]>([])
  const [total, setTotal] = useState(0)
  const [jenis, setJenis] = useState<OrganisasiJenis | ''>('')
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await listOrganisasi({ jenis })
      setItems(res.data)
      setTotal(res.meta?.total ?? res.data.length)
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [jenis])

  useEffect(() => {
    void load()
  }, [load])

  // Pencarian nama/jurusan dilakukan di sisi klien (D01 tidak punya param `q`).
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (!needle) return items
    return items.filter((o) => `${o.nama} ${o.jurusan ?? ''}`.toLowerCase().includes(needle))
  }, [items, q])

  return (
    <main className="mx-auto max-w-5xl px-4 py-6">
      <h1 className="text-2xl font-bold text-slate-900">Organisasi</h1>
      <p className="mt-1 text-slate-600">
        Direktori organisasi mahasiswa PNJ — MPM (Majelis Permusyawaratan Mahasiswa), BEM (Badan
        Eksekutif Mahasiswa), HMJ (Himpunan Mahasiswa Jurusan), UKM (Unit Kegiatan Mahasiswa), KSM
        (Kelompok Studi Mahasiswa), BO (Badan Otonom), dan SMPK (Senat Mahasiswa Program Khusus).
        Pilih satu ormawa untuk melihat anggota, struktur, dan prokernya.
      </p>

      <div className="mt-4">
        <label htmlFor="cari-ormawa" className="mb-1 block text-sm font-medium text-slate-900">
          Cari ormawa
        </label>
        <input
          id="cari-ormawa"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Nama ormawa atau jurusan…"
          className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700"
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filter jenis organisasi">
        <button
          type="button"
          onClick={() => setJenis('')}
          aria-pressed={jenis === ''}
          className={`rounded-full border px-3 py-1.5 text-sm font-medium ${
            jenis === '' ? 'border-primary-700 bg-primary-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          Semua
        </button>
        {ORGANISASI_JENIS.map((j) => (
          <button
            key={j}
            type="button"
            title={ORGANISASI_JENIS_LABEL[j]}
            onClick={() => setJenis(j)}
            aria-pressed={jenis === j}
            className={`rounded-full border px-3 py-1.5 text-sm font-medium ${
              jenis === j ? 'border-primary-700 bg-primary-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {ORGANISASI_JENIS_LABEL[j] ?? j}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {loading ? (
          <LoadingSkeleton label="Memuat direktori organisasi…" />
        ) : error ? (
          <ErrorBox error={error} onRetry={() => void load()} />
        ) : filtered.length === 0 ? (
          <EmptyState>
            {error instanceof ApiError && error.code === 'NOT_FOUND' ? (
              <>Belum ada organisasi yang terdaftar.</>
            ) : (
              <>Tidak ada ormawa yang cocok dengan pencarian{jenis ? ` dan jenis ${ORGANISASI_JENIS_LABEL[jenis] ?? jenis}` : ''}.</>
            )}
          </EmptyState>
        ) : (
          <>
            <p className="mb-3 text-sm text-slate-600">
              Menampilkan {filtered.length} dari {total} organisasi.
            </p>
            <ul className="grid gap-4 sm:grid-cols-2">
              {filtered.map((o) => (
                <li key={o.id}>
                  <Link
                    to={organisasiDetail(o.id)}
                    className="block h-full rounded-xl border border-slate-200 bg-white p-4 hover:border-primary-700 focus-visible:outline-2 focus-visible:outline-primary-700"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-base font-semibold text-slate-900">{o.nama}</h2>
                      <span
                        title={ORGANISASI_JENIS_LABEL[o.jenis]}
                        className="shrink-0 rounded-full bg-blue-100 px-2.5 py-1 text-sm font-medium text-blue-800"
                      >
                        {ORGANISASI_JENIS_LABEL[o.jenis] ?? o.jenis}
                      </span>
                    </div>
                    {o.jurusan ? <p className="mt-1 text-sm text-slate-600">{o.jurusan}</p> : null}
                    {o.deskripsi ? <p className="mt-2 line-clamp-2 text-sm text-slate-600">{o.deskripsi}</p> : null}
                    {typeof o.jumlah_anggota_aktif === 'number' ? (
                      <p className="mt-2 text-sm text-slate-600">{o.jumlah_anggota_aktif} anggota aktif</p>
                    ) : null}
                    <p className="mt-2 text-sm font-medium text-primary-700">Lihat detail →</p>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </main>
  )
}
