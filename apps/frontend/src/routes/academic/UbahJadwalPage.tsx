// SuperPNJ — routes/academic/UbahJadwalPage.tsx — Layar A-07 Ubah Jadwal.
// Alur A-07 + endpoint A03 (PATCH /jadwal-kuliah/{id}).
// KEPUTUSAN K-02 (DIPUTUSKAN): dosen BOLEH mengubah jadwal yang ia ampu —
// langsung, bukan mengusulkan. Sistem mencatat perubahan + alasan di
// audit_log dan memberi tahu mahasiswa; sistem TIDAK memaksa dosen memilih
// pengganti — tindak lanjut (kelas pengganti / sesi minggu depan lebih lama)
// menjadi tanggung jawab dosen.
// Alur bentrok: sebelum simpan, cek C08 GET /calendar/conflicts untuk slot
// baru; bila bentrok, tampilkan penabrak + alternatives[] (slot kosong
// terdekat) dan tombol "Pakai slot ini". Bila server tetap menjawab 409
// (CONFLICT_DETECTED), tampilkan error_code + request_id + pesan server,
// lalu jalankan ulang cek bentrok untuk mengambil alternatives terbaru.
// CATATAN: wrapper @/api/client saat ini membuang details/alternatives dari
// body error (lihat helpers.readErrorExtras) — karena itu alternatives di
// layar ini SELALU diambil dari C08, bukan dari body error 409.

import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, CheckCircle2 } from 'lucide-react'
import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { academicApi } from './api'
import {
  dateForHari,
  fieldErrors,
  formatJamRange,
  formatTanggalId,
  hariForDate,
  mondayOf,
  readErrorExtras,
} from './helpers'
import { cardCls, ErrorBox, fieldErrorCls, inputCls, labelCls, ListSkeleton, pageWrap, StatusBadge } from './shared'
import type { AlternativeSlot, ConflictCheck, Hari, JadwalKuliah, JadwalStatus } from './types'
import { HARI_LIST, isHari } from './types'
import { JADWAL_STATUS } from '@superpnj/shared'
import { ROUTES, academicKelas } from '@/lib/routes'

interface LocationState {
  jadwal?: JadwalKuliah
}

