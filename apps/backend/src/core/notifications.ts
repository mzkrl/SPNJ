// SuperPNJ — core/notifications.ts — notifikasi in-app + event domain (C09–C11, §2j butir 6).
// Aturan yang ditegakkan file ini (fondasi L4, panduan §2j, alur §9, OpenAPI C09–C11):
// - SATU-SATUNYA penulis tabel `notifikasi` adalah Core, lewat `insertNotification`
//   di bawah. Modul bisnis TIDAK PERNAH INSERT ke `notifikasi` langsung — mereka
//   MENERBITKAN domain event (`dispatchDomainEvent`) dan Core yang mendengar.
// - Pendengar berjalan DI DALAM transaksi pemanggil (`tx` dari `sql.begin()`):
//   perubahan status + `audit_log` + `notifikasi` commit/rollback BERSAMA (P0-05).
//   Tidak ada perubahan status diam-diam (alur §9: tidak ada transisi tanpa jejak).
// - Satu peristiwa = satu notifikasi per penerima: `insertNotification` memakai
//   guard `NOT EXISTS` (user, modul, referensi, judul) supaya publish ganda
//   (retry/double-submit) tidak menduplikasi lonceng. Aktor tidak menerima
//   notifikasi atas aksinya sendiri.
// - Perubahan status LAPORAN (C104) hanya lewat `changeLaporanStatus`: status
//   maju saja + WAJIB satu `laporan_update` dalam transaksi yang sama. Tanpa
//   pesan update, perubahan status DITOLAK (fungsi melempar 400
//   VALIDATION_ERROR) — perubahan status laporan DIMATIKAN bila gerbang ini
//   tidak dipakai.
// - Audit ditulis lewat `core/audit.ts` (`writeAudit`) — JANGAN tulis langsung
//   ke `audit_log` dari file ini (audit.ts milik Core Audit).
//
// CATATAN INTEGRASI (DITUTUP rekonsiliasi 25 Nov 2026): `writeAudit` di
// `core/audit.ts` kini INSERT ke kolom audit_log kanonik persis
// (aktor_id/aksi/entitas/entitas_id/modul/sebelum/sesudah/…). Pemanggil
// HARUS menjalankan `publishStatusChange` / `changeLaporanStatus` di dalam
// `sql.begin()` supaya kegagalan audit me-rollback seluruh transaksi
// (tidak ada status berubah tanpa audit).
// Test file ini memakai fake-tx (tanpa DB live) dan mengasersi pernyataan
// SQL yang dikeluarkan, bukan eksekusi ke Postgres.

import { Elysia, t } from 'elysia'
import { auth, type Role } from './auth'
import { writeAudit } from './audit'
import { getSql } from './db'
import { AppError, notFound } from '../errors'
import {
  DataEnvelope,
  ErrorResponse,
  NotificationRow,
  PagedEnvelope,
} from '../lib/response-schemas'
import { notFoundResponse, rateLimitedResponseBody } from '../lib/error-responses'
import { takeWriteSlot } from '../lib/write-throttle'

/** Bentuk transaksi pemanggil — sama seperti `Tx` di core/audit.ts. */
export type Tx = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>

export type NotificationType =
  | 'jadwal'
  | 'tugas'
  | 'peminjaman'
  | 'laporan'
  | 'proker'
  | 'event'
  | 'pengumuman'
  | 'sistem'

export type NotificationModule = 'Core' | 'A' | 'B' | 'C' | 'D' | 'E'

export interface NotificationInput {
  userId: string
  judul: string
  isi: string
  tipe: NotificationType
  referensiModul: NotificationModule
  referensiId: string
}

// ---------------------------------------------------------------------------
// Satu-satunya penulis `notifikasi` (L4)
// ---------------------------------------------------------------------------

/**
 * INSERT satu baris `notifikasi` — SATU-SATUNYA tempat INSERT ke tabel ini.
 * Guard dedupe: bila notifikasi yang sama (penerima + modul + referensi +
 * judul) sudah ada, tidak ada baris kedua. Satu peristiwa = satu notifikasi
 * per penerima (alur CORE-04).
 */
export async function insertNotification(tx: Tx, n: NotificationInput): Promise<void> {
  await tx`
    INSERT INTO notifikasi (user_id, judul, isi, tipe, referensi_modul, referensi_id, kanal)
    SELECT ${n.userId}, ${n.judul}, ${n.isi}, ${n.tipe}, ${n.referensiModul}, ${n.referensiId}, 'in_app'
    WHERE NOT EXISTS (
      SELECT 1 FROM notifikasi
      WHERE user_id = ${n.userId}
        AND referensi_modul = ${n.referensiModul}
        AND referensi_id = ${n.referensiId}
        AND judul = ${n.judul}
    )`
}

// ---------------------------------------------------------------------------
// Domain event — diterbitkan modul bisnis, didengar Core (alur §9.2)
// ---------------------------------------------------------------------------

