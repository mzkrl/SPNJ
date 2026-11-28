// SuperPNJ — routes/settings/ConfirmDialog.tsx — dialog konfirmasi IN-APP.
// Pengganti window.confirm untuk aksi destruktif (mis. cabut kunci API).
// window.confirm DILARANG di sini: di browser headless dialog native bisa
// auto-dismiss sehingga aksi batal diam-diam tanpa error (defect walkthrough
// organik 28 Nov 2026: tombol "Cabut" kunci API mati di 5/5 role).
// Dialog ini state-driven (React), tidak bergantung pada API browser apa pun
// yang bisa auto-dismiss.
// - role="dialog" + aria-modal + aria-labelledby/aria-describedby.
// - Fokus pindah ke tombol "Batal" saat dialog dibuka (pilihan aman), Esc atau
//   klik backdrop menutup tanpa aksi, tombol konfirmasi disabled saat sibuk.

import { useEffect, useRef } from 'react'

interface ConfirmDialogProps {
  judul: string
  /** Teks penjelas + identitas item yang dikonfirmasi (nama, prefix, dll). */
  deskripsi: string
  labelKonfirmasi: string
  labelBatal?: string
  /** true saat aksi konfirmasi sedang berjalan — tombol dikunci. */
  sibuk?: boolean
  onKonfirmasi: () => void
  onBatal: () => void
}

export default function ConfirmDialog({
  judul,
  deskripsi,
  labelKonfirmasi,
  labelBatal = 'Batal',
  sibuk = false,
  onKonfirmasi,
  onBatal,
}: ConfirmDialogProps) {
  const tombolBatalRef = useRef<HTMLButtonElement>(null)

  // Fokus ke tombol aman ("Batal") begitu dialog muncul; Esc membatalkan.
  useEffect(() => {
    tombolBatalRef.current?.focus()
    function saatTombol(e: KeyboardEvent) {
      if (e.key === 'Escape') onBatal()
    }
    document.addEventListener('keydown', saatTombol)
    return () => document.removeEventListener('keydown', saatTombol)
  }, [onBatal])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={(e) => {
        // Klik backdrop (bukan isi dialog) = batal.
        if (e.target === e.currentTarget) onBatal()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-judul"
        aria-describedby="confirm-dialog-deskripsi"
        className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
      >
        <h2 id="confirm-dialog-judul" className="text-xl font-bold">
          {judul}
        </h2>
        <p id="confirm-dialog-deskripsi" className="mt-2 text-slate-700">
          {deskripsi}
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            ref={tombolBatalRef}
            type="button"
            disabled={sibuk}
            onClick={onBatal}
            className="rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            {labelBatal}
          </button>
          <button
            type="button"
            disabled={sibuk}
            onClick={onKonfirmasi}
            className="rounded-lg bg-red-700 px-4 py-2 font-medium text-white hover:bg-red-800 disabled:opacity-50"
          >
            {sibuk ? 'Memproses…' : labelKonfirmasi}
          </button>
        </div>
      </div>
    </div>
  )
}
