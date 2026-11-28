// SuperPNJ — apps/backend/src/graphql/graphql-mutations.test.ts — tes
// GraphQL v2 Fase 3 (perluasan dari spike). Dijalankan via harness
// `scripts/test-with-fixtures.sh`. Cakupan: >=1 query + >=1 mutasi per
// kelompok modul, RBAC 403 (peran salah -> FORBIDDEN + HTTP 403),
// idempotensi replay (kunci sama 2x -> hasil sama, tanpa baris ganda).
// Pola login mengikuti graphql.test.ts: sesi INSERT langsung ke DB
// (BUKAN login HTTP — limiter login 10/menit/IP dipakai bersama semua
// file test paralel). Temp user memakai UUID 12121212-… (berbeda dari
// 8 UUID demo). Cleanup hanya sessions + api_keys + pengguna_peran
// (JANGAN hapus users/audit_log).

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { app } from '../app'
import { getSql } from '../core/db'
import { sha256 } from '../core/auth'

const req = (path: string, init?: RequestInit) =>
  app.handle(new Request(`http://localhost${path}`, init))

const gql = (
  cookie: string,
  query: string,
  variables?: Record<string, unknown>,
  extraHeaders?: Record<string, string>,
) =>
  req('/api/v2/graphql', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie,
      ...(extraHeaders ?? {}),
    },
    body: JSON.stringify({ query, ...(variables ? { variables } : {}) }),
  })

interface GqlBody {
  data?: Record<string, any> | null
  errors?: Array<{ message: string; extensions?: { code?: string } }>
  request_id?: string
}

const SEED = {
  kelasTI1A: '55555555-5555-4555-8555-555555555555',
  lab: '66666666-6666-4666-8666-666666666666',
  aula: '77777777-7777-4777-8777-777777777777',
  matkulTI101: '88888888-8888-4888-8888-888888888888',
  orgHMJ: '25252525-2525-4252-8252-252525252525',
  eventSeed: '20202020-2020-4202-8202-020202020202',
  buku1: 'b1000000-0000-4000-8000-000000000001',
  kursusSeed: 'b4010000-0000-4000-8000-000000000001',
  kuisSeed: 'b4030000-0000-4000-8000-000000000001',
  soalSeed: [
    'b4040000-0000-4000-8000-000000000001',
    'b4040000-0000-4000-8000-000000000002',
    'b4040000-0000-4000-8000-000000000003',
    'b4040000-0000-4000-8000-000000000004',
    'b4040000-0000-4000-8000-000000000005',
  ],
  labSeed: 'b4060000-0000-4000-8000-000000000001',
  beasiswaADIK: 'b5100000-0000-4000-8000-000000000001',
  sesi1313: '13131313-1313-4131-8131-131313131313',
}

const U = {
  mhs: { id: '12121212-1212-4121-8121-121212121215', email: 'gql-mut-mhs@demo.pnj.ac.id', role: 'mahasiswa', mhsId: '12121212-1212-4121-8121-121212121225', nim: '12121215' },
  dosen: { id: '12121212-1212-4121-8121-121212121216', email: 'gql-mut-dosen@demo.pnj.ac.id', role: 'dosen' },
  admin: { id: '12121212-1212-4121-8121-121212121217', email: 'gql-mut-admin@demo.pnj.ac.id', role: 'admin_jurusan' },
  pengelola: { id: '12121212-1212-4121-8121-121212121218', email: 'gql-mut-pengelola@demo.pnj.ac.id', role: 'pengelola_fasilitas' },
  pengurus: { id: '12121212-1212-4121-8121-121212121219', email: 'gql-mut-pengurus@demo.pnj.ac.id', role: 'pengurus_ormawa', mhsId: '12121212-1212-4121-8121-121212121226', nim: '12121219' },
  panitia: { id: '12121212-1212-4121-8121-12121212121a', email: 'gql-mut-panitia@demo.pnj.ac.id', role: 'panitia_event' },
  superadmin: { id: '12121212-1212-4121-8121-12121212121b', email: 'gql-mut-super@demo.pnj.ac.id', role: 'super_admin' },
} as const

const cookies: Record<string, string> = {}
const uniq = () => crypto.randomUUID().slice(0, 8)

async function cookieFor(u: { id: string; email: string; role: string }): Promise<string> {
  const sql = getSql()
  const hash = await Bun.password.hash('Graphql-Mut-1', { algorithm: 'bcrypt', cost: 10 })
  await sql`
    INSERT INTO users (id, nama, email, password_hash, role_aktif)
    VALUES (${u.id}, ${`Uji ${u.role}`}, ${u.email}, ${hash}, ${u.role})
    ON CONFLICT (id) DO UPDATE SET password_hash = EXCLUDED.password_hash`
  await sql`
    INSERT INTO pengguna_peran (user_id, role, aktif)
    VALUES (${u.id}, ${u.role}, true)
    ON CONFLICT DO NOTHING`
  const token = crypto.randomUUID()
  await sql`
    INSERT INTO sessions (user_id, token_hash, active_role, ip, device, expires_at)
    VALUES (${u.id}, ${sha256(token)}, ${u.role}, NULL, NULL, now() + interval '24 hours')`
  return `__Host-sid=${token}`
}

beforeAll(async () => {
  const sql = getSql()
  for (const [key, u] of Object.entries(U)) {
    cookies[key] = await cookieFor(u)
  }
  // Baris mahasiswa untuk temp mhs + temp pengurus (kelas TI-1A seed).
  await sql`
    INSERT INTO mahasiswa (id, user_id, nim, prodi, kelas_id, angkatan)
    VALUES (${U.mhs.mhsId}, ${U.mhs.id}, ${U.mhs.nim}, 'Teknik Informatika', ${SEED.kelasTI1A}, 2026)
    ON CONFLICT (id) DO NOTHING`
  await sql`
    INSERT INTO mahasiswa (id, user_id, nim, prodi, kelas_id, angkatan)
    VALUES (${U.pengurus.mhsId}, ${U.pengurus.id}, ${U.pengurus.nim}, 'Teknik Informatika', ${SEED.kelasTI1A}, 2026)
    ON CONFLICT (id) DO NOTHING`
  // Baris dosen untuk temp dosen — service akademik/academia/organisasi
  // me-resolve peran dosen lewat tabel `dosen` (bukan hanya pengguna_peran):
  // createJadwal memvalidasi dosenId terhadap dosen.id, createTugas /
  // createPengumuman / submitProposal memvalidasi user_id dosen.
  await sql`
    INSERT INTO dosen (id, user_id, nidn, prodi, bidang)
    VALUES ('12121212-1212-4121-8121-121212121227', ${U.dosen.id}, '12121216', 'Teknik Informatika', 'Uji GraphQL')
    ON CONFLICT (id) DO NOTHING`
  // Temp pengurus = pengurus HMJ (konteks organisasi) — syarat
  // requirePengurusOfOrg di service organisasi.
  await sql`
    INSERT INTO pengguna_peran (user_id, role, aktif, konteks_type, konteks_id)
    VALUES (${U.pengurus.id}, 'pengurus_ormawa', true, 'organisasi', ${SEED.orgHMJ})
    ON CONFLICT DO NOTHING`
  // Satu notifikasi milik temp mhs (untuk tandai-dibaca).
  await sql`
    INSERT INTO notifikasi (id, user_id, judul, isi, tipe, referensi_modul, referensi_id, sudah_dibaca)
    VALUES ('12121212-1212-4121-8121-121212121228', ${U.mhs.id}, 'Notifikasi uji GraphQL', 'Isi uji', 'sistem', 'Core', ${U.mhs.id}, false)
    ON CONFLICT (id) DO NOTHING`
  // Satu karya milik temp mhs, status diajukan (untuk kurasi).
  await sql`
    INSERT INTO karya_ilmiah (id, judul, penulis_id, pembimbing_id, prodi, tahun, jenis, abstrak, status)
    VALUES ('12121212-1212-4121-8121-121212121229', 'Karya uji GraphQL', ${U.mhs.id}, ${U.dosen.id}, 'Teknik Informatika', 2026, 'laporan', 'Abstrak uji.', 'diajukan')
    ON CONFLICT (id) DO NOTHING`
})

