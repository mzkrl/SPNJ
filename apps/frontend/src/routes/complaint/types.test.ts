// SuperPNJ — routes/complaint/types.test.ts — test unit mesin transisi status (bun test).
// Aturan panduan §3.5: status maju saja; `selesai`/`ditolak` terminal.
import { describe, expect, test } from 'bun:test'
import { LAPORAN_STATUS, NEXT_STATUS } from './types'

describe('NEXT_STATUS (C104 — maju saja)', () => {
  test('setiap status awal hanya punya target maju', () => {
    expect(NEXT_STATUS['diajukan']).toEqual(['diverifikasi', 'ditolak'])
    expect(NEXT_STATUS['diverifikasi']).toEqual(['ditindaklanjuti', 'ditolak'])
    expect(NEXT_STATUS['ditindaklanjuti']).toEqual(['selesai'])
  })
  test('selesai dan ditolak terminal — tidak ada target', () => {
    expect(NEXT_STATUS['selesai']).toEqual([])
    expect(NEXT_STATUS['ditolak']).toEqual([])
  })
  test('tidak ada transisi mundur di mana pun', () => {
    const order = ['diajukan', 'diverifikasi', 'ditindaklanjuti', 'selesai']
    for (const [from, targets] of Object.entries(NEXT_STATUS)) {
      for (const to of targets) {
        if (to === 'ditolak') continue
        expect(order.indexOf(to as never)).toBeGreaterThan(order.indexOf(from as never))
      }
    }
  })
  test('enum status persis 5 nilai DB/OpenAPI (bukan enum shared yang basi)', () => {
    expect([...LAPORAN_STATUS]).toEqual(['diajukan', 'diverifikasi', 'ditindaklanjuti', 'selesai', 'ditolak'])
  })
})
