// SuperPNJ — apps/backend/src/graphql/resolvers-academia.ts — resolver
// Modul G Academia. Peran mengikuti require* di service + guard routes:
// presensi tulis = mahasiswa/dosen/admin (service: mahasiswa hanya dirinya
// + sesi hari ini); presensi sesi + nilai kelas = dosen/admin; nilai saya
// + transkrip + edom tulis/baca saya + wisuda saya = mahasiswa; input nilai
// = dosen/admin; edom dosen = dosen (dirinya sendiri)/admin; wisuda list +
// putuskan = admin_jurusan/super_admin.

import { academiaService } from '../modules/academia/service'
import { requireRole, type GqlContext } from './context'
import { svcAuth } from './ctx'
import { pageArgs, paged, singleOr404, toGql } from './map'

type Args = Record<string, any>

const DOSEN_ADMIN = ['dosen', 'admin_jurusan', 'super_admin'] as const
const ADMIN = ['admin_jurusan', 'super_admin'] as const
const PRESENSI_TULIS = ['mahasiswa', 'dosen', 'admin_jurusan', 'super_admin'] as const

export const academiaResolvers = {
  async presensiSesi(args: Args, ctx: GqlContext) {
    requireRole(ctx, DOSEN_ADMIN)
    const { page, perPage } = pageArgs(args)
    const r = await academiaService.listPresensiBySession(svcAuth(ctx), String(args.classSessionId), {
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },

  async presensiSaya(_args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const r = await academiaService.myPresensi(svcAuth(ctx))
    return toGql(r)
  },

  async nilaiSaya(_args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const r = await academiaService.myNilai(svcAuth(ctx))
    return toGql(r)
  },

  async nilaiKelas(args: Args, ctx: GqlContext) {
    requireRole(ctx, DOSEN_ADMIN)
    const { page, perPage } = pageArgs(args)
    const r = await academiaService.listNilaiKelas(svcAuth(ctx), {
      mata_kuliah_id: String(args.mataKuliahId),
      semester: args.semester ?? undefined,
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },

  async transkrip(_args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const r = await academiaService.myTranskrip(svcAuth(ctx))
    return toGql(r)
  },

  async edomSaya(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const { page, perPage } = pageArgs(args)
    const r = await academiaService.myEdom(svcAuth(ctx), { page, perPage })
    return paged(r, page, perPage)
  },

  async edomDosen(args: Args, ctx: GqlContext) {
    requireRole(ctx, DOSEN_ADMIN)
    const r = await academiaService.edomDosenSummary(
      svcAuth(ctx),
      String(args.dosenId),
      args.semester ?? undefined,
    )
    return toGql(r)
  },

  async wisudaSaya(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const { page, perPage } = pageArgs(args)
    const r = await academiaService.myWisuda(svcAuth(ctx), { page, perPage })
    return paged(r, page, perPage)
  },

  async wisuda(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN)
    const { page, perPage } = pageArgs(args)
    const r = await academiaService.listWisuda(svcAuth(ctx), {
      status: args.status ?? undefined,
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },

  async recordPresensi(args: Args, ctx: GqlContext) {
    requireRole(ctx, PRESENSI_TULIS)
    const i = args.input as Record<string, any>
    const r = await academiaService.recordPresensi(svcAuth(ctx), {
      class_session_id: i.classSessionId,
      mahasiswa_id: i.mahasiswaId ?? undefined,
      status: i.status,
      catatan: i.catatan ?? undefined,
    })
    return toGql(r)
  },

  async inputNilai(args: Args, ctx: GqlContext) {
    requireRole(ctx, DOSEN_ADMIN)
    const i = args.input as Record<string, any>
    const r = await academiaService.inputNilai(svcAuth(ctx), {
      mahasiswa_id: i.mahasiswaId,
      mata_kuliah_id: i.mataKuliahId,
      semester: i.semester,
      nilai_huruf: i.nilaiHuruf,
      nilai_angka: i.nilaiAngka ?? undefined,
    })
    return toGql(r)
  },

  async submitEdom(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const i = args.input as Record<string, any>
    const r = await academiaService.submitEdom(svcAuth(ctx), {
      dosen_id: i.dosenId,
      mata_kuliah_id: i.mataKuliahId,
      semester: i.semester,
      skor_1: i.skor1,
      skor_2: i.skor2,
      skor_3: i.skor3,
      skor_4: i.skor4,
      skor_5: i.skor5,
      komentar: i.komentar ?? undefined,
    })
    return toGql(r)
  },

  async daftarWisuda(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const r = await academiaService.daftarWisuda(svcAuth(ctx), { periode: String(args.periode) })
    return toGql(r)
  },

  async decideWisuda(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN)
    const r = await academiaService.decideWisuda(svcAuth(ctx), String(args.id), {
      status: args.status,
      catatan: args.catatanAdmin ?? undefined,
    })
    return toGql(singleOr404(r, 'Wisuda'))
  },
}
