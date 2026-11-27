// SuperPNJ — routes/jurusan/JurusanList.tsx — daftar 8 jurusan PNJ (F1–F8).
// Bahasa polos, tanpa jargon. Tiap kartu membuka halaman detail jurusan di
// SuperPNJ; situs asli jurusan tetap tersedia sebagai tautan keluar.

import { Link } from 'react-router-dom'
import { JURUSAN, jurusanDetailPath } from './data'

const pageWrap = 'mx-auto w-full max-w-[1120px] px-4 py-6 sm:px-6'
const cardCls =
  'rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,.06)]'

export default function JurusanList() {
  return (
    <main className={pageWrap}>
      <h1 className="text-2xl font-bold text-slate-900">Jurusan di PNJ</h1>
      <p className="mt-1 text-base text-slate-700">
        Delapan jurusan Politeknik Negeri Jakarta. Buka halaman tiap jurusan untuk melihat
        pengumuman, jadwal kuliah, dan mata kuliahnya — tanpa pindah ke situs lain.
      </p>

      <ul className="mt-6 grid gap-4 sm:grid-cols-2">
        {JURUSAN.map((j) => (
          <li key={j.slug} className={cardCls}>
            <h2 className="text-lg font-semibold text-slate-900">{j.nama}</h2>
            <p className="mt-1 text-base text-slate-700">{j.deskripsi}</p>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <Link
                to={jurusanDetailPath(j.slug)}
                className="text-base font-medium text-blue-700 underline"
              >
                Buka halaman jurusan →
              </Link>
              <a
                href={j.urlAsli}
                target="_blank"
                rel="noreferrer"
                className="text-base font-medium text-blue-700 underline"
              >
                Situs asli ↗
              </a>
            </div>
          </li>
        ))}
      </ul>

      <p className="mt-6 text-sm text-slate-600">
        Kedelapan jurusan ini sama dengan bagian &ldquo;Website Jurusan&rdquo; di direktori
        layanan — yang sudah terintegrasi dibuka di dalam SuperPNJ.
      </p>
    </main>
  )
}
