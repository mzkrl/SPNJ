// B-01 detail + B03 availability + B-06 maintenance + B-07 riwayat (UC-15/19/21).
// - Slot Terisi menampilkan label penyebab; slot Kosong bisa diketik -> form B-02
//   dengan fasilitas + tanggal + jam sudah terisi (alur B-01 langkah 4).
// - Fasilitas maintenance/nonaktif: tombol ajukan tidak aktif (B-01 langkah 3).
// - Maintenance (B11) + riwayat (B12) hanya untuk Pengelola Fasilitas / Admin Jurusan.

import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import {
  FacilityApiError,
  createMaintenance,
  getAvailability,
  getFasilitas,
  getRiwayat,
} from './api'
import type { Availability, Fasilitas, Peminjaman } from './types'
import { formatJam, formatRentangJam, formatTanggal, todayIso } from './format'
import {
  ErrorAlert,
  FacilityPhoto,
  FasilitasStatusBadge,
  JENIS_LABEL,
  PageShell,
  SlotGrid,
  StatusBadge,
  toApiError,
} from './ui'
import { ROUTES, fasilitasAjukan, fasilitasAjukanSlot } from '@/lib/routes'
import { ROLE_LABELS } from '@/lib/auth'

/** Jam sekarang "HH:MM" di Asia/Jakarta (WIB). */
export function jamWibSekarang(sekarang: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(sekarang)
}

/** Tanggal "YYYY-MM-DD" di Asia/Jakarta (WIB) untuk suatu waktu. */
export function tanggalWib(sekarang: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(sekarang)
}

/**
 * Slot sudah lewat bila tanggalnya sebelum hari ini (WIB), atau hari ini dan
 * jam selesainya sudah lewat dari jam sekarang (WIB). Slot kemarin/lusa tidak
 * pernah ditawarkan; slot hari ini yang jam selesainya == jam sekarang
 * dianggap lewat (tidak ada sisa waktu pakai).
 * (walkthrough 28 Nov 2026 defect #20/D3: slot 07.00–08.00 ditawarkan pukul
 * 19.05 lalu ditolak server "Tidak bisa meminjam slot yang sudah lewat".)
 */
export function isSlotLewat(tanggal: string, jamSelesai: string, sekarang: Date = new Date()): boolean {
  const hariIni = tanggalWib(sekarang)
  if (tanggal < hariIni) return true
  if (tanggal > hariIni) return false
  return jamSelesai <= jamWibSekarang(sekarang)
}

