// SuperPNJ — components/qr/QrScanner.tsx — scanner in-app SEKUNDER (panduan §2i butir 1c).
// Pakai `qr-scanner` (Nimiq, ~15 KB, BarcodeDetector native bila ada) — BUKAN
// html5-qrcode (tidak dirawat; error "Cannot stop, scanner is not running" saat
// double-mount StrictMode). Jalur UTAMA tetap kamera bawaan HP -> /attend.
// - Instance disimpan di useRef; .stop() + .destroy() di cleanup useEffect
//   (aman di StrictMode double-mount).
// - facingMode "environment" (kamera belakang); TIDAK paksa resolusi 4K.
// - Izin ditolak (NotAllowedError/NotReadableError) -> banner + mode manual,
//   bukan crash. Tanpa secure context / mediaDevices -> tidak pernah start.

import { useEffect, useRef, useState } from 'react'
import QrScanner from 'qr-scanner'
import QrScannerWorkerPath from 'qr-scanner/qr-scanner-worker.min.js?url'
import { CAMERA_DENIED_BANNER, cameraContext, MANUAL_ONLY_MESSAGE } from './cameraSupport'
import { parseScannedText } from './qrPayload'

// Worker fallback (bila BarcodeDetector native tidak ada). Sekali saja.
QrScanner.WORKER_PATH = QrScannerWorkerPath

export interface QrScannerProps {
  /** Dipanggil SEKALI dengan kode 6 karakter hasil scan (sudah divalidasi). */
  onScan: (code: string) => void
  /** Dipanggil bila kamera tidak bisa dipakai (izin ditolak / layar hitam). */
  onCameraDenied?: (message: string) => void
  /** Dipanggil bila konteks kamera tidak mendukung (bukan HTTPS / tanpa mediaDevices). */
  onUnsupported?: (message: string) => void
}

export const QrScannerView: React.FC<QrScannerProps> = ({ onScan, onCameraDenied, onUnsupported }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const scannerRef = useRef<QrScanner | null>(null)
  const decodedRef = useRef(false)
  const [status, setStatus] = useState<'starting' | 'scanning' | 'denied' | 'unsupported'>('starting')
  const [banner, setBanner] = useState<string | null>(null)

  useEffect(() => {
    const context = cameraContext()
    if (context !== 'supported') {
      setStatus('unsupported')
      setBanner(MANUAL_ONLY_MESSAGE)
      onUnsupported?.(MANUAL_ONLY_MESSAGE)
      return
    }
    const video = videoRef.current
    if (!video) return

    let cancelled = false
    const scanner = new QrScanner(
      video,
      (result) => {
        if (decodedRef.current) return
        const code = parseScannedText(result.data)
        if (!code) return // QR bukan QR presensi — abaikan, terus memindai.
        decodedRef.current = true
        void scanner.stop()
        onScan(code)
      },
      {
        preferredCamera: 'environment',
        maxScansPerSecond: 10,
        highlightScanRegion: true,
        returnDetailedScanResult: true,
      },
    )
    scannerRef.current = scanner
    scanner
      .start()
      .then(() => {
        if (!cancelled) setStatus('scanning')
      })
      .catch(() => {
        if (cancelled) return
        // NotAllowedError / NotReadableError / dll — satu banner yang sama,
        // tanpa membocorkan detail error kamera mentah ke UI.
        setStatus('denied')
        setBanner(CAMERA_DENIED_BANNER)
        onCameraDenied?.(CAMERA_DENIED_BANNER)
      })

    // Cleanup: stop + destroy — aman walau StrictMode me-mount dua kali.
    return () => {
      cancelled = true
      try {
        scanner.stop()
      } catch {
        // qr-scanner aman: stop() pada scanner yang belum jalan tidak melempar
        // (inilah alasan memakai qr-scanner, bukan html5-qrcode).
      }
      scanner.destroy()
      scannerRef.current = null
    }
    // Sengaja hanya sekali saat mount (onScan/onCameraDenied stabil dari parent).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="flex flex-col items-center gap-3">
      {banner ? (
        <p role="alert" className="w-full max-w-md rounded-lg bg-amber-50 px-4 py-3 text-center text-base text-amber-900">
          {banner}
        </p>
      ) : null}
      {status === 'unsupported' || status === 'denied' ? null : (
        <>
          <video
            ref={videoRef}
            muted
            playsInline
            aria-label="Pratinjau kamera pemindai QR"
            className="w-full max-w-md rounded-xl bg-black"
          />
          <p className="text-sm text-slate-500">
            {status === 'starting' ? 'Menyalakan kamera…' : 'Arahkan kamera ke QR di layar panitia.'}
          </p>
        </>
      )}
    </div>
  )
}

export default QrScannerView
