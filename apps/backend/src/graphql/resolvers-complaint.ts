// SuperPNJ — apps/backend/src/graphql/resolvers-complaint.ts — resolver
// Modul C Pengaduan. Peran mengikuti guard routes.ts: baca = mahasiswa,
// dosen, admin_jurusan, pengelola_fasilitas, pengurus_ormawa, super_admin
// (panitia TIDAK); buat = mahasiswa saja; ubah status + analitik =
// admin_jurusan/super_admin; tambah update = admin_jurusan,
// pengelola_fasilitas, mahasiswa (service memilah pelapor vs bukan).
// Idempotency-Key diteruskan ke createReport (service sudah menangani
// replay scope 'laporan') — handler TIDAK double-store untuk field ini.
// Lampiran (stream MinIO) TIDAK ada padanan GraphQL — hanya foto_url di
// Laporan; unduhan lampiran tetap REST-only.

import { complaintService } from '../modules/complaint/service'
import { requireRole, type GqlContext } from './context'
import { pageArgs, paged, singleOr404, toGql } from './map'

type Args = Record<string, any>

const READ = ['mahasiswa', 'dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'super_admin'] as const
const ADMIN_SA = ['admin_jurusan', 'super_admin'] as const

export const complaintResolvers = {
  async laporan(args: Args, ctx: GqlContext) {
    requireRole(ctx, READ)
    const { page, perPage } = pageArgs(args)
    const r = await complaintService.listReports({
      userId: ctx.user.id,
      activeRole: ctx.activeRole,
      kategori: args.kategori ?? undefined,
      status: args.status ?? undefined,
      fasilitasId: args.fasilitasId ?? null,
      lokasi: args.lokasi ?? undefined,
      sort: args.sort === 'created_at' ? 'created_at' : '-created_at',
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },

  async laporanById(args: Args, ctx: GqlContext) {
    requireRole(ctx, READ)
    const r = await complaintService.getReportDetail({
      userId: ctx.user.id,
      activeRole: ctx.activeRole,
      id: String(args.id),
    })
    return toGql(singleOr404(r, 'Laporan'))
  },

  async laporanAnalitik(_args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN_SA)
    const r = await complaintService.getAnalytics({ userId: ctx.user.id, activeRole: ctx.activeRole })
    return toGql(r)
  },

  async createReport(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const i = args.input as Record<string, any>
    const r = await complaintService.createReport({
      pelaporUserId: ctx.user.id,
      kategori: i.kategori,
      lokasi: i.lokasi,
      fasilitasId: i.fasilitasId ?? null,
      deskripsi: i.deskripsi,
      fotoUrl: null,
      idempotencyKey: ctx.idempotencyKey ?? undefined,
    })
    return toGql(r)
  },

  async changeLaporanStatus(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN_SA)
    const r = await complaintService.changeStatus({
      userId: ctx.user.id,
      activeRole: ctx.activeRole,
      id: String(args.id),
      status: args.status,
      pesan: String(args.pesan),
      petugasId: args.petugasId ?? null,
      eta: args.eta ?? null,
      alasanPenolakan: args.alasanPenolakan ?? null,
    })
    return toGql(r)
  },

  async addLaporanUpdate(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['admin_jurusan', 'pengelola_fasilitas', 'mahasiswa'])
    const r = await complaintService.addUpdate({
      userId: ctx.user.id,
      activeRole: ctx.activeRole,
      id: String(args.id),
      pesan: String(args.pesan),
      eta: args.eta ?? null,
      lampiranUrl: null,
    })
    return toGql(r)
  },
}
