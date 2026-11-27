// SuperPNJ — scripts/test-fixtures.ts — HARNESS test-DB untuk test kontrak HTTP.
// Dibangun rekonsiliasi 25 Nov 2026 (item §14.2). BUKAN seed demo (db/seed.sql
// itu data demo MINIMAL untuk juri); ini fixture LENGKAP yang dibutuhkan test
// kontrak academic (A01–A11 + S02), event (E01–E14), organization (D01–D14),
// facility (B01–B03, sebagian) + complaint (login via API).
//
// CARA PAKAI (dari sprint0/):
//   bash scripts/test-with-fixtures.sh [path test...]   # reset + seed + jalankan bun test
//   DATABASE_URL=postgres://superpnj_test:superpnj_test@127.0.0.1:5434/superpnj_test \
//     bun scripts/test-fixtures.ts                     # hanya reset + cetak export
//
// KELUARAN: script ini mencetak HANYA baris `export NAMA=nilai` ke STDOUT
// (supaya `eval "$(bun scripts/test-fixtures.ts)"` bekerja); semua progres
// ke STDERR. Jangan print apa pun selain export ke stdout.
//
// APA YANG DILAKUKAN (berurutan, idempotent — aman dijalankan ulang):
//   1. RESET: TRUNCATE semua tabel data (CASCADE, peran OWNER via
//      MIGRATION_DATABASE_URL — lihat guard di bawah). TRUNCATE dipilih bukan
//      DELETE karena trigger immutable T-01–T-03 menolak DELETE baris untuk
//      siapa pun dan peran test tidak punya hak di audit_log; TRUNCATE tidak
//      memicu trigger baris.
//      PENGECUALIAN (putaran 7, migrasi 016): audit_log TIDAK di-TRUNCATE
//      lagi — trigger audit_no_truncate sejak 016 menolak TRUNCATE untuk
//      SIAPA PUN termasuk owner, jadi reset yang memuatnya akan DITOLAK.
//      audit_log tanpa FK pasca-014, jadi CASCADE tabel lain tidak
//      menyentuhnya; asersi audit sudah berbasis delta sejak putaran 6.
//   2. SEED: jalankan db/seed.sql (8 akun demo, TI-1A, LAB/AULA, 1 jadwal +
//      2 pertemuan, 1 peminjaman, 1 event, 1 laporan) lalu ganti SEMUA
//      password_hash placeholder dengan hash bcrypt cost 10 dari 'Demo1234!'.
//   3. FIXTURE: insert baris harness (UUID deterministik, lihat blok ID di
//      bawah) + 2 penyesuaian seed yang DIKETAHUI dan DIDOKUMENTASIKAN:
//        - mahasiswa Rani (eeeeeeee, user 22222222) PINDAH kelas TI-1A -> TI-3A
//          (UPDATE kelas_id). Kontrak test akademik menyebut kelas Rani
//          "TI-3A"; seed demo menaruhnya di TI-1A. HANYA di test-DB; seed demo
//          (DB superpnj) tidak disentuh script ini.
//        - baris anggota_organisasi seed (Rani anggota HMJ, periode 2026/2027)
//          DIHAPUS — kontrak test organisasi: Rani bukan anggota org mana pun
//          (anggota org A adalah anggota_a; MAHASISWA_LUAR bukan anggota).
//   4. SESI: AuthStore.createSession() (createPgStore, core/auth/session.ts
//      — kontrak sesi yang sama dipakai produk: 24 jam + rotasi) per persona;
//      token mentah dicetak sebagai SUPERPNJ_TEST_COOKIE_*.
//
// KEAMANAN (jangan dilonggarkan):
//   - Script MENOLAK berjalan bila DATABASE_URL bukan localhost DAN/ATAU nama
//     DB bukan `superpnj_test`. Ini mencegah truncate tidak sengaja terhadap
//     DB demo (superpnj) atau VPS. Bila guard menolak, set DATABASE_URL ke
//     test-DB lokal dulu (lihat CARA PAKAI).
//   - Semua password di sini DUMMY LOKAL ('Demo1234!') — jangan pernah pakai
//     di VPS/demo. Hash dihitung saat jalan (Bun.password.hash), bukan
//     ditulis di file.
//
// HUBUNGAN DENGAN FIXTURE LAIN (jangan bentrok):
//   - Baris seed (UUID 11111111/22222222/33333333/44444444, LAB 66666666,
//     AULA 77777777, MATKUL 88888888, KELAS TI-1A 55555555, mahasiswa eeee,
//     dosen ffff) DIPAKAI BERSAMA dengan facility.helpers.test.ts — harness
//     TIDAK menghapus/mengubahnya kecuali 2 penyesuaian di atas (Rani pindah
//     kelas; baris anggota seed dihapus — keduanya tidak dipakai helper
//     fasilitas). Helper fasilitas me-re-insert miliknya sendiri dengan
//     ON CONFLICT DO NOTHING bila belum ada.
//   - Test yang memutasi fixture (A03 geser jadwal, D05 ubah jabatan, D12/D13
//     proposal, A08 tandai selesai) WAJIB diiringi re-seed antar run — itulah
//     gunanya script ini (org test header: "re-seed antar run itu wajib").
//   - UUID harness TIDAK BOLEH sama dengan UUID seed.sql,
//     facility.helpers.test.ts, atau security.test.ts (8888 user,
//     9999 event, 1212 room SEC-TEST). CATATAN 25 Nov 2026: seed.sql dan
//     helper fasilitas DULU memakai UUID yang sama untuk user berbeda
//     (aaaaaaaa/bbbbbbbb/cccccccc) — helper sudah dipindah ke UUID baru
//     (a0a0a0a0/e2e2e2e2/e3e3e3e3) supaya seed.sql bisa dijalankan harness;
//     admin_jurusan harness = akun demo seed aaaaaaaa (adminjurusan@).
import postgres from 'postgres'
import { createPgStore } from '../apps/backend/src/core/auth/session.ts'

// ---------------------------------------------------------------------------
// Konfigurasi + guard keamanan
// ---------------------------------------------------------------------------

const TEST_DB_URL =
  process.env.DATABASE_URL ??
  `postgres://superpnj_test:superpnj_test@127.0.0.1:${process.env.SUPERPNJ_TEST_PGPORT ?? '5432'}/superpnj_test`
