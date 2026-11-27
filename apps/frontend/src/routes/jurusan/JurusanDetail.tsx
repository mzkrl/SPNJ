// SuperPNJ — routes/jurusan/JurusanDetail.tsx — halaman satu jurusan.
// Menampilkan: info jurusan, pengumuman jurusan, jadwal kuliah kelas perdana,
// dan mata kuliah jurusan. Bahasa polos, tanpa jargon dev.
//
// Perilaku bila API membatasi (aturan backend, lihat api.ts):
// - Pengumuman selalu dimuat (terlihat semua peran login).
// - Jadwal: mahasiswa hanya melihat kelasnya sendiri; dosen hanya kelas yang
//   ia ampu. Bila jadwal jurusan ini tidak boleh dilihat akun Anda, tampil
//   penjelasan polos — bukan halaman error.
// - Mata kuliah: sama — prodi lain hanya bisa dilihat admin jurusan.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError } from '@/api/client'
import { jurusanApi, type Pengumuman } from './api'
import { JURUSAN_LIST_PATH, formatJamRange, formatTanggalId, jurusanBySlug } from './data'
import type { JadwalKuliah, MataKuliah } from '../academic/types'
import { HARI_LIST } from '../academic/types'

const pageWrap = 'mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6'
const cardCls =
  'rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,.06)]'

const STATUS_LABEL: Record<string, string> = {
  aktif: 'Aktif',
  diganti: 'Berubah',
  diliburkan: 'Diliburkan',
}

function isTerbatas(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 403 || e.status === 404)
}

