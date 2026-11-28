// Modul H — Repository: detail satu karya + unduh PDF + kurasi (admin).

import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { ROUTES } from '@/lib/routes'
import { getKarya, getUnduhUrl, kurasiKarya } from './api'
import type { KaryaIlmiah } from './types'
import { JENIS_LABEL, STATUS_KARYA_LABEL } from './types'
import { ApiError } from '@/api/client'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

export default function DetailKarya() {
  const { id } = useParams()
  const { me } = useAuth()
  const isAdmin = me?.role_aktif === 'admin_jurusan' || me?.role_aktif === 'super_admin'

  const [karya, setKarya] = useState<KaryaIlmiah | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [unduhMsg, setUnduhMsg] = useState('')
  const [unduhErr, setUnduhErr] = useState('')
  const [mengunduh, setMengunduh] = useState(false)
  const [kurasiMsg, setKurasiMsg] = useState('')
  const [kurasiErr, setKurasiErr] = useState('')
  const [mengkurasi, setMengkurasi] = useState(false)

  useEffect(() => {
    if (!id) return
    let alive = true
    setLoading(true)
    getKarya(id)
      .then((k) => {
        if (alive) setKarya(k)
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

  async function unduh() {
    if (!id) return
    setUnduhMsg('')
    setUnduhErr('')
    setMengunduh(true)
    try {
      const hasil = await getUnduhUrl(id)
      window.open(hasil.unduh_url, '_blank', 'noopener,noreferrer')
      setUnduhMsg('Tautan unduh dibuka di tab baru (berlaku 5 menit).')
      const fresh = await getKarya(id)
      setKarya(fresh)
    } catch (e) {
      setUnduhErr(errMessage(e))
    } finally {
      setMengunduh(false)
    }
  }

  async function kurasi(status: 'disetujui' | 'ditolak' | 'dipublikasikan') {
    if (!id) return
    setKurasiMsg('')
    setKurasiErr('')
    setMengkurasi(true)
    try {
      const updated = await kurasiKarya(id, { status })
      setKarya(updated)
      setKurasiMsg(`Status karya diubah menjadi ${STATUS_KARYA_LABEL[updated.status] ?? 'Status tidak diketahui'}.`)
    } catch (e) {
      setKurasiErr(errMessage(e))
    } finally {
      setMengkurasi(false)
    }
  }

  if (loading) return <p className="p-6">Memuat detail karya…</p>
  if (error || !karya) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
          {error || 'Karya tidak ditemukan.'}
        </p>
        <Link to={ROUTES.repository} className="mt-4 inline-block underline">
          Kembali ke katalog
        </Link>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl p-6">
      <Link to={ROUTES.repository} className="text-sm underline">
        ← Kembali ke katalog
      </Link>
      <h1 className="mt-4 text-2xl font-bold">{karya.judul}</h1>
      <p className="mt-1 text-slate-600">
        {karya.penulis_nama}
        {karya.pembimbing_nama ? ` · Pembimbing: ${karya.pembimbing_nama}` : ''}
      </p>

      <dl className="mt-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2">
        <div>
          <dt className="text-sm font-medium text-slate-500">Jenis</dt>
          <dd>{JENIS_LABEL[karya.jenis]}</dd>
        </div>
        <div>
          <dt className="text-sm font-medium text-slate-500">Prodi</dt>
          <dd>{karya.prodi}</dd>
        </div>
        <div>
          <dt className="text-sm font-medium text-slate-500">Tahun</dt>
          <dd>{karya.tahun}</dd>
        </div>
        <div>
          <dt className="text-sm font-medium text-slate-500">Status kurasi</dt>
          <dd>{STATUS_KARYA_LABEL[karya.status] ?? 'Status tidak diketahui'}</dd>
        </div>
        <div>
          <dt className="text-sm font-medium text-slate-500">Berkas</dt>
          <dd>
            {karya.ada_file
              ? `PDF tersedia (${karya.file_nama ?? 'karya.pdf'})`
              : 'Belum tersedia — berkas belum diunggah.'}
          </dd>
        </div>
        <div>
          <dt className="text-sm font-medium text-slate-500">Diunduh</dt>
          <dd>{karya.unduhan}x</dd>
        </div>
        {karya.kata_kunci ? (
          <div className="sm:col-span-2">
            <dt className="text-sm font-medium text-slate-500">Kata kunci</dt>
            <dd>{karya.kata_kunci}</dd>
          </div>
        ) : null}
      </dl>

      <h2 className="mt-6 text-lg font-semibold">Abstrak</h2>
      <p className="mt-2 whitespace-pre-wrap text-slate-700">{karya.abstrak}</p>

      <div className="mt-6 flex flex-wrap gap-3">
        <Button onClick={() => void unduh()} disabled={!karya.ada_file || mengunduh}>
          {karya.ada_file ? (mengunduh ? 'Menyiapkan…' : 'Unduh PDF') : 'Berkas belum tersedia'}
        </Button>
        <Link to={ROUTES.repositoryUnggah}>
          <Button variant="outline">Unggah karya saya</Button>
        </Link>
      </div>
      {unduhMsg ? <p className="mt-3 text-sm text-green-700">{unduhMsg}</p> : null}
      {unduhErr ? <p className="mt-3 text-sm text-red-700">{unduhErr}</p> : null}

      {isAdmin ? (
        <section className="mt-8 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold">Kurasi oleh Admin Jurusan</h2>
          <p className="mt-1 text-sm text-slate-600">
            Alur kurasi: diajukan → disetujui/ditolak, lalu disetujui → dipublikasikan.
            Hanya karya yang dipublikasikan yang tampil di katalog umum.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {karya.status === 'diajukan' ? (
              <>
                <Button onClick={() => void kurasi('disetujui')} disabled={mengkurasi}>
                  Setujui
                </Button>
                <Button variant="outline" onClick={() => void kurasi('ditolak')} disabled={mengkurasi}>
                  Tolak
                </Button>
              </>
            ) : null}
            {karya.status === 'disetujui' ? (
              <Button onClick={() => void kurasi('dipublikasikan')} disabled={mengkurasi}>
                Publikasikan
              </Button>
            ) : null}
            {karya.status === 'ditolak' || karya.status === 'dipublikasikan' ? (
              <p className="text-sm text-slate-600">
                Karya ini sudah {STATUS_KARYA_LABEL[karya.status].toLowerCase()} — tidak bisa dikurasi lagi.
              </p>
            ) : null}
          </div>
          {kurasiMsg ? <p className="mt-3 text-sm text-green-700">{kurasiMsg}</p> : null}
          {kurasiErr ? <p className="mt-3 text-sm text-red-700">{kurasiErr}</p> : null}
        </section>
      ) : null}
    </div>
  )
}