export default function UbahJadwalPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { hasRole } = useAuth()

  const [jadwal, setJadwal] = useState<JadwalKuliah | null>(
    (location.state as LocationState | null)?.jadwal ?? null,
  )
  const [loading, setLoading] = useState(!(location.state as LocationState | null)?.jadwal)
  const [loadError, setLoadError] = useState<unknown>(null)

  const [hari, setHari] = useState<Hari>('Senin')
  const [jamMulai, setJamMulai] = useState('')
  const [jamSelesai, setJamSelesai] = useState('')
  const [ruanganId, setRuanganId] = useState('')
  const [status, setStatus] = useState<JadwalStatus>('diganti')
  const [alasan, setAlasan] = useState('')

  const [formErrors, setFormErrors] = useState<Record<string, string>>({})
  const [checking, setChecking] = useState(false)
  const [conflict, setConflict] = useState<ConflictCheck | null>(null)
  const [conflictTanggal, setConflictTanggal] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<unknown>(null)
  const [saved, setSaved] = useState<JadwalKuliah | null>(null)

  const canEdit = hasRole('dosen') || hasRole('admin_jurusan')

  // Muat jadwal yang diubah. TIDAK ADA endpoint GET /jadwal-kuliah/{id} di
  // OpenAPI — jadi ambil dari daftar (A01) bila tidak dibawa lewat state.
  useEffect(() => {
    if (jadwal) {
      setHari(jadwal.hari)
      setJamMulai(jadwal.jam_mulai)
      setJamSelesai(jadwal.jam_selesai)
      setRuanganId(jadwal.ruangan_id)
      setStatus(jadwal.status === 'aktif' ? 'diganti' : jadwal.status)
      return
    }
    let cancelled = false
    async function load() {
      setLoading(true)
      try {
        const res = await academicApi.listJadwal({})
        if (cancelled) return
        const found = res.data.find((j) => j.id === id) ?? null
        if (!found) throw new ApiError(404, 'NOT_FOUND', 'req_unknown', 'Jadwal tidak ditemukan.')
        setJadwal(found)
      } catch (e) {
        if (!cancelled) setLoadError(e)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  // Tanggal yang dipakai cek bentrok: hari yang dipilih pada minggu berjalan.
  const tanggalCek = dateForHari(mondayOf(new Date()), hari)

  async function runConflictCheck(): Promise<ConflictCheck | null> {
    if (!ruanganId.trim() || !jamMulai || !jamSelesai) return null
    setChecking(true)
    try {
      const res = await academicApi.checkConflicts({
        fasilitas_id: ruanganId.trim(),
        tanggal: tanggalCek,
        jam_mulai: jamMulai,
        jam_selesai: jamSelesai,
      })
      setConflict(res)
      setConflictTanggal(tanggalCek)
      return res
    } catch (e) {
      setSaveError(e)
      return null
    } finally {
      setChecking(false)
    }
  }

  function applyAlternative(alt: AlternativeSlot) {
    setJamMulai(alt.jam_mulai)
    setJamSelesai(alt.jam_selesai)
    const h = hariForDate(alt.tanggal)
    if (h) setHari(h)
    setConflict(null)
    setSaveError(null)
  }

  function validate(): boolean {
    const errs: Record<string, string> = {}
    if (!ruanganId.trim()) errs.ruangan_id = 'Ruangan wajib diisi.'
    if (!jamMulai) errs.jam_mulai = 'Jam mulai wajib diisi.'
    if (!jamSelesai) errs.jam_selesai = 'Jam selesai wajib diisi.'
    if (jamMulai && jamSelesai && jamSelesai <= jamMulai) {
      errs.jam_selesai = 'Jam selesai harus lebih lambat dari jam mulai.'
    }
    if (!alasan.trim()) errs.alasan = 'Alasan wajib diisi — alasan dicatat di audit_log.'
    setFormErrors(errs)
    return Object.keys(errs).length === 0
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!validate()) return
    setSaving(true)
    setSaveError(null)
    try {
      const res = await academicApi.updateJadwal(id, {
        hari,
        jam_mulai: jamMulai,
        jam_selesai: jamSelesai,
        ruangan_id: ruanganId.trim(),
        status,
        alasan: alasan.trim(),
      })
      setSaved(res)
    } catch (err) {
      setSaveError(err)
      const extras = readErrorExtras(err)
      if (extras.details) setFormErrors(fieldErrors(extras.details))
      // 409: ambil alternatives terbaru lewat cek bentrok (body error tidak
      // membawanya lewat wrapper saat ini — lihat catatan di kepala file).
      if (err instanceof ApiError && err.code === 'CONFLICT_DETECTED') {
        const check = await runConflictCheck()
        if (check?.alternatives?.length) {
          // alternatives tampil di bawah lewat state `conflict`.
        } else if (extras.alternatives?.length) {
          setConflict({ bentrok: true, alternatives: extras.alternatives })
        }
      }
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <main className={pageWrap}>
        <ListSkeleton rows={5} />
      </main>
    )
  }

  if (loadError || !jadwal) {
    return (
      <main className={pageWrap}>
        <ErrorBox error={loadError} title="Jadwal yang akan diubah tidak bisa dimuat." />
        <Link to={ROUTES.academicJadwal} className="mt-4 inline-flex items-center gap-1.5 text-base font-medium text-primary-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> Kembali ke jadwal
        </Link>
      </main>
    )
  }

  if (!canEdit) {
    return (
      <main className={pageWrap}>
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="flex items-start gap-2 text-base font-semibold text-amber-800">
            <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
            Peran Anda tidak bisa mengubah jadwal.
          </p>
          <p className="mt-2 text-base text-slate-900">
            Hanya dosen pengampu dan Admin Jurusan yang boleh mengubah jadwal (K-02).
            Bila Anda dosen pengampu kelas ini, pastikan peran aktif Anda adalah dosen.
          </p>
        </div>
        <Link to={ROUTES.academicJadwal} className="mt-4 inline-flex items-center gap-1.5 text-base font-medium text-primary-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> Kembali ke jadwal
        </Link>
      </main>
    )
  }

  if (saved) {
    return (
      <main className={pageWrap}>
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="flex items-start gap-2 text-base font-semibold text-emerald-800">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden />
            Jadwal berhasil diubah.
          </p>
          <p className="mt-2 text-base text-slate-900">
            {saved.mata_kuliah_nama ?? jadwal.mata_kuliah_nama ?? 'Mata kuliah'} — {saved.hari},{' '}
            {formatJamRange(saved.jam_mulai, saved.jam_selesai)} WIB di {saved.ruangan_nama ?? saved.ruangan_id}.
            Mahasiswa kelas {saved.kelas_nama ?? saved.kelas_id} diberi tahu lewat notifikasi,
            dan perubahan beserta alasan tercatat di audit_log.
          </p>
          <p className="mt-2 text-base text-slate-700">
            Tindak lanjut menjadi tanggung jawab Anda sebagai dosen: kelas pengganti,
            atau tidak ada pengganti (sesi minggu depan lebih lama). Sistem tidak
            memaksakan pilihan pengganti.
          </p>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="button" onClick={() => navigate(ROUTES.academicJadwal)}>
            Kembali ke jadwal
          </Button>
          <Link
            to={academicKelas(saved.kelas_id)}
            className="inline-flex h-11 items-center rounded-lg border border-slate-300 bg-white px-4 text-base font-medium text-slate-900 hover:bg-slate-50"
          >
            Lihat kelas
          </Link>
        </div>
      </main>
    )
  }

  return (
    <main className={pageWrap}>
      <Link to={ROUTES.academicJadwal} className="inline-flex items-center gap-1.5 text-base font-medium text-primary-700 hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> Kembali ke jadwal
      </Link>
      <h1 className="mt-4 text-2xl font-bold text-slate-900">Ubah jadwal satu pertemuan</h1>
      <p className="mt-1 text-base text-slate-700">
        {jadwal.mata_kuliah_nama ?? jadwal.mata_kuliah_id} · {jadwal.kelas_nama ?? jadwal.kelas_id} ·{' '}
        {jadwal.hari}, {formatJamRange(jadwal.jam_mulai, jadwal.jam_selesai)} WIB ·{' '}
        {jadwal.ruangan_nama ?? jadwal.ruangan_id} · <StatusBadge status={jadwal.status} />
      </p>

      <form onSubmit={handleSubmit} noValidate className={`${cardCls} mt-4 space-y-4`}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="ubah-hari" className={labelCls}>
              Hari baru
            </label>
            <select
              id="ubah-hari"
              className={inputCls}
              value={hari}
              onChange={(e) => setHari(isHari(e.target.value) ? e.target.value : 'Senin')}
            >
              {HARI_LIST.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ubah-status" className={labelCls}>
              Status baru
            </label>
            <select
              id="ubah-status"
              className={inputCls}
              value={status}
              onChange={(e) => setStatus(e.target.value as JadwalStatus)}
            >
              {JADWAL_STATUS.map((s) => (
                <option key={s} value={s}>
                  {s === 'aktif' ? 'Aktif (kembali normal)' : s === 'diganti' ? 'Diganti' : 'Diliburkan'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ubah-jam-mulai" className={labelCls}>
              Jam mulai baru
            </label>
            <input
              id="ubah-jam-mulai"
              type="time"
              className={inputCls}
              value={jamMulai}
              onChange={(e) => setJamMulai(e.target.value)}
              aria-invalid={Boolean(formErrors.jam_mulai)}
            />
            {formErrors.jam_mulai ? <p className={fieldErrorCls}>{formErrors.jam_mulai}</p> : null}
          </div>
          <div>
            <label htmlFor="ubah-jam-selesai" className={labelCls}>
              Jam selesai baru
            </label>
            <input
              id="ubah-jam-selesai"
              type="time"
              className={inputCls}
              value={jamSelesai}
              onChange={(e) => setJamSelesai(e.target.value)}
              aria-invalid={Boolean(formErrors.jam_selesai)}
            />
            {formErrors.jam_selesai ? <p className={fieldErrorCls}>{formErrors.jam_selesai}</p> : null}
          </div>
        </div>

        <div>
          <label htmlFor="ubah-ruangan" className={labelCls}>
            Ruangan baru (ID ruangan)
          </label>
          <input
            id="ubah-ruangan"
            className={inputCls}
            value={ruanganId}
            onChange={(e) => setRuanganId(e.target.value)}
            placeholder="mis. ID fasilitas LAB-TIK-3"
            aria-invalid={Boolean(formErrors.ruangan_id)}
          />
          {formErrors.ruangan_id ? (
            <p className={fieldErrorCls}>{formErrors.ruangan_id}</p>
          ) : (
            <p className="mt-2 text-sm text-slate-700">
              Daftar ruangan tersedia belum bisa dipilih di sini — modul Fasilitas
              belum menyediakan daftarnya ke layar ini. Masukkan ID ruangan.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="ubah-alasan" className={labelCls}>
            Alasan perubahan (wajib)
          </label>
          <textarea
            id="ubah-alasan"
            className={`${inputCls} h-auto min-h-24 py-3`}
            value={alasan}
            onChange={(e) => setAlasan(e.target.value)}
            placeholder="mis. Dosen berhalangan — kelas diganti ke Lab 3"
            aria-invalid={Boolean(formErrors.alasan)}
          />
          {formErrors.alasan ? (
            <p className={fieldErrorCls}>{formErrors.alasan}</p>
          ) : (
            <p className="mt-2 text-sm text-slate-700">
              Alasan dicatat di audit_log dan diteruskan ke mahasiswa kelas ini.
            </p>
          )}
        </div>

        {/* Periksa bentrok (C08) sebelum menyimpan */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-base font-semibold text-slate-900">Periksa bentrok dulu</p>
          <p className="mt-1 text-base text-slate-700">
            Slot baru ({hari}, {formatTanggalId(tanggalCek)}, {jamMulai && jamSelesai ? formatJamRange(jamMulai, jamSelesai) : '—'} WIB)
            diperiksa terhadap jadwal aktif, peminjaman yang disetujui/dipakai, event,
            dan maintenance di ruangan tersebut.
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-3"
            disabled={checking || !ruanganId.trim() || !jamMulai || !jamSelesai}
            onClick={() => void runConflictCheck()}
          >
            {checking ? 'Memeriksa…' : 'Periksa bentrok'}
          </Button>
          {conflict ? (
            conflict.bentrok ? (
              <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3">
                <p className="flex items-start gap-2 text-base font-semibold text-red-700">
                  <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
                  Slot ini bentrok ({formatTanggalId(conflictTanggal)}).
                </p>
                {conflict.penabrak?.length ? (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-base text-slate-900">
                    {conflict.penabrak.map((p) => (
                      <li key={`${p.type}-${p.id}`}>
                        {p.label}
                        {p.jam_mulai && p.jam_selesai ? ` (${formatJamRange(p.jam_mulai, p.jam_selesai)} WIB)` : ''}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <ConflictAlternatives alternatives={conflict.alternatives} onPick={applyAlternative} />
              </div>
            ) : (
              <p role="status" className="mt-3 flex items-start gap-2 text-base font-medium text-emerald-800">
                <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden />
                Tidak ada bentrok di slot ini — aman disimpan.
              </p>
            )
          ) : null}
        </div>

        {saveError ? (
          <div>
            <ErrorBox
              error={saveError}
              title={
                saveError instanceof ApiError && saveError.code === 'CONFLICT_DETECTED'
                  ? 'Jadwal baru bentrok — perubahan belum disimpan.'
                  : saveError instanceof ApiError && saveError.code === 'FORBIDDEN'
                    ? 'Anda tidak boleh mengubah jadwal ini.'
                    : 'Perubahan tidak bisa disimpan.'
              }
            />
            {saveError instanceof ApiError && saveError.code === 'FORBIDDEN' ? (
              <p className="mt-2 text-base text-slate-700">
                Dosen hanya boleh mengubah jadwal kelas yang ia ampu; Admin Jurusan hanya
                untuk jurusannya. Bila ini kelas Anda, periksa peran aktif Anda.
              </p>
            ) : null}
            {saveError instanceof ApiError && saveError.code === 'CONFLICT_DETECTED' && conflict?.alternatives?.length ? (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3">
                <ConflictAlternatives alternatives={conflict.alternatives} onPick={applyAlternative} />
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={saving}>
            {saving ? 'Menyimpan…' : 'Simpan perubahan'}
          </Button>
          <Button type="button" variant="outline" onClick={() => navigate(ROUTES.academicJadwal)}>
            Batal
          </Button>
        </div>
        <p className="text-sm text-slate-700">
          Menyimpan akan memberi tahu semua mahasiswa kelas ini dan mencatat perubahan di
          audit_log. Tidak ada pengganti yang dipaksakan — tindak lanjut menjadi tanggung
          jawab dosen (K-02).
        </p>
      </form>
    </main>
  )
}

function ConflictAlternatives({
  alternatives,
  onPick,
}: {
  alternatives: AlternativeSlot[] | undefined
  onPick: (alt: AlternativeSlot) => void
}) {
  if (!alternatives?.length) {
    return (
      <p className="mt-2 text-base text-slate-900">
        Server tidak memberikan slot alternatif untuk bentrok ini.
      </p>
    )
  }
  return (
    <div className="mt-3">
      <p className="text-base font-semibold text-slate-900">Slot kosong terdekat:</p>
      <ul className="mt-2 space-y-2">
        {alternatives.map((alt) => (
          <li key={`${alt.tanggal}-${alt.jam_mulai}`} className="flex flex-wrap items-center gap-2">
            <span className="text-base text-slate-900">
              {formatTanggalId(alt.tanggal)} · {formatJamRange(alt.jam_mulai, alt.jam_selesai)} WIB
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => onPick(alt)}>
              Pakai slot ini
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}
