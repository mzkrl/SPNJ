// SuperPNJ — routes/academic/JadwalPage.tsx — Layar A-01 Jadwal Mingguan.
// Alur A-01 (alur-pemakaian.md): mahasiswa melihat jadwal mingguan kelasnya
// per hari Senin–Sabtu; slot `diganti` ditandai "Berubah", `diliburkan`
// "Diliburkan"; klik slot -> detail (matkul, SKS, dosen, ruangan, pekan,
// status, tugas terkait); filter kelas + hari; navigasi minggu.
// Endpoint: A01 (daftar jadwal), A04 (SKS/kode matkul), A05 (hitungan tugas).
// Design-system §6.2 A-01 (P0). Satu tombol primer per layar (P2): "Terapkan".

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Clock, MapPin, User } from 'lucide-react'
import { ApiError } from '@/api/client'
import { academicJadwalUbah, academicKelas } from '@/lib/routes'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { academicApi } from './api'
import { compareJadwal, dateForHari, formatJamRange, formatTanggalId, labelPekan, mondayOf, weekLabel } from './helpers'
import { cardCls, EmptyState, ErrorBox, KelasSelect, labelCls, ListSkeleton, pageWrap, StatusBadge, useKelasLookup } from './shared'
import type { Hari, JadwalKuliah, MataKuliah, TugasRingkas } from './types'
import { HARI_LIST, isHari } from './types'

