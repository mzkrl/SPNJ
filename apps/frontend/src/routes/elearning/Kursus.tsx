// Modul I — E-Learning: daftar kursus + detail kursus (materi, kuis, lab).
// Dulu kursus seperti ini ada di elearning.pnj.ac.id (Moodle 5.x),
// sekarang langsung dari sini. Dosen pengampu / admin bisa menambah materi,
// membuat kuis (dengan soal), dan membuat lab dari halaman ini.

import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/client'
import { useAuth } from '@/lib/auth'
import { ROUTES, elearningKursus, elearningKuis, elearningLab } from '@/lib/routes'
import {
  createKuis,
  createLab,
  createMateri,
  getKursusDetail,
  listKursus,
  type SoalInput,
} from './api'
import type { Kursus, KursusDetail, MateriTipe, OpsiKunci } from './types'
import { BAHASA_LABEL, BAHASA_OPTIONS, MATERI_TIPE_LABEL, OPSI_LABEL, STATUS_KUIS_LABEL } from './types'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

function statusBadge(status: string): string {
  switch (status) {
    case 'aktif':
    case 'dibuka':
      return 'bg-green-100 text-green-800'
    case 'draft':
      return 'bg-amber-100 text-amber-800'
    case 'arsip':
    case 'ditutup':
      return 'bg-gray-100 text-gray-800'
    default:
      return 'bg-gray-100 text-gray-800'
  }
}

const inputCls =
  'w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-600 focus:outline-none'

// ---------------------------------------------------------------------------
// Daftar kursus
// ---------------------------------------------------------------------------

