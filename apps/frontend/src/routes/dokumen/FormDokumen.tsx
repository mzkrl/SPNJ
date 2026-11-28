// Modul Dokumen: form tambah/ubah dokumen (admin_jurusan + super_admin).
// Satu komponen untuk dua route: /dokumen/baru (mode tambah) dan
// /dokumen/:id/ubah (mode ubah, memuat data lama dulu).
// Tautan sumber BOLEH kosong — dokumen katalog tanpa sumber tetap sah;
// bila diisi harus URL http(s) (backend menolak selain itu).

import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/client'
import { createDokumen, getDokumen, updateDokumen } from './api'
import type { DokumenCreate, DokumenKategori } from './types'
import { ROUTES, dokumenDetail } from '@/lib/routes'
import { KATEGORI_LABEL, UNIT_OPTIONS } from './types'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

const KATEGORI_OPTIONS: DokumenKategori[] = ['peraturan', 'sop_mutu', 'arsip', 'ketetapan_senat', 'lainnya']

export default function FormDokumen() {
  const { id } = useParams()
  const navigate = useNavigate()
  const isUbah = Boolean(id)

  const [judul, setJudul] = useState('')
  const [kategori, setKategori] = useState<DokumenKategori>('peraturan')
  const [unit, setUnit] = useState('SPM')
  const [unitLain, setUnitLain] = useState('')
  const [deskripsi, setDeskripsi] = useState('')
  const [tautan, setTautan] = useState('')
  const [nomorDokumen, setNomorDokumen] = useState('')
  const [tahun, setTahun] = useState('')
  const [loading, setLoading] = useState(isUbah)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!id) return
    let alive = true
    getDokumen(id)
      .then((d) => {
        if (!alive) return
        setJudul(d.judul)
        setKategori(d.kategori)
        if (UNIT_OPTIONS.includes(d.unit)) setUnit(d.unit)
        else {
          setUnit('__lain__')
          setUnitLain(d.unit)
        }
        setDeskripsi(d.deskripsi)
        setTautan(d.tautan ?? '')
        setNomorDokumen(d.nomor_dokumen ?? '')
        setTahun(d.tahun ? String(d.tahun) : '')
      })
      .catch((e: unknown) => {
        if (alive) setError(errMessage(e))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [id])

  async function simpan(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setSaving(true)
    try {
      const tahunNum = tahun.trim() ? Number.parseInt(tahun.trim(), 10) : null
      const payload: DokumenCreate = {
        judul: judul.trim(),
        kategori,
        unit: unit === '__lain__' ? unitLain.trim() : unit,
        deskripsi: deskripsi.trim(),
        tautan: tautan.trim() ? tautan.trim() : null,
        nomor_dokumen: nomorDokumen.trim() ? nomorDokumen.trim() : null,
        tahun: tahunNum !== null && Number.isInteger(tahunNum) ? tahunNum : null,
      }
      const hasil = isUbah && id ? await updateDokumen(id, payload) : await createDokumen(payload)
      navigate(dokumenDetail(hasil.id))
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <p className="p-6">Memuat dokumen…</p>

  return (
    <div className="mx-auto max-w-3xl p-6">
      <Link to={isUbah && id ? dokumenDetail(id) : ROUTES.dokumen} className="text-sm underline">
        ← Kembali
      </Link>
      <h1 className="mt-4 text-2xl font-bold">{isUbah ? 'Ubah dokumen' : 'Tambah dokumen'}</h1>
      <p className="mt-1 text-slate-600">
        Tautan sumber boleh dikosongkan bila dokumen aslinya belum punya alamat
        daring yang terverifikasi — dokumen tetap tercatat di katalog.
      </p>

      <form onSubmit={(e) => void simpan(e)} className="mt-6 flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Judul dokumen
          <input
            value={judul}
            onChange={(e) => setJudul(e.target.value)}
            required
            maxLength={300}
            placeholder="mis. Peraturan Akademik PNJ"
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Kategori
            <select
              value={kategori}
              onChange={(e) => setKategori(e.target.value as DokumenKategori)}
              className="h-11 rounded-lg border border-slate-300 bg-white px-3"
            >
              {KATEGORI_OPTIONS.map((k) => (
                <option key={k} value={k}>
                  {KATEGORI_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Unit
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="h-11 rounded-lg border border-slate-300 bg-white px-3"
            >
              {UNIT_OPTIONS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
              <option value="__lain__">Unit lain…</option>
            </select>
          </label>
        </div>
        {unit === '__lain__' ? (
          <label className="flex flex-col gap-1 text-sm font-medium">
            Nama unit
            <input
              value={unitLain}
              onChange={(e) => setUnitLain(e.target.value)}
              required
              maxLength={100}
              placeholder="mis. Biro Administrasi"
              className="h-11 rounded-lg border border-slate-300 bg-white px-3"
            />
          </label>
        ) : null}
        <label className="flex flex-col gap-1 text-sm font-medium">
          Deskripsi
          <textarea
            value={deskripsi}
            onChange={(e) => setDeskripsi(e.target.value)}
            required
            rows={4}
            placeholder="Jelaskan isi dan kegunaan dokumen ini."
            className="rounded-lg border border-slate-300 bg-white px-3 py-2"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Tautan sumber (boleh kosong)
          <input
            value={tautan}
            onChange={(e) => setTautan(e.target.value)}
            type="url"
            placeholder="https://…"
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Nomor dokumen (boleh kosong)
            <input
              value={nomorDokumen}
              onChange={(e) => setNomorDokumen(e.target.value)}
              maxLength={100}
              placeholder="mis. SOP-SPM-RPS-001"
              className="h-11 rounded-lg border border-slate-300 bg-white px-3"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Tahun (boleh kosong)
            <input
              value={tahun}
              onChange={(e) => setTahun(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
              inputMode="numeric"
              placeholder="mis. 2024"
              className="h-11 rounded-lg border border-slate-300 bg-white px-3"
            />
          </label>
        </div>

        {error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">{error}</p>
        ) : null}
        <div className="flex gap-3">
          <Button type="submit" disabled={saving}>
            {saving ? 'Menyimpan…' : isUbah ? 'Simpan perubahan' : 'Tambah dokumen'}
          </Button>
          <Link to={isUbah && id ? dokumenDetail(id) : ROUTES.dokumen}>
            <Button type="button" variant="outline">
              Batal
            </Button>
          </Link>
        </div>
      </form>
    </div>
  )
}
