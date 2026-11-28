// Modul G — Academia: EDOM (evaluasi dosen oleh mahasiswa).
// Mahasiswa: isi evaluasi (5 aspek, skor 1–5) + daftar yang sudah diisi.
// Dosen: agregat dirinya sendiri (rata-rata per aspek + jumlah responden).
// Admin: agregat dosen mana pun (masukkan ID dosen).

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/client'
import { useAuth, type Me } from '@/lib/auth'
import { edomDosenSummary, listDosen, listMataKuliah, listSemester, myEdom, submitEdom } from './api'
import type { DosenLookup, Edom, EdomAgregat, MataKuliahLookup } from './types'
import { EDOM_ASPEK } from './types'
import { MataKuliahField, opsiSemester } from './Nilai'

/** Nama dosen untuk form agregat: dosen melihat NAMANYA sendiri, bukan
 *  UUID id sesi login (defect verifikasi ulang 28 Nov 2026: field "Nama
 *  dosen" menampilkan UUID mentah yang disabled). UUID tetap dipakai
 *  sebagai nilai yang dikirim ke API — hanya tidak pernah ditampilkan. */
export function namaDosenTampil(me: Me | null): string {
  return me?.nama ?? ''
}

/** Label satu dosen di picker: "Demo Dosen — NIDN 0001018001". */
export function labelDosen(d: DosenLookup): string {
  return `${d.nama} — NIDN ${d.nidn}`
}

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

const SKOR_OPTIONS = [1, 2, 3, 4, 5]

