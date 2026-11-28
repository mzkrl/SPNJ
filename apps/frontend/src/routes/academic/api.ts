// SuperPNJ — routes/academic/api.ts — panggilan API Modul A.
// SEMUA panggilan lewat SATU wrapper @/api/client (panduan §4.3 — dilarang
// fetch mentah tersebar). Endpoint: A01, A03, A04, A05, A11, C07, C08
// (openapi-integrasi.md §2.1–§2.2).
// Normalisasi: sukses dibungkus { data } (OpenAPI §1.4); beberapa respons
// ditoleransi bila backend mengembalikan array/object telanjang.

import { api } from '@/api/client'
import { JENIS_DARI_SUMBER } from './types'
import type {
  CalendarItem,
  ConflictCheck,
  JadwalKuliah,
  KelasDetail,
  KelasLookup,
  MataKuliah,
  Paginated,
  RuanganLookup,
  TugasRingkas,
  UpdateJadwalBody,
} from './types'

function asList<T>(body: unknown): T[] {
  if (Array.isArray(body)) return body as T[]
  if (typeof body === 'object' && body !== null && Array.isArray((body as { data?: unknown }).data)) {
    return (body as { data: T[] }).data
  }
  return []
}

function asOne<T>(body: unknown): T {
  if (typeof body === 'object' && body !== null && 'data' in body) return (body as { data: T }).data
  return body as T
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

export const academicApi = {
  /** A01 — GET /jadwal-kuliah?kelas_id=&hari=&dari=&sampai= */
  listJadwal(params: { kelas_id?: string; hari?: string }): Promise<Paginated<JadwalKuliah>> {
    return api.get<unknown>(`/api/v1/jadwal-kuliah${qs(params)}`).then(asPaginated<JadwalKuliah>)
  },

  /** A04 — GET /mata-kuliah (untuk SKS + kode di detail slot). */
  listMataKuliah(): Promise<MataKuliah[]> {
    return api.get<unknown>('/api/v1/mata-kuliah').then(asList<MataKuliah>)
  },

  /** A05 — GET /tugas?kelas_id= (hanya hitungan tugas terkait di detail slot). */
  listTugasKelas(kelas_id: string): Promise<TugasRingkas[]> {
    return api.get<unknown>(`/api/v1/tugas${qs({ kelas_id })}`).then(asList<TugasRingkas>)
  },

  /** A11 — GET /kelas/{kelasId} (detail + wali kelas + jumlah mahasiswa). */
  getKelas(kelasId: string): Promise<KelasDetail> {
    return api.get<unknown>(`/api/v1/kelas/${encodeURIComponent(kelasId)}`).then(asOne<KelasDetail>)
  },

  /** C07 — GET /calendar?dari&sampai&kelas_id= (Kalender Terpadu, view gabungan). */
  listCalendar(params: { dari: string; sampai: string; kelas_id?: string }): Promise<CalendarItem[]> {
    return api
      .get<unknown>(`/api/v1/calendar${qs(params)}`)
      .then(asList<CalendarItem>)
      .then((items) =>
        // Normalisasi sumber -> jenis (lihat types.ts): backend lama hanya
        // mengirim `sumber` ('jadwal' | 'peminjaman' | 'event' |
        // 'maintenance') sehingga JenisBadge tampil "Jenis tidak diketahui".
        items.map((it) => ({
          ...it,
          jenis: (it.jenis ?? JENIS_DARI_SUMBER[String(it.sumber ?? '')] ?? 'event') as CalendarItem['jenis'],
        })),
      )
  },

  /** C08 — GET /calendar/conflicts?fasilitas_id&tanggal&jam_mulai&jam_selesai */
  checkConflicts(params: {
    fasilitas_id: string
    tanggal: string
    jam_mulai: string
    jam_selesai: string
  }): Promise<ConflictCheck> {
    return api
      .get<unknown>(`/api/v1/calendar/conflicts${qs(params)}`)
      .then(asOne<ConflictCheck>)
  },

  /** A03 — PATCH /jadwal-kuliah/{id} (K-02: dosen boleh untuk yang ia ampu). */
  updateJadwal(id: string, body: UpdateJadwalBody): Promise<JadwalKuliah> {
    return api
      .patch<unknown>(`/api/v1/jadwal-kuliah/${encodeURIComponent(id)}`, body)
      .then(asOne<JadwalKuliah>)
  },

  /** Lookup kelas untuk picker — GET /api/v1/academic/kelas (semua peran
   *  login; walkthrough 28 Nov 2026 D3: filter free-text "TI-3A" ditolak
   *  backend karena bukan UUID). per_page=100: jumlah kelas kampus kecil. */
  listKelas(): Promise<KelasLookup[]> {
    return api.get<unknown>('/api/v1/academic/kelas?per_page=100').then(asList<KelasLookup>)
  },

  /** Lookup ruangan untuk picker — GET /api/v1/fasilitas?per_page=100 (B01).
   *  Dipakai "Ubah jadwal": sebelumnya textbox terisi UUID mentah
   *  (walkthrough 28 Nov 2026 D4/D6). */
  listRuangan(): Promise<RuanganLookup[]> {
    return api.get<unknown>('/api/v1/fasilitas?per_page=100').then(asList<RuanganLookup>)
  },
}
