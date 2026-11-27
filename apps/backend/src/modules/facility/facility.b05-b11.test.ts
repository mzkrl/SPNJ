// SuperPNJ — Modul B Fasilitas — B05 idempotency klaim-dalam-tx + B11 audit
// maintenance (putaran 9, MEDIUM-1 + LOW-2).
//
// MEDIUM-1: klaim Idempotency-Key DI DALAM transaksi yang sama dengan INSERT
// peminjaman (pola C102). Dua request paralel key sama + fasilitas/tanggal
// BERBEDA harus berakhir 1 baris + keduanya 201 id sama — pola lama (Map
// in-memory + idemPut pasca-commit) membiarkan keduanya INSERT sukses karena
// EXCLUDE room_reservations tidak menangkap slot berbeda. Key sama + slot
// SAMA tetap 1 baris (tidak pecah).
//
// LOW-2: createMaintenance menulis audit MAINTENANCE_CREATED (entitas
// jadwal_maintenance) dalam tx yang sama dengan INSERT jadwal.
//
// Fasilitas dibuat BARU per run (UUID acak, pola facility.parallel-40p01) +
// tanggal di luar fixture file test lain — isolasi antar-run paralel.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { getSql } from '../../core/db'
import {
  MHS_USER_ID,
  PENGELOLA_USER_ID,
  buatMaintenance,
  buatPeminjaman,
  cleanupSessionTokens,
  sessionCookie,
  skipDb,
  uuid,
} from './facility.helpers.test'

const FAC_A_ID = crypto.randomUUID()
const FAC_B_ID = crypto.randomUUID()
const FAC_A_KODE = `B05-${FAC_A_ID.slice(0, 8)}`
const FAC_B_KODE = `B05-${FAC_B_ID.slice(0, 8)}`

// Slot uji (di luar tanggal fixture file test lain).
const TGL_A = '2027-06-20'
const TGL_B = '2027-06-21'
const TGL_SAMA = '2027-06-22'
const TGL_MAINT = '2027-06-23'

let mhsCookie = ''
let pengelolaCookie = ''

async function ensureFacilities(): Promise<void> {
  const sql = getSql()
  await sql`INSERT INTO fasilitas (id, kode, nama, jenis, gedung, kapasitas, status) VALUES
    (${FAC_A_ID}, ${FAC_A_KODE}, 'Ruang Uji B05 A', 'ruang_kelas', 'Gedung TI', 30, 'tersedia'),
    (${FAC_B_ID}, ${FAC_B_KODE}, 'Ruang Uji B05 B', 'ruang_kelas', 'Gedung TI', 30, 'tersedia')
    ON CONFLICT (kode) DO NOTHING`
}

async function countPeminjamanSlot(
  fasilitasId: string,
  tanggal: string,
  jamMulai: string,
  jamSelesai: string,
): Promise<number> {
  const sql = getSql()
  const rows = (await sql`SELECT count(*)::int AS n FROM peminjaman
    WHERE fasilitas_id = ${fasilitasId} AND tanggal = ${tanggal}
      AND jam_mulai = ${jamMulai} AND jam_selesai = ${jamSelesai}`) as Array<{ n: number }>
  return rows[0]?.n ?? 0
}

beforeAll(async () => {
  if (skipDb) return
  await ensureFacilities()
  mhsCookie = await sessionCookie(MHS_USER_ID, 'mahasiswa')
  pengelolaCookie = await sessionCookie(PENGELOLA_USER_ID, 'pengelola_fasilitas')
})

afterAll(async () => {
  try {
    const sql = getSql()
    await sql`DELETE FROM peminjaman WHERE fasilitas_id IN (${FAC_A_ID}, ${FAC_B_ID})`
    await sql`DELETE FROM jadwal_maintenance WHERE fasilitas_id IN (${FAC_A_ID}, ${FAC_B_ID})`
    await sql`DELETE FROM fasilitas WHERE id IN (${FAC_A_ID}, ${FAC_B_ID})`
  } catch {
    // best-effort
  }
  await cleanupSessionTokens([mhsCookie, pengelolaCookie])
})

