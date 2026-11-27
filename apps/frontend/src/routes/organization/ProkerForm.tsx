// SuperPNJ — routes/organization/ProkerForm.tsx — D-02 Buat proker.
// Alur D-02 langkah 1–2: form nama, deskripsi, tanggal_mulai–tanggal_selesai,
// penanggung jawab (HANYA dari anggota aktif — D03). Hasil: proker
// `status = rencana`, `proposal_status = draft`.
// Endpoint D07: POST /api/v1/proker
// Pola form design-system §3.3: label di atas input, field wajib bertanda *,
// error di bawah field, tombol primer menempel di bawah form.

import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth, ROLE_LABELS } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { buatProker, getOrganisasi, listAnggota, unwrapAnggota } from './api'
import { EmptyState, ErrorBox, LoadingSkeleton } from './helpers'
import type { AnggotaOrganisasi, Organisasi } from './types'
import { organisasiDetail, organisasiProkerDetail } from '@/lib/routes'

export default function ProkerForm() {
  const { id = '' } = useParams() // organisasi_id
  const navigate = useNavigate()
  const { me } = useAuth()
  const isPengurus = me?.role_aktif === 'pengurus_ormawa'

  const [org, setOrg] = useState<Organisasi | null>(null)
  const [anggotaAktif, setAnggotaAktif] = useState<AnggotaOrganisasi[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState<unknown>(null)
  const [saving, setSaving] = useState(false)

  const [nama, setNama] = useState('')
  const [deskripsi, setDeskripsi] = useState('')
  const [tanggalMulai, setTanggalMulai] = useState('')
  const [tanggalSelesai, setTanggalSelesai] = useState('')
  const [penanggungJawabId, setPenanggungJawabId] = useState('')

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      try {
        const [o, a] = await Promise.all([getOrganisasi(id), listAnggota(id)])
        if (cancelled) return
        setOrg(o.data)
        setAnggotaAktif(unwrapAnggota(a).filter((m) => m.status_aktif))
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
  }, [id])

  function validate(): boolean {
    const errs: Record<string, string> = {}
    if (!nama.trim()) errs.nama = 'Nama proker wajib diisi.'
    if (!tanggalMulai) errs.tanggal_mulai = 'Tanggal mulai wajib diisi.'
    if (!tanggalSelesai) errs.tanggal_selesai = 'Tanggal selesai wajib diisi.'
    if (tanggalMulai && tanggalSelesai && tanggalSelesai < tanggalMulai) {
      errs.tanggal_selesai = 'Tanggal selesai tidak boleh sebelum tanggal mulai.'
    }
    if (!penanggungJawabId) errs.penanggung_jawab_id = 'Pilih penanggung jawab dari anggota aktif.'
    setFieldErrors(errs)
    return Object.keys(errs).length === 0
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setSubmitError(null)
    if (!validate()) return
    setSaving(true)
    try {
      const res = await buatProker({
        organisasi_id: id,
        nama: nama.trim(),
        deskripsi: deskripsi.trim() || undefined,
        tanggal_mulai: tanggalMulai,
        tanggal_selesai: tanggalSelesai,
        penanggung_jawab_id: penanggungJawabId,
      })
      navigate(organisasiProkerDetail(res.data.id))
    } catch (err) {
      setSubmitError(err)
    } finally {
      setSaving(false)
    }
  }

  const inputCls =
    'h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700'
  const fieldErr = (key: string) =>
    fieldErrors[key] ? <p className="mt-1 text-sm font-medium text-red-700">⚠ {fieldErrors[key]}</p> : null

  return (
    <main className="mx-auto max-w-2xl px-4 py-6">
      <Link to={organisasiDetail(id)} className="text-sm font-medium text-primary-700 hover:underline">
        ← Kembali ke organisasi
      </Link>
      <h1 className="mt-4 text-2xl font-bold text-slate-900">Buat Proker</h1>
      <p className="mt-1 text-slate-600">
        Proker baru berstatus <strong>Rencana</strong> dan proposalnya berstatus <strong>Draf</strong> — ajukan
        proposalnya setelah proker disimpan (D-02 → D-03).
      </p>

      {loading ? (
        <div className="mt-4">
          <LoadingSkeleton label="Memuat data organisasi…" />
        </div>
      ) : error || !org ? (
        <div className="mt-4">
          <ErrorBox error={error ?? new Error('Organisasi tidak ditemukan.')} />
        </div>
      ) : !isPengurus ? (
        <div className="mt-4">
          <EmptyState>
            Hanya pengurus organisasi ini yang bisa membuat proker. Anda membaca sebagai{' '}
            {me?.role_aktif ? (ROLE_LABELS[me.role_aktif] ?? 'Tidak diketahui') : 'tamu'}.
          </EmptyState>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-4 space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <p className="text-sm text-slate-600">* wajib diisi</p>
          <div>
            <label htmlFor="proker-nama" className="mb-1 block text-sm font-medium text-slate-900">
              Nama proker *
            </label>
            <input
              id="proker-nama"
              value={nama}
              onChange={(e) => setNama(e.target.value)}
              placeholder="mis. Workshop Web"
              className={inputCls}
            />
            {fieldErr('nama')}
          </div>
          <div>
            <label htmlFor="proker-deskripsi" className="mb-1 block text-sm font-medium text-slate-900">
              Deskripsi
            </label>
            <textarea
              id="proker-deskripsi"
              value={deskripsi}
              onChange={(e) => setDeskripsi(e.target.value)}
              rows={3}
              placeholder="Gambaran singkat kegiatan…"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="proker-mulai" className="mb-1 block text-sm font-medium text-slate-900">
                Tanggal mulai *
              </label>
              <input
                id="proker-mulai"
                type="date"
                value={tanggalMulai}
                onChange={(e) => setTanggalMulai(e.target.value)}
                className={inputCls}
              />
              {fieldErr('tanggal_mulai')}
            </div>
            <div>
              <label htmlFor="proker-selesai" className="mb-1 block text-sm font-medium text-slate-900">
                Tanggal selesai *
              </label>
              <input
                id="proker-selesai"
                type="date"
                value={tanggalSelesai}
                onChange={(e) => setTanggalSelesai(e.target.value)}
                className={inputCls}
              />
              {fieldErr('tanggal_selesai')}
            </div>
          </div>
          <div>
            <label htmlFor="proker-pj" className="mb-1 block text-sm font-medium text-slate-900">
              Penanggung jawab *
            </label>
            <select
              id="proker-pj"
              value={penanggungJawabId}
              onChange={(e) => setPenanggungJawabId(e.target.value)}
              className={inputCls}
            >
              <option value="">— Pilih anggota aktif —</option>
              {anggotaAktif.map((a) => (
                <option key={a.id} value={a.mahasiswa_id}>
                  {a.nama ?? 'Nama tidak tersedia'} — {a.jabatan}
                </option>
              ))}
            </select>
            {fieldErr('penanggung_jawab_id')}
            {anggotaAktif.length === 0 ? (
              <p className="mt-1 text-sm text-slate-500">
                Belum ada anggota aktif — tambahkan anggota dulu di tab Anggota.
              </p>
            ) : null}
          </div>
          {submitError ? <ErrorBox error={submitError} /> : null}
          <div className="sticky bottom-0 bg-white pt-2">
            <Button type="submit" disabled={saving} className="w-full sm:w-auto">
              {saving ? 'Menyimpan…' : 'Simpan proker'}
            </Button>
          </div>
        </form>
      )}
    </main>
  )
}
