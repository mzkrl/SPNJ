// SuperPNJ — apps/backend/src/graphql/resolvers-elearning.ts — resolver
// Modul I E-Learning. Peran mengikuti guard routes.ts: baca =
// ELEARNING_ROLES (mahasiswa, dosen, admin_jurusan, super_admin); buat
// kursus/materi = dosen/admin (service memeriksa pengampu untuk materi);
// jawab kuis + kumpulkan lab = mahasiswa saja.
// `jawaban` percobaan adalah Record soalId->opsi — diekspos sebagai
// String JSON (GraphQL tidak punya map arbitrer).

import { elearningService } from '../modules/elearning/service'
import { requireRole, type GqlContext } from './context'
import { svcAuth } from './ctx'
import { pageArgs, paged, singleOr404, toGql } from './map'

type Args = Record<string, any>

const ROLES = ['mahasiswa', 'dosen', 'admin_jurusan', 'super_admin'] as const
const DOSEN_ADMIN = ['dosen', 'admin_jurusan', 'super_admin'] as const

function stringifyJawaban(result: unknown): unknown {
  const mapped = toGql(result) as Record<string, any>
  const percobaan = mapped?.percobaan as Record<string, any> | null | undefined
  if (percobaan && typeof percobaan.jawaban === 'object' && percobaan.jawaban !== null) {
    percobaan.jawaban = JSON.stringify(percobaan.jawaban)
  }
  return mapped
}

export const elearningResolvers = {
  async kursus(args: Args, ctx: GqlContext) {
    requireRole(ctx, ROLES)
    const { page, perPage } = pageArgs(args)
    const r = await elearningService.listKursus(svcAuth(ctx), {
      status: args.status ?? undefined,
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },

  async kursusDetail(args: Args, ctx: GqlContext) {
    requireRole(ctx, ROLES)
    const r = await elearningService.getKursusDetail(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Kursus'))
  },

  async materiKursus(args: Args, ctx: GqlContext) {
    requireRole(ctx, ROLES)
    const { page, perPage } = pageArgs(args)
    const r = await elearningService.listMateri(svcAuth(ctx), String(args.kursusId), { page, perPage })
    return paged(r, page, perPage)
  },

  async kuisKursus(args: Args, ctx: GqlContext) {
    requireRole(ctx, ROLES)
    const { page, perPage } = pageArgs(args)
    const r = await elearningService.listKuis(svcAuth(ctx), String(args.kursusId), { page, perPage })
    return paged(r, page, perPage)
  },

  async kuisById(args: Args, ctx: GqlContext) {
    requireRole(ctx, ROLES)
    const r = await elearningService.getKuis(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Kuis'))
  },

  async hasilKuis(args: Args, ctx: GqlContext) {
    requireRole(ctx, ROLES)
    const r = await elearningService.getHasilKuis(svcAuth(ctx), String(args.kuisId))
    return stringifyJawaban(singleOr404(r, 'Kuis'))
  },

  async labKursus(args: Args, ctx: GqlContext) {
    requireRole(ctx, ROLES)
    const { page, perPage } = pageArgs(args)
    const r = await elearningService.listLab(svcAuth(ctx), String(args.kursusId), { page, perPage })
    return paged(r, page, perPage)
  },

  async labById(args: Args, ctx: GqlContext) {
    requireRole(ctx, ROLES)
    const r = await elearningService.getLab(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Lab'))
  },

  async pengumpulanLab(args: Args, ctx: GqlContext) {
    requireRole(ctx, ROLES)
    const { page, perPage } = pageArgs(args)
    const r = await elearningService.listPengumpulan(svcAuth(ctx), String(args.labId), { page, perPage })
    return paged(r, page, perPage)
  },

  async createKursus(args: Args, ctx: GqlContext) {
    requireRole(ctx, DOSEN_ADMIN)
    const i = args.input as Record<string, any>
    const r = await elearningService.createKursus(svcAuth(ctx), {
      mata_kuliah_id: i.mataKuliahId,
      judul: i.judul,
      deskripsi: i.deskripsi ?? undefined,
      dosen_id: i.dosenId ?? undefined,
      status: i.status ?? undefined,
    })
    return toGql(r)
  },

  async createMateri(args: Args, ctx: GqlContext) {
    requireRole(ctx, DOSEN_ADMIN)
    const i = args.input as Record<string, any>
    const r = await elearningService.createMateri(svcAuth(ctx), String(args.kursusId), {
      judul: i.judul,
      tipe: i.tipe,
      isi: i.isi,
      urutan: i.urutan ?? undefined,
    })
    return toGql(r)
  },

  async jawabKuis(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const jawaban: Record<string, 'A' | 'B' | 'C' | 'D'> = {}
    for (const j of args.jawaban as Array<{ soalId: string; jawaban: 'A' | 'B' | 'C' | 'D' }>) {
      jawaban[j.soalId] = j.jawaban
    }
    const r = await elearningService.jawabKuis(svcAuth(ctx), String(args.kuisId), { jawaban })
    const mapped = toGql(r) as Record<string, any>
    if (mapped && typeof mapped.jawaban === 'object' && mapped.jawaban !== null) {
      mapped.jawaban = JSON.stringify(mapped.jawaban)
    }
    return mapped
  },

  async kumpulkanLab(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const r = await elearningService.kumpulkanLab(svcAuth(ctx), String(args.labId), {
      kode: String(args.kode),
      bahasa: String(args.bahasa),
    })
    return toGql(r)
  },
}
