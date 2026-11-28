// Modul Dokumen: detail satu dokumen + ubah/hapus (admin).
// Tautan NULL ditangani jujur: tidak ada tombol unduh/buka — hanya pesan
// bahwa dokumen ini tercatat di katalog dan tautan sumbernya belum tersedia.

import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/client'
import { useAuth } from '@/lib/auth'
import { ROUTES, dokumenUbah } from '@/lib/routes'
import { deleteDokumen, getDokumen } from './api'
import type { Dokumen } from './types'
import { KATEGORI_LABEL, UNIT_LABEL } from './types'
import ConfirmDialog from '../settings/ConfirmDialog'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

export default function DetailDokumen() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { me } = useAuth()
  const isAdmin = me?.role_aktif === 'admin_jurusan' || me?.role_aktif === 'super_admin'
  const isSuperAdmin = me?.role_aktif === 'super_admin'

  const [dokumen, setDokumen] = useState<Dokumen | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [hapusErr, setHapusErr] = useState('')
  const [menghapus, setMenghapus] = useState(false)
  // Dialog konfirmasi in-app (walkthrough 28 Nov 2026: window.confirm
  // auto-dismiss di browser headless → aksi batal diam-diam, pola yang sama
  // seperti tombol "Cabut" kunci API; pakai ConfirmDialog yang sama).
  const [tanyaHapus, setTanyaHapus] = useState(false)

  useEffect(() => {
    if (!id) return
    let alive = true
    setLoading(true)
    getDokumen(id)
      .then((d) => {
        if (alive) setDokumen(d)
      })
      .catch((e: unknown) => {
        if (alive) setError(errMessage(e))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [id])

  async function hapus() {
    if (!id || !dokumen) return
    setHapusErr('')
    setMenghapus(true)
    try {
      await deleteDokumen(id)
      navigate(ROUTES.dokumen)
    } catch (e) {
      setHapusErr(errMessage(e))
      setTanyaHapus(false)
    } finally {
      setMenghapus(false)
    }
  }

  if (loading) return <p className="p-6">Memuat detail dokumen…</p>
  if (error || !dokumen) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
          {error || 'Dokumen tidak ditemukan.'}
        </p>
        <Link to={ROUTES.dokumen} className="mt-4 inline-block underline">
          Kembali ke katalog
        </Link>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl p-6">
      <Link to={ROUTES.dokumen} className="text-sm underline">
        ← Kembali ke katalog
      </Link>
      <h1 className="mt-4 text-2xl font-bold">{dokumen.judul}</h1>
      <p className="mt-1 text-slate-600">
        {KATEGORI_LABEL[dokumen.kategori]} · {UNIT_LABEL[dokumen.unit] ?? dokumen.unit}
        {dokumen.tahun ? ` · ${dokumen.tahun}` : ''}
      </p>

      <dl className="mt-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2">
        <div>
          <dt className="text-sm font-medium text-slate-500">Kategori</dt>
          <dd>{KATEGORI_LABEL[dokumen.kategori]}</dd>
        </div>
        <div>
          <dt className="text-sm font-medium text-slate-500">Unit</dt>
          <dd>{UNIT_LABEL[dokumen.unit] ?? dokumen.unit}</dd>
        </div>
        <div>
          <dt className="text-sm font-medium text-slate-500">Nomor katalog</dt>
          <dd>{dokumen.nomor_dokumen ?? '—'}</dd>
          <p className="text-sm text-slate-500">Nomor ini belum dicek ulang oleh pengelola.</p>
        </div>
        <div>
          <dt className="text-sm font-medium text-slate-500">Tahun</dt>
          <dd>{dokumen.tahun ?? '—'}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-sm font-medium text-slate-500">Tautan sumber</dt>
          <dd>
            {dokumen.tautan ? (
              <a
                href={dokumen.tautan}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-700 underline break-all"
              >
                Buka dokumen asli (tautan eksternal)
              </a>
            ) : (
              'Belum ada tautan sumber — dokumen ini tercatat di katalog, berkas aslinya belum ditautkan.'
            )}
          </dd>
        </div>
      </dl>

      <h2 className="mt-6 text-lg font-semibold">Deskripsi</h2>
      <p className="mt-2 whitespace-pre-wrap text-slate-700">{dokumen.deskripsi}</p>

      {isAdmin ? (
        <div className="mt-6 flex flex-wrap gap-3">
          <Link to={dokumenUbah(dokumen.id)}>
            <Button variant="outline">Ubah dokumen</Button>
          </Link>
          {isSuperAdmin ? (
            <button
              type="button"
              onClick={() => setTanyaHapus(true)}
              disabled={menghapus}
              className="inline-flex h-11 items-center justify-center rounded-lg bg-red-700 px-5 text-base font-medium text-white hover:bg-red-600 disabled:pointer-events-none disabled:opacity-50"
            >
              {menghapus ? 'Menghapus…' : 'Hapus dokumen'}
            </button>
          ) : null}
        </div>
      ) : null}
      {tanyaHapus && dokumen ? (
        <ConfirmDialog
          judul="Hapus dokumen?"
          deskripsi={`Hapus "${dokumen.judul}" dari katalog? Tindakan ini tidak bisa dibatalkan.`}
          labelKonfirmasi="Hapus dokumen"
          sibuk={menghapus}
          onKonfirmasi={() => void hapus()}
          onBatal={() => setTanyaHapus(false)}
        />
      ) : null}
      {hapusErr ? <p className="mt-3 text-sm text-red-700">{hapusErr}</p> : null}
    </div>
  )
}
