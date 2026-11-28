// B-06 — Detail Peminjaman + riwayat status (UC-21) + aksi transisi:
// - B-04 batal (peminjam, status menunggu — konfirmasi dulu; disetujui hanya
//   lewat pengelola, EDGE-06).
// - B-07 keputusan pengelola (menunggu -> disetujui/ditolak; tolak WAJIB alasan
//   — catatan_pengelola, divalidasi server; tombol hanya untuk
//   pengelola_fasilitas + super_admin, sesuai guard PENGELOLA backend).
// - B-03/B-08 serah-terima disetujui -> dipakai; B09 kembalikan dipakai ->
//   selesai dengan kondisi_kembali wajib.
// CATATAN IDENTITAS PEMINJAM: `peminjam_id` di DTO adalah mahasiswa.id,
// BUKAN users.id (backend service.resolveMahasiswaId) — bandingkan
// me.id === peminjam_id TIDAK PERNAH cocok, itu sebabnya tombol Batal
// pemilik tidak pernah tampil (walkthrough 28 Nov, mahasiswa D6). Sebagai
// gantinya: backend getPeminjaman mengembalikan 404 untuk peran
// mahasiswa/pengurus_ormawa/panitia_event bila BUKAN miliknya — jadi bila
// halaman ini berhasil dimuat dengan salah satu peran itu, pinjaman ini
// PASTI milik pemanggil. Peran dosen/admin/pengelola/super bisa melihat
// semua, jadi mereka bukan peminjam.
// CATATAN PERAN: alur B-03 menugaskan "Mulai pakai"/"Kembalikan" ke peminjam,
// sementara OpenAPI §2 menulis peran B08/B09 = Pengelola Fasilitas (dan B-07
// mencatat pengelola boleh mencatat pengembalian atas nama peminjam). Layar ini
// menampilkan tombol ke peminjam maupun pengelola; server yang memutuskan
// (403 ditampilkan dengan "Kode laporan" — tanpa error_code mentah).

import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import {
  FacilityApiError,
  batalkanPeminjaman,
  decidePeminjaman,
  getPeminjaman,
  kembalikan,
  serahTerima,
} from './api'
import type { Peminjaman, PeminjamanStatus } from './types'
import { formatRentangJam, formatTanggal } from './format'
import { formatJumlahOrang, formatTanggalWaktu } from '@/lib/format'
import { ErrorAlert, PageShell, STATUS_LABEL, StatusBadge, toApiError } from './ui'
import { ROUTES, fasilitasDetail } from '@/lib/routes'

