// Modul I — E-Learning: detail lab + pengumpulan kode.
// Mahasiswa: kirim kode (textarea + bahasa harus sama dengan lab), bisa
// kirim ulang sebelum dinilai. Dosen/admin: melihat semua pengumpulan dan
// memberi nilai + komentar.
// EKSEKUSI (W3 stretch, 27 Nov 2026): tombol "Jalankan" menjalankan kode DI
// BROWSER (client-side, bukan server) — JavaScript via Web Worker, Python via
// Pyodide yang dimuat malas dari CDN (lihat CodeRunner.ts). Bahasa lain
// (java/c/cpp/sql) tetap TANPA eksekusi otomatis — dosen menilai manual.
// "Jalankan" hanya untuk mencoba kode; pengumpulan tetap jalur lama.
// Tombolnya tampil di editor dan di pengumpulan milik sendiri yang sudah
// dinilai — menjalankan kode TIDAK mengubah pengumpulan.
// KEAMANAN (audit 27 Nov 2026): tombol SENGAJA tidak ada di tampilan dosen.
// Worker jalan di origin yang sama dengan halaman, jadi kode yang dijalankan
// bisa memanggil API dengan sesi yang sedang login. Kalau dosen menjalankan
// kode mahasiswa, kode itu berjalan dengan sesi dosen — itu celah eksekusi
// kode lintas pengguna. Dosen menilai dengan membaca kode, bukan menjalankannya.
// Perbaikan yang benar (sandbox iframe origin-null) masuk Phase 2.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { getLab, kumpulkanLab, listPengumpulan, nilaiPengumpulan } from './api'
import type { Lab, PengumpulanLab } from './types'
import { BAHASA_LABEL, BAHASA_OPTIONS, STATUS_PENGUMPULAN_LABEL } from './types'
import { formatTanggalWaktu } from '@/lib/format'
import { bahasaBisaDijalankan, jalankanKode, type HasilJalankan } from './CodeRunner'
import { ApiError } from '@/api/client'
import { elearningKursus } from '@/lib/routes'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

const inputCls =
  'w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600 focus:outline-none'

export function FormNilai({
  pengumpulan,
  onSelesai,
}: {
  pengumpulan: PengumpulanLab
  onSelesai: () => void
}) {
  // Nilai awal terisi bila pengumpulan sudah punya nilai (mis. dosen
  // membuka lagi form yang sama) — untuk 'dikumpulkan' nilainya null.
  const [nilai, setNilai] = useState(
    pengumpulan.nilai !== null && pengumpulan.nilai !== undefined ? String(pengumpulan.nilai) : '',
  )
  const [komentar, setKomentar] = useState(pengumpulan.komentar_dosen ?? '')
  const [pesan, setPesan] = useState('')
  const [sibuk, setSibuk] = useState(false)

  async function kirim() {
    setPesan('')
    const n = Number.parseFloat(nilai)
    if (Number.isNaN(n) || n < 0 || n > 100) {
      setPesan('Nilai harus angka 0–100.')
      return
    }
    setSibuk(true)
    try {
      await nilaiPengumpulan(pengumpulan.id, { nilai: n, komentar_dosen: komentar.trim() || undefined })
      onSelesai()
    } catch (e) {
      setPesan(errMessage(e))
    } finally {
      setSibuk(false)
    }
  }

  return (
    <div className="mt-3 space-y-2 rounded-md border border-gray-200 bg-gray-50 p-3">
      <div className="flex gap-3">
        <label className="w-28 text-sm text-gray-700">
          Nilai (0–100)
          <input className={inputCls} type="number" min={0} max={100} value={nilai} onChange={(e) => setNilai(e.target.value)} />
        </label>
        <label className="flex-1 text-sm text-gray-700">
          Komentar dosen
          <input className={inputCls} value={komentar} onChange={(e) => setKomentar(e.target.value)} placeholder="Opsional" />
        </label>
      </div>
      {pesan ? <p className="text-sm text-red-700">{pesan}</p> : null}
      <Button size="sm" onClick={kirim} disabled={sibuk}>
        {sibuk ? 'Menyimpan…' : 'Simpan nilai'}
      </Button>
    </div>
  )
}

