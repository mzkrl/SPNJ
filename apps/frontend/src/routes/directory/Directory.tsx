// Direktori Layanan PNJ — semua 74 layanan kampus dalam satu tempat.
// Yang sudah terintegrasi dibuka di dalam SuperPNJ; yang belum tetap bisa
// dibuka lewat tautan ke sistem aslinya (satu pintu, bukan 74 bookmark).

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Role } from '@superpnj/shared'
import { useAuth } from '@/lib/auth'
import { ROUTES, route } from '@/lib/routes'
import { KATEGORI_LAYANAN, LAYANAN_PNJ } from './services'
import type { LayananStatus } from './services'

/**
 * Peran yang boleh membuka E-Learning — SAMA dengan guard backend
 * (apps/backend/src/modules/elearning/routes.ts ELEARNING_ROLES):
 * mahasiswa, dosen, admin_jurusan, super_admin. Peran lain
 * (pengurus_ormawa, panitia_event, pengelola_fasilitas) mendapat 403
 * "Peran Anda tidak boleh membuka E-Learning" — walkthrough 28 Nov 2026
 * (ormawa D13, panitia D15): direktori tetap menautkan mereka ke halaman
 * yang memblokir. Entri itu kini tampil non-aktif dengan penjelasan,
 * bukan tautan (jumlah 74 layanan tetap utuh).
 */
const ELEARNING_ROLES: readonly Role[] = ['mahasiswa', 'dosen', 'admin_jurusan', 'super_admin']

const STATUS_LABEL: Record<LayananStatus, string> = {
  terintegrasi: 'Terintegrasi di SuperPNJ',
  sebagian: 'Sebagian terintegrasi',
  tautan: 'Tautan eksternal',
}

/** Label modul yang tampil ke user (bukan nilai mentah dari data). */
const MODUL_LABEL: Record<string, string> = {
  Core: 'Layanan Inti',
  Academia: 'Nilai & Wisuda',
  Akademik: 'Jadwal Kuliah',
  Fasilitas: 'Fasilitas',
  Pengaduan: 'Pengaduan',
  Organisasi: 'Organisasi',
  Event: 'Event',
  Perpustakaan: 'Perpustakaan',
  'Surat Keterangan': 'Surat Keterangan',
  Beasiswa: 'Beasiswa',
  Dokumen: 'Dokumen',
  'E-Learning': 'E-Learning',
  Repositori: 'Repositori',
}

const MODUL_ROUTE: Record<string, string> = {
  Akademik: ROUTES.academic,
  Fasilitas: ROUTES.facility,
  Pengaduan: ROUTES.complaint,
  Organisasi: ROUTES.organization,
  Event: ROUTES.event,
  Perpustakaan: ROUTES.library,
  Academia: ROUTES.academiaNilai,
  Repositori: ROUTES.repository,
  'E-Learning': ROUTES.elearning,
  Core: ROUTES.dashboard,
  // Wiring Fase 1 — modul baru.
  'Surat Keterangan': ROUTES.surat,
  Beasiswa: ROUTES.beasiswa,
  Dokumen: ROUTES.dokumen,
}

