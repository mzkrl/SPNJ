// SuperPNJ — components/qr/QrDisplay.tsx — layar panitia: QR besar + kode manual.
// Panduan §2i butir 1a + 7, §2l D-12:
// - Generate client-side pakai `qrcode` (SVG/Canvas, nol beban VPS),
//   errorCorrectionLevel 'M', margin 4, hitam #000000 di putih #FFFFFF (anti dark-mode).
// - QR besar: varian `large` (modal proyektor) minimal 50% tinggi layar.
// - Kode manual 6 karakter SELALU terlihat tepat di bawah QR, monospace 36–48px.
// - Bila QR berputar: kode sebelumnya tetap tampil selama grace period.

import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { buildAttendUrl } from './qrPayload'
import { isWithinGracePeriod } from './manualCode'

export interface QrDisplayProps {
  /** Kode manual 6 karakter yang sedang berlaku (tanpa huruf ambigu). */
  code: string
  /** Nama event (opsional, tampil di atas QR). */
  eventName?: string
  /** Origin aplikasi, mis. https://app.<domain-demo> — default origin halaman ini. */
  origin?: string
  /** Varian proyektor: QR minimal 50% tinggi layar (failure mode 3). */
  large?: boolean
  /** Kode sebelumnya + akhir grace period-nya (QR berputar) — tampil s.d. grace habis. */
  previousCode?: string
  previousCodeGraceUntilMs?: number
}

export const QrDisplay: React.FC<QrDisplayProps> = ({
  code,
  eventName,
  origin,
  large = false,
  previousCode,
  previousCodeGraceUntilMs,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [qrError, setQrError] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())

  const attendUrl = buildAttendUrl(origin ?? window.location.origin, code)
  const showPrevious =
    !!previousCode &&
    previousCode !== code &&
    typeof previousCodeGraceUntilMs === 'number' &&
    isWithinGracePeriod(previousCodeGraceUntilMs, nowMs)

  // Jam grace period: perbarui tiap detik supaya kode lama hilang tepat waktu.
  useEffect(() => {
    if (!showPrevious) return
    const t = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [showPrevious])

  useEffect(() => {
    let cancelled = false
    setQrError(false)
    QRCode.toDataURL(attendUrl, {
      errorCorrectionLevel: 'M',
      margin: 4,
      color: { dark: '#000000', light: '#FFFFFF' },
      width: 512,
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url)
      })
      .catch(() => {
        if (!cancelled) setQrError(true)
      })
    return () => {
      cancelled = true
    }
  }, [attendUrl])

  return (
    <section
      aria-label="Kode QR presensi"
      className="flex flex-col items-center gap-4 rounded-xl bg-white p-6 text-center"
      style={large ? { minHeight: '50vh' } : undefined}
    >
      {eventName ? <h2 className="text-xl font-semibold text-slate-900">{eventName}</h2> : null}
      <p className="text-base text-slate-600">Pindai dengan kamera bawaan HP untuk hadir.</p>
      {qrError ? (
        <p role="alert" className="text-base text-red-700">
          QR gagal dibuat — pakai kode 6 huruf di bawah.
        </p>
      ) : qrDataUrl ? (
        <img
          src={qrDataUrl}
          alt={`Kode QR presensi untuk ${eventName ?? 'event ini'}`}
          className="h-auto w-full max-w-md bg-white"
          style={large ? { minHeight: '50vh', objectFit: 'contain' } : undefined}
        />
      ) : (
        <p aria-busy="true" className="text-base text-slate-500">
          Membuat QR…
        </p>
      )}
      {/* Fallback WAJIB — selalu terlihat, tepat di bawah QR (panduan §2i butir 7). */}
      <div>
        <p className="text-sm font-medium tracking-wide text-slate-500">KODE MANUAL</p>
        <p
          aria-label={`Kode manual ${code.split('').join(' ')}`}
          className="font-mono text-4xl font-bold tracking-[0.35em] text-slate-900 sm:text-5xl"
        >
          {code}
        </p>
      </div>
      {showPrevious ? (
        <p className="text-base text-slate-600">
          Kode sebelumnya <span className="font-mono font-bold">{previousCode}</span> masih berlaku
          beberapa detik lagi.
        </p>
      ) : null}
    </section>
  )
}

export default QrDisplay
