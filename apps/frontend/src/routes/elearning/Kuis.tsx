// Modul I — E-Learning: kerjakan kuis + lihat hasil.
// Mahasiswa: pilih jawaban per soal, kirim sekali (satu percobaan per
// mahasiswa), lalu melihat nilai + benar/salah per soal. Kunci soal tidak
// pernah dikirim ke mahasiswa — server yang menilai.
// Dosen/admin: melihat rekap semua peserta + rata-rata, dan soal beserta
// kunci.

import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/api/client'
import { elearningKursus } from '@/lib/routes'
import { useAuth } from '@/lib/auth'
import { getHasilKuis, getKuis, jawabKuis } from './api'
import type { HasilKuis, KuisDetail, OpsiKunci } from './types'
import { OPSI_LABEL, STATUS_KUIS_LABEL } from './types'

function errMessage(e: unknown): string {
  // Hanya pesan ApiError (Bahasa Indonesia dari server) yang tampil;
  // error lain (mis. TypeError/fetch) diganti pesan generik.
  return e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.'
}

function opsiText(soal: KuisDetail['soal'][number], opsi: OpsiKunci): string {
  switch (opsi) {
    case 'A':
      return soal.opsi_a
    case 'B':
      return soal.opsi_b
    case 'C':
      return soal.opsi_c
    case 'D':
      return soal.opsi_d
  }
}

