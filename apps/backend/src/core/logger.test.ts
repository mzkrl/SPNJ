// SuperPNJ — src/core/logger.test.ts — format log JSON + level + scrub (§2.1).
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha.
import { describe, expect, test } from 'bun:test'
import {
  Logger,
  formatLogLine,
  moduleForRoute,
  parseClientErrorPayload,
  resolveLogLevel,
  scrubString,
  templatePath,
  truncateStack,
} from './logger'

describe('formatLogLine — satu baris JSON valid, field wajib ada', () => {
  test('baris error berisi semua field wajib §2.1.2', () => {
    const line = formatLogLine('error', 'Gagal menyimpan peminjaman', {
      request_id: 'req_9f3c2a',
      method: 'POST',
      route: '/api/v1/peminjaman/{id}/keputusan',
      status: 500,
      duration_ms: 184,
      user_id: 'usr_7d1e2f3a',
      role_aktif: 'mahasiswa',
      module: 'facility',
      error_code: 'INTERNAL_ERROR',
      error_name: 'PgConnectionError',
      stack: 'Error: x\n    at a\n    at b',
    })
    expect(line).not.toContain('\n')
    const parsed = JSON.parse(line) as Record<string, unknown>
    expect(parsed.ts).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    expect(parsed.level).toBe('error')
    expect(parsed.msg).toBe('Gagal menyimpan peminjaman')
    expect(parsed.request_id).toBe('req_9f3c2a')
    expect(parsed.method).toBe('POST')
    expect(parsed.route).toBe('/api/v1/peminjaman/{id}/keputusan')
    expect(parsed.status).toBe(500)
    expect(parsed.duration_ms).toBe(184)
    expect(parsed.user_id).toBe('usr_7d1e2f3a')
    expect(parsed.role_aktif).toBe('mahasiswa')
    expect(parsed.module).toBe('facility')
    expect(parsed.error_code).toBe('INTERNAL_ERROR')
    expect(parsed.error_name).toBe('PgConnectionError')
    expect(typeof parsed.stack).toBe('string')
  })

  test('field yang tidak diisi TIDAK muncul (bukan null)', () => {
    const parsed = JSON.parse(formatLogLine('info', 'Permintaan berhasil', {
      request_id: 'req_abc',
      method: 'GET',
      route: '/api/v1/health',
      status: 200,
      duration_ms: 3,
      module: 'core',
    })) as Record<string, unknown>
    expect('error_code' in parsed).toBe(false)
    expect('stack' in parsed).toBe(false)
    expect('user_id' in parsed).toBe(false)
  })

  test('stack dipotong maks. 20 baris', () => {
    const long = Array.from({ length: 50 }, (_, i) => `baris ${i}`).join('\n')
    expect(truncateStack(long)!.split('\n')).toHaveLength(20)
    const parsed = JSON.parse(formatLogLine('error', 'x', { stack: long })) as { stack: string }
    expect(parsed.stack.split('\n')).toHaveLength(20)
  })
})

