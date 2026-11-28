// SuperPNJ — apps/backend/src/graphql/resolvers-misc.ts — resolver
// Surat, Beasiswa, Dokumen, Access Logs. Peran mengikuti routes/service:
// surat ajukan + saya = mahasiswa; list + putuskan = admin_jurusan/
// super_admin; baca satu = mahasiswa/admin/super_admin (service cek
// kepemilikan); beasiswa baca = semua peran; ajukan + pengajuan saya =
// mahasiswa; list pengajuan + putuskan = admin; dokumen baca = semua peran,
// tulis = admin, hapus = super_admin saja; access-logs =
// super_admin/admin_jurusan saja. Unduh PDF surat tetap REST-only.

import { accessLogsService } from '../modules/access-logs/service'
import { beasiswaService } from '../modules/beasiswa/service'
import { dokumenService } from '../modules/dokumen/service'
import { suratService } from '../modules/surat/service'
import { requireRole, type GqlContext } from './context'
import { svcAuth } from './ctx'
import { pageArgs, paged, singleOr404, toGql } from './map'

type Args = Record<string, any>

const ALL = ['mahasiswa', 'dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'super_admin'] as const
const ADMIN = ['admin_jurusan', 'super_admin'] as const
const PEMBACA_SURAT = ['mahasiswa', 'admin_jurusan', 'super_admin'] as const

export const miscResolvers = {
  // --- Surat ---
  async suratSaya(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const { page, perPage } = pageArgs(args)
    const r = await suratService.mySurat(svcAuth(ctx), { page, perPage })
    return paged(r, page, perPage)
  },

  async suratList(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN)
    const { page, perPage } = pageArgs(args)
    const r = await suratService.listSurat(svcAuth(ctx), {
      status: args.status ?? undefined,
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },

  async suratById(args: Args, ctx: GqlContext) {
    requireRole(ctx, PEMBACA_SURAT)
    const r = await suratService.getSurat(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Surat'))
  },

  async ajukanSurat(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const i = args.input as Record<string, any>
    const r = await suratService.ajukanSurat(svcAuth(ctx), { jenis: i.jenis, keperluan: i.keperluan })
    return toGql(r)
  },

  async putuskanSurat(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN)
    const r = await suratService.putuskanSurat(svcAuth(ctx), String(args.id), {
      status: args.status,
      catatan_admin: args.catatanAdmin ?? undefined,
    })
    return toGql(singleOr404(r, 'Surat'))
  },

  // --- Beasiswa ---
  async beasiswa(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const { page, perPage } = pageArgs(args)
    const r = await beasiswaService.listBeasiswa(svcAuth(ctx), {
      dibuka: args.dibuka ?? undefined,
      q: args.q ?? undefined,
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },

  async beasiswaById(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const r = await beasiswaService.getBeasiswa(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Beasiswa'))
  },

  async pengajuanBeasiswaSaya(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const { page, perPage } = pageArgs(args)
    const r = await beasiswaService.myPengajuan(svcAuth(ctx), { page, perPage })
    return paged(r, page, perPage)
  },

  async pengajuanBeasiswa(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN)
    const { page, perPage } = pageArgs(args)
    const r = await beasiswaService.listPengajuan(svcAuth(ctx), {
      status: args.status ?? undefined,
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },

  async ajukanBeasiswa(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const r = await beasiswaService.ajukan(svcAuth(ctx), String(args.beasiswaId))
    return toGql(r)
  },

  async putuskanPengajuanBeasiswa(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN)
    const r = await beasiswaService.putuskan(svcAuth(ctx), String(args.id), {
      status: args.status,
      catatan_admin: args.catatanAdmin ?? undefined,
    })
    return toGql(singleOr404(r, 'Pengajuan beasiswa'))
  },

  // --- Dokumen ---
  async dokumen(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const { page, perPage } = pageArgs(args)
    const r = await dokumenService.listDokumen(svcAuth(ctx), {
      q: args.q ?? undefined,
      kategori: args.kategori ?? undefined,
      unit: args.unit ?? undefined,
      tahun: args.tahun ?? undefined,
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },

  async dokumenById(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const r = await dokumenService.getDokumen(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Dokumen'))
  },

  async createDokumen(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN)
    const i = args.input as Record<string, any>
    const r = await dokumenService.createDokumen(svcAuth(ctx), {
      judul: i.judul,
      kategori: i.kategori,
      unit: i.unit,
      deskripsi: i.deskripsi,
      tautan: i.tautan ?? undefined,
      nomor_dokumen: i.nomorDokumen ?? undefined,
      tahun: i.tahun ?? undefined,
    })
    return toGql(r)
  },

  async updateDokumen(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN)
    const i = args.input as Record<string, any>
    const r = await dokumenService.updateDokumen(svcAuth(ctx), String(args.id), {
      judul: i.judul ?? undefined,
      kategori: i.kategori ?? undefined,
      unit: i.unit ?? undefined,
      deskripsi: i.deskripsi ?? undefined,
      tautan: i.tautan ?? undefined,
      nomor_dokumen: i.nomorDokumen ?? undefined,
      tahun: i.tahun ?? undefined,
    })
    return toGql(singleOr404(r, 'Dokumen'))
  },

  async deleteDokumen(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['super_admin'])
    const r = await dokumenService.deleteDokumen(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Dokumen'))
  },

  // --- Access Logs ---
  async accessLogs(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN)
    const { page, perPage } = pageArgs(args)
    const r = await accessLogsService.listAccessLogs(svcAuth(ctx), {
      userId: args.userId ?? undefined,
      role: args.role ?? undefined,
      keyPrefix: args.keyPrefix ?? undefined,
      endpoint: args.endpoint ?? undefined,
      status: args.status ?? undefined,
      from: args.from ?? undefined,
      to: args.to ?? undefined,
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },
}
