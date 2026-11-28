// SuperPNJ — routes/event/api.test.ts — test unit kegagalan jaringan
// Modul E (bun test). fetch di-mock per test; tidak ada request HTTP sungguhan.
// Yang diuji: fetch melempar TypeError ("Failed to fetch") di request(),
// requestPublic(), dan unduh sertifikat (E13) → ApiError UPSTREAM_UNAVAILABLE
// berbahasa Indonesia (pola api/client.ts), bukan pesan mentah browser.
import { afterEach, describe, expect, test } from 'bun:test'
import { ApiError } from '@/api/client'
import { eventApi, normalizeRegistrasiSaya } from './api'
import type { EventItem, RegistrasiEvent, Sertifikat } from './types'

const originalFetch = globalThis.fetch
const NETWORK_MESSAGE = 'Tidak bisa terhubung. Periksa koneksi internet Anda lalu coba lagi.'

afterEach(() => {
  globalThis.fetch = originalFetch
})

function mockFetchThrows(message: string): void {
  globalThis.fetch = (async () => {
    throw new TypeError(message)
  }) as unknown as typeof fetch
}

describe('event api — gagal jaringan', () => {
  test('list: TypeError "Failed to fetch" → ApiError Indonesia', async () => {
    mockFetchThrows('Failed to fetch')
    try {
      await eventApi.list()
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError)
      const err = e as ApiError
      expect(err.status).toBe(0)
      expect(err.code).toBe('UPSTREAM_UNAVAILABLE')
      expect(err.message).toBe(NETWORK_MESSAGE)
    }
  })

  test('verifyCertificate (jalur publik): TypeError → ApiError Indonesia', async () => {
    mockFetchThrows('NetworkError when attempting to fetch resource.')
    try {
      await eventApi.verifyCertificate('SUPERPNJ-AAAA-BBBB')
      expect.unreachable()
    } catch (e) {
      expect((e as ApiError).code).toBe('UPSTREAM_UNAVAILABLE')
      expect((e as ApiError).message).toBe(NETWORK_MESSAGE)
    }
  })

  test('downloadCertificate (E13): TypeError → ApiError Indonesia', async () => {
    mockFetchThrows('Failed to fetch')
    const cert = { id: 'c1', kode_verifikasi: 'SUPERPNJ-AAAA-BBBB', file_url: '' } as unknown as Sertifikat
    try {
      await eventApi.downloadCertificate(cert)
      expect.unreachable()
    } catch (e) {
      expect((e as ApiError).code).toBe('UPSTREAM_UNAVAILABLE')
      expect((e as ApiError).message).toBe(NETWORK_MESSAGE)
    }
  })
})

describe('normalizeRegistrasiSaya — registrasi_saya string backend E03 (walkthrough 28 Nov D7)', () => {
  const base = { id: 'ev1', judul: 'Workshop', tanggal: '2026-11-28', jam_mulai: '16:00', jam_selesai: '18:00', kuota: 10, terdaftar: 1, hadir: 0, waiting_list: 0, status: 'publikasi' } as unknown as EventItem

  test('string "terdaftar" -> objek { status: "terdaftar", registered_at: "" }', () => {
    const mine = normalizeRegistrasiSaya({ ...base, registrasi_saya: 'terdaftar' as unknown as never })
    expect(mine).toEqual({ id: '', event_id: 'ev1', mahasiswa_id: '', status: 'terdaftar', registered_at: '' })
  })
  test('string tak dikenal -> null (bukan objek rusak)', () => {
    expect(normalizeRegistrasiSaya({ ...base, registrasi_saya: 'aneh' as unknown as never })).toBeNull()
  })
  test('objek diteruskan apa adanya; null tetap null', () => {
    const obj = { id: 'r1', event_id: 'ev1', mahasiswa_id: 'm1', status: 'hadir', registered_at: '2026-11-26T14:00:00Z' } as unknown as EventItem['registrasi_saya']
    expect(normalizeRegistrasiSaya({ ...base, registrasi_saya: obj })).toEqual(obj as RegistrasiEvent | null)
    expect(normalizeRegistrasiSaya({ ...base, registrasi_saya: null })).toBeNull()
  })
})

describe('eventApi.get/list — attachMyRegistration menormalisasi string', () => {
  function mockFetchJson(body: unknown): void {
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => body,
    })) as unknown as typeof fetch
  }

  test('get: registrasi_saya "waiting_list" -> objek, bukan string mentah', async () => {
    mockFetchJson({
      data: { id: 'ev1', judul: 'Workshop', tanggal: '2026-11-28', jam_mulai: '16:00', jam_selesai: '18:00', kuota: 10, terdaftar: 1, hadir: 0, waiting_list: 1, status: 'publikasi', registrasi_saya: 'waiting_list' },
    })
    const ev = await eventApi.get('ev1')
    expect(ev.registrasi_saya).toEqual({ id: '', event_id: 'ev1', mahasiswa_id: '', status: 'waiting_list', registered_at: '' })
  })

  test('list: tiap item ikut dinormalisasi (EventCard membaca .status)', async () => {
    mockFetchJson({
      data: [
        { id: 'ev1', judul: 'Workshop', tanggal: '2026-11-28', jam_mulai: '16:00', jam_selesai: '18:00', kuota: 10, terdaftar: 1, hadir: 0, waiting_list: 0, status: 'publikasi', registrasi_saya: 'terdaftar' },
        { id: 'ev2', judul: 'Seminar', tanggal: '2026-11-29', jam_mulai: '09:00', jam_selesai: '12:00', kuota: 10, terdaftar: 0, hadir: 0, waiting_list: 0, status: 'publikasi', registrasi_saya: null },
      ],
    })
    const list = await eventApi.list({})
    expect(list[0].registrasi_saya?.status).toBe('terdaftar')
    expect(list[1].registrasi_saya).toBeNull()
  })
})
