// SuperPNJ — core/calendar.test.ts — test cek bentrok + reservations helper.
// Dijalankan: `bun test src/core/calendar.test.ts` (env dummy dari script `test`).
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha.
//
// TIDAK ADA Postgres hidup di mesin ini (port 5432 tertutup, VPS belum
// terjangkau) — semua test DB memakai FakeDb di bawah, yang mensimulasikan:
//  - EXCLUDE USING gist: INSERT yang tumpang tindih -> throw { code: '23P01' }
//  - sql.begin(): snapshot + rollback penuh bila callback throw
//  - SELECT hari: room_reservations + jadwal_maintenance + fasilitas.status
// Test LIVE (2 booking paralel -> 1x201 + 1x409, spike S-7) BELUM BISA di sini
// dan harus dijalankan di VPS setelah DDL room_reservations + EXCLUDE aktif.

import { describe, expect, test } from 'bun:test'
import {
  assertSlotFree,
  bulkRescheduleClassSessions,
  CalendarConflictError,
  conflictMessage,
  findAlternatives,
  formatJamWib,
  isSlotFree,
  release,
  reserve,
  rescheduleClassSession,
  slotsOverlap,
  toWibDateTime,
  type Conflict,
  type DbExecutor,
} from './calendar'
import { AppError } from '../errors'

// ---------------------------------------------------------------------------
// FakeDb — mock postgres.js (template-tag + begin) + simulasi EXCLUDE
// ---------------------------------------------------------------------------

interface FakeRow {
  id: string
  room_id: string
  start_at: string // ISO
  end_at: string // ISO
  status: string
  peminjaman_id: string | null
  event_id: string | null
  class_session_id: string | null
  mata_kuliah_nama?: string | null
  kelas_nama?: string | null
  peminjaman_keperluan?: string | null
  event_judul?: string | null
}

interface FakeMaint {
  fasilitas_id: string
  tanggal: string
  jam_mulai: string
  jam_selesai: string
  alasan: string
}

const BLOCKING = new Set(['menunggu', 'disetujui', 'pending', 'approved'])

function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && bStart < aEnd
}

function exclusionError(): Error {
  const e = new Error('conflicting key value violates exclusion constraint "ex_room_tidak_bentrok"')
  ;(e as { code?: string }).code = '23P01'
  return e
}

interface FakeDb {
  tag: DbExecutor
  rows: FakeRow[]
  maint: FakeMaint[]
  fasilitasStatus: Map<string, string>
  seedReservation: (r: Omit<FakeRow, 'id' | 'status'> & { status?: string }) => string
  seedMaintenance: (m: FakeMaint) => void
}

