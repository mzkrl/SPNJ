// SuperPNJ — core/reservations.ts — SATU-SATUNYA kontrak cek bentrok (D-5).
// Satu tabel `room_reservations` + SATU EXCLUDE constraint (bukan per modul).
// Alasan: EXCLUDE USING gist hanya bekerja di dalam satu tabel — constraint
// per modul tidak bisa menangkap peminjaman yang bentrok dengan kelas/event.
// Desain FK (penyempurnaan Gemini): 3 kolom FK nullable + CHECK
// num_nonnulls(...) = 1 (lebih aman dari source_type + source_id polimorfik —
// ON DELETE CASCADE jalan).
//
// K-02 (dosen boleh ubah jadwal): jadwal kuliah itu pola mingguan berulang,
// sedangkan tstzrange butuh timestamp konkret -> tiap pertemuan dimaterialisasi
// sebagai baris bertanggal di `class_sessions` (16 pertemuan / min. 4 minggu
// ke depan) + satu `room_reservations` per pertemuan.
// Self-conflict saat geser jam: UPDATE di tempat, ATAU DELETE lalu INSERT
// dalam SATU transaksi (jangan INSERT dulu — bentrok dengan diri sendiri -> 23P01).

import { getSql } from './db'
import { mapPgError, roomConflict } from '../errors'

export type ReservationSource = 'peminjaman' | 'event' | 'class_session'

export interface ReservationInput {
  roomId: string
  startAt: Date
  endAt: Date
  status?: 'menunggu' | 'disetujui'
  peminjamanId?: string | null
  eventId?: string | null
  classSessionId?: string | null
}

/** INSERT satu slot reservasi. Lempar AppError 409 (CONFLICT_DETECTED) bila bentrok.
 *
 * Deadlock 40P01 (F1, 26 Nov 2026): dua INSERT paralel ke slot yang sama bisa
 * deadlock di GiST EXCLUDE — Postgres membatalkan salah satu dengan 40P01,
 * BUKAN 23P01 (terukur: ~7% pasangan paralel, 10/150). Tanpa penanganan,
 * pecundang lolos dari mapPgError (hanya 23P01 -> 409) sebagai 500 mentah dan
 * test paralel EXCLUDE jadi flaky. Perilaku bisnis TIDAK berubah: INSERT ini
 * satu statement autocommit — percobaan yang deadlock tidak menyimpan apa pun,
 * jadi aman diulang. Setelah backoff singkat pemenang sudah commit dan
 * percobaan ulang mendapat 23P01 -> 409 yang benar; bila 3x tetap deadlock,
 * slot sedang diperebutkan penulis lain -> 409. */
export async function createReservation(input: ReservationInput): Promise<string> {
  const sql = getSql()
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const [row] = await sql`
        INSERT INTO room_reservations (room_id, start_at, end_at, status, peminjaman_id, event_id, class_session_id)
        VALUES (${input.roomId}, ${input.startAt.toISOString()}, ${input.endAt.toISOString()},
                ${input.status ?? 'menunggu'}, ${input.peminjamanId ?? null}, ${input.eventId ?? null}, ${input.classSessionId ?? null})
        RETURNING id`
      return row.id as string
    } catch (e) {
      const code = (e as { code?: string })?.code
      if (code === '40P01' && attempt < 2) {
        await new Promise((r) => setTimeout(r, 25 * (attempt + 1)))
        continue
      }
      if (code === '40P01') throw roomConflict()
      throw mapPgError(e)
    }
  }
  throw new Error('createReservation: percobaan habis tanpa hasil')
}

/**
 * Reschedule satu class_session (K-02): DELETE slot lama lalu INSERT slot baru
 * dalam SATU transaksi. Bila satu pertemuan baru bentrok (23P01), SELURUH
 * transaksi rollback dan jadwal lama utuh.
 */
export async function rescheduleClassSession(
  classSessionId: string,
  newSlots: Array<{ roomId: string; startAt: Date; endAt: Date }>,
): Promise<void> {
  const sql = getSql()
  await sql.begin(async (tx) => {
    await tx`DELETE FROM room_reservations WHERE class_session_id = ${classSessionId}`
    for (const s of newSlots) {
      await tx`
        INSERT INTO room_reservations (room_id, start_at, end_at, status, class_session_id)
        VALUES (${s.roomId}, ${s.startAt.toISOString()}, ${s.endAt.toISOString()}, 'disetujui', ${classSessionId})`
    }
  })
}