/** Semua event membawa `actorId` supaya aktor tidak menotifikasi dirinya sendiri. */
export type DomainEvent =
  | { type: 'TugasBaru'; tugasId: string; judul: string; deadline: string; kelasId: string; actorId: string }
  | { type: 'PengumumanBaru'; pengumumanId: string; judul: string; prioritas: 'biasa' | 'penting'; sasaranType: string; sasaranId: string | null; actorId: string }
  | { type: 'JadwalDiganti'; jadwalId: string; mataKuliahNama: string; ruanganNama: string; jamMulai: string; jamSelesai: string; kelasId: string; actorId: string }
  | { type: 'PeminjamanDiajukan'; peminjamanId: string; fasilitasNama: string; tanggal: string; jamMulai: string; jamSelesai: string; peminjamNama: string; kelasNama: string; actorId: string }
  | { type: 'PeminjamanDiputuskan'; peminjamanId: string; fasilitasNama: string; tanggal: string; jamMulai: string; jamSelesai: string; disetujui: boolean; catatan: string | null; actorId: string }
  | { type: 'PeminjamanDibatalkan'; peminjamanId: string; fasilitasNama: string; tanggal: string; jamMulai: string; jamSelesai: string; olehPeminjam: boolean; actorId: string }
  | { type: 'PeminjamanDibatalkanMaintenance'; peminjamanId: string; fasilitasNama: string; tanggal: string; jamMulai: string; jamSelesai: string; actorId: string }
  | { type: 'PeminjamanKembaliRusak'; peminjamanId: string; fasilitasNama: string; kondisi: string; peminjamNama: string; actorId: string }
  | { type: 'LaporanDibuat'; laporanId: string; kategori: string; lokasi: string; actorId: string }
  | { type: 'LaporanStatusBerubah'; laporanId: string; statusLama: string; statusBaru: string; lokasi: string; pesan: string; petugasUserId: string | null; actorId: string }
  | { type: 'LaporanUpdateDitambahkan'; laporanId: string; lokasi: string; pesan: string; actorId: string }
  | { type: 'AnggotaDitambahkan'; organisasiId: string; organisasiNama: string; jabatan: string; mahasiswaUserId: string; actorId: string }
  | { type: 'TugasProkerBaru'; tugasProkerId: string; judul: string; prokerNama: string; organisasiNama: string; deadline: string; penanggungJawabUserId: string; actorId: string }
  | { type: 'TugasProkerSelesai'; tugasProkerId: string; judul: string; prokerNama: string; penyelesaiNama: string; prokerPenanggungJawabUserId: string; actorId: string }
  | { type: 'ProposalDiputuskan'; prokerId: string; prokerNama: string; disetujui: boolean; actorId: string }
  | { type: 'EventDipublikasikan'; eventId: string; judul: string; kuota: number; actorId: string }
  | { type: 'RegistrasiBerhasil'; eventId: string; judul: string; status: 'terdaftar' | 'waiting_list'; nomor: number; mahasiswaUserId: string; actorId: string }
  | { type: 'WaitingListNaik'; eventId: string; judul: string; mahasiswaUserId: string; actorId: string }
  | { type: 'EventDimulai'; eventId: string; judul: string; actorId: string }
  | { type: 'PresensiTercatat'; eventId: string; judul: string; mahasiswaUserId: string; actorId: string }
  | { type: 'SertifikatTerbit'; eventId: string; judul: string; mahasiswaUserId: string; actorId: string }
  | { type: 'EventDibatalkan'; eventId: string; judul: string; alasan: string | null; actorId: string }
  | { type: 'EventJadwalBerubah'; eventId: string; judul: string; actorId: string }
  | { type: 'BukuDipinjam'; peminjamanBukuId: string; bukuJudul: string; tanggalJatuhTempo: string; peminjamUserId: string; actorId: string }
  | { type: 'BukuDikembalikan'; peminjamanBukuId: string; bukuJudul: string; peminjamUserId: string; actorId: string }
  | { type: 'BukuHilang'; peminjamanBukuId: string; bukuJudul: string; peminjamUserId: string; actorId: string }
  | { type: 'UsulanBukuDiputuskan'; usulanBukuId: string; judul: string; disetujui: boolean; pengusulUserId: string; actorId: string }

// --- Resolver penerima (query di dalam tx yang sama) ------------------------

async function usersWithRole(tx: Tx, role: Role): Promise<string[]> {
  const rows = (await tx`
    SELECT user_id FROM pengguna_peran WHERE role = ${role} AND aktif`) as Array<{ user_id: string }>
  return rows.map((r) => r.user_id)
}

async function mahasiswaUsersInKelas(tx: Tx, kelasId: string): Promise<string[]> {
  const rows = (await tx`
    SELECT user_id FROM mahasiswa WHERE kelas_id = ${kelasId} AND status_aktif`) as Array<{ user_id: string }>
  return rows.map((r) => r.user_id)
}

async function semuaMahasiswaAktif(tx: Tx): Promise<string[]> {
  const rows = (await tx`
    SELECT m.user_id FROM mahasiswa m JOIN users u ON u.id = m.user_id
    WHERE m.status_aktif AND u.is_active`) as Array<{ user_id: string }>
  return rows.map((r) => r.user_id)
}

async function userIdOfMahasiswa(tx: Tx, mahasiswaId: string): Promise<string | null> {
  const rows = (await tx`
    SELECT user_id FROM mahasiswa WHERE id = ${mahasiswaId}`) as Array<{ user_id: string }>
  return rows[0]?.user_id ?? null
}

async function pelaporUserId(tx: Tx, laporanId: string): Promise<string | null> {
  const rows = (await tx`
    SELECT m.user_id FROM laporan l JOIN mahasiswa m ON m.id = l.pelapor_id
    WHERE l.id = ${laporanId}`) as Array<{ user_id: string }>
  return rows[0]?.user_id ?? null
}

