// Modul I — E-Learning: lapisan API (pola api/client.ts — amplop { data } /
// { data, meta }, cookie __Host-sid via credentials:'include').

import { api } from '@/api/client'
import type {
  HasilKuis,
  KuisDetail,
  KuisRingkas,
  Kursus,
  KursusDetail,
  KursusStatus,
  Lab,
  MateriKursus,
  OpsiKunci,
  PengumpulanLab,
} from './types'

export interface ListResult<T> {
  items: T[]
  total: number
}

function query(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') qs.set(k, String(v))
  }
  const s = qs.toString()
  return s ? `?${s}` : ''
}

export async function listKursus(params: {
  status?: KursusStatus
  page?: number
  per_page?: number
}): Promise<ListResult<Kursus>> {
  const { items, meta } = await api.getList<Kursus>(`/api/v1/elearning/kursus${query(params)}`)
  return { items, total: meta?.total ?? items.length }
}

export function getKursusDetail(id: string): Promise<KursusDetail> {
  return api.getData<KursusDetail>(`/api/v1/elearning/kursus/${encodeURIComponent(id)}`)
}

export async function createKursus(data: {
  mata_kuliah_id: string
  judul: string
  deskripsi?: string
  dosen_id?: string
  status?: KursusStatus
}): Promise<Kursus> {
  const body = await api.post<{ data: Kursus }>('/api/v1/elearning/kursus', data)
  return body.data
}

export async function listMateri(kursusId: string): Promise<MateriKursus[]> {
  const { items } = await api.getList<MateriKursus>(
    `/api/v1/elearning/kursus/${encodeURIComponent(kursusId)}/materi?per_page=100`,
  )
  return items
}

export async function createMateri(
  kursusId: string,
  data: { judul: string; tipe: string; isi: string; urutan?: number },
): Promise<MateriKursus> {
  const body = await api.post<{ data: MateriKursus }>(
    `/api/v1/elearning/kursus/${encodeURIComponent(kursusId)}/materi`,
    data,
  )
  return body.data
}

export async function listKuis(kursusId: string): Promise<KuisRingkas[]> {
  const { items } = await api.getList<KuisRingkas>(
    `/api/v1/elearning/kursus/${encodeURIComponent(kursusId)}/kuis?per_page=100`,
  )
  return items
}

export interface SoalInput {
  pertanyaan: string
  opsi_a: string
  opsi_b: string
  opsi_c: string
  opsi_d: string
  kunci: OpsiKunci
  bobot?: number
}

export async function createKuis(
  kursusId: string,
  data: {
    judul: string
    deskripsi?: string
    durasi_menit?: number
    dibuka_at?: string
    ditutup_at?: string
    status?: string
    soal: SoalInput[]
  },
): Promise<KuisDetail> {
  const body = await api.post<{ data: KuisDetail }>(
    `/api/v1/elearning/kursus/${encodeURIComponent(kursusId)}/kuis`,
    data,
  )
  return body.data
}

export function getKuis(id: string): Promise<KuisDetail> {
  return api.getData<KuisDetail>(`/api/v1/elearning/kuis/${encodeURIComponent(id)}`)
}

export async function jawabKuis(
  id: string,
  jawaban: Record<string, OpsiKunci>,
): Promise<import('./types').PercobaanHasil> {
  const body = await api.post<{ data: import('./types').PercobaanHasil }>(
    `/api/v1/elearning/kuis/${encodeURIComponent(id)}/jawab`,
    { jawaban },
  )
  return body.data
}

export function getHasilKuis(id: string): Promise<HasilKuis> {
  return api.getData<HasilKuis>(`/api/v1/elearning/kuis/${encodeURIComponent(id)}/hasil`)
}

export async function listLab(kursusId: string): Promise<Lab[]> {
  const { items } = await api.getList<Lab>(
    `/api/v1/elearning/kursus/${encodeURIComponent(kursusId)}/lab?per_page=100`,
  )
  return items
}

export function getLab(id: string): Promise<Lab> {
  return api.getData<Lab>(`/api/v1/elearning/lab/${encodeURIComponent(id)}`)
}

export async function createLab(
  kursusId: string,
  data: { judul: string; deskripsi?: string; bahasa: string; deadline?: string },
): Promise<Lab> {
  const body = await api.post<{ data: Lab }>(
    `/api/v1/elearning/kursus/${encodeURIComponent(kursusId)}/lab`,
    data,
  )
  return body.data
}

export async function kumpulkanLab(
  labId: string,
  data: { kode: string; bahasa: string },
): Promise<PengumpulanLab> {
  const body = await api.post<{ data: PengumpulanLab }>(
    `/api/v1/elearning/lab/${encodeURIComponent(labId)}/kumpulkan`,
    data,
  )
  return body.data
}

export async function listPengumpulan(labId: string): Promise<PengumpulanLab[]> {
  const { items } = await api.getList<PengumpulanLab>(
    `/api/v1/elearning/lab/${encodeURIComponent(labId)}/pengumpulan?per_page=100`,
  )
  return items
}

export async function nilaiPengumpulan(
  id: string,
  data: { nilai: number; komentar_dosen?: string },
): Promise<PengumpulanLab> {
  const body = await api.patch<{ data: PengumpulanLab }>(
    `/api/v1/elearning/pengumpulan/${encodeURIComponent(id)}/nilai`,
    data,
  )
  return body.data
}
