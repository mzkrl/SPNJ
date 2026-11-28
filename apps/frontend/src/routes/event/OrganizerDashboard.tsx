// SuperPNJ — routes/event/OrganizerDashboard.tsx — E-06 dashboard panitia:
// E08 daftar pendaftar + E14 rekap (fallback: hitung dari E08 bila E14
// belum ada, sesuai panduan §3.3) + transisi status (publikasi → berlangsung
// → selesai; batalkan wajib alasan) + E12 terbitkan sertifikat + tautan
// presensi /attend (layar QR/scan milik agen QR — di sini hanya tautan).
//
// GERBANG SERTIFIKAT (§2i butir 3, dua lapis): tombol "Terbitkan sertifikat"
// DIMATIKAN bila belum ada peserta yang tercatat hadir. Tombol tidak pernah
// menerbitkan sertifikat tanpa peserta hadir.

import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { QrDisplay } from '@/components/qr/QrDisplay'
import { useAuth } from '@/lib/auth'
import { eventApi } from './api'
import { ApiErrorBox, PageHeader, QuotaBar, StatusBadge } from './components/EventUi'
import { computeCounts, formatJam, formatTanggal, formatWaktu, REGISTRASI_STATUS_LABEL, statusEventTampil } from './helpers'
import type { EventItem, RegistrasiEvent, RekapEvent } from './types'
import { ROUTES, attendEvent, eventDetail } from '@/lib/routes'