async function peminjamUserId(tx: Tx, peminjamanId: string): Promise<string | null> {
  const rows = (await tx`
    SELECT m.user_id FROM peminjaman p JOIN mahasiswa m ON m.id = p.peminjam_id
    WHERE p.id = ${peminjamanId}`) as Array<{ user_id: string }>
  return rows[0]?.user_id ?? null
}

async function petugasUserId(tx: Tx, laporanId: string): Promise<string | null> {
  const rows = (await tx`
    SELECT s.user_id FROM laporan l JOIN staf s ON s.id = l.petugas_id
    WHERE l.id = ${laporanId}`) as Array<{ user_id: string }>
  return rows[0]?.user_id ?? null
}

async function pesertaEvent(tx: Tx, eventId: string, statuses: string[]): Promise<string[]> {
  const rows = (await tx`
    SELECT m.user_id FROM registrasi_event r JOIN mahasiswa m ON m.id = r.mahasiswa_id
    WHERE r.event_id = ${eventId} AND r.status = ANY(${statuses})`) as Array<{ user_id: string }>
  return rows.map((r) => r.user_id)
}

async function prokerPenanggungJawabUserId(tx: Tx, prokerId: string): Promise<string | null> {
  const rows = (await tx`
    SELECT m.user_id FROM proker p JOIN mahasiswa m ON m.id = p.penanggung_jawab_id
    WHERE p.id = ${prokerId}`) as Array<{ user_id: string }>
  return rows[0]?.user_id ?? null
}

async function sasaranPengumuman(tx: Tx, sasaranType: string, sasaranId: string | null): Promise<string[]> {
  if (sasaranType === 'kampus') return semuaMahasiswaAktif(tx)
  if (sasaranType === 'kelas' && sasaranId) return mahasiswaUsersInKelas(tx, sasaranId)
  if (sasaranType === 'organisasi' && sasaranId) {
    const rows = (await tx`
      SELECT m.user_id FROM anggota_organisasi a JOIN mahasiswa m ON m.id = a.mahasiswa_id
      WHERE a.organisasi_id = ${sasaranId} AND a.status_aktif`) as Array<{ user_id: string }>
    return rows.map((r) => r.user_id)
  }
  if (sasaranType === 'event' && sasaranId) return pesertaEvent(tx, sasaranId, ['terdaftar', 'waiting_list'])
  if (sasaranId) {
    // 'jurusan' / 'fasilitas': tidak ada tabel jurusan — penerima adalah user
    // yang terikat ke konteks itu lewat pengguna_peran (konteks_type + konteks_id).
    const rows = (await tx`
      SELECT user_id FROM pengguna_peran
      WHERE konteks_type = ${sasaranType} AND konteks_id = ${sasaranId} AND aktif`) as Array<{ user_id: string }>
    return rows.map((r) => r.user_id)
  }
  return []
}

function uniqueNonActor(userIds: Array<string | null>, actorId: string): string[] {
  return [...new Set(userIds.filter((id): id is string => !!id && id !== actorId))]
}

async function fanOut(
  tx: Tx,
  userIds: Array<string | null>,
  actorId: string,
  n: Omit<NotificationInput, 'userId'>,
): Promise<void> {
  for (const userId of uniqueNonActor(userIds, actorId)) {
    await insertNotification(tx, { ...n, userId })
  }
}

// --- Dispatcher: satu event -> notifikasi ke pihak terdampak (alur §9.2) ---

/**
 * Dengarkan SATU domain event dan tulis `notifikasi` — SELALU di dalam `tx`
 * pemanggil, supaya notifikasi commit/rollback bersama perubahan status (P0-05).
 * Modul bisnis memanggil ini (atau `publishStatusChange`) dari dalam
 * `sql.begin(...)`, tepat setelah mutasi status, sebelum commit.
 */
