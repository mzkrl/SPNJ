// SuperPNJ — routes/complaint/CreatePage.tsx — halaman C-01 Buat Laporan.
// Prefill dari alur B-03: dibuka dengan ?lokasi=Lab%203&fasilitas_id=<uuid>
// maka lokasi + fasilitas sudah terisi (alur C-01 langkah 1).
import { useSearchParams } from 'react-router-dom'
import { ComplaintForm } from './ComplaintForm'

export function CreatePage() {
  const [params] = useSearchParams()
  return <ComplaintForm initialLokasi={params.get('lokasi') ?? ''} initialFasilitasId={params.get('fasilitas_id') ?? ''} />
}
