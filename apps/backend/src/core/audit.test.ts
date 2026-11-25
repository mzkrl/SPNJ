// SuperPNJ — audit.test.ts — test unit audit.write dengan FAKE tx.
// Tanpa Postgres: fake tx merekam template + nilai yang diteruskan, dan
// membawa `.savepoint` seperti client transaksi postgres.js asli (yang
// membedakannya dari pool client). Uji trigger/REVOKE di Postgres nyata
// TIDAK bisa jalan di sini (tidak ada Postgres lokal — lihat laporan tugas).

import { describe, expect, test } from 'bun:test'
import { AUDIT_ACTIONS, write, writeAudit, type AuditInput, type AuditTx } from './audit'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const ROOM_ID = '22222222-2222-4222-8222-222222222222'

interface Call {
  text: string
  values: unknown[]
}

/** Fake tx: fungsi template-literal + `.savepoint` (tanda client transaksi). */
function fakeTx() {
  const calls: Call[] = []
  const fn = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    calls.push({ text: strings.join('?'), values })
    return []
  }) as unknown as AuditTx
  ;(fn as unknown as { savepoint: unknown }).savepoint = async () => {}
  return { tx: fn, calls }
}

/** Tiruan pool client (getSql()): callable tapi TANPA `.savepoint`. */
function fakePoolClient() {
  const calls: Call[] = []
  const fn = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    calls.push({ text: strings.join('?'), values })
    return []
  }) as unknown as AuditTx
  return { tx: fn, calls }
}

const booked: AuditInput = {
  actor: USER_ID,
  role: 'mahasiswa',
  action: 'ROOM_BOOKED',
  entity: 'peminjaman',
  entityId: ROOM_ID,
  meta: { dari: null, ke: 'menunggu' },
  ip: '192.168.1.10',
}

describe('audit.write — tulis dalam transaksi yang sama', () => {
  test('INSERT ke audit_log lewat tx yang diberikan, kolom + urutan nilai benar', async () => {
    const { tx, calls } = fakeTx()
    await write(tx, booked)
    expect(calls).toHaveLength(1)
    expect(calls[0].text).toContain('INSERT INTO audit_log')
    expect(calls[0].text).toContain('aktor_id')
    expect(calls[0].text).toContain('entitas_id')
    // Kolom persis database-schema.sql (rekonsiliasi 25 Nov 2026):
    // aktor_id, aksi, entitas, entitas_id, modul, sebelum, sesudah,
    // ip_address, user_agent. `role` + `meta` dilipat ke `sesudah`.
    expect(calls[0].values).toEqual([
      USER_ID,
      'ROOM_BOOKED',
      'peminjaman',
      ROOM_ID,
      'facility',
      null,
      JSON.stringify({ dari: null, ke: 'menunggu', aktor_role: 'mahasiswa' }),
      '192.168.1.10',
      null,
    ])
  })

  test('LOGIN_FAILED: actor + entityId NULL diizinkan (aktor belum diketahui)', async () => {
    const { tx, calls } = fakeTx()
    await write(tx, {
      actor: null,
      role: 'system',
      action: 'LOGIN_FAILED',
      entity: 'user',
      entityId: null,
      meta: { email: 'tak-ada@demo.superpnj.id', alasan: 'password_salah' },
      ip: '203.0.113.7',
    })
    expect(calls).toHaveLength(1)
    expect(calls[0].values[0]).toBeNull()
    expect(calls[0].values[3]).toBeNull()
  })

  test('SEED_RESET: actor sistem + entity system, tanpa meta/ip', async () => {
    const { tx, calls } = fakeTx()
    await write(tx, { actor: null, role: 'system', action: 'SEED_RESET', entity: 'system', entityId: null })
    expect(calls).toHaveLength(1)
    expect(calls[0].values).toEqual([null, 'SEED_RESET', 'system', null, 'core', null, JSON.stringify({ aktor_role: 'system' }), null, null])
  })

  test('LOGIN_SUCCESS + ROLE_SWITCHED + FILE_UPLOADED ada di daftar aksi standar', () => {
    for (const a of ['LOGIN_SUCCESS', 'LOGIN_FAILED', 'ROLE_SWITCHED', 'ROOM_BOOKED', 'FILE_UPLOADED', 'SEED_RESET'] as const) {
      expect(AUDIT_ACTIONS).toContain(a)
    }
  })
})

