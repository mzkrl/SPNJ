// SuperPNJ — routes/attend/AttendPage.tsx — check-in presensi via QR (UC-36).
// Panduan §2i butir 1b + §2l D-12, security.md §3.1:
// - Jalur demo UTAMA: kamera bawaan HP -> URL /attend?c=K7M4P9 -> halaman ini.
// - TIDAK ADA mutasi data di GET: halaman ini hanya MEMBACA ?c=; kehadiran
//   tercatat HANYA lewat SATU tombol "Konfirmasi Hadir" (POST).
// - POST: {token_qr} bila kode dari QR, {kode_manual} bila diketik — keduanya
//   memakai validasi yang SAMA di server. Scan kedua -> 409 DUPLICATE.
// - Endpoint: POST /api/v1/attendance/checkin (panduan §2i butir 1b — token
//   menyelesaikan event di sisi server). Bila ?event=<id> ada, pakai E09
//   kanonik POST /api/v1/events/{id}/presensi.
// - Scanner in-app (qr-scanner) hanya SEKUNDER; input kode manual SELALU terlihat.
// - Bila sesi habis (401): kode disimpan di sessionStorage, pengguna login lalu
//   kembali — sesuai panduan §2i butir 7 failure mode 2.

import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '@/api/client'
import { Button } from '@/components/ui/button'
import { ManualCodeInput } from '@/components/qr/ManualCodeInput'
import { eventApi } from '@/routes/event/api'
import {
  buildCheckinBody,
  checkinPath,
  mapCheckinError,
  parseAttendQuery,
  type MappedCheckinError,
} from '@/components/qr/qrPayload'
import { isValidManualCode } from '@/components/qr/manualCode'
import { tampilKodeLaporan } from '@/lib/format'

const QrScannerView = lazy(() =>
  import('@/components/qr/QrScanner').then((m) => ({ default: m.QrScannerView })),
)

/** Kode tersimpan saat sesi habis — dipulihkan saat pengguna kembali dari login. */
const PENDING_CODE_KEY = 'superpnj.attend.code'

type PageState = 'idle' | 'submitting' | 'success'

