// SuperPNJ — routes/complaint/ErrorBox.tsx — kotak error API.
// Pola api/client.ts + OpenAPI §1.4: SETIAP error menampilkan "Kode laporan"
// (request_id tanpa prefiks req_, tanpa error_code mentah) agar perburuan error ≤5 menit (observabilitas).
// (components/ui/ saat ini HANYA berisi button.tsx — belum ada Alert,
//  jadi kotak dibuat di sini dari HTML/Tailwind polos; lihat README.md.)
import { ApiError } from '@/api/client'
import { tampilKodeLaporan } from '@/lib/format'

export function toErrorText(err: unknown): { message: string; code?: string; requestId?: string } {
  if (err instanceof ApiError) return { message: err.message, code: err.code, requestId: err.requestId }
  if (err instanceof Error) return { message: 'Terjadi kesalahan yang tidak diketahui.' }
  return { message: 'Terjadi kesalahan yang tidak diketahui.' }
}

export function ErrorBox({ error, className }: { error: unknown; className?: string }) {
  if (!error) return null
  const { message, requestId } = toErrorText(error)
  return (
    <div role="alert" className={`rounded-lg border border-red-200 bg-red-50 p-4 text-base text-red-800 ${className ?? ''}`}>
      <p className="font-medium">{message}</p>
      {requestId && requestId !== 'req_unknown' && (
        <p className="mt-1 text-sm">
          Kode laporan: {tampilKodeLaporan(requestId)}
        </p>
      )}
      {requestId && requestId !== 'req_unknown' && (
        <p className="mt-1 text-sm">Sebutkan kode ini bila menghubungi layanan bantuan.</p>
      )}
    </div>
  )
}
