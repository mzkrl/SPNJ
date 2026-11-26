// SuperPNJ — Modul A Akademik — regresi deadlock 40P01 (F5, 26 Nov 2026).
// Dua pembuatan jadwal paralel (kelas berbeda, ruangan + hari + jam sama)
// berebut slot yang sama — tiap jadwal mematerialisasi 16 pertemuan, jadi
// ada 16 INSERT room_reservations berurutan per transaksi dan peluang
// deadlock GiST EXCLUDE jauh lebih besar daripada satu INSERT (F1: ~7%
// per pasangan satu-INSERT). Sebelum perbaikan pecundang lolos dari
// mapMutationError (hanya 23P01 -> 409) sebagai 500 mentah. Setelah
// perbaikan (40P01 -> 409 di mapMutationError): tiap pasangan HARUS berakhir
// tepat 1 sukses + 1x 409 CONFLICT_DETECTED, tidak pernah 500.
// Pola meniru security.test.ts EXCLUDE (Promise.allSettled + hitung
// fulfilled / rejected-409). Pasangan dipisah JAM (bukan tanggal —
// materialisasi 16 minggu membuat rentang tanggal pasangan saling
// tumpang tindih); kelas dipisah per sisi pasangan supaya cek duplikat
// pola-jadwal (per kelas) tidak ikut campur — yang diuji murni EXCLUDE.
// Fixture di-ensure ulang tiap pasangan.
// ISOLASI ANTAR-RUN: ruangan + kedua kelas dibuat BARU per run (UUID acak)
// — file ini ikut dieksekusi harness penuh yang mungkin jalan paralel; cek
// duplikat pola-jadwal (per kelas+hari+jam) dan EXCLUDE (per ruangan) akan
// saling meng-409 antar-run bila memakai fixture seed yang sama.
import { describe, expect, test } from 'bun:test'
import { getSql, pingDb } from '../../core/db'
import { AppError } from '../../errors'
import { createJadwal, type AcademicActor } from './service'

const ADMIN_USER_ID = 'a0a0a0a0-a0a0-40a0-80a0-a0a0a0a0a0a0'
const DOSEN_USER_ID = '33333333-3333-4333-8333-333333333333'
const MATKUL_ID = '88888888-8888-4888-8888-888888888888'
// Ruangan + kelas KHUSUS run ini — isolasi antar-run paralel.
const ROOM_ID = crypto.randomUUID()
const ROOM_KODE = `F5-${ROOM_ID.slice(0, 8)}`
const KELAS_A_ID = crypto.randomUUID()
const KELAS_B_ID = crypto.randomUUID()

// 2027-06-07 adalah Senin; semua pasangan memakai tanggalMulai yang sama
// (16 pertemuan mingguan) tapi JAM berbeda supaya tidak saling mengganggu.
const TANGGAL_MULAI = '2027-06-07'
const JAM_SLOTS: Array<[string, string]> = [
  ['08:00', '10:00'],
  ['10:00', '12:00'],
  ['13:00', '15:00'],
  ['15:00', '17:00'],
]

const ACTOR: AcademicActor = { id: ADMIN_USER_ID, nama: 'Fixture Admin', role: 'admin_jurusan' }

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
if (!canRun) console.log('[academic.parallel-40p01] DB/skema belum siap — test di-SKIP.')