function createFakeDb(): FakeDb {
  const state = {
    rows: [] as FakeRow[],
    maint: [] as FakeMaint[],
    fasilitasStatus: new Map<string, string>(),
    counter: 0,
  }

  const tag = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = strings.join(' ')

    if (sql.includes('cal:insert-reservation')) {
      const [roomId, startIso, endIso, status, peminjamanId, eventId, classSessionId] = values as [
        string, string, string, string, string | null, string | null, string | null,
      ]
      const start = new Date(startIso)
      const end = new Date(endIso)
      const clash = state.rows.some(
        (r) =>
          r.room_id === roomId &&
          BLOCKING.has(r.status) &&
          overlaps(start, end, new Date(r.start_at), new Date(r.end_at)),
      )
      if (clash) throw exclusionError()
      const id = `fake-${++state.counter}`
      state.rows.push({
        id, room_id: roomId, start_at: startIso, end_at: endIso, status,
        peminjaman_id: peminjamanId, event_id: eventId, class_session_id: classSessionId,
      })
      return [{ id }]
    }

    if (sql.includes('cal:day-reservations')) {
      const [roomId, dayEndIso, dayStartIso] = values as [string, string, string]
      const dayEnd = new Date(dayEndIso)
      const dayStart = new Date(dayStartIso)
      return state.rows
        .filter(
          (r) =>
            r.room_id === roomId &&
            BLOCKING.has(r.status) &&
            new Date(r.start_at) < dayEnd &&
            new Date(r.end_at) > dayStart,
        )
        .map((r) => ({ ...r }))
    }

    if (sql.includes('cal:day-maintenance')) {
      const [roomId, tanggal] = values as [string, string]
      return state.maint
        .filter((m) => m.fasilitas_id === roomId && m.tanggal === tanggal)
        .map((m) => ({ ...m }))
    }

    if (sql.includes('cal:fasilitas-status')) {
      const [roomId] = values as [string]
      const status = state.fasilitasStatus.get(roomId)
      return status ? [{ status }] : []
    }

    if (sql.includes('cal:delete-by-class-session')) {
      const [classSessionId] = values as [string]
      const gone = state.rows.filter((r) => r.class_session_id === classSessionId)
      state.rows = state.rows.filter((r) => r.class_session_id !== classSessionId)
      return gone.map((r) => ({ id: r.id }))
    }

    if (sql.includes('cal:delete-by-id')) {
      const [id] = values as [string]
      const gone = state.rows.filter((r) => r.id === id)
      state.rows = state.rows.filter((r) => r.id !== id)
      return gone.map((r) => ({ id: r.id }))
    }

    if (sql.includes('cal:delete-by-source')) {
      const [fkId] = values as [string]
      const col = sql.includes('peminjaman_id')
        ? 'peminjaman_id'
        : sql.includes('event_id')
          ? 'event_id'
          : 'class_session_id'
      const gone = state.rows.filter((r) => r[col] === fkId)
      state.rows = state.rows.filter((r) => r[col] !== fkId)
      return gone.map((r) => ({ id: r.id }))
    }

    throw new Error(`FakeDb: query tidak dikenal: ${sql.slice(0, 120)}`)
  }) as unknown as DbExecutor

  tag.begin = (async <T>(cb: (tx: DbExecutor) => Promise<T>): Promise<T> => {
    const snapRows = JSON.parse(JSON.stringify(state.rows)) as FakeRow[]
    const snapMaint = JSON.parse(JSON.stringify(state.maint)) as FakeMaint[]
    try {
      return await cb(tag)
    } catch (e) {
      state.rows = snapRows
      state.maint = snapMaint
      throw e
    }
  }) as DbExecutor['begin']

  return {
    tag,
    get rows() {
      return state.rows
    },
    set rows(v: FakeRow[]) {
      state.rows = v
    },
    get maint() {
      return state.maint
    },
    set maint(v: FakeMaint[]) {
      state.maint = v
    },
    fasilitasStatus: state.fasilitasStatus,
    seedReservation(r) {
      const id = `seed-${++state.counter}`
      state.rows.push({ id, status: 'disetujui', ...r })
      return id
    },
    seedMaintenance(m) {
      state.maint.push(m)
    },
  }
}

const ROOM = 'room-1'
const DAY = '2026-11-26'

/** Baris kuliah 10.00–12.00: Pemrograman Web, TI-3A. */
function seedKuliah(db: FakeDb, tanggal = DAY, jamMulai = '10:00', jamSelesai = '12:00'): string {
  return db.seedReservation({
    room_id: ROOM,
    start_at: toWibDateTime(tanggal, jamMulai).toISOString(),
    end_at: toWibDateTime(tanggal, jamSelesai).toISOString(),
    peminjaman_id: null,
    event_id: null,
    class_session_id: 'cs-1',
    mata_kuliah_nama: 'Pemrograman Web',
    kelas_nama: 'TI-3A',
  })
}

// ---------------------------------------------------------------------------
// Helper murni
// ---------------------------------------------------------------------------

describe('slotsOverlap() — half-open [mulai, selesai)', () => {
  test('bersentuhan tepat di batas TIDAK bentrok (12.00–13.00 vs 10.00–12.00)', () => {
    const a = toWibDateTime(DAY, '10:00')
    const b = toWibDateTime(DAY, '12:00')
    const c = toWibDateTime(DAY, '13:00')
    expect(slotsOverlap(a, b, b, c)).toBe(false)
    expect(slotsOverlap(b, c, a, b)).toBe(false)
  })
  test('tumpang tindih sebagian = bentrok', () => {
    expect(
      slotsOverlap(toWibDateTime(DAY, '11:00'), toWibDateTime(DAY, '13:00'), toWibDateTime(DAY, '10:00'), toWibDateTime(DAY, '12:00')),
    ).toBe(true)
  })
  test('satu slot memuat slot lain = bentrok; slot identik = bentrok', () => {
    expect(
      slotsOverlap(toWibDateTime(DAY, '09:00'), toWibDateTime(DAY, '14:00'), toWibDateTime(DAY, '10:00'), toWibDateTime(DAY, '12:00')),
    ).toBe(true)
    expect(
      slotsOverlap(toWibDateTime(DAY, '10:00'), toWibDateTime(DAY, '12:00'), toWibDateTime(DAY, '10:00'), toWibDateTime(DAY, '12:00')),
    ).toBe(true)
  })
  test('slot terpisah jauh = tidak bentrok', () => {
    expect(
      slotsOverlap(toWibDateTime(DAY, '13:00'), toWibDateTime(DAY, '14:00'), toWibDateTime(DAY, '10:00'), toWibDateTime(DAY, '12:00')),
    ).toBe(false)
  })
})