export default function Directory() {
  const { me } = useAuth()
  const [q, setQ] = useState('')
  const [kategori, setKategori] = useState('')
  const [status, setStatus] = useState<LayananStatus | ''>('')

  const counts = useMemo(() => {
    const c: Record<LayananStatus, number> = { terintegrasi: 0, sebagian: 0, tautan: 0 }
    for (const l of LAYANAN_PNJ) c[l.status] += 1
    return c
  }, [])

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return LAYANAN_PNJ.filter((l) => {
      if (kategori && l.kategori !== kategori) return false
      if (status && l.status !== status) return false
      if (!needle) return true
      const modulLabel = l.modul ? (MODUL_LABEL[l.modul] ?? l.modul) : ''
      return (
        l.nama.toLowerCase().includes(needle) ||
        l.fungsi.toLowerCase().includes(needle) ||
        l.url.toLowerCase().includes(needle) ||
        modulLabel.toLowerCase().includes(needle)
      )
    })
  }, [q, kategori, status])

  const grouped = useMemo(() => {
    const out: Array<{ kategori: string; items: typeof filtered }> = []
    for (const k of KATEGORI_LAYANAN) {
      const items = filtered.filter((l) => l.kategori === k)
      if (items.length > 0) out.push({ kategori: k, items })
    }
    return out
  }, [filtered])

  return (
    <div className="mx-auto max-w-6xl p-6">
      <h1 className="text-2xl font-bold">Direktori Layanan PNJ</h1>
      <p className="mt-1 text-slate-600">
        {LAYANAN_PNJ.length} layanan kampus yang terinventarisasi dari sumber publik.
        {` ${counts.terintegrasi} terintegrasi penuh, ${counts.sebagian} sebagian, ${counts.tautan} masih lewat tautan ke sistem aslinya.`}
        {' '}Targetnya satu: semua cukup dibuka dari sini.
      </p>

      <form
        className="mt-6 flex flex-wrap gap-3"
        onSubmit={(e) => e.preventDefault()}
      >
        <label className="flex flex-col gap-1 text-sm font-medium">
          Cari layanan
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="mis. perpustakaan, UKT, wisuda"
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Kategori
          <select
            value={kategori}
            onChange={(e) => setKategori(e.target.value)}
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          >
            <option value="">Semua kategori</option>
            {KATEGORI_LAYANAN.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Status integrasi
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as LayananStatus | '')}
            className="h-11 rounded-lg border border-slate-300 bg-white px-3"
          >
            <option value="">Semua status</option>
            <option value="terintegrasi">Terintegrasi di SuperPNJ</option>
            <option value="sebagian">Sebagian terintegrasi</option>
            <option value="tautan">Tautan eksternal</option>
          </select>
        </label>
      </form>

      {filtered.length === 0 ? (
        <p className="mt-6 text-slate-600">Tidak ada layanan yang cocok dengan filter.</p>
      ) : (
        grouped.map((g) => (
          <section key={g.kategori} className="mt-8">
            <h2 className="text-lg font-semibold">{g.kategori}</h2>
            <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {g.items.map((l) => {
                // E-Learning hanya untuk peran ELEARNING_ROLES (di atas).
                // Peran lain: JANGAN tautkan ke mana pun — halaman internal
                // memblokir (403) dan situs aslinya pun hanya untuk
                // mahasiswa/dosen. Tampilkan sebagai non-aktif + penjelasan.
                // me null (belum login) → tautan tetap tampil seperti dulu.
                const elearningDiblokir =
                  l.modul === 'E-Learning' && me !== null && !ELEARNING_ROLES.includes(me.role_aktif)
                // Wiring Fase 1: dahulukan jurusan (F1–F8 -> /jurusan/:slug),
                // D4 khusus -> koleksi TIK (bila tidak, D4 mengarah ke
                // /repository umum); G11 The Venue -> /facility?jenis=aula.
                const internal =
                  elearningDiblokir || !(l.status === 'terintegrasi' && l.modul)
                    ? null
                    : l.jurusan
                      ? route(ROUTES.jurusanDetail, { slug: l.jurusan })
                      : l.id === 'D4'
                        ? ROUTES.repositoryTik
                        : l.id === 'G11'
                          ? `${ROUTES.facility}?jenis=aula`
                          : MODUL_ROUTE[l.modul]
                return (
                  <li
                    key={l.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-semibold">{l.nama}</h3>
                      <span
                        className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${
                          l.status === 'terintegrasi'
                            ? 'bg-green-100 text-green-800'
                            : l.status === 'sebagian'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {STATUS_LABEL[l.status] ?? 'Status tidak diketahui'}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">{l.fungsi}</p>
                    {l.modul ? (
                      <p className="mt-1 text-sm text-slate-600">Modul: {MODUL_LABEL[l.modul] ?? 'Modul tidak diketahui'}</p>
                    ) : null}
                    <div className="mt-3">
                      {elearningDiblokir ? (
                        <p className="text-sm text-slate-600">
                          Tidak tersedia untuk peran Anda — E-Learning hanya untuk Mahasiswa,
                          Dosen, dan Admin Jurusan.
                        </p>
                      ) : internal ? (
                        <Link to={internal} className="text-sm font-medium text-blue-700 underline">
                          Buka di SuperPNJ →
                        </Link>
                      ) : (
                        <a
                          href={l.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sm font-medium text-blue-700 underline"
                        >
                          Buka sistem aslinya ↗
                        </a>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        ))
      )}
    </div>
  )
}