export async function dispatchDomainEvent(tx: Tx, event: DomainEvent): Promise<void> {
  switch (event.type) {
    case 'TugasBaru': {
      const ids = await mahasiswaUsersInKelas(tx, event.kelasId)
      await fanOut(tx, ids, event.actorId, {
        judul: `Tugas baru: ${event.judul}`,
        isi: `Tugas baru: ${event.judul} — deadline ${event.deadline}.`,
        tipe: 'tugas',
        referensiModul: 'A',
        referensiId: event.tugasId,
      })
      return
    }
    case 'PengumumanBaru': {
      const ids = await sasaranPengumuman(tx, event.sasaranType, event.sasaranId)
      await fanOut(tx, ids, event.actorId, {
        judul: event.prioritas === 'penting' ? `Penting: ${event.judul}` : event.judul,
        isi: event.judul,
        tipe: 'pengumuman',
        referensiModul: 'A',
        referensiId: event.pengumumanId,
      })
      return
    }
    case 'JadwalDiganti': {
      const ids = await mahasiswaUsersInKelas(tx, event.kelasId)
      await fanOut(tx, ids, event.actorId, {
        judul: `Jadwal berubah: ${event.mataKuliahNama}`,
        isi: `Jadwal berubah: ${event.mataKuliahNama} pindah ke ${event.ruanganNama}, ${event.jamMulai}–${event.jamSelesai}.`,
        tipe: 'jadwal',
        referensiModul: 'A',
        referensiId: event.jadwalId,
      })
      return
    }
    case 'PeminjamanDiajukan': {
      const ids = await usersWithRole(tx, 'pengelola_fasilitas')
      await fanOut(tx, ids, event.actorId, {
        judul: `Pengajuan peminjaman baru: ${event.fasilitasNama}`,
        isi: `Pengajuan peminjaman baru: ${event.fasilitasNama}, ${event.tanggal} ${event.jamMulai}–${event.jamSelesai} — ${event.peminjamNama} (${event.kelasNama}).`,
        tipe: 'peminjaman',
        referensiModul: 'B',
        referensiId: event.peminjamanId,
      })
      return
    }
    case 'PeminjamanDiputuskan': {
      const id = await peminjamUserId(tx, event.peminjamanId)
      const putusan = event.disetujui ? 'Disetujui' : 'Ditolak'
      await fanOut(tx, [id], event.actorId, {
        judul: `${putusan}: ${event.fasilitasNama}`,
        isi: `${putusan}: ${event.fasilitasNama}, ${event.tanggal} ${event.jamMulai}–${event.jamSelesai}${event.catatan ? ` — ${event.catatan}` : ''}.`,
        tipe: 'peminjaman',
        referensiModul: 'B',
        referensiId: event.peminjamanId,
      })
      return
    }
    case 'PeminjamanDibatalkan': {
      if (event.olehPeminjam) {
        const ids = await usersWithRole(tx, 'pengelola_fasilitas')
        await fanOut(tx, ids, event.actorId, {
          judul: `Pengajuan dibatalkan peminjam: ${event.fasilitasNama}`,
          isi: `Pengajuan dibatalkan peminjam: ${event.fasilitasNama}, ${event.tanggal} ${event.jamMulai}–${event.jamSelesai}.`,
          tipe: 'peminjaman',
          referensiModul: 'B',
          referensiId: event.peminjamanId,
        })
      } else {
        const id = await peminjamUserId(tx, event.peminjamanId)
        await fanOut(tx, [id], event.actorId, {
          judul: `Peminjaman dibatalkan: ${event.fasilitasNama}`,
          isi: `Peminjaman dibatalkan: ${event.fasilitasNama}, ${event.tanggal} ${event.jamMulai}–${event.jamSelesai}.`,
          tipe: 'peminjaman',
          referensiModul: 'B',
          referensiId: event.peminjamanId,
        })
      }
      return
    }
    case 'PeminjamanDibatalkanMaintenance': {
      const id = await peminjamUserId(tx, event.peminjamanId)
      await fanOut(tx, [id], event.actorId, {
        judul: `Peminjaman dibatalkan karena maintenance: ${event.fasilitasNama}`,
        isi: `Peminjaman dibatalkan karena maintenance: ${event.fasilitasNama}, ${event.tanggal} ${event.jamMulai}–${event.jamSelesai} — silakan ajukan slot lain.`,
        tipe: 'peminjaman',
        referensiModul: 'B',
        referensiId: event.peminjamanId,
      })
      return
    }
    case 'PeminjamanKembaliRusak': {
      const ids = await usersWithRole(tx, 'pengelola_fasilitas')
      await fanOut(tx, ids, event.actorId, {
        judul: `Pengembalian ${event.fasilitasNama}: kondisi bermasalah`,
        isi: `Pengembalian ${event.fasilitasNama}: ${event.kondisi} — ${event.peminjamNama}.`,
        tipe: 'peminjaman',
        referensiModul: 'B',
        referensiId: event.peminjamanId,
      })
      return
    }
    case 'LaporanDibuat': {
      const ids = await usersWithRole(tx, 'admin_jurusan')
      await fanOut(tx, ids, event.actorId, {
        judul: `Laporan baru: ${event.kategori}`,
        isi: `Laporan baru: ${event.kategori} — ${event.lokasi}.`,
        tipe: 'laporan',
        referensiModul: 'C',
        referensiId: event.laporanId,
      })
      return
    }
    case 'LaporanStatusBerubah': {
      const pelapor = await pelaporUserId(tx, event.laporanId)
      const ids = [pelapor, event.petugasUserId]
      await fanOut(tx, ids, event.actorId, {
        judul: `Laporan ${event.statusBaru}: ${event.lokasi}`,
        isi: `Laporan ${event.statusBaru}: ${event.lokasi} — ${event.pesan}`,
        tipe: 'laporan',
        referensiModul: 'C',
        referensiId: event.laporanId,
      })
      return
    }
    case 'LaporanUpdateDitambahkan': {
      const pelapor = await pelaporUserId(tx, event.laporanId)
      await fanOut(tx, [pelapor], event.actorId, {
        judul: `Update laporan ${event.lokasi}`,
        isi: `Update laporan ${event.lokasi}: ${event.pesan}`,
        tipe: 'laporan',
        referensiModul: 'C',
        referensiId: event.laporanId,
      })
      return
    }
    case 'AnggotaDitambahkan': {
      await fanOut(tx, [event.mahasiswaUserId], event.actorId, {
        judul: `Anda ditambahkan sebagai ${event.jabatan} ${event.organisasiNama}`,
        isi: `Anda ditambahkan sebagai ${event.jabatan} di ${event.organisasiNama}.`,
        tipe: 'proker',
        referensiModul: 'D',
        referensiId: event.organisasiId,
      })
      return
    }
    case 'TugasProkerBaru': {
      await fanOut(tx, [event.penanggungJawabUserId], event.actorId, {
        judul: `Tugas baru ${event.organisasiNama} — ${event.prokerNama}: ${event.judul}`,
        isi: `Tugas baru ${event.organisasiNama} — ${event.prokerNama}: ${event.judul}, deadline ${event.deadline}.`,
        tipe: 'proker',
        referensiModul: 'D',
        referensiId: event.tugasProkerId,
      })
      return
    }
    case 'TugasProkerSelesai': {
      await fanOut(tx, [event.prokerPenanggungJawabUserId], event.actorId, {
        judul: `Tugas selesai: ${event.judul}`,
        isi: `Tugas selesai: ${event.judul} (${event.penyelesaiNama}) — ${event.prokerNama}.`,
        tipe: 'proker',
        referensiModul: 'D',
        referensiId: event.tugasProkerId,
      })
      return
    }
    case 'ProposalDiputuskan': {
      const id = await prokerPenanggungJawabUserId(tx, event.prokerId)
      const putusan = event.disetujui ? 'disetujui' : 'ditolak'
      await fanOut(tx, [id], event.actorId, {
        judul: `Proposal ${putusan}: ${event.prokerNama}`,
        isi: `Proposal ${putusan}: ${event.prokerNama}.`,
        tipe: 'proker',
        referensiModul: 'D',
        referensiId: event.prokerId,
      })
      return
    }
    case 'EventDipublikasikan': {
      const ids = await semuaMahasiswaAktif(tx)
      await fanOut(tx, ids, event.actorId, {
        judul: `Event baru: ${event.judul}`,
        isi: `Event baru: ${event.judul} — kuota ${event.kuota}, daftar sekarang.`,
        tipe: 'event',
        referensiModul: 'E',
        referensiId: event.eventId,
      })
      return
    }
    case 'RegistrasiBerhasil': {
      const isi =
        event.status === 'terdaftar'
          ? `Pendaftaran berhasil: ${event.judul} — Anda terdaftar (no. ${event.nomor}).`
          : `Kuota penuh — Anda masuk waiting list no. ${event.nomor}: ${event.judul}.`
      await fanOut(tx, [event.mahasiswaUserId], event.actorId, {
        judul: event.status === 'terdaftar' ? `Pendaftaran berhasil: ${event.judul}` : `Waiting list: ${event.judul}`,
        isi,
        tipe: 'event',
        referensiModul: 'E',
        referensiId: event.eventId,
      })
      return
    }
    case 'WaitingListNaik': {
      await fanOut(tx, [event.mahasiswaUserId], event.actorId, {
        judul: `Anda naik dari waiting list: ${event.judul}`,
        isi: `Anda naik dari waiting list ke Terdaftar: ${event.judul}.`,
        tipe: 'event',
        referensiModul: 'E',
        referensiId: event.eventId,
      })
      return
    }
    case 'EventDimulai': {
      const ids = await pesertaEvent(tx, event.eventId, ['terdaftar'])
      await fanOut(tx, ids, event.actorId, {
        judul: `Acara dimulai: ${event.judul}`,
        isi: `Acara dimulai — tunjukkan QR di pintu masuk: ${event.judul}.`,
        tipe: 'event',
        referensiModul: 'E',
        referensiId: event.eventId,
      })
      return
    }
    case 'PresensiTercatat': {
      await fanOut(tx, [event.mahasiswaUserId], event.actorId, {
        judul: `Presensi tercatat: ${event.judul}`,
        isi: `Presensi tercatat — Anda hadir di ${event.judul}. Sertifikat akan terbit setelah acara.`,
        tipe: 'event',
        referensiModul: 'E',
        referensiId: event.eventId,
      })
      return
    }
    case 'SertifikatTerbit': {
      await fanOut(tx, [event.mahasiswaUserId], event.actorId, {
        judul: `Sertifikat Anda terbit: ${event.judul}`,
        isi: `Sertifikat Anda terbit: ${event.judul} — unduh di Event → Sertifikat saya.`,
        tipe: 'event',
        referensiModul: 'E',
        referensiId: event.eventId,
      })
      return
    }
    case 'EventDibatalkan': {
      const ids = await pesertaEvent(tx, event.eventId, ['terdaftar', 'waiting_list'])
      await fanOut(tx, ids, event.actorId, {
        judul: `Event dibatalkan: ${event.judul}`,
        isi: `Event dibatalkan: ${event.judul}${event.alasan ? ` — Alasan: ${event.alasan}` : ''}.`,
        tipe: 'event',
        referensiModul: 'E',
        referensiId: event.eventId,
      })
      return
    }
    case 'EventJadwalBerubah': {
      const ids = await pesertaEvent(tx, event.eventId, ['terdaftar', 'waiting_list'])
      await fanOut(tx, ids, event.actorId, {
        judul: `Jadwal event berubah: ${event.judul}`,
        isi: `Jadwal event berubah: ${event.judul} — cek detail terbaru.`,
        tipe: 'event',
        referensiModul: 'E',
        referensiId: event.eventId,
      })
      return
    }
    // --- Modul F — Perpustakaan (tipe 'peminjaman'; referensiModul 'Core'
    // karena notifikasi_modul_enum hanya mengenal Core/A/B/C/D/E). Tiga
    // event pertama ditujukan KE peminjam yang adalah aktornya sendiri
    // (tanda terima pinjam/kembali/hilang) — karena itu insertNotification
    // dipanggil langsung, BUKAN fanOut (fanOut sengaja membuang aktor dari
    // penerima; di sini aktor = penerima, sesuai kontrak Modul F).
    case 'BukuDipinjam': {
      await insertNotification(tx, {
        userId: event.peminjamUserId,
        judul: `Buku dipinjam: ${event.bukuJudul}`,
        isi: `Buku dipinjam: ${event.bukuJudul} — jatuh tempo ${event.tanggalJatuhTempo}. Kembalikan sebelum tanggal itu.`,
        tipe: 'peminjaman',
        referensiModul: 'Core',
        referensiId: event.peminjamanBukuId,
      })
      return
    }
    case 'BukuDikembalikan': {
      await insertNotification(tx, {
        userId: event.peminjamUserId,
        judul: `Buku dikembalikan: ${event.bukuJudul}`,
        isi: `Buku dikembalikan: ${event.bukuJudul} — terima kasih.`,
        tipe: 'peminjaman',
        referensiModul: 'Core',
        referensiId: event.peminjamanBukuId,
      })
      return
    }
    case 'BukuHilang': {
      await insertNotification(tx, {
        userId: event.peminjamUserId,
        judul: `Buku dinyatakan hilang: ${event.bukuJudul}`,
        isi: `Buku dinyatakan hilang: ${event.bukuJudul} — silakan hubungi perpustakaan untuk tindak lanjut.`,
        tipe: 'peminjaman',
        referensiModul: 'Core',
        referensiId: event.peminjamanBukuId,
      })
      return
    }
    case 'UsulanBukuDiputuskan': {
      const putusan = event.disetujui ? 'disetujui' : 'ditolak'
      await fanOut(tx, [event.pengusulUserId], event.actorId, {
        judul: `Usulan buku ${putusan}: ${event.judul}`,
        isi: `Usulan buku ${putusan}: ${event.judul}.`,
        tipe: 'peminjaman',
        referensiModul: 'Core',
        referensiId: event.usulanBukuId,
      })
      return
    }
  }
}

