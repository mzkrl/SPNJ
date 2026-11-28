// SuperPNJ — apps/backend/src/graphql/resolvers-library.ts — resolver
// Modul F Perpustakaan. Peran mengikuti routes.ts: baca = semua peran;
// tambah buku + tandai hilang + putuskan usulan = admin_jurusan/
// super_admin; pinjam + usul = mahasiswa/dosen; kembali = peminjam/admin
// (service: bukan peminjam/admin -> null -> 404).

import { libraryService } from '../modules/library/service'
import { requireRole, type GqlContext } from './context'
import { svcAuth } from './ctx'
import { pageArgs, paged, singleOr404, toGql } from './map'

type Args = Record<string, any>

const ALL = ['mahasiswa', 'dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'super_admin'] as const
const ADMIN = ['admin_jurusan', 'super_admin'] as const
const PEMINJAM = ['mahasiswa', 'dosen'] as const

export const libraryResolvers = {
  async buku(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const { page, perPage } = pageArgs(args)
    const r = await libraryService.listBooks(svcAuth(ctx), {
      q: args.q ?? undefined,
      kategori: args.kategori ?? undefined,
      tersedia: args.tersedia ?? undefined,
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },

  async bukuById(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const r = await libraryService.getBook(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Buku'))
  },

  async pinjamanBuku(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const { page, perPage } = pageArgs(args)
    const r = await libraryService.listLoans(svcAuth(ctx), {
      status: args.status ?? undefined,
      buku_id: args.bukuId ?? undefined,
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },

  async pinjamanBukuById(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const r = await libraryService.getLoan(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Pinjaman buku'))
  },

  async usulanBuku(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const { page, perPage } = pageArgs(args)
    const r = await libraryService.listSuggestions(svcAuth(ctx), {
      status: args.status ?? undefined,
      page,
      perPage,
    })
    return paged(r, page, perPage)
  },

  async createBook(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN)
    const i = args.input as Record<string, any>
    const r = await libraryService.createBook(svcAuth(ctx), {
      isbn: i.isbn ?? undefined,
      judul: i.judul,
      penulis: i.penulis,
      penerbit: i.penerbit ?? undefined,
      tahun_terbit: i.tahunTerbit ?? undefined,
      kategori: i.kategori,
      jumlah_total: i.jumlahTotal,
      rak: i.rak ?? undefined,
      deskripsi: i.deskripsi ?? undefined,
    })
    return toGql(r)
  },

  async borrowBook(args: Args, ctx: GqlContext) {
    requireRole(ctx, PEMINJAM)
    const r = await libraryService.borrowBook(svcAuth(ctx), { buku_id: String(args.bukuId) })
    return toGql(r)
  },

  async returnBook(args: Args, ctx: GqlContext) {
    requireRole(ctx, [...PEMINJAM, ...ADMIN])
    const r = await libraryService.returnBook(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Pinjaman buku'))
  },

  async markLostBook(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN)
    const r = await libraryService.markLost(svcAuth(ctx), String(args.id))
    return toGql(singleOr404(r, 'Pinjaman buku'))
  },

  async suggestBook(args: Args, ctx: GqlContext) {
    requireRole(ctx, PEMINJAM)
    const i = args.input as Record<string, any>
    const r = await libraryService.suggestBook(svcAuth(ctx), {
      judul: i.judul,
      penulis: i.penulis,
      alasan: i.alasan ?? undefined,
    })
    return toGql(r)
  },

  async decideSuggestion(args: Args, ctx: GqlContext) {
    requireRole(ctx, ADMIN)
    const r = await libraryService.decideSuggestion(svcAuth(ctx), String(args.id), {
      status: args.status,
      catatan_admin: args.catatanAdmin ?? undefined,
    })
    return toGql(singleOr404(r, 'Usulan buku'))
  },
}