describe('B05 — Idempotency-Key paralel, klaim dalam tx (putaran 9, MEDIUM-1)', () => {
  test.skipIf(skipDb)(
    'key sama + fasilitas/tanggal BERBEDA paralel -> 1 baris, keduanya 201 id sama',
    async () => {
      const key = uuid()
      const keperluan = `Uji B05 paralel beda slot (${key})`
      const [r1, r2] = await Promise.all([
        buatPeminjaman(
          mhsCookie,
          {
            fasilitas_id: FAC_A_ID,
            tanggal: TGL_A,
            jam_mulai: '08:00',
            jam_selesai: '10:00',
            keperluan,
            jumlah_orang: 5,
          },
          key,
        ),
        buatPeminjaman(
          mhsCookie,
          {
            fasilitas_id: FAC_B_ID,
            tanggal: TGL_B,
            jam_mulai: '08:00',
            jam_selesai: '10:00',
            keperluan,
            jumlah_orang: 5,
          },
          key,
        ),
      ])
      expect(r1.status).toBe(201)
      expect(r2.status).toBe(201)
      const id1 = (r1.body as { data?: { id?: string } })?.data?.id
      const id2 = (r2.body as { data?: { id?: string } })?.data?.id
      expect(typeof id1).toBe('string')
      expect(id2).toBe(id1)
      // Hanya SATU baris peminjaman untuk kedua slot (pola lama: 2 baris —
      // EXCLUDE tidak menangkap slot berbeda).
      expect(
        (await countPeminjamanSlot(FAC_A_ID, TGL_A, '08:00', '10:00')) +
          (await countPeminjamanSlot(FAC_B_ID, TGL_B, '08:00', '10:00')),
      ).toBe(1)
      // Replay mengembalikan hasil pertama seutuhnya (fasilitas + tanggal
      // pemenang, bukan campuran request kedua).
      const d1 = (r1.body as { data?: { fasilitas_id?: string; tanggal?: string } })?.data
      if (d1?.fasilitas_id === FAC_A_ID) expect(d1?.tanggal).toBe(TGL_A)
      else expect(d1?.tanggal).toBe(TGL_B)
    },
  )

  test.skipIf(skipDb)(
    'key sama + slot SAMA paralel -> 1 baris, keduanya 201 id sama (tidak pecah)',
    async () => {
      const key = uuid()
      const body = {
        fasilitas_id: FAC_A_ID,
        tanggal: TGL_SAMA,
        jam_mulai: '08:00',
        jam_selesai: '10:00',
        keperluan: `Uji B05 paralel slot sama (${key})`,
        jumlah_orang: 5,
      }
      const [r1, r2] = await Promise.all([
        buatPeminjaman(mhsCookie, body, key),
        buatPeminjaman(mhsCookie, body, key),
      ])
      expect(r1.status).toBe(201)
      expect(r2.status).toBe(201)
      const id1 = (r1.body as { data?: { id?: string } })?.data?.id
      const id2 = (r2.body as { data?: { id?: string } })?.data?.id
      expect(typeof id1).toBe('string')
      expect(id2).toBe(id1)
      expect(await countPeminjamanSlot(FAC_A_ID, TGL_SAMA, '08:00', '10:00')).toBe(1)
    },
  )

  test.skipIf(skipDb)('key sama sekuensial (bukan paralel) -> hasil pertama, 1 baris', async () => {
    const key = uuid()
    const first = await buatPeminjaman(
      mhsCookie,
      {
        fasilitas_id: FAC_A_ID,
        tanggal: TGL_SAMA,
        jam_mulai: '13:00',
        jam_selesai: '15:00',
        keperluan: `Uji B05 sekuensial (${key})`,
        jumlah_orang: 5,
      },
      key,
    )
    expect(first.status).toBe(201)
    const second = await buatPeminjaman(
      mhsCookie,
      {
        fasilitas_id: FAC_B_ID,
        tanggal: TGL_B,
        jam_mulai: '13:00',
        jam_selesai: '15:00',
        keperluan: `Uji B05 sekuensial — slot lain (${key})`,
        jumlah_orang: 5,
      },
      key,
    )
    expect(second.status).toBe(201)
    expect((second.body as { data?: { id?: string } })?.data?.id).toBe(
      (first.body as { data?: { id?: string } })?.data?.id,
    )
    expect((await countPeminjamanSlot(FAC_A_ID, TGL_SAMA, '13:00', '15:00')) + (await countPeminjamanSlot(FAC_B_ID, TGL_B, '13:00', '15:00'))).toBe(1)
  })
})

describe('B11 — createMaintenance menulis audit (putaran 9, LOW-2)', () => {
  test.skipIf(skipDb)('createMaintenance -> 1 baris audit MAINTENANCE_CREATED + entitas + aktor benar', async () => {
    const { status, body } = await buatMaintenance(pengelolaCookie, FAC_A_ID, {
      tanggal: TGL_MAINT,
      jam_mulai: '08:00',
      jam_selesai: '09:00',
      alasan: 'Uji audit maintenance putaran 9',
    })
    expect(status).toBe(201)
    const id = (body as { data?: { id?: string } })?.data?.id
    expect(typeof id).toBe('string')
    if (typeof id !== 'string') throw new Error('maintenance id tidak ada di respons 201')
    const sql = getSql()
    const rows = (await sql`SELECT aksi, entitas, aktor_id, modul, sesudah FROM audit_log
      WHERE entitas_id = ${id}`) as unknown as Array<{
      aksi: string
      entitas: string
      aktor_id: string
      modul: string
      sesudah: Record<string, unknown> | null
    }>
    expect(rows.length).toBe(1)
    expect(rows[0]?.aksi).toBe('MAINTENANCE_CREATED')
    expect(rows[0]?.entitas).toBe('jadwal_maintenance')
    expect(rows[0]?.aktor_id).toBe(PENGELOLA_USER_ID)
    expect(rows[0]?.modul).toBe('facility')
    // `sesudah` JSONB bisa kembali sebagai string (pola complaint.test.ts:
    // JSON.stringify dulu) — parse bila perlu, lalu cek isi meta.
    const sesudahRaw = rows[0]?.sesudah as unknown
    const sesudah =
      typeof sesudahRaw === 'string' ? (JSON.parse(sesudahRaw) as Record<string, unknown>) : (sesudahRaw as Record<string, unknown> | null)
    expect(sesudah?.fasilitas_id).toBe(FAC_A_ID)
    expect(sesudah?.alasan).toBe('Uji audit maintenance putaran 9')
  })
})