describe('scrub — data sensitif TIDAK PERNAH masuk log (§6.1)', () => {
  test('password, token, authorization, cookie, x-api-key, nim, email -> [REDACTED]', () => {
    const parsed = JSON.parse(formatLogLine('error', 'Gagal login', {
      request_id: 'req_abc',
      password: 'rahasia123',
      token: 'tok_xyz',
      authorization: 'Bearer abc',
      cookie: '__Host-sid=abc',
      'x-api-key': 'kunci-reset-seed',
      nim: '12345678',
      email: 'mhs@pnj.ac.id',
      kode_verifikasi: 'SUPERPNJ-AAAA-BBBB',
    })) as Record<string, unknown>
    for (const key of ['password', 'token', 'authorization', 'cookie', 'x-api-key', 'nim', 'email', 'kode_verifikasi']) {
      expect(parsed[key]).toBe('[REDACTED]')
    }
    const line = formatLogLine('error', 'x', { password: 'rahasia123' })
    expect(line).not.toContain('rahasia123')
  })

  test('field sensitif di objek bersarang juga di-redact', () => {
    const parsed = JSON.parse(formatLogLine('info', 'x', {
      meta: { user: { email: 'a@b.c' }, password_baru: 'zzz' },
    })) as { meta: { user: { email: string }; password_baru: string } }
    expect(parsed.meta.user.email).toBe('[REDACTED]')
    expect(parsed.meta.password_baru).toBe('[REDACTED]')
  })

  test('pola spnj_… di nilai string / msg / field `key` di-redact (Fase 2, putaran 1)', () => {
    const key = `spnj_${'a'.repeat(43)}`
    // msg tidak di-scrub sebelum perbaikan ini.
    expect(formatLogLine('error', `gagal pakai ${key}`, {})).not.toContain(key)
    expect(formatLogLine('error', 'gagal pakai', {})).not.toContain('spnj_')
    // Field bernama `key` lolos SENSITIVE_KEY — pola nilai yang menutupnya.
    const parsed = JSON.parse(
      formatLogLine('error', 'x', { key, detail: `key=${key} dipakai` }),
    ) as Record<string, unknown>
    expect(parsed.key).toBe('[REDACTED]')
    expect(parsed.detail).toBe('key=[REDACTED] dipakai')
    // scrubString berulang tidak melewatkan kecocokan (regex global stateful).
    expect(scrubString(`a ${key} b`)).toBe('a [REDACTED] b')
    expect(scrubString(`c ${key} d`)).toBe('c [REDACTED] d')
    // Bukan pola key (terlalu pendek) tidak ikut ter-redact.
    expect(scrubString('spnj_pendek')).toBe('spnj_pendek')
  })

  test('parseClientErrorPayload: query string URL dibuang + pola spnj_… di-redact', () => {
    const key = `spnj_${'b'.repeat(43)}`
    const parsed = parseClientErrorPayload({
      message: `gagal ${key}`,
      stack: `Error: ${key}\n    at x`,
      url: 'https://app.ajsb.tech/dashboard?token=rahasia&x=1#fragmen',
    })
    expect(parsed).not.toBeNull()
    expect(parsed!.message).not.toContain(key)
    expect(parsed!.stack).not.toContain(key)
    expect(parsed!.url).toBe('https://app.ajsb.tech/dashboard')
  })
})

describe('level — debug MATI di production', () => {
  test('LOG_LEVEL=info mematikan debug, membiarkan info/warn/error', () => {
    const lines: string[] = []
    const log = new Logger({ level: 'info', write: (l) => lines.push(l) })
    log.debug('debug tidak boleh muncul')
    log.info('info muncul')
    log.warn('warn muncul')
    log.error('error muncul')
    expect(lines).toHaveLength(3)
    expect(lines.every((l) => JSON.parse(l).level !== 'debug')).toBe(true)
  })

  test('resolveLogLevel: production + debug -> info; nilai aneh -> info', () => {
    expect(resolveLogLevel({ LOG_LEVEL: 'debug', NODE_ENV: 'production' })).toBe('info')
    expect(resolveLogLevel({ LOG_LEVEL: 'debug', NODE_ENV: 'development' })).toBe('debug')
    expect(resolveLogLevel({ LOG_LEVEL: 'ngawur' })).toBe('info')
    expect(resolveLogLevel({})).toBe('info')
  })
})

describe('templatePath — route TEMPLATED, bukan path mentah', () => {
  test('ID di path diganti {id}', () => {
    expect(templatePath('/api/v1/peminjaman/pmn_9x2k/keputusan')).toBe('/api/v1/peminjaman/{id}/keputusan')
    expect(templatePath('/api/v1/events/42/presensi')).toBe('/api/v1/events/{id}/presensi')
    expect(templatePath('/api/v1/users/123e4567-e89b-12d3-a456-426614174000')).toBe('/api/v1/users/{id}')
  })

  test('path statis tidak berubah', () => {
    expect(templatePath('/api/v1/health')).toBe('/api/v1/health')
    expect(templatePath('/api/v1/peminjaman')).toBe('/api/v1/peminjaman')
  })
})

describe('moduleForRoute', () => {
  test('prefix modul terpetakan; sisanya core', () => {
    expect(moduleForRoute('/api/v1/peminjaman/{id}/keputusan')).toBe('facility')
    expect(moduleForRoute('/api/v1/ruangan')).toBe('facility')
    expect(moduleForRoute('/api/v1/jadwal')).toBe('academic')
    expect(moduleForRoute('/api/v1/pengaduan')).toBe('complaint')
    expect(moduleForRoute('/api/v1/organisasi')).toBe('organization')
    expect(moduleForRoute('/api/v1/event')).toBe('event')
    expect(moduleForRoute('/api/v1/auth/login')).toBe('core')
    expect(moduleForRoute('/api/v1/health')).toBe('core')
  })
})