// Port test terkonfigurasi (putaran 7, L-3): SUPERPNJ_TEST_PGPORT, default
// 5432 (sama dengan CI). test-with-fixtures.sh mengekspornya; pemakaian
// langsung file ini tanpa wrapper ikut aturan yang sama.
// Koneksi RESET memakai peran OWNER (bukan peran test): TRUNCATE
// (+ laporan_update, presensi_event) tidak bisa dilakukan peran test —
// (a) REVOKE DELETE/TRUNCATE untuk peran test, dan (b) trigger immutable
// T-01–T-03 menolak DELETE baris untuk SIAPA PUN (termasuk owner).
// TRUNCATE tidak memicu trigger baris, jadi ia satu-satunya jalan reset
// yang sah di test-DB — KECUALI audit_log (putaran 7, migrasi 016:
// trigger audit_no_truncate menolak TRUNCATE untuk siapa pun termasuk
// owner, jadi audit_log TIDAK masuk RESET_TABLES di bawah).
// Wrapper test-with-fixtures.sh menurunkan URL ini
// dari .env (MIGRATION_DATABASE_URL demo-DB, nama DB diganti superpnj_test).
const RESET_DB_URL = process.env.MIGRATION_DATABASE_URL ?? TEST_DB_URL
const DEMO_PASSWORD = 'Demo1234!'
const PERIODE_SEED = '2025/2026'

function fail(msg: string): never {
  console.error(`test-fixtures: ${msg}`)
  process.exit(1)
}

for (const [label, raw] of [
  ['DATABASE_URL', TEST_DB_URL],
  ['MIGRATION_DATABASE_URL', RESET_DB_URL],
] as const) {
  const u = new URL(raw)
  if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') {
    fail(
      `MENOLAK: ${label} host '${u.hostname}' bukan localhost — harness hanya boleh jalan terhadap test-DB lokal (jangan truncate DB VPS/demo).`,
    )
  }
  if (u.pathname.replace(/^\//, '') !== 'superpnj_test') {
    fail(
      `MENOLAK: ${label} menunjuk DB '${u.pathname}' — harness hanya boleh jalan terhadap DB 'superpnj_test' (bukan DB demo 'superpnj'). ` +
        `Jalankan lewat bash scripts/test-with-fixtures.sh, atau set ${label} ke URL owner test-DB.`,
    )
  }
}

// ---------------------------------------------------------------------------
// UUID deterministik harness (TIDAK BOLEH bentrok dengan seed.sql,
// facility.helpers.test.ts (6666/7777/5555/8888/1111/2222/3333/4444 +
// aaaaaaaa admin-jurusan-fixture), atau security.test.ts (8888 user,
// 9999 event, 1212 room SEC-TEST)).
// ---------------------------------------------------------------------------

const U = {
  // -- user baru --
  // (admin_jurusan TIDAK dibuat di sini — dipakai akun demo seed aaaaaaaa,
  //  'Demo Admin Jurusan', adminjurusan@demo.pnj.ac.id. Alasan: UUID seed
  //  aaaaaaaa dulu dipakai helper fasilitas untuk admin-jurusan-fixture@;
  //  helper sudah dipindah ke UUID baru a0a0a0a0 (25 Nov 2026) sehingga
  //  aaaaaaaa kini aman dipakai harness sebagai akun admin_jurusan.)
  adminJurusan: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', // Bu Sari (seed)
  mahasiswa2: 'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2',
  dosen2: 'a3a3a3a3-a3a3-43a3-83a3-a3a3a3a3a3a3',
  panitia2: 'a4a4a4a4-a4a4-44a4-84a4-a4a4a4a4a4a4',
  pengurusB: 'a5a5a5a5-a5a5-45a5-85a5-a5a5a5a5a5a5',
  anggotaA: 'a6a6a6a6-a6a6-46a6-86a6-a6a6a6a6a6a6',
  mahasiswaLuar: 'a7a7a7a7-a7a7-47a7-87a7-a7a7a7a7a7a7',
  pembimbing: 'a8a8a8a8-a8a8-48a8-88a8-a8a8a8a8a8a8',
  dosenLain: 'a9a9a9a9-a9a9-49a9-89a9-a9a9a9a9a9a9',
  mahasiswaBaru: 'b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1',
  anggotaB: 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b4',
  // -- user seed yang dipakai ulang --
  superAdmin: '11111111-1111-4111-8111-111111111111',
  mahasiswa: '22222222-2222-4222-8222-222222222222', // Rani
  dosen: '33333333-3333-4333-8333-333333333333', // Pak Budi
  pengelola: '44444444-4444-4444-8444-444444444444', // Andi
  pengurusA: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', // Dita (ketua HMJ)
  panitia: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', // Fajar
  // -- kelas --
  kelasTI3A: 'b2b2b2b2-b2b2-42b2-82b2-b2b2b2b2b2b2',
  kelasTI3B: 'b3b3b3b3-b3b3-43b3-83b3-b3b3b3b3b3b3',
  // -- mahasiswa / dosen / staf --
  mhsMahasiswa2: 'c2c2c2c2-c2c2-42c2-82c2-c2c2c2c2c2c2',
  mhsAnggotaA: 'c6c6c6c6-c6c6-46c6-86c6-c6c6c6c6c6c6',
  mhsMahasiswaLuar: 'c7c7c7c7-c7c7-47c7-87c7-c7c7c7c7c7c7',
  mhsMahasiswaBaru: 'c1c1c1c1-c1c1-41c1-81c1-c1c1c1c1c1c1',
  mhsAnggotaB: 'c4c4c4c4-c4c4-44c4-84c4-c4c4c4c4c4c4',
  dosenDosen2: 'd3d3d3d3-d3d3-43d3-83d3-d3d3d3d3d3d3',
  dosenPembimbing: 'd8d8d8d8-d8d8-48d8-88d8-d8d8d8d8d8d8',
  dosenLain: 'd9d9d9d9-d9d9-49d9-89d9-d9d9d9d9d9d9',
  stafPengelola: 'e4e4e4e4-e4e4-44e4-84e4-e4e4e4e4e4e4',
  // -- mata kuliah / jadwal --
  matkulTI301: 'e1e1e1e1-e1e1-41e1-81e1-e1e1e1e1e1e1', // TI301 Basis Data
  jadwalJ1: 'f1f1f1f1-f1f1-41f1-81f1-f1f1f1f1f1f1', // TI-3A, TI101, Budi, LAB, Senin 10:00-12:00
  jadwalJ2: 'f2f2f2f2-f2f2-42f2-82f2-f2f2f2f2f2f2', // TI-3A, TI301, Dosen-2, LAB, Selasa 10:00-12:00
  jadwalJ3: 'f3f3f3f3-f3f3-43f3-83f3-f3f3f3f3f3f3', // TI-3B, TI301, Dosen-2, AULA, Rabu 08:00-10:00
  // -- tugas --
  tugasT1: 'a1010101-0101-4101-8101-010101010101', // TI-3A, +7 hari
  tugasT2: 'a2020202-0202-4202-8202-020202020202', // TI-3A, +24 jam (mendesak)
  tugasT3: 'a3030303-0303-4303-8303-030303030303', // TI-3A, -2 hari (overdue, uji A07)
  tugasT4: 'a4040404-0404-4404-8404-040404040404', // TI-3B, +7 hari (uji A08 IDOR)
  // -- organisasi / anggota / proker --
  orgB: 'b5b5b5b5-b5b5-45b5-85b5-b5b5b5b5b5b5', // BEM PNJ (tingkat politeknik)
  anggotaAId: 'a6a6a6a6-a6a6-46a6-86a6-a6a6a6a6a6a7',
  anggotaBId: 'b4b4b4b4-b4b4-44b4-84b4-b4b4b4b4b4b5',
  prokerDraft: '11111112-1111-4111-8111-111111111112',
  prokerMenungguPembimbing: '11111112-1111-4111-8111-111111111113',
  prokerMenungguJurusan: '11111112-1111-4111-8111-111111111114',
  prokerMenungguJurusanPoliteknik: '11111112-1111-4111-8111-111111111115',
  prokerDisetujui: '11111112-1111-4111-8111-111111111116',
  prokerSelesai: '11111112-1111-4111-8111-111111111117',
  prokerTanpaTugas: '11111112-1111-4111-8111-111111111118',
  tugasSelesaiId: '22222223-2222-4222-8222-222222222223',
  // -- baris seed yang dipakai ulang --
  orgA: '25252525-2525-4252-8252-252525252525', // HMJ TIK (seed)
  mahasiswaRani: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  dosenBudi: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
  matkulTI101: '88888888-8888-4888-8888-888888888888',
  fasilitasLab: '66666666-6666-4666-8666-666666666666',
  fasilitasAula: '77777777-7777-4777-8777-777777777777',
  anggotaSeedRani: '26262626-2626-4262-8262-262626262626',
  pengumumanId: 'b0b0b0b0-b0b0-40b0-80b0-b0b0b0b0b0b0',
  pengumumanOrgId: 'b1b1b1b1-b1b1-41b1-81b1-b1b1b1b1b1b1', // pengumuman sasaran organisasi HMJ (uji A10)
} as const