describe('pesan bentrok (fondasi §1.3.1)', () => {
  test('format persis contoh panduan', () => {
    const c: Conflict = {
      source: 'jadwal_kuliah',
      reservationId: 'r1',
      label: 'Kuliah Pemrograman Web, TI-3A',
      startAt: toWibDateTime(DAY, '10:00'),
      endAt: toWibDateTime(DAY, '12:00'),
    }
    expect(conflictMessage(c)).toBe('Bentrok dengan Kuliah Pemrograman Web, TI-3A, 10.00–12.00')
    expect(formatJamWib(toWibDateTime(DAY, '10:00'))).toBe('10.00')
  })
})

describe('findAlternatives() — slot kosong terdekat, murni', () => {
  test('celah langsung sesudah interval terisi (durasi sama)', () => {
    const out = findAlternatives(
      [{ start: toWibDateTime(DAY, '10:00'), end: toWibDateTime(DAY, '12:00') }],
      toWibDateTime(DAY, '11:00'),
      toWibDateTime(DAY, '13:00'),
    )
    expect(out[0]).toEqual({ tanggal: DAY, jam_mulai: '12:00', jam_selesai: '14:00' })
  })
  test('kandidat yang masih menabrak interval berikut dilewati', () => {
    const out = findAlternatives(
      [
        { start: toWibDateTime(DAY, '10:00'), end: toWibDateTime(DAY, '12:00') },
        { start: toWibDateTime(DAY, '13:00'), end: toWibDateTime(DAY, '15:00') },
      ],
      toWibDateTime(DAY, '11:00'),
      toWibDateTime(DAY, '13:00'),
    )
    expect(out[0]).toEqual({ tanggal: DAY, jam_mulai: '15:00', jam_selesai: '17:00' })
  })
  test('slot melewati tengah malam tidak ditawarkan (23.30–00.30 ditolak)', () => {
    const out = findAlternatives(
      [{ start: toWibDateTime(DAY, '22:00'), end: toWibDateTime(DAY, '23:30') }],
      toWibDateTime(DAY, '22:30'),
      new Date(toWibDateTime(DAY, '23:30').getTime()),
    )
    expect(out).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// isSlotFree()
// ---------------------------------------------------------------------------

describe('isSlotFree() — pre-check (bukan penentu)', () => {
  test('slot kosong -> free, tanpa alternatives', async () => {
    const db = createFakeDb()
    const r = await isSlotFree(ROOM, DAY, '10:00', '12:00', { db: db.tag })
    expect(r).toEqual({ free: true, alternatives: [] })
  })

  test('bentrok kuliah -> pesan persis contoh + alternatives 12.00–14.00 hari sama', async () => {
    const db = createFakeDb()
    seedKuliah(db)
    const r = await isSlotFree(ROOM, DAY, '11:00', '13:00', { db: db.tag })
    expect(r.free).toBe(false)
    expect(r.conflict?.source).toBe('jadwal_kuliah')
    expect(r.message).toBe('Bentrok dengan Kuliah Pemrograman Web, TI-3A, 10.00–12.00')
    expect(r.alternatives[0]).toEqual({ tanggal: DAY, jam_mulai: '12:00', jam_selesai: '14:00' })
    // Hari berikut (kosong) menawarkan jam yang sama sebagai pelengkap.
    expect(r.alternatives).toContainEqual({ tanggal: '2026-11-27', jam_mulai: '11:00', jam_selesai: '13:00' })
  })

  test('prioritas: kuliah mengalahkan peminjaman yang mulai lebih dulu', async () => {
    const db = createFakeDb()
    db.seedReservation({
      room_id: ROOM,
      start_at: toWibDateTime(DAY, '10:00').toISOString(),
      end_at: toWibDateTime(DAY, '12:00').toISOString(),
      peminjaman_id: 'p-1',
      event_id: null,
      class_session_id: null,
      peminjaman_keperluan: 'Rapat HMJ',
    })
    seedKuliah(db, DAY, '11:00', '13:00')
    const r = await isSlotFree(ROOM, DAY, '11:30', '12:30', { db: db.tag })
    expect(r.free).toBe(false)
    expect(r.conflict?.source).toBe('jadwal_kuliah')
    expect(r.message).toBe('Bentrok dengan Kuliah Pemrograman Web, TI-3A, 11.00–13.00')
  })

  test('peminjaman di bawah kuliah, di atas event', async () => {
    const db = createFakeDb()
    db.seedReservation({
      room_id: ROOM,
      start_at: toWibDateTime(DAY, '14:00').toISOString(),
      end_at: toWibDateTime(DAY, '16:00').toISOString(),
      peminjaman_id: null,
      event_id: 'e-1',
      class_session_id: null,
      event_judul: 'Seminar AI',
    })
    db.seedReservation({
      room_id: ROOM,
      start_at: toWibDateTime(DAY, '15:00').toISOString(),
      end_at: toWibDateTime(DAY, '17:00').toISOString(),
      peminjaman_id: 'p-1',
      event_id: null,
      class_session_id: null,
      peminjaman_keperluan: 'Rapat HMJ',
    })
    const r = await isSlotFree(ROOM, DAY, '15:30', '16:30', { db: db.tag })
    expect(r.conflict?.source).toBe('peminjaman')
    expect(r.message).toBe('Bentrok dengan Peminjaman Rapat HMJ, 15.00–17.00')
  })

  test('event saja -> label event', async () => {
    const db = createFakeDb()
    db.seedReservation({
      room_id: ROOM,
      start_at: toWibDateTime(DAY, '14:00').toISOString(),
      end_at: toWibDateTime(DAY, '16:00').toISOString(),
      peminjaman_id: null,
      event_id: 'e-1',
      class_session_id: null,
      event_judul: 'Seminar AI',
    })
    const r = await isSlotFree(ROOM, DAY, '15:00', '16:00', { db: db.tag })
    expect(r.conflict?.source).toBe('event')
    expect(r.message).toBe('Bentrok dengan Event Seminar AI, 14.00–16.00')
  })

  test('bersentuhan di batas (12.00–13.00 vs kuliah 10.00–12.00) -> free', async () => {
    const db = createFakeDb()
    seedKuliah(db)
    const r = await isSlotFree(ROOM, DAY, '12:00', '13:00', { db: db.tag })
    expect(r.free).toBe(true)
  })

  test('maintenance terjadwal = prioritas terendah', async () => {
    const db = createFakeDb()
    db.seedMaintenance({ fasilitas_id: ROOM, tanggal: DAY, jam_mulai: '09:00', jam_selesai: '11:00', alasan: 'AC rusak' })
    const r = await isSlotFree(ROOM, DAY, '10:00', '12:00', { db: db.tag })
    expect(r.free).toBe(false)
    expect(r.conflict?.source).toBe('jadwal_maintenance')
    expect(r.message).toBe('Bentrok dengan Maintenance AC rusak, 09.00–11.00')
  })

  test('fasilitas.status = maintenance memblokir SEMUA slot, tanpa alternatives', async () => {
    const db = createFakeDb()
    db.fasilitasStatus.set(ROOM, 'maintenance')
    const r = await isSlotFree(ROOM, DAY, '10:00', '12:00', { db: db.tag })
    expect(r.free).toBe(false)
    expect(r.conflict?.source).toBe('jadwal_maintenance')
    expect(r.alternatives).toEqual([])
  })

  test('excludeReservationId: baris sendiri tidak dihitung bentrok', async () => {
    const db = createFakeDb()
    const id = seedKuliah(db)
    const r = await isSlotFree(ROOM, DAY, '11:00', '13:00', { db: db.tag, excludeReservationId: id })
    expect(r.free).toBe(true)
  })

  test('input tidak valid -> 400 VALIDATION_ERROR (tanggal & jam)', async () => {
    const db = createFakeDb()
    await expect(isSlotFree(ROOM, '2026-13-40', '10:00', '12:00', { db: db.tag })).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    })
    await expect(isSlotFree(ROOM, DAY, '12:00', '10:00', { db: db.tag })).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    })
    await expect(isSlotFree(ROOM, DAY, '25:00', '26:00', { db: db.tag })).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    })
  })
})

