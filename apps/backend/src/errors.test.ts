// SuperPNJ — errors.test.ts — test fondasi error (bun test, tanpa DB/port).
// Dijalankan: `bun test src/errors.test.ts` (tidak butuh env — file ini
// tidak mengimpor env/db).
import { describe, expect, test } from 'bun:test'
import type { ErrorCode } from '@superpnj/shared'
import {
  AppError,
  AuthError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  ValidationError,
  forbidden,
  isAppError,
  mapPgError,
  notFound,
  roomConflict,
} from './errors'

const REQ_ID = 'req_test123456'

describe('subclass AppError — status + kode OpenAPI §1.4', () => {
  const cases: Array<[AppError, number, ErrorCode, string]> = [
    [new ValidationError(), 400, 'VALIDATION_ERROR', 'ValidationError'], // 400 kanonik (OpenAPI §1.4; sebelumnya 422 — rekonsiliasi 25 Nov 2026)
    [new AuthError(), 401, 'UNAUTHORIZED', 'AuthError'],
    [new ForbiddenError(), 403, 'FORBIDDEN', 'ForbiddenError'],
    [new NotFoundError(), 404, 'NOT_FOUND', 'NotFoundError'],
    [new ConflictError(), 409, 'CONFLICT_DETECTED', 'ConflictError'],
    [new RateLimitError(), 429, 'RATE_LIMITED', 'RateLimitError'],
  ]
  for (const [err, status, code, name] of cases) {
    test(`${name} -> ${status} ${code}`, () => {
      expect(err).toBeInstanceOf(AppError)
      expect(err).toBeInstanceOf(Error)
      expect(err.status).toBe(status)
      expect(err.code).toBe(code)
      expect(err.name).toBe(name)
      expect(isAppError(err)).toBe(true)
    })
  }

  test('pesan default berbahasa Indonesia, bukan pesan mentah', () => {
    expect(new NotFoundError('Peminjaman').message).toBe('Peminjaman tidak ditemukan')
    expect(new ValidationError('NIM wajib diisi').message).toBe('NIM wajib diisi')
    expect(new ForbiddenError().message).toBe('Tidak punya izin')
  })

  test('RateLimitError membawa retry_after_sec di details', () => {
    const err = new RateLimitError(60)
    expect(err.retryAfterSec).toBe(60)
    const body = err.toBody(REQ_ID)
    expect(body.error.details).toEqual({ retry_after_sec: 60 })
  })
})

describe('toBody() — bentuk OpenAPI §1.4 + observabilitas §2.3.2 { error: { code, message }, request_id }', () => {
  test('semua subclass memetakan ke bentuk tunggal', () => {
    for (const err of [new ValidationError(), new AuthError(), new ForbiddenError(), new NotFoundError(), new ConflictError(), new RateLimitError()]) {
      const body = err.toBody(REQ_ID)
      expect(body).toEqual({
        error: { code: err.code, message: err.message },
        request_id: REQ_ID,
      })
    }
  })

  test('details ikut bila ada (mis. field validasi / alternatives bentrok)', () => {
    const err = new ValidationError('Kapasitas terlampaui', [{ field: 'jumlah_orang', issue: 'melebihi kapasitas (30)' }])
    expect(err.toBody(REQ_ID).error.details).toEqual([{ field: 'jumlah_orang', issue: 'melebihi kapasitas (30)' }])
  })

  test('error 5xx generik di production — tanpa stack/SQL ke klien', () => {
    const err = new AppError(500, 'INTERNAL_ERROR', 'relation "x" does not exist; at Query.parse (postgres.js:123)')
    const prod = err.toBody(REQ_ID, { production: true })
    expect(prod.error.message).toBe('Terjadi kesalahan di server')
    expect(prod.error.message).not.toContain('postgres')
    expect(JSON.stringify(prod)).not.toContain('Query.parse')
    // Di luar production (dev/test), pesan asli tetap terlihat untuk debugging.
    expect(err.toBody(REQ_ID).error.message).toContain('does not exist')
  })

  test('error 4xx TIDAK digenerikkan di production (klien butuh pesannya)', () => {
    const err = new NotFoundError('Peminjaman')
    expect(err.toBody(REQ_ID, { production: true }).error.message).toBe('Peminjaman tidak ditemukan')
  })
})