export default function DetailFasilitas() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { me } = useAuth()
  const isPengelola = me?.role_aktif === 'pengelola_fasilitas'
  const isAdmin = me?.role_aktif === 'admin_jurusan'
  // Role-gating (walkthrough 28 Nov 2026 defect #8/D8/D13/D14): peminjaman
  // hanya untuk mahasiswa + super_admin (gate yang sama di Ajukan.tsx).
  const bisaMengajukan = !me || me.role_aktif === 'mahasiswa' || me.role_aktif === 'super_admin'

  const [fasilitas, setFasilitas] = useState<Fasilitas | null>(null)
  const [availability, setAvailability] = useState<Availability | null>(null)
  const [riwayat, setRiwayat] = useState<Peminjaman[]>([])
  const [tanggal, setTanggal] = useState(todayIso())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<FacilityApiError | null>(null)
  const [availError, setAvailError] = useState<FacilityApiError | null>(null)
  const [maintError, setMaintError] = useState<FacilityApiError | null>(null)
  const [maintOk, setMaintOk] = useState<string | null>(null)
  const [maintForm, setMaintForm] = useState({ jam_mulai: '08:00', jam_selesai: '12:00', alasan: '' })

  const loadDetail = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)
    try {
      setFasilitas(await getFasilitas(id))
    } catch (e) {
      setError(toApiError(e))
    } finally {
      setLoading(false)
    }
  }, [id])

  const loadAvailability = useCallback(async () => {
    if (!id) return
    setAvailError(null)
    try {
      setAvailability(await getAvailability(id, tanggal))
    } catch (e) {
      setAvailError(toApiError(e))
    }
  }, [id, tanggal])

  const loadRiwayat = useCallback(async () => {
    if (!id || (!isPengelola && !isAdmin)) return
    try {
      setRiwayat(await getRiwayat(id))
    } catch {
      // Riwayat B12 boleh dipotong bila mepet (panduan §3.2) — jangan blokir layar.
      setRiwayat([])
    }
  }, [id, isPengelola, isAdmin])

  useEffect(() => {
    void loadDetail()
  }, [loadDetail])
  useEffect(() => {
    void loadAvailability()
  }, [loadAvailability])
  useEffect(() => {
    void loadRiwayat()
  }, [loadRiwayat])

  async function submitMaintenance(e: React.FormEvent) {
    e.preventDefault()
    if (!id || !fasilitas) return
    setMaintError(null)
    setMaintOk(null)
    try {
      await createMaintenance(id, { tanggal, ...maintForm })
      setMaintOk(`Perawatan tercatat untuk ${formatTanggal(tanggal)} ${formatRentangJam(maintForm.jam_mulai, maintForm.jam_selesai)}. Jadwal terblokir di kalender.`)
      await loadAvailability()
      await loadDetail()
    } catch (err) {
      setMaintError(toApiError(err))
    }
  }

  if (loading) {
    return (
      <PageShell title="Fasilitas">
        <p>Memuat detail fasilitas…</p>
      </PageShell>
    )
  }
  if (error || !fasilitas) {
    return (
      <PageShell title="Fasilitas">
        <ErrorAlert error={error ?? new FacilityApiError(404, 'NOT_FOUND', 'req_unknown', 'Fasilitas tidak ditemukan.')} onRetry={() => void loadDetail()} />
      </PageShell>
    )
  }

  const bisaDipinjam = fasilitas.status === 'tersedia'

  // Slot yang sudah lewat (WIB) ditandai terisi "Sudah lewat" supaya
  // SlotGrid menampilkannya non-klik — jangan ditawarkan sebagai
  // "Kosong — ketuk untuk mengajukan". SlotGrid tidak diubah (di luar
  // cakupan file ini); penandaan lewat status-lah yang menonaktifkannya.
  const slotTampil = (availability?.slot ?? []).map((s) =>
    s.status === 'kosong' && isSlotLewat(tanggal, s.jam_selesai)
      ? { ...s, status: 'terisi' as const, penyebab: 'Sudah lewat' }
      : s,
  )

  return (
    <PageShell
      title={fasilitas.nama}
      subtitle={`${JENIS_LABEL[fasilitas.jenis] ?? 'Jenis tidak diketahui'} · ${fasilitas.kode}${fasilitas.gedung ? ` · Gedung ${fasilitas.gedung}` : ''} · ${(fasilitas.kode === 'AULA-VENUE' || fasilitas.kode === 'AULA-01') ? `Kapasitas sekitar ${fasilitas.kapasitas} orang` : `Kapasitas ${fasilitas.kapasitas} orang`}`}
      actions={
        <Link to={ROUTES.fasilitas}>
          <Button variant="outline">← Katalog</Button>
        </Link>
      }
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <FacilityPhoto fotoUrl={fasilitas.foto_url} nama={fasilitas.nama} className="h-64 w-full rounded-xl" />
          <div className="mt-3 flex items-center gap-2">
            <FasilitasStatusBadge status={fasilitas.status} />
            {!bisaDipinjam ? (
              <span className="text-sm font-medium text-amber-700">
                {fasilitas.status === 'maintenance' ? 'Perawatan — tidak bisa dipinjam.' : 'Nonaktif — tidak bisa dipinjam.'}
              </span>
            ) : null}
          </div>
          {fasilitas.deskripsi ? <p className="mt-3 text-slate-700">{fasilitas.deskripsi}</p> : null}
          <div className="mt-4">
            {bisaDipinjam && bisaMengajukan ? (
              <Link to={fasilitasAjukan(fasilitas.id, tanggal)}>
                <Button>Ajukan peminjaman</Button>
              </Link>
            ) : (
              <div className="flex flex-col items-start gap-2">
                <Button disabled>Ajukan peminjaman</Button>
                {bisaDipinjam ? (
                  <p className="text-sm text-slate-600">
                    Peminjaman fasilitas hanya untuk mahasiswa — kamu masuk sebagai{' '}
                    {me ? ROLE_LABELS[me.role_aktif] : 'Tidak diketahui'}.
                  </p>
                ) : null}
              </div>
            )}
          </div>
        </div>

        <section aria-label="Ketersediaan per jam">
          <h2 className="text-lg font-semibold">Ketersediaan per jam</h2>
          <label className="mt-2 flex flex-col gap-1 text-sm font-medium">
            Tanggal
            <input
              type="date"
              value={tanggal}
              onChange={(e) => setTanggal(e.target.value)}
              className="h-11 w-48 rounded-lg border border-slate-300 bg-white px-3"
            />
          </label>
          <p className="mt-1 text-sm text-slate-600">{formatTanggal(tanggal)}</p>
          <div className="mt-3">
            {availError ? (
              <ErrorAlert error={availError} onRetry={() => void loadAvailability()} />
            ) : availability ? (
              bisaMengajukan ? (
                <SlotGrid
                  slots={slotTampil}
                  onPickEmpty={(slot) =>
                    navigate(fasilitasAjukanSlot(fasilitas.id, tanggal, slot.jam_mulai, slot.jam_selesai))
                  }
                />
              ) : (
                // Peran tak-berhak: grid baca-saja (tanpa tombol) + penjelasan —
                // klik slot tidak boleh berujung di halaman gate Ajukan.tsx.
                <div>
                  <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4" aria-label="Ketersediaan per jam">
                    {slotTampil.map((s) => (
                      <li key={`${s.jam_mulai}-${s.jam_selesai}`} className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-3">
                        <span className="block font-medium text-slate-700">
                          {formatJam(s.jam_mulai)}–{formatJam(s.jam_selesai)}
                        </span>
                        <span className="text-sm text-slate-600">
                          {s.status === 'kosong' ? 'Kosong' : `Terisi${s.penyebab ? ` — ${s.penyebab}` : ''}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-sm text-slate-600">
                    Peminjaman fasilitas hanya untuk mahasiswa — slot tidak bisa diajukan dari peran ini.
                  </p>
                </div>
              )
            ) : (
              <p>Memuat ketersediaan…</p>
            )}
          </div>
          <p className="mt-3 text-sm text-slate-600">
            Jadwal yang terisi bisa berasal dari jadwal kuliah, peminjaman yang disetujui/dipakai, event, atau perawatan.
          </p>
        </section>
      </div>

      {isPengelola ? (
        <section className="mt-8 rounded-xl border border-slate-200 bg-white p-4" aria-label="Atur perawatan">
          <h2 className="text-lg font-semibold">Atur perawatan</h2>
          <p className="mt-1 text-sm text-slate-600">
            Jadwal perawatan memblokir kalender seperti jadwal kuliah. Peminjaman yang disetujui dan tumpang tindih akan muncul peringatan.
          </p>
          {maintOk ? <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-emerald-800">{maintOk}</p> : null}
          {maintError ? <div className="mt-3"><ErrorAlert error={maintError} /></div> : null}
          <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={(e) => void submitMaintenance(e)}>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Jam mulai
              <input type="time" value={maintForm.jam_mulai} onChange={(e) => setMaintForm({ ...maintForm, jam_mulai: e.target.value })} className="h-11 rounded-lg border border-slate-300 px-3" required />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Jam selesai
              <input type="time" value={maintForm.jam_selesai} onChange={(e) => setMaintForm({ ...maintForm, jam_selesai: e.target.value })} className="h-11 rounded-lg border border-slate-300 px-3" required />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Alasan
              <input value={maintForm.alasan} onChange={(e) => setMaintForm({ ...maintForm, alasan: e.target.value })} placeholder="mis. AC rusak, perlu servis" className="h-11 w-64 rounded-lg border border-slate-300 px-3" required />
            </label>
            <Button type="submit">Simpan perawatan</Button>
          </form>
        </section>
      ) : null}

      {isPengelola || isAdmin ? (
        <section className="mt-8" aria-label="Riwayat pemakaian">
          <h2 className="text-lg font-semibold">Riwayat pemakaian</h2>
          {riwayat.length === 0 ? (
            <p className="mt-2 text-slate-600">Belum ada riwayat pemakaian untuk fasilitas ini.</p>
          ) : (
            <table className="mt-3 w-full overflow-hidden rounded-xl border border-slate-200 bg-white text-left">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-3 py-2">Tanggal / Jam</th>
                  <th className="px-3 py-2">Peminjam</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Kondisi kembali</th>
                </tr>
              </thead>
              <tbody>
                {riwayat.map((r) => (
                  <tr key={r.id} className="border-t border-slate-200">
                    <td className="px-3 py-2">
                      {formatTanggal(r.tanggal)} · {formatRentangJam(r.jam_mulai, r.jam_selesai)}
                    </td>
                    <td className="px-3 py-2">{r.peminjam_nama ?? 'Nama tidak tersedia'}</td>
                    <td className="px-3 py-2"><StatusBadge status={r.status} /></td>
                    <td className="px-3 py-2">{r.kondisi_kembali ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ) : null}
    </PageShell>
  )
}