// ---------------------------------------------------------------------------
// reserve() / release() — penentu EXCLUDE (23P01 -> 409)
// ---------------------------------------------------------------------------

describe('reserve() — 23P01 -> 409 CONFLICT_DETECTED', () => {
  test('reserve sukses mengembalikan id; slot lalu terdeteksi bentrok', async () => {
    const db = createFakeDb()
    const id = await reserve(db.tag, {
      roomId: ROOM,
      startAt: toWibDateTime(DAY, '10:00'),
      endAt: toWibDateTime(DAY, '12:00'),
      status: 'disetujui',
      source: { kind: 'peminjaman', id: 'p-1' },
    })
    expect(typeof id).toBe('string')
    const r = await isSlotFree(ROOM, DAY, '11:00', '13:00', { db: db.tag })
    expect(r.free).toBe(false)
  })

  test('reserve tumpang tindih -> 409 CONFLICT_DETECTED (bukan error mentah)', async () => {
    const db = createFakeDb()
    seedKuliah(db)
    let caught: unknown
    try {
      await reserve(db.tag, {
        roomId: ROOM,
        startAt: toWibDateTime(DAY, '11:00'),
        endAt: toWibDateTime(DAY, '13:00'),
        source: { kind: 'peminjaman', id: 'p-2' },
      })
    } catch (e) {
      caught = e
    }
    expect(caught).toBeInstanceOf(AppError)
    expect(caught).toBeInstanceOf(CalendarConflictError)
    expect(caught).toMatchObject({ status: 409, code: 'CONFLICT_DETECTED' })
  })

  test('reserve tanpa sumber / dua sumber -> 400 (cerminan CHECK num_nonnulls=1)', async () => {
    const db = createFakeDb()
    await expect(
      reserve(db.tag, { roomId: ROOM, startAt: toWibDateTime(DAY, '10:00'), endAt: toWibDateTime(DAY, '12:00') }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' })
    await expect(
      reserve(db.tag, {
        roomId: ROOM,
        startAt: toWibDateTime(DAY, '10:00'),
        endAt: toWibDateTime(DAY, '12:00'),
        peminjamanId: 'p-1',
        eventId: 'e-1',
      }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' })
  })

  test('release() menghapus; slot kembali free', async () => {
    const db = createFakeDb()
    const id = await reserve(db.tag, {
      roomId: ROOM,
      startAt: toWibDateTime(DAY, '10:00'),
      endAt: toWibDateTime(DAY, '12:00'),
      source: { kind: 'event', id: 'e-9' },
    })
    expect(await release(db.tag, { reservationId: id })).toBe(1)
    expect((await isSlotFree(ROOM, DAY, '10:00', '12:00', { db: db.tag })).free).toBe(true)
    expect(await release(db.tag, { reservationId: id })).toBe(0)
  })

  test('release() by source menghapus reservasi peminjaman', async () => {
    const db = createFakeDb()
    await reserve(db.tag, {
      roomId: ROOM,
      startAt: toWibDateTime(DAY, '10:00'),
      endAt: toWibDateTime(DAY, '12:00'),
      source: { kind: 'peminjaman', id: 'p-7' },
    })
    expect(await release(db.tag, { source: { kind: 'peminjaman', id: 'p-7' } })).toBe(1)
    expect((await isSlotFree(ROOM, DAY, '10:00', '12:00', { db: db.tag })).free).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// K-02: rescheduleClassSession — self-conflict + bulk rollback
// ---------------------------------------------------------------------------

describe('rescheduleClassSession() — K-02 (dosen ubah jadwal)', () => {
  test('INSERT dulu -> 409 (self-conflict); DELETE lalu INSERT -> sukses', async () => {
    const db = createFakeDb()
    seedKuliah(db) // cs-1, 10.00–12.00
    // INSERT dulu (tanpa DELETE): baris baru menabrak baris lama -> 409.
    await expect(
      reserve(db.tag, {
        roomId: ROOM,
        startAt: toWibDateTime(DAY, '11:00'),
        endAt: toWibDateTime(DAY, '13:00'),
        status: 'disetujui',
        source: { kind: 'class_session', id: 'cs-1' },
      }),
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT_DETECTED' })
    // DELETE lalu INSERT dalam 1 transaksi -> sukses.
    await db.tag.begin(async (tx) => {
      await rescheduleClassSession(tx, 'cs-1', [{ roomId: ROOM, startAt: toWibDateTime(DAY, '11:00'), endAt: toWibDateTime(DAY, '13:00') }])
    })
    expect((await isSlotFree(ROOM, DAY, '10:00', '11:00', { db: db.tag })).free).toBe(true) // slot lama hilang
    const r = await isSlotFree(ROOM, DAY, '12:00', '13:00', { db: db.tag })
    expect(r.free).toBe(false)
    expect(r.conflict?.source).toBe('jadwal_kuliah')
  })

  test('bulk reschedule: pertemuan #7 bentrok -> SELURUH transaksi rollback', async () => {
    const db = createFakeDb()
    const days = ['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']
    for (let i = 0; i < 7; i++) {
      db.seedReservation({
        room_id: ROOM,
        start_at: toWibDateTime(days[i], '08:00').toISOString(),
        end_at: toWibDateTime(days[i], '09:00').toISOString(),
        peminjaman_id: null,
        event_id: null,
        class_session_id: `cs-${i + 1}`,
      })
    }
    // Penghalang: peminjaman disetujui di slot baru pertemuan #7.
    db.seedReservation({
      room_id: ROOM,
      start_at: toWibDateTime('2026-12-02', '11:00').toISOString(),
      end_at: toWibDateTime('2026-12-02', '13:00').toISOString(),
      peminjaman_id: 'p-block',
      event_id: null,
      class_session_id: null,
    })
    const before = db.rows.length
    const items = days.map((d, i) => ({
      classSessionId: `cs-${i + 1}`,
      newSlots: [{ roomId: ROOM, startAt: toWibDateTime(d, '10:00'), endAt: toWibDateTime(d, '12:00') }],
    }))
    // Rollback penuh HANYA bila bulk berjalan di dalam satu transaksi:
    // bungkus dengan begin() (di produksi: tx pemanggil / tx sendiri helper).
    await expect(
      db.tag.begin(async (tx) => {
        await bulkRescheduleClassSessions(tx, items)
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT_DETECTED',
    })
    // Rollback penuh: jumlah baris sama, ketujuh slot lama utuh, tak ada slot baru.
    expect(db.rows.length).toBe(before)
    for (let i = 0; i < 7; i++) {
      const r = await isSlotFree(ROOM, days[i], '08:00', '09:00', { db: db.tag })
      expect(r.free).toBe(false)
      expect(r.conflict?.source).toBe('jadwal_kuliah')
    }
    const r7 = await isSlotFree(ROOM, '2026-12-02', '10:00', '11:00', { db: db.tag })
    expect(r7.free).toBe(true) // slot baru #7 tidak tersimpan
  })
})

// ---------------------------------------------------------------------------
// assertSlotFree() — cek ulang saat approve, dalam transaksi yang sama
// ---------------------------------------------------------------------------

describe('assertSlotFree() — cek ulang saat approve (B07)', () => {
  test('slot free -> lolos; slot terisi -> 409 + alternatives', async () => {
    const db = createFakeDb()
    await assertSlotFree(db.tag, ROOM, DAY, '10:00', '12:00')
    seedKuliah(db)
    let caught: unknown
    try {
      await assertSlotFree(db.tag, ROOM, DAY, '11:00', '13:00')
    } catch (e) {
      caught = e
    }
    expect(caught).toMatchObject({ status: 409, code: 'CONFLICT_DETECTED' })
    expect((caught as CalendarConflictError).alternatives[0]).toEqual({
      tanggal: DAY,
      jam_mulai: '12:00',
      jam_selesai: '14:00',
    })
  })

  test('gagal di tengah tx me-rollback perubahan status yang sama', async () => {
    const db = createFakeDb()
    seedKuliah(db)
    // Simulasi alur approve: tulis sesuatu di tx, lalu cek ulang gagal ->
    // seluruh tx (termasuk tulisan tadi) rollback.
    await expect(
      db.tag.begin(async (tx) => {
        await reserve(tx, {
          roomId: ROOM,
          startAt: toWibDateTime(DAY, '13:00'),
          endAt: toWibDateTime(DAY, '14:00'),
          source: { kind: 'peminjaman', id: 'p-approve' },
        })
        await assertSlotFree(tx, ROOM, DAY, '11:00', '13:00') // bentrok kuliah -> throw
      }),
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT_DETECTED' })
    expect(db.rows.some((r) => r.peminjaman_id === 'p-approve')).toBe(false)
  })
})
