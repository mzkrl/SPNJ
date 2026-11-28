// SuperPNJ — routes/academic/KalenderPage.tsx — Layar Kalender Akademik.
// Endpoint C07 (Core, UC-03): GET /calendar?dari&sampai&kelas_id= — view
// gabungan jadwal kuliah + peminjaman disetujui/dipakai + event
// publikasi/berlangsung + maintenance. Layar ini memakai filter kelas_id
// sehingga isinya adalah kalender akademik kelas itu; tanpa kelas, tampil
// semua item yang boleh dilihat peran aktif. Minggu dimulai Senin
// (design-system §2.5); tanggal hari ini ditandai; item jadwal kuliah
// menaut ke detail slot di JadwalPage.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Clock } from 'lucide-react'
import { academicJadwalById } from '@/lib/routes'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/client'
import { useAuth } from '@/lib/auth'
import { academicApi } from './api'
import { addDays, formatJamRange, formatTanggalId, mondayOf, toISODate, weekDates, weekLabel } from './helpers'
import { cardCls, EmptyState, ErrorBox, KelasSelect, labelCls, ListSkeleton, pageWrap, JenisBadge, useKelasLookup } from './shared'
import type { CalendarItem } from './types'

export default function KalenderPage() {
  const { hasRole } = useAuth()
  const [params, setParams] = useSearchParams()
  const kelasId = params.get('kelas_id') ?? ''
  const [kelasInput, setKelasInput] = useState(kelasId)
  const isMahasiswa = hasRole('mahasiswa')
  const { kelas: kelasOptions, loading: kelasLoading, error: kelasError, reload: reloadKelas } = useKelasLookup()
  // Nilai select harus cocok dengan salah satu opsi; kelas_id dari URL yang
  // tidak ada di daftar (mis. tautan lama) ditampilkan sebagai tanpa filter.
  const kelasSelectValue = kelasOptions.some((k) => k.id === kelasInput) ? kelasInput : ''
  const [weekOffset, setWeekOffset] = useState(0)
  const [items, setItems] = useState<CalendarItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)

  const monday = useMemo(() => addDays(mondayOf(new Date()), weekOffset * 7), [weekOffset])
  const dates = useMemo(() => weekDates(monday), [monday])
  const dari = toISODate(dates[0])
  const sampai = toISODate(dates[dates.length - 1])
  const todayISO = toISODate(new Date())

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setItems(await academicApi.listCalendar({ dari, sampai, kelas_id: kelasId || undefined }))
    } catch (e) {
      setError(e)
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [dari, sampai, kelasId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    setKelasInput(kelasId)
  }, [kelasId])

  const grouped = useMemo(() => {
    const map = new Map<string, CalendarItem[]>()
    for (const d of dates) map.set(toISODate(d), [])
    for (const it of items) {
      const bucket = map.get(it.tanggal)
      if (bucket) bucket.push(it)
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.jam_mulai.localeCompare(b.jam_mulai))
    }
    return [...map.entries()]
  }, [items, dates])

  const applyKelas = () => {
    const next = new URLSearchParams(params)
    if (kelasInput.trim()) next.set('kelas_id', kelasInput.trim())
    else next.delete('kelas_id')
    setParams(next, { replace: true })
  }

  return (
    <main className={pageWrap}>
      <h1 className="text-2xl font-bold text-slate-900">Kalender Akademik</h1>
      <p className="mt-1 text-base text-slate-700">
        Gabungan jadwal kuliah, peminjaman, event, dan maintenance · Minggu {weekLabel(monday)}
      </p>

      <section aria-label="Filter kalender" className={`${cardCls} mt-4`}>
        <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
          <div>
            <label htmlFor="kalender-kelas" className={labelCls}>
              Kelas (opsional)
            </label>
            <KelasSelect
              id="kalender-kelas"
              value={kelasSelectValue}
              onChange={setKelasInput}
              kelas={kelasOptions}
              disabled={kelasLoading}
              showSemua={!isMahasiswa}
            />
            {kelasError ? (
              <p className="mt-2 text-sm text-red-700" role="alert">
                Daftar kelas tidak bisa dimuat ({kelasError instanceof ApiError ? kelasError.message : 'Terjadi kesalahan'}). Filter kelas tidak tersedia untuk saat ini.{' '}
                <button type="button" className="underline" onClick={() => void reloadKelas()}>
                  Coba lagi
                </button>
              </p>
            ) : null}
          </div>
          <div className="flex items-end">
            <Button type="button" onClick={applyKelas}>
              Terapkan
            </Button>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setWeekOffset((o) => o - 1)}>
            <ChevronLeft className="size-4" aria-hidden /> Minggu lalu
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setWeekOffset(0)} disabled={weekOffset === 0}>
            Minggu ini
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setWeekOffset((o) => o + 1)}>
            Minggu depan <ChevronRight className="size-4" aria-hidden />
          </Button>
          <span className="ml-2 flex flex-wrap gap-2 text-sm" aria-label="Keterangan jenis">
            <JenisBadge jenis="jadwal_kuliah" />
            <JenisBadge jenis="peminjaman" />
            <JenisBadge jenis="event" />
            <JenisBadge jenis="maintenance" />
          </span>
        </div>
      </section>

      {error ? (
        <div className="mt-4">
          <ErrorBox error={error} title="Kalender tidak bisa dimuat." />
        </div>
      ) : null}

      {loading ? (
        <div className="mt-4">
          <ListSkeleton rows={6} />
        </div>
      ) : items.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title="Tidak ada kegiatan minggu ini."
            hint="Coba minggu lain, atau kosongkan filter kelas."
          />
        </div>
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {grouped.map(([tanggal, dayItems]) => {
            const isToday = tanggal === todayISO
            return (
              <section
                key={tanggal}
                aria-label={formatTanggalId(tanggal)}
                className={`${cardCls} ${isToday ? 'border-primary-700 ring-2 ring-primary-700/20' : ''}`}
              >
                <h2 className="text-base font-semibold text-slate-900">
                  {formatTanggalId(tanggal)}
                  {isToday ? <span className="ml-2 rounded-full bg-primary-700 px-2 py-0.5 text-sm font-medium text-white">Hari ini</span> : null}
                </h2>
                {dayItems.length === 0 ? (
                  <p className="mt-3 text-base text-slate-500">Tidak ada kegiatan.</p>
                ) : (
                  <ul className="mt-3 space-y-3">
                    {dayItems.map((it) => {
                      const body = (
                        <>
                          <span className="flex items-start justify-between gap-2">
                            <span className="text-base font-medium text-slate-900">{it.judul}</span>
                            <JenisBadge jenis={it.jenis} />
                          </span>
                          <span className="mt-1 flex flex-wrap gap-x-3 text-sm text-slate-700">
                            <span className="inline-flex items-center gap-1.5">
                              <Clock className="size-4" aria-hidden /> {formatJamRange(it.jam_mulai, it.jam_selesai)} WIB
                            </span>
                            {it.fasilitas_nama ? <span>{it.fasilitas_nama}</span> : null}
                          </span>
                        </>
                      )
                      return (
                        <li key={it.id} className="rounded-lg border border-slate-200 p-3">
                          {it.jenis === 'jadwal_kuliah' && it.referensi_id ? (
                            <Link
                              to={academicJadwalById(it.referensi_id)}
                              className="block hover:underline"
                              aria-label={`${it.judul}, ${formatJamRange(it.jam_mulai, it.jam_selesai)} — lihat detail jadwal`}
                            >
                              {body}
                            </Link>
                          ) : (
                            body
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            )
          })}
        </div>
      )}
    </main>
  )
}
