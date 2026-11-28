// SuperPNJ — Modul B Fasilitas — regresi deadlock 40P01 (F5, 26 Nov 2026).
// Dua pengajuan peminjaman paralel berebut slot yang sama bisa deadlock di
// GiST EXCLUDE (terukur F1: ~7% pasangan paralel, 10/150) — sebelum perbaikan
// pecundang lolos dari mapPgError (hanya 23P01 -> 409) sebagai 500 mentah.
// Setelah perbaikan (retry transaksi 3x + terminal 409 di createPeminjaman):
// tiap pasangan HARUS berakhir tepat 1 sukses + 1x 409 CONFLICT_DETECTED,
// tidak pernah 500.
// Pola meniru security.test.ts EXCLUDE (Promise.allSettled + hitung
// fulfilled / rejected-409). Slot tiap pasangan dipisah tanggal supaya
// pasangan tidak saling mengganggu; fixture di-ensure ulang tiap pasangan
// (harness file lain boleh me-reset test-DB di tengah jalan).
// ISOLASI ANTAR-RUN: ruangan dibuat BARU per run (UUID acak) — file ini
// ikut dieksekusi harness penuh yang mungkin jalan paralel, dan dua run
// pada ruangan + slot yang sama akan saling meng-409 (ditemukan 26 Nov
// 2026: run paralel file ini saling mengunci slot 2027-06-06).
import { describe, expect, test } from 'bun:test'
import { getSql, pingDb } from '../../core/db'
import { AppError } from '../../errors'
import { facilityService } from './service'

const MHS_USER_ID = '22222222-2222-4222-8222-222222222222'
const MHS2_USER_ID = 'e2e2e2e2-e2e2-42e2-82e2-e2e2e2e2e2e2'
const KELAS_ID = '55555555-5555-4555-8555-555555555555'
// Ruangan KHUSUS run ini (bukan LAB seed) — isolasi antar-run paralel.
const ROOM_ID = crypto.randomUUID()
const ROOM_KODE = `F5-${ROOM_ID.slice(0, 8)}`

// Slot uji: 2027-06-07..12 (di luar tanggal fixture file test lain).
const TANGGAL_AWAL = '2027-06-07'
const PAIRS = 6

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
if (!canRun) console.log('[facility.parallel-40p01] DB/skema belum siap — test di-SKIP.')

async function ensureFixtures(): Promise<void> {
  const sql = getSql()
  const NO_LOGIN = 'TEST-FIXTURE-NO-LOGIN'
  await sql`INSERT INTO users (id, nama, email, password_hash, role_aktif) VALUES
    (${MHS_USER_ID}, 'Demo Mahasiswa', 'mahasiswa@demo.pnj.ac.id', ${NO_LOGIN}, 'mahasiswa'),
    (${MHS2_USER_ID}, 'Fixture Mahasiswa 2', 'mahasiswa-2-fixture@demo.pnj.ac.id', ${NO_LOGIN}, 'mahasiswa')
    ON CONFLICT (email) DO NOTHING`
  await sql`INSERT INTO pengguna_peran (user_id, role, aktif) VALUES
    (${MHS_USER_ID}, 'mahasiswa', TRUE),
    (${MHS2_USER_ID}, 'mahasiswa', TRUE)
    ON CONFLICT DO NOTHING`
  await sql`INSERT INTO kelas (id, nama, prodi, angkatan) VALUES
    (${KELAS_ID}, 'TI-1A', 'Teknik Informatika', 2026)
    ON CONFLICT DO NOTHING`
  await sql`INSERT INTO fasilitas (id, kode, nama, jenis, gedung, kapasitas, status) VALUES
    (${ROOM_ID}, ${ROOM_KODE}, 'Ruang Uji Paralel F5', 'ruang_kelas', 'Gedung TI', 30, 'tersedia')
    ON CONFLICT (kode) DO NOTHING`
  // NIM 23010002 TIDAK dipakai lagi: seed (dfaa14e) memberikannya ke
  // Demo Pengurus Ormawa -> ON CONFLICT (nim) no-op, MHS2 tanpa baris
  // mahasiswa, B05 404. 23010099 bebas.
  await sql`INSERT INTO mahasiswa (user_id, nim, prodi, kelas_id, angkatan) VALUES
    (${MHS_USER_ID}, '23010001', 'Teknik Informatika', ${KELAS_ID}, 2026),
    (${MHS2_USER_ID}, '23010099', 'Teknik Informatika', ${KELAS_ID}, 2026)
    ON CONFLICT (nim) DO NOTHING`
}

function addDays(isoDate: string, n: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

describe('F5 — 40P01 peminjaman paralel -> 1 sukses + 1x 409 (bukan 500)', () => {
  test.skipIf(!canRun)('6 pasangan paralel, slot berbeda per pasangan', async () => {
    const sql = getSql()
    try {
      for (let i = 0; i < PAIRS; i++) {
        await ensureFixtures()
        const tanggal = addDays(TANGGAL_AWAL, i)
        const body = (fasilitas_id: string) => ({
          fasilitas_id,
          tanggal,
          jam_mulai: '08:00',
          jam_selesai: '10:00',
          keperluan: 'Uji paralel F5',
          jumlah_orang: 5,
        })
        const results = await Promise.allSettled([
          facilityService.createPeminjaman(
            { userId: MHS_USER_ID, activeRole: 'mahasiswa' },
            body(ROOM_ID),
          ),
          facilityService.createPeminjaman(
            { userId: MHS2_USER_ID, activeRole: 'mahasiswa' },
            body(ROOM_ID),
          ),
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
      // Bersihkan HANYA slot uji run ini (reservasi ikut CASCADE).
      await sql`DELETE FROM peminjaman WHERE fasilitas_id = ${ROOM_ID} AND tanggal >= ${TANGGAL_AWAL} AND tanggal < ${addDays(TANGGAL_AWAL, PAIRS)}`
      await sql`DELETE FROM fasilitas WHERE id = ${ROOM_ID}`
    }
  })
})