describe('helper lama — tetap kompatibel', () => {
  test('notFound()/forbidden() mengembalikan subclass baru', () => {
    expect(notFound('Tugas')).toBeInstanceOf(NotFoundError)
    expect(notFound('Tugas').status).toBe(404)
    expect(forbidden('ruangan.setujui')).toBeInstanceOf(ForbiddenError)
    expect(forbidden('ruangan.setujui').message).toBe('Tidak punya izin: ruangan.setujui')
  })

  test('roomConflict() tetap 409 CONFLICT_DETECTED', () => {
    const err = roomConflict()
    expect(err.status).toBe(409)
    expect(err.code).toBe('CONFLICT_DETECTED')
  })

  test('mapPgError: 23P01/23505 -> 409, 23502/23503/23514/22P02 -> 400, 42P01/42703/kode tak dikenal -> 500 generik', () => {
    const pgErr = Object.assign(new Error('exclude'), { code: '23P01' })
    const mapped = mapPgError(pgErr)
    expect(mapped).toBeInstanceOf(AppError)
    expect((mapped as AppError).code).toBe('CONFLICT_DETECTED')
    // 23505 (unique_violation) dipetakan ke ConflictError 409 — sesuai
    // docstring mapPgError di errors.ts; ekspektasi lama (diteruskan apa
    // adanya) sudah basi sejak pemetaan 23505 ditambahkan.
    const dup = Object.assign(new Error('unique'), { code: '23505' })
    const mappedDup = mapPgError(dup)
    expect(mappedDup).toBeInstanceOf(AppError)
    expect((mappedDup as AppError).code).toBe('CONFLICT_DETECTED')
    expect((mappedDup as AppError).status).toBe(409)
    // 23502 / 23503 / 23514 / 22P02 -> 400 VALIDATION_ERROR (temuan putaran 3 B1).
    for (const code of ['23502', '23503', '23514', '22P02']) {
      const m = mapPgError(Object.assign(new Error(code), { code }))
      expect(m).toBeInstanceOf(AppError)
      expect((m as AppError).status).toBe(400)
      expect((m as AppError).code).toBe('VALIDATION_ERROR')
    }
    // 40P01 deadlock -> 409.
    const deadlock = mapPgError(Object.assign(new Error('deadlock'), { code: '40P01' }))
    expect((deadlock as AppError).status).toBe(409)
    // 42P01 (undefined_table) + 42703 (undefined_column) + kode SQLSTATE
    // tak dikenal -> 500 INTERNAL_ERROR GENERIK: pesan mentah Postgres
    // (nama tabel/kolom/constraint) TIDAK BOLEH bocor — ekspektasi lama
    // "kode tak dikenal diteruskan apa adanya" sudah tidak berlaku
    // (temuan putaran 3 B1: 42P01 lolos mentah -> 500 dengan pesan bocor).
    for (const code of ['42P01', '42703', '42601']) {
      const raw = `relation "tabel_rahasia" does not exist (${code})`
      const m = mapPgError(Object.assign(new Error(raw), { code }))
      expect(m).toBeInstanceOf(AppError)
      expect((m as AppError).status).toBe(500)
      expect((m as AppError).code).toBe('INTERNAL_ERROR')
      expect((m as AppError).message).toBe('Terjadi kesalahan di server')
      expect((m as AppError).message).not.toContain('tabel_rahasia')
    }
    // AppError lolos utuh; error TANPA kode PG diteruskan apa adanya.
    const appErr = new AppError(404, 'NOT_FOUND', 'Tidak ada')
    expect(mapPgError(appErr)).toBe(appErr)
    const plain = new Error('bukan pg')
    expect(mapPgError(plain)).toBe(plain)
  })

  test('isAppError false untuk error biasa', () => {
    expect(isAppError(new Error('x'))).toBe(false)
    expect(isAppError(null)).toBe(false)
  })
})
