// SuperPNJ — routes/Notifications.test.ts — test fungsi murni halaman notifikasi.
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha. Render komponen dicatat
// sebagai verifikasi e2e (03-modules, route /notifikasi).
import { describe, expect, test } from 'bun:test'
import {
  buildNotificationsQuery,
  fetchNotifikasiRingkasan,
  fetchUnreadCount,
  formatWaktuNotifikasi,
} from './Notifications'

describe('buildNotificationsQuery — query C09', () => {
  test('semua: tanpa sudah_dibaca, page + per_page 20', () => {
    expect(buildNotificationsQuery('semua', 1)).toBe('/api/v1/notifications?page=1&per_page=20')
  })

  test('belum: sudah_dibaca=false; sudah: sudah_dibaca=true; page diteruskan', () => {
    expect(buildNotificationsQuery('belum', 2)).toBe('/api/v1/notifications?page=2&per_page=20&sudah_dibaca=false')
    expect(buildNotificationsQuery('sudah', 3)).toBe('/api/v1/notifications?page=3&per_page=20&sudah_dibaca=true')
  })

  test('per_page bisa di-override — popover memakai 5 terbaru', () => {
    expect(buildNotificationsQuery('semua', 1, 5)).toBe('/api/v1/notifications?page=1&per_page=5')
  })
})

describe('formatWaktuNotifikasi — WIB', () => {
  test('ISO valid diformat (WIB), kosong/invalid jadi string kosong', () => {
    const out = formatWaktuNotifikasi('2026-11-26T06:00:00.000Z')
    expect(out).toContain('26 Nov 2026')
    expect(out).toContain('13.00') // 06:00 UTC = 13:00 WIB
    expect(formatWaktuNotifikasi(null)).toBe('')
    expect(formatWaktuNotifikasi(undefined)).toBe('')
    expect(formatWaktuNotifikasi('bukan-tanggal')).toBe('')
  })
})

// --- Stub fetch global (api/client memakai fetch global) --------------------
// Dipasang per-tes lalu dipulihkan; mengembalikan JSON amplop { data, meta }.

type RouteStub = [(u: string) => boolean, unknown]

function pasangFetchStub(routes: RouteStub[]) {
  const calls: string[] = []
  const asli = globalThis.fetch
  globalThis.fetch = (async (input: string | URL) => {
    const u = String(input)
    calls.push(u)
    for (const [cocok, body] of routes) {
      if (cocok(u)) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          text: async () => JSON.stringify(body),
        }
      }
    }
    throw new Error(`fetch tak terduga: ${u}`)
  }) as unknown as typeof fetch
  return { calls, pulihkan: () => { globalThis.fetch = asli } }
}

describe('fetchUnreadCount + fetchNotifikasiRingkasan — SATU SUMBER dengan /notifikasi', () => {
  // Regresi walkthrough 28 Nov 2026 putaran 2 item 8: popover lonceng TIDAK
  // menampilkan jumlah/list sama sekali (statis), dan hitungan dashboard
  // sempat berbeda dengan /notifikasi. Ringkasan popover HARUS memanggil
  // endpoint/query yang sama dengan halaman ini (C09 + unread-count).
  const ITEM = [
    { id: 'n1', judul: 'Jadwal berubah', isi: 'Pemrograman Web pindah.', tipe: 'jadwal', sudah_dibaca: false, created_at: '2026-11-28T12:00:00.000Z' },
    { id: 'n2', judul: 'Pengumuman', isi: 'UTS minggu depan.', tipe: 'pengumuman', sudah_dibaca: true, created_at: '2026-11-27T12:00:00.000Z' },
  ]

  test('fetchUnreadCount memanggil GET /api/v1/notifications/unread-count', async () => {
    const stub = pasangFetchStub([
      [(u) => u.endsWith('/api/v1/notifications/unread-count'), { data: { unread_count: 2 } }],
    ])
    try {
      expect(await fetchUnreadCount()).toBe(2)
      expect(stub.calls.some((u) => u.endsWith('/api/v1/notifications/unread-count'))).toBe(true)
    } finally {
      stub.pulihkan()
    }
  })

  test('fetchUnreadCount: unread_count hilang -> 0 (bukan crash)', async () => {
    const stub = pasangFetchStub([
      [(u) => u.endsWith('/api/v1/notifications/unread-count'), { data: {} }],
    ])
    try {
      expect(await fetchUnreadCount()).toBe(0)
    } finally {
      stub.pulihkan()
    }
  })

  test('fetchNotifikasiRingkasan memanggil C09 (5 terbaru) + unread-count, mengembalikan keduanya', async () => {
    const stub = pasangFetchStub([
      [(u) => u.endsWith('/api/v1/notifications?page=1&per_page=5'), { data: ITEM, meta: { page: 1, per_page: 5, total: 2, total_pages: 1 } }],
      [(u) => u.endsWith('/api/v1/notifications/unread-count'), { data: { unread_count: 1 } }],
    ])
    try {
      const r = await fetchNotifikasiRingkasan()
      expect(r.items.map((n) => n.id)).toEqual(['n1', 'n2'])
      expect(r.unread).toBe(1)
      expect(stub.calls.filter((u) => u.includes('/api/v1/notifications'))).toHaveLength(2)
    } finally {
      stub.pulihkan()
    }
  })
})