afterAll(async () => {
  const sql = getSql()
  const ids = Object.values(U).map((u) => u.id)
  for (const id of ids) {
    await sql`DELETE FROM sessions WHERE user_id = ${id}`
    await sql`DELETE FROM api_keys WHERE user_id = ${id}`
    await sql`DELETE FROM pengguna_peran WHERE user_id = ${id}`
  }
})

async function gqlData(cookie: string, query: string, variables?: Record<string, unknown>, extra?: Record<string, string>) {
  const res = await gql(cookie, query, variables, extra)
  const body = (await res.json()) as GqlBody
  if (res.status !== 200 || body.errors) {
    console.log('GQL FAIL', res.status, JSON.stringify(body).slice(0, 2000))
  }
  expect(res.status).toBe(200)
  expect(body.errors).toBeUndefined()
  return body.data as Record<string, any>
}

async function gqlForbidden(cookie: string, query: string, variables?: Record<string, unknown>) {
  const res = await gql(cookie, query, variables)
  expect(res.status).toBe(403)
  const body = (await res.json()) as GqlBody
  expect(body.data).toBeNull()
  expect(body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN')
}

// ID bersama antar-test (bun:test dalam satu file jalan berurutan).
const shared: Record<string, string> = {}

describe('GraphQL v2 — akademik', () => {
  test('jadwalKuliah + mataKuliah + pengumuman sebagai mahasiswa', async () => {
    const data = await gqlData(
      cookies.mhs,
      `query { jadwalKuliah(kelasId: "${SEED.kelasTI1A}") { items { id hari jamMulai mataKuliahNama } meta { total } }
        mataKuliah { items { id kode nama } meta { total } }
        pengumuman { items { id judul sasaranType } meta { total } } }`,
    )
    expect(data.jadwalKuliah.meta.total).toBeGreaterThanOrEqual(1)
    expect(data.jadwalKuliah.items[0].mataKuliahNama).toBe('Pemrograman Web')
    expect(data.mataKuliah.meta.total).toBeGreaterThanOrEqual(8)
    expect(data.pengumuman.meta.total).toBeGreaterThanOrEqual(1)
  })

  test('kelas detail TI-1A sebagai mahasiswa', async () => {
    const data = await gqlData(cookies.mhs, `query { kelas(id: "${SEED.kelasTI1A}") { id nama prodi jumlahMahasiswa mataKuliah { kode } } }`)
    expect(data.kelas.nama).toBe('TI-1A')
    expect(data.kelas.mataKuliah.length).toBeGreaterThanOrEqual(1)
  })

  test('createJadwal sebagai mahasiswa -> 403 FORBIDDEN + HTTP 403', async () => {
    await gqlForbidden(
      cookies.mhs,
      `mutation { createJadwal(input: { kelasId: "${SEED.kelasTI1A}", mataKuliahId: "${SEED.matkulTI101}", dosenId: "12121212-1212-4121-8121-121212121227", ruanganId: "${SEED.lab}", hari: "Jumat", jamMulai: "08:00", jamSelesai: "10:00" }) { id } }`,
    )
  })

  test('createJadwal + updateJadwal sebagai admin', async () => {
    const data = await gqlData(
      cookies.admin,
      `mutation { createJadwal(input: { kelasId: "${SEED.kelasTI1A}", mataKuliahId: "${SEED.matkulTI101}", dosenId: "12121212-1212-4121-8121-121212121227", ruanganId: "${SEED.lab}", hari: "Jumat", jamMulai: "08:00", jamSelesai: "10:00", pekan: "setiap_minggu" }) { id hari jamMulai tanggalPertemuan } }`,
    )
    expect(data.createJadwal.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(data.createJadwal.tanggalPertemuan.length).toBeGreaterThanOrEqual(1)
    shared.jadwalId = data.createJadwal.id
    const ubah = await gqlData(
      cookies.admin,
      `mutation { updateJadwal(id: "${shared.jadwalId}", input: { status: "diliburkan", alasan: "Libur uji GraphQL" }) { jadwalId status } }`,
    )
    expect(ubah.updateJadwal.status).toBe('diliburkan')
  })

  test('createTugas sebagai dosen + setTugasStatus sebagai mahasiswa', async () => {
    const judul = `Tugas uji GraphQL ${uniq()}`
    const data = await gqlData(
      cookies.dosen,
      `mutation($input: TugasInput!) { createTugas(input: $input) { id judul deadline jumlahMahasiswaSasaran } }`,
      { input: { mataKuliahId: SEED.matkulTI101, kelasId: SEED.kelasTI1A, judul, deadline: '2027-06-01T23:59:59+07:00' } },
    )
    expect(data.createTugas.judul).toBe(judul)
    shared.tugasId = data.createTugas.id
    const tugas = await gqlData(cookies.mhs, `query { tugas(kelasId: "${SEED.kelasTI1A}") { items { id judul statusSaya } } }`)
    expect(tugas.tugas.items.some((t: any) => t.id === shared.tugasId)).toBe(true)
    const selesai = await gqlData(cookies.mhs, `mutation { setTugasStatus(id: "${shared.tugasId}") { tugasId status selesaiAt sudahSelesaiSebelumnya } }`)
    expect(selesai.setTugasStatus.status).toBe('selesai')
  })

  test('createPengumuman sebagai admin (sasaran kampus — dosen tidak boleh, per service)', async () => {
    const judul = `Pengumuman uji ${uniq()}`
    const data = await gqlData(
      cookies.admin,
      `mutation($input: PengumumanInput!) { createPengumuman(input: $input) { id judul sasaranType } }`,
      { input: { judul, isi: 'Isi pengumuman uji.', sasaranType: 'kampus' } },
    )
    expect(data.createPengumuman.sasaranType).toBe('kampus')
  })
})

describe('GraphQL v2 — fasilitas', () => {
  test('fasilitas + availability sebagai mahasiswa', async () => {
    const data = await gqlData(
      cookies.mhs,
      `query { fasilitas { items { id kode nama status } meta { total } }
        fasilitasById(id: "${SEED.lab}") { id kode nama kapasitas }
        fasilitasAvailability(id: "${SEED.lab}", tanggal: "2027-02-02", dari: "08:00", sampai: "10:00") { fasilitasId tanggal slot { jamMulai jamSelesai status } } }`,
    )
    expect(data.fasilitas.meta.total).toBeGreaterThanOrEqual(2)
    expect(data.fasilitasById.kode).toBe('LAB-TI-01')
    expect(data.fasilitasAvailability.slot.length).toBeGreaterThanOrEqual(1)
  })

  test('createPeminjaman idempotensi replay: kunci sama 2x -> id sama, 1 baris', async () => {
    const key = `gql-mut-peminjaman-${uniq()}`
    const q = `mutation($input: PeminjamanInput!) { createPeminjaman(input: $input) { id fasilitasId tanggal status } }`
    const vars = { input: { fasilitasId: SEED.aula, tanggal: '2027-02-01', jamMulai: '08:00', jamSelesai: '09:00', keperluan: 'Uji GraphQL', jumlahOrang: 5 } }
    const first = await gqlData(cookies.mhs, q, vars, { 'idempotency-key': key })
    expect(first.createPeminjaman.status).toBe('menunggu')
    const second = await gqlData(cookies.mhs, q, vars, { 'idempotency-key': key })
    expect(second.createPeminjaman.id).toBe(first.createPeminjaman.id)
    shared.peminjamanId = first.createPeminjaman.id
    const list = await gqlData(
      cookies.mhs,
      `query { peminjaman(fasilitasId: "${SEED.aula}", tanggal: "2027-02-01") { meta { total } items { id } } }`,
    )
    expect(list.peminjaman.meta.total).toBe(1)
  })

  test('decide + handover + return peminjaman sebagai pengelola', async () => {
    const putus = await gqlData(
      cookies.pengelola,
      `mutation { decidePeminjaman(id: "${shared.peminjamanId}", keputusan: disetujui, catatanPengelola: "Disetujui uji") { id status } }`,
    )
    expect(putus.decidePeminjaman.status).toBe('disetujui')
    const serah = await gqlData(cookies.pengelola, `mutation { handoverPeminjaman(id: "${shared.peminjamanId}") { id status } }`)
    expect(serah.handoverPeminjaman.status).toBe('dipakai')
    const kembali = await gqlData(
      cookies.pengelola,
      `mutation { returnPeminjaman(id: "${shared.peminjamanId}", kondisiKembali: "baik") { id status kondisiKembali } }`,
    )
    expect(kembali.returnPeminjaman.status).toBe('selesai')
  })

  test('cancelPeminjaman sebagai mahasiswa + decide sebagai mahasiswa -> 403', async () => {
    const created = await gqlData(
      cookies.mhs,
      `mutation($input: PeminjamanInput!) { createPeminjaman(input: $input) { id status } }`,
      { input: { fasilitasId: SEED.aula, tanggal: '2027-02-03', jamMulai: '08:00', jamSelesai: '09:00', keperluan: 'Uji batal', jumlahOrang: 3 } },
    )
    const batal = await gqlData(
      cookies.mhs,
      `mutation { cancelPeminjaman(id: "${created.createPeminjaman.id}", alasanPembatalan: "Tidak jadi") { id status } }`,
    )
    expect(batal.cancelPeminjaman.status).toBe('batal')
    await gqlForbidden(cookies.mhs, `mutation { decidePeminjaman(id: "${created.createPeminjaman.id}", keputusan: disetujui) { id } }`)
  })
})

describe('GraphQL v2 — pengaduan', () => {
  test('laporan + laporanAnalitik sebagai admin', async () => {
    const data = await gqlData(
      cookies.admin,
      `query { laporan { items { id kategori status } meta { total } } laporanAnalitik { totalLaporan perStatus { status jumlah } } }`,
    )
    expect(data.laporan.meta.total).toBeGreaterThanOrEqual(1)
    expect(data.laporanAnalitik.totalLaporan).toBeGreaterThanOrEqual(1)
  })

  test('createReport + changeLaporanStatus + addLaporanUpdate', async () => {
    const deskripsi = `Laporan uji GraphQL ${uniq()}`
    const created = await gqlData(
      cookies.mhs,
      `mutation($input: LaporanInput!) { createReport(input: $input) { id kategori status } }`,
      { input: { kategori: 'kebersihan', lokasi: 'Ruang Uji', deskripsi } },
    )
    expect(created.createReport.status).toBe('diajukan')
    shared.laporanId = created.createReport.id
    const diubah = await gqlData(
      cookies.admin,
      `mutation { changeLaporanStatus(id: "${shared.laporanId}", status: diverifikasi, pesan: "Diterima dan diverifikasi") { id status } }`,
    )
    expect(diubah.changeLaporanStatus.status).toBe('diverifikasi')
    const update = await gqlData(
      cookies.admin,
      `mutation { addLaporanUpdate(id: "${shared.laporanId}", pesan: "Teknisi dijadwalkan.") { id statusBaru pesan } }`,
    )
    expect(update.addLaporanUpdate.statusBaru).toBe('diverifikasi')
    const detail = await gqlData(cookies.admin, `query { laporanById(id: "${shared.laporanId}") { id status riwayat { pesan } } }`)
    expect(detail.laporanById.riwayat.length).toBeGreaterThanOrEqual(2)
  })

  test('createReport sebagai dosen -> 403', async () => {
    await gqlForbidden(
      cookies.dosen,
      `mutation($input: LaporanInput!) { createReport(input: $input) { id } }`,
      { input: { kategori: 'kebersihan', lokasi: 'Ruang Uji', deskripsi: `Tidak boleh ${uniq()}` } },
    )
  })
})

describe('GraphQL v2 — organisasi', () => {
  test('organisasi + proker sebagai mahasiswa', async () => {
    const data = await gqlData(
      cookies.mhs,
      `query { organisasi { items { id nama jenis } meta { total } }
        organisasiById(id: "${SEED.orgHMJ}") { id nama jenis jumlahAnggota }
        proker { items { id nama status proposalStatus } meta { total } } }`,
    )
    expect(data.organisasi.meta.total).toBeGreaterThanOrEqual(1)
    expect(data.organisasiById.nama).toContain('Himpunan')
    expect(data.proker.meta.total).toBeGreaterThanOrEqual(0)
  })

  test('addMember + createProker + tugas proker + proposal sebagai pengurus/dosen', async () => {
    const anggota = await gqlData(
      cookies.pengurus,
      `mutation($input: AnggotaInput!) { addMember(organisasiId: "${SEED.orgHMJ}", input: $input) { id nama jabatan periode } }`,
      { input: { mahasiswaId: U.mhs.mhsId, jabatan: 'Anggota', periode: '2026/2027' } },
    )
    expect(anggota.addMember.jabatan).toBe('Anggota')
    const proker = await gqlData(
      cookies.pengurus,
      `mutation($input: ProkerInput!) { createProker(input: $input) { id nama status proposalStatus } }`,
      { input: { organisasiId: SEED.orgHMJ, nama: `Proker uji ${uniq()}`, tanggalMulai: '2027-01-10', tanggalSelesai: '2027-01-12', penanggungJawabId: U.mhs.mhsId } },
    )
    expect(proker.createProker.status).toBe('rencana')
    expect(proker.createProker.proposalStatus).toBe('draft')
    shared.prokerId = proker.createProker.id
    const tugas = await gqlData(
      cookies.pengurus,
      `mutation($input: TugasProkerInput!) { createTugasProker(prokerId: "${shared.prokerId}", input: $input) { id judul status penanggungJawabNama } }`,
      { input: { judul: 'Siapkan rundown', penanggungJawabId: U.mhs.mhsId, deadline: '2027-01-09' } },
    )
    expect(tugas.createTugasProker.status).toBe('belum')
    shared.tugasProkerId = tugas.createTugasProker.id
    const jalan = await gqlData(
      cookies.mhs,
      `mutation { updateTugasProkerStatus(id: "${shared.tugasProkerId}", status: berjalan) { id status } }`,
    )
    expect(jalan.updateTugasProkerStatus.status).toBe('berjalan')
    const ajukan = await gqlData(
      cookies.pengurus,
    // submitProposal: pembimbingId = dosen.id (baris tabel dosen), bukan users.id.
      `mutation { submitProposal(prokerId: "${shared.prokerId}", pembimbingId: "12121212-1212-4121-8121-121212121227") { id proposalStatus } }`,
    )
    expect(ajukan.submitProposal.proposalStatus).toBe('menunggu_pembimbing')
    const putus = await gqlData(
      cookies.dosen,
      `mutation { decideProposal(prokerId: "${shared.prokerId}", keputusan: setuju, catatan: "Lanjut ke jurusan") { id proposalStatus } }`,
    )
    expect(putus.decideProposal.proposalStatus).toBe('menunggu_jurusan')
  })

  test('createProker sebagai mahasiswa -> 403', async () => {
    await gqlForbidden(
      cookies.mhs,
      `mutation($input: ProkerInput!) { createProker(input: $input) { id } }`,
      { input: { organisasiId: SEED.orgHMJ, nama: `Tidak boleh ${uniq()}`, tanggalMulai: '2027-01-10', tanggalSelesai: '2027-01-12', penanggungJawabId: U.mhs.mhsId } },
    )
  })
})

describe('GraphQL v2 — event', () => {
  test('events + eventById seed sebagai mahasiswa', async () => {
    const data = await gqlData(
      cookies.mhs,
      `query { events { items { id judul status } meta { total } }
        eventById(id: "${SEED.eventSeed}") { id judul status tanggal } }`,
    )
    expect(data.events.meta.total).toBeGreaterThanOrEqual(1)
    expect(data.eventById.judul).toBe('Workshop Public Speaking')
  })

  test('createEvent sebagai mahasiswa -> 403', async () => {
    await gqlForbidden(
      cookies.panitia === undefined ? cookies.mhs : cookies.mhs,
      `mutation($input: EventInput!) { createEvent(input: $input) { id } }`,
      { input: { judul: `Tidak boleh ${uniq()}`, tanggal: '2027-03-01', jamMulai: '09:00', jamSelesai: '11:00', kuota: 10 } },
    )
  })

  test('alur penuh: buat (idempotensi handler) -> publish -> daftar -> berlangsung -> presensi -> sertifikat', async () => {
    // Jendela presensi dihitung dari tanggal+jam event — pakai hari ini
    // (WIB) dengan jam yang mencakup "sekarang", supaya lolos di CI kapan pun.
    const nowWib = new Date(Date.now() + 7 * 3600_000)
    const pad = (n: number) => String(n).padStart(2, '0')
    const tanggal = `${nowWib.getUTCFullYear()}-${pad(nowWib.getUTCMonth() + 1)}-${pad(nowWib.getUTCDate())}`
    const jamMulai = `${pad((nowWib.getUTCHours() + 23) % 24)}:${pad(nowWib.getUTCMinutes())}`
    const jamSelesai = `${pad((nowWib.getUTCHours() + 2) % 24)}:${pad(nowWib.getUTCMinutes())}`
    const judul = `Event uji GraphQL ${uniq()}`
    const key = `gql-mut-event-${uniq()}`
    const input = { judul, tanggal, jamMulai, jamSelesai, kuota: 10, lokasiTeks: 'Ruang Uji' }
    const q = `mutation($input: EventInput!) { createEvent(input: $input) { id judul status tanggal } }`
    const first = await gqlData(cookies.panitia, q, { input }, { 'idempotency-key': key })
    expect(first.createEvent.status).toBe('draft')
    // Replay handler-level: kunci sama -> event yang SAMA (tanpa baris ganda).
    const replay = await gqlData(cookies.panitia, q, { input }, { 'idempotency-key': key })
    expect(replay.createEvent.id).toBe(first.createEvent.id)
    const list = await gqlData(cookies.panitia, `query { events(tanggalDari: "${tanggal}", tanggalSampai: "${tanggal}") { meta { total } items { id judul } } }`)
    expect(list.events.items.filter((e: any) => e.judul === judul).length).toBe(1)
    shared.eventId = first.createEvent.id

    const pub = await gqlData(cookies.panitia, `mutation { publishEvent(id: "${shared.eventId}") { id status } }`)
    expect(pub.publishEvent.status).toBe('publikasi')
    const reg = await gqlData(cookies.mhs, `mutation { registerForEvent(eventId: "${shared.eventId}") { registrasi { id status } posisiAntrean } }`)
    expect(reg.registerForEvent.registrasi.status).toBe('terdaftar')
    const mulai = await gqlData(
      cookies.panitia,
      `mutation($input: EventUpdateInput!) { updateEvent(id: "${shared.eventId}", input: $input) { id status } }`,
      { input: { status: 'berlangsung' } },
    )
    expect(mulai.updateEvent.status).toBe('berlangsung')
    const token = await gqlData(cookies.panitia, `mutation { createQrToken(eventId: "${shared.eventId}") { id token status } }`)
    expect(token.createQrToken.token).toMatch(/^[A-Z0-9]{6}$/)
    const hadir = await gqlData(
      cookies.mhs,
      `mutation { recordAttendance(eventId: "${shared.eventId}", code: "${token.createQrToken.token}") { id metode sertifikatTerbitOtomatis } }`,
    )
    expect(hadir.recordAttendance.metode).toBe('kode_manual_demo')
    const terbit = await gqlData(cookies.panitia, `mutation { issueCertificates(eventId: "${shared.eventId}") { diterbitkan { id namaPeserta } sudahAda gagal { error } } }`)
    expect(terbit.issueCertificates.diterbitkan.length).toBeGreaterThanOrEqual(1)
    const rekap = await gqlData(cookies.panitia, `query { rekapEvent(eventId: "${shared.eventId}") { terdaftar hadir sertifikatTerbit } }`)
    expect(rekap.rekapEvent.hadir).toBeGreaterThanOrEqual(1)
    const saya = await gqlData(cookies.mhs, `query { sertifikatSaya { items { id namaEvent kodeVerifikasi } meta { total } } }`)
    expect(saya.sertifikatSaya.meta.total).toBeGreaterThanOrEqual(1)
    const regs = await gqlData(cookies.panitia, `query { registrasiEvent(eventId: "${shared.eventId}") { items { status } meta { total } } }`)
    expect(regs.registrasiEvent.items.some((r: any) => r.status === 'hadir')).toBe(true)
  })

  test('register lalu cancel sebagai mahasiswa (event kedua)', async () => {
    const created = await gqlData(
      cookies.panitia,
      `mutation($input: EventInput!) { createEvent(input: $input) { id } }`,
      { input: { judul: `Event batal ${uniq()}`, tanggal: '2027-03-01', jamMulai: '09:00', jamSelesai: '11:00', kuota: 5 } },
    )
    const eventId = created.createEvent.id
    await gqlData(cookies.panitia, `mutation { publishEvent(id: "${eventId}") { id status } }`)
    const reg = await gqlData(cookies.mhs, `mutation { registerForEvent(eventId: "${eventId}") { registrasi { status } } }`)
    expect(reg.registerForEvent.registrasi.status).toBe('terdaftar')
    const batal = await gqlData(cookies.mhs, `mutation { cancelRegistration(eventId: "${eventId}") { registrasi { status } dipromosikan { registrasiId } } }`)
    expect(batal.cancelRegistration.registrasi.status).toBe('batal')
    expect(batal.cancelRegistration.dipromosikan).toBeNull()
  })
})

describe('GraphQL v2 — perpustakaan', () => {
  test('buku + pinjamanBuku + usulanBuku sebagai mahasiswa', async () => {
    const data = await gqlData(
      cookies.mhs,
      `query { buku { items { id judul jumlahTersedia } meta { total } }
        bukuById(id: "${SEED.buku1}") { id judul penulis }
        pinjamanBuku { items { id status } meta { total } }
        usulanBuku { items { id judul status } meta { total } } }`,
    )
    expect(data.buku.meta.total).toBeGreaterThanOrEqual(8)
    expect(data.bukuById.judul).toBe('Pemrograman Web Modern')
  })

  test('createBook + borrowBook + returnBook + markLostBook', async () => {
    const judul = `Buku uji GraphQL ${uniq()}`
    const book = await gqlData(
      cookies.admin,
      `mutation($input: BukuInput!) { createBook(input: $input) { id judul jumlahTotal jumlahTersedia } }`,
      { input: { judul, penulis: 'Penguji', kategori: 'umum', jumlahTotal: 2 } },
    )
    expect(book.createBook.jumlahTersedia).toBe(2)
    shared.bukuId = book.createBook.id
    const pinjam = await gqlData(cookies.mhs, `mutation { borrowBook(bukuId: "${shared.bukuId}") { id status tanggalJatuhTempo terlambat } }`)
    expect(pinjam.borrowBook.status).toBe('dipinjam')
    shared.loanId = pinjam.borrowBook.id
    const kembali = await gqlData(cookies.mhs, `mutation { returnBook(id: "${shared.loanId}") { id status tanggalKembali } }`)
    expect(kembali.returnBook.status).toBe('dikembalikan')
    const pinjam2 = await gqlData(cookies.mhs, `mutation { borrowBook(bukuId: "${shared.bukuId}") { id status } }`)
    const hilang = await gqlData(cookies.admin, `mutation { markLostBook(id: "${pinjam2.borrowBook.id}") { id status } }`)
    expect(hilang.markLostBook.status).toBe('hilang')
  })

  test('suggestBook + decideSuggestion + createBook sebagai mahasiswa -> 403', async () => {
    const usul = await gqlData(
      cookies.mhs,
      `mutation($input: UsulanBukuInput!) { suggestBook(input: $input) { id judul status } }`,
      { input: { judul: `Usulan uji ${uniq()}`, penulis: 'Pengusul' } },
    )
    expect(usul.suggestBook.status).toBe('diajukan')
    const putus = await gqlData(
      cookies.admin,
      `mutation { decideSuggestion(id: "${usul.suggestBook.id}", status: disetujui, catatanAdmin: "Baik") { id status } }`,
    )
    expect(putus.decideSuggestion.status).toBe('disetujui')
    await gqlForbidden(
      cookies.mhs,
      `mutation($input: BukuInput!) { createBook(input: $input) { id } }`,
      { input: { judul: `Tidak boleh ${uniq()}`, penulis: 'X', kategori: 'umum', jumlahTotal: 1 } },
    )
  })
})

describe('GraphQL v2 — academia', () => {
  test('inputNilai sebagai dosen + nilaiSaya + transkrip sebagai mahasiswa', async () => {
    const nilai = await gqlData(
      cookies.dosen,
      `mutation($input: NilaiInput!) { inputNilai(input: $input) { nilai { id nilaiHuruf nilaiAngka } dibuatBaru } }`,
      { input: { mahasiswaId: U.mhs.id, mataKuliahId: SEED.matkulTI101, semester: '2026/2027-ganjil', nilaiHuruf: 'A' } },
    )
    expect(nilai.inputNilai.nilai.nilaiAngka).toBe(4)
    expect(nilai.inputNilai.dibuatBaru).toBe(true)
    const saya = await gqlData(cookies.mhs, `query { nilaiSaya { items { mataKuliahKode nilaiHuruf nilaiAngka } ipk totalSks } transkrip { ipkKumulatif totalSks semester { semester ipk } } }`)
    expect(saya.nilaiSaya.items.some((n: any) => n.mataKuliahKode === 'TI101' && n.nilaiHuruf === 'A')).toBe(true)
    expect(saya.nilaiSaya.ipk).toBe(4)
    expect(saya.transkrip.ipkKumulatif).toBe(4)
  })

  test('submitEdom + edomSaya sebagai mahasiswa', async () => {
    const edom = await gqlData(
      cookies.mhs,
      `mutation($input: EdomInput!) { submitEdom(input: $input) { id dosenNama skor1 skor5 } }`,
      { input: { dosenId: U.dosen.id, mataKuliahId: SEED.matkulTI101, semester: '2026/2027-ganjil', skor1: 5, skor2: 5, skor3: 5, skor4: 5, skor5: 5 } },
    )
    expect(edom.submitEdom.skor1).toBe(5)
    const saya = await gqlData(cookies.mhs, `query { edomSaya { items { id dosenId } meta { total } } }`)
    expect(saya.edomSaya.meta.total).toBeGreaterThanOrEqual(1)
  })

  test('recordPresensi sebagai dosen + presensiSesi', async () => {
    const presensi = await gqlData(
      cookies.dosen,
      `mutation($input: PresensiInput!) { recordPresensi(input: $input) { id status mahasiswaId } }`,
      { input: { classSessionId: SEED.sesi1313, mahasiswaId: U.mhs.id, status: 'hadir' } },
    )
    expect(presensi.recordPresensi.status).toBe('hadir')
    const sesi = await gqlData(cookies.dosen, `query { presensiSesi(classSessionId: "${SEED.sesi1313}") { items { mahasiswaId status } meta { total } } }`)
    expect(sesi.presensiSesi.items.some((p: any) => p.mahasiswaId === U.mhs.id)).toBe(true)
  })

  test('daftarWisuda + wisudaSaya sebagai mahasiswa; inputNilai sebagai mahasiswa -> 403', async () => {
    const wisuda = await gqlData(cookies.mhs, `mutation { daftarWisuda(periode: "2027-Ganjil") { id periode status } }`)
    expect(wisuda.daftarWisuda.status).toBe('diajukan')
    const saya = await gqlData(cookies.mhs, `query { wisudaSaya { items { id periode status } meta { total } } }`)
    expect(saya.wisudaSaya.meta.total).toBeGreaterThanOrEqual(1)
    await gqlForbidden(
      cookies.mhs,
      `mutation($input: NilaiInput!) { inputNilai(input: $input) { nilai { id } } }`,
      { input: { mahasiswaId: U.mhs.id, mataKuliahId: SEED.matkulTI101, semester: '2026/2027-ganjil', nilaiHuruf: 'B' } },
    )
  })
})

describe('GraphQL v2 — repository', () => {
  test('karya + karyaById + kurasiKarya sebagai admin', async () => {
    const data = await gqlData(
      cookies.mhs,
      `query { karya { items { id judul status } meta { total } }
        karyaById(id: "12121212-1212-4121-8121-121212121229") { id judul status adaFile } }`,
    )
    expect(data.karya.meta.total).toBeGreaterThanOrEqual(8)
    expect(data.karyaById.status).toBe('diajukan')
    const kurasi = await gqlData(
      cookies.admin,
      `mutation { kurasiKarya(id: "12121212-1212-4121-8121-121212121229", status: disetujui) { id status } }`,
    )
    expect(kurasi.kurasiKarya.status).toBe('disetujui')
  })

  test('kurasiKarya sebagai mahasiswa -> 403', async () => {
    await gqlForbidden(cookies.mhs, `mutation { kurasiKarya(id: "12121212-1212-4121-8121-121212121229", status: ditolak) { id } }`)
  })
})

describe('GraphQL v2 — e-learning', () => {
  test('kursus + kursusDetail + kuisById (kunci null untuk mahasiswa)', async () => {
    const data = await gqlData(
      cookies.mhs,
      `query { kursus { items { id judul status } meta { total } }
        kursusDetail(id: "${SEED.kursusSeed}") { kursus { id judul } materi { id judul tipe } kuis { id judul } lab { id judul bahasa } }
        kuisById(id: "${SEED.kuisSeed}") { id judul status soal { id kunci bobot } } }`,
    )
    expect(data.kursus.meta.total).toBeGreaterThanOrEqual(1)
    expect(data.kursusDetail.materi.length).toBe(3)
    expect(data.kursusDetail.kuis.length).toBe(1)
    expect(data.kursusDetail.lab.length).toBe(2)
    expect(data.kuisById.soal.length).toBe(5)
    expect(data.kuisById.soal.every((s: any) => s.kunci === null)).toBe(true)
  })

  test('jawabKuis + hasilKuis sebagai mahasiswa', async () => {
    const jawaban = SEED.soalSeed.map((soalId, i) => ({ soalId, jawaban: ['A', 'B', 'C', 'A', 'A'][i] }))
    const hasil = await gqlData(
      cookies.mhs,
      `mutation($kuisId: ID!, $jawaban: [JawabanKuisInput!]!) { jawabKuis(kuisId: $kuisId, jawaban: $jawaban) { id nilai status rincian { soalId benar } } }`,
      { kuisId: SEED.kuisSeed, jawaban },
    )
    expect(hasil.jawabKuis.nilai).toBe(100)
    expect(hasil.jawabKuis.rincian.every((r: any) => r.benar)).toBe(true)
    const rekap = await gqlData(cookies.mhs, `query { hasilKuis(kuisId: "${SEED.kuisSeed}") { kuisId mode percobaan { nilai } } }`)
    expect(rekap.hasilKuis.mode).toBe('saya')
    expect(rekap.hasilKuis.percobaan.nilai).toBe(100)
  })

  test('createKursus + createMateri sebagai dosen; kumpulkanLab sebagai mahasiswa', async () => {
    const kursus = await gqlData(
      cookies.dosen,
      `mutation($input: KursusInput!) { createKursus(input: $input) { id judul dosenId status } }`,
      { input: { mataKuliahId: SEED.matkulTI101, judul: `Kursus uji ${uniq()}`, dosenId: U.dosen.id } },
    )
    expect(kursus.createKursus.status).toBe('aktif')
    shared.kursusId = kursus.createKursus.id
    const materi = await gqlData(
      cookies.dosen,
      `mutation($input: MateriInput!) { createMateri(kursusId: "${shared.kursusId}", input: $input) { id judul tipe } }`,
      { input: { judul: 'Materi uji', tipe: 'teks', isi: 'Isi materi uji.' } },
    )
    expect(materi.createMateri.tipe).toBe('teks')
    const lab = await gqlData(
      cookies.mhs,
      `mutation { kumpulkanLab(labId: "${SEED.labSeed}", kode: "def jumlah_genap(n): return 30", bahasa: "python") { id status nilai } }`,
    )
    expect(lab.kumpulkanLab.status).toBe('dikumpulkan')
  })

  test('createKursus sebagai mahasiswa -> 403', async () => {
    await gqlForbidden(
      cookies.mhs,
      `mutation($input: KursusInput!) { createKursus(input: $input) { id } }`,
      { input: { mataKuliahId: SEED.matkulTI101, judul: `Tidak boleh ${uniq()}` } },
    )
  })
})

describe('GraphQL v2 — surat + beasiswa + dokumen', () => {
  test('ajukanSurat + suratSaya + putuskanSurat', async () => {
    const surat = await gqlData(
      cookies.mhs,
      `mutation($input: SuratInput!) { ajukanSurat(input: $input) { id jenis status } }`,
      { input: { jenis: 'aktif', keperluan: `Keperluan uji ${uniq()}` } },
    )
    expect(surat.ajukanSurat.status).toBe('diajukan')
    shared.suratId = surat.ajukanSurat.id
    const saya = await gqlData(cookies.mhs, `query { suratSaya { items { id jenis status } meta { total } } }`)
    expect(saya.suratSaya.items.some((s: any) => s.id === shared.suratId)).toBe(true)
    const putus = await gqlData(cookies.admin, `mutation { putuskanSurat(id: "${shared.suratId}", status: diproses) { id status } }`)
    expect(putus.putuskanSurat.status).toBe('diproses')
  })

  test('ajukanSurat sebagai dosen -> 403', async () => {
    await gqlForbidden(
      cookies.dosen,
      `mutation($input: SuratInput!) { ajukanSurat(input: $input) { id } }`,
      { input: { jenis: 'aktif', keperluan: `Tidak boleh ${uniq()}` } },
    )
  })

  test('beasiswa + ajukanBeasiswa + putuskanPengajuanBeasiswa', async () => {
    const list = await gqlData(cookies.mhs, `query { beasiswa { items { id nama dibuka } meta { total } } }`)
    expect(list.beasiswa.meta.total).toBe(5)
    const ajukan = await gqlData(cookies.mhs, `mutation { ajukanBeasiswa(beasiswaId: "${SEED.beasiswaADIK}") { id beasiswaNama status } }`)
    expect(ajukan.ajukanBeasiswa.status).toBe('diajukan')
    shared.pengajuanId = ajukan.ajukanBeasiswa.id
    const saya = await gqlData(cookies.mhs, `query { pengajuanBeasiswaSaya { items { id status } meta { total } } }`)
    expect(saya.pengajuanBeasiswaSaya.items.some((p: any) => p.id === shared.pengajuanId)).toBe(true)
    const putus = await gqlData(
      cookies.admin,
      `mutation { putuskanPengajuanBeasiswa(id: "${shared.pengajuanId}", status: lolos_berkas) { id status } }`,
    )
    expect(putus.putuskanPengajuanBeasiswa.status).toBe('lolos_berkas')
  })

  test('putuskanPengajuanBeasiswa sebagai mahasiswa -> 403', async () => {
    await gqlForbidden(cookies.mhs, `mutation { putuskanPengajuanBeasiswa(id: "${shared.pengajuanId}", status: diterima) { id } }`)
  })

  test('dokumen + create/update/delete; delete sebagai admin -> 403', async () => {
    const list = await gqlData(cookies.mhs, `query { dokumen { items { id judul kategori } meta { total } } }`)
    expect(list.dokumen.meta.total).toBeGreaterThanOrEqual(8)
    const judul = `Dokumen uji ${uniq()}`
    const created = await gqlData(
      cookies.admin,
      `mutation($input: DokumenInput!) { createDokumen(input: $input) { id judul kategori unit } }`,
      { input: { judul, kategori: 'lainnya', unit: 'Rektorat', deskripsi: 'Dokumen uji GraphQL.' } },
    )
    expect(created.createDokumen.kategori).toBe('lainnya')
    const docId = created.createDokumen.id
    await gqlForbidden(cookies.admin, `mutation { deleteDokumen(id: "${docId}") { id } }`)
    const updated = await gqlData(
      cookies.admin,
      `mutation($input: DokumenInput!) { updateDokumen(id: "${docId}", input: $input) { id judul } }`,
      { input: { judul: `${judul} (revisi)`, kategori: 'lainnya', unit: 'Rektorat', deskripsi: 'Dokumen uji GraphQL.' } },
    )
    expect(updated.updateDokumen.judul).toContain('(revisi)')
    const hapus = await gqlData(cookies.superadmin, `mutation { deleteDokumen(id: "${docId}") { id judul } }`)
    expect(hapus.deleteDokumen.id).toBe(docId)
  })
})

describe('GraphQL v2 — access-logs + core', () => {
  test('accessLogs sebagai admin; sebagai mahasiswa -> 403', async () => {
    const data = await gqlData(cookies.admin, `query { accessLogs { items { id method path status } meta { total } } }`)
    expect(typeof data.accessLogs.meta.total).toBe('number')
    await gqlForbidden(cookies.mhs, `query { accessLogs { items { id } meta { total } } }`)
  })

  test('dashboard + search + kalender + konflikKalender sebagai mahasiswa', async () => {
    const data = await gqlData(
      cookies.mhs,
      `query { dashboard { tanggal kuliahHariIni { mataKuliah } tugasMendesak { judul } unreadCount }
        search(q: "Pemrograman") { q jadwal { mataKuliah } fasilitas { nama } }
        kalender { items { sumber judul tanggal } dari sampai }
        konflikKalender(fasilitasId: "${SEED.lab}", tanggal: "2027-02-02", jamMulai: "08:00", jamSelesai: "09:00") { bentrok penabrak { sumber } } }`,
    )
    expect(typeof data.dashboard.tanggal).toBe('string')
    expect(typeof data.dashboard.unreadCount).toBe('number')
    expect(data.search.q).toBe('Pemrograman')
    expect(Array.isArray(data.kalender.items)).toBe(true)
    expect(data.konflikKalender.bentrok).toBe(false)
  })

  test('notifikasi: daftar + tandai dibaca + tandai semua', async () => {
    const list = await gqlData(cookies.mhs, `query { notifikasi { items { id judul sudahDibaca } meta { total } } notifikasiUnreadCount }`)
    expect(list.notifikasi.meta.total).toBeGreaterThanOrEqual(1)
    expect(list.notifikasiUnreadCount).toBeGreaterThanOrEqual(1)
    const satu = await gqlData(
      cookies.mhs,
      `mutation { tandaiNotifikasiDibaca(id: "12121212-1212-4121-8121-121212121228") { id sudahDibaca } }`,
    )
    expect(satu.tandaiNotifikasiDibaca.sudahDibaca).toBe(true)
    const semua = await gqlData(cookies.mhs, `mutation { tandaiSemuaNotifikasiDibaca { updated } }`)
    expect(typeof semua.tandaiSemuaNotifikasiDibaca.updated).toBe('number')
  })

  test('idempotensi handler: kunci sama di mutasi BERBEDA -> keduanya jalan (bukan replay)', async () => {
    // Regresi Fase 4: resourceId handler-level dulu hanya operationName
    // (tanpa operationName -> 'mutation' untuk semua mutasi) — mutasi kedua
    // dengan kunci sama mengembalikan respons mutasi pertama tanpa dieksekusi.
    const key = `gql-mut-cross-${uniq()}`
    const judul = `Event tabrakan ${uniq()}`
    const created = await gqlData(
      cookies.panitia,
      `mutation($input: EventInput!) { createEvent(input: $input) { id judul status } }`,
      { input: { judul, tanggal: '2027-03-01', jamMulai: '09:00', jamSelesai: '11:00', kuota: 10 } },
      { 'idempotency-key': key },
    )
    expect(created.createEvent.judul).toBe(judul)
    // Mutasi BERBEDA, kunci SAMA, tanpa operationName -> harus dieksekusi
    // sendiri, bukan mengembalikan respons createEvent yang tersimpan.
    const tandai = await gqlData(
      cookies.panitia,
      `mutation { tandaiSemuaNotifikasiDibaca { updated } }`,
      undefined,
      { 'idempotency-key': key },
    )
    expect(tandai.tandaiSemuaNotifikasiDibaca).toBeDefined()
    expect(typeof tandai.tandaiSemuaNotifikasiDibaca.updated).toBe('number')
    expect(tandai.createEvent).toBeUndefined()
    // Dan event pertama memang terbuat (bukan replay kosong).
    const cek = await gqlData(cookies.panitia, `query { eventById(id: "${created.createEvent.id}") { id judul } }`)
    expect(cek.eventById.judul).toBe(judul)
  })

  test('idempotensi handler: mutasi fragment-first BERBEDA + kunci sama -> keduanya jalan', async () => {
    // Regresi putaran 29 security (TERBUKTI live): resourceId dulu hanya
    // membaca seleksi pertama bila kind === 'Field' — dokumen fragment-first
    // jatuh ke 'mutation:unknown' dan bertabrakan antar-mutasi berbeda.
    const key = `gql-mut-frag-${uniq()}`
    const a = await gqlData(
      cookies.mhs,
      `mutation { ...F1 } fragment F1 on Mutation { tandaiSemuaNotifikasiDibaca { updated } }`,
      undefined,
      { 'idempotency-key': key },
    )
    expect(typeof a.tandaiSemuaNotifikasiDibaca.updated).toBe('number')
    // Mutasi BERBEDA yang juga diawali fragment spread, kunci SAMA -> harus
    // dieksekusi sendiri, bukan mengembalikan respons A yang tersimpan.
    const b = await gqlData(
      cookies.mhs,
      `mutation { ...F2 } fragment F2 on Mutation { tandaiNotifikasiDibaca(id: "12121212-1212-4121-8121-121212121228") { id sudahDibaca } }`,
      undefined,
      { 'idempotency-key': key },
    )
    expect(b.tandaiNotifikasiDibaca).toBeDefined()
    expect(b.tandaiNotifikasiDibaca.sudahDibaca).toBe(true)
    expect(b.tandaiSemuaNotifikasiDibaca).toBeUndefined()
  })

  test('idempotensi handler: mutasi SAMA + alias berbeda + kunci sama -> keduanya jalan, respons berkunci alias sendiri', async () => {
    // Regresi putaran 30 security (TERBUKTI live): collectMutationFields
    // dulu hanya mengumpulkan sel.name.value — dokumen B dengan alias
    // berbeda tapi field sama berbagi resourceId dengan A, dan replay
    // mengembalikan respons berkunci alias A (data.b1 undefined).
    const key = `gql-mut-alias-${uniq()}`
    const a = await gqlData(
      cookies.mhs,
      `mutation { a1: tandaiSemuaNotifikasiDibaca { updated } }`,
      undefined,
      { 'idempotency-key': key },
    )
    expect(typeof a.a1.updated).toBe('number')
    // Field SAMA, alias BERBEDA, kunci SAMA -> harus dieksekusi sendiri,
    // respons berkunci aliasnya sendiri (b1), bukan replay berkunci a1.
    const b = await gqlData(
      cookies.mhs,
      `mutation { b1: tandaiSemuaNotifikasiDibaca { updated } }`,
      undefined,
      { 'idempotency-key': key },
    )
    expect(b.b1).toBeDefined()
    expect(typeof b.b1.updated).toBe('number')
    expect(b.a1).toBeUndefined()
    // Replay dokumen B yang sama persis (alias sama) -> respons tersimpan
    // berkunci b1.
    const b2 = await gqlData(
      cookies.mhs,
      `mutation { b1: tandaiSemuaNotifikasiDibaca { updated } }`,
      undefined,
      { 'idempotency-key': key },
    )
    expect(b2.b1).toBeDefined()
    expect(typeof b2.b1.updated).toBe('number')
    expect(b2.a1).toBeUndefined()
  })

  test('idempotensi handler: dokumen multi-field (service-handled pertama) + retry -> tidak ada eksekusi ulang', async () => {
    // Regresi putaran 29 backend: handlerIdempotent dulu hanya ditentukan
    // field PERTAMA — bila field pertama service-handled (createPeminjaman),
    // handler tidak menyimpan apa pun dan retry mengeksekusi ulang field
    // kedua (ajukanSurat) sehingga surat duplikat.
    const key = `gql-mut-multi-${uniq()}`
    const keperluan = `Keperluan multi ${uniq()}`
    const sebelum = await gqlData(cookies.mhs, `query { suratSaya { meta { total } } }`)
    const totalAwal = sebelum.suratSaya.meta.total
    const doc = `mutation($pinjam: PeminjamanInput!, $surat: SuratInput!) { createPeminjaman(input: $pinjam) { id status } ajukanSurat(input: $surat) { id jenis status } }`
    const vars = {
      // Senin 2027-02-08 (BUKAN Kamis/Jumat): peminjaman menulis reservasi
      // ruangan Aula — fixture A03 academic.contract.test.ts membuat jadwal
      // segar Kamis/Jumat di Aula yang sama; tanggal Jumat (2027-02-05)
      // membuat fixture itu gagal 201 dengan FIXTURE BENTROK.
      pinjam: { fasilitasId: SEED.aula, tanggal: '2027-02-08', jamMulai: '08:00', jamSelesai: '09:00', keperluan: 'Uji multi-field', jumlahOrang: 5 },
      surat: { jenis: 'aktif', keperluan },
    }
    const first = await gqlData(cookies.mhs, doc, vars, { 'idempotency-key': key })
    expect(first.createPeminjaman.status).toBe('menunggu')
    expect(first.ajukanSurat.status).toBe('diajukan')
    const sesudah1 = await gqlData(cookies.mhs, `query { suratSaya { meta { total } } }`)
    expect(sesudah1.suratSaya.meta.total).toBe(totalAwal + 1)
    // Retry kunci sama -> respons tersimpan utuh (id peminjaman + surat sama),
    // dan TIDAK ada surat kedua yang terbuat.
    const second = await gqlData(cookies.mhs, doc, vars, { 'idempotency-key': key })
    expect(second.createPeminjaman.id).toBe(first.createPeminjaman.id)
    expect(second.ajukanSurat.id).toBe(first.ajukanSurat.id)
    const sesudah2 = await gqlData(cookies.mhs, `query { suratSaya { meta { total } } }`)
    expect(sesudah2.suratSaya.meta.total).toBe(totalAwal + 1)
  })
})
