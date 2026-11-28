// Modul G — Academia: nilai + IPK + transkrip.
// Mahasiswa: tabel nilai, IPK, dan transkrip per semester.
// Dosen/admin: daftar nilai sesuai lingkup + input/ubah nilai + rekap nilai
// satu mata kuliah. Peran lain (ormawa/pengelola/panitia): empty state yang
// jelas, bukan halaman kosong (walkthrough 28 Nov 2026 #5).

import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/client'
import { useAuth } from '@/lib/auth'
import { ROUTES } from '@/lib/routes'
import { inputNilai, listKelas, listMahasiswa, listMataKuliah, listNilaiKelas, listNilaiPeran, listSemester, myNilai, myTranskrip } from './api'
import type { KelasLookup, MahasiswaLookup, MataKuliahLookup, Nilai, NilaiHuruf, NilaiLingkup, NilaiPeran, Transkrip } from './types'
import { LINGKUP_NILAI_LABEL } from './types'

/** Opsi semester untuk picker: unik + terbaru dulu ('2026/2027-genap'
 *  sebelum '2026/2027-ganjil' — urutan string menurun = kronologis
 *  menurun untuk format 'YYYY/YYYY-ganjil/genap'). `nilaiSaatIni`
 *  (mis. default form) dipertahankan bila belum ada di data — supaya form
 *  tidak kehilangan nilai yang sudah terisi saat daftar dimuat. */
export function opsiSemester(daftar: string[], nilaiSaatIni?: string): string[] {
  const set = new Set(daftar.filter((s) => s.trim() !== ''))
  if (nilaiSaatIni && nilaiSaatIni.trim() !== '') set.add(nilaiSaatIni)
  return [...set].sort().reverse()
}

/** Label satu mahasiswa di picker: "Demo Mahasiswa — NIM 23010001". */
export function labelMahasiswa(m: MahasiswaLookup): string {
  return `${m.nama} — NIM ${m.nim}`
}

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

const NILAI_HURUF_OPTIONS: NilaiHuruf[] = ['A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'D', 'E']

/** Select mata kuliah (value = id) bila daftar tersedia; bila daftar gagal
 *  dimuat / kosong, jatuh kembali ke input teks — backend me-resolve nama
 *  atau kode ke id dan mengembalikan 400 Bahasa Indonesia + daftar kandidat
 *  bila tidak ketemu/ambigu (walkthrough 28 Nov 2026 dosen D6 / admin D3).
 *  Dipakai ulang form EDOM (Edom.tsx). */
export function MataKuliahField({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  options: MataKuliahLookup[]
}) {
  if (options.length === 0) {
    return (
      <label className="flex flex-col gap-1 text-sm font-medium">
        {label}
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
          placeholder="mis. Algoritma & Pemrograman"
          className="h-11 w-72 max-w-full rounded-lg border border-slate-300 bg-white px-3"
        />
      </label>
    )
  }
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      <select
        id={id}
        value={options.some((m) => m.id === value) ? value : ''}
        onChange={(e) => onChange(e.target.value)}
        required
        className="h-11 w-72 max-w-full rounded-lg border border-slate-300 bg-white px-3"
      >
        <option value="">Pilih mata kuliah…</option>
        {options.map((m) => (
          <option key={m.id} value={m.id}>
            {m.nama} ({m.kode})
          </option>
        ))}
      </select>
    </label>
  )
}