function DaftarKursus() {
  const [items, setItems] = useState<Kursus[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let batal = false
    listKursus({ per_page: 50 })
      .then(({ items: list, total: n }) => {
        if (batal) return
        setItems(list)
        setTotal(n)
      })
      .catch((e) => {
        if (!batal) setError(errMessage(e))
      })
      .finally(() => {
        if (!batal) setLoading(false)
      })
    return () => {
      batal = true
    }
  }, [])

  if (loading) return <p className="p-6">Memuat kursus…</p>
  if (error) return <p className="p-6 text-red-700">{error}</p>

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-gray-900">E-Learning</h1>
      <p className="mt-1 text-sm text-gray-600">
        {total} kursus ditemukan. Materi, kuis, dan lab (pengganti Virtual Programming Lab) dalam satu tempat.
      </p>
      {items.length === 0 ? (
        <p className="mt-6 text-gray-600">Belum ada kursus aktif.</p>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {items.map((k) => (
            <Link
              key={k.id}
              to={elearningKursus(k.id)}
              className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm hover:border-blue-500"
            >
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold text-gray-900">{k.judul}</h2>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${statusBadge(k.status)}`}>
                  {k.status === 'aktif' ? 'Aktif' : 'Arsip'}
                </span>
              </div>
              <p className="mt-1 text-sm text-gray-600">
                {k.mata_kuliah_kode} — {k.mata_kuliah_nama}
              </p>
              <p className="mt-1 text-sm text-gray-600">Dosen: {k.dosen_nama}</p>
              {k.deskripsi ? <p className="mt-2 line-clamp-2 text-sm text-gray-700">{k.deskripsi}</p> : null}
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Form tambah materi (dosen pengampu / admin)
// ---------------------------------------------------------------------------

function FormMateri({ kursusId, onSelesai }: { kursusId: string; onSelesai: () => void }) {
  const [judul, setJudul] = useState('')
  const [tipe, setTipe] = useState<MateriTipe>('teks')
  const [isi, setIsi] = useState('')
  const [pesan, setPesan] = useState('')
  const [sibuk, setSibuk] = useState(false)

  async function kirim() {
    setPesan('')
    if (!judul.trim() || !isi.trim()) {
      setPesan('Judul dan isi wajib diisi.')
      return
    }
    setSibuk(true)
    try {
      await createMateri(kursusId, { judul: judul.trim(), tipe, isi: isi.trim() })
      setJudul('')
      setIsi('')
      onSelesai()
    } catch (e) {
      setPesan(errMessage(e))
    } finally {
      setSibuk(false)
    }
  }

  return (
    <div className="mt-4 space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-4">
      <h3 className="font-semibold text-gray-900">Tambah materi</h3>
      <input className={inputCls} value={judul} onChange={(e) => setJudul(e.target.value)} placeholder="Judul materi" />
      <select className={inputCls} value={tipe} onChange={(e) => setTipe(e.target.value as MateriTipe)}>
        <option value="teks">Teks</option>
        <option value="tautan">Tautan</option>
        <option value="file">Berkas (tautan)</option>
        <option value="video">Video (tautan)</option>
      </select>
      <textarea
        className={inputCls}
        rows={3}
        value={isi}
        onChange={(e) => setIsi(e.target.value)}
        placeholder={tipe === 'teks' ? 'Tulis isi materi…' : 'Tempel tautan materi…'}
      />
      {pesan ? <p className="text-sm text-red-700">{pesan}</p> : null}
      <Button onClick={kirim} disabled={sibuk}>
        {sibuk ? 'Menyimpan…' : 'Simpan materi'}
      </Button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Form buat kuis (dosen pengampu / admin) — soal dinamis
// ---------------------------------------------------------------------------

interface SoalForm extends SoalInput {
  key: number
}

function FormKuis({ kursusId, onSelesai }: { kursusId: string; onSelesai: () => void }) {
  const [judul, setJudul] = useState('')
  const [deskripsi, setDeskripsi] = useState('')
  const [durasi, setDurasi] = useState('30')
  const [status, setStatus] = useState<'draft' | 'dibuka'>('dibuka')
  const [soal, setSoal] = useState<SoalForm[]>([
    { key: 1, pertanyaan: '', opsi_a: '', opsi_b: '', opsi_c: '', opsi_d: '', kunci: 'A', bobot: 1 },
  ])
  const [pesan, setPesan] = useState('')
  const [sibuk, setSibuk] = useState(false)

  function ubahSoal(key: number, field: keyof SoalInput, value: string | number) {
    setSoal((list) => list.map((s) => (s.key === key ? { ...s, [field]: value } : s)))
  }

  async function kirim() {
    setPesan('')
    if (!judul.trim()) {
      setPesan('Judul kuis wajib diisi.')
      return
    }
    for (const s of soal) {
      if (!s.pertanyaan.trim() || !s.opsi_a.trim() || !s.opsi_b.trim() || !s.opsi_c.trim() || !s.opsi_d.trim()) {
        setPesan('Setiap soal wajib punya pertanyaan dan keempat opsi terisi.')
        return
      }
    }
    setSibuk(true)
    try {
      await createKuis(kursusId, {
        judul: judul.trim(),
        deskripsi: deskripsi.trim() || undefined,
        durasi_menit: durasi.trim() ? Number.parseInt(durasi.trim(), 10) : undefined,
        status,
        soal: soal.map(({ key: _k, ...s }) => s),
      })
      setJudul('')
      setDeskripsi('')
      setSoal([{ key: Date.now(), pertanyaan: '', opsi_a: '', opsi_b: '', opsi_c: '', opsi_d: '', kunci: 'A', bobot: 1 }])
      onSelesai()
    } catch (e) {
      setPesan(errMessage(e))
    } finally {
      setSibuk(false)
    }
  }

  return (
    <div className="mt-4 space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-4">
      <h3 className="font-semibold text-gray-900">Buat kuis baru</h3>
      <input className={inputCls} value={judul} onChange={(e) => setJudul(e.target.value)} placeholder="Judul kuis" />
      <input
        className={inputCls}
        value={deskripsi}
        onChange={(e) => setDeskripsi(e.target.value)}
        placeholder="Deskripsi (opsional)"
      />
      <div className="flex gap-3">
        <label className="flex-1 text-sm text-gray-700">
          Durasi (menit)
          <input
            className={inputCls}
            type="number"
            min={1}
            value={durasi}
            onChange={(e) => setDurasi(e.target.value)}
          />
        </label>
        <label className="flex-1 text-sm text-gray-700">
          Status
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as 'draft' | 'dibuka')}>
            <option value="dibuka">Dibuka</option>
            <option value="draft">Draf</option>
          </select>
        </label>
      </div>
      {soal.map((s, i) => (
        <div key={s.key} className="space-y-2 rounded-md border border-gray-200 bg-white p-3">
          <p className="text-sm font-medium text-gray-900">Soal {i + 1}</p>
          <input
            className={inputCls}
            value={s.pertanyaan}
            onChange={(e) => ubahSoal(s.key, 'pertanyaan', e.target.value)}
            placeholder="Pertanyaan"
          />
          <div className="grid grid-cols-2 gap-2">
            {(['opsi_a', 'opsi_b', 'opsi_c', 'opsi_d'] as const).map((field, j) => (
              <input
                key={field}
                className={inputCls}
                value={s[field]}
                onChange={(e) => ubahSoal(s.key, field, e.target.value)}
                placeholder={`Opsi ${OPSI_LABEL[j]}`}
              />
            ))}
          </div>
          <div className="flex items-center gap-3">
            <label className="text-sm text-gray-700">
              Kunci:{' '}
              <select
                className="rounded-md border border-gray-300 px-2 py-1 text-sm"
                value={s.kunci}
                onChange={(e) => ubahSoal(s.key, 'kunci', e.target.value as OpsiKunci)}
              >
                {OPSI_LABEL.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-gray-700">
              Bobot:{' '}
              <input
                className="w-16 rounded-md border border-gray-300 px-2 py-1 text-sm"
                type="number"
                min={1}
                value={s.bobot}
                onChange={(e) => ubahSoal(s.key, 'bobot', Number.parseInt(e.target.value || '1', 10))}
              />
            </label>
            {soal.length > 1 ? (
              <button
                type="button"
                className="text-sm text-red-700 underline"
                onClick={() => setSoal((list) => list.filter((x) => x.key !== s.key))}
              >
                Hapus soal
              </button>
            ) : null}
          </div>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          setSoal((list) => [
            ...list,
            { key: Date.now(), pertanyaan: '', opsi_a: '', opsi_b: '', opsi_c: '', opsi_d: '', kunci: 'A', bobot: 1 },
          ])
        }
      >
        + Tambah soal
      </Button>
      {pesan ? <p className="text-sm text-red-700">{pesan}</p> : null}
      <Button onClick={kirim} disabled={sibuk}>
        {sibuk ? 'Menyimpan…' : 'Simpan kuis'}
      </Button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Form buat lab (dosen pengampu / admin)
// ---------------------------------------------------------------------------

function FormLab({ kursusId, onSelesai }: { kursusId: string; onSelesai: () => void }) {
  const [judul, setJudul] = useState('')
  const [deskripsi, setDeskripsi] = useState('')
  const [bahasa, setBahasa] = useState('python')
  const [deadline, setDeadline] = useState('')
  const [pesan, setPesan] = useState('')
  const [sibuk, setSibuk] = useState(false)

  async function kirim() {
    setPesan('')
    if (!judul.trim()) {
      setPesan('Judul lab wajib diisi.')
      return
    }
    setSibuk(true)
    try {
      await createLab(kursusId, {
        judul: judul.trim(),
        deskripsi: deskripsi.trim() || undefined,
        bahasa,
        deadline: deadline ? new Date(deadline).toISOString() : undefined,
      })
      setJudul('')
      setDeskripsi('')
      setDeadline('')
      onSelesai()
    } catch (e) {
      setPesan(errMessage(e))
    } finally {
      setSibuk(false)
    }
  }

  return (
    <div className="mt-4 space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-4">
      <h3 className="font-semibold text-gray-900">Buat lab baru</h3>
      <input className={inputCls} value={judul} onChange={(e) => setJudul(e.target.value)} placeholder="Judul lab" />
      <textarea
        className={inputCls}
        rows={2}
        value={deskripsi}
        onChange={(e) => setDeskripsi(e.target.value)}
        placeholder="Deskripsi tugas (opsional)"
      />
      <div className="flex gap-3">
        <label className="flex-1 text-sm text-gray-700">
          Bahasa
          <select className={inputCls} value={bahasa} onChange={(e) => setBahasa(e.target.value)}>
            {BAHASA_OPTIONS.map((b) => (
              <option key={b} value={b}>
                {BAHASA_LABEL[b] ?? 'Tidak diketahui'}
              </option>
            ))}
          </select>
        </label>
        <label className="flex-1 text-sm text-gray-700">
          Batas waktu (opsional)
          <input className={inputCls} type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </label>
      </div>
      {pesan ? <p className="text-sm text-red-700">{pesan}</p> : null}
      <Button onClick={kirim} disabled={sibuk}>
        {sibuk ? 'Menyimpan…' : 'Simpan lab'}
      </Button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Detail kursus
// ---------------------------------------------------------------------------

function DetailKursus({ id }: { id: string }) {
  const { me } = useAuth()
  const [detail, setDetail] = useState<KursusDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tampilMateri, setTampilMateri] = useState(false)
  const [tampilKuis, setTampilKuis] = useState(false)
  const [tampilLab, setTampilLab] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setDetail(await getKursusDetail(id))
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  if (loading) return <p className="p-6">Memuat kursus…</p>
  if (error) return <p className="p-6 text-red-700">{error}</p>
  if (!detail) return <p className="p-6 text-gray-600">Kursus tidak ditemukan.</p>

  const { kursus, materi, kuis, lab } = detail
  const isAdmin = me?.role_aktif === 'admin_jurusan' || me?.role_aktif === 'super_admin'
  const isPengampu = me?.id === kursus.dosen_id || isAdmin

  return (
    <div className="p-6">
      <Link to={ROUTES.elearning} className="text-sm text-blue-700 underline">
        ← Semua kursus
      </Link>
      <h1 className="mt-2 text-2xl font-bold text-gray-900">{kursus.judul}</h1>
      <p className="mt-1 text-sm text-gray-600">
        {kursus.mata_kuliah_kode} — {kursus.mata_kuliah_nama} · Dosen: {kursus.dosen_nama}
      </p>
      {kursus.deskripsi ? <p className="mt-2 text-gray-700">{kursus.deskripsi}</p> : null}

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-gray-900">Materi</h2>
        {materi.length === 0 ? (
          <p className="mt-2 text-sm text-gray-600">Belum ada materi.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {materi.map((m) => (
              <li key={m.id} className="rounded-lg border border-gray-200 bg-white p-3">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">
                    {MATERI_TIPE_LABEL[m.tipe]}
                  </span>
                  <span className="font-medium text-gray-900">{m.judul}</span>
                </div>
                {m.tipe === 'teks' ? (
                  <p className="mt-2 text-sm text-gray-700">{m.isi}</p>
                ) : (
                  <a href={m.isi} target="_blank" rel="noreferrer" className="mt-2 block break-all text-sm text-blue-700 underline">
                    {m.isi}
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
        {isPengampu ? (
          <>
            <Button className="mt-3" variant="outline" onClick={() => setTampilMateri((v) => !v)}>
              {tampilMateri ? 'Tutup form materi' : '+ Tambah materi'}
            </Button>
            {tampilMateri ? <FormMateri kursusId={id} onSelesai={() => { setTampilMateri(false); load() }} /> : null}
          </>
        ) : null}
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-gray-900">Kuis</h2>
        {kuis.length === 0 ? (
          <p className="mt-2 text-sm text-gray-600">Belum ada kuis.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {kuis.map((k) => (
              <li key={k.id} className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white p-3">
                <div>
                  <Link to={elearningKuis(k.id)} className="font-medium text-blue-700 underline">
                    {k.judul}
                  </Link>
                  <p className="text-sm text-gray-600">
                    {k.jumlah_soal} soal
                    {k.durasi_menit ? ` · ${k.durasi_menit} menit` : ''}
                  </p>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${statusBadge(k.status)}`}>
                  {STATUS_KUIS_LABEL[k.status] ?? 'Status tidak diketahui'}
                </span>
              </li>
            ))}
          </ul>
        )}
        {isPengampu ? (
          <>
            <Button className="mt-3" variant="outline" onClick={() => setTampilKuis((v) => !v)}>
              {tampilKuis ? 'Tutup form kuis' : '+ Buat kuis'}
            </Button>
            {tampilKuis ? <FormKuis kursusId={id} onSelesai={() => { setTampilKuis(false); load() }} /> : null}
          </>
        ) : null}
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-gray-900">Lab (praktikum kode)</h2>
        <p className="mt-1 text-sm text-gray-600">
          Pengganti Virtual Programming Lab: kirim kode, jalankan JavaScript &amp; Python langsung di perangkat kamu (tombol "Jalankan"), dosen menilai manual.
        </p>
        {lab.length === 0 ? (
          <p className="mt-2 text-sm text-gray-600">Belum ada lab.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {lab.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white p-3">
                <div>
                  <Link to={elearningLab(l.id)} className="font-medium text-blue-700 underline">
                    {l.judul}
                  </Link>
                  <p className="text-sm text-gray-600">
                    Bahasa: {BAHASA_LABEL[l.bahasa] ?? 'Tidak diketahui'}
                    {l.deadline ? ` · Batas waktu: ${Number.isNaN(new Date(l.deadline).getTime()) ? 'Tanggal tidak valid' : new Date(l.deadline).toLocaleString('id-ID')}` : ''}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {isPengampu ? (
          <>
            <Button className="mt-3" variant="outline" onClick={() => setTampilLab((v) => !v)}>
              {tampilLab ? 'Tutup form lab' : '+ Buat lab'}
            </Button>
            {tampilLab ? <FormLab kursusId={id} onSelesai={() => { setTampilLab(false); load() }} /> : null}
          </>
        ) : null}
      </section>
    </div>
  )
}

export default function Kursus() {
  const { id } = useParams<{ id: string }>()
  if (id) return <DetailKursus id={id} />
  return <DaftarKursus />
}
