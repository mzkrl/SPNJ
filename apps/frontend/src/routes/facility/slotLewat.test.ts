// SuperPNJ — routes/facility/slotLewat.test.ts — regresi defect walkthrough
// organik 28 Nov 2026 #20/D3: slot yang sudah lewat (WIB) tidak boleh
// ditawarkan sebagai "Kosong — ketuk untuk mengajukan".
// isSlotLewat() diekspor dari Detail.tsx; `sekarang` diinjeksikan supaya tes
// tidak bergantung pada tanggal sistem.
import { describe, expect, test } from 'bun:test'
import { isSlotLewat, jamWibSekarang, tanggalWib } from './Detail'

// Sabtu 28 Nov 2026 19:05 WIB — persis jam walkthrough mahasiswa D3.
const SABTU_1905 = new Date('2026-11-28T19:05:00+07:00')

describe('isSlotLewat — slot lewat (WIB)', () => {
  test('jam WIB dari tanggal berzona benar', () => {
    expect(tanggalWib(SABTU_1905)).toBe('2026-11-28')
    expect(jamWibSekarang(SABTU_1905)).toBe('19:05')
  })

  test('slot pagi hari ini (07.00–08.00) pukul 19.05 sudah lewat', () => {
    expect(isSlotLewat('2026-11-28', '08:00', SABTU_1905)).toBe(true)
  })

  test('slot malam hari ini (20.00–21.00) pukul 19.05 belum lewat', () => {
    expect(isSlotLewat('2026-11-28', '21:00', SABTU_1905)).toBe(false)
  })

  test('slot yang jam selesainya == jam sekarang dianggap lewat', () => {
    expect(isSlotLewat('2026-11-28', '19:05', SABTU_1905)).toBe(true)
  })

  test('tanggal kemarin: semua slot lewat; tanggal besok: tidak ada yang lewat', () => {
    expect(isSlotLewat('2026-11-27', '21:00', SABTU_1905)).toBe(true)
    expect(isSlotLewat('2026-11-29', '08:00', SABTU_1905)).toBe(false)
  })

  test('tengah malam WIB: 00.30 tanggal baru, slot 23.00 kemarin lewat', () => {
    const tengahMalam = new Date('2026-11-29T00:30:00+07:00')
    expect(tanggalWib(tengahMalam)).toBe('2026-11-29')
    expect(isSlotLewat('2026-11-28', '23:00', tengahMalam)).toBe(true)
    expect(isSlotLewat('2026-11-29', '08:00', tengahMalam)).toBe(false)
  })
})
