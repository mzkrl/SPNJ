// Modul C2 — Beasiswa: detail satu beasiswa + tombol ajukan (mahasiswa).
// Bahasa polos, tanpa jargon dev.

import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/client'
import { useAuth } from '@/lib/auth'
import { formatJumlahOrang } from '@/lib/format'
import { ajukanBeasiswa, getBeasiswa, myPengajuan } from './api'
import type { Beasiswa } from './types'
import { labelJenisBeasiswa } from './types'
import { BEASISWA_PATHS } from './beasiswaRoutes'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

function formatTanggal(tanggal: string | null): string {
  if (!tanggal) return 'Tanpa batas waktu'
  const d = new Date(`${tanggal}T00:00:00`)
  if (Number.isNaN(d.getTime())) return tanggal
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })
}

export default function DetailBeasiswa() {
  const { id } = useParams<{ id: string }>()
  const { me } = useAuth()
  const isMahasiswa = me?.role_aktif === 'mahasiswa'

  const [item, setItem] = useState<Beasiswa | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [ajukanMsg, setAjukanMsg] = useState('')
  const [ajukanErr, setAjukanErr] = useState('')
  const [mengajukan, setMengajukan] = useState(false)
  // Sudah diajukan SEBELUM sesi ini (walkthrough 28 Nov 2026, mahasiswa D9:
  // tombol "Ajukan" KIP tetap aktif setelah diajukan di sesi lain lalu klik
  // error "Anda sudah mengajukan beasiswa ini"; KJMU benar hanya karena
  // diajukan di sesi yang sama). Sumber kebenaran: GET /pengajuan/me —
  // dicek untuk SEMUA beasiswa, bukan hanya yang baru diajukan di sini.
  const [sudahDiajukan, setSudahDiajukan] = useState(false)

  useEffect(() => {
    if (!isMahasiswa || !id) {
      setSudahDiajukan(false)
      return
    }
    let batal = false
    void myPengajuan({ per_page: 100 })
      .then(({ items }) => {
        if (!batal) setSudahDiajukan(items.some((p) => p.beasiswa_id === id))
      })
      .catch(() => {
        // Gagal memuat riwayat bukan alasan memblokir: tombol tetap aktif
        // dan server yang menolak bila ternyata sudah diajukan.
      })
    return () => {
      batal = true
    }
  }, [isMahasiswa, id])

  const load = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError('')
    try {
      setItem(await getBeasiswa(id))
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  async function submitAjukan() {
    if (!id) return
    setAjukanMsg('')
    setAjukanErr('')
    setMengajukan(true)
    try {
      await ajukanBeasiswa(id)
      setSudahDiajukan(true)
      setAjukanMsg('Pengajuanmu terkirim. Pantau kabarnya di halaman Pengajuan Saya.')
    } catch (e) {
      setAjukanErr(errMessage(e))
    } finally {
      setMengajukan(false)
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <p>Memuat detail beasiswa…</p>
      </div>
    )
  }

  if (error || !item) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
          {error || 'Beasiswa tidak ditemukan.'}
        </p>
        <Link to={BEASISWA_PATHS.daftar} className="mt-4 inline-block underline">
          Kembali ke daftar beasiswa
        </Link>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl p-6">
      <Link to={BEASISWA_PATHS.daftar} className="text-sm underline">
        ← Kembali ke daftar beasiswa
      </Link>
      <div className="mt-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <h1 className="text-2xl font-bold">{item.nama}</h1>
          <span
            className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${
              item.dibuka ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-slate-700'
            }`}
          >
            {item.dibuka ? 'Dibuka' : 'Ditutup'}
          </span>
        </div>
        <dl className="mt-4 space-y-2 text-slate-700">
          <div className="flex gap-2">
            <dt className="w-32 shrink-0 font-medium">Pemberi</dt>
            <dd>{item.pemberi}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-32 shrink-0 font-medium">Jenis</dt>
            <dd>{labelJenisBeasiswa(item.jenis)}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-32 shrink-0 font-medium">Kuota</dt>
            <dd>{formatJumlahOrang(item.kuota)}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-32 shrink-0 font-medium">Batas waktu</dt>
            <dd>{formatTanggal(item.deadline)}</dd>
          </div>
        </dl>
        {item.deskripsi ? <p className="mt-4 text-slate-700">{item.deskripsi}</p> : null}

        {isMahasiswa ? (
          <div className="mt-6">
            {item.dibuka ? (
              <>
                <Button
                  onClick={() => void submitAjukan()}
                  disabled={mengajukan || ajukanMsg !== '' || sudahDiajukan}
                >
                  {mengajukan ? 'Mengirim…' : ajukanMsg || sudahDiajukan ? 'Sudah diajukan' : 'Ajukan beasiswa ini'}
                </Button>
                {sudahDiajukan && !ajukanMsg ? (
                  <p className="mt-3 text-sm text-slate-700">
                    Kamu sudah mengajukan beasiswa ini.{' '}
                    <Link to={BEASISWA_PATHS.pengajuanSaya} className="underline">
                      Lihat Pengajuan Saya
                    </Link>
                  </p>
                ) : null}
              </>
            ) : (
              <p className="text-slate-600">Beasiswa ini sudah ditutup, tidak bisa diajukan lagi.</p>
            )}
            {ajukanMsg ? (
              <p className="mt-3 text-sm text-green-700">
                {ajukanMsg}{' '}
                <Link to={BEASISWA_PATHS.pengajuanSaya} className="underline">
                  Lihat Pengajuan Saya
                </Link>
              </p>
            ) : null}
            {ajukanErr ? <p className="mt-3 text-sm text-red-700">{ajukanErr}</p> : null}
          </div>
        ) : (
          <p className="mt-6 text-sm text-slate-600">
            Hanya mahasiswa yang bisa mengajukan beasiswa.
          </p>
        )}
      </div>
    </div>
  )
}
