// SuperPNJ — components/qr/ManualCodeInput.tsx — input kode manual (fallback WAJIB).
// Panduan §2i butir 7, §2l D-12: SELALU terlihat, auto-uppercase, monospace
// 36–48px, tepat di bawah QR. Huruf ambigu (0/O/1/I/L) ditolak dengan pesan
// yang menyebut hurufnya — bukan error samar.

import { useCallback, useState } from 'react'
import { MANUAL_CODE_LENGTH, normalizeManualCode, validateManualCode } from './manualCode'
import { Button } from '@/components/ui/button'

export interface ManualCodeInputProps {
  /** Nilai awal (mis. dari QR yang baru dipindai). */
  initialValue?: string
  /** Dipanggil saat pengguna menekan "Konfirmasi Hadir" dengan kode valid. */
  onSubmit: (code: string) => void
  /** Tombol nonaktif selama request check-in berjalan. */
  disabled?: boolean
  /** Label tombol (default "Konfirmasi Hadir"). */
  submitLabel?: string
}

export const ManualCodeInput: React.FC<ManualCodeInputProps> = ({
  initialValue = '',
  onSubmit,
  disabled = false,
  submitLabel = 'Konfirmasi Hadir',
}) => {
  const [value, setValue] = useState(initialValue)
  const [error, setError] = useState<string | null>(null)

  const handleChange = useCallback((raw: string) => {
    const normalized = normalizeManualCode(raw).slice(0, MANUAL_CODE_LENGTH)
    setValue(normalized)
    // Umpan balik langsung untuk huruf ambigu — jangan tunggu submit.
    const check = validateManualCode(normalized)
    if (!check.valid && check.reason === 'ambiguous') setError(check.detail)
    else setError(null)
  }, [])

  const handleSubmit = useCallback(() => {
    const check = validateManualCode(value)
    if (!check.valid) {
      setError(check.detail)
      return
    }
    setError(null)
    onSubmit(check.code)
  }, [value, onSubmit])

  return (
    <div className="flex flex-col items-center gap-3">
      <label htmlFor="kode-manual" className="text-base font-medium text-slate-700">
        Kode manual 6 huruf (tanpa 0, O, 1, I, L)
      </label>
      <input
        id="kode-manual"
        value={value}
        onChange={(e) => handleChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') handleSubmit()
        }}
        inputMode="text"
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={MANUAL_CODE_LENGTH}
        placeholder="••••••"
        aria-invalid={error !== null}
        aria-describedby={error ? 'kode-manual-error' : undefined}
        disabled={disabled}
        className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-4 py-3 text-center font-mono text-4xl font-bold tracking-[0.3em] text-slate-900 uppercase placeholder:text-slate-300 focus:border-primary-700 focus:outline-2 focus:outline-primary-700 disabled:opacity-50 sm:text-5xl"
      />
      {error ? (
        <p id="kode-manual-error" role="alert" className="max-w-xs text-center text-base text-red-700">
          {error}
        </p>
      ) : (
        <p className="text-sm text-slate-500">Kode terlihat di layar panitia, tepat di bawah QR.</p>
      )}
      <Button type="button" size="lg" onClick={handleSubmit} disabled={disabled || value.length === 0}>
        {submitLabel}
      </Button>
    </div>
  )
}

export default ManualCodeInput
