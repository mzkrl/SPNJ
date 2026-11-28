// SuperPNJ — routes/complaint/role-gating.test.ts — regresi walkthrough
// organik 28 Nov 2026 putaran 2:
//  #3  Detail pengaduan TANPA aksi admin untuk super_admin: halaman detail
//      hanya menampilkan triase untuk admin_jurusan/pengelola_fasilitas —
//      super_admin (yang SUDAH boleh C104 di backend) tidak melihat apa pun.
//  #15 /complaint panitia menampilkan error peran mentah ("Peran ini tidak
//      boleh melihat daftar laporan") + tombol "Buat Laporan" yang pasti
//      ditolak C102.
// Perbaikan: helper peran di types.ts (satu sumber kebenaran) + gate di
// List/Detail/Form + picker petugas (C104 wajib UUID staf, bukan nama bebas).
//
// BATASAN LINGKUNGAN (sama seperti ApiKeys.test.tsx): repo ini TIDAK punya
// jsdom / testing-library, jadi klik DOM sungguhan tidak bisa dijalankan di
// bun test. Yang diuji: helper peran murni (unit) + guard di level sumber
// (pola yang sama seperti dokumen/Detail.test.tsx).
import { describe, expect, test } from 'bun:test'
import type { Role } from '@superpnj/shared'
import {
  LAPORAN_LIST_ROLES,
  bolehMelihatDaftarLaporan,
  bolehMembuatLaporan,
  bolehMengubahStatusLaporan,
  bolehMenulisUpdateLaporan,
} from './types'

async function isiTanpaKomentar(path: string): Promise<string> {
  const mentah = await Bun.file(path).text()
  return mentah
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1')
}

describe('helper peran laporan (types.ts) — putaran 2 #3 + #15', () => {
  test('daftar laporan: 6 peran boleh, panitia_event TIDAK', () => {
    const expected: Role[] = ['admin_jurusan', 'dosen', 'mahasiswa', 'pengelola_fasilitas', 'pengurus_ormawa', 'super_admin']
    expect([...LAPORAN_LIST_ROLES].sort()).toEqual([...expected].sort())
    for (const role of LAPORAN_LIST_ROLES) expect(bolehMelihatDaftarLaporan(role)).toBe(true)
    expect(bolehMelihatDaftarLaporan('panitia_event')).toBe(false)
    expect(bolehMelihatDaftarLaporan(null)).toBe(false)
    expect(bolehMelihatDaftarLaporan(undefined)).toBe(false)
  })

  test('buat laporan: hanya mahasiswa', () => {
    expect(bolehMembuatLaporan('mahasiswa')).toBe(true)
    for (const role of ['dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'super_admin'] as const) {
      expect(bolehMembuatLaporan(role)).toBe(false)
    }
  })

  test('ubah status (C104): admin_jurusan + super_admin saja — pengelola TIDAK', () => {
    expect(bolehMengubahStatusLaporan('admin_jurusan')).toBe(true)
    expect(bolehMengubahStatusLaporan('super_admin')).toBe(true)
    for (const role of ['mahasiswa', 'dosen', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event'] as const) {
      expect(bolehMengubahStatusLaporan(role)).toBe(false)
    }
  })

  test('tulis kabar terbaru (C105): admin + pengelola + super_admin', () => {
    for (const role of ['admin_jurusan', 'pengelola_fasilitas', 'super_admin'] as const) {
      expect(bolehMenulisUpdateLaporan(role)).toBe(true)
    }
    for (const role of ['mahasiswa', 'dosen', 'pengurus_ormawa', 'panitia_event'] as const) {
      expect(bolehMenulisUpdateLaporan(role)).toBe(false)
    }
  })
})

describe('guard regresi — detail pengaduan super_admin (putaran 2 #3)', () => {
  test('ComplaintDetail memakai helper peran, bukan hasRole lama', async () => {
    const isi = await isiTanpaKomentar(`${import.meta.dir}/ComplaintDetail.tsx`)
    expect(isi).toContain('bolehMengubahStatusLaporan(role)')
    expect(isi).toContain('bolehMenulisUpdateLaporan(role)')
    expect(isi).toContain('canChangeStatus')
    expect(isi).toContain('canAddUpdate')
    expect(isi).not.toContain('canTriage')
    expect(isi).not.toContain("hasRole('admin_jurusan')")
  })

  test('ComplaintDetail: petugas dipilih dari picker, bukan nama bebas', async () => {
    const isi = await isiTanpaKomentar(`${import.meta.dir}/ComplaintDetail.tsx`)
    expect(isi).toContain('listPetugas')
    expect(isi).toContain('petugasList')
    expect(isi).toContain('id="petugas-id"')
    expect(isi).toContain('<select')
    expect(isi).not.toContain('mis. Andi (pengelola Lab 3)')
    expect(isi).not.toContain('Tulis nama petugas yang menangani laporan ini.')
  })

  test('ComplaintDetail: 403 detail diganti pesan peran, bukan ErrorBox mentah', async () => {
    const isi = await isiTanpaKomentar(`${import.meta.dir}/ComplaintDetail.tsx`)
    expect(isi).toContain('error.status === 403')
    expect(isi).toContain('Detail laporan tidak tersedia untuk peran Anda.')
  })

  test('api.ts: listPetugas memanggil GET /api/v1/laporan/petugas', async () => {
    const isi = await Bun.file(`${import.meta.dir}/api.ts`).text()
    expect(isi).toContain("'/api/v1/laporan/petugas'")
    expect(isi).toContain('listPetugas')
  })

  test('ListPage: super_admin melihat judul Antrean Laporan', async () => {
    const isi = await isiTanpaKomentar(`${import.meta.dir}/ListPage.tsx`)
    expect(isi).toContain("role === 'super_admin'")
    expect(isi).toContain('Antrean Laporan')
  })
})

describe('guard regresi — list complaint panitia (putaran 2 #15)', () => {
  test('ComplaintList: peran tanpa akses tidak fetch + tampil pesan peran', async () => {
    const isi = await isiTanpaKomentar(`${import.meta.dir}/ComplaintList.tsx`)
    expect(isi).toContain('bolehMelihatDaftarLaporan')
    expect(isi).toContain('Daftar laporan tidak tersedia untuk peran Anda.')
    expect(isi).toContain('Kembali ke Dashboard')
    // Gate harus SEBELUM fetch: peran terlarang early-return tanpa listLaporan.
    expect(isi).toContain('if (!bolehMelihatDaftarLaporan(me.role_aktif))')
  })

  test('ComplaintList: tombol Buat Laporan hanya untuk mahasiswa', async () => {
    const isi = await isiTanpaKomentar(`${import.meta.dir}/ComplaintList.tsx`)
    expect(isi).toContain('bolehMembuatLaporan(role)')
    expect(isi).toContain('Buat Laporan')
  })

  test('ComplaintForm: tautan daftar disembunyikan untuk peran tanpa akses daftar', async () => {
    const isi = await isiTanpaKomentar(`${import.meta.dir}/ComplaintForm.tsx`)
    expect(isi).toContain('bolehMelihatDaftarLaporan(me.role_aktif)')
    expect(isi).toContain('Lihat daftar laporan')
  })
})
