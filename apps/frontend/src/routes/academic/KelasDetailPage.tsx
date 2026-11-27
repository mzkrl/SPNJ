// SuperPNJ — routes/academic/KelasDetailPage.tsx — Layar Detail Kelas (A11).
// Endpoint A11: GET /kelas/{kelasId} (detail + wali kelas + jumlah mahasiswa).
// "Daftar pertemuan" kelas = jadwal mingguan kelas itu (A01 ?kelas_id=) —
// TIDAK ADA endpoint `class_sessions` di OpenAPI maupun skema DB (lihat
// README.md); pertemuan di sini adalah slot jadwal_kuliah, sesuai sumber
// bentrok tertinggi (panduan §3.4). Design-system §6.2: A11 boleh dipotong,
// tetapi tugas ini memintanya — jadi dibangun dengan data yang sama.

import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Clock, MapPin, User } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { academicApi } from './api'
import { compareJadwal, formatJamRange } from './helpers'
import { cardCls, EmptyState, ErrorBox, ListSkeleton, pageWrap, StatusBadge } from './shared'
import type { JadwalKuliah, KelasDetail, MataKuliah } from './types'
import { HARI_LIST } from './types'
import { ROUTES, academicJadwalUbah } from '@/lib/routes'

export default function KelasDetailPage() {
  const { kelasId = '' } = useParams()
  const { hasRole } = useAuth()
  const [kelas, setKelas] = useState<KelasDetail | null>(null)
  const [jadwal, setJadwal] = useState<JadwalKuliah[]>([])
  const [matkul, setMatkul] = useState<Map<string, MataKuliah>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)

  const canEdit = hasRole('dosen') || hasRole('admin_jurusan')

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setError(null)
      try {
        const [kelasRes, jadwalRes, matkulRes] = await Promise.all([
          academicApi.getKelas(kelasId),
          academicApi.listJadwal({ kelas_id: kelasId }),
          academicApi.listMataKuliah(),
        ])
        if (cancelled) return
        setKelas(kelasRes)
        setJadwal([...jadwalRes.data].sort(compareJadwal))
        setMatkul(new Map(matkulRes.map((m) => [m.id, m])))
      } catch (e) {
        if (!cancelled) setError(e)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [kelasId])

  const grouped = useMemo(() => {
    const map = new Map<string, JadwalKuliah[]>()
    for (const h of HARI_LIST) map.set(h, [])
    for (const j of jadwal) map.get(j.hari)?.push(j)
    return [...map.entries()].filter(([, items]) => items.length > 0)
  }, [jadwal])

  return (
    <main className={pageWrap}>
      <Link to={ROUTES.academicJadwal} className="inline-flex items-center gap-1.5 text-base font-medium text-primary-700 hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> Kembali ke jadwal
      </Link>

      {loading ? (
        <div className="mt-4">
          <ListSkeleton rows={4} />
        </div>
      ) : error ? (
        <div className="mt-4">
          <ErrorBox error={error} title="Detail kelas tidak bisa dimuat." />
        </div>
      ) : kelas ? (
        <>
          <h1 className="mt-4 text-2xl font-bold text-slate-900">Kelas {kelas.nama}</h1>
          <p className="mt-1 text-base text-slate-700">
            {kelas.prodi} · Angkatan {kelas.angkatan}
          </p>

          <section aria-label="Informasi kelas" className={`${cardCls} mt-4`}>
            <dl className="grid gap-3 text-base sm:grid-cols-3">
              <div>
                <dt className="text-slate-500">Wali kelas</dt>
                <dd className="mt-1 inline-flex items-center gap-1.5 font-medium text-slate-900">
                  <User className="size-4" aria-hidden /> {kelas.wali_kelas_nama ?? 'Belum ditentukan'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Jumlah mahasiswa</dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {kelas.jumlah_mahasiswa !== null && kelas.jumlah_mahasiswa !== undefined
                    ? `${kelas.jumlah_mahasiswa} mahasiswa`
                    : 'Tidak tersedia'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Pertemuan per minggu</dt>
                <dd className="mt-1 font-medium text-slate-900">{jadwal.length} jadwal</dd>
              </div>
            </dl>
          </section>

          <section aria-label="Daftar pertemuan" className="mt-6">
            <h2 className="text-xl font-semibold text-slate-900">Daftar pertemuan</h2>
            <p className="mt-1 text-base text-slate-700">
              Slot jadwal mingguan kelas ini (jadwal_kuliah). Tidak ada daftar pertemuan
              terpisah di sistem — jadwal mingguan inilah pertemuan kelas.
            </p>
            {jadwal.length === 0 ? (
              <div className="mt-4">
                <EmptyState title="Belum ada pertemuan terjadwal untuk kelas ini." hint="Jadwal kelas ini mungkin belum diisi di data demo." />
              </div>
            ) : (
              <div className="mt-4 space-y-6">
                {grouped.map(([hari, items]) => (
                  <div key={hari}>
                    <h3 className="text-base font-semibold text-slate-900">{hari}</h3>
                    <ul className="mt-2 space-y-3">
                      {items.map((j) => (
                        <li key={j.id} className={cardCls}>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <span className="text-base font-semibold text-slate-900">
                              {j.mata_kuliah_nama ?? 'Mata kuliah tidak tersedia'}
                              {matkul.get(j.mata_kuliah_id)?.kode ? ` (${matkul.get(j.mata_kuliah_id)?.kode})` : ''}
                              {matkul.get(j.mata_kuliah_id) ? ` · ${matkul.get(j.mata_kuliah_id)?.sks} SKS` : ''}
                            </span>
                            <StatusBadge status={j.status} />
                          </div>
                          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700">
                            <span className="inline-flex items-center gap-1.5">
                              <Clock className="size-4" aria-hidden /> {formatJamRange(j.jam_mulai, j.jam_selesai)} WIB
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <MapPin className="size-4" aria-hidden /> {j.ruangan_nama ?? 'Ruangan tidak tersedia'}
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <User className="size-4" aria-hidden /> {j.dosen_nama ?? 'Dosen belum ditentukan'}
                            </span>
                          </div>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <Link
                              to={`${ROUTES.academicJadwal}?jadwal_id=${j.id}`}
                              className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-4 text-base font-medium text-slate-900 hover:bg-slate-50"
                            >
                              Lihat di jadwal
                            </Link>
                            {canEdit ? (
                              <Link
                                to={academicJadwalUbah(j.id)}
                                state={{ jadwal: j }}
                                className="inline-flex h-11 items-center rounded-lg bg-primary-700 px-4 text-base font-medium text-white hover:bg-primary-600"
                              >
                                Ubah jadwal
                              </Link>
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      ) : null}
    </main>
  )
}