// ---------------------------------------------------------------------------
// Util tanggal (WIB — semua tanggal/jam fixture dalam WIB, Asia/Jakarta)
// ---------------------------------------------------------------------------

const HARI_IDX: Record<string, number> = {
  Minggu: 0,
  Senin: 1,
  Selasa: 2,
  Rabu: 3,
  Kamis: 4,
  Jumat: 5,
  Sabtu: 6,
}

function wibTodayStr(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function addDaysWib(isoDate: string, n: number): string {
  // Tengah hari WIB (12:00+07:00 = 05:00 UTC) supaya setDate tidak pernah
  // melintasi batas hari di zona waktu mana pun.
  const d = new Date(`${isoDate}T12:00:00+07:00`)
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

/** n tanggal berikutnya (SETELAH hari ini, WIB) yang jatuh pada `hari`. */
function nextWeekdayDates(hari: string, n: number): string[] {
  const target = HARI_IDX[hari]
  const out: string[] = []
  const today = wibTodayStr()
  // 4 kemunculan butuh sampai ~4 minggu ke depan (Senin dari Rabu = 5, 12, 19, 26 hari).
  for (let i = 1; out.length < n && i <= 35; i++) {
    const cand = addDaysWib(today, i)
    if (new Date(`${cand}T12:00:00+07:00`).getUTCDay() === target) out.push(cand)
  }
  if (out.length < n) fail(`tidak bisa menghitung ${n} tanggal ${hari} ke depan`)
  return out
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

// onnotice: default postgres.js adalah console.log (STDOUT) untuk NOTICE
// server — TRUNCATE ... CASCADE memancarkan satu NOTICE per tabel yang ikut
// ter-truncate, dan dump objek notice itu merusak
// `eval "$(bun scripts/test-fixtures.ts)"` di test-with-fixtures.sh
// (baris `severity_local: ...` dieksekusi sebagai perintah, exit 127 —
// pertama kali muncul di CI 27 Nov 2026 setelah tabel Modul F–I ditambah
// tapi belum masuk RESET_TABLES, sehingga CASCADE memancarkan notice).
// Arahkan notice ke stderr supaya stdout HANYA berisi baris export.
const sql = postgres(RESET_DB_URL, {
  max: 1,
  onnotice: (notice) => console.error(`test-fixtures: notice: ${notice.message}`),
})
const log = (msg: string) => console.error(`test-fixtures: ${msg}`)

// 1. RESET — TRUNCATE semua tabel data sekaligus (CASCADE). TRUNCATE dipilih
//    BUKAN DELETE: trigger immutable T-01–T-03 (audit_log, laporan_update,
//    presensi_event) menolak DELETE baris untuk siapa pun, dan peran test
//    tidak punya hak DELETE/TRUNCATE di audit_log; TRUNCATE tidak memicu
//    trigger baris sehingga ia satu-satunya reset yang sah di test-DB.
//    Hanya dijalankan dengan peran OWNER via RESET_DB_URL (lihat guard di atas).
//    audit_log SENGAJA TIDAK di sini (putaran 7, migrasi 016): trigger
//    audit_no_truncate menolak TRUNCATE audit_log untuk siapa pun termasuk
//    owner — audit_log dibiarkan menumpuk antar run (append-only; asersi
//    audit berbasis delta, dan test security P0-09 membuat baris probe-nya
//    sendiri bila perlu).
const RESET_TABLES = [
  'idempotency_keys',
  'room_reservations',
  'class_sessions',
  'tugas_status',
  'tugas_proker',
  'dokumentasi',
  'presensi_event',
  'qr_token_event',
  'sertifikat',
  'registrasi_event',
  'laporan_update',
  'laporan',
  'peminjaman',
  'jadwal_maintenance',
  'notifikasi',
  'sessions',
  'login_attempts',
  'login_throttle',
  'jadwal_kuliah',
  'tugas',
  'pengumuman',
  'krs',
  'anggota_organisasi',
  'proker',
  'event',
  'mahasiswa',
  'dosen',
  'staf',
  'pengguna_peran',
  'users',
  'kelas',
  'mata_kuliah',
  'fasilitas',
  'organisasi',
  // audit_log SENGAJA TIDAK di sini (putaran 7, migrasi 016 — lihat
  // komentar RESET di atas): TRUNCATE audit_log ditolak untuk siapa pun.
  // Modul F Perpustakaan (migrasi 005) — WAJIB di sini: bila tidak ada,
  // TRUNCATE ... CASCADE memancarkan NOTICE per tabel (lihat onnotice di
  // atas) dan reset bergantung pada efek samping cascade.
  'buku',
  'peminjaman_buku',
  'usulan_buku',
  // Modul G Academia (migrasi 006).
  'nilai',
  'presensi',
  'edom',
  'wisuda',
  // Modul H Repository (migrasi 007).
  'karya_ilmiah',
  // Modul I E-Learning (migrasi 008).
  'kursus',
  'materi_kursus',
  'kuis',
  'soal_kuis',
  'percobaan_kuis',
  'lab',
  'pengumpulan_lab',
  // Wiring Fase 1 — modul baru (migrasi 009–012).
  'api_keys',
  'surat_keterangan',
  'beasiswa',
  'pengajuan_beasiswa',
  'dokumen',
  // Log akses API (migrasi 013) — WAJIB di sini: TRUNCATE ... CASCADE
  // memancarkan NOTICE per tabel bila tidak ada (lihat onnotice di atas).
  'api_access_logs',
]
log(`reset test-DB superpnj_test (TRUNCATE ${RESET_TABLES.length} tabel CASCADE, peran owner)`)
await sql.unsafe(`TRUNCATE ${RESET_TABLES.join(', ')} CASCADE`)

// 2. SEED — jalankan db/seed.sql apa adanya (data demo minimal).
const seedPath = new URL('../db/seed.sql', import.meta.url)
const seedSql = await Bun.file(seedPath).text()
await sql.unsafe(seedSql)
log('seed.sql dimuat (8 akun demo, TI-1A, LAB/AULA, 1 jadwal, 1 peminjaman, 1 event, 1 laporan)')

// 3. PASSWORD — ganti placeholder 'REPLACE_ME_IN_SPRINT_0' dengan hash bcrypt
//    cost 10 dari password demo (sama seperti scripts/seed.sh).
const hash = await Bun.password.hash(DEMO_PASSWORD, { algorithm: 'bcrypt', cost: 10 })
await sql`UPDATE users SET password_hash = ${hash}`
log('password demo di-hash (bcrypt cost 10, Demo1234!)')

// 4. FIXTURE HARNESS
// 4a. User baru + peran (konteks NULL; konteks organisasi untuk pengurus
//     ditambah di 4b — isPengurusOfOrg mensyaratkan konteks_type='organisasi').
//     Admin jurusan (aaaaaaaa, seed) TIDAK di-insert ulang — sudah ada dari seed.
await sql`
  INSERT INTO users (id, nama, email, password_hash, role_aktif) VALUES
    (${U.mahasiswa2}, 'Mahasiswa Dua', 'mahasiswa2@demo.pnj.ac.id', ${hash}, 'mahasiswa'),
    (${U.dosen2}, 'Dosen Dua', 'dosen2@demo.pnj.ac.id', ${hash}, 'dosen'),
    (${U.panitia2}, 'Panitia Dua', 'panitia2@demo.pnj.ac.id', ${hash}, 'panitia_event'),
    (${U.pengurusB}, 'Pengurus BEM', 'pengurus_b@demo.pnj.ac.id', ${hash}, 'pengurus_ormawa'),
    (${U.anggotaA}, 'Anggota HMJ', 'anggota_a@demo.pnj.ac.id', ${hash}, 'mahasiswa'),
    (${U.mahasiswaLuar}, 'Mahasiswa Luar', 'mahasiswa_luar@demo.pnj.ac.id', ${hash}, 'mahasiswa'),
    (${U.pembimbing}, 'Dosen Pembimbing', 'pembimbing@demo.pnj.ac.id', ${hash}, 'dosen'),
    (${U.dosenLain}, 'Dosen Lain', 'dosen_lain@demo.pnj.ac.id', ${hash}, 'dosen'),
    (${U.mahasiswaBaru}, 'Mahasiswa Baru', 'mahasiswa_baru@demo.pnj.ac.id', ${hash}, 'mahasiswa'),
    (${U.anggotaB}, 'Anggota BEM', 'anggota_b@demo.pnj.ac.id', ${hash}, 'mahasiswa')
`
await sql`
  INSERT INTO pengguna_peran (user_id, role, aktif) VALUES
    (${U.mahasiswa2}, 'mahasiswa', TRUE),
    (${U.dosen2}, 'dosen', TRUE),
    (${U.panitia2}, 'panitia_event', TRUE),
    (${U.pengurusB}, 'pengurus_ormawa', TRUE),
    (${U.anggotaA}, 'mahasiswa', TRUE),
    (${U.mahasiswaLuar}, 'mahasiswa', TRUE),
    (${U.pembimbing}, 'dosen', TRUE),
    (${U.dosenLain}, 'dosen', TRUE),
    (${U.mahasiswaBaru}, 'mahasiswa', TRUE),
    (${U.anggotaB}, 'mahasiswa', TRUE)
`
// 4b. Peran pengurus TERIKAT organisasi (wajib untuk isPengurusOfOrg —
//     pengguna_peran konteks NULL saja TIDAK cukup untuk scope Modul D).
await sql`
  INSERT INTO pengguna_peran (user_id, role, konteks_type, konteks_id, aktif) VALUES
    (${U.pengurusA}, 'pengurus_ormawa', 'organisasi', ${U.orgA}, TRUE),
    (${U.pengurusB}, 'pengurus_ormawa', 'organisasi', ${U.orgB}, TRUE)
  ON CONFLICT DO NOTHING
`

// 4c. Dosen + staf harness — HARUS sebelum kelas (wali_kelas_id FK).
await sql`
  INSERT INTO dosen (id, user_id, nidn, prodi, bidang) VALUES
    (${U.dosenDosen2}, ${U.dosen2}, '0002029002', 'Teknik Informatika', 'Basis Data'),
    (${U.dosenPembimbing}, ${U.pembimbing}, '0003039003', 'Teknik Informatika', 'Manajemen Proyek'),
    (${U.dosenLain}, ${U.dosenLain}, '0004049004', 'Teknik Informatika', 'Jaringan Komputer')
`
// Staf untuk akun pengelola (TEST_PETUGAS_ID = baris staf yang akunnya
// pengelola_fasilitas — lihat header complaint.test.ts).
await sql`
  INSERT INTO staf (id, user_id, nip, unit, jabatan) VALUES
    (${U.stafPengelola}, ${U.pengelola}, '198502022015021002', 'Unit Sarana Prasarana', 'Pengelola Fasilitas')
`

// 4d. Kelas TI-3A (wali Budi) + TI-3B (wali Dosen-2). Angkatan 2024
//     (mahasiswa tingkat 3 di 2026).
await sql`
  INSERT INTO kelas (id, nama, prodi, angkatan, wali_kelas_id) VALUES
    (${U.kelasTI3A}, 'TI-3A', 'Teknik Informatika', 2024, ${U.dosenBudi}),
    (${U.kelasTI3B}, 'TI-3B', 'Teknik Informatika', 2024, ${U.dosenDosen2})
`
// 4e. Rani PINDAH TI-1A -> TI-3A (penyesuaian seed, HANYA test-DB —
//     kontrak test akademik menyebut kelas Rani "TI-3A").
await sql`UPDATE mahasiswa SET kelas_id = ${U.kelasTI3A} WHERE id = ${U.mahasiswaRani}`
// 4f. Baris anggota seed (Rani anggota HMJ 2026/2027) DIHAPUS — kontrak test
//     organisasi: Rani bukan anggota org mana pun.
await sql`DELETE FROM anggota_organisasi WHERE id = ${U.anggotaSeedRani}`

// 4g. Mahasiswa harness (kelas_id FK — setelah kelas).
await sql`
  INSERT INTO mahasiswa (id, user_id, nim, prodi, kelas_id, angkatan) VALUES
    (${U.mhsMahasiswa2}, ${U.mahasiswa2}, '24030001', 'Teknik Informatika', ${U.kelasTI3A}, 2024),
    (${U.mhsAnggotaA}, ${U.anggotaA}, '24030002', 'Teknik Informatika', ${U.kelasTI3A}, 2024),
    (${U.mhsMahasiswaLuar}, ${U.mahasiswaLuar}, '24030003', 'Teknik Informatika', ${U.kelasTI3A}, 2024),
    (${U.mhsMahasiswaBaru}, ${U.mahasiswaBaru}, '24030004', 'Teknik Informatika', ${U.kelasTI3A}, 2024),
    (${U.mhsAnggotaB}, ${U.anggotaB}, '24030005', 'Teknik Informatika', ${U.kelasTI3B}, 2024)
`

// 4h. Mata kuliah TI301 + jadwal (J1/J2/J3) + 4 pertemuan bertanggal tiap
//     jadwal + room_reservations 'disetujui' (EXCLUDE adalah penentu).
await sql`
  INSERT INTO mata_kuliah (id, kode, nama, sks, semester, prodi) VALUES
    (${U.matkulTI301}, 'TI301', 'Basis Data', 3, 3, 'Teknik Informatika')
`
await sql`
  INSERT INTO jadwal_kuliah (id, kelas_id, mata_kuliah_id, dosen_id, ruangan_id, hari, jam_mulai, jam_selesai, pekan, status) VALUES
    (${U.jadwalJ1}, ${U.kelasTI3A}, ${U.matkulTI101}, ${U.dosenBudi}, ${U.fasilitasLab}, 'Senin', '10:00', '12:00', 'setiap_minggu', 'aktif'),
    (${U.jadwalJ2}, ${U.kelasTI3A}, ${U.matkulTI301}, ${U.dosenDosen2}, ${U.fasilitasLab}, 'Selasa', '10:00', '12:00', 'setiap_minggu', 'aktif'),
    (${U.jadwalJ3}, ${U.kelasTI3B}, ${U.matkulTI301}, ${U.dosenDosen2}, ${U.fasilitasAula}, 'Rabu', '08:00', '10:00', 'setiap_minggu', 'aktif')
`
const JADWAL: Array<{ id: string; hari: string; jamMulai: string; jamSelesai: string; roomId: string }> = [
  { id: U.jadwalJ1, hari: 'Senin', jamMulai: '10:00', jamSelesai: '12:00', roomId: U.fasilitasLab },
  { id: U.jadwalJ2, hari: 'Selasa', jamMulai: '10:00', jamSelesai: '12:00', roomId: U.fasilitasLab },
  { id: U.jadwalJ3, hari: 'Rabu', jamMulai: '08:00', jamSelesai: '10:00', roomId: U.fasilitasAula },
]
for (const j of JADWAL) {
  for (const tanggal of nextWeekdayDates(j.hari, 4)) {
    const [sesi] = await sql<{ id: string }[]>`
      INSERT INTO class_sessions (jadwal_kuliah_id, tanggal, jam_mulai, jam_selesai, status)
      VALUES (${j.id}, ${tanggal}, ${j.jamMulai}, ${j.jamSelesai}, 'aktif')
      RETURNING id
    `
    await sql`
      INSERT INTO room_reservations (room_id, start_at, end_at, status, class_session_id)
      VALUES (${j.roomId}, ${`${tanggal}T${j.jamMulai}:00+07:00`}::timestamptz,
              ${`${tanggal}T${j.jamSelesai}:00+07:00`}::timestamptz, 'disetujui', ${sesi.id})
    `
  }
}
log('jadwal J1/J2/J3 + 4 pertemuan + reservasi dimuat')

// 4i. Tugas (T1 +7d, T2 +24j mendesak, T3 -2d overdue, T4 TI-3B +7d) +
//     tugas_status 'belum' untuk Rani + Mahasiswa-2 pada tugas TI-3A.
const now = Date.now()
const DAY = 24 * 3600 * 1000
await sql`
  INSERT INTO tugas (id, mata_kuliah_id, kelas_id, judul, deskripsi, deadline, dibuat_oleh) VALUES
    (${U.tugasT1}, ${U.matkulTI101}, ${U.kelasTI3A}, 'Tugas Pemrograman Web 1', 'Tugas fixture harness', ${new Date(now + 7 * DAY).toISOString()}, ${U.dosenBudi}),
    (${U.tugasT2}, ${U.matkulTI101}, ${U.kelasTI3A}, 'Tugas Pemrograman Web 2 (mendesak)', 'Tugas fixture harness', ${new Date(now + 24 * 3600 * 1000).toISOString()}, ${U.dosenBudi}),
    (${U.tugasT3}, ${U.matkulTI101}, ${U.kelasTI3A}, 'Tugas Pemrograman Web 0 (terlambat)', 'Tugas fixture harness', ${new Date(now - 2 * DAY).toISOString()}, ${U.dosenBudi}),
    (${U.tugasT4}, ${U.matkulTI301}, ${U.kelasTI3B}, 'Tugas Basis Data 1', 'Tugas fixture harness', ${new Date(now + 7 * DAY).toISOString()}, ${U.dosenDosen2})
`
for (const tugasId of [U.tugasT1, U.tugasT2, U.tugasT3]) {
  for (const mhsId of [U.mahasiswaRani, U.mhsMahasiswa2]) {
    await sql`
      INSERT INTO tugas_status (tugas_id, mahasiswa_id, status)
      VALUES (${tugasId}, ${mhsId}, 'belum')
    `
  }
}

// 4j. Satu pengumuman kampus (A04 list).
await sql`
  INSERT INTO pengumuman (id, judul, isi, sasaran_type, sasaran_id, prioritas, dibuat_oleh) VALUES
    (${U.pengumumanId}, 'Selamat Datang Semester Ganjil', 'Pengumuman fixture harness.', 'kampus', NULL, 'biasa', ${U.adminJurusan})
`

// 4j2. Satu pengumuman sasaran organisasi HMJ (uji A10: pengurus membuat
// pengumuman untuk organisasinya). dibuat_oleh = pengurus HMJ supaya terlihat
// di daftar pengurus (listPengumuman D6: organisasi hanya terlihat pembuatnya
// + admin/super).
await sql`
  INSERT INTO pengumuman (id, judul, isi, sasaran_type, sasaran_id, prioritas, dibuat_oleh) VALUES
    (${U.pengumumanOrgId}, 'Rapat HMJ TIK', 'Pengumuman fixture harness sasaran organisasi.', 'organisasi', ${U.orgA}, 'biasa', ${U.pengurusA})
`

// 4k. Organisasi B (BEM PNJ, tingkat politeknik — jurusan NULL) + anggota.
await sql`
  INSERT INTO organisasi (id, nama, jenis, jurusan, deskripsi) VALUES
    (${U.orgB}, 'Badan Eksekutif Mahasiswa PNJ', 'BEM', NULL, 'BEM tingkat Politeknik Negeri Jakarta')
`
await sql`
  INSERT INTO anggota_organisasi (id, organisasi_id, mahasiswa_id, jabatan, periode, status_aktif) VALUES
    (${U.anggotaAId}, ${U.orgA}, ${U.mhsAnggotaA}, 'Anggota', ${PERIODE_SEED}, TRUE),
    (${U.anggotaBId}, ${U.orgB}, ${U.mhsAnggotaB}, 'Anggota', ${PERIODE_SEED}, TRUE)
`

// 4l. Proker (7 fixture Modul D). Aturan CHECK proker: proposal != draft
//     WAJIB punya pembimbing_id; proposal 'ditolak' WAJIB punya catatan.
await sql`
  INSERT INTO proker (id, organisasi_id, nama, deskripsi, tanggal_mulai, tanggal_selesai, status, penanggung_jawab_id, proposal_status, pembimbing_id) VALUES
    (${U.prokerDraft}, ${U.orgA}, 'Proker Draft Uji', 'Fixture D10/D12', '2026-12-01', '2026-12-05', 'rencana', ${U.mhsAnggotaA}, 'draft', NULL),
    (${U.prokerMenungguPembimbing}, ${U.orgA}, 'Proker Menunggu Pembimbing', 'Fixture D12/D13', '2026-12-01', '2026-12-05', 'rencana', ${U.mhsAnggotaA}, 'menunggu_pembimbing', ${U.dosenPembimbing}),
    (${U.prokerMenungguJurusan}, ${U.orgA}, 'Proker Menunggu Jurusan', 'Fixture D13', '2026-12-01', '2026-12-05', 'rencana', ${U.mhsAnggotaA}, 'menunggu_jurusan', ${U.dosenPembimbing}),
    (${U.prokerMenungguJurusanPoliteknik}, ${U.orgB}, 'Proker BEM Menunggu Jurusan', 'Fixture K-07: tahap tetap menunggu_jurusan', '2026-12-01', '2026-12-05', 'rencana', ${U.mhsAnggotaB}, 'menunggu_jurusan', ${U.dosenPembimbing}),
    (${U.prokerDisetujui}, ${U.orgA}, 'Proker Disetujui Uji', 'Fixture D06/D08', '2026-12-01', '2026-12-05', 'berjalan', ${U.mhsAnggotaA}, 'disetujui', ${U.dosenPembimbing}),
    (${U.prokerSelesai}, ${U.orgA}, 'Proker Selesai Uji', 'Fixture D11/D14', '2026-12-01', '2026-12-05', 'selesai', ${U.mhsAnggotaA}, 'disetujui', ${U.dosenPembimbing}),
    (${U.prokerTanpaTugas}, ${U.orgA}, 'Proker Tanpa Tugas Uji', 'Fixture D06: progres 0', '2026-12-01', '2026-12-05', 'rencana', ${U.mhsAnggotaA}, 'draft', NULL)
`
// 4m. Tugas proker: 2 di Disetujui (belum + berjalan), 1 selesai di Selesai
//     (TUGAS_SELESAI_ID — terminal, D11), 1 di Draft (D10 menambah sendiri).
//     TANPA_TUGAS sengaja TANPA tugas (progres 0 — jangan tambah di sini).
await sql`
  INSERT INTO tugas_proker (id, proker_id, judul, penanggung_jawab_id, deadline, status) VALUES
    (${U.tugasSelesaiId}, ${U.prokerSelesai}, 'Laporan Kegiatan', ${U.mhsAnggotaA}, ${new Date(now - DAY).toISOString()}, 'selesai')
`
await sql`
  UPDATE tugas_proker SET selesai_at = now() WHERE id = ${U.tugasSelesaiId}
`
for (const [judul, status] of [
  ['Persiapan Materi', 'belum'],
  ['Koordinasi Panitia', 'berjalan'],
] as const) {
  await sql`
    INSERT INTO tugas_proker (proker_id, judul, penanggung_jawab_id, deadline, status)
    VALUES (${U.prokerDisetujui}, ${judul}, ${U.mhsAnggotaA}, ${new Date(now + 3 * DAY).toISOString()}, ${status})
  `
}
await sql`
  INSERT INTO tugas_proker (proker_id, judul, penanggung_jawab_id, deadline, status)
  VALUES (${U.prokerDraft}, 'Rancangan Awal', ${U.mhsAnggotaA}, ${new Date(now + 3 * DAY).toISOString()}, 'belum')
`
// 4n. Satu dokumentasi di proker Disetujui (D08 detail memuat dokumentasi).
await sql`
  INSERT INTO dokumentasi (proker_id, judul, berkas_url, jenis, diunggah_oleh)
  VALUES (${U.prokerDisetujui}, 'LPJ Draf', 'https://contoh.invalid/lpj.pdf', 'dokumen', ${U.pengurusA})
`
log('fixture harness dimuat (kelas, jadwal, tugas, org B, proker x7)')

// 5. SESI — AuthStore.createSession() (kontrak yang sama dipakai produk:
//    24 jam + rotasi DELETE sesi lama; token mentah dicetak sebagai cookie
//    env — JANGAN commit output ini). Putaran 7 (L-4): createSession legacy
//    core/auth.ts (7 hari, tanpa rotasi) SUDAH DIHAPUS — jangan kembalikan.
//    ROTASI BERARTI SATU SESI HIDUP PER USER: dua nama cookie untuk user
//    yang SAMA (ADMIN + ADMIN_JURUSAN = aaaaaaaa; PENGURUS + PENGURUS_A =
//    bbbbbbbb) HARUS berbagi SATU token — membuat sesi kedua akan
//    mencabut yang pertama (dulu legacy tanpa rotasi membiarkan keduanya
//    hidup). Jangan "perbaiki" ini dengan membuat sesi kedua.
//
//    KONTRAK HARNESS — ALIAS BERBAGI SATU SESI (putaran 8, LOW-3):
//      ADMIN == ADMIN_JURUSAN — SATU token (adminJurusanToken), user
//        adminJurusan, role admin_jurusan.
//      PENGURUS == PENGURUS_A — SATU token (pengurusAToken), user
//        pengurusA, role pengurus_ormawa.
//      Alias lain (MAHASISWA, MAHASISWA_2, DOSEN, DOSEN_2, PENGELOLA,
//      PANITIA, PANITIA_2, SUPERADMIN, PENGURUS_B, ANGGOTA_A,
//      MAHASISWA_LUAR, PEMBIMBING, DOSEN_LAIN) masing-masing token
//      sendiri untuk user-nya sendiri.
//    KONSEKUENSI: logout / switch-role / login-ulang lewat satu alias
//    MENCABUT sesi alias pasangannya (rotasi A-05: satu sesi hidup per
//    user). Test TIDAK BOLEH berasumsi ADMIN dan ADMIN_JURUSAN (atau
//    PENGURUS dan PENGURUS_A) adalah sesi independen — file test paralel
//    yang logout/switch-role sebagai salah satunya akan membuat file lain
//    401/403. Bila suatu hari perlu alias independen, buat USER fixture
//    baru (bukan cookie() kedua untuk user yang sama — itu mencabut yang
//    pertama). Alias baru yang berbagi user WAJIB memakai variabel token
//    yang sama seperti di atas, bukan memanggil cookie() lagi.
const pgStore = createPgStore()
const cookie = async (userId: string, role: string) =>
  (await pgStore.createSession({ userId, activeRole: role as never, ip: null, device: null })).token
const adminJurusanToken = await cookie(U.adminJurusan, 'admin_jurusan')
const pengurusAToken = await cookie(U.pengurusA, 'pengurus_ormawa')
const C = {
  MAHASISWA: await cookie(U.mahasiswa, 'mahasiswa'),
  MAHASISWA_2: await cookie(U.mahasiswa2, 'mahasiswa'),
  DOSEN: await cookie(U.dosen, 'dosen'),
  DOSEN_2: await cookie(U.dosen2, 'dosen'),
  ADMIN: adminJurusanToken,
  PENGELOLA: await cookie(U.pengelola, 'pengelola_fasilitas'),
  PENGURUS: pengurusAToken,
  PANITIA: await cookie(U.panitia, 'panitia_event'),
  PANITIA_2: await cookie(U.panitia2, 'panitia_event'),
  SUPERADMIN: await cookie(U.superAdmin, 'super_admin'),
  PENGURUS_A: pengurusAToken,
  PENGURUS_B: await cookie(U.pengurusB, 'pengurus_ormawa'),
  ANGGOTA_A: await cookie(U.anggotaA, 'mahasiswa'),
  MAHASISWA_LUAR: await cookie(U.mahasiswaLuar, 'mahasiswa'),
  PEMBIMBING: await cookie(U.pembimbing, 'dosen'),
  DOSEN_LAIN: await cookie(U.dosenLain, 'dosen'),
  ADMIN_JURUSAN: adminJurusanToken,
}
await sql.end()
log('sesi dibuat (17 cookie)')

// 6. CETAK export — HANYA ini yang boleh ke stdout.
const out: Array<[string, string]> = [
  ['SUPERPNJ_TEST_COOKIE_MAHASISWA', C.MAHASISWA],
  ['SUPERPNJ_TEST_COOKIE_MAHASISWA_2', C.MAHASISWA_2],
  ['SUPERPNJ_TEST_COOKIE_DOSEN', C.DOSEN],
  ['SUPERPNJ_TEST_COOKIE_DOSEN_2', C.DOSEN_2],
  ['SUPERPNJ_TEST_COOKIE_ADMIN', C.ADMIN],
  ['SUPERPNJ_TEST_COOKIE_PENGELOLA', C.PENGELOLA],
  ['SUPERPNJ_TEST_COOKIE_PENGURUS', C.PENGURUS],
  ['SUPERPNJ_TEST_COOKIE_PANITIA', C.PANITIA],
  ['SUPERPNJ_TEST_COOKIE_PANITIA_2', C.PANITIA_2],
  ['SUPERPNJ_TEST_COOKIE_SUPERADMIN', C.SUPERADMIN],
  ['SUPERPNJ_TEST_COOKIE_PENGURUS_A', C.PENGURUS_A],
  ['SUPERPNJ_TEST_COOKIE_PENGURUS_B', C.PENGURUS_B],
  ['SUPERPNJ_TEST_COOKIE_ANGGOTA_A', C.ANGGOTA_A],
  ['SUPERPNJ_TEST_COOKIE_MAHASISWA_LUAR', C.MAHASISWA_LUAR],
  ['SUPERPNJ_TEST_COOKIE_PEMBIMBING', C.PEMBIMBING],
  ['SUPERPNJ_TEST_COOKIE_DOSEN_LAIN', C.DOSEN_LAIN],
  ['SUPERPNJ_TEST_COOKIE_ADMIN_JURUSAN', C.ADMIN_JURUSAN],
  ['SUPERPNJ_TEST_KELAS_TI3A_ID', U.kelasTI3A],
  ['SUPERPNJ_TEST_KELAS_TI3B_ID', U.kelasTI3B],
  ['SUPERPNJ_TEST_FASILITAS_ID', U.fasilitasLab],
  // Aula (ruangan kedua seed) — dipakai fixture akademik A03/S02 supaya
  // tidak bentrok dengan slot test Modul E (yang memakai Lab 6666 di +7/+8/+9
  // hari; rekonsiliasi 25 Nov 2026: full suite 2x 409).
  ['SUPERPNJ_TEST_FASILITAS_AULA_ID', U.fasilitasAula],
  ['SUPERPNJ_TEST_ORG_A_ID', U.orgA],
  ['SUPERPNJ_TEST_ORG_B_ID', U.orgB],
  ['SUPERPNJ_TEST_PROKER_DRAFT_ID', U.prokerDraft],
  ['SUPERPNJ_TEST_PROKER_MENUNGGU_PEMBIMBING_ID', U.prokerMenungguPembimbing],
  ['SUPERPNJ_TEST_PROKER_MENUNGGU_JURUSAN_ID', U.prokerMenungguJurusan],
  ['SUPERPNJ_TEST_PROKER_MENUNGGU_JURUSAN_POLITEKNIK_ID', U.prokerMenungguJurusanPoliteknik],
  ['SUPERPNJ_TEST_PROKER_DISETUJUI_ID', U.prokerDisetujui],
  ['SUPERPNJ_TEST_PROKER_SELESAI_ID', U.prokerSelesai],
  ['SUPERPNJ_TEST_PROKER_TANPA_TUGAS_ID', U.prokerTanpaTugas],
  ['SUPERPNJ_TEST_TUGAS_SELESAI_ID', U.tugasSelesaiId],
  ['SUPERPNJ_TEST_ANGGOTA_A_ID', U.anggotaAId],
  ['SUPERPNJ_TEST_MAHASISWA_ANGGOTA_ID', U.mhsAnggotaA],
  ['SUPERPNJ_TEST_MAHASISWA_BARU_ID', U.mhsMahasiswaBaru],
  // Mahasiswa yang TIDAK PERNAH jadi anggota org mana pun — dipakai test
  // "PJ BUKAN anggota" (D07/D10). JANGAN pakai MAHASISWA_BARU untuk itu:
  // D04 menambah MAHASISWA_BARU sebagai anggota org A, jadi setelah D04 ia
  // anggota aktif dan test "bukan anggota" akan lolos 201 (bukan 400).
  ['SUPERPNJ_TEST_MAHASISWA_LUAR_ID', U.mhsMahasiswaLuar],
  ['SUPERPNJ_TEST_PEMBIMBING_ID', U.dosenPembimbing],
  ['SUPERPNJ_TEST_PERIODE_SEED', PERIODE_SEED],
  // Login via API (complaint.test.ts — akun demo + password fallback).
  ['TEST_MAHASISWA_EMAIL', 'mahasiswa@demo.pnj.ac.id'],
  ['TEST_MAHASISWA_PASSWORD', DEMO_PASSWORD],
  ['TEST_MAHASISWA_2_EMAIL', 'mahasiswa2@demo.pnj.ac.id'],
  ['TEST_MAHASISWA_2_PASSWORD', DEMO_PASSWORD],
  ['TEST_ADMIN_JURUSAN_EMAIL', 'adminjurusan@demo.pnj.ac.id'],
  ['TEST_ADMIN_JURUSAN_PASSWORD', DEMO_PASSWORD],
  ['TEST_PENGELOLA_FASILITAS_EMAIL', 'fasilitas@demo.pnj.ac.id'],
  ['TEST_PENGELOLA_FASILITAS_PASSWORD', DEMO_PASSWORD],
  ['TEST_DOSEN_EMAIL', 'dosen@demo.pnj.ac.id'],
  ['TEST_DOSEN_PASSWORD', DEMO_PASSWORD],
  ['TEST_DEMO_PASSWORD', DEMO_PASSWORD],
  ['TEST_PETUGAS_ID', U.stafPengelola],
]
for (const [k, v] of out) console.log(`export ${k}='${v}'`)
process.exit(0)
