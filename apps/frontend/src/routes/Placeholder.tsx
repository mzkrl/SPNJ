// SuperPNJ — routes/Placeholder.tsx — slot layar modul (Sprint 0).
// Dipakai agen layar modul sebagai titik masuk: route sudah terdaftar di
// App.tsx, isi layar diganti komponen modul yang sebenarnya. Placeholder ini
// SENGAJA jelas — bukan layar kosong — supaya demo tidak menampilkan blank.

import { Link } from 'react-router-dom'
import { ROUTES } from '@/lib/routes'

export interface PlaceholderScreen {
  id: string
  name: string
  priority: 'P0' | 'P1' | 'P2'
}

export default function Placeholder({
  module,
  owner,
  screens,
}: {
  module: string
  owner: string
  screens: PlaceholderScreen[]
}) {
  return (
    <div>
      <h2 className="text-2xl font-bold">{module}</h2>
      <p className="mt-2 max-w-2xl text-slate-600">
        Layar modul ini masih berupa slot — isinya dibuat oleh {owner}. Route dan
        App Shell sudah siap; layar di bawah ini adalah daftar dari design-system
        §6 (40 layar, 26 P0).
      </p>
      <ul className="mt-6 space-y-2">
        {screens.map((s) => (
          <li
            key={s.id}
            className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3"
          >
            <span className="w-12 shrink-0 font-mono text-sm font-semibold text-slate-500">
              {s.id}
            </span>
            <span className="flex-1 text-base">{s.name}</span>
            <span
              className={`rounded-full px-2 py-0.5 text-sm font-medium ${
                s.priority === 'P0'
                  ? 'bg-primary-50 text-primary-700'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {s.priority}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-6">
        <Link to={ROUTES.dashboard} className="font-medium text-primary-700 underline">
          ← Kembali ke Dashboard
        </Link>
      </p>
    </div>
  )
}