// ---------------------------------------------------------------------------
// Perubahan status: audit + notifikasi dalam transaksi yang sama (P0-05)
// ---------------------------------------------------------------------------

export interface StatusChangeActor {
  id: string
  nama: string
  role: Role | 'system'
}

/**
 * Pola baku perubahan status (semua modul, kecuali laporan — lihat
 * `changeLaporanStatus`): tulis `audit_log` + kirim notifikasi event dalam
 * `tx` yang sama dengan mutasi status pemanggil. Panggil dari dalam
 * `sql.begin(...)` — JANGAN dari luar transaksi.
 */
export async function publishStatusChange(
  tx: Tx,
  opts: {
    actor: StatusChangeActor
    action: string
    entityType: string
    entityId: string
    modul: NotificationModule
    sebelum: Record<string, unknown> | null
    sesudah: Record<string, unknown> | null
    event: DomainEvent
    ip?: string | null
  },
): Promise<void> {
  await writeAudit(tx, {
    actorId: opts.actor.id,
    actorName: opts.actor.nama,
    actorRole: opts.actor.role,
    action: opts.action,
    entityType: opts.entityType,
    entityId: opts.entityId,
    meta: { modul: opts.modul, sebelum: opts.sebelum, sesudah: opts.sesudah },
    ip: opts.ip ?? null,
  })
  await dispatchDomainEvent(tx, opts.event)
}

