// SuperPNJ — apps/backend/src/graphql/resolvers-organization.ts — resolver
// Modul D Organisasi + Proker. Fungsi standalone (db, actor, ...) —
// BUKAN objek service. Peran mengikuti routes.ts: D01/D02 = semua login;
// D03/D06/D08 = MEMBER_ROLES (pengurus_ormawa, mahasiswa, dosen,
// admin_jurusan, super_admin); tulis = PENGURUS_ROLES (pengurus_ormawa,
// super_admin); D11 = ASSIGNEE_ROLES (mahasiswa, pengurus_ormawa,
// super_admin); D13 = APPROVER_ROLES (dosen, admin_jurusan, super_admin).

import { getSql } from '../core/db'
import {
  addMember,
  countOrganizations,
  countProker,
  createDokumentasi,
  createProker,
  createTugasProker,
  decideProposal,
  getOrganization,
  getProker,
  listMembers,
  listOrganizations,
  listProker,
  submitProposal,
  updateMember,
  updateProker,
  updateTugasProkerStatus,
} from '../modules/organization/service'
import { requireRole, type GqlContext } from './context'
import { orgActor } from './ctx'
import { pageArgs, paged, pagedMemory, singleOr404, toGql } from './map'

type Args = Record<string, any>

const ALL = ['mahasiswa', 'dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'super_admin'] as const
const MEMBER = ['pengurus_ormawa', 'mahasiswa', 'dosen', 'admin_jurusan', 'super_admin'] as const
const PENGURUS = ['pengurus_ormawa', 'super_admin'] as const
const ASSIGNEE = ['mahasiswa', 'pengurus_ormawa', 'super_admin'] as const
const APPROVER = ['dosen', 'admin_jurusan', 'super_admin'] as const

export const organizationResolvers = {
  async organisasi(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const { page, perPage } = pageArgs(args)
    const filter = {
      jenis: args.jenis ?? undefined,
      jurusan: args.jurusan ?? undefined,
      q: args.q ?? undefined,
    }
    const [list, total] = await Promise.all([
      listOrganizations(getSql(), orgActor(ctx), { ...filter, limit: perPage, offset: (page - 1) * perPage }),
      countOrganizations(getSql(), filter),
    ])
    return paged({ items: list.data, total }, page, perPage)
  },

  async organisasiById(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const r = await getOrganization(getSql(), orgActor(ctx), String(args.id))
    return toGql(singleOr404(r.data, 'Organisasi'))
  },

  async anggotaOrganisasi(args: Args, ctx: GqlContext) {
    requireRole(ctx, MEMBER)
    const { page, perPage } = pageArgs(args)
    const r = await listMembers(getSql(), orgActor(ctx), String(args.organisasiId), {})
    return pagedMemory(r.data, page, perPage)
  },

  async proker(args: Args, ctx: GqlContext) {
    requireRole(ctx, MEMBER)
    const { page, perPage } = pageArgs(args)
    const filter = {
      organisasiId: args.organisasiId ?? undefined,
      status: args.status ?? undefined,
      proposalStatus: args.proposalStatus ?? undefined,
    }
    const [list, total] = await Promise.all([
      listProker(getSql(), orgActor(ctx), { ...filter, limit: perPage, offset: (page - 1) * perPage }),
      countProker(getSql(), orgActor(ctx), filter),
    ])
    return paged({ items: list.data, total }, page, perPage)
  },

  async prokerById(args: Args, ctx: GqlContext) {
    requireRole(ctx, MEMBER)
    const r = await getProker(getSql(), orgActor(ctx), String(args.id))
    return toGql(singleOr404(r.data, 'Proker'))
  },

  async addMember(args: Args, ctx: GqlContext) {
    requireRole(ctx, PENGURUS)
    const i = args.input as Record<string, any>
    const r = await addMember(getSql(), orgActor(ctx), String(args.organisasiId), {
      mahasiswaId: i.mahasiswaId,
      jabatan: i.jabatan,
      periode: i.periode,
    })
    return toGql(r.data)
  },

  async updateMember(args: Args, ctx: GqlContext) {
    requireRole(ctx, PENGURUS)
    const i = args.input as Record<string, any>
    const r = await updateMember(getSql(), orgActor(ctx), String(args.organisasiId), String(args.anggotaId), {
      jabatan: i.jabatan ?? undefined,
      statusAktif: i.statusAktif ?? undefined,
    })
    return toGql(r.data)
  },

  async createProker(args: Args, ctx: GqlContext) {
    requireRole(ctx, PENGURUS)
    const i = args.input as Record<string, any>
    const r = await createProker(getSql(), orgActor(ctx), {
      organisasiId: i.organisasiId,
      nama: i.nama,
      deskripsi: i.deskripsi ?? undefined,
      tanggalMulai: i.tanggalMulai,
      tanggalSelesai: i.tanggalSelesai,
      penanggungJawabId: i.penanggungJawabId,
    })
    return toGql(r.data)
  },

  async updateProker(args: Args, ctx: GqlContext) {
    requireRole(ctx, PENGURUS)
    const i = args.input as Record<string, any>
    const r = await updateProker(getSql(), orgActor(ctx), String(args.id), {
      nama: i.nama ?? undefined,
      deskripsi: i.deskripsi ?? undefined,
      tanggalMulai: i.tanggalMulai ?? undefined,
      tanggalSelesai: i.tanggalSelesai ?? undefined,
      status: i.status ?? undefined,
    })
    return toGql(r.data)
  },

  async createTugasProker(args: Args, ctx: GqlContext) {
    requireRole(ctx, PENGURUS)
    const i = args.input as Record<string, any>
    const r = await createTugasProker(getSql(), orgActor(ctx), String(args.prokerId), {
      judul: i.judul,
      penanggungJawabId: i.penanggungJawabId,
      deadline: i.deadline,
    })
    return toGql(r.data)
  },

  async updateTugasProkerStatus(args: Args, ctx: GqlContext) {
    requireRole(ctx, ASSIGNEE)
    const r = await updateTugasProkerStatus(getSql(), orgActor(ctx), String(args.id), {
      status: args.status,
    })
    return toGql(r.data)
  },

  async submitProposal(args: Args, ctx: GqlContext) {
    requireRole(ctx, PENGURUS)
    const r = await submitProposal(getSql(), orgActor(ctx), String(args.prokerId), {
      pembimbingId: String(args.pembimbingId),
    })
    return toGql(r.data)
  },

  async decideProposal(args: Args, ctx: GqlContext) {
    requireRole(ctx, APPROVER)
    const r = await decideProposal(getSql(), orgActor(ctx), String(args.prokerId), {
      keputusan: args.keputusan,
      catatan: args.catatan ?? undefined,
    })
    return toGql(r.data)
  },

  async createDokumentasi(args: Args, ctx: GqlContext) {
    requireRole(ctx, PENGURUS)
    const i = args.input as Record<string, any>
    const r = await createDokumentasi(getSql(), orgActor(ctx), String(args.prokerId), {
      judul: i.judul,
      berkasUrl: i.berkasUrl,
      jenis: i.jenis,
      ukuranBytes: i.ukuranBytes ?? undefined,
      mimeType: i.mimeType ?? undefined,
    })
    return toGql(r.data)
  },
}
