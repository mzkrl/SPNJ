// SuperPNJ — Modul E Event — regresi deadlock 40P01 (F5, 26 Nov 2026).
// Dua publish event paralel berebut slot ruangan yang sama bisa deadlock di
// GiST EXCLUDE (terukur F1: ~7% pasangan paralel) — sebelum perbaikan
// pecundang lolos dari mapPgError (hanya 23P01 -> 409) sebagai 500 mentah,
// karena insertRoomReservation berjalan di dalam transaksi publishEvent yang
// sudah dibatalkan Postgres. Setelah perbaikan (40P01 -> 409 di
// insertRoomReservation): tiap pasangan HARUS berakhir tepat 1 sukses +
// 1x 409 CONFLICT_DETECTED, tidak pernah 500.
// Pola meniru security.test.ts EXCLUDE (Promise.allSettled + hitung
// fulfilled / rejected-409). Draft dibuat berurutan dulu (draft tidak
// memblokir ruangan); yang diparalelkan hanya publish-nya. Slot tiap
// pasangan dipisah tanggal; fixture di-ensure ulang tiap pasangan.
// ISOLASI ANTAR-RUN: ruangan dibuat BARU per run (UUID acak) — file ini
// ikut dieksekusi harness penuh yang mungkin jalan paralel, dan dua run
// pada ruangan + slot yang sama akan saling meng-409.
import { describe, expect, test } from 'bun:test'
import { getSql, pingDb } from '../../core/db'
import { AppError } from '../../errors'
import { createEvent, publishEvent, type Actor } from './service'

const PANITIA_USER_ID = 'f5f5f5f5-f5f5-45f5-85f5-f5f5f5f5f5f5'
// Ruangan KHUSUS run ini (bukan LAB seed) — isolasi antar-run paralel.
const ROOM_ID = crypto.randomUUID()
const ROOM_KODE = `F5-${ROOM_ID.slice(0, 8)}`

// Slot uji: 2027-06-07..12 (di luar tanggal fixture file test lain).
const TANGGAL_AWAL = '2027-06-07'
const PAIRS = 6

const ACTOR: Actor = {
  userId: PANITIA_USER_ID,
  nama: 'Panitia Uji F5',
  roles: ['panitia_event'],
  roleAktif: 'panitia_event',
}

const dbAvailable = await pingDb()
let canRun = false
if (dbAvailable) {
  try {
    const sql = getSql()
    const [t] = await sql`SELECT to_regclass('room_reservations') AS t`
    canRun = (t as { t: string | null }).t !== null
  } catch {
    canRun = false
  }
}
if (!canRun) console.log('[event.publish-parallel-40p01] DB/skema belum siap — test di-SKIP.')

async function ensureFixtures(): Promise<void> {
  const sql = getSql()
  const NO_LOGIN = 'TEST-FIXTURE-NO-LOGIN'
  await sql`INSERT INTO users (id, nama, email, password_hash, role_aktif) VALUES
    (${PANITIA_USER_ID}, 'Panitia Uji F5', 'panitia-f5-fixture@demo.pnj.ac.id', ${NO_LOGIN}, 'panitia_event')
    ON CONFLICT (email) DO NOTHING`
  await sql`INSERT INTO pengguna_peran (user_id, role, aktif) VALUES
    (${PANITIA_USER_ID}, 'panitia_event', TRUE)
    ON CONFLICT DO NOTHING`
  await sql`INSERT INTO fasilitas (id, kode, nama, jenis, gedung, kapasitas, status) VALUES
    (${ROOM_ID}, ${ROOM_KODE}, 'Ruang Uji Paralel F5', 'ruang_kelas', 'Gedung TI', 30, 'tersedia')
    ON CONFLICT (kode) DO NOTHING`
}

function addDays(isoDate: string, n: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

describe('F5 — 40P01 publish event paralel -> 1 sukses + 1x 409 (bukan 500)', () => {
  test.skipIf(!canRun)('6 pasangan paralel, slot berbeda per pasangan', async () => {
    const sql = getSql()
    const createdIds: string[] = []
    try {
      for (let i = 0; i < PAIRS; i++) {
        await ensureFixtures()
        const tanggal = addDays(TANGGAL_AWAL, i)
        // Draft berurutan (tidak memblokir ruangan) — baru publish yang paralel.
        const draftA = await createEvent(ACTOR, {
          judul: `Uji Paralel F5 A-${i}`,
          ruanganId: ROOM_ID,
          tanggal,
          jamMulai: '08:00',
          jamSelesai: '10:00',
          kuota: 10,
        })
        const draftB = await createEvent(ACTOR, {
          judul: `Uji Paralel F5 B-${i}`,
          ruanganId: ROOM_ID,
          tanggal,
          jamMulai: '08:00',
          jamSelesai: '10:00',
          kuota: 10,
        })
        createdIds.push(draftA.id, draftB.id)
        const results = await Promise.allSettled([
          publishEvent(ACTOR, draftA.id),
          publishEvent(ACTOR, draftB.id),
        ])
        const ok = results.filter((r) => r.status === 'fulfilled')
        const conflicts = results.filter(
          (r) =>
            r.status === 'rejected' &&
            (r.reason as AppError)?.status === 409 &&
            (r.reason as AppError)?.code === 'CONFLICT_DETECTED',
        )
        const serverErrors = results.filter(
          (r) => r.status === 'rejected' && (r.reason as AppError)?.status !== 409,
        )
        expect(serverErrors, `pasangan ${i} (${tanggal}): tidak boleh ada error non-409`).toEqual([])
        expect(ok.length, `pasangan ${i} (${tanggal}): tepat 1 sukses`).toBe(1)
        expect(conflicts.length, `pasangan ${i} (${tanggal}): tepat 1x 409`).toBe(1)
      }
    } finally {
      // Bersihkan HANYA event uji run ini (reservasi ikut CASCADE).
      for (const id of createdIds) {
        await sql`DELETE FROM event WHERE id = ${id}`
      }
      await sql`DELETE FROM fasilitas WHERE id = ${ROOM_ID}`
    }
  })
})
