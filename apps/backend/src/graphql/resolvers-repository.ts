// SuperPNJ — apps/backend/src/graphql/resolvers-repository.ts — resolver
// Modul H Repository. Peran mengikuti routes.ts: baca + unduh =
// REPOSITORY_ROLES (semua 7 peran); karya saya = penulis; kurasi =
// admin_jurusan/super_admin. createKarya TIDAK ada di GraphQL (upload
// file multipart). getUnduhUrl mengembalikan presigned URL — diekspos
// sebagai field (bukan stream).

import { repositoryService } from '../modules/repository/service'
import { requireRole, type GqlContext } from './context'
import { svcAuth } from './ctx'
import { pageArgs, paged, singleOr404, toGql } from './map'

type Args = Record<string, any>

const REPO = ['mahasiswa', 'dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'super_admin'] as const
const ADMIN = ['admin_jurusan', 'super_admin'] as const

export const repositoryResolvers = {
  async karya(args: Args, ctx: GqlContext) {
    requireRole(ctx, REPO)
    const { page, perPage } = pageArgs(args)
    const r = await repositoryService.listKarya(svcAuth(ctx), {
      q: args.q ?? undefined,
      jenis: args.jenis ?? undefined,
      prodi: args.prodi ?? undefined,
      tahun: args.tahun ?? undefined,
      status: args.status ?? undefined,
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },

  async karyaSaya(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa', 'dosen'])
    const { page, perPage } = pageArgs(args)
    const r = await repositoryService.listKaryaSaya(svcAuth(ctx), { page, perPage })
    return paged(r, page, perPage)
  },

  async karyaById(args: Args, ctx: GqlContext) {
    requireRole(ctx, REPO)
    const r = await repositoryService.getKarya(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Karya'))
  },

  async karyaUnduhUrl(args: Args, ctx: GqlContext) {
    requireRole(ctx, REPO)
    const r = await repositoryService.getUnduhUrl(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Karya'))
  },

  async kurasiKarya(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN)
    const r = await repositoryService.kurasiKarya(svcAuth(ctx), String(args.id), {
      status: args.status,
      catatan_admin: args.catatanAdmin ?? undefined,
    })
    return toGql(singleOr404(r, 'Karya'))
  },
}
