// Halaman Admin — test unit fungsi murni (bun test).
import { describe, expect, test } from 'bun:test'
import { formatUptime } from './api'

describe('formatUptime', () => {
  test('detik -> "45 dtk"', () => {
    expect(formatUptime(45)).toBe('45 dtk')
  })
  test('menit + detik', () => {
    expect(formatUptime(125)).toBe('2 mnt 5 dtk')
  })
  test('jam + menit', () => {
    expect(formatUptime(7500)).toBe('2 jam 5 mnt')
  })
  test('hari + jam', () => {
    expect(formatUptime(3 * 86400 + 2 * 3600)).toBe('3 hari 2 jam')
  })
  test('tak valid -> "—"', () => {
    expect(formatUptime(Number.NaN)).toBe('—')
    expect(formatUptime(-5)).toBe('—')
  })
})
