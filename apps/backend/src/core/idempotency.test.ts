// SuperPNJ — src/core/idempotency.test.ts — test best-effort replay-save
// (putaran 7, L-2). TANPA DB: put di-inject sebagai mock — yang diuji
// adalah wrapper-nya menelan kegagalan, bukan SQL-nya (round-trip PUT/GET
// nyata sudah tercakup test replay E06/C102). Alasan tidak ada test HTTP
// "PUT gagal -> tetap 201" di sini: satu-satunya cara membuat PUT gagal
// di HTTP adalah sabotase global (REVOKE INSERT / trigger) yang juga
// mematahkan test replay file lain yang jalan paralel.
import { describe, expect, test } from 'bun:test'
import { idempotencyPutBestEffort } from './idempotency'
import { metrics } from './metrics'

describe('idempotencyPutBestEffort (putaran 7, L-2)', () => {
  test('PUT replay gagal (mock throw) -> resolve tanpa throw (registrasi sudah sukses, respons tetap 201 di pemanggil)', async () => {
    const failingPut = async () => {
      throw new Error('DB hiccup (simulasi)')
    }
    await expect(
      idempotencyPutBestEffort('event-register', 'user-1', 'event-1', 'key-1', { status: 201, body: { data: {} } }, failingPut),
    ).resolves.toBeUndefined()
  })

  test('PUT replay gagal (mock throw) -> counter idempotency_put_failed naik 1 (putaran 8, O-2)', async () => {
    const before = metrics.snapshot().idempotency_put_failed
    const failingPut = async () => {
      throw new Error('DB hiccup (simulasi)')
    }
    await idempotencyPutBestEffort('event-register', 'user-1', 'event-1', 'key-1', { status: 201, body: { data: {} } }, failingPut)
    expect(metrics.snapshot().idempotency_put_failed).toBe(before + 1)
  })

  test('PUT replay sukses -> counter idempotency_put_failed TIDAK naik (putaran 8, O-2)', async () => {
    const before = metrics.snapshot().idempotency_put_failed
    const okPut = async () => {}
    await idempotencyPutBestEffort('laporan', 'user-2', 'create', 'key-2', { status: 201, body: { id: 'lap-1' } }, okPut)
    expect(metrics.snapshot().idempotency_put_failed).toBe(before)
  })

  test('PUT replay sukses -> put tetap dipanggil dengan argumen yang sama', async () => {
    const seen: unknown[] = []
    const recordingPut = async (...args: unknown[]) => {
      seen.push(args)
    }
    await idempotencyPutBestEffort(
      'laporan',
      'user-2',
      'create',
      'key-2',
      { status: 201, body: { id: 'lap-1' } },
      recordingPut as never,
    )
    expect(seen).toHaveLength(1)
    expect(seen[0]).toEqual(['laporan', 'user-2', 'create', 'key-2', { status: 201, body: { id: 'lap-1' } }])
  })
})
