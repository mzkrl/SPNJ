// SuperPNJ — scripts/spike-exclude.ts — Gate 2 spike test (E-02, S-7).
// 2 booking tumpang tindih paralel -> tepat 1x sukses (201-setara) + 1x 23P01.
// Dijalankan dari ROOT: `bun scripts/spike-exclude.ts` (butuh DATABASE_URL
// + tabel room_reservations + 1 baris fasilitas + 1 baris class_sessions).
// Keluar 0 bila lolos. Prasyarat: migrasi 002 sudah jalan; seed sudah jalan.
// CATATAN RESOLUSI PAKET (diperbaiki 25 Nov 2026): script ini di-import dari
// root, jadi `postgres` HARUS ada di root node_modules — karena itu `postgres`
// ditambahkan ke devDependencies package.json root (versi SAMA dengan
// apps/backend: 3.4.7). JANGAN hapus dep itu selama script ini di root.
import postgres from 'postgres'

const sql = postgres(Bun.env.DATABASE_URL ?? '', { max: 2 })

const [room] = await sql`SELECT id FROM fasilitas LIMIT 1`
if (!room) {
  console.error('GAGAL: tabel fasilitas kosong — seed dulu (db/seed.sql)')
  process.exit(1)
}

// SATU FK WAJIB diisi (diperbaiki 25 Nov 2026): room_reservations punya
// CHECK (num_nonnulls(peminjaman_id, event_id, class_session_id) = 1) —
// INSERT tanpa FK gagal 23514 (CHECK) duluan, BUKAN 23P01 (EXCLUDE),
// sehingga gate ini tidak pernah menguji EXCLUDE. Pakai satu
// class_session_id dari seed (jadwal kuliah yang sudah ada).
const [session] = await sql`SELECT id FROM class_sessions LIMIT 1`
if (!session) {
  console.error('GAGAL: tabel class_sessions kosong — seed dulu (db/seed.sql)')
  process.exit(1)
}
const classSessionId = session.id as string

const start = new Date('2026-11-28T08:00:00+07:00')
const end = new Date('2026-11-28T10:00:00+07:00')

async function tryInsert() {
  try {
    await sql`
      INSERT INTO room_reservations (room_id, start_at, end_at, status, class_session_id)
      VALUES (${room.id}, ${start.toISOString()}, ${end.toISOString()}, 'menunggu', ${classSessionId})`
    return 'ok'
  } catch (e) {
    const code = (e as { code?: string })?.code
    return code === '23P01' ? 'conflict' : `error:${code ?? 'unknown'}`
  }
}

const [a, b] = await Promise.all([tryInsert(), tryInsert()])
console.log('Paralel 1:', a, '| Paralel 2:', b)

// Booking bersebelahan (10:00-11:00 & 11:00-12:00) harus KEDUANYA sukses ('[)').
const adj1 = await tryInsertAdjacent('2026-11-28T10:00:00+07:00', '2026-11-28T11:00:00+07:00')
const adj2 = await tryInsertAdjacent('2026-11-28T11:00:00+07:00', '2026-11-28T12:00:00+07:00')
console.log('Bersebelahan 10-11:', adj1, '| 11-12:', adj2)

async function tryInsertAdjacent(s: string, e: string) {
  try {
    await sql`
      INSERT INTO room_reservations (room_id, start_at, end_at, status, class_session_id)
      VALUES (${room.id}, ${new Date(s).toISOString()}, ${new Date(e).toISOString()}, 'menunggu', ${classSessionId})`
    return 'ok'
  } catch (err) {
    return `error:${(err as { code?: string })?.code ?? 'unknown'}`
  }
}

// Bersihkan baris uji (jangan kotori data demo).
await sql`DELETE FROM room_reservations WHERE room_id = ${room.id} AND start_at >= '2026-11-28'::timestamptz`
await sql.end()

const overlapOk = (a === 'ok' && b === 'conflict') || (a === 'conflict' && b === 'ok')
if (overlapOk && adj1 === 'ok' && adj2 === 'ok') {
  console.log('LOLOS: 1 sukses + 1 konflik (23P01), booking bersebelahan keduanya sukses')
  process.exit(0)
}
console.error('GAGAL: hasil tidak sesuai harapan — cek EXCLUDE + btree_gist')
process.exit(1)