async function ensureFixtures(): Promise<void> {
  const sql = getSql()
  const NO_LOGIN = 'TEST-FIXTURE-NO-LOGIN'
  await sql`INSERT INTO users (id, nama, email, password_hash, role_aktif) VALUES
    (${ADMIN_USER_ID}, 'Fixture Admin Jurusan', 'admin-jurusan-fixture@demo.pnj.ac.id', ${NO_LOGIN}, 'admin_jurusan'),
    (${DOSEN_USER_ID}, 'Demo Dosen', 'dosen@demo.pnj.ac.id', ${NO_LOGIN}, 'dosen')
    ON CONFLICT (email) DO NOTHING`
  await sql`INSERT INTO pengguna_peran (user_id, role, aktif) VALUES
    (${ADMIN_USER_ID}, 'admin_jurusan', TRUE),
    (${DOSEN_USER_ID}, 'dosen', TRUE)
    ON CONFLICT DO NOTHING`
  await sql`INSERT INTO kelas (id, nama, prodi, angkatan) VALUES
    (${KELAS_A_ID}, ${`F5-A-${KELAS_A_ID.slice(0, 8)}`}, 'Teknik Informatika', 2026),
    (${KELAS_B_ID}, ${`F5-B-${KELAS_B_ID.slice(0, 8)}`}, 'Teknik Informatika', 2026)
    ON CONFLICT DO NOTHING`
  await sql`INSERT INTO mata_kuliah (id, kode, nama, sks, semester, prodi) VALUES
    (${MATKUL_ID}, 'TI101', 'Pemrograman Web', 3, 1, 'Teknik Informatika')
    ON CONFLICT DO NOTHING`
  await sql`INSERT INTO fasilitas (id, kode, nama, jenis, gedung, kapasitas, status) VALUES
    (${ROOM_ID}, ${ROOM_KODE}, 'Ruang Uji Paralel F5', 'ruang_kelas', 'Gedung TI', 30, 'tersedia')
    ON CONFLICT (kode) DO NOTHING`
  await sql`INSERT INTO dosen (user_id, nidn, prodi, bidang) VALUES
    (${DOSEN_USER_ID}, '0001018001', 'Teknik Informatika', 'Pemrograman Web')
    ON CONFLICT (nidn) DO NOTHING`
}

describe('F5 — 40P01 buat jadwal paralel -> 1 sukses + 1x 409 (bukan 500)', () => {
  test.skipIf(!canRun)('4 pasangan paralel, jam berbeda per pasangan', async () => {
    const sql = getSql()
    const createdIds: string[] = []
    try {
      for (let i = 0; i < JAM_SLOTS.length; i++) {
        await ensureFixtures()
        // dosenId yang diminta createJadwal adalah dosen.id (PK baris),
        // BUKAN user_id — resolve dinamis (seed memakai ffffffff-...,
        // insert fixture memakai UUID generate).
        const [dosenRow] = await sql<Array<{ id: string }>>`
          SELECT id FROM dosen WHERE user_id = ${DOSEN_USER_ID} LIMIT 1`
        const dosenId = dosenRow?.id
        if (!dosenId) throw new Error('Fixture dosen tidak ditemukan setelah ensureFixtures')
        const [jamMulai, jamSelesai] = JAM_SLOTS[i]
        const input = (kelasId: string) => ({
          kelasId,
          mataKuliahId: MATKUL_ID,
          dosenId,
          ruanganId: ROOM_ID,
          hari: 'Senin',
          jamMulai,
          jamSelesai,
          pekan: 'setiap_minggu',
          tanggalMulai: TANGGAL_MULAI,
        })
        const results = await Promise.allSettled([
          createJadwal(sql, ACTOR, input(KELAS_A_ID)),
          createJadwal(sql, ACTOR, input(KELAS_B_ID)),
        ])
        for (const r of results) {
          if (r.status === 'fulfilled') createdIds.push(r.value.data.id)
        }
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
        expect(serverErrors, `pasangan ${i} (${jamMulai}-${jamSelesai}): tidak boleh ada error non-409`).toEqual([])
        expect(ok.length, `pasangan ${i} (${jamMulai}-${jamSelesai}): tepat 1 sukses`).toBe(1)
        expect(conflicts.length, `pasangan ${i} (${jamMulai}-${jamSelesai}): tepat 1x 409`).toBe(1)
      }
    } finally {
      // Bersihkan HANYA jadwal + fixture run ini (sesi + reservasi ikut CASCADE).
      for (const id of createdIds) {
        await sql`DELETE FROM jadwal_kuliah WHERE id = ${id}`
      }
      await sql`DELETE FROM kelas WHERE id IN (${KELAS_A_ID}, ${KELAS_B_ID})`
      await sql`DELETE FROM fasilitas WHERE id = ${ROOM_ID}`
    }
  })
})