export default function OrganizerDashboard() {
  const { id } = useParams<{ id: string }>()
  const { me } = useAuth()
  const [event, setEvent] = useState<EventItem | null>(null)
  const [regs, setRegs] = useState<RegistrasiEvent[]>([])
  const [rekap, setRekap] = useState<RekapEvent | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [actionError, setActionError] = useState<unknown>(null)
  const [actionMsg, setActionMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [alasanBatal, setAlasanBatal] = useState('')
  const [showCancel, setShowCancel] = useState(false)
  // Kode QR presensi (putaran perbaikan 2): token SUDAH dibuat backend saat
  // "Mulai acara", tapi tidak ada layar yang menampilkannya — dashboard ini
  // tidak pernah memanggil GET qr-token. Diambil saat acara Berlangsung.
  const [qrToken, setQrToken] = useState<{ token: string; berlaku_sampai?: string } | null>(null)
  const [qrState, setQrState] = useState<'idle' | 'loading' | 'ready' | 'missing' | 'error'>('idle')
  const [qrBusy, setQrBusy] = useState(false)
  const [showRotate, setShowRotate] = useState(false)

  const load = useCallback(async () => {
    // Tanpa :id (mis. tautan lama /event/panitia) JANGAN mentok di loading:
    // tampilkan error yang bisa ditindaklanjuti.
    if (!id) {
      setError(
        new ApiError(
          0,
          'INTERNAL_ERROR',
          'req_unknown',
          'Tautan beranda panitia tidak lengkap — id event tidak ada. Buka beranda dari halaman detail event.',
        ),
      )
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const [ev, list] = await Promise.all([eventApi.get(id), eventApi.listRegistrations(id)])
      setEvent(ev)
      setRegs(list)
      // E14 boleh dipotong (panduan §3.3) — fallback ke hitungan dari E08.
      try {
        setRekap(await eventApi.getRekap(id))
      } catch {
        setRekap(computeCounts(list))
      }
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  const counts = rekap ?? computeCounts(regs)
  const hadirCount = counts.hadir
  const isOrganizer = me?.role_aktif === 'panitia_event' || me?.role_aktif === 'super_admin'
  // Admin jurusan boleh membaca token (GET qr-token) tapi tidak membuat /
  // memutarnya — tombol tulis tetap khusus isOrganizer.
  const canSeeQr = isOrganizer || me?.role_aktif === 'admin_jurusan'

  const loadQr = useCallback(async () => {
    if (!id) return
    setQrState('loading')
    try {
      const t = await eventApi.getQrToken(id)
      setQrToken(t)
      setQrState('ready')
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        setQrToken(null)
        setQrState('missing')
      } else {
        setQrToken(null)
        setQrState('error')
      }
    }
  }, [id])

  // Ambil kode QR begitu acara Berlangsung (termasuk tepat setelah
  // "Mulai acara" — load() di runAction mengubah status event).
  useEffect(() => {
    if (event?.status === 'berlangsung' && canSeeQr) {
      void loadQr()
    } else {
      setQrToken(null)
      setQrState('idle')
      setShowRotate(false)
    }
  }, [event?.status, canSeeQr, loadQr])

  async function handleCreateQr() {
    if (!id) return
    setQrBusy(true)
    setActionError(null)
    try {
      const t = await eventApi.createQrToken(id)
      setQrToken(t)
      setQrState('ready')
      setActionMsg('Kode presensi dibuat — tampilkan QR di pintu masuk.')
    } catch (e) {
      setActionError(e)
    } finally {
      setQrBusy(false)
    }
  }

  async function handleRotateQr() {
    if (!id) return
    setQrBusy(true)
    setActionError(null)
    try {
      const t = await eventApi.rotateQrToken(id)
      setQrToken(t)
      setQrState('ready')
      setShowRotate(false)
      setActionMsg('Kode baru dibuat — kode lama langsung tidak berlaku.')
    } catch (e) {
      setActionError(e)
    } finally {
      setQrBusy(false)
    }
  }

  async function runAction(fn: () => Promise<unknown>, okMsg: string) {
    setBusy(true)
    setActionError(null)
    setActionMsg(null)
    try {
      await fn()
      if (okMsg) setActionMsg(okMsg)
      await load()
    } catch (e) {
      setActionError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-6 py-8">
      <Link to={ROUTES.event} className="text-base text-primary-700 hover:underline">← Kembali ke daftar event</Link>
      {loading ? (
        <p className="mt-6 text-base text-slate-600" aria-live="polite">Memuat beranda panitia…</p>
      ) : error ? (
        <div className="mt-6"><ApiErrorBox error={error} /></div>
      ) : event ? (
        <>
          <div className="mt-4">
            <PageHeader title={`Beranda panitia — ${event.judul}`} desc={`${formatTanggal(event.tanggal)} · ${formatJam(event.jam_mulai, event.jam_selesai)}`}>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <StatusBadge status={statusEventTampil(event)} />
                <Link to={eventDetail(event.id)} className="text-base font-medium text-primary-700 hover:underline">Lihat sebagai peserta →</Link>
                <Link to={attendEvent(event.id)} className="inline-flex h-11 items-center rounded-lg bg-primary-700 px-5 text-base font-medium text-white transition-colors duration-150 hover:bg-primary-600">
                  Buka presensi
                </Link>
              </div>
            </PageHeader>
          </div>

          {!isOrganizer ? (
            <p role="alert" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-base text-amber-900">
              Beranda ini untuk Panitia Event pengelola event ini. Anda melihatnya dalam mode baca.
            </p>
          ) : null}
          {actionMsg ? (
            <div role="status" className="mb-4 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-base text-emerald-800">{actionMsg}</div>
          ) : null}
          {actionError ? <div className="mb-4"><ApiErrorBox error={actionError} /></div> : null}

          <section aria-label="Rekap" className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              ['Terdaftar', counts.terdaftar],
              ['Hadir', counts.hadir],
              ['Daftar tunggu', counts.waiting_list],
              ['Sertifikat terbit', counts.sertifikat_terbit ?? '—'],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-base text-slate-600">{label}</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
              </div>
            ))}
          </section>
          <section aria-label="Kuota" className="mb-6 rounded-xl border border-slate-200 bg-white p-5">
            <QuotaBar event={event} />
          </section>

          <section aria-label="Aksi panitia" className="mb-6 rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-lg font-semibold text-slate-900">Aksi panitia</h2>
            <div className="mt-4 flex flex-wrap gap-2">
              {event.status === 'draft' ? (
                <Button onClick={() => void runAction(() => eventApi.publish(event.id), 'Event dipublikasikan — pendaftaran dibuka.')} disabled={busy || !isOrganizer}>
                  Publikasikan
                </Button>
              ) : null}
              {event.status === 'publikasi' ? (
                <Button onClick={() => void runAction(() => eventApi.update(event.id, { status: 'berlangsung' }), 'Acara dimulai — presensi dibuka. Ingatkan pendaftar untuk menunjukkan QR di pintu masuk.')} disabled={busy || !isOrganizer}>
                  Mulai acara
                </Button>
              ) : null}
              {event.status === 'berlangsung' ? (
                <Button onClick={() => void runAction(() => eventApi.update(event.id, { status: 'selesai' }), 'Acara ditutup — sertifikat diterbitkan otomatis untuk semua yang hadir.')} disabled={busy || !isOrganizer}>
                  Tutup acara
                </Button>
              ) : null}
              {(event.status === 'draft' || event.status === 'publikasi') && !showCancel ? (
                <Button variant="outline" onClick={() => setShowCancel(true)} disabled={busy || !isOrganizer}>
                  Batalkan event
                </Button>
              ) : null}
            </div>
            {showCancel ? (
              <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4">
                <label className="block text-base font-medium text-amber-900">
                  Alasan pembatalan (wajib — dikirim ke semua pendaftar)
                  <input value={alasanBatal} onChange={(e) => setAlasanBatal(e.target.value)} className="mt-1 block h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base" placeholder="cth. Aula dipakai kegiatan rektorat" />
                </label>
                <div className="mt-3 flex gap-2">
                  <Button
                    variant="outline"
                    disabled={busy || !isOrganizer || !alasanBatal.trim()}
                    onClick={() => void runAction(() => eventApi.update(event.id, { status: 'dibatalkan', alasan_batal: alasanBatal.trim() }), 'Event dibatalkan — notifikasi pembatalan dikirim ke semua pendaftar.')}
                  >
                    Ya, batalkan event
                  </Button>
                  <Button variant="ghost" onClick={() => { setShowCancel(false); setAlasanBatal('') }} disabled={busy}>Tidak jadi</Button>
                </div>
              </div>
            ) : null}

            <div className="mt-6 border-t border-slate-200 pt-4">
              <h3 className="text-base font-semibold text-slate-900">Sertifikat</h3>
              <p className="mt-1 text-base text-slate-600">
                Sertifikat hanya terbit untuk peserta yang tercatat hadir.
                {hadirCount === 0 ? ' Saat ini belum ada peserta hadir, tombol terbitkan dimatikan.' : ` Saat ini ${hadirCount} peserta hadir.`}
              </p>
              <Button
                className="mt-3"
                disabled={busy || !isOrganizer || hadirCount === 0}
                onClick={() => void runAction(
                  async () => {
                    const issued = await eventApi.issueCertificates(event.id)
                    setActionMsg(`Sertifikat diterbitkan untuk ${issued.length} peserta hadir.`)
                  },
                  '',
                )}
              >
                Terbitkan sertifikat ({hadirCount} hadir)
              </Button>
              {hadirCount === 0 ? (
                <p className="mt-2 text-sm text-slate-500">Tombol aktif setelah ada presensi hadir — tanpa ada peserta yang tercatat hadir, sertifikat tidak diterbitkan.</p>
              ) : null}
            </div>
          </section>

          {/* Kode QR presensi — tampil saat acara Berlangsung (putaran
              perbaikan 2): sebelumnya tidak ada layar yang menampilkan kode,
              meski token sudah dibuat saat "Mulai acara". */}
          {event.status === 'berlangsung' && canSeeQr ? (
            <section aria-label="Kode QR presensi" className="mb-6 rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-slate-900">Kode QR presensi</h2>
              <p className="mt-1 text-base text-slate-600">
                Tampilkan di pintu masuk — peserta memindai dengan kamera HP atau mengetik kode 6 huruf di halaman presensi.
              </p>
              {qrState === 'loading' ? (
                <p className="mt-4 text-base text-slate-600" aria-live="polite">Memuat kode QR…</p>
              ) : qrState === 'ready' && qrToken ? (
                <>
                  <div className="mt-4">
                    <QrDisplay code={qrToken.token} eventName={event.judul} />
                  </div>
                  {qrToken.berlaku_sampai ? (
                    <p className="mt-3 text-base text-slate-600">Kode berlaku sampai {formatWaktu(qrToken.berlaku_sampai)}.</p>
                  ) : null}
                  {isOrganizer ? (
                    <div className="mt-4">
                      {!showRotate ? (
                        <Button variant="outline" onClick={() => setShowRotate(true)} disabled={qrBusy}>
                          Buat kode baru
                        </Button>
                      ) : (
                        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4">
                          <p className="text-base text-amber-900">Buat kode baru? Kode lama langsung tidak berlaku — peserta yang belum memindai harus memakai kode baru.</p>
                          <div className="mt-3 flex gap-2">
                            <Button onClick={() => void handleRotateQr()} disabled={qrBusy}>
                              {qrBusy ? 'Membuat…' : 'Ya, buat kode baru'}
                            </Button>
                            <Button variant="ghost" onClick={() => setShowRotate(false)} disabled={qrBusy}>Tidak jadi</Button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : null}
                </>
              ) : qrState === 'missing' ? (
                <div className="mt-4">
                  <p className="text-base text-slate-600">Kode presensi belum terbentuk untuk acara ini — padahal acara sudah berlangsung.</p>
                  {isOrganizer ? (
                    <Button className="mt-3" onClick={() => void handleCreateQr()} disabled={qrBusy}>
                      {qrBusy ? 'Membuat…' : 'Buat kode presensi'}
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="mt-4">
                  <p className="text-base text-slate-600">Kode QR gagal dimuat.</p>
                  <Button variant="outline" className="mt-3" onClick={() => void loadQr()}>Coba lagi</Button>
                </div>
              )}
            </section>
          ) : event.status === 'publikasi' && isOrganizer ? (
            <p className="mb-6 rounded-xl border border-slate-200 bg-white p-5 text-base text-slate-600">
              Kode QR presensi muncul di sini setelah Anda menekan “Mulai acara”.
            </p>
          ) : null}

          <section aria-label="Daftar peserta" className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-lg font-semibold text-slate-900">Daftar peserta ({regs.length})</h2>
            <p className="mt-1 text-base text-slate-600">Daftar peserta yang terdaftar di event ini.</p>
            {regs.length === 0 ? (
              <p className="mt-4 text-base text-slate-600">Belum ada pendaftar.</p>
            ) : (
              <table className="mt-4 w-full text-left text-base">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="py-2 pr-3 font-medium">Peserta</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 font-medium">Terdaftar pada</th>
                  </tr>
                </thead>
                <tbody>
                  {regs.map((r) => (
                    <tr key={r.id} className="border-b border-slate-100">
                      <td className="py-2 pr-3 text-slate-900">{r.nama_mahasiswa ?? 'Nama tidak tersedia'}</td>
                      <td className="py-2 pr-3"><StatusBadge status={r.status} /></td>
                      <td className="py-2 text-slate-600">{formatWaktu(r.registered_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="mt-3 text-sm text-slate-500">Nama peserta ditampilkan tanpa NIM/email di layar ini.</p>
          </section>
          <p className="mt-4 text-base text-slate-500">Catatan: {REGISTRASI_STATUS_LABEL.terdaftar} + {REGISTRASI_STATUS_LABEL.hadir} = kursi terisi; Daftar tunggu naik otomatis bila ada pembatalan.</p>
        </>
      ) : null}
    </main>
  )
}