export default function JurusanDetail() {
  const { slug } = useParams<{ slug: string }>()
  const jurusan = jurusanBySlug(slug)

  const [pengumuman, setPengumuman] = useState<Pengumuman[]>([])
  const [jadwal, setJadwal] = useState<JadwalKuliah[]>([])
  const [matkul, setMatkul] = useState<MataKuliah[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [jadwalTerbatas, setJadwalTerbatas] = useState(false)
  const [matkulTerbatas, setMatkulTerbatas] = useState(false)

  const load = useCallback(async () => {
    if (!jurusan) return
    setLoading(true)
    setError(null)
    setJadwalTerbatas(false)
    setMatkulTerbatas(false)
    try {
      const p = await jurusanApi.listPengumuman(jurusan.kelasId)
      setPengumuman(p.data)
    } catch (e) {
      setError(e)
      setPengumuman([])
    }
    try {
      const j = await jurusanApi.listJadwal(jurusan.kelasId)
      setJadwal([...j.data].sort((a, b) => {
        const hari = HARI_LIST.indexOf(a.hari) - HARI_LIST.indexOf(b.hari)
        return hari !== 0 ? hari : a.jam_mulai.localeCompare(b.jam_mulai)
      }))
    } catch (e) {
      if (isTerbatas(e)) {
        setJadwalTerbatas(true)
        setJadwal([])
      } else {
        setJadwal([])
      }
    }
    try {
      setMatkul(await jurusanApi.listMataKuliah(jurusan.prodi))
    } catch (e) {
      if (isTerbatas(e)) {
        setMatkulTerbatas(true)
        setMatkul([])
      } else {
        setMatkul([])
      }
    } finally {
      setLoading(false)
    }
  }, [jurusan])

  useEffect(() => {
    void load()
  }, [load])

  const jadwalPerHari = useMemo(() => {
    const map = new Map<string, JadwalKuliah[]>()
    for (const h of HARI_LIST) map.set(h, [])
    for (const j of jadwal) map.get(j.hari)?.push(j)
    return [...map.entries()].filter(([, items]) => items.length > 0)
  }, [jadwal])

  if (!jurusan) {
    return (
      <main className={pageWrap}>
        <h1 className="text-2xl font-bold text-slate-900">Jurusan tidak ditemukan</h1>
        <p className="mt-1 text-base text-slate-700">
          Alamat jurusan tidak dikenal. Periksa kembali tautan yang Anda buka.
        </p>
        <Link to={JURUSAN_LIST_PATH} className="mt-4 inline-block text-base font-medium text-blue-700 underline">
          ← Kembali ke daftar jurusan
        </Link>
      </main>
    )
  }

  return (
    <main className={pageWrap}>
      <Link to={JURUSAN_LIST_PATH} className="text-base font-medium text-blue-700 underline">
        ← Semua jurusan
      </Link>
      <h1 className="mt-2 text-2xl font-bold text-slate-900">{jurusan.nama}</h1>
      <p className="mt-1 text-base text-slate-700">{jurusan.deskripsi}</p>
      <p className="mt-2 text-base">
        <a href={jurusan.urlAsli} target="_blank" rel="noreferrer" className="font-medium text-blue-700 underline">
          Situs asli jurusan ↗
        </a>
      </p>

      {error ? (
        <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="text-base font-semibold text-red-700">Gagal memuat pengumuman.</p>
          <p className="mt-1 text-base text-slate-900">
            {error instanceof ApiError ? error.message : 'Terjadi kesalahan. Coba lagi.'}
          </p>
        </div>
      ) : null}

      {/* Pengumuman jurusan */}
      <section aria-label="Pengumuman jurusan" className={`${cardCls} mt-6`}>
        <h2 className="text-lg font-semibold text-slate-900">Pengumuman</h2>
        {loading ? (
          <p className="mt-2 text-base text-slate-700">Memuat…</p>
        ) : pengumuman.length === 0 ? (
          <p className="mt-2 text-base text-slate-700">
            Belum ada pengumuman untuk jurusan ini.
          </p>
        ) : (
          <ul className="mt-3 space-y-4">
            {pengumuman.map((p) => (
              <li key={p.id} className="border-t border-slate-100 pt-3 first:border-t-0 first:pt-0">
                <p className="flex flex-wrap items-center gap-2 text-base font-semibold text-slate-900">
                  {p.judul}
                  {p.prioritas === 'penting' ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-sm font-medium text-amber-800">
                      Penting
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 text-sm text-slate-600">{formatTanggalId(p.created_at)}</p>
                <p className="mt-1 text-base whitespace-pre-line text-slate-700">{p.isi}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Jadwal kuliah kelas perdana */}
      <section aria-label="Jadwal kuliah" className={`${cardCls} mt-4`}>
        <h2 className="text-lg font-semibold text-slate-900">Jadwal Kuliah</h2>
        <p className="mt-1 text-base text-slate-700">Kelas {jurusan.kelasNama} — jadwal mingguan berulang.</p>
        {loading ? (
          <p className="mt-2 text-base text-slate-700">Memuat…</p>
        ) : jadwalTerbatas ? (
          <p className="mt-2 text-base text-slate-700">
            Jadwal jurusan ini hanya bisa dilihat oleh admin jurusan. Mahasiswa melihat jadwal
            kelasnya sendiri di halaman Akademik.
          </p>
        ) : jadwal.length === 0 ? (
          <p className="mt-2 text-base text-slate-700">
            Belum ada jadwal kuliah yang tercatat untuk kelas ini.
          </p>
        ) : (
          jadwalPerHari.map(([hari, items]) => (
            <div key={hari} className="mt-3">
              <h3 className="text-base font-semibold text-slate-900">{hari}</h3>
              <ul className="mt-1 space-y-2">
                {items.map((j) => (
                  <li key={j.id} className="rounded-lg border border-slate-100 p-3">
                    <p className="text-base font-medium text-slate-900">
                      {j.mata_kuliah_nama ?? 'Mata kuliah tidak tersedia'}
                      {j.mata_kuliah_kode ? ` (${j.mata_kuliah_kode})` : ''}
                    </p>
                    <p className="mt-0.5 text-base text-slate-700">
                      {formatJamRange(j.jam_mulai, j.jam_selesai)}
                      {j.dosen_nama ? ` · ${j.dosen_nama}` : ''}
                      {` · ${STATUS_LABEL[j.status] ?? 'Status tidak diketahui'}`}
                    </p>
                    {j.alasan ? <p className="mt-0.5 text-sm text-slate-600">{j.alasan}</p> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>

      {/* Mata kuliah */}
      <section aria-label="Mata kuliah" className={`${cardCls} mt-4`}>
        <h2 className="text-lg font-semibold text-slate-900">Mata Kuliah</h2>
        {loading ? (
          <p className="mt-2 text-base text-slate-700">Memuat…</p>
        ) : matkulTerbatas ? (
          <p className="mt-2 text-base text-slate-700">
            Daftar mata kuliah jurusan lain hanya bisa dilihat oleh admin jurusan.
          </p>
        ) : matkul.length === 0 ? (
          <p className="mt-2 text-base text-slate-700">
            Belum ada mata kuliah yang tercatat untuk jurusan ini.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {matkul.map((m) => (
              <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-slate-100 pt-2 first:border-t-0 first:pt-0">
                <span className="text-base text-slate-900">
                  {m.kode} — {m.nama}
                </span>
                <span className="text-base text-slate-700">
                  {m.sks} SKS · Semester {m.semester}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