export default function JadwalPage() {
  const { hasRole } = useAuth()
  const [params, setParams] = useSearchParams()
  const kelasId = params.get('kelas_id') ?? ''
  const hariParam = params.get('hari') ?? ''
  const hariFilter: Hari | 'Semua' = isHari(hariParam) ? hariParam : 'Semua'
  const selectedId = params.get('jadwal_id') ?? ''

  const [kelasInput, setKelasInput] = useState(kelasId)
  const [weekOffset, setWeekOffset] = useState(0)
  const [jadwal, setJadwal] = useState<JadwalKuliah[]>([])
  const [matkul, setMatkul] = useState<Map<string, MataKuliah>>(new Map())
  const [tugas, setTugas] = useState<TugasRingkas[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)

  const canEdit = hasRole('dosen') || hasRole('admin_jurusan')
  const isMahasiswa = hasRole('mahasiswa')
  const { kelas: kelasOptions, loading: kelasLoading, error: kelasError, reload: reloadKelas } = useKelasLookup()
  // Nilai select harus cocok dengan salah satu opsi; kelas_id dari URL yang
  // tidak ada di daftar (mis. tautan lama) ditampilkan sebagai tanpa filter.
  const kelasSelectValue = kelasOptions.some((k) => k.id === kelasInput) ? kelasInput : ''
  const monday = useMemo(() => {
    const m = mondayOf(new Date())
    m.setDate(m.getDate() + weekOffset * 7)
    return m
  }, [weekOffset])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [jadwalRes, matkulRes] = await Promise.all([
        academicApi.listJadwal({ kelas_id: kelasId || undefined, hari: hariFilter === 'Semua' ? undefined : hariFilter }),
        academicApi.listMataKuliah(),
      ])
      setJadwal([...jadwalRes.data].sort(compareJadwal))
      setMatkul(new Map(matkulRes.map((m) => [m.id, m])))
      if (kelasId) {
        setTugas(await academicApi.listTugasKelas(kelasId))
      } else {
        setTugas([])
      }
    } catch (e) {
      setError(e)
      setJadwal([])
    } finally {
      setLoading(false)
    }
  }, [kelasId, hariFilter])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    setKelasInput(kelasId)
  }, [kelasId])

  const grouped = useMemo(() => {
    const map = new Map<Hari, JadwalKuliah[]>()
    for (const h of HARI_LIST) map.set(h, [])
    for (const j of jadwal) map.get(j.hari)?.push(j)
    return [...map.entries()].filter(([, items]) => items.length > 0)
  }, [jadwal])

  const selected = jadwal.find((j) => j.id === selectedId) ?? null
  const selectedMatkul = selected ? matkul.get(selected.mata_kuliah_id) : undefined
  const selectedTugasCount = selected ? tugas.filter((t) => t.mata_kuliah_id === selected.mata_kuliah_id).length : 0

  const applyFilters = () => {
    const next = new URLSearchParams(params)
    if (kelasInput.trim()) next.set('kelas_id', kelasInput.trim())
    else next.delete('kelas_id')
    next.delete('jadwal_id')
    setParams(next, { replace: true })
  }

  const pickHari = (hari: Hari | 'Semua') => {
    const next = new URLSearchParams(params)
    if (hari === 'Semua') next.delete('hari')
    else next.set('hari', hari)
    next.delete('jadwal_id')
    setParams(next, { replace: true })
  }

  const selectSlot = (id: string) => {
    const next = new URLSearchParams(params)
    next.set('jadwal_id', id)
    setParams(next, { replace: true })
  }

  return (
    <main className={pageWrap}>
      <h1 className="text-2xl font-bold text-slate-900">Jadwal Kuliah</h1>
      <p className="mt-1 text-base text-slate-700">
        Jadwal mingguan berulang{kelasId && jadwal[0]?.kelas_nama ? ` — kelas ${jadwal[0].kelas_nama}` : ''} · Minggu {weekLabel(monday)}
      </p>

      {/* Filter: kelas + hari (A01 ?kelas_id=&hari=) */}
      <section aria-label="Filter jadwal" className={`${cardCls} mt-4`}>
        <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
          <div>
            <label htmlFor="filter-kelas" className={labelCls}>
              Kelas
            </label>
            <KelasSelect
              id="filter-kelas"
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
            ) : (
              <p className="mt-2 text-sm text-slate-700">
                Tanpa memilih kelas, jadwal semua kelas yang boleh Anda lihat akan tampil.
              </p>
            )}
          </div>
          <div className="flex items-end">
            <Button type="button" onClick={applyFilters}>
              Terapkan
            </Button>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter hari">
          {(['Semua', ...HARI_LIST] as const).map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => pickHari(h)}
              aria-pressed={hariFilter === h}
              className={`h-11 rounded-full border px-4 text-base font-medium transition-colors duration-150 ${
                hariFilter === h
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50'
              }`}
            >
              {h}
            </button>
          ))}
        </div>
        <div className="mt-4 flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setWeekOffset((o) => o - 1)}>
            <ChevronLeft className="size-4" aria-hidden /> Minggu lalu
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setWeekOffset(0)} disabled={weekOffset === 0}>
            Minggu ini
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setWeekOffset((o) => o + 1)}>
            Minggu depan <ChevronRight className="size-4" aria-hidden />
          </Button>
        </div>
      </section>

      {error ? (
        <div className="mt-4">
          <ErrorBox error={error} title="Jadwal tidak bisa dimuat." />
          {error instanceof ApiError && error.code === 'UNAUTHORIZED' ? (
            <p className="mt-2 text-base text-slate-700">Silakan login kembali — sesi Anda mungkin sudah berakhir.</p>
          ) : null}
        </div>
      ) : null}

      {loading ? (
        <div className="mt-4">
          <ListSkeleton rows={4} />
        </div>
      ) : jadwal.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title="Belum ada jadwal untuk filter ini."
            hint="Coba hari lain, minggu lain, atau pilih kelas lain."
          />
        </div>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_360px]">
          {/* Daftar per hari */}
          <div className="space-y-6">
            {grouped.map(([hari, items]) => (
              <section key={hari} aria-label={`Jadwal hari ${hari}`}>
                <h2 className="text-xl font-semibold text-slate-900">
                  {hari} <span className="text-base font-normal text-slate-500">· {formatTanggalId(dateForHari(monday, hari))}</span>
                </h2>
                <ul className="mt-3 space-y-3">
                  {items.map((j) => (
                    <li key={j.id}>
                      <button
                        type="button"
                        onClick={() => selectSlot(j.id)}
                        aria-pressed={selectedId === j.id}
                        className={`${cardCls} block w-full text-left transition-colors duration-150 hover:border-primary-700 ${
                          selectedId === j.id ? 'border-primary-700 ring-2 ring-primary-700/20' : ''
                        } ${j.status === 'diliburkan' ? 'opacity-75' : ''}`}
                      >
                        <span className="flex flex-wrap items-start justify-between gap-2">
                          <span className="text-base font-semibold text-slate-900">
                            {j.mata_kuliah_nama ?? 'Mata kuliah tidak tersedia'}
                            {matkul.get(j.mata_kuliah_id)?.kode ? ` (${matkul.get(j.mata_kuliah_id)?.kode})` : ''}
                          </span>
                          <StatusBadge status={j.status} />
                        </span>
                        <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700">
                          <span className="inline-flex items-center gap-1.5">
                            <Clock className="size-4" aria-hidden /> {formatJamRange(j.jam_mulai, j.jam_selesai)} WIB
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin className="size-4" aria-hidden /> {j.ruangan_nama ?? '—'}
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <User className="size-4" aria-hidden /> {j.dosen_nama ?? 'Dosen belum ditentukan'}
                          </span>
                        </span>
                        {j.status === 'diganti' ? (
                          <span className="mt-2 block text-sm font-medium text-amber-800">
                            Jadwal berubah — ruangan/jam baru sudah tampil di atas.
                          </span>
                        ) : null}
                        {j.status === 'diliburkan' ? (
                          <span className="mt-2 block text-sm font-medium text-red-700">
                            Pertemuan ini diliburkan{j.alasan ? ` — ${j.alasan}` : ''}.
                          </span>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>

          {/* Detail slot (A-01 langkah 3) */}
          <aside aria-label="Detail pertemuan" className="lg:sticky lg:top-4 lg:self-start">
            {selected ? (
              <div className={cardCls}>
                <h2 className="text-xl font-semibold text-slate-900">{selected.mata_kuliah_nama ?? 'Mata kuliah tidak tersedia'}</h2>
                <p className="mt-1 text-base text-slate-700">
                  {selectedMatkul ? `${selectedMatkul.kode} · ${selectedMatkul.sks} SKS · Semester ${selectedMatkul.semester}` : 'Detail mata kuliah belum tersedia.'}
                </p>
                <dl className="mt-4 space-y-2 text-base">
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">Hari</dt>
                    <dd className="font-medium text-slate-900">{selected.hari}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">Jam</dt>
                    <dd className="font-medium text-slate-900">{formatJamRange(selected.jam_mulai, selected.jam_selesai)} WIB</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">Ruangan</dt>
                    <dd className="font-medium text-slate-900">{selected.ruangan_nama ?? '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">Dosen</dt>
                    <dd className="font-medium text-slate-900">{selected.dosen_nama ?? '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">Kelas</dt>
                    <dd className="font-medium text-slate-900">{selected.kelas_nama ?? '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">Status</dt>
                    <dd>
                      <StatusBadge status={selected.status} />
                    </dd>
                  </div>
                  {selected.pekan ? (
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-500">Pekan</dt>
                      <dd className="font-medium text-slate-900">{labelPekan(selected.pekan)}</dd>
                    </div>
                  ) : null}
                  {selected.alasan ? (
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-500">Alasan perubahan</dt>
                      <dd className="text-right font-medium text-slate-900">{selected.alasan}</dd>
                    </div>
                  ) : null}
                </dl>
                <p className="mt-4 text-base text-slate-700">
                  {selectedTugasCount > 0
                    ? `${selectedTugasCount} tugas untuk mata kuliah ini di kelas ini.`
                    : 'Belum ada tugas untuk mata kuliah ini di kelas ini.'}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link
                    to={academicKelas(selected.kelas_id)}
                    className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-4 text-base font-medium text-slate-900 hover:bg-slate-50"
                  >
                    Lihat kelas
                  </Link>
                  {canEdit ? (
                    <Link
                      to={academicJadwalUbah(selected.id)}
                      state={{ jadwal: selected }}
                      className="inline-flex h-11 items-center rounded-lg bg-primary-700 px-4 text-base font-medium text-white hover:bg-primary-600"
                    >
                      Ubah jadwal
                    </Link>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className={cardCls}>
                <p className="text-base text-slate-700">Pilih satu jadwal untuk melihat detail pertemuan.</p>
              </div>
            )}
          </aside>
        </div>
      )}
    </main>
  )
}
