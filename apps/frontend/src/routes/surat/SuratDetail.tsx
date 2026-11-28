// Modul B7 — Surat Keterangan: detail satu surat.
// Pemohon: lihat status + catatan admin + unduh PDF (bila sudah selesai).
// Admin: putuskan (mulai proses / selesai / tolak) + catatan.

import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { ROUTES } from '@/lib/routes'
import { getSurat, putuskanSurat, unduhSurat } from './api'
import type { Surat } from './types'
import { SURAT_JENIS_LABEL, SURAT_STATUS_LABEL } from './types'

function errMessage(e: unknown): string {
  // Pesan mentah (mis. TypeError "Failed to fetch" dari fetch yang lolos)
  // jangan tampil ke user — ganti pesan Indonesia generik.
  if (e instanceof ApiError) return e.message
  if (e instanceof TypeError) return 'Tidak bisa terhubung. Periksa koneksi internet Anda lalu coba lagi.'
  return 'Terjadi kesalahan. Coba lagi.'
}

export default function SuratDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { me } = useAuth()
  const isAdmin = me?.role_aktif === 'admin_jurusan' || me?.role_aktif === 'super_admin'

  const [surat, setSurat] = useState<Surat | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [catatan, setCatatan] = useState('')
  const [aksiMsg, setAksiMsg] = useState('')
  const [aksiErr, setAksiErr] = useState('')
  const [unduhErr, setUnduhErr] = useState('')
  const [unduhBusy, setUnduhBusy] = useState(false)

  const load = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError('')
    try {
      setSurat(await getSurat(id))
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  async function putuskan(status: 'diproses' | 'selesai' | 'ditolak') {
    if (!surat) return
    setAksiMsg('')
    setAksiErr('')
    try {
      const updated = await putuskanSurat(surat.id, {
        status,
        catatan_admin: catatan.trim() || undefined,
      })
      setSurat(updated)
      setAksiMsg(`Surat diubah ke “${SURAT_STATUS_LABEL[status]}”.`)
    } catch (err) {
      setAksiErr(errMessage(err))
    }
  }

  async function unduh() {
    if (!surat) return
    setUnduhErr('')
    setUnduhBusy(true)
    try {
      await unduhSurat(surat)
    } catch (err) {
      setUnduhErr(errMessage(err))
    } finally {
      setUnduhBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl p-6">
      <Link to={ROUTES.surat} className="text-sm font-medium text-blue-700 underline">
        ← Kembali ke daftar surat
      </Link>
      <h1 className="mt-3 text-2xl font-bold">Detail surat keterangan</h1>

      {loading ? (
        <p className="mt-4">Memuat…</p>
      ) : error ? (
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
          {error}{' '}
          <button type="button" className="underline" onClick={() => void load()}>
            Coba lagi
          </button>
        </p>
      ) : !surat ? (
        <p className="mt-4 text-slate-600">Surat tidak ditemukan.</p>
      ) : (
        <>
          <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">Surat {SURAT_JENIS_LABEL[surat.jenis]}</p>
              <span className="rounded-full bg-blue-100 px-2 py-1 text-xs font-medium text-blue-800">
                {SURAT_STATUS_LABEL[surat.status]}
              </span>
            </div>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex gap-2">
                <dt className="w-32 shrink-0 font-medium text-slate-600">Pemohon</dt>
                <dd>
                  {surat.pemohon_nama ?? 'Nama tidak tersedia'}
                  {surat.nim ? ` (NIM ${surat.nim})` : ''}
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-32 shrink-0 font-medium text-slate-600">Keperluan</dt>
                <dd>{surat.keperluan}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-32 shrink-0 font-medium text-slate-600">Diajukan</dt>
                <dd>{Number.isNaN(new Date(surat.created_at).getTime()) ? 'Tanggal tidak valid' : new Date(surat.created_at).toLocaleString('id-ID')}</dd>
              </div>
              {surat.diputuskan_oleh_nama ? (
                <div className="flex gap-2">
                  <dt className="w-32 shrink-0 font-medium text-slate-600">Diputuskan oleh</dt>
                  <dd>{surat.diputuskan_oleh_nama}</dd>
                </div>
              ) : null}
              {surat.catatan_admin ? (
                <div className="flex gap-2">
                  <dt className="w-32 shrink-0 font-medium text-slate-600">Catatan Admin Jurusan</dt>
                  <dd>{surat.catatan_admin}</dd>
                </div>
              ) : null}
            </dl>
          </section>

          <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-lg font-semibold">Unduh surat</h2>
            {surat.status === 'selesai' ? (
              <>
                <p className="mt-1 text-sm text-slate-600">
                  Surat sudah selesai dan bisa diunduh sebagai PDF.
                </p>
                <div className="mt-3">
                  <Button onClick={() => void unduh()} disabled={unduhBusy}>
                    {unduhBusy ? 'Mengunduh…' : 'Unduh surat (PDF)'}
                  </Button>
                </div>
                {unduhErr ? <p className="mt-3 text-sm text-red-700">{unduhErr}</p> : null}
              </>
            ) : surat.status === 'ditolak' ? (
              <p className="mt-1 text-sm text-slate-600">
                Surat ini ditolak — tidak ada file untuk diunduh. Lihat catatan Admin Jurusan di atas.
              </p>
            ) : (
              <p className="mt-1 text-sm text-slate-600">
                Surat masih {SURAT_STATUS_LABEL[surat.status].toLowerCase()} — tombol unduh muncul setelah surat selesai.
              </p>
            )}
          </section>

          {isAdmin ? (
            <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h2 className="text-lg font-semibold">Putuskan surat</h2>
              <label className="mt-3 flex flex-col gap-1 text-sm font-medium">
                Catatan keputusan (opsional)
                <input
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  placeholder="mis. berkas lengkap"
                  className="h-11 rounded-lg border border-slate-300 bg-white px-3"
                />
              </label>
              <div className="mt-3 flex flex-wrap gap-2">
                {surat.status === 'diajukan' ? (
                  <>
                    <Button variant="outline" onClick={() => void putuskan('diproses')}>
                      Mulai proses
                    </Button>
                    <Button variant="outline" onClick={() => void putuskan('ditolak')}>
                      Tolak
                    </Button>
                  </>
                ) : null}
                {surat.status === 'diproses' ? (
                  <>
                    <Button variant="outline" onClick={() => void putuskan('selesai')}>
                      Selesai
                    </Button>
                    <Button variant="outline" onClick={() => void putuskan('ditolak')}>
                      Tolak
                    </Button>
                  </>
                ) : null}
                {surat.status === 'selesai' || surat.status === 'ditolak' ? (
                  <p className="text-sm text-slate-600">
                    Surat sudah {SURAT_STATUS_LABEL[surat.status].toLowerCase()} — keputusan sudah final.
                  </p>
                ) : null}
              </div>
              {aksiMsg ? <p className="mt-3 text-sm text-green-700">{aksiMsg}</p> : null}
              {aksiErr ? <p className="mt-3 text-sm text-red-700">{aksiErr}</p> : null}
            </section>
          ) : null}
        </>
      )}
    </div>
  )
}