export default function PeminjamanDetail() {
  const { id } = useParams<{ id: string }>()
  const { me } = useAuth()
  const [item, setItem] = useState<Peminjaman | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<FacilityApiError | null>(null)
  const [actionError, setActionError] = useState<FacilityApiError | null>(null)
  const [actionOk, setActionOk] = useState<string | null>(null)
  const [kondisi, setKondisi] = useState('')
  const [alasanBatal, setAlasanBatal] = useState('')
  const [confirmBatal, setConfirmBatal] = useState(false)
  const [catatanKeputusan, setCatatanKeputusan] = useState('')
  const [confirmTolak, setConfirmTolak] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)
    try {
      setItem(await getPeminjaman(id))
    } catch (e) {
      setError(toApiError(e))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  async function runAction(fn: () => Promise<Peminjaman>, okMsg: string) {
    setBusy(true)
    setActionError(null)
    setActionOk(null)
    try {
      setItem(await fn())
      setActionOk(okMsg)
    } catch (e) {
      setActionError(toApiError(e))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <PageShell title="Detail Peminjaman">
        <p>Memuat detail peminjaman…</p>
      </PageShell>
    )
  }
  if (error || !item || !id) {
    return (
      <PageShell title="Detail Peminjaman">
        <ErrorAlert error={error ?? new FacilityApiError(404, 'NOT_FOUND', 'req_unknown', 'Peminjaman tidak ditemukan.')} onRetry={() => void load()} />
      </PageShell>
    )
  }

  // Lihat catatan identitas di header file: peminjam_id = mahasiswa.id,
  // jadi kepemilikan disimpulkan dari peran + keberhasilan load (backend
  // mengembalikan 404 untuk peran peminjam bila bukan miliknya).
  const isPeminjam =
    me?.role_aktif === 'mahasiswa' ||
    me?.role_aktif === 'pengurus_ormawa' ||
    me?.role_aktif === 'panitia_event'
  const isPengelola = me?.role_aktif === 'pengelola_fasilitas'
  // B07: guard backend PENGELOLA = pengelola_fasilitas + super_admin.
  const bisaPutuskan = isPengelola || me?.role_aktif === 'super_admin'
  const bisaAksiPakai = isPeminjam || isPengelola

  // Riwayat dari API (wave 1 backend mengirim `riwayat` berstatus enum
  // kanonik menunggu/disetujui/ditolak/dipakai/selesai/batal — STATUS_LABEL
  // mengenal semuanya). Fallback bila backend belum mengirim riwayat:
  // status AWAL harus 'menunggu' (enum kanonik), BUKAN 'Diajukan' — label
  // 'Diajukan' tidak ada di STATUS_LABEL sehingga tampil "Status tidak
  // diketahui" (walkthrough 28 Nov D8/D11). `at` diformat, jangan ISO mentah.
  const riwayat = item.riwayat ?? [
    { status: 'menunggu', at: item.created_at, catatan: null as string | null },
    ...(item.status !== 'menunggu'
      ? [{ status: item.status, at: item.created_at, catatan: item.catatan_pengelola }]
      : []),
  ]

  return (
    <PageShell
      title={item.fasilitas_nama ?? 'Detail Peminjaman'}
      subtitle={`${formatTanggal(item.tanggal)} · ${formatRentangJam(item.jam_mulai, item.jam_selesai)}`}
      actions={
        <Link to={ROUTES.peminjaman}>
          <Button variant="outline">← Peminjaman Saya</Button>
        </Link>
      }
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Pengajuan</h2>
            <StatusBadge status={item.status} />
          </div>
          <dl className="mt-3 flex flex-col gap-2 text-slate-700">
            <div className="flex justify-between gap-4"><dt>Keperluan</dt><dd className="text-right font-medium text-slate-900">{item.keperluan}</dd></div>
            <div className="flex justify-between gap-4"><dt>Jumlah orang</dt><dd className="text-right">{formatJumlahOrang(item.jumlah_orang)}</dd></div>
            <div className="flex justify-between gap-4"><dt>Peminjam</dt><dd className="text-right">{item.peminjam_nama ?? 'Nama tidak tersedia'}</dd></div>
            <div className="flex justify-between gap-4"><dt>Disetujui oleh</dt><dd className="text-right">{item.disetujui_oleh_nama ?? '—'}</dd></div>
            <div className="flex justify-between gap-4"><dt>Catatan Pengelola Fasilitas</dt><dd className="text-right">{item.catatan_pengelola ?? '—'}</dd></div>
            <div className="flex justify-between gap-4"><dt>Kondisi kembali</dt><dd className="text-right">{item.kondisi_kembali ?? '—'}</dd></div>
          </dl>
          <p className="mt-3">
            <Link to={fasilitasDetail(item.fasilitas_id)} className="text-primary-700 hover:underline">
              Lihat fasilitas & ketersediaan →
            </Link>
          </p>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4" aria-label="Riwayat status">
          <h2 className="text-lg font-semibold">Riwayat status</h2>
          <ol className="mt-3 flex flex-col gap-2 border-l-2 border-primary-50 pl-4">
            {riwayat.map((r, i) => (
              <li key={i}>
                <p className="font-medium">{STATUS_LABEL[r.status as PeminjamanStatus] ?? 'Status tidak diketahui'}</p>
                <p className="text-sm text-slate-600">{formatTanggalWaktu(r.at)}{r.catatan ? ` — ${r.catatan}` : ''}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>

      {actionOk ? <p role="status" className="mt-4 rounded-lg bg-emerald-50 p-3 text-emerald-800">{actionOk}</p> : null}
      {actionError ? <div className="mt-4"><ErrorAlert error={actionError} /></div> : null}

      <section className="mt-6 flex flex-wrap gap-3" aria-label="Aksi">
        {isPeminjam && item.status === 'menunggu' ? (
          confirmBatal ? (
            <span className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <span className="text-sm font-medium">Batalkan pengajuan {item.fasilitas_nama ?? ''}, {formatTanggal(item.tanggal)} {formatRentangJam(item.jam_mulai, item.jam_selesai)}?</span>
              <input
                value={alasanBatal}
                onChange={(e) => setAlasanBatal(e.target.value)}
                placeholder="Alasan (opsional)"
                className="h-11 rounded-lg border border-slate-300 bg-white px-3"
              />
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void runAction(() => batalkanPeminjaman(id, alasanBatal || undefined), 'Pengajuan dibatalkan. Jadwal kembali tersedia.')}>
                Ya, batalkan
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmBatal(false)}>Tidak</Button>
            </span>
          ) : (
            <Button variant="outline" onClick={() => setConfirmBatal(true)}>
              Batalkan pengajuan
            </Button>
          )
        ) : null}
        {isPeminjam && (item.status === 'disetujui' || item.status === 'dipakai') ? (
          <p className="text-sm text-slate-600">
            Peminjaman sudah disetujui — untuk membatalkan, hubungi Pengelola Fasilitas.
          </p>
        ) : null}

        {bisaPutuskan && item.status === 'menunggu' ? (
          confirmTolak ? (
            <span className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <span className="text-sm font-medium">Tolak pengajuan {item.fasilitas_nama ?? ''}, {formatTanggal(item.tanggal)} {formatRentangJam(item.jam_mulai, item.jam_selesai)}?</span>
              <input
                value={catatanKeputusan}
                onChange={(e) => setCatatanKeputusan(e.target.value)}
                placeholder="Alasan penolakan (wajib)"
                className="h-11 rounded-lg border border-slate-300 bg-white px-3"
              />
              <Button
                variant="outline"
                size="sm"
                disabled={busy || !catatanKeputusan.trim()}
                title={catatanKeputusan.trim() ? undefined : 'Penolakan wajib disertai alasan'}
                onClick={() => void runAction(() => decidePeminjaman(id, { keputusan: 'ditolak', catatan_pengelola: catatanKeputusan.trim() }), 'Pengajuan ditolak dengan alasan tercatat.')}
              >
                Ya, tolak pengajuan
              </Button>
              <Button variant="ghost" size="sm" onClick={() => { setConfirmTolak(false); setCatatanKeputusan('') }}>Tidak</Button>
            </span>
          ) : (
            <>
              <Button disabled={busy} onClick={() => void runAction(() => decidePeminjaman(id, { keputusan: 'disetujui' }), 'Peminjaman disetujui — jadwal terblokir di kalender.')}>
                Setujui
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => setConfirmTolak(true)}>
                Tolak
              </Button>
            </>
          )
        ) : null}

        {bisaAksiPakai && item.status === 'disetujui' ? (
          <Button disabled={busy} onClick={() => void runAction(() => serahTerima(id), 'Serah terima tercatat — status menjadi Dipakai.')}>
            Mulai pakai
          </Button>
        ) : null}

        {bisaAksiPakai && item.status === 'dipakai' ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (kondisi.trim()) void runAction(() => kembalikan(id, kondisi.trim()), 'Pengembalian tercatat — status menjadi Selesai.')
            }}
          >
            <label className="flex flex-col gap-1 text-sm font-medium">
              Kondisi kembali (wajib)
              <input
                value={kondisi}
                onChange={(e) => setKondisi(e.target.value)}
                placeholder="mis. Baik / Ada kerusakan — tulis detail"
                className="h-11 w-72 rounded-lg border border-slate-300 px-3"
                required
              />
            </label>
            <Button type="submit" disabled={busy || !kondisi.trim()}>
              Konfirmasi pengembalian
            </Button>
          </form>
        ) : null}
      </section>
    </PageShell>
  )
}
