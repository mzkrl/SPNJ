// SuperPNJ — apps/backend/src/graphql/resolvers-academic.ts — resolver
// Modul A Akademik. Memanggil `academicService` (adapter) — BUKAN fungsi
// standalone — supaya tanggalMulai/paginasi/emit event sama seperti REST.
// Peran mengikuti guard routes.ts: baca = semua peran (ALL_ROLES) kecuali
// kelas/mata-kuliah/tugas (MHS_DOSEN_ADMIN_SA); tulis jadwal =
// admin_jurusan/super_admin, ubah jadwal = admin/dosen/super_admin,
// tugas tulis = dosen/super_admin, status tugas = mahasiswa/super_admin,
// pengumuman tulis = semua kecuali mahasiswa.

import { academicService } from '../modules/academic/service'
import { requireRole, type GqlContext } from './context'
import { academicCtx } from './ctx'
import { pageArgs, pagedRest, singleOr404, toGql } from './map'

type Args = Record<string, any>

const ALL: readonly ['mahasiswa', 'dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'super_admin'] =
  ['mahasiswa', 'dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'super_admin']
const MHS_DOSEN_ADMIN_SA = ['mahasiswa', 'dosen', 'admin_jurusan', 'super_admin'] as const
const ADMIN_SA = ['admin_jurusan', 'super_admin'] as const
const ADMIN_DOSEN_SA = ['admin_jurusan', 'dosen', 'super_admin'] as const
const DOSEN_SA = ['dosen', 'super_admin'] as const
const MHS_SA = ['mahasiswa', 'super_admin'] as const
const PENGUMUMAN_CREATE = ['dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'super_admin'] as const

export const academicResolvers = {
  async jadwalKuliah(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const { page, perPage } = pageArgs(args)
    const r = await academicService.listJadwal(academicCtx(ctx), {
      kelas_id: args.kelasId ?? undefined,
      hari: args.hari ?? undefined,
      dari: args.dari ?? undefined,
      sampai: args.sampai ?? undefined,
      page,
      per_page: perPage,
    })
    return pagedRest(r)
  },

  async kelas(args: Args, ctx: GqlContext) {
    requireRole(ctx, MHS_DOSEN_ADMIN_SA)
    const r = await academicService.getKelas(academicCtx(ctx), String(args.id))
    return toGql(singleOr404(r, 'Kelas'))
  },

  async mataKuliah(args: Args, ctx: GqlContext) {
    requireRole(ctx, MHS_DOSEN_ADMIN_SA)
    const { page, perPage } = pageArgs(args)
    const r = await academicService.listMataKuliah(academicCtx(ctx), {
      prodi: args.prodi ?? undefined,
      semester: args.semester ?? undefined,
      page,
      per_page: perPage,
    })
    return pagedRest(r)
  },

  async tugas(args: Args, ctx: GqlContext) {
    requireRole(ctx, MHS_DOSEN_ADMIN_SA)
    const { page, perPage } = pageArgs(args)
    const r = await academicService.listTugas(academicCtx(ctx), {
      kelas_id: args.kelasId ?? undefined,
      status: args.status ?? undefined,
      mendesak: args.mendesak ?? undefined,
      sort: args.sort ?? undefined,
      page,
      per_page: perPage,
    })
    return pagedRest(r)
  },

  async pengumuman(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const { page, perPage } = pageArgs(args)
    const r = await academicService.listPengumuman(academicCtx(ctx), {
      sasaran_type: args.sasaranType ?? undefined,
      sasaran_id: args.sasaranId ?? undefined,
      prioritas: args.prioritas ?? undefined,
      page,
      per_page: perPage,
    })
    return pagedRest(r)
  },

  async createJadwal(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN_SA)
    const i = args.input as Record<string, any>
    const r = await academicService.createJadwal(academicCtx(ctx), {
      kelas_id: i.kelasId,
      mata_kuliah_id: i.mataKuliahId,
      dosen_id: i.dosenId,
      ruangan_id: i.ruanganId,
      hari: i.hari,
      jam_mulai: i.jamMulai,
      jam_selesai: i.jamSelesai,
      pekan: i.pekan ?? undefined,
    })
    return toGql(r)
  },

  async updateJadwal(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN_DOSEN_SA)
    const i = args.input as Record<string, any>
    const r = await academicService.updateJadwal(academicCtx(ctx), String(args.id), {
      tanggal: i.tanggal ?? undefined,
      jam_mulai: i.jamMulai ?? undefined,
      jam_selesai: i.jamSelesai ?? undefined,
      ruangan_id: i.ruanganId ?? undefined,
      dosen_id: i.dosenId ?? undefined,
      status: i.status ?? undefined,
      alasan: i.alasan ?? undefined,
      konfirmasi_bentrok: i.konfirmasiBentrok ?? undefined,
    })
    return toGql(r)
  },

  async createTugas(args: Args, ctx: GqlContext) {
    requireRole(ctx, DOSEN_SA)
    const i = args.input as Record<string, any>
    const r = await academicService.createTugas(academicCtx(ctx), {
      mata_kuliah_id: i.mataKuliahId,
      kelas_id: i.kelasId,
      judul: i.judul,
      deskripsi: i.deskripsi ?? undefined,
      deadline: i.deadline,
      tautan_kumpul: i.tautanKumpul ?? undefined,
    })
    return toGql(r)
  },

  async setTugasStatus(args: Args, ctx: GqlContext) {
    requireRole(ctx, MHS_SA)
    const r = await academicService.setTugasStatus(academicCtx(ctx), String(args.id), { status: 'selesai' })
    return toGql(r)
  },

  async createPengumuman(args: Args, ctx: GqlContext) {
    requireRole(ctx, PENGUMUMAN_CREATE)
    const i = args.input as Record<string, any>
    const r = await academicService.createPengumuman(academicCtx(ctx), {
      judul: i.judul,
      isi: i.isi,
      sasaran_type: i.sasaranType,
      sasaran_id: i.sasaranId ?? undefined,
      prioritas: i.prioritas ?? undefined,
    })
    return toGql(r)
  },
}
