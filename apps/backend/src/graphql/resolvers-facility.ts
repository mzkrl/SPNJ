// SuperPNJ — apps/backend/src/graphql/resolvers-facility.ts — resolver
// Modul B Fasilitas + Peminjaman. Peran mengikuti routes.ts: baca = semua
// peran login; createPeminjaman = mahasiswa saja (service juga menolak
// peran lain); keputusan/serah-terima/kembalikan = pengelola_fasilitas /
// super_admin (service requirePengelola); batal = mahasiswa/super_admin
// (service cek kepemilikan -> 404 bila bukan miliknya).
// Idempotency-Key diteruskan ke createPeminjaman (service sudah menangani
// replay scope 'peminjaman') — handler TIDAK double-store untuk field ini.

import { facilityService } from '../modules/facility/service'
import { requireRole, type GqlContext } from './context'
import { svcAuth } from './ctx'
import { pageArgs, paged, singleOr404, toGql } from './map'

type Args = Record<string, any>

const ALL = ['mahasiswa', 'dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'super_admin'] as const
const PENGELOLA_SA = ['pengelola_fasilitas', 'super_admin'] as const

export const facilityResolvers = {
  async fasilitas(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const { page, perPage } = pageArgs(args)
    const r = await facilityService.listFacilities(svcAuth(ctx), {
      jenis: args.jenis ?? undefined,
      gedung: args.gedung ?? undefined,
      status: args.status ?? undefined,
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },

  async fasilitasById(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const r = await facilityService.getFacility(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Fasilitas'))
  },

  async fasilitasAvailability(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const r = await facilityService.getAvailability(svcAuth(ctx), String(args.id), {
      tanggal: String(args.tanggal),
      dari: args.dari ?? '07:00',
      sampai: args.sampai ?? '21:00',
    })
    return toGql(singleOr404(r, 'Fasilitas'))
  },

  async peminjaman(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const { page, perPage } = pageArgs(args)
    const r = await facilityService.listPeminjaman(svcAuth(ctx), {
      status: args.status ?? undefined,
      fasilitas_id: args.fasilitasId ?? undefined,
      tanggal: args.tanggal ?? undefined,
      peminjam_id: args.peminjamId ?? undefined,
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },

  async peminjamanById(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const r = await facilityService.getPeminjaman(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Peminjaman'))
  },

  async createPeminjaman(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const i = args.input as Record<string, any>
    const r = await facilityService.createPeminjaman(svcAuth(ctx), {
      fasilitas_id: i.fasilitasId,
      tanggal: i.tanggal,
      jam_mulai: i.jamMulai,
      jam_selesai: i.jamSelesai,
      keperluan: i.keperluan,
      jumlah_orang: i.jumlahOrang,
      idempotencyKey: ctx.idempotencyKey ?? undefined,
    })
    return toGql(r)
  },

  async decidePeminjaman(args: Args, ctx: GqlContext) {
    requireRole(ctx, PENGELOLA_SA)
    const r = await facilityService.decidePeminjaman(svcAuth(ctx), String(args.id), {
      keputusan: args.keputusan,
      catatan_pengelola: args.catatanPengelola ?? undefined,
    })
    return toGql(singleOr404(r, 'Peminjaman'))
  },

  async handoverPeminjaman(args: Args, ctx: GqlContext) {
    requireRole(ctx, PENGELOLA_SA)
    const r = await facilityService.handoverPeminjaman(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Peminjaman'))
  },

  async returnPeminjaman(args: Args, ctx: GqlContext) {
    requireRole(ctx, PENGELOLA_SA)
    const r = await facilityService.returnPeminjaman(svcAuth(ctx), String(args.id), {
      kondisi_kembali: String(args.kondisiKembali),
    })
    return toGql(singleOr404(r, 'Peminjaman'))
  },

  async cancelPeminjaman(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa', 'super_admin'])
    const r = await facilityService.cancelPeminjaman(svcAuth(ctx), String(args.id), {
      alasan_pembatalan: args.alasanPembatalan ?? undefined,
    })
    return toGql(singleOr404(r, 'Peminjaman'))
  },
}
