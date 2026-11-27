// Layar sementara Sprint 0 — membuktikan FE <-> BE jalan (E-04/E-07).
// Diganti layar Dashboard di Sprint 1 (design-system §7, 40 layar, 26 P0).
import { useEffect, useState } from 'react'
import { ApiError, api } from '@/api/client'
import { tampilKodeLaporan } from '@/lib/format'

export default function Health() {
  const [status, setStatus] = useState('Memeriksa…')
  const [error, setError] = useState<ApiError | null>(null)

  useEffect(() => {
    api
      .get<{ ok: boolean }>('/api/v1/health')
      .then((r) => setStatus(r.ok ? 'Layanan berjalan' : 'Layanan tidak berjalan'))
      .catch((e: unknown) => setError(e instanceof ApiError ? e : null))
  }, [])

  return (
    <main style={{ maxWidth: 1120, margin: '0 auto', padding: 24 }}>
      <h1>SuperPNJ</h1>
      <p>Satu Portal untuk Semua Urusan Kampus.</p>
      {error ? (
        <p role="alert">
          Gagal terhubung ke layanan: {error.message}
          {error.requestId !== 'req_unknown' ? (
            <>
              <br />
              <span>Kode laporan: {tampilKodeLaporan(error.requestId)}</span>
              <br />
              <span>Sebutkan kode ini bila menghubungi layanan bantuan.</span>
            </>
          ) : null}
        </p>
      ) : (
        <p>{status}</p>
      )}
    </main>
  )
}