export default function Kuis() {
  const { id } = useParams<{ id: string }>()
  const { me } = useAuth()
  const [kuis, setKuis] = useState<KuisDetail | null>(null)
  const [hasil, setHasil] = useState<HasilKuis | null>(null)
  const [jawaban, setJawaban] = useState<Record<string, OpsiKunci>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [pesan, setPesan] = useState('')
  const [sibuk, setSibuk] = useState(false)

  const isDosen = me?.role_aktif === 'dosen' || me?.role_aktif === 'admin_jurusan' || me?.role_aktif === 'super_admin'

  const load = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError('')
    try {
      const [detail, h] = await Promise.all([getKuis(id), getHasilKuis(id)])
      setKuis(detail)
      setHasil(h)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  async function kirimJawaban() {
    if (!id || !kuis) return
    setPesan('')
    const kosong = kuis.soal.filter((s) => !jawaban[s.id])
    if (kosong.length > 0) {
      setPesan(`Masih ada ${kosong.length} soal yang belum dijawab.`)
      return
    }
    setSibuk(true)
    try {
      await jawabKuis(id, jawaban)
      await load()
    } catch (e) {
      setPesan(errMessage(e))
    } finally {
      setSibuk(false)
    }
  }

  if (!id) return <p className="p-6 text-gray-600">Kuis tidak ditemukan.</p>
  if (loading) return <p className="p-6">Memuat kuis…</p>
  if (error) return <p className="p-6 text-red-700">{error}</p>
  if (!kuis) return <p className="p-6 text-gray-600">Kuis tidak ditemukan.</p>

  const sudahMenjawab = hasil?.mode === 'saya' && hasil.percobaan !== null
  const rekap = hasil?.mode === 'rekap' ? hasil.rekap : null

  return (
    <div className="p-6">
      <Link to={elearningKursus(kuis.kursus_id)} className="text-sm text-blue-700 underline">
        ← Kembali ke kursus
      </Link>
      <h1 className="mt-2 text-2xl font-bold text-gray-900">{kuis.judul}</h1>
      <p className="mt-1 text-sm text-gray-600">
        {kuis.kursus_judul} · {STATUS_KUIS_LABEL[kuis.status] ?? 'Status tidak diketahui'}
        {kuis.durasi_menit ? ` · ${kuis.durasi_menit} menit` : ''}
        {kuis.ditutup_at ? ` · Ditutup: ${Number.isNaN(new Date(kuis.ditutup_at).getTime()) ? 'Tanggal tidak valid' : new Date(kuis.ditutup_at).toLocaleString('id-ID')}` : ''}
      </p>
      {kuis.deskripsi ? <p className="mt-2 text-gray-700">{kuis.deskripsi}</p> : null}

      {isDosen && rekap ? (
        <section className="mt-6 rounded-lg border border-gray-200 bg-white p-4">
          <h2 className="text-lg font-semibold text-gray-900">Rekap hasil</h2>
          <p className="mt-1 text-sm text-gray-700">
            Peserta: {rekap.jumlah_peserta} · Rata-rata:{' '}
            {rekap.rata_rata === null ? '—' : rekap.rata_rata}
          </p>
          {rekap.peserta.length === 0 ? (
            <p className="mt-2 text-sm text-gray-600">Belum ada peserta yang menjawab.</p>
          ) : (
            <table className="mt-3 w-full text-left text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-gray-600">
                  <th className="py-2 pr-2 font-medium">Mahasiswa</th>
                  <th className="py-2 pr-2 font-medium">Nilai</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {rekap.peserta.map((p) => (
                  <tr key={p.mahasiswa_id} className="border-b border-gray-100">
                    <td className="py-2 pr-2">{p.mahasiswa_nama}</td>
                    <td className="py-2 pr-2">{p.nilai === null ? '—' : p.nilai}</td>
                    <td className="py-2">{p.status === 'selesai' ? 'Selesai' : 'Berlangsung'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ) : null}

      {sudahMenjawab && hasil?.percobaan ? (
        <section className="mt-6 rounded-lg border border-gray-200 bg-white p-4">
          <h2 className="text-lg font-semibold text-gray-900">
            Nilai kamu: {hasil.percobaan.nilai === null ? '—' : hasil.percobaan.nilai}
          </h2>
          <ul className="mt-3 space-y-3">
            {hasil.percobaan.rincian.map((r, i) => (
              <li key={r.soal_id} className="rounded-md border border-gray-200 p-3">
                <p className="font-medium text-gray-900">
                  {i + 1}. {r.pertanyaan}
                </p>
                <p className="mt-1 text-sm">
                  Jawaban kamu: <strong>{r.jawaban ?? '—'}</strong>{' '}
                  {r.benar ? (
                    <span className="text-green-700">✓ Benar</span>
                  ) : (
                    <span className="text-red-700">✗ Salah (kunci: {r.kunci})</span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!isDosen && !sudahMenjawab ? (
        <section className="mt-6 space-y-4">
          {kuis.status !== 'dibuka' ? (
            <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
              Kuis ini {kuis.status === 'draft' ? 'masih draf' : 'sudah ditutup'}, jadi belum bisa dijawab.
            </p>
          ) : null}
          {kuis.soal.map((s, i) => (
            <div key={s.id} className="rounded-lg border border-gray-200 bg-white p-4">
              <p className="font-medium text-gray-900">
                {i + 1}. {s.pertanyaan}
              </p>
              <div className="mt-2 space-y-1">
                {OPSI_LABEL.map((o) => (
                  <label key={o} className="flex cursor-pointer items-center gap-2 text-sm text-gray-800">
                    <input
                      type="radio"
                      name={`soal-${s.id}`}
                      value={o}
                      checked={jawaban[s.id] === o}
                      disabled={kuis.status !== 'dibuka'}
                      onChange={() => setJawaban((j) => ({ ...j, [s.id]: o }))}
                    />
                    <span className="font-medium">{o}.</span> {opsiText(s, o)}
                  </label>
                ))}
              </div>
            </div>
          ))}
          {pesan ? <p className="text-sm text-red-700">{pesan}</p> : null}
          <Button onClick={kirimJawaban} disabled={sibuk || kuis.status !== 'dibuka'}>
            {sibuk ? 'Mengirim…' : 'Kirim jawaban'}
          </Button>
          <p className="text-xs text-gray-500">
            Satu percobaan per mahasiswa. Nilai dihitung otomatis dari bobot soal yang dijawab benar.
          </p>
        </section>
      ) : null}

      {isDosen ? (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-gray-900">Soal (dengan kunci)</h2>
          <ul className="mt-3 space-y-3">
            {kuis.soal.map((s, i) => (
              <li key={s.id} className="rounded-lg border border-gray-200 bg-white p-4">
                <p className="font-medium text-gray-900">
                  {i + 1}. {s.pertanyaan} <span className="text-sm text-gray-500">(bobot {s.bobot})</span>
                </p>
                <ul className="mt-2 space-y-1 text-sm text-gray-800">
                  {OPSI_LABEL.map((o) => (
                    <li key={o} className={s.kunci === o ? 'font-semibold text-green-700' : ''}>
                      {o}. {opsiText(s, o)}
                      {s.kunci === o ? ' ✓ kunci' : ''}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
