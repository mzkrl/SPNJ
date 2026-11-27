// SuperPNJ — routes/jurusan/api.ts — panggilan API Akademik untuk halaman jurusan.
// SEMUA panggilan lewat SATU wrapper @/api/client (panduan §4.3 — dilarang
// fetch mentah tersebar). Endpoint yang dipakai SUDAH ADA (verifikasi live
// https://api.ajsb.tech/openapi/json, 28 Nov 2026):
//   A01 GET /api/v1/jadwal-kuliah?kelas_id=  (jadwal per kelas)
//   A04 GET /api/v1/mata-kuliah?prodi=       (mata kuliah per prodi, nama persis)
//   A09 GET /api/v1/pengumuman?sasaran_type=jurusan&sasaran_id= (pengumuman per jurusan)
// Batasan lingkup (service.ts — BUKAN bug, tapi aturan yang harus ditoleransi UI):
//   - Pengumuman sasaran 'jurusan' terlihat SEMUA peran login — filter per
//     jurusan jalan untuk mahasiswa, dosen, maupun admin.
//   - Jadwal per kelas_id: mahasiswa HANYA kelasnya sendiri, dosen HANYA kelas
//     yang ia ampu/wali; kelas lain -> 404. Admin jurusan/super admin bebas.
//   - Mata kuliah ?prodi=: mahasiswa/dosen dipaksa ke prodinya sendiri; prodi
//     lain -> 403. Admin jurusan/super admin bebas.
//   Jadi halaman detail MENANGKAP 403/404 pada jadwal & mata kuliah dan
//   menampilkan penjelasan polos, bukan error merah — pengumuman tetap jalan.
// Yang TIDAK ADA (dilaporkan ke koordinator, bukan dibuat di sini):
//   GET /api/v1/prodi atau GET /api/v1/kelas?prodi= — daftar kelas per prodi
//   tidak bisa diambil dari API, sehingga kelas perdana tiap jurusan dipegang
//   statis di data.ts (sesuai db/seed-jurusan.sql).

import { api } from '@/api/client'
import type { JadwalKuliah, MataKuliah, Paginated } from '../academic/types'

/** Satu pengumuman — OpenAPI schema Pengumuman (snake_case, A09). */
export interface Pengumuman {
  id: string
  judul: string
  isi: string
  sasaran_type: 'kampus' | 'jurusan' | 'kelas' | 'organisasi' | 'fasilitas' | 'event'
  sasaran_id: string | null
  prioritas: 'biasa' | 'penting'
  dibuat_oleh: string
  created_at: string
}

function asList<T>(body: unknown): T[] {
  if (Array.isArray(body)) return body as T[]
  if (typeof body === 'object' && body !== null && Array.isArray((body as { data?: unknown }).data)) {
    return (body as { data: T[] }).data
  }
  return []
}

function asPaginated<T>(body: unknown): Paginated<T> {
  if (typeof body === 'object' && body !== null && Array.isArray((body as { data?: unknown }).data)) {
    const b = body as Paginated<T>
    return { data: b.data, meta: b.meta }
  }
  return { data: asList<T>(body) }
}

function qs(params: Record<string, string | undefined>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v)
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export const jurusanApi = {
  /** A09 — pengumuman jurusan ini (sasaran_type=jurusan, sasaran_id=kelasId). */
  listPengumuman(jurusanKelasId: string): Promise<Paginated<Pengumuman>> {
    return api
      .get<unknown>(
        `/api/v1/pengumuman${qs({ sasaran_type: 'jurusan', sasaran_id: jurusanKelasId, per_page: '20' })}`,
      )
      .then(asPaginated<Pengumuman>)
  },

  /** A01 — jadwal mingguan kelas perdana jurusan ini. */
  listJadwal(kelasId: string): Promise<Paginated<JadwalKuliah>> {
    return api
      .get<unknown>(`/api/v1/jadwal-kuliah${qs({ kelas_id: kelasId, per_page: '100' })}`)
      .then(asPaginated<JadwalKuliah>)
  },

  /** A04 — mata kuliah jurusan ini (filter nama prodi persis seperti di DB). */
  listMataKuliah(prodi: string): Promise<MataKuliah[]> {
    return api
      .get<unknown>(`/api/v1/mata-kuliah${qs({ prodi, per_page: '100' })}`)
      .then(asList<MataKuliah>)
  },
}