describe('audit.write — penolakan', () => {
  test('DITOLAK bila tx bukan client transaksi (pool client tanpa .savepoint)', async () => {
    const { tx, calls } = fakePoolClient()
    await expect(write(tx, booked)).rejects.toThrow('sql.begin')
    expect(calls).toHaveLength(0) // tidak ada INSERT yang lolos
  })

  test('DITOLAK bila tx bukan fungsi', async () => {
    await expect(write('bukan-tx' as unknown as AuditTx, booked)).rejects.toThrow('sql.begin')
  })

  test('DITOLAK bila aksi di luar daftar tertutup', async () => {
    const { tx, calls } = fakeTx()
    await expect(write(tx, { ...booked, action: 'SESUATU_YANG_ASAL' as never })).rejects.toThrow('aksi tidak dikenal')
    expect(calls).toHaveLength(0)
  })

  test('DITOLAK bila actor / entityId bukan UUID', async () => {
    const { tx, calls } = fakeTx()
    await expect(write(tx, { ...booked, actor: 'bukan-uuid' })).rejects.toThrow('bukan UUID')
    await expect(write(tx, { ...booked, entityId: '123' })).rejects.toThrow('bukan UUID')
    expect(calls).toHaveLength(0)
  })

  test('DITOLAK bila ip tidak valid atau meta bukan objek', async () => {
    const { tx, calls } = fakeTx()
    await expect(write(tx, { ...booked, ip: 'bukan-ip' })).rejects.toThrow('ip tidak valid')
    await expect(write(tx, { ...booked, meta: ['array'] as unknown as Record<string, unknown> })).rejects.toThrow('meta harus berupa objek')
    expect(calls).toHaveLength(0)
  })
})

describe('audit.writeAudit — alias lama (dipakai core/seed.ts)', () => {
  test('memetakan parameter lama ke INSERT yang sama; actorName dilipat ke meta', async () => {
    const { tx, calls } = fakeTx()
    await writeAudit(tx, {
      actorId: null,
      actorName: 'system',
      actorRole: 'system',
      action: 'SEED_RESET',
      entityType: 'system',
      entityId: null,
    })
    expect(calls).toHaveLength(1)
    expect(calls[0].values).toEqual([
      null,
      'SEED_RESET',
      'system',
      null,
      'core',
      null,
      JSON.stringify({ actor_name: 'system', aktor_role: 'system' }),
      null,
      null,
    ])
  })

  test('aksi lama bertitik (modules/organization) diterjemahkan ke aksi standar', async () => {
    const { tx, calls } = fakeTx()
    await writeAudit(tx, {
      actorId: USER_ID,
      actorName: 'Budi',
      actorRole: 'pengurus_ormawa',
      action: 'organisasi.anggota.tambah',
      entityType: 'anggota_organisasi',
      entityId: ROOM_ID,
      meta: { jabatan: 'ketua' },
    })
    expect(calls[0].values[1]).toBe('MEMBER_ADDED')
    expect(calls[0].values[6]).toBe(JSON.stringify({ jabatan: 'ketua', actor_name: 'Budi', aktor_role: 'pengurus_ormawa' }))
    await writeAudit(tx, {
      actorId: USER_ID,
      actorRole: 'pengurus_ormawa',
      action: 'organisasi.anggota.ubah',
      entityType: 'anggota_organisasi',
      entityId: ROOM_ID,
    })
    expect(calls[1].values[1]).toBe('MEMBER_UPDATED')
  })

  test('aksi lama yang tidak dikenal DITOLAK (tidak ada INSERT)', async () => {
    const { tx, calls } = fakeTx()
    await expect(
      writeAudit(tx, {
        actorId: USER_ID,
        actorRole: 'pengurus_ormawa',
        action: 'organisasi.apa.itu',
        entityType: 'anggota_organisasi',
        entityId: ROOM_ID,
      }),
    ).rejects.toThrow('aksi tidak dikenal')
    await expect(
      writeAudit(tx, {
        actorId: USER_ID,
        actorRole: 'pengurus_ormawa',
        action: 'MEMBER_ADDED',
        entityType: 'entitas_ngawur',
        entityId: ROOM_ID,
      }),
    ).rejects.toThrow('entitas tidak dikenal')
    expect(calls).toHaveLength(0)
  })
})
