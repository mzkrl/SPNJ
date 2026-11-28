// SuperPNJ — apps/backend/src/graphql/schema.ts — skema GraphQL v2 (SDL).
// Dipakai `buildSchema` (graphql-js murni, tanpa server GraphQL tambahan):
// satu-satunya dependensi baru adalah paket `graphql` itu sendiri.
// REST v1 TIDAK berubah — v2 hidup berdampingan di /api/v2/graphql.
// Cakupan: seluruh modul REST yang punya padanan JSON (akademik, fasilitas,
// pengaduan, organisasi, event, perpustakaan, academia, repository,
// e-learning, surat, beasiswa, dokumen, access-logs, kalender/dashboard/
// pencarian, notifikasi). TIDAK tercakup: query publik tanpa auth (pra-cek
// app.ts mewajibkan auth di route ini), mutasi login/logout/switch-role/me,
// manajemen api-keys, upload file, stream unduhan (kecuali
// repository.getUnduhUrl yang mengembalikan presigned URL).

import { buildSchema, type GraphQLSchema } from 'graphql'

export const typeDefs = /* GraphQL */ `
  type Me {
    id: ID!
    nama: String!
    activeRole: String!
  }

  type PageMeta {
    page: Int!
    perPage: Int!
    total: Int!
    totalPages: Int!
  }

  enum LaporanStatus { diajukan diverifikasi ditindaklanjuti selesai ditolak }
  enum LaporanKategori { kerusakan_fasilitas kebersihan pelayanan_administrasi lainnya }
  enum PeminjamanStatus { menunggu disetujui ditolak dipakai selesai batal }
  enum FasilitasStatus { tersedia maintenance nonaktif }
  enum FasilitasJenis { lab ruang_kelas aula perangkat }
  enum PeminjamanBukuStatus { dipinjam dikembalikan hilang }
  enum UsulanBukuStatus { diajukan disetujui ditolak }
  enum EventStatus { draft publikasi berlangsung selesai dibatalkan }
  enum RegistrasiStatus { terdaftar waiting_list batal hadir }
  enum QrTokenStatus { aktif kedaluwarsa dicabut }
  enum SuratStatus { diajukan diproses selesai ditolak }
  enum SuratJenis { aktif beasiswa visa lainnya }
  enum WisudaStatus { diajukan diverifikasi disetujui ditolak }
  enum ProkerStatus { rencana berjalan selesai dibatalkan }
  enum ProposalStatus { draft menunggu_pembimbing menunggu_jurusan disetujui ditolak }
  enum TugasProkerStatus { belum berjalan selesai }
  enum OrganisasiJenis { MPM BEM HMJ UKM KSM BO SMPK }
  enum PresensiStatus { hadir izin sakit alpa }
  enum PengajuanBeasiswaStatus { diajukan lolos_berkas diterima ditolak }
  enum DokumenKategori { peraturan sop_mutu arsip ketetapan_senat lainnya }
  enum KursusStatus { aktif arsip }
  enum KuisStatus { draft dibuka ditutup }
  enum KaryaStatus { diajukan disetujui ditolak dipublikasikan }
  enum KeputusanPeminjaman { disetujui ditolak }
  enum KeputusanProposal { setuju tolak }
  enum PutusanSurat { diproses selesai ditolak }
  enum PutusanBeasiswa { lolos_berkas diterima ditolak }
  enum KurasiKarya { disetujui ditolak dipublikasikan }

  # --- Akademik ---
  type JadwalPola {
    id: ID!
    kelasId: ID!
    mataKuliahId: ID!
    mataKuliahKode: String
    mataKuliahNama: String
    sks: Int
    dosenId: ID
    dosenNama: String
    ruanganId: ID
    hari: String
    jamMulai: String
    jamSelesai: String
    pekan: String
    status: String
    alasan: String
  }
  type JadwalPolaPage { items: [JadwalPola!]!, meta: PageMeta! }

  type KelasAnggota { id: ID!, nama: String, nim: String }
  type KelasMataKuliah { id: ID!, kode: String, nama: String, sks: Int }
  type KelasWali { id: ID!, nama: String, nidn: String }
  type KelasDetail {
    id: ID!
    nama: String
    prodi: String
    angkatan: Int
    waliKelasId: ID
    waliKelas: KelasWali
    jumlahMahasiswa: Int
    mahasiswa: [KelasAnggota!]!
    mataKuliah: [KelasMataKuliah!]!
  }

  type MataKuliah {
    id: ID!
    kode: String
    nama: String
    sks: Int
    semester: Int
    prodi: String
  }
  type MataKuliahPage { items: [MataKuliah!]!, meta: PageMeta! }

  type Tugas {
    id: ID!
    mataKuliahId: ID
    mataKuliahKode: String
    mataKuliahNama: String
    kelasId: ID
    kelasNama: String
    judul: String
    deskripsi: String
    deadline: String
    dibuatOlehDosenId: ID
    tautanKumpul: String
    status: String
    statusSaya: String
    selesaiAt: String
  }
  type TugasPage { items: [Tugas!]!, meta: PageMeta! }

  type Pengumuman {
    id: ID!
    judul: String
    isi: String
    sasaranType: String
    sasaranId: ID
    prioritas: String
    dibuatOleh: String
    createdAt: String
  }
  type PengumumanPage { items: [Pengumuman!]!, meta: PageMeta! }

  type JadwalDibuat {
    id: ID!
    kelasId: ID
    mataKuliahId: ID
    dosenId: ID
    ruanganId: ID
    hari: String
    jamMulai: String
    jamSelesai: String
    pekan: String
    tanggalPertemuan: [String!]!
  }
  type JadwalDiubah {
    jadwalId: ID
    kelasId: ID
    scope: String
    tanggal: String
    status: String
    jamMulai: String
    jamSelesai: String
    ruanganId: ID
    pertemuanDiubah: Int
  }
  type TugasDibuat {
    id: ID!
    mataKuliahId: ID
    kelasId: ID
    judul: String
    deadline: String
    jumlahMahasiswaSasaran: Int
  }
  type TugasStatusHasil {
    tugasId: ID
    mahasiswaId: ID
    status: String
    selesaiAt: String
    sudahSelesaiSebelumnya: Boolean
  }
  type PengumumanDibuat {
    id: ID!
    judul: String
    sasaranType: String
    sasaranId: ID
    prioritas: String
  }

  input JadwalInput {
    kelasId: ID!
    mataKuliahId: ID!
    dosenId: ID!
    ruanganId: ID!
    hari: String!
    jamMulai: String!
    jamSelesai: String!
    pekan: String
  }
  input JadwalUpdateInput {
    tanggal: String
    jamMulai: String
    jamSelesai: String
    ruanganId: ID
    dosenId: ID
    status: String
    alasan: String
    konfirmasiBentrok: Boolean
  }
  input TugasInput {
    mataKuliahId: ID!
    kelasId: ID!
    judul: String!
    deskripsi: String
    deadline: String!
    tautanKumpul: String
  }
  input PengumumanInput {
    judul: String!
    isi: String!
    sasaranType: String!
    sasaranId: ID
    prioritas: String
  }

  # --- Fasilitas ---
  type Fasilitas {
    id: ID!
    kode: String
    nama: String
    jenis: FasilitasJenis
    gedung: String
    kapasitas: Int
    deskripsi: String
    fotoUrl: String
    status: FasilitasStatus
  }
  type FasilitasPage { items: [Fasilitas!]!, meta: PageMeta! }

  type Peminjaman {
    id: ID!
    fasilitasId: ID
    fasilitasNama: String
    peminjamId: ID
    tanggal: String
    jamMulai: String
    jamSelesai: String
    keperluan: String
    jumlahOrang: Int
    status: PeminjamanStatus
    disetujuiOleh: String
    catatanPengelola: String
    kondisiKembali: String
    createdAt: String
  }
  type PeminjamanPage { items: [Peminjaman!]!, meta: PageMeta! }

  type AvailabilitySlot {
    jamMulai: String
    jamSelesai: String
    status: String
    penyebab: String
  }
  type FasilitasAvailability {
    fasilitasId: ID
    tanggal: String
    slot: [AvailabilitySlot!]!
  }

  input PeminjamanInput {
    fasilitasId: ID!
    tanggal: String!
    jamMulai: String!
    jamSelesai: String!
    keperluan: String!
    jumlahOrang: Int!
  }

  # --- Pengaduan ---
  type Laporan {
    id: ID!
    kategori: LaporanKategori
    lokasi: String
    fasilitasId: ID
    deskripsi: String
    fotoUrl: String
    status: LaporanStatus
    petugasId: ID
    eta: String
    createdAt: String
    updatedAt: String
  }
  type LaporanPage { items: [Laporan!]!, meta: PageMeta! }

  type LaporanUpdate {
    id: ID!
    laporanId: ID
    penulisId: ID
    statusBaru: LaporanStatus
    pesan: String
    lampiranUrl: String
    createdAt: String
  }
  type LaporanDetail {
    id: ID!
    kategori: LaporanKategori
    lokasi: String
    fasilitasId: ID
    deskripsi: String
    fotoUrl: String
    status: LaporanStatus
    petugasId: ID
    eta: String
    createdAt: String
    updatedAt: String
    riwayat: [LaporanUpdate!]!
  }

  type StatusJumlah { status: String, jumlah: Int }
  type KategoriJumlah { kategori: String, jumlah: Int }
  type LokasiJumlah { lokasi: String, jumlah: Int }
  type LaporanAnalitik {
    totalLaporan: Int!
    perStatus: [StatusJumlah!]!
    perKategori: [KategoriJumlah!]!
    lokasiTerbanyak: [LokasiJumlah!]!
    rataRataWaktuPenyelesaianJam: Float
  }

  input LaporanInput {
    kategori: LaporanKategori!
    lokasi: String!
    fasilitasId: ID
    deskripsi: String!
  }

  # --- Organisasi ---
  type Organisasi {
    id: ID!
    nama: String
    jenis: OrganisasiJenis
    jurusan: String
    deskripsi: String
    logoUrl: String
    anggotaAktif: Int
  }
  type OrganisasiPage { items: [Organisasi!]!, meta: PageMeta! }

  type AnggotaOrganisasi {
    id: ID!
    organisasiId: ID
    mahasiswaId: ID
    nama: String
    jabatan: String
    periode: String
    statusAktif: Boolean
  }
  type OrganisasiDetail {
    id: ID!
    nama: String
    jenis: OrganisasiJenis
    jurusan: String
    deskripsi: String
    logoUrl: String
    anggotaAktif: Int
    jumlahAnggotaAktif: Int
    jumlahAnggota: Int
    anggota: [AnggotaOrganisasi!]!
  }

  type Proker {
    id: ID!
    organisasiId: ID
    organisasiNama: String
    organisasiJenis: OrganisasiJenis
    organisasiJurusan: String
    nama: String
    deskripsi: String
    tanggalMulai: String
    tanggalSelesai: String
    status: ProkerStatus
    penanggungJawabId: ID
    penanggungJawabNama: String
    proposalStatus: ProposalStatus
    proposalTahapLabel: String
  }
  type ProkerPage { items: [Proker!]!, meta: PageMeta! }

  type TugasProker {
    id: ID!
    prokerId: ID
    judul: String
    penanggungJawabId: ID
    penanggungJawabNama: String
    deadline: String
    status: TugasProkerStatus
    selesaiAt: String
  }
  type Dokumentasi {
    id: ID!
    prokerId: ID
    judul: String
    berkasUrl: String
    jenis: String
    ukuranBytes: Int
    mimeType: String
    diunggahOleh: String
    createdAt: String
  }
  type ProkerDetail {
    id: ID!
    organisasiId: ID
    organisasiNama: String
    organisasiJenis: OrganisasiJenis
    organisasiJurusan: String
    nama: String
    deskripsi: String
    tanggalMulai: String
    tanggalSelesai: String
    status: ProkerStatus
    penanggungJawabId: ID
    penanggungJawabNama: String
    proposalStatus: ProposalStatus
    proposalTahapLabel: String
    tugas: [TugasProker!]!
    dokumentasi: [Dokumentasi!]!
  }

  input AnggotaInput { mahasiswaId: ID!, jabatan: String!, periode: String! }
  input AnggotaUpdateInput { jabatan: String, statusAktif: Boolean }
  input ProkerInput {
    organisasiId: ID!
    nama: String!
    deskripsi: String
    tanggalMulai: String!
    tanggalSelesai: String!
    penanggungJawabId: ID!
  }
  input ProkerUpdateInput {
    nama: String
    deskripsi: String
    tanggalMulai: String
    tanggalSelesai: String
    status: ProkerStatus
  }
  input DokumentasiInput {
    judul: String!
    berkasUrl: String!
    jenis: String!
    ukuranBytes: Int
    mimeType: String
  }
  input TugasProkerInput { judul: String!, penanggungJawabId: ID!, deadline: String! }

  # --- Event ---
  type Event {
    id: ID!
    judul: String
    deskripsi: String
    posterUrl: String
    penyelenggaraId: ID
    ruanganId: ID
    lokasiTeks: String
    tanggal: String
    jamMulai: String
    jamSelesai: String
    kuota: Int
    status: EventStatus
    terdaftar: Int
    hadir: Int
    waitingList: Int
    sisaKuota: Int
    createdAt: String
    updatedAt: String
  }
  type EventPage { items: [Event!]!, meta: PageMeta! }

  type EventDetail {
    id: ID!
    judul: String
    deskripsi: String
    posterUrl: String
    penyelenggaraId: ID
    ruanganId: ID
    lokasiTeks: String
    tanggal: String
    jamMulai: String
    jamSelesai: String
    kuota: Int
    status: EventStatus
    terdaftar: Int
    hadir: Int
    waitingList: Int
    sisaKuota: Int
    createdAt: String
    updatedAt: String
    registrasiSaya: RegistrasiStatus
  }

  type Registrasi {
    id: ID!
    eventId: ID
    mahasiswaId: ID
    namaPeserta: String
    status: RegistrasiStatus
    registeredAt: String
    posisiAntrean: Int
  }
  type RegistrasiPage { items: [Registrasi!]!, meta: PageMeta! }
  type RegistrasiHasil { registrasi: Registrasi!, posisiAntrean: Int }
  type PromosiWaitingList { registrasiId: ID, mahasiswaId: ID, userId: ID }
  type RegistrasiBatal { registrasi: Registrasi!, dipromosikan: PromosiWaitingList }

  type QrToken {
    id: ID!
    eventId: ID
    token: String
    berlakuDari: String
    berlakuSampai: String
    status: QrTokenStatus
  }

  type PresensiEvent {
    id: ID!
    registrasiId: ID
    eventId: ID
    mahasiswaId: ID
    metode: String
    waktuScan: String
    sertifikatTerbitOtomatis: Boolean
  }

  type RecapPendaftar {
    registrasiId: ID
    namaPeserta: String
    status: RegistrasiStatus
    registeredAt: String
  }
  type RecapSertifikat {
    id: ID
    namaPeserta: String
    kodeVerifikasi: String
    diterbitkanAt: String
  }
  type EventRecap {
    eventId: ID
    judul: String
    kuota: Int
    terdaftar: Int
    hadir: Int
    waitingList: Int
    batal: Int
    sisaKuota: Int
    sertifikatTerbit: Int
    pendaftar: [RecapPendaftar!]!
    sertifikat: [RecapSertifikat!]!
  }

  type Sertifikat {
    id: ID!
    registrasiId: ID
    eventId: ID
    kodeVerifikasi: String
    fileUrl: String
    namaPeserta: String
    namaEvent: String
    diterbitkanAt: String
  }
  type SertifikatPage { items: [Sertifikat!]!, meta: PageMeta! }
  type SertifikatGagal { registrasiId: ID, error: String }
  type SertifikatTerbit {
    diterbitkan: [Sertifikat!]!
    sudahAda: Int!
    gagal: [SertifikatGagal!]!
  }
  type SertifikatUnduh {
    key: String
    filename: String
    mime: String
    sertifikat: Sertifikat!
  }

  input EventInput {
    judul: String!
    deskripsi: String
    posterUrl: String
    ruanganId: ID
    lokasiTeks: String
    tanggal: String!
    jamMulai: String!
    jamSelesai: String!
    kuota: Int!
  }
  input EventUpdateInput {
    judul: String
    deskripsi: String
    posterUrl: String
    ruanganId: ID
    lokasiTeks: String
    tanggal: String
    jamMulai: String
    jamSelesai: String
    kuota: Int
    status: EventStatus
  }

  # --- Perpustakaan ---
  type Buku {
    id: ID!
    isbn: String
    judul: String
    penulis: String
    penerbit: String
    tahunTerbit: Int
    kategori: String
    jumlahTotal: Int
    jumlahTersedia: Int
    rak: String
    deskripsi: String
    createdAt: String
  }
  type BukuPage { items: [Buku!]!, meta: PageMeta! }

  type PinjamanBuku {
    id: ID!
    bukuId: ID
    bukuJudul: String
    peminjamId: ID
    peminjamNama: String
    tanggalPinjam: String
    tanggalJatuhTempo: String
    tanggalKembali: String
    status: PeminjamanBukuStatus
    terlambat: Boolean
    createdAt: String
  }
  type PinjamanBukuPage { items: [PinjamanBuku!]!, meta: PageMeta! }

  type UsulanBuku {
    id: ID!
    pengusulId: ID
    pengusulNama: String
    judul: String
    penulis: String
    alasan: String
    status: UsulanBukuStatus
    diputuskanOleh: String
    catatanAdmin: String
    createdAt: String
  }
  type UsulanBukuPage { items: [UsulanBuku!]!, meta: PageMeta! }

  input BukuInput {
    isbn: String
    judul: String!
    penulis: String!
    penerbit: String
    tahunTerbit: Int
    kategori: String!
    jumlahTotal: Int!
    rak: String
    deskripsi: String
  }
  input UsulanBukuInput { judul: String!, penulis: String!, alasan: String }

  # --- Academia ---
  type Presensi {
    id: ID!
    classSessionId: ID
    tanggal: String
    mataKuliahKode: String
    mataKuliahNama: String
    jamMulai: String
    jamSelesai: String
    mahasiswaId: ID
    mahasiswaNama: String
    status: PresensiStatus
    dicatatOleh: String
    dicatatOlehNama: String
    catatan: String
    waktuPresensi: String
    createdAt: String
  }
  type PresensiRingkasan { hadir: Int, izin: Int, sakit: Int, alpa: Int, total: Int }
  type PresensiSaya { items: [Presensi!]!, ringkasan: PresensiRingkasan }
  type PresensiPage { items: [Presensi!]!, meta: PageMeta! }

  type Nilai {
    id: ID!
    mahasiswaId: ID
    mahasiswaNama: String
    mataKuliahId: ID
    mataKuliahKode: String
    mataKuliahNama: String
    sks: Int
    semester: String
    nilaiHuruf: String
    nilaiAngka: Float
    diinputOleh: String
    createdAt: String
    updatedAt: String
  }
  type NilaiSaya { items: [Nilai!]!, ipk: Float, totalSks: Int }
  type NilaiPage { items: [Nilai!]!, meta: PageMeta! }
  type NilaiHasil { nilai: Nilai!, dibuatBaru: Boolean! }
  type TranskripSemester { semester: String, items: [Nilai!]!, ipk: Float, totalSks: Int }
  type Transkrip { semester: [TranskripSemester!]!, ipkKumulatif: Float, totalSks: Int }

  type Edom {
    id: ID!
    mahasiswaId: ID
    dosenId: ID
    dosenNama: String
    mataKuliahId: ID
    mataKuliahKode: String
    mataKuliahNama: String
    semester: String
    skor1: Int
    skor2: Int
    skor3: Int
    skor4: Int
    skor5: Int
    komentar: String
    createdAt: String
  }
  type EdomPage { items: [Edom!]!, meta: PageMeta! }
  type EdomRataRata {
    skor1: Float
    skor2: Float
    skor3: Float
    skor4: Float
    skor5: Float
    keseluruhan: Float
  }
  type EdomAgregat {
    dosenId: ID
    dosenNama: String
    semester: String
    jumlahResponden: Int
    rataRata: EdomRataRata
  }

  type Wisuda {
    id: ID!
    mahasiswaId: ID
    mahasiswaNama: String
    nim: String
    periode: String
    status: WisudaStatus
    catatan: String
    createdAt: String
    updatedAt: String
  }
  type WisudaPage { items: [Wisuda!]!, meta: PageMeta! }

  input PresensiInput {
    classSessionId: ID!
    mahasiswaId: ID
    status: PresensiStatus!
    catatan: String
  }
  input NilaiInput {
    mahasiswaId: ID!
    mataKuliahId: ID!
    semester: String!
    nilaiHuruf: String!
    nilaiAngka: Float
  }
  input EdomInput {
    dosenId: ID!
    mataKuliahId: ID!
    semester: String!
    skor1: Int!
    skor2: Int!
    skor3: Int!
    skor4: Int!
    skor5: Int!
    komentar: String
  }

  # --- Repository ---
  type Karya {
    id: ID!
    judul: String
    penulisId: ID
    penulisNama: String
    pembimbingId: ID
    pembimbingNama: String
    prodi: String
    tahun: Int
    jenis: String
    abstrak: String
    kataKunci: String
    fileNama: String
    adaFile: Boolean
    status: KaryaStatus
    unduhan: Int
    createdAt: String
    updatedAt: String
  }
  type KaryaPage { items: [Karya!]!, meta: PageMeta! }
  type KaryaUnduh { unduhUrl: String, fileNama: String, expiresIn: Int }

  # --- E-Learning ---
  type Kursus {
    id: ID!
    mataKuliahId: ID
    mataKuliahKode: String
    mataKuliahNama: String
    judul: String
    deskripsi: String
    dosenId: ID
    dosenNama: String
    status: KursusStatus
    createdAt: String
    updatedAt: String
  }
  type KursusPage { items: [Kursus!]!, meta: PageMeta! }

  type MateriKursus {
    id: ID!
    kursusId: ID
    judul: String
    tipe: String
    isi: String
    urutan: Int
    createdAt: String
    updatedAt: String
  }
  type MateriKursusPage { items: [MateriKursus!]!, meta: PageMeta! }
  type KuisRingkas {
    id: ID!
    kursusId: ID
    judul: String
    deskripsi: String
    durasiMenit: Int
    dibukaAt: String
    ditutupAt: String
    status: KuisStatus
    jumlahSoal: Int
  }
  type KuisRingkasPage { items: [KuisRingkas!]!, meta: PageMeta! }
  type LabRingkas {
    id: ID!
    kursusId: ID
    judul: String
    deskripsi: String
    bahasa: String
    deadline: String
  }
  type KursusDetail {
    kursus: Kursus!
    materi: [MateriKursus!]!
    kuis: [KuisRingkas!]!
    lab: [LabRingkas!]!
  }

  type SoalKuis {
    id: ID!
    kuisId: ID
    pertanyaan: String
    opsiA: String
    opsiB: String
    opsiC: String
    opsiD: String
    kunci: String
    bobot: Int
    urutan: Int
  }
  type KuisDetail {
    id: ID!
    kursusId: ID
    kursusJudul: String
    judul: String
    deskripsi: String
    durasiMenit: Int
    dibukaAt: String
    ditutupAt: String
    status: KuisStatus
    soal: [SoalKuis!]!
    createdAt: String
    updatedAt: String
  }

  type RincianJawaban {
    soalId: ID
    pertanyaan: String
    jawaban: String
    kunci: String
    benar: Boolean
    bobot: Int
  }
  type PercobaanKuis {
    id: ID!
    kuisId: ID
    mahasiswaId: ID
    mahasiswaNama: String
    jawaban: String
    nilai: Float
    status: String
    dimulaiAt: String
    selesaiAt: String
    rincian: [RincianJawaban!]!
  }
  type PesertaHasil {
    mahasiswaId: ID
    mahasiswaNama: String
    nilai: Float
    status: String
    selesaiAt: String
  }
  type RekapHasil {
    kuisId: ID
    jumlahPeserta: Int
    rataRata: Float
    peserta: [PesertaHasil!]!
  }
  type HasilKuis {
    kuisId: ID
    mode: String
    percobaan: PercobaanKuis
    rekap: RekapHasil
  }

  type Lab {
    id: ID!
    kursusId: ID
    kursusJudul: String
    judul: String
    deskripsi: String
    bahasa: String
    deadline: String
    createdAt: String
    updatedAt: String
  }
  type LabPage { items: [Lab!]!, meta: PageMeta! }

  type PengumpulanLab {
    id: ID!
    labId: ID
    mahasiswaId: ID
    mahasiswaNama: String
    kode: String
    status: String
    nilai: Float
    komentarDosen: String
    dinilaiOleh: String
    createdAt: String
    updatedAt: String
  }
  type PengumpulanLabPage { items: [PengumpulanLab!]!, meta: PageMeta! }

  input KursusInput {
    mataKuliahId: ID!
    judul: String!
    deskripsi: String
    dosenId: ID
    status: KursusStatus
  }
  input MateriInput { judul: String!, tipe: String!, isi: String!, urutan: Int }
  input JawabanKuisInput { soalId: ID!, jawaban: String! }

  # --- Surat ---
  type Surat {
    id: ID!
    pemohonId: ID
    pemohonNama: String
    nim: String
    jenis: SuratJenis
    keperluan: String
    status: SuratStatus
    diputuskanOleh: String
    diputuskanOlehNama: String
    catatanAdmin: String
    createdAt: String
    updatedAt: String
  }
  type SuratPage { items: [Surat!]!, meta: PageMeta! }
  input SuratInput { jenis: SuratJenis!, keperluan: String! }

  # --- Beasiswa ---
  type Beasiswa {
    id: ID!
    nama: String
    pemberi: String
    jenis: String
    kuota: Int
    deadline: String
    deskripsi: String
    dibuka: Boolean
    createdAt: String
  }
  type BeasiswaPage { items: [Beasiswa!]!, meta: PageMeta! }

  type PengajuanBeasiswa {
    id: ID!
    beasiswaId: ID
    beasiswaNama: String
    pemohonId: ID
    pemohonNama: String
    status: PengajuanBeasiswaStatus
    catatanAdmin: String
    createdAt: String
    updatedAt: String
  }
  type PengajuanBeasiswaPage { items: [PengajuanBeasiswa!]!, meta: PageMeta! }

  # --- Dokumen ---
  type Dokumen {
    id: ID!
    judul: String
    kategori: DokumenKategori
    unit: String
    deskripsi: String
    tautan: String
    nomorDokumen: String
    tahun: Int
    createdAt: String
    updatedAt: String
  }
  type DokumenPage { items: [Dokumen!]!, meta: PageMeta! }
  input DokumenInput {
    judul: String!
    kategori: DokumenKategori!
    unit: String!
    deskripsi: String!
    tautan: String
    nomorDokumen: String
    tahun: Int
  }

  # --- Access Logs ---
  type AccessLog {
    id: ID!
    createdAt: String
    requestId: String
    userId: ID
    activeRole: String
    authMethod: String
    keyId: ID
    keyPrefix: String
    method: String
    path: String
    status: Int
    ip: String
    userAgent: String
    durationMs: Int
  }
  type AccessLogPage { items: [AccessLog!]!, meta: PageMeta! }

  # --- Kalender / Dashboard / Pencarian / Notifikasi ---
  type CalendarItem {
    sumber: String
    id: ID
    judul: String
    tanggal: String
    jamMulai: String
    jamSelesai: String
    fasilitasId: ID
    fasilitasNama: String
    kelasId: ID
    kelasNama: String
    status: String
    referensiId: ID
  }
  type Kalender { items: [CalendarItem!]!, dari: String, sampai: String }

  type ConflictHit { sumber: String, label: String, jamMulai: String, jamSelesai: String }
  type ConflictAlternative { tanggal: String, jamMulai: String, jamSelesai: String }
  type KonflikKalender {
    bentrok: Boolean!
    penabrak: [ConflictHit!]!
    alternatives: [ConflictAlternative!]!
  }

  type DashboardKuliah {
    id: ID
    mataKuliah: String
    kelas: String
    ruangan: String
    jamMulai: String
    jamSelesai: String
    status: String
  }
  type DashboardTugas {
    id: ID
    judul: String
    mataKuliah: String
    deadline: String
    status: String
  }
  type DashboardPengumuman {
    id: ID
    judul: String
    isi: String
    sasaranType: String
    prioritas: String
    createdAt: String
  }
  type DashboardPengajuan {
    id: ID
    fasilitas: String
    tanggal: String
    jamMulai: String
    jamSelesai: String
    status: String
    createdAt: String
  }
  type DashboardEvent {
    id: ID
    judul: String
    tanggal: String
    jamMulai: String
    jamSelesai: String
    kuota: Int
    status: String
  }
  type Dashboard {
    tanggal: String
    kuliahHariIni: [DashboardKuliah!]!
    tugasMendesak: [DashboardTugas!]!
    pengumumanTerbaru: [DashboardPengumuman!]!
    pengajuanSaya: [DashboardPengajuan!]!
    eventMingguIni: [DashboardEvent!]!
    notifikasiTerbaru: [Notifikasi!]!
    unreadCount: Int!
  }

  type SearchJadwal {
    id: ID
    mataKuliah: String
    kelas: String
    hari: String
    jamMulai: String
    jamSelesai: String
  }
  type SearchTugas { id: ID, judul: String, mataKuliah: String, deadline: String }
  type SearchPengumuman { id: ID, judul: String, prioritas: String, createdAt: String }
  type SearchFasilitas {
    id: ID
    kode: String
    nama: String
    jenis: String
    gedung: String
    kapasitas: Int
  }
  type SearchEvent { id: ID, judul: String, tanggal: String, jamMulai: String, status: String }
  type SearchOrganisasi { id: ID, nama: String, jenis: String, jurusan: String }
  type SearchResults {
    q: String
    jadwal: [SearchJadwal!]!
    tugas: [SearchTugas!]!
    pengumuman: [SearchPengumuman!]!
    fasilitas: [SearchFasilitas!]!
    event: [SearchEvent!]!
    organisasi: [SearchOrganisasi!]!
  }

  type Notifikasi {
    id: ID!
    judul: String
    isi: String
    tipe: String
    referensiModul: String
    referensiId: ID
    sudahDibaca: Boolean
    dibacaAt: String
    createdAt: String
  }
  type NotifikasiPage { items: [Notifikasi!]!, meta: PageMeta! }
  type NotifikasiReadAll { updated: Int! }

  type Query {
    "Pemeriksaan hidup endpoint GraphQL (butuh auth, seperti route lain)."
    ping: String!
    "Identitas pemanggil dari sesi cookie / API key yang sama seperti REST."
    me: Me!

    # Akademik
    jadwalKuliah(kelasId: ID, hari: String, dari: String, sampai: String, page: Int = 1, perPage: Int = 20): JadwalPolaPage!
    kelas(id: ID!): KelasDetail!
    mataKuliah(prodi: String, semester: Int, page: Int = 1, perPage: Int = 20): MataKuliahPage!
    tugas(kelasId: ID, status: String, mendesak: Boolean, sort: String, page: Int = 1, perPage: Int = 20): TugasPage!
    pengumuman(sasaranType: String, sasaranId: ID, prioritas: String, page: Int = 1, perPage: Int = 20): PengumumanPage!

    # Fasilitas
    fasilitas(jenis: String, gedung: String, status: String, page: Int = 1, perPage: Int = 20): FasilitasPage!
    fasilitasById(id: ID!): Fasilitas!
    fasilitasAvailability(id: ID!, tanggal: String!, dari: String, sampai: String): FasilitasAvailability!
    peminjaman(status: String, fasilitasId: ID, tanggal: String, peminjamId: ID, page: Int = 1, perPage: Int = 20): PeminjamanPage!
    peminjamanById(id: ID!): Peminjaman!

    # Pengaduan
    laporan(kategori: LaporanKategori, status: LaporanStatus, fasilitasId: ID, lokasi: String, sort: String, page: Int = 1, perPage: Int = 20): LaporanPage!
    laporanById(id: ID!): LaporanDetail!
    laporanAnalitik: LaporanAnalitik!

    # Organisasi
    organisasi(jenis: OrganisasiJenis, jurusan: String, q: String, page: Int = 1, perPage: Int = 20): OrganisasiPage!
    organisasiById(id: ID!): OrganisasiDetail!
    proker(organisasiId: ID, status: ProkerStatus, proposalStatus: ProposalStatus, page: Int = 1, perPage: Int = 20): ProkerPage!
    prokerById(id: ID!): ProkerDetail!

    # Event
    events(status: EventStatus, tanggalDari: String, tanggalSampai: String, page: Int = 1, perPage: Int = 20): EventPage!
    eventById(id: ID!): EventDetail!
    registrasiEvent(eventId: ID!, status: RegistrasiStatus, page: Int = 1, perPage: Int = 20): RegistrasiPage!
    qrToken(eventId: ID!): QrToken!
    rekapEvent(eventId: ID!): EventRecap!
    sertifikatSaya(page: Int = 1, perPage: Int = 20): SertifikatPage!
    sertifikatUnduhUrl(id: ID!): SertifikatUnduh!

    # Perpustakaan
    buku(q: String, kategori: String, tersedia: Boolean, page: Int = 1, perPage: Int = 20): BukuPage!
    bukuById(id: ID!): Buku!
    pinjamanBuku(status: PeminjamanBukuStatus, bukuId: ID, page: Int = 1, perPage: Int = 20): PinjamanBukuPage!
    pinjamanBukuById(id: ID!): PinjamanBuku!
    usulanBuku(status: UsulanBukuStatus, page: Int = 1, perPage: Int = 20): UsulanBukuPage!

    # Academia
    presensiSesi(classSessionId: ID!, page: Int = 1, perPage: Int = 20): PresensiPage!
    presensiSaya: PresensiSaya!
    nilaiSaya: NilaiSaya!
    nilaiKelas(mataKuliahId: ID!, semester: String, page: Int = 1, perPage: Int = 20): NilaiPage!
    transkrip: Transkrip!
    edomSaya(page: Int = 1, perPage: Int = 20): EdomPage!
    edomDosen(dosenId: ID!, semester: String): EdomAgregat!
    wisudaSaya(page: Int = 1, perPage: Int = 20): WisudaPage!
    wisuda(status: WisudaStatus, page: Int = 1, perPage: Int = 20): WisudaPage!

    # Repository
    karya(q: String, jenis: String, prodi: String, tahun: Int, status: KaryaStatus, page: Int = 1, perPage: Int = 20): KaryaPage!
    karyaSaya(page: Int = 1, perPage: Int = 20): KaryaPage!
    karyaById(id: ID!): Karya!
    karyaUnduhUrl(id: ID!): KaryaUnduh!

    # E-Learning
    kursus(status: KursusStatus, page: Int = 1, perPage: Int = 20): KursusPage!
    kursusDetail(id: ID!): KursusDetail!
    materiKursus(kursusId: ID!, page: Int = 1, perPage: Int = 20): MateriKursusPage!
    kuisKursus(kursusId: ID!, page: Int = 1, perPage: Int = 20): KuisRingkasPage!
    kuisById(id: ID!): KuisDetail!
    hasilKuis(kuisId: ID!): HasilKuis!
    labKursus(kursusId: ID!, page: Int = 1, perPage: Int = 20): LabPage!
    labById(id: ID!): Lab!
    pengumpulanLab(labId: ID!, page: Int = 1, perPage: Int = 20): PengumpulanLabPage!

    # Surat
    suratSaya(page: Int = 1, perPage: Int = 20): SuratPage!
    suratList(status: SuratStatus, page: Int = 1, perPage: Int = 20): SuratPage!
    suratById(id: ID!): Surat!

    # Beasiswa
    beasiswa(dibuka: Boolean, q: String, page: Int = 1, perPage: Int = 20): BeasiswaPage!
    beasiswaById(id: ID!): Beasiswa!
    pengajuanBeasiswaSaya(page: Int = 1, perPage: Int = 20): PengajuanBeasiswaPage!
    pengajuanBeasiswa(status: PengajuanBeasiswaStatus, page: Int = 1, perPage: Int = 20): PengajuanBeasiswaPage!

    # Dokumen
    dokumen(q: String, kategori: DokumenKategori, unit: String, tahun: Int, page: Int = 1, perPage: Int = 20): DokumenPage!
    dokumenById(id: ID!): Dokumen!

    # Access Logs
    accessLogs(userId: ID, role: String, keyPrefix: String, endpoint: String, status: Int, from: String, to: String, page: Int = 1, perPage: Int = 20): AccessLogPage!

    # Kalender / Dashboard / Pencarian / Notifikasi
    kalender(dari: String, sampai: String, fasilitasId: ID, kelasId: ID): Kalender!
    konflikKalender(fasilitasId: ID!, tanggal: String!, jamMulai: String!, jamSelesai: String!, excludePeminjamanId: ID): KonflikKalender!
    dashboard: Dashboard!
    search(q: String!): SearchResults!
    notifikasi(sudahDibaca: Boolean, page: Int = 1, perPage: Int = 20): NotifikasiPage!
    notifikasiUnreadCount: Int!
  }

  type Mutation {
    # Akademik
    createJadwal(input: JadwalInput!): JadwalDibuat!
    updateJadwal(id: ID!, input: JadwalUpdateInput!): JadwalDiubah!
    createTugas(input: TugasInput!): TugasDibuat!
    setTugasStatus(id: ID!): TugasStatusHasil!
    createPengumuman(input: PengumumanInput!): PengumumanDibuat!

    # Fasilitas
    createPeminjaman(input: PeminjamanInput!): Peminjaman!
    decidePeminjaman(id: ID!, keputusan: KeputusanPeminjaman!, catatanPengelola: String): Peminjaman!
    handoverPeminjaman(id: ID!): Peminjaman!
    returnPeminjaman(id: ID!, kondisiKembali: String!): Peminjaman!
    cancelPeminjaman(id: ID!, alasanPembatalan: String): Peminjaman!

    # Pengaduan
    createReport(input: LaporanInput!): Laporan!
    changeLaporanStatus(id: ID!, status: LaporanStatus!, pesan: String!, petugasId: ID, eta: String, alasanPenolakan: String): Laporan!
    addLaporanUpdate(id: ID!, pesan: String!, eta: String): LaporanUpdate!

    # Organisasi
    addMember(organisasiId: ID!, input: AnggotaInput!): AnggotaOrganisasi!
    updateMember(organisasiId: ID!, anggotaId: ID!, input: AnggotaUpdateInput!): AnggotaOrganisasi!
    createProker(input: ProkerInput!): Proker!
    updateProker(id: ID!, input: ProkerUpdateInput!): Proker!
    createTugasProker(prokerId: ID!, input: TugasProkerInput!): TugasProker!
    updateTugasProkerStatus(id: ID!, status: TugasProkerStatus!): TugasProker!
    submitProposal(prokerId: ID!, pembimbingId: ID!): Proker!
    decideProposal(prokerId: ID!, keputusan: KeputusanProposal!, catatan: String): Proker!
    createDokumentasi(prokerId: ID!, input: DokumentasiInput!): Dokumentasi!

    # Event
    createEvent(input: EventInput!): Event!
    updateEvent(id: ID!, input: EventUpdateInput!): Event!
    publishEvent(id: ID!): Event!
    registerForEvent(eventId: ID!): RegistrasiHasil!
    cancelRegistration(eventId: ID!): RegistrasiBatal!
    recordAttendance(eventId: ID!, code: String!, registrasiId: ID): PresensiEvent!
    createQrToken(eventId: ID!): QrToken!
    rotateQrToken(eventId: ID!): QrToken!
    revokeQrToken(eventId: ID!): QrToken!
    issueCertificates(eventId: ID!): SertifikatTerbit!

    # Perpustakaan
    createBook(input: BukuInput!): Buku!
    borrowBook(bukuId: ID!): PinjamanBuku!
    returnBook(id: ID!): PinjamanBuku!
    markLostBook(id: ID!): PinjamanBuku!
    suggestBook(input: UsulanBukuInput!): UsulanBuku!
    decideSuggestion(id: ID!, status: UsulanBukuStatus!, catatanAdmin: String): UsulanBuku!

    # Academia
    recordPresensi(input: PresensiInput!): Presensi!
    inputNilai(input: NilaiInput!): NilaiHasil!
    submitEdom(input: EdomInput!): Edom!
    daftarWisuda(periode: String!): Wisuda!
    decideWisuda(id: ID!, status: WisudaStatus!, catatanAdmin: String): Wisuda!

    # Repository
    kurasiKarya(id: ID!, status: KurasiKarya!, catatanAdmin: String): Karya!

    # E-Learning
    createKursus(input: KursusInput!): Kursus!
    createMateri(kursusId: ID!, input: MateriInput!): MateriKursus!
    jawabKuis(kuisId: ID!, jawaban: [JawabanKuisInput!]!): PercobaanKuis!
    kumpulkanLab(labId: ID!, kode: String!, bahasa: String!): PengumpulanLab!

    # Surat
    ajukanSurat(input: SuratInput!): Surat!
    putuskanSurat(id: ID!, status: PutusanSurat!, catatanAdmin: String): Surat!

    # Beasiswa
    ajukanBeasiswa(beasiswaId: ID!): PengajuanBeasiswa!
    putuskanPengajuanBeasiswa(id: ID!, status: PutusanBeasiswa!, catatanAdmin: String): PengajuanBeasiswa!

    # Dokumen
    createDokumen(input: DokumenInput!): Dokumen!
    updateDokumen(id: ID!, input: DokumenInput!): Dokumen!
    deleteDokumen(id: ID!): Dokumen!

    # Notifikasi
    tandaiNotifikasiDibaca(id: ID!): Notifikasi!
    tandaiSemuaNotifikasiDibaca: NotifikasiReadAll!
  }
`

export const schema: GraphQLSchema = buildSchema(typeDefs)