export default function EdomPage() {
  const { me } = useAuth()
  const isMahasiswa = me?.role_aktif === 'mahasiswa'
  const isDosen = me?.role_aktif === 'dosen'
  const isAdmin = me?.role_aktif === 'admin_jurusan' || me?.role_aktif === 'super_admin'

  const [items, setItems] = useState<Edom[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [dosenId, setDosenId] = useState('')
  const [mkId, setMkId] = useState('')
  const [semester, setSemester] = useState('2025/2026-genap')
  const [skor, setSkor] = useState<Record<string, number>>({
    skor_1: 5,
    skor_2: 5,
    skor_3: 5,
    skor_4: 5,
    skor_5: 5,
  })
  const [komentar, setKomentar] = useState('')
  const [submitMsg, setSubmitMsg] = useState('')
  const [submitErr, setSubmitErr] = useState('')

  const [agregatDosenId, setAgregatDosenId] = useState('')
  const [agregatSemester, setAgregatSemester] = useState('')
  const [agregat, setAgregat] = useState<EdomAgregat | null>(null)
  const [agregatLoading, setAgregatLoading] = useState(false)
  const [agregatErr, setAgregatErr] = useState('')

  // Lookup picker (putaran perbaikan 2, item 14): dosen + matkul +
  // semester. Mahasiswa butuh ketiganya untuk "Isi EDOM" (sebelumnya
  // free-text nama -> 400 "must match format uuid" karena API mau UUID);
  // admin butuh daftar dosen untuk agregat.
  const [dosenOptions, setDosenOptions] = useState<DosenLookup[]>([])
  const [matkulOptions, setMatkulOptions] = useState<MataKuliahLookup[]>([])
  const [semesterOptions, setSemesterOptions] = useState<string[]>([])

  useEffect(() => {
    if (!isMahasiswa && !isAdmin) return
    let cancelled = false
    void listDosen()
      .then((list) => {
        if (!cancelled) setDosenOptions(list)
      })
      .catch(() => {
        if (!cancelled) setDosenOptions([])
      })
    void listSemester()
      .then((list) => {
        if (!cancelled) setSemesterOptions(list)
      })
      .catch(() => {
        if (!cancelled) setSemesterOptions([])
      })
    if (isMahasiswa) {
      void listMataKuliah()
        .then((list) => {
          if (!cancelled) setMatkulOptions(list)
        })
        .catch(() => {
          if (!cancelled) setMatkulOptions([])
        })
    }
    return () => {
      cancelled = true
    }
  }, [isMahasiswa, isAdmin])

  const loadSaya = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { items: list } = await myEdom({ per_page: 50 })
      setItems(list)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (isMahasiswa) void loadSaya()
    else setLoading(false)
  }, [isMahasiswa, loadSaya])

  // Dosen: agregat dirinya sendiri langsung terisi (ID dari sesi login).
  useEffect(() => {
    if (isDosen && me) setAgregatDosenId(me.id)
  }, [isDosen, me])

  async function submitForm(e: React.FormEvent) {
    e.preventDefault()
    setSubmitMsg('')
    setSubmitErr('')
    try {
      await submitEdom({
        dosen_id: dosenId.trim(),
        mata_kuliah_id: mkId.trim(),
        semester: semester.trim(),
        skor_1: skor.skor_1,
        skor_2: skor.skor_2,
        skor_3: skor.skor_3,
        skor_4: skor.skor_4,
        skor_5: skor.skor_5,
        komentar: komentar.trim() || undefined,
      })
      setSubmitMsg('Evaluasi terkirim. Terima kasih atas penilaian Anda.')
      setKomentar('')
      await loadSaya()
    } catch (err) {
      setSubmitErr(errMessage(err))
    }
  }

  async function submitAgregat(e: React.FormEvent) {
    e.preventDefault()
    setAgregatLoading(true)
    setAgregatErr('')
    try {
      const data = await edomDosenSummary(
        agregatDosenId.trim(),
        agregatSemester.trim() || undefined,
      )
      setAgregat(data)
    } catch (err) {
      setAgregatErr(errMessage(err))
    } finally {
      setAgregatLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl p-6">
      <h1 className="text-2xl font-bold">EDOM — Evaluasi Dosen oleh Mahasiswa</h1>
      <p className="mt-1 text-slate-600">
        Nilai kinerja dosen per mata kuliah (skor 1–5, lima aspek). Satu mahasiswa
        hanya bisa mengisi satu kali per dosen, mata kuliah, dan semester.
      </p>

      {isMahasiswa ? (
        <>
          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-lg font-semibold">Isi evaluasi</h2>
            <form className="mt-4 flex flex-col gap-4" onSubmit={submitForm}>
              <div className="flex flex-wrap gap-3">
                <label className="flex flex-col gap-1 text-sm font-medium">
                  Nama dosen
                  <select
                    value={dosenOptions.some((d) => d.id === dosenId) ? dosenId : ''}
                    onChange={(e) => setDosenId(e.target.value)}
                    required
                    className="h-11 w-72 max-w-full rounded-lg border border-slate-300 bg-white px-3"
                  >
                    <option value="">Pilih dosen…</option>
                    {dosenOptions.map((d) => (
                      <option key={d.id} value={d.id}>
                        {labelDosen(d)}
                      </option>
                    ))}
                  </select>
                </label>
                <MataKuliahField
                  id="edom-matkul"
                  label="Mata kuliah"
                  value={mkId}
                  onChange={setMkId}
                  options={matkulOptions}
                />
                <label className="flex flex-col gap-1 text-sm font-medium">
                  Semester
                  <select
                    value={semester}
                    onChange={(e) => setSemester(e.target.value)}
                    required
                    className="h-11 rounded-lg border border-slate-300 bg-white px-3"
                  >
                    {opsiSemester(semesterOptions, semester).map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {EDOM_ASPEK.map((aspek) => (
                  <label key={aspek.key} className="flex flex-col gap-1 text-sm font-medium">
                    {aspek.label}
                    <select
                      value={skor[aspek.key]}
                      onChange={(e) =>
                        setSkor((prev) => ({ ...prev, [aspek.key]: Number(e.target.value) }))
                      }
                      className="h-11 rounded-lg border border-slate-300 bg-white px-3"
                    >
                      {SKOR_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          {s} — {s === 5 ? 'Sangat baik' : s === 4 ? 'Baik' : s === 3 ? 'Cukup' : s === 2 ? 'Kurang' : 'Sangat kurang'}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Komentar (opsional — tidak ditampilkan ke dosen per nama, hanya agregat)
                <textarea
                  value={komentar}
                  onChange={(e) => setKomentar(e.target.value)}
                  rows={3}
                  placeholder="Saran untuk dosen…"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </label>
              <span>
                <Button type="submit">Kirim evaluasi</Button>
              </span>
            </form>
            {submitMsg ? <p className="mt-3 text-sm text-green-700">{submitMsg}</p> : null}
            {submitErr ? <p className="mt-3 text-sm text-red-700">{submitErr}</p> : null}
          </section>

          <section className="mt-6">
            <h2 className="text-lg font-semibold">Evaluasi yang sudah saya isi</h2>
            {loading ? (
              <p className="mt-2">Memuat…</p>
            ) : error ? (
              <p className="mt-2 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
                {error}{' '}
                <button type="button" className="underline" onClick={() => void loadSaya()}>
                  Coba lagi
                </button>
              </p>
            ) : items.length === 0 ? (
              <p className="mt-2 text-slate-600">Belum ada evaluasi yang diisi.</p>
            ) : (
              <table className="mt-2 w-full overflow-hidden rounded-xl border border-slate-200 bg-white text-left text-sm shadow-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3">Dosen</th>
                    <th className="px-4 py-3">Mata kuliah</th>
                    <th className="px-4 py-3">Semester</th>
                    <th className="px-4 py-3">Rata-rata skor saya</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((e) => (
                    <tr key={e.id} className="border-t border-slate-200">
                      <td className="px-4 py-3">{e.dosen_nama ?? 'Nama belum tersedia'}</td>
                      <td className="px-4 py-3">
                        {e.mata_kuliah_nama ?? '—'}
                        {e.mata_kuliah_kode ? ` (${e.mata_kuliah_kode})` : ''}
                      </td>
                      <td className="px-4 py-3">{e.semester}</td>
                      <td className="px-4 py-3">
                        {((e.skor_1 + e.skor_2 + e.skor_3 + e.skor_4 + e.skor_5) / 5).toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      ) : null}

      {isDosen || isAdmin ? (
        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-lg font-semibold">Agregat EDOM dosen</h2>
          <p className="mt-1 text-sm text-slate-600">
            Rata-rata per aspek + jumlah responden. Komentar per-mahasiswa tidak
            ditampilkan (agregat saja).
          </p>
          <form className="mt-4 flex flex-wrap gap-3" onSubmit={submitAgregat}>
            {isDosen ? (
              <label className="flex flex-col gap-1 text-sm font-medium">
                Nama dosen
                <input
                  value={namaDosenTampil(me)}
                  disabled
                  placeholder="Nama dosen"
                  className="h-11 w-72 max-w-full rounded-lg border border-slate-300 bg-white px-3 disabled:bg-slate-100"
                />
              </label>
            ) : (
              <label className="flex flex-col gap-1 text-sm font-medium">
                Nama dosen
                <select
                  value={dosenOptions.some((d) => d.id === agregatDosenId) ? agregatDosenId : ''}
                  onChange={(e) => setAgregatDosenId(e.target.value)}
                  required
                  className="h-11 w-72 max-w-full rounded-lg border border-slate-300 bg-white px-3"
                >
                  <option value="">Pilih dosen…</option>
                  {dosenOptions.map((d) => (
                    <option key={d.id} value={d.id}>
                      {labelDosen(d)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex flex-col gap-1 text-sm font-medium">
              Semester (opsional)
              <select
                value={agregatSemester}
                onChange={(e) => setAgregatSemester(e.target.value)}
                className="h-11 rounded-lg border border-slate-300 bg-white px-3"
              >
                <option value="">Semua semester</option>
                {opsiSemester(semesterOptions).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <span className="flex items-end">
              <Button type="submit">Lihat agregat</Button>
            </span>
          </form>
          {agregatErr ? <p className="mt-3 text-sm text-red-700">{agregatErr}</p> : null}
          {agregatLoading ? (
            <p className="mt-3">Memuat agregat…</p>
          ) : agregat ? (
            <div className="mt-4">
              <p className="text-sm text-slate-600">
                {agregat.dosen_nama ?? 'Nama belum tersedia'} ·{' '}
                {agregat.semester ?? 'semua semester'} · {agregat.jumlah_responden} responden
              </p>
              {agregat.jumlah_responden === 0 ? (
                <p className="mt-2 text-slate-600">Belum ada responden.</p>
              ) : (
                <ul className="mt-2 space-y-2 text-sm">
                  {EDOM_ASPEK.map((aspek) => (
                    <li key={aspek.key} className="flex justify-between gap-2">
                      <span>{aspek.label}</span>
                      <span className="font-semibold">
                        {agregat.rata_rata[aspek.key] === null
                          ? '—'
                          : agregat.rata_rata[aspek.key]?.toFixed(2)}
                      </span>
                    </li>
                  ))}
                  <li className="flex justify-between gap-2 border-t border-slate-200 pt-2 font-semibold">
                    <span>Keseluruhan</span>
                    <span>
                      {agregat.rata_rata.keseluruhan === null
                        ? '—'
                        : agregat.rata_rata.keseluruhan.toFixed(2)}
                    </span>
                  </li>
                </ul>
              )}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}
