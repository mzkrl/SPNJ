// SuperPNJ — routes/Notifications.test.ts — test fungsi murni halaman notifikasi.
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha. Render komponen dicatat
// sebagai verifikasi e2e (03-modules, route /notifikasi).
import { describe, expect, test } from 'bun:test'
import { buildNotificationsQuery, formatWaktuNotifikasi } from './Notifications'

describe('buildNotificationsQuery — query C09', () => {
  test('semua: tanpa sudah_dibaca, page + per_page 20', () => {
    expect(buildNotificationsQuery('semua', 1)).toBe('/api/v1/notifications?page=1&per_page=20')
  })

  test('belum: sudah_dibaca=false; sudah: sudah_dibaca=true; page diteruskan', () => {
    expect(buildNotificationsQuery('belum', 2)).toBe('/api/v1/notifications?page=2&per_page=20&sudah_dibaca=false')
    expect(buildNotificationsQuery('sudah', 3)).toBe('/api/v1/notifications?page=3&per_page=20&sudah_dibaca=true')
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
