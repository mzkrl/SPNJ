// SuperPNJ — routes/complaint/StatusBadge.tsx — lencana status laporan.
// Design-system §2.5/§3.3: lencana = ikon + kata; satu pola di semua modul.
// (components/ui/ saat ini HANYA berisi button.tsx — belum ada Badge,
//  jadi lencana dibuat di sini dari HTML/Tailwind polos; lihat README.md.)
import { CheckCircle2, CircleDashed, Clock, Flag, PlayCircle, XCircle } from 'lucide-react'
import { STATUS_LABEL, type LaporanStatus } from './types'
import { cn } from '@/components/ui/button'

const STYLE: Record<LaporanStatus, { cls: string; Icon: typeof Clock }> = {
  diajukan: { cls: 'bg-amber-100 text-amber-800', Icon: Clock },
  diverifikasi: { cls: 'bg-sky-100 text-sky-800', Icon: CheckCircle2 },
  ditindaklanjuti: { cls: 'bg-primary-50 text-primary-700', Icon: PlayCircle },
  selesai: { cls: 'bg-emerald-100 text-emerald-800', Icon: Flag },
  ditolak: { cls: 'bg-red-100 text-red-800', Icon: XCircle },
}

export function StatusBadge({ status, className }: { status: LaporanStatus; className?: string }) {
  const { cls, Icon } = STYLE[status] ?? { cls: 'bg-slate-100 text-slate-700', Icon: CircleDashed }
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium', cls, className)}>
      <Icon className="size-4" aria-hidden />
      {STATUS_LABEL[status] ?? 'Status tidak diketahui'}
    </span>
  )
}
