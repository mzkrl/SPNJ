// SuperPNJ — components/qr/qrPayload.test.ts — bun test (bukan Jest/Vitest).
// Menguji: URL pendek QR, parse hasil scan, body check-in, path endpoint,
// pemetaan error DUPLICATE 409.
import { describe, expect, test } from 'bun:test'
import { ApiError } from '@/api/client'
import {
  buildAttendUrl,
  buildCheckinBody,
  checkinPath,
  mapCheckinError,
  parseAttendQuery,
  parseScannedText,
} from './qrPayload'

describe('buildAttendUrl', () => {
  test('payload URL pendek /attend?c= — tanpa JWT', () => {
    const url = buildAttendUrl('https://app.example.test', 'K7M4P9')
    expect(url).toBe('https://app.example.test/attend?c=K7M4P9')
    expect(url.length).toBeLessThan(60)
    expect(url).not.toContain('eyJ') // bukan JWT
  })
  test('origin dengan trailing slash dirapikan', () => {
    expect(buildAttendUrl('https://app.example.test/', 'K7M4P9')).toBe(
      'https://app.example.test/attend?c=K7M4P9',
    )
  })
})

describe('parseScannedText', () => {
  test('URL /attend?c= diambil kodenya', () => {
    expect(parseScannedText('https://app.example.test/attend?c=k7m4p9')).toBe('K7M4P9')
  })
  test('kode mentah 6 karakter diterima', () => {
    expect(parseScannedText('K7M4P9')).toBe('K7M4P9')
  })
  test('QR lain / kode ambigu / kosong ditolak (null, tanpa throw)', () => {
    expect(parseScannedText('https://example.test/lain')).toBeNull()
    expect(parseScannedText('https://app.example.test/attend?c=K0M4P9')).toBeNull()
    expect(parseScannedText('')).toBeNull()
    expect(parseScannedText('bukan kode')).toBeNull()
  })
})

describe('parseAttendQuery', () => {
  test('?c= valid diambil, ?c= ambigu ditolak', () => {
    expect(parseAttendQuery('?c=K7M4P9')).toBe('K7M4P9')
    expect(parseAttendQuery('?c=K0M4P9')).toBeNull()
    expect(parseAttendQuery('')).toBeNull()
  })
})

describe('buildCheckinBody', () => {
  test('QR -> {token_qr}, manual -> {kode_manual} (satu field saja)', () => {
    expect(buildCheckinBody('K7M4P9', 'qr')).toEqual({ token_qr: 'K7M4P9' })
    expect(buildCheckinBody('k7m4p9', 'manual')).toEqual({ kode_manual: 'K7M4P9' })
  })
})

describe('checkinPath', () => {
  test('tanpa event id -> /attendance/checkin; dengan id -> E09', () => {
    expect(checkinPath(null)).toBe('/api/v1/attendance/checkin')
    expect(checkinPath('evt_123')).toBe('/api/v1/events/evt_123/presensi')
  })
})

describe('mapCheckinError', () => {
  test('409 DUPLICATE -> kind duplicate + pesan scan kedua', () => {
    const mapped = mapCheckinError(new ApiError(409, 'DUPLICATE', 'req_1', 'Registrasi ini sudah tercatat hadir.'))
    expect(mapped.kind).toBe('duplicate')
    expect(mapped.message).toContain('sudah tercatat')
    expect(mapped.requestId).toBe('req_1')
  })
  test('401 -> unauthorized, 422 -> invalid_or_expired', () => {
    expect(mapCheckinError(new ApiError(401, 'UNAUTHORIZED', 'req_2', 'x')).kind).toBe('unauthorized')
    expect(mapCheckinError(new ApiError(422, 'INVALID', 'req_3', 'x')).kind).toBe('invalid_or_expired')
  })
  test('error non-API tidak melempar', () => {
    expect(mapCheckinError(new Error('boom')).kind).toBe('generic')
    expect(mapCheckinError(null).kind).toBe('generic')
  })
})