// --- C104: perubahan status laporan (gerbang keras) -------------------------

export const LAPORAN_TRANSITIONS: Record<string, string[]> = {
  diajukan: ['diverifikasi', 'ditolak'],
  diverifikasi: ['ditindaklanjuti', 'ditolak'],
  ditindaklanjuti: ['selesai', 'ditolak'],
  selesai: [],
  ditolak: [],
}

export interface ChangeLaporanStatusInput {
  laporanId: string
  statusBaru: string
  /** WAJIB: isi `laporan_update` yang menyertai perubahan status (C104). */
  pesan: string
  penulisId: string
  penulisNama: string
  actorRole: Role
  /** Bila status baru butuh petugas (ditindaklanjuti/selesai) dan laporan belum punya. */
  petugasId?: string | null
  /** Wajib bila statusBaru = 'ditolak' (CHECK di skema). */
  alasanPenolakan?: string | null
  lampiranUrl?: string | null
  ip?: string | null
}

/**
 * C104 — ubah status laporan. ATURAN KERAS (P0-05):
 * - status maju saja (lihat `LAPORAN_TRANSITIONS`); transisi ilegal → 422 INVALID_TRANSITION.
 * - WAJIB disertai satu `laporan_update` (pesan tidak boleh kosong). Tanpa itu
 *   fungsi melempar 400 VALIDATION_ERROR SEBELUM menyentuh satu baris pun —
 *   perubahan status laporan DIMATIKAN bila update tidak ada.
 * - `ditolak` wajib `alasanPenolakan`; `ditindaklanjuti`/`selesai` wajib ada
 *   petugas (CHECK skema) — keduanya ditegakkan di sini, bukan di handler.
 * - Semua dalam `tx` pemanggil: UPDATE laporan + INSERT laporan_update +
 *   audit_log + notifikasi ke pelapor (+ petugas bila ditugaskan).
 * Pemanggil (modul C) membuka `sql.begin(...)` dan meneruskan `tx`-nya.
 */