/** Kontrol grading yang tampil untuk satu pengumpulan (putaran perbaikan
 *  2, item 5 — hasil penyelidikan): form nilai HANYA untuk pengumpulan
 *  BELUM dinilai ('dikumpulkan'); yang sudah dinilai menampilkan catatan
 *  "Sudah dinilai" dan TIDAK bisa dinilai ulang — endpoint PATCH
 *  /api/v1/elearning/pengumpulan/:id/nilai menolak penilaian kedua dengan
 *  422 (sengaja, penilaian sekali). Jadi kontrol grading memang ada — ia
 *  hanya tidak tampil untuk submission yang sudah dinilai (nilai 85 di
 *  walkthrough). Diekspor supaya bisa diuji (Lab.test.tsx). */
export function kontrolGradingPengumpulan(p: PengumpulanLab): 'form-nilai' | 'sudah-dinilai' {
  return p.status === 'dikumpulkan' ? 'form-nilai' : 'sudah-dinilai'
}

/** Tombol "Jalankan" + area hasil — self-contained (state sendiri).
 * Dipakai di editor dan di pengumpulan milik sendiri yang sudah dinilai.
 * TIDAK dipakai di tampilan dosen (keamanan — kode mahasiswa tidak boleh
 * jalan dengan sesi dosen; lihat komentar di atas). Menjalankan kode TIDAK
 * mengubah pengumpulan apa pun — murni mencoba kode di browser. */
function JalankanKode({ kode, bahasa }: { kode: string; bahasa: string }) {
  const [hasil, setHasil] = useState<HasilJalankan | null>(null)
  const [menjalankan, setMenjalankan] = useState(false)
  const [statusJalankan, setStatusJalankan] = useState('')
  // Guard klik ganda (audit #19): disabled baru efektif setelah re-render,
  // jadi klik kedua dalam satu tick masih bisa lolos tanpa ref sinkron ini.
  const sedangJalanRef = useRef(false)

  async function jalankan() {
    if (!kode.trim() || sedangJalanRef.current) return
    sedangJalanRef.current = true
    setHasil(null)
    setStatusJalankan('')
    setMenjalankan(true)
    try {
      const r = await jalankanKode(bahasa, kode, setStatusJalankan)
      setHasil(r)
    } catch (e) {
      setHasil({
        status: 'error',
        stdout: '',
        stderr: errMessage(e),
        timedOut: false,
        durasiMs: 0,
      })
    } finally {
      setMenjalankan(false)
      setStatusJalankan('')
      sedangJalanRef.current = false
    }
  }

  if (!bahasaBisaDijalankan(bahasa)) {
    return <p className="mt-2 text-sm text-gray-500">Kode hanya dijalankan otomatis untuk JavaScript &amp; Python.</p>
  }

  return (
    <>
      <div className="mt-3">
        <Button variant="outline" onClick={jalankan} disabled={menjalankan || !kode.trim()}>
          {menjalankan ? 'Menjalankan…' : '▶ Jalankan'}
        </Button>
      </div>
      {statusJalankan ? <p className="mt-2 text-sm text-gray-600">{statusJalankan}</p> : null}
      {hasil ? (
        <div className="mt-3 rounded-lg border border-gray-200 bg-white p-4">
          <h3 className="font-semibold text-gray-900">
            Hasil menjalankan kode{' '}
            <span
              className={
                hasil.status === 'selesai'
                  ? 'text-green-700'
                  : hasil.status === 'timeout'
                    ? 'text-amber-700'
                    : 'text-red-700'
              }
            >
              ({hasil.status === 'selesai' ? 'berhasil' : hasil.status === 'timeout' ? 'waktu habis' : 'gagal'})
            </span>{' '}
            <span className="text-sm font-normal text-gray-500">· {(hasil.durasiMs / 1000).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} detik</span>
          </h3>
          {hasil.stdout ? (
            <pre className="mt-2 overflow-x-auto rounded-md bg-gray-900 p-3 font-mono text-xs whitespace-pre-wrap text-gray-100">
              {hasil.stdout}
            </pre>
          ) : null}
          {hasil.stderr ? (
            <pre className="mt-2 overflow-x-auto rounded-md bg-red-50 p-3 font-mono text-xs whitespace-pre-wrap text-red-800">
              {hasil.stderr}
            </pre>
          ) : null}
          {!hasil.stdout && !hasil.stderr ? <p className="mt-2 text-sm text-gray-500">(Tidak ada keluaran.)</p> : null}
        </div>
      ) : null}
    </>
  )
}