export default function NilaiPage() {
  const { me } = useAuth()
  // Komponen ini dipakai dua route (academiaRoutes.tsx): /akademia/nilai dan
  // /akademia/transkrip — judul mengikuti route yang sedang dibuka, sesuai
  // nav + document.title (AppShell sudah memetakan keduanya).
  const { pathname } = useLocation()
  const isTranskrip = pathname.endsWith('/transkrip')
  const judul = isTranskrip ? 'Transkrip' : 'Nilai & Wisuda'
  const subjudul = isTranskrip
    ? 'Transkrip nilai per semester, IPK kumulatif, dan total SKS.'
    : 'Nilai mata kuliah, IPK berbobot SKS, dan transkrip per semester.'
  const isMahasiswa = me?.role_aktif === 'mahasiswa'
  const isDosenAdmin =
    me?.role_aktif === 'dosen' ||
    me?.role_aktif === 'admin_jurusan' ||
    me?.role_aktif === 'super_admin'

  const [nilai, setNilai] = useState<Nilai[]>([])
  const [ipk, setIpk] = useState<number | null>(null)
  const [totalSks, setTotalSks] = useState(0)
  const [transkrip, setTranskrip] = useState<Transkrip | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Daftar nilai sesuai peran (non-mahasiswa) — GET /api/v1/akademia/nilai.
  const [peranNilai, setPeranNilai] = useState<NilaiPeran | null>(null)
  const [peranLoading, setPeranLoading] = useState(true)
  const [peranError, setPeranError] = useState('')

  // Daftar mata kuliah untuk picker (dosen/admin) — GET /api/v1/mata-kuliah.
  const [matkulOptions, setMatkulOptions] = useState<MataKuliahLookup[]>([])

  // Lookup picker (putaran perbaikan 2, item 4/9): kelas + mahasiswa +
  // semester untuk form input nilai + rekap.
  const [kelasOptions, setKelasOptions] = useState<KelasLookup[]>([])
  const [kelasFilter, setKelasFilter] = useState('')
  const [mahasiswaOptions, setMahasiswaOptions] = useState<MahasiswaLookup[]>([])
  const [semesterOptions, setSemesterOptions] = useState<string[]>([])

  const [inputMhsId, setInputMhsId] = useState('')
  const [inputMkId, setInputMkId] = useState('')
  const [inputSemester, setInputSemester] = useState('2025/2026-genap')
  const [inputHuruf, setInputHuruf] = useState<NilaiHuruf>('A')
  const [inputAngka, setInputAngka] = useState('')
  const [inputMsg, setInputMsg] = useState('')
  const [inputErr, setInputErr] = useState('')

  const [rekapMkId, setRekapMkId] = useState('')
  const [rekapSemester, setRekapSemester] = useState('')
  const [rekap, setRekap] = useState<Nilai[]>([])
  const [rekapTotal, setRekapTotal] = useState(0)
  const [rekapLoading, setRekapLoading] = useState(false)
  const [rekapErr, setRekapErr] = useState('')

  const loadSaya = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [n, t] = await Promise.all([myNilai(), myTranskrip()])
      setNilai(n.items)
      setIpk(n.ipk)
      setTotalSks(n.total_sks)
      setTranskrip(t)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  const loadPeran = useCallback(async () => {
    setPeranLoading(true)
    setPeranError('')
    try {
      const r = await listNilaiPeran({ per_page: 100 })
      setPeranNilai({
        items: r.items,
        total: r.total,
        lingkup: r.lingkup as NilaiLingkup,
        ipk: r.ipk,
        total_sks: r.total_sks,
      })
    } catch (e) {
      setPeranError(errMessage(e))
    } finally {
      setPeranLoading(false)
    }
  }, [])

  useEffect(() => {
    if (isMahasiswa) void loadSaya()
    else setLoading(false)
  }, [isMahasiswa, loadSaya])

  useEffect(() => {
    if (!isMahasiswa) void loadPeran()
  }, [isMahasiswa, loadPeran])

  useEffect(() => {
    if (!isDosenAdmin) return
    let cancelled = false
    void listMataKuliah()
      .then((list) => {
        if (!cancelled) setMatkulOptions(list)
      })
      .catch(() => {
        // Daftar gagal dimuat: form tetap bisa dipakai lewat input teks
        // (MataKuliahField jatuh kembali ke textbox + resolve server-side).
        if (!cancelled) setMatkulOptions([])
      })
    void listKelas()
      .then((list) => {
        if (!cancelled) setKelasOptions(list)
      })
      .catch(() => {
        if (!cancelled) setKelasOptions([])
      })
    void listSemester()
      .then((list) => {
        if (!cancelled) setSemesterOptions(list)
      })
      .catch(() => {
        if (!cancelled) setSemesterOptions([])
      })
    return () => {
      cancelled = true
    }
  }, [isDosenAdmin])

  // Mahasiswa untuk picker — dimuat ulang tiap kelas filter berubah
  // (kosong = semua kelas). Pilihan mahasiswa ikut di-reset di onChange
  // kelas supaya tidak tersisa id dari kelas lain.
  useEffect(() => {
    if (!isDosenAdmin) return
    let cancelled = false
    void listMahasiswa(kelasFilter || undefined)
      .then((list) => {
        if (!cancelled) setMahasiswaOptions(list)
      })
      .catch(() => {
        if (!cancelled) setMahasiswaOptions([])
      })
    return () => {
      cancelled = true
    }
  }, [isDosenAdmin, kelasFilter])

  async function submitInput(e: React.FormEvent) {
    e.preventDefault()
    setInputMsg('')
    setInputErr('')
    try {
      const angka = inputAngka.trim() === '' ? undefined : Number(inputAngka)
      await inputNilai({
        mahasiswa_id: inputMhsId.trim(),
        mata_kuliah_id: inputMkId.trim(),
        semester: inputSemester.trim(),
        nilai_huruf: inputHuruf,
        nilai_angka: angka,
      })
      setInputMsg('Nilai tersimpan.')
      setInputAngka('')
      // Daftar di atas ikut segar supaya nilai yang baru diinput terlihat.
      void loadPeran()
    } catch (err) {
      // Pesan 400 server ditampilkan apa adanya — sudah Bahasa Indonesia,
      // termasuk daftar kandidat bila nama ambigu/tidak ketemu.
      setInputErr(errMessage(err))
    }
  }

  async function submitRekap(e: React.FormEvent) {
    e.preventDefault()
    setRekapLoading(true)
    setRekapErr('')
    try {
      const { items: list, total } = await listNilaiKelas({
        mata_kuliah_id: rekapMkId.trim(),
        semester: rekapSemester.trim() || undefined,
        per_page: 100,
      })
      setRekap(list)
      setRekapTotal(total)
    } catch (err) {
      setRekapErr(errMessage(err))
    } finally {
      setRekapLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl p-6">
      <h1 className="text-2xl font-bold">{judul}</h1>
      <p className="mt-1 text-slate-600">{subjudul}</p>

      {/* Tautan modul Academia — Presensi/EDOM/Wisuda (walkthrough 28 Nov 2026
          dosen D12: tidak ada di mana pun untuk dosen). Sidebar juga menautkan
          ketiganya sesuai peran; baris ini untuk yang membuka halaman ini. */}
      <p className="mt-3 text-sm">
        {isDosenAdmin ? (
          <>
            <Link to={ROUTES.academiaPresensi} className="font-medium text-blue-700 underline">
              Presensi
            </Link>
            {' · '}
            <Link to={ROUTES.academiaEdom} className="font-medium text-blue-700 underline">
              EDOM
            </Link>
            {' · '}
          </>
        ) : null}
        <Link to={ROUTES.academiaWisuda} className="font-medium text-blue-700 underline">
          Wisuda
        </Link>
      </p>

      {isMahasiswa ? (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-blue-100 p-4 text-blue-900">
              <p className="text-sm font-medium">IPK kumulatif</p>
              <p className="mt-1 text-2xl font-bold">{ipk === null ? '—' : ipk.toFixed(2)}</p>
            </div>
            <div className="rounded-xl bg-slate-100 p-4 text-slate-800">
              <p className="text-sm font-medium">Total SKS</p>
              <p className="mt-1 text-2xl font-bold">{totalSks}</p>
            </div>
            <div className="rounded-xl bg-slate-100 p-4 text-slate-800">
              <p className="text-sm font-medium">Mata kuliah dinilai</p>
              <p className="mt-1 text-2xl font-bold">{nilai.length}</p>
            </div>
          </div>

          <div className="mt-6" aria-live="polite">
            {loading ? (
              <p>Memuat nilai…</p>
            ) : error ? (
              <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
                {error}{' '}
                <button type="button" className="underline" onClick={() => void loadSaya()}>
                  Coba lagi
                </button>
              </p>
            ) : nilai.length === 0 ? (
              <p className="text-slate-600">Belum ada nilai.</p>
            ) : (
              <table className="w-full overflow-hidden rounded-xl border border-slate-200 bg-white text-left text-sm shadow-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3">Mata kuliah</th>
                    <th className="px-4 py-3">SKS</th>
                    <th className="px-4 py-3">Semester</th>
                    <th className="px-4 py-3">Huruf</th>
                    <th className="px-4 py-3">Angka</th>
                  </tr>
                </thead>
                <tbody>
                  {nilai.map((n) => (
                    <tr key={n.id} className="border-t border-slate-200">
                      <td className="px-4 py-3">
                        {n.mata_kuliah_nama ?? '—'}
                        {n.mata_kuliah_kode ? ` (${n.mata_kuliah_kode})` : ''}
                      </td>
                      <td className="px-4 py-3">{n.sks}</td>
                      <td className="px-4 py-3">{n.semester}</td>
                      <td className="px-4 py-3 font-semibold">{n.nilai_huruf}</td>
                      <td className="px-4 py-3">{n.nilai_angka.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Wisuda untuk mahasiswa (walkthrough 28 Nov 2026 mahasiswa 15:
              tidak ada seksi Wisuda sama sekali padahal label nav-nya ada). */}
          <section className="mt-8 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-lg font-semibold">Wisuda</h2>
            <p className="mt-1 text-sm text-slate-600">
              Pendaftaran wisuda periode aktif, status pendaftaran, dan syarat kelulusan.
            </p>
            <Link
              to={ROUTES.academiaWisuda}
              className="mt-3 inline-flex h-11 items-center rounded-lg bg-blue-700 px-4 text-base font-medium text-white hover:bg-blue-600"
            >
              Lihat pendaftaran wisuda
            </Link>
          </section>

          {transkrip && transkrip.semester.length > 0 ? (
            <section className="mt-8">
              <h2 className="text-lg font-semibold">Transkrip per semester</h2>
              <p className="mt-1 text-sm text-slate-600">
                IPK kumulatif: {transkrip.ipk_kumulatif === null ? '—' : transkrip.ipk_kumulatif.toFixed(2)} ·{' '}
                {transkrip.total_sks} SKS
              </p>
              <div className="mt-4 grid gap-4">
                {transkrip.semester.map((s) => (
                  <div key={s.semester} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="font-semibold">{s.semester}</h3>
                      <p className="text-sm text-slate-600">
                        IPK {s.ipk === null ? '—' : s.ipk.toFixed(2)} · {s.total_sks} SKS
                      </p>
                    </div>
                    <ul className="mt-2 space-y-1 text-sm">
                      {s.items.map((n) => (
                        <li key={n.id} className="flex justify-between gap-2">
                          <span>
                            {n.mata_kuliah_nama ?? '—'} ({n.sks} SKS)
                          </span>
                          <span className="font-semibold">
                            {n.nilai_huruf} · {n.nilai_angka.toFixed(2)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}

      {/* Daftar nilai sesuai peran — JANGAN blank untuk non-mahasiswa. */}
      {!isMahasiswa ? (
        <section className="mt-6" aria-live="polite">
          <h2 className="text-lg font-semibold">
            {peranNilai ? LINGKUP_NILAI_LABEL[peranNilai.lingkup] : 'Daftar nilai'}
          </h2>
          {peranLoading ? (
            <p className="mt-2">Memuat nilai…</p>
          ) : peranError ? (
            <p className="mt-2 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
              {peranError}{' '}
              <button type="button" className="underline" onClick={() => void loadPeran()}>
                Coba lagi
              </button>
            </p>
          ) : peranNilai && peranNilai.lingkup === 'tanpa-lingkup-nilai' ? (
            <div className="mt-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
              <p className="text-base font-semibold text-slate-900">Nilai tidak tersedia untuk peran ini</p>
              <p className="mt-1 text-sm text-slate-600">
                Daftar nilai hanya tersedia untuk mahasiswa (nilainya sendiri), dosen (kelas yang
                diampu), dan admin jurusan (nilai jurusan).
              </p>
              <p className="mt-3 text-sm">
                <Link to={ROUTES.academiaWisuda} className="font-medium text-blue-700 underline">
                  Buka Wisuda
                </Link>
              </p>
            </div>
          ) : peranNilai && peranNilai.items.length === 0 ? (
            <p className="mt-2 text-slate-600">
              {peranNilai.lingkup === 'kelas-diampu'
                ? 'Belum ada nilai untuk kelas yang Anda ampu.'
                : 'Belum ada nilai.'}
            </p>
          ) : peranNilai ? (
            <>
              {/* Kartu IPK (putaran perbaikan 2, item 6): angka IPK yang
                  dihitung server (rumus sama seperti halaman mahasiswa —
                  berbobot SKS) + total SKS + jumlah nilai di lingkup ini.
                  Sebelumnya hanya ada "N nilai · S SKS" tanpa angka IPK
                  (backend mengembalikan ipk null untuk non-mahasiswa). */}
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-blue-100 p-4 text-blue-900">
                  <p className="text-sm font-medium">IPK</p>
                  <p className="mt-1 text-2xl font-bold">{peranNilai.ipk === null ? '—' : peranNilai.ipk.toFixed(2)}</p>
                </div>
                <div className="rounded-xl bg-slate-100 p-4 text-slate-800">
                  <p className="text-sm font-medium">Total SKS</p>
                  <p className="mt-1 text-2xl font-bold">{peranNilai.total_sks}</p>
                </div>
                <div className="rounded-xl bg-slate-100 p-4 text-slate-800">
                  <p className="text-sm font-medium">Nilai tercatat</p>
                  <p className="mt-1 text-2xl font-bold">{peranNilai.total}</p>
                </div>
              </div>
              <p className="mt-1 text-sm text-slate-600">
                {peranNilai.total} nilai tercatat · {peranNilai.total_sks} SKS
                {peranNilai.ipk !== null ? ` · IPK ${peranNilai.ipk.toFixed(2)}` : ''}
              </p>
              <table className="mt-4 w-full overflow-hidden rounded-xl border border-slate-200 bg-white text-left text-sm shadow-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3">Mahasiswa</th>
                    <th className="px-4 py-3">Mata kuliah</th>
                    <th className="px-4 py-3">Semester</th>
                    <th className="px-4 py-3">Huruf</th>
                    <th className="px-4 py-3">Angka</th>
                  </tr>
                </thead>
                <tbody>
                  {peranNilai.items.map((n) => (
                    <tr key={n.id} className="border-t border-slate-200">
                      <td className="px-4 py-3">{n.mahasiswa_nama ?? '—'}</td>
                      <td className="px-4 py-3">
                        {n.mata_kuliah_nama ?? '—'}
                        {n.mata_kuliah_kode ? ` (${n.mata_kuliah_kode})` : ''}
                      </td>
                      <td className="px-4 py-3">{n.semester}</td>
                      <td className="px-4 py-3 font-semibold">{n.nilai_huruf}</td>
                      <td className="px-4 py-3">{n.nilai_angka.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-4 text-sm">
                <Link to={ROUTES.academiaWisuda} className="font-medium text-blue-700 underline">
                  Buka Wisuda
                </Link>
                {' — pendaftaran wisuda periode aktif dan status pendaftar.'}
              </p>
            </>
          ) : null}
        </section>
      ) : null}

      {isDosenAdmin ? (
        <>
          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-lg font-semibold">Masukkan / ubah nilai</h2>
            <p className="mt-1 text-sm text-slate-600">
              Nilai angka boleh dikosongkan — otomatis diturunkan dari huruf
              (A=4,00 · A−=3,75 · B+=3,50 · B=3,00 · B−=2,75 · C+=2,50 · C=2,00 · D=1,00 · E=0,00).
              Pilih kelas (opsional, untuk menyaring) lalu mahasiswa dari
              daftar — tidak lagi memakai nama bebas.
            </p>
            <form className="mt-4 flex flex-wrap gap-3" onSubmit={submitInput}>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Kelas
                <select
                  value={kelasFilter}
                  onChange={(e) => {
                    setKelasFilter(e.target.value)
                    setInputMhsId('')
                  }}
                  className="h-11 w-72 max-w-full rounded-lg border border-slate-300 bg-white px-3"
                >
                  <option value="">Semua kelas</option>
                  {kelasOptions.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.nama}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Mahasiswa
                <select
                  value={mahasiswaOptions.some((m) => m.id === inputMhsId) ? inputMhsId : ''}
                  onChange={(e) => setInputMhsId(e.target.value)}
                  required
                  className="h-11 w-72 max-w-full rounded-lg border border-slate-300 bg-white px-3"
                >
                  <option value="">Pilih mahasiswa…</option>
                  {mahasiswaOptions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {labelMahasiswa(m)}
                    </option>
                  ))}
                </select>
              </label>
              <MataKuliahField
                id="input-matkul"
                label="Mata kuliah"
                value={inputMkId}
                onChange={setInputMkId}
                options={matkulOptions}
              />
              <label className="flex flex-col gap-1 text-sm font-medium">
                Semester
                <select
                  value={inputSemester}
                  onChange={(e) => setInputSemester(e.target.value)}
                  required
                  className="h-11 rounded-lg border border-slate-300 bg-white px-3"
                >
                  {opsiSemester(semesterOptions, inputSemester).map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Huruf
                <select
                  value={inputHuruf}
                  onChange={(e) => setInputHuruf(e.target.value as NilaiHuruf)}
                  className="h-11 rounded-lg border border-slate-300 bg-white px-3"
                >
                  {NILAI_HURUF_OPTIONS.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                Angka (opsional)
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="4"
                  value={inputAngka}
                  onChange={(e) => setInputAngka(e.target.value)}
                  placeholder="Dikosongkan: otomatis dihitung"
                  className="h-11 w-32 rounded-lg border border-slate-300 bg-white px-3"
                />
              </label>
              <span className="flex items-end">
                <Button type="submit">Simpan nilai</Button>
              </span>
            </form>
            {inputMsg ? <p className="mt-3 text-sm text-green-700">{inputMsg}</p> : null}
            {inputErr ? <p className="mt-3 text-sm text-red-700">{inputErr}</p> : null}
          </section>

          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-lg font-semibold">Rekap nilai satu mata kuliah</h2>
            <form className="mt-4 flex flex-wrap gap-3" onSubmit={submitRekap}>
              <MataKuliahField
                id="rekap-matkul"
                label="Mata kuliah"
                value={rekapMkId}
                onChange={setRekapMkId}
                options={matkulOptions}
              />
              <label className="flex flex-col gap-1 text-sm font-medium">
                Semester (opsional)
                <select
                  value={rekapSemester}
                  onChange={(e) => setRekapSemester(e.target.value)}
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
                <Button type="submit">Lihat rekap</Button>
              </span>
            </form>
            {rekapErr ? <p className="mt-3 text-sm text-red-700">{rekapErr}</p> : null}
            {rekapLoading ? (
              <p className="mt-3">Memuat rekap…</p>
            ) : rekap.length > 0 ? (
              <div className="mt-4">
                <p className="text-sm text-slate-600">{rekapTotal} nilai tercatat.</p>
                <table className="mt-2 w-full text-left text-sm">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-4 py-2">Mahasiswa</th>
                      <th className="px-4 py-2">Semester</th>
                      <th className="px-4 py-2">Huruf</th>
                      <th className="px-4 py-2">Angka</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rekap.map((n) => (
                      <tr key={n.id} className="border-t border-slate-200">
                        <td className="px-4 py-2">{n.mahasiswa_nama ?? 'Nama tidak tersedia'}</td>
                        <td className="px-4 py-2">{n.semester}</td>
                        <td className="px-4 py-2 font-semibold">{n.nilai_huruf}</td>
                        <td className="px-4 py-2">{n.nilai_angka.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
        </>
      ) : null}
    </div>
  )
}