export async function changeLaporanStatus(
  tx: Tx,
  input: ChangeLaporanStatusInput,
): Promise<{ laporan_id: string; status_lama: string; status_baru: string }> {
  if (!input.pesan || !input.pesan.trim()) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Perubahan status laporan wajib disertai satu laporan_update (C104): isi pesan penanganan. Perubahan status dimatikan bila update tidak ada.',
    )
  }
  const rows = (await tx`
    SELECT id, status, lokasi, pelapor_id, petugas_id FROM laporan WHERE id = ${input.laporanId} FOR UPDATE`) as Array<{
    id: string
    status: string
    lokasi: string
    pelapor_id: string
    petugas_id: string | null
  }>
  const lap = rows[0]
  if (!lap) throw notFound('Laporan')
  const statusLama = lap.status
  const allowed = LAPORAN_TRANSITIONS[statusLama] ?? []
  if (!allowed.includes(input.statusBaru)) {
    throw new AppError(
      422,
      'INVALID_TRANSITION',
      `Transisi status laporan tidak diizinkan: ${statusLama} → ${input.statusBaru}. Dari '${statusLama}' hanya boleh ke: ${allowed.join(', ') || '— (status akhir)'}.`,
    )
  }
  if (input.statusBaru === 'ditolak' && (!input.alasanPenolakan || !input.alasanPenolakan.trim())) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Laporan ditolak wajib disertai alasan penolakan.')
  }
  const petugasId = input.petugasId ?? lap.petugas_id
  if ((input.statusBaru === 'ditindaklanjuti' || input.statusBaru === 'selesai') && !petugasId) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Status '${input.statusBaru}' wajib ada petugas yang ditugaskan.`,
    )
  }
  const selesaiAt = input.statusBaru === 'selesai' ? new Date().toISOString() : null
  await tx`
    UPDATE laporan
    SET status = ${input.statusBaru},
        petugas_id = ${petugasId},
        alasan_penolakan = ${input.statusBaru === 'ditolak' ? input.alasanPenolakan : null},
        selesai_at = ${selesaiAt},
        updated_at = now()
    WHERE id = ${input.laporanId}`
  await tx`
    INSERT INTO laporan_update (laporan_id, penulis_id, status_baru, pesan, lampiran_url)
    VALUES (${input.laporanId}, ${input.penulisId}, ${input.statusBaru}, ${input.pesan.trim()}, ${input.lampiranUrl ?? null})`
  const petugasUser = petugasId ? await petugasUserId(tx, input.laporanId) : null
  await publishStatusChange(tx, {
    actor: { id: input.penulisId, nama: input.penulisNama, role: input.actorRole },
    action: 'laporan.status',
    entityType: 'laporan',
    entityId: input.laporanId,
    modul: 'C',
    sebelum: { status: statusLama },
    sesudah: { status: input.statusBaru },
    event: {
      type: 'LaporanStatusBerubah',
      laporanId: input.laporanId,
      statusLama,
      statusBaru: input.statusBaru,
      lokasi: lap.lokasi,
      pesan: input.pesan.trim(),
      petugasUserId: petugasUser,
      actorId: input.penulisId,
    },
    ip: input.ip ?? null,
  })
  return { laporan_id: input.laporanId, status_lama: statusLama, status_baru: input.statusBaru }
}

// ---------------------------------------------------------------------------
// Route notifikasi (C09–C11) — hanya dalam lingkup pemilik (P0-02)
// ---------------------------------------------------------------------------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function pageParams(query: Record<string, string | undefined>): { page: number; perPage: number } {
  const page = Math.max(1, Number.parseInt(query.page ?? '1', 10) || 1)
  const perPage = Math.min(100, Math.max(1, Number.parseInt(query.per_page ?? '20', 10) || 20))
  return { page, perPage }
}

function toNotificationRow(r: Record<string, unknown>) {
  return {
    id: r.id,
    judul: r.judul,
    isi: r.isi,
    tipe: r.tipe,
    referensi_modul: r.referensi_modul,
    referensi_id: r.referensi_id,
    sudah_dibaca: r.sudah_dibaca,
    dibaca_at: r.dibaca_at instanceof Date ? r.dibaca_at.toISOString() : (r.dibaca_at ?? null),
    created_at: r.created_at instanceof Date ? r.created_at.toISOString() : (r.created_at ?? null),
  }
}

/**
 * Plugin notifikasi. DIDAFTARKAN di app.ts lewat `.use(notificationsPlugin)`
 * (di luar area file ini — koordinator menambahkan satu baris itu).
 * Semua route memakai `auth` (cookie `__Host-sid` + peran aktif server-side)
 * dan HANYA membaca/menulis notifikasi milik `user.id` sendiri.
 */
export const notificationsPlugin = new Elysia({ name: 'notifications' })
  .use(auth)
  // C09 — daftar notifikasi milik saya, terbaru dulu (P-API-05/06).
  .get(
    '/api/v1/notifications',
    {
      detail: { tags: ['Notifikasi'], summary: 'C09 — Daftar notifikasi saya' },
      query: t.Object({
        sudah_dibaca: t.Optional(t.Union([t.Literal('true'), t.Literal('false')])),
        page: t.Optional(t.String()),
        per_page: t.Optional(t.String()),
        // DITERIMA tapi DIABAIKAN (walkthrough 28 Nov 2026, defect #12):
        // Dashboard memanggil endpoint ini dengan `sort=-created_at`.
        // Urutan respons SELALU created_at DESC — param ini hanya
        // didokumentasikan supaya panggilan Dashboard tidak pernah 422
        // karena query param tak dikenal bila validasi diperketat.
        // SATU SUMBER: daftar di /notifikasi, kartu Dashboard, dan
        // unread-count semuanya membaca tabel `notifikasi` dengan filter
        // yang sama (user_id = pemanggil; sudah_dibaca bila diminta) —
        // tidak ada sumber kedua yang bisa tidak sinkron (lihat
        // core/notifications.test.ts: 'C09/C11 — satu sumber').
        sort: t.Optional(t.String()),
      }),
      response: { 200: PagedEnvelope(NotificationRow) },
    },
    async ({ query, user }) => {
      const sql = getSql()
      const { page, perPage } = pageParams(query as Record<string, string | undefined>)
      const sudahDibaca = query.sudah_dibaca === undefined ? null : query.sudah_dibaca === 'true'
      const whereRead = sudahDibaca === null ? sql`` : sql`AND sudah_dibaca = ${sudahDibaca}`
      const [countRow] = (await sql`
        SELECT count(*)::int AS total FROM notifikasi
        WHERE user_id = ${user.id} ${whereRead}`) as Array<{ total: number }>
      const rows = (await sql`
        SELECT id, judul, isi, tipe, referensi_modul, referensi_id, sudah_dibaca, dibaca_at, created_at
        FROM notifikasi
        WHERE user_id = ${user.id} ${whereRead}
        ORDER BY created_at DESC
        LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`) as Array<Record<string, unknown>>
      const total = countRow?.total ?? 0
      return {
        data: rows.map(toNotificationRow),
        meta: { page, per_page: perPage, total, total_pages: Math.max(1, Math.ceil(total / perPage)) },
      }
    },
  )
  // C11 — jumlah belum dibaca (lencana lonceng). OpenAPI menomori C11 sebagai
  // POST read-all; endpoint ini (GET unread-count) adalah yang diminta tugas
  // dan dipakai lonceng — keduanya disediakan, lihat POST read-all di bawah.
  .get('/api/v1/notifications/unread-count', { detail: { tags: ['Notifikasi'], summary: 'C11 — Jumlah notifikasi belum dibaca' }, response: { 200: DataEnvelope(t.Object({ unread_count: t.Integer() })) } }, async ({ user }) => {
    const sql = getSql()
    const [row] = (await sql`
      SELECT count(*)::int AS unread_count FROM notifikasi
      WHERE user_id = ${user.id} AND sudah_dibaca = FALSE`) as Array<{ unread_count: number }>
    return { data: { unread_count: row?.unread_count ?? 0 } }
  })
  // C10 — tandai satu notifikasi sudah dibaca. Bukan milik saya → 404
  // (bukan 403 — tidak membedakan, demi privasi; panduan §2d).
  .patch(
    '/api/v1/notifications/:id/read',
    {
      detail: { tags: ['Notifikasi'], summary: 'C10 — Tandai satu notifikasi sudah dibaca' },
      params: t.Object({ id: t.String() }),
      response: { 429: ErrorResponse, 200: DataEnvelope(NotificationRow), 404: ErrorResponse },
    },
    async ({ params, user, set, status, request }) => {
      // Throttle tulis per-user (putaran 13): maks 100/menit/user — selebihnya 429.
      const throttle = takeWriteSlot(user.id, 'notifikasi-read')
      if (!throttle.allowed) {
        set.headers['retry-after'] = String(throttle.retryAfterSec)
        return status(429, rateLimitedResponseBody(request, 'Terlalu banyak penandaan notifikasi dibaca, coba lagi sebentar.'))
      }
      if (!UUID_RE.test(params.id)) return status(404, notFoundResponse(request, 'Notifikasi'))
      const sql = getSql()
      const rows = (await sql`
        UPDATE notifikasi SET sudah_dibaca = TRUE, dibaca_at = now(), updated_at = now()
        WHERE id = ${params.id} AND user_id = ${user.id}
        RETURNING id, judul, isi, tipe, referensi_modul, referensi_id, sudah_dibaca, dibaca_at, created_at`) as Array<
        Record<string, unknown>
      >
      if (!rows[0]) return status(404, notFoundResponse(request, 'Notifikasi'))
      return { data: toNotificationRow(rows[0]) }
    },
  )
  // C11 (OpenAPI) — tandai SEMUA notifikasi saya sudah dibaca.
  .post('/api/v1/notifications/read-all', { detail: { tags: ['Notifikasi'], summary: 'C11 — Tandai semua notifikasi sudah dibaca' }, response: { 429: ErrorResponse, 200: DataEnvelope(t.Object({ updated: t.Integer() })) } }, async ({ user, set, status, request }) => {
    // Throttle tulis per-user (putaran 13): maks 100/menit/user — selebihnya 429.
    const throttle = takeWriteSlot(user.id, 'notifikasi-read-all')
    if (!throttle.allowed) {
      set.headers['retry-after'] = String(throttle.retryAfterSec)
      return status(429, rateLimitedResponseBody(request, 'Terlalu banyak penandaan semua notifikasi dibaca, coba lagi sebentar.'))
    }
    const sql = getSql()
    const rows = (await sql`
      UPDATE notifikasi SET sudah_dibaca = TRUE, dibaca_at = now(), updated_at = now()
      WHERE user_id = ${user.id} AND sudah_dibaca = FALSE
      RETURNING id`) as Array<{ id: string }>
    return { data: { updated: rows.length } }
  })
  .as('plugin')