export default function Lab() {
  const { id } = useParams<{ id: string }>()
  const { me } = useAuth()
  const [lab, setLab] = useState<Lab | null>(null)
  const [pengumpulan, setPengumpulan] = useState<PengumpulanLab[]>([])
  const [kode, setKode] = useState('')
  const [bahasa, setBahasa] = useState('python')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [pesan, setPesan] = useState('')
  const [sibuk, setSibuk] = useState(false)

  const isDosen = me?.role_aktif === 'dosen' || me?.role_aktif === 'admin_jurusan' || me?.role_aktif === 'super_admin'

  const load = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError('')
    try {
      const [detail, list] = await Promise.all([getLab(id), listPengumpulan(id)])
      setLab(detail)
      setPengumpulan(list)
      setBahasa(detail.bahasa)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  async function kirimKode() {
    if (!id || !lab) return
    setPesan('')
    if (!kode.trim()) {
      setPesan('Kode tidak boleh kosong.')
      return
    }
    setSibuk(true)
    try {
      await kumpulkanLab(id, { kode: kode.trim(), bahasa })
      setKode('')
      await load()
    } catch (e) {
      setPesan(errMessage(e))
    } finally {
      setSibuk(false)
    }
  }

  if (!id) return <p className="p-6 text-gray-600">Lab tidak ditemukan.</p>
  if (loading) return <p className="p-6">Memuat lab…</p>
  if (error) return <p className="p-6 text-red-700">{error}</p>
  if (!lab) return <p className="p-6 text-gray-600">Lab tidak ditemukan.</p>

  const milikku = pengumpulan.filter((p) => p.mahasiswa_id === me?.id)
  const sudahDinilai = milikku.some((p) => p.status === 'dinilai')

  return (
    <div className="p-6">
      <Link to={elearningKursus(lab.kursus_id)} className="text-sm text-blue-700 underline">
        ← Kembali ke kursus
      </Link>
      <h1 className="mt-2 text-2xl font-bold text-gray-900">{lab.judul}</h1>
      <p className="mt-1 text-sm text-gray-600">
        {lab.kursus_judul} · Bahasa: {BAHASA_LABEL[lab.bahasa] ?? 'Tidak diketahui'}
        {lab.deadline ? ` · Batas waktu: ${formatTanggalWaktu(lab.deadline)}` : ''}
      </p>
      {lab.deskripsi ? <p className="mt-2 text-gray-700">{lab.deskripsi}</p> : null}
      <p className="mt-2 rounded-md bg-amber-50 p-3 text-sm text-amber-800">
        {isDosen
          ? 'Sebagai dosen, kamu menilai dengan membaca kode yang dikirim — kode mahasiswa tidak dijalankan di perangkat kamu.'
          : bahasaBisaDijalankan(lab.bahasa)
            ? 'Kode bisa dijalankan di perangkat kamu (tombol "Jalankan") — kode yang menunggu jawaban dari internet tidak ditunggu sampai selesai. Penilaian tetap oleh dosen.'
            : 'Kode tidak dijalankan otomatis untuk bahasa ini — dosen menilai manual dengan membaca kode yang kamu kirim.'}
      </p>

      {!isDosen ? (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-gray-900">Kirim kode</h2>
          {sudahDinilai ? (
            <>
              <p className="mt-2 text-sm text-gray-600">Pengumpulan kamu sudah dinilai — tidak bisa kirim ulang.</p>
              <p className="mt-2 text-sm text-gray-600">Kode yang kamu kirim masih bisa dijalankan di perangkat kamu:</p>
              <JalankanKode kode={milikku[0]?.kode ?? ''} bahasa={lab.bahasa} />
            </>
          ) : (
            <>
              <label className="mt-3 block text-sm text-gray-700">
                Bahasa (ditentukan lab — bahasa lain tidak bisa dipilih)
                <select className={inputCls} value={lab.bahasa} disabled>
                  {BAHASA_OPTIONS.map((b) => (
                    <option key={b} value={b}>
                      {BAHASA_LABEL[b] ?? 'Tidak diketahui'}
                    </option>
                  ))}
                </select>
              </label>
              <textarea
                className="mt-3 w-full rounded-md border border-gray-300 bg-white px-3 py-2 font-mono text-sm text-gray-900 focus:border-blue-600 focus:outline-none"
                rows={10}
                value={kode}
                onChange={(e) => setKode(e.target.value)}
                placeholder={`Tulis kode ${BAHASA_LABEL[lab.bahasa] ?? 'Tidak diketahui'} kamu di sini…`}
              />
              {pesan ? <p className="mt-2 text-sm text-red-700">{pesan}</p> : null}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button onClick={kirimKode} disabled={sibuk}>
                  {sibuk ? 'Mengirim…' : milikku.length > 0 ? 'Kirim ulang kode' : 'Kirim kode'}
                </Button>
              </div>
              <JalankanKode kode={kode} bahasa={lab.bahasa} />
            </>
          )}
          {milikku.length > 0 ? (
            <div className="mt-4 rounded-lg border border-gray-200 bg-white p-4">
              <h3 className="font-semibold text-gray-900">Pengumpulan kamu</h3>
              {milikku.map((p) => (
                <div key={p.id} className="mt-2">
                  <p className="text-sm text-gray-700">
                    Status: {STATUS_PENGUMPULAN_LABEL[p.status] ?? 'Status tidak diketahui'}
                    {p.nilai !== null ? ` · Nilai: ${p.nilai}` : ''}
                  </p>
                  {p.komentar_dosen ? <p className="mt-1 text-sm text-gray-700">Komentar dosen: {p.komentar_dosen}</p> : null}
                  <pre className="mt-2 overflow-x-auto rounded-md bg-gray-900 p-3 font-mono text-xs text-gray-100">{p.kode}</pre>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {isDosen ? (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-gray-900">Pengumpulan ({pengumpulan.length})</h2>
          {pengumpulan.length === 0 ? (
            <p className="mt-2 text-sm text-gray-600">Belum ada yang mengumpulkan.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {pengumpulan.map((p) => (
                <li key={p.id} className="rounded-lg border border-gray-200 bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium text-gray-900">{p.mahasiswa_nama}</p>
                    <span className="text-sm text-gray-600">
                      {STATUS_PENGUMPULAN_LABEL[p.status] ?? 'Status tidak diketahui'}
                      {p.nilai !== null ? ` · Nilai: ${p.nilai}` : ''}
                    </span>
                  </div>
                  {p.komentar_dosen ? <p className="mt-1 text-sm text-gray-700">Komentar: {p.komentar_dosen}</p> : null}
                  <pre className="mt-2 overflow-x-auto rounded-md bg-gray-900 p-3 font-mono text-xs text-gray-100">{p.kode}</pre>
                  {kontrolGradingPengumpulan(p) === 'form-nilai' ? (
                    <FormNilai pengumpulan={p} onSelesai={load} />
                  ) : (
                    <p className="mt-3 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">
                      Sudah dinilai{p.nilai !== null ? `: ${p.nilai}` : ''}. Nilai yang sudah
                      ditetapkan tidak bisa diubah dari sini — endpoint penilaian
                      (PATCH /api/v1/elearning/pengumpulan/:id/nilai) hanya mengizinkan
                      penilaian sekali dan menolak penilaian ulang.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  )
}
