// B-02 — Ajukan Peminjaman (UC-16, design-system B-02 P0).
// Form: fasilitas, tanggal, jam_mulai–jam_selesai, keperluan, jumlah_orang.
// Prefill dari query (?tanggal&jam_mulai&jam_selesai) saat dipilih dari slot Kosong (B-01 langkah 4).
// - Kirim dengan Idempotency-Key (satu kunci per pengajuan; double-submit tidak membuat dua baris).
// - Bentrok (409 CONFLICT_DETECTED): baris TIDAK disimpan; tampilkan pesan + alternatives[]
//   sebagai tombol yang mengisi ulang tanggal/jam (EDGE-01).
// - Semua error menampilkan pesan + "Kode laporan" (request_id via tampilKodeLaporan, tanpa error_code mentah).

import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import {
  FacilityApiError,
  createPeminjaman,
  getAvailability,
  getFasilitas,
  listFasilitas,
  newIdempotencyKey,
} from './api'
import type { Availability, Fasilitas } from './types'
import { formatRentangJam, formatTanggal, isSlotLewat, todayIso } from './format'
import { AccessDenied, ErrorAlert, FASILITAS_STATUS_LABEL, PageShell, SlotGrid, toApiError } from './ui'
import { formatJumlahOrang, tampilKodeLaporan } from '@/lib/format'
import { ROUTES, peminjamanDetail } from '@/lib/routes'