export default function AttendPage() {
  const [searchParams] = useSearchParams()
  const [qrCode, setQrCode] = useState<string | null>(null)
  /** Dari mana kode di atas berasal: hasil pindai/URL (?c=) atau kode live
   *  event yang sedang berlangsung (diambil dari server). */
  const [codeSource, setCodeSource] = useState<'url' | 'live' | null>(null)
  const [eventId, setEventId] = useState<string | null>(null)
  const [liveLoading, setLiveLoading] = useState(false)
  const [scannerOpen, setScannerOpen] = useState(false)
  const [cameraBanner, setCameraBanner] = useState<string | null>(null)
  const [pageState, setPageState] = useState<PageState>('idle')
  const [error, setError] = useState<MappedCheckinError | null>(null)

  // Baca ?c= sekali saat mount (GET murni — tanpa mutasi). Bila tidak ada,
  // pulihkan kode yang tersimpan saat sesi habis sebelumnya. Bila tetap tidak
  // ada dan ?event= terisi, ambil kode live event yang sedang berlangsung
  // (putaran perbaikan 2): sebelumnya /attend?event=… SELALU "Belum ada kode
  // QR" meski acara sudah Berlangsung dan tokennya ada — halaman ini tidak
  // pernah mengambil token. Gagal ambil (acara belum mulai / belum login /
  // belum ada token) bukan error: tetap tampil "Belum ada kode QR" + input
  // manual, karena kode dari layar panitia tetap bisa diketik.
  useEffect(() => {
    const fromUrl = parseAttendQuery(searchParams.toString())
    if (fromUrl) {
      setQrCode(fromUrl)
      setCodeSource('url')
      return
    }
    try {
      const saved = window.sessionStorage.getItem(PENDING_CODE_KEY)
      if (saved && isValidManualCode(saved)) {
        setQrCode(saved)
        setCodeSource('url')
        return
      }
    } catch {
      // sessionStorage tidak tersedia (mode privat ketat) — lanjut tanpa pulihan.
    }
    const e = searchParams.get('event')
    if (e) {
      setEventId(e)
      setLiveLoading(true)
      eventApi
        .getQrTokenLive(e)
        .then((t) => {
          if (t.token && isValidManualCode(t.token)) {
            setQrCode(t.token)
            setCodeSource('live')
          }
        })
        .catch(() => {
          // Acara belum berlangsung / belum ada token / belum login — biarkan
          // pesan "Belum ada kode QR" + input manual yang tampil.
        })
        .finally(() => setLiveLoading(false))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const e = searchParams.get('event')
    if (e) setEventId(e)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const confirm = useCallback(
    async (code: string, source: 'qr' | 'manual') => {
      setPageState('submitting')
      setError(null)
      try {
        await api.post<unknown>(checkinPath(eventId), buildCheckinBody(code, source))
        setPageState('success')
        try {
          window.sessionStorage.removeItem(PENDING_CODE_KEY)
        } catch {
          // Abaikan — penyimpanan tidak tersedia.
        }
      } catch (err: unknown) {
        const mapped = mapCheckinError(err)
        if (mapped.kind === 'unauthorized') {
          try {
            window.sessionStorage.setItem(PENDING_CODE_KEY, code)
          } catch {
            // Abaikan — kode tetap tampil di layar untuk diketik ulang.
          }
        }
        setError(mapped)
        setPageState('idle')
      }
    },
    [eventId],
  )

  const handleScan = useCallback((code: string) => {
    setQrCode(code)
    setCodeSource('url')
    setScannerOpen(false)
  }, [])

  if (pageState === 'success') {
    return (
      <main style={{ maxWidth: 640, margin: '0 auto', padding: 24 }}>
        <h1 className="text-2xl font-bold text-slate-900">Kehadiran tercatat ✓</h1>
        <p className="mt-2 text-base text-slate-600">
          Terima kasih — presensi Anda sudah masuk. Sertifikat dapat diterbitkan panitia setelah
          acara bila Anda tercatat hadir.
        </p>
      </main>
    )
  }

  return (
    <main style={{ maxWidth: 640, margin: '0 auto', padding: 24 }}>
      <h1 className="text-2xl font-bold text-slate-900">Konfirmasi Hadir</h1>
      <p className="mt-2 text-base text-slate-600">
        Anda tiba di halaman presensi lewat QR presensi. Tekan tombol di bawah untuk mencatat
        kehadiran — tidak ada yang tercatat sebelum Anda menekan tombol.
      </p>

      {error ? (
        <p role="alert" className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-base text-red-800">
          {error.message}
          {error.requestId && error.requestId !== 'req_unknown' ? (
            <>
              <span className="block text-sm">Kode laporan: {tampilKodeLaporan(error.requestId)}</span>
              <span className="block text-sm">Sebutkan kode ini bila menghubungi layanan bantuan.</span>
            </>
          ) : null}
        </p>
      ) : null}

      {cameraBanner ? (
        <p role="alert" className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-base text-amber-900">
          {cameraBanner}
        </p>
      ) : null}

      {/* Kode dari QR (?c= atau hasil pindai) / kode live event yang sedang
          berlangsung + SATU tombol Konfirmasi Hadir (POST). */}
      {qrCode ? (
        <section aria-label="Kode QR yang dipindai" className="mt-6 flex flex-col items-center gap-4 rounded-xl bg-slate-50 p-6">
          <p className="text-sm font-medium tracking-wide text-slate-500">
            {codeSource === 'live' ? 'KODE PRESENSI ACARA INI' : 'KODE DARI QR'}
          </p>
          <p className="font-mono text-4xl font-bold tracking-[0.35em] text-slate-900 sm:text-5xl">{qrCode}</p>
          {codeSource === 'live' ? (
            <p className="text-base text-slate-600">Acara sedang berlangsung — kode di atas sama dengan yang tampil di layar panitia.</p>
          ) : null}
          <Button
            size="lg"
            onClick={() => void confirm(qrCode, 'qr')}
            disabled={pageState === 'submitting'}
          >
            {pageState === 'submitting' ? 'Mencatat…' : 'Konfirmasi Hadir'}
          </Button>
        </section>
      ) : liveLoading ? (
        <p className="mt-6 rounded-lg bg-slate-50 px-4 py-3 text-base text-slate-600" aria-live="polite">
          Memuat kode presensi acara…
        </p>
      ) : (
        <p className="mt-6 rounded-lg bg-slate-50 px-4 py-3 text-base text-slate-600">
          Belum ada kode QR — pindai QR di layar panitia dengan kamera bawaan HP, atau ketik kode
          6 huruf di bawah.
        </p>
      )}

      {/* Scanner in-app SEKUNDER — jalur utama tetap kamera bawaan HP. */}
      <section className="mt-6 flex flex-col items-center gap-3">
        <Button variant="outline" onClick={() => setScannerOpen((v) => !v)}>
          {scannerOpen ? 'Tutup pemindai in-app' : 'Pindai dengan kamera in-app'}
        </Button>
        {scannerOpen ? (
          <Suspense fallback={<p>Memuat pemindai…</p>}>
            <QrScannerView onScan={handleScan} onCameraDenied={setCameraBanner} />
          </Suspense>
        ) : null}
      </section>

      {/* Fallback WAJIB — input kode manual selalu terlihat (panduan §2i butir 7). */}
      <section aria-label="Kode manual" className="mt-8 border-t border-slate-200 pt-6">
        <ManualCodeInput
          key={qrCode ?? 'manual'}
          initialValue=""
          onSubmit={(code) => void confirm(code, 'manual')}
          disabled={pageState === 'submitting'}
        />
      </section>
    </main>
  )
}
