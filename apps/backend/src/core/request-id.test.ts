// SuperPNJ — src/core/request-id.test.ts — correlation-id (§2.3).
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha.
import { describe, expect, test } from 'bun:test'
import {
  generateRequestId,
  isValidRequestId,
  requestIdMinioMetadata,
  requestIdSqlComment,
  resolveRequestId,
  sanitizeRequestId,
} from './request-id'

describe('request-id', () => {
  test('generateRequestId -> req_ + 12 hex, unik tiap panggil', () => {
    const a = generateRequestId()
    const b = generateRequestId()
    expect(a).toMatch(/^req_[0-9a-f]{12}$/)
    expect(a).not.toBe(b)
  })

  test('header X-Request-Id yang valid DIPAKAI (bukan dibuat baru)', () => {
    const req = new Request('http://localhost/api/v1/health', {
      headers: { 'x-request-id': 'req_9f3c2a1b4d5e' },
    })
    expect(resolveRequestId(req)).toBe('req_9f3c2a1b4d5e')
  })

  test('tanpa header -> dibuat baru dengan prefix req_', () => {
    const req = new Request('http://localhost/api/v1/health')
    expect(resolveRequestId(req)).toMatch(/^req_[0-9a-f]{12}$/)
  })

  test('header tidak valid (karakter aneh / terlalu panjang) -> dibuat baru', () => {
    const bad = new Request('http://localhost/x', {
      headers: { 'x-request-id': 'req_"; DROP TABLE users; --' },
    })
    expect(resolveRequestId(bad)).toMatch(/^req_[0-9a-f]{12}$/)
    expect(isValidRequestId('req_"; DROP TABLE users; --')).toBe(false)
    expect(isValidRequestId('req_abc123')).toBe(true)
    expect(isValidRequestId('')).toBe(false)
  })

  test('sanitizeRequestId membuang karakter berbahaya, menjaga bentuk req_', () => {
    expect(sanitizeRequestId('req_abc-123_X')).toBe('req_abc-123_X')
    expect(sanitizeRequestId('abc 123!')).toBe('req_abc123')
    expect(sanitizeRequestId('!!!')).toBeNull()
    expect(sanitizeRequestId(undefined)).toBeNull()
  })

  test('komentar SQL memakai ID yang sudah disanitasi', () => {
    expect(requestIdSqlComment('req_9f3c2a')).toBe('/* req_9f3c2a */')
    expect(requestIdSqlComment('req_"; DROP')).toBe('/* req_DROP */')
  })

  test('metadata MinIO hanya berisi ID', () => {
    expect(requestIdMinioMetadata('req_9f3c2a')).toEqual({ 'x-request-id': 'req_9f3c2a' })
  })
})
