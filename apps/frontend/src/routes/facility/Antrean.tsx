// B-05 — Antrean Persetujuan pengelola (UC-18, design-system B-04 P0).
// Semua peminjaman `menunggu` untuk fasilitas kelolaan, terurut tanggal pengajuan.
// - Sebelum menyetujui: cek bentrok ulang via C08 (exclude_peminjaman_id) — bila
//   slot kini bentrok, pengelola diperingatkan (alur B-05 langkah 2); server tetap
//   otoritas akhir dan mengembalikan 409 bila bentrok saat disetujui.
// - Tolak wajib alasan (catatan_pengelola); tombol Tolak tidak aktif tanpa alasan.

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import {
  FacilityApiError,
  checkConflicts,
  decidePeminjaman,
  listPeminjaman,
} from './api'
import type { Peminjaman } from './types'
import { formatRentangJam, formatTanggal } from './format'
import { formatJumlahOrang } from '@/lib/format'
import { AccessDenied, ErrorAlert, PageShell, toApiError } from './ui'
import { ROUTES, peminjamanDetail } from '@/lib/routes'

export default function AntreanPersetujuan() {
  const { me } = useAuth()
  const [items, setItems] = useState<Peminjaman[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<FacilityApiError | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [catatan, setCatatan] = useState('')
  const [conflictWarn, setConflictWarn] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [actionError, setActionError] = useState<FacilityApiError | null>(null)
  const [actionOk, setActionOk] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      // Server membatasi scope ke fasilitas kelolaan pengelola (B04).
      setItems(await listPeminjaman({ status: 'menunggu' }))
    } catch (e) {
      setError(toApiError(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (me && me.role_aktif !== 'pengelola_fasilitas' && me.role_aktif !== 'super_admin') {
    return <AccessDenied peran={me.role_aktif} halaman="Pengelola Fasilitas" />
  }

  async function openDetail(p: Peminjaman) {
    setOpenId(p.id)
    setCatatan('')
    setConflictWarn(null)
    setActionError(null)
    setChecking(true)
    try {
      const c = await checkConflicts({
        fasilitas_id: p.fasilitas_id,
        tanggal: p.tanggal,
        jam_mulai: p.jam_mulai,
        jam_selesai: p.jam_selesai,
        exclude_peminjaman_id: p.id,
      })
      if (c.bentrok) {
        setConflictWarn(
          `Peringatan: jadwal ini kini bentrok (${c.penabrak?.map((x) => x.label).join(', ') ?? 'ada pemakaian lain'}). Bila disetujui, pengajuan bisa ditolak otomatis karena jadwal sudah dipakai orang lain.`,
        )
      }
    } catch {
      // C08 gagal bukan penghalang — server cek ulang saat keputusan (B07).
      setConflictWarn(null)
    } finally {
      setChecking(false)
    }
  }

  async function decide(p: Peminjaman, keputusan: 'disetujui' | 'ditolak') {
    if (keputusan === 'ditolak' && !catatan.trim()) return
    setBusy(true)
    setActionError(null)
    setActionOk(null)
    try {
      await decidePeminjaman(p.id, {
        keputusan,
        catatan_pengelola: catatan.trim() || undefined,
      })
      setActionOk(
        keputusan === 'disetujui'
          ? `Peminjaman ${p.fasilitas_nama ?? ''} disetujui — jadwal terblokir di kalender.`
          : `Peminjaman ${p.fasilitas_nama ?? ''} ditolak dengan alasan tercatat.`,
      )
      setOpenId(null)
      await load()
    } catch (e) {
      setActionError(toApiError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageShell
      title="Antrean Persetujuan"
      subtitle="Pengajuan peminjaman yang masih menunggu untuk fasilitas yang Anda kelola — terurut tanggal pengajuan."
      actions={
        <Link to={ROUTES.fasilitas}>
          <Button variant="outline">← Katalog</Button>
        </Link>
      }
    >
      {actionOk ? <p role="status" className="mb-4 rounded-lg bg-emerald-50 p-3 text-emerald-800">{actionOk}</p> : null}
      {actionError ? <div className="mb-4"><ErrorAlert error={actionError} /></div> : null}

      {loading ? (
        <p>Memuat antrean…</p>
      ) : error ? (
        <ErrorAlert error={error} onRetry={() => void load()} />
      ) : items.length === 0 ? (
        <p className="text-slate-600">Tidak ada pengajuan menunggu saat ini.</p>
      ) : (
        <table className="w-full overflow-hidden rounded-xl border border-slate-200 bg-white text-left">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-3 py-2">Fasilitas / Waktu</th>
              <th className="px-3 py-2">Peminjam</th>
              <th className="px-3 py-2">Keperluan</th>
              <th className="px-3 py-2">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id} className="border-t border-slate-200 align-top">
                <td className="px-3 py-2">
                  <Link to={peminjamanDetail(p.id)} className="font-medium text-primary-700 hover:underline">
                    {p.fasilitas_nama ?? 'Fasilitas tidak tersedia'}
                  </Link>
                  <p className="text-sm text-slate-600">
                    {formatTanggal(p.tanggal)} · {formatRentangJam(p.jam_mulai, p.jam_selesai)}
                  </p>
                </td>
                <td className="px-3 py-2">{p.peminjam_nama ?? 'Nama tidak tersedia'} · {formatJumlahOrang(p.jumlah_orang)}</td>
                <td className="px-3 py-2">{p.keperluan}</td>
                <td className="px-3 py-2">
                  {openId === p.id ? (
                    <div className="flex min-w-64 flex-col gap-2">
                      {checking ? <p className="text-sm text-slate-600">Memeriksa ulang bentrok…</p> : null}
                      {conflictWarn ? (
                        <p role="alert" className="rounded-lg bg-amber-50 p-2 text-sm text-amber-800">{conflictWarn}</p>
                      ) : null}
                      <label className="flex flex-col gap-1 text-sm font-medium">
                        Catatan Pengelola Fasilitas {`(wajib bila menolak)`}
                        <input
                          value={catatan}
                          onChange={(e) => setCatatan(e.target.value)}
                          placeholder="mis. Ambil kunci di ruang laboran"
                          className="h-11 rounded-lg border border-slate-300 px-3"
                        />
                      </label>
                      <div className="flex gap-2">
                        <Button size="sm" disabled={busy} onClick={() => void decide(p, 'disetujui')}>
                          Setujui
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy || !catatan.trim()}
                          title={catatan.trim() ? undefined : 'Penolakan wajib disertai alasan'}
                          onClick={() => void decide(p, 'ditolak')}
                        >
                          Tolak
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setOpenId(null)}>
                          Tutup
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => void openDetail(p)}>
                      Periksa & putuskan
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </PageShell>
  )
}