export default function AjukanPeminjaman() {
  const { id } = useParams<{ id: string }>()
  const [search] = useSearchParams()
  const navigate = useNavigate()
  const { me } = useAuth()

  const [fasilitasList, setFasilitasList] = useState<Fasilitas[]>([])
  const [fasilitas, setFasilitas] = useState<Fasilitas | null>(null)
  const [availability, setAvailability] = useState<Availability | null>(null)
  const [tanggal, setTanggal] = useState(search.get('tanggal') ?? todayIso())
  const [jamMulai, setJamMulai] = useState(search.get('jam_mulai') ?? '13:00')
  const [jamSelesai, setJamSelesai] = useState(search.get('jam_selesai') ?? '15:00')
  const [keperluan, setKeperluan] = useState('')
  const [jumlahOrang, setJumlahOrang] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<FacilityApiError | null>(null)
  const [submitError, setSubmitError] = useState<FacilityApiError | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const idempotencyKey = useRef(newIdempotencyKey())

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setError(null)
      try {
        const [list, detail] = await Promise.all([
          listFasilitas({ status: 'tersedia' }),
          id ? getFasilitas(id) : Promise.resolve(null),
        ])
        if (cancelled) return
        setFasilitasList(list)
        setFasilitas(detail ?? list[0] ?? null)
      } catch (e) {
        if (!cancelled) setError(toApiError(e))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [id])

  useEffect(() => {
    if (!fasilitas) return
    let cancelled = false
    getAvailability(fasilitas.id, tanggal)
      .then((a) => {
        if (!cancelled) setAvailability(a)
      })
      .catch(() => {
        if (!cancelled) setAvailability(null)
      })
    return () => {
      cancelled = true
    }
  }, [fasilitas, tanggal])

  if (me && me.role_aktif !== 'mahasiswa' && me.role_aktif !== 'super_admin') {
    return <AccessDenied peran={me.role_aktif} halaman="Mahasiswa" />
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!fasilitas || submitting) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      const created = await createPeminjaman(
        {
          fasilitas_id: fasilitas.id,
          tanggal,
          jam_mulai: jamMulai,
          jam_selesai: jamSelesai,
          keperluan,
          jumlah_orang: jumlahOrang,
        },
        idempotencyKey.current,
      )
      navigate(peminjamanDetail(created.id))
    } catch (err) {
      setSubmitError(toApiError(err))
    } finally {
      setSubmitting(false)
    }
  }

  const conflict = submitError?.code === 'CONFLICT_DETECTED'

  return (
    <PageShell
      title="Ajukan Peminjaman"
      subtitle="Pengajuan tersimpan dengan status Menunggu setelah dicek tidak bentrok."
      actions={
        <Link to={ROUTES.fasilitas}>
          <Button variant="outline">← Katalog</Button>
        </Link>
      }
    >
      {loading ? (
        <p>Memuat form…</p>
      ) : error ? (
        <ErrorAlert error={error} />
      ) : !fasilitas ? (
        <p className="text-slate-600">Tidak ada fasilitas tersedia untuk dipinjam.</p>
      ) : (
        <div className="grid gap-8 lg:grid-cols-2">
          <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Fasilitas
              <select
                value={fasilitas.id}
                onChange={(e) => setFasilitas(fasilitasList.find((f) => f.id === e.target.value) ?? fasilitas)}
                className="h-11 rounded-lg border border-slate-300 bg-white px-3"
              >
                {fasilitasList.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nama} ({f.kode})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Tanggal
              <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className="h-11 rounded-lg border border-slate-300 px-3" required />
            </label>
            <div className="flex gap-3">
              <label className="flex flex-1 flex-col gap-1 text-sm font-medium">
                Jam mulai
                <input type="time" value={jamMulai} onChange={(e) => setJamMulai(e.target.value)} className="h-11 rounded-lg border border-slate-300 px-3" required />
              </label>
              <label className="flex flex-1 flex-col gap-1 text-sm font-medium">
                Jam selesai
                <input type="time" value={jamSelesai} onChange={(e) => setJamSelesai(e.target.value)} className="h-11 rounded-lg border border-slate-300 px-3" required />
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Keperluan
              <input
                value={keperluan}
                onChange={(e) => setKeperluan(e.target.value)}
                placeholder="mis. Latihan Pemrograman Web"
                className="h-11 rounded-lg border border-slate-300 px-3"
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Jumlah orang
              <input
                type="number"
                min={1}
                max={fasilitas.kapasitas}
                value={jumlahOrang}
                onChange={(e) => setJumlahOrang(Number(e.target.value))}
                className="h-11 rounded-lg border border-slate-300 px-3"
                required
              />
              <span className="text-sm font-normal text-slate-500">Kapasitas {fasilitas.nama}: {formatJumlahOrang(fasilitas.kapasitas)}.</span>
            </label>

            {submitError ? (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4">
                <p className="font-medium text-red-800">
                  {conflict ? 'Jadwal bentrok — pengajuan tidak disimpan.' : 'Pengajuan gagal.'}
                </p>
                <p className="mt-1 text-slate-800">{submitError.message}</p>
                {submitError.requestId !== 'req_unknown' ? (
                  <>
                    <p className="mt-2 text-sm text-slate-600">
                      Kode laporan: <code className="font-mono">{tampilKodeLaporan(submitError.requestId)}</code>
                    </p>
                    <p className="mt-1 text-sm text-slate-600">Sebutkan kode ini bila menghubungi layanan bantuan.</p>
                  </>
                ) : null}
                {conflict && submitError.alternatives?.length ? (
                  <div className="mt-3">
                    <p className="text-sm font-medium">Jadwal kosong terdekat:</p>
                    <ul className="mt-2 flex flex-wrap gap-2">
                      {submitError.alternatives.map((a) => (
                        <li key={`${a.tanggal}-${a.jam_mulai}`}>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setTanggal(a.tanggal)
                              setJamMulai(a.jam_mulai)
                              setJamSelesai(a.jam_selesai)
                              setSubmitError(null)
                            }}
                          >
                            {formatTanggal(a.tanggal)} · {formatRentangJam(a.jam_mulai, a.jam_selesai)}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {submitError.details?.length ? (
                  <ul className="mt-2 list-disc pl-5 text-sm text-slate-700">
                    {submitError.details.map((d, i) => (
                      <li key={i}>
                        {d.field ? `${d.field}: ` : ''}{d.issue ?? ''}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            <Button type="submit" disabled={submitting || fasilitas.status !== 'tersedia'}>
              {submitting ? 'Mengajukan…' : 'Ajukan peminjaman'}
            </Button>
            {fasilitas.status !== 'tersedia' ? (
              <p className="text-sm text-amber-700">Fasilitas ini sedang {fasilitas.status === 'maintenance' ? 'dalam perawatan' : (FASILITAS_STATUS_LABEL[fasilitas.status] ?? 'Status tidak diketahui')} — tidak bisa dipinjam.</p>
            ) : null}
          </form>

          <section aria-label="Ketersediaan fasilitas yang dipilih">
            <h2 className="text-lg font-semibold">Ketersediaan {fasilitas.nama}</h2>
            <p className="mt-1 text-sm text-slate-600">{formatTanggal(tanggal)}</p>
            <div className="mt-3">
              {availability ? (
                <SlotGrid
                  // Slot yang sudah lewat (WIB) ditandai terisi "Sudah lewat"
                  // — fungsi isSlotLewat yang SAMA dengan Detail.tsx, supaya
                  // slot pagi tidak bisa dipilih sore hari (walkthrough 28
                  // Nov #20/D3; sebelumnya hanya Detail yang menandainya).
                  slots={availability.slot.map((s) =>
                    s.status === 'kosong' && isSlotLewat(tanggal, s.jam_selesai)
                      ? { ...s, status: 'terisi' as const, penyebab: 'Sudah lewat' }
                      : s,
                  )}
                  onPickEmpty={(s) => {
                    setJamMulai(s.jam_mulai)
                    setJamSelesai(s.jam_selesai)
                  }}
                />
              ) : (
                <p className="text-slate-600">Ketersediaan belum bisa dimuat — bentrok tetap dicek saat pengajuan.</p>
              )}
            </div>
          </section>
        </div>
      )}
    </PageShell>
  )
}
