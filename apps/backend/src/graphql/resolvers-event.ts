// SuperPNJ — apps/backend/src/graphql/resolvers-event.ts — resolver
// Modul E Event + Sertifikat. Fungsi standalone camelCase.
// Peran mengikuti routes.ts: baca daftar/detail = semua peran (draft hanya
// pemilik); buat/ubah/terbit/publish = panitia_event/super_admin;
// registrasi/batal = mahasiswa saja; daftar registrasi/rekap/token QR =
// panitia/admin_jurusan/super_admin; presensi = mahasiswa/panitia/
// super_admin; sertifikat saya = mahasiswa; terbitkan = panitia.
// Idempotency-Key diteruskan ke registerForEvent (service sudah menangani
// klaim di dalam tx scope 'registrasi-event') — handler TIDAK double-store
// untuk field ini. Unduh PDF sertifikat + verifikasi publik tetap
// REST-only (pra-cek auth route ini; unduhan berupa stream).

import { getSql } from '../core/db'
import { notFound } from '../errors'
import {
  cancelRegistration,
  createEvent,
  getCertificateDownload,
  getEventDetail,
  getEventRecap,
  getQrToken,
  issueCertificatesForEvent,
  listMyCertificates,
  listRegistrations,
  publishEvent,
  recordAttendance,
  registerForEvent,
  resolveMahasiswaId,
  getMahasiswaIdByRegistrasi,
  countEvents,
  getOrCreateQrToken,
  listEvents,
  revokeQrToken,
  rotateQrToken,
  updateEvent,
} from '../modules/event/service'
import { requireRole, type GqlContext } from './context'
import { eventActor } from './ctx'
import { pageArgs, paged, pagedMemory, singleOr404, toGql } from './map'

type Args = Record<string, any>

const ALL = ['mahasiswa', 'dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'super_admin'] as const
const PANITIA = ['panitia_event', 'super_admin'] as const
const PANITIA_READ = ['panitia_event', 'admin_jurusan', 'super_admin'] as const
const PRESENSI = ['mahasiswa', 'panitia_event', 'super_admin'] as const

async function mahasiswaIdOf(ctx: GqlContext): Promise<string> {
  const id = await resolveMahasiswaId(getSql(), ctx.user.id)
  if (!id) throw notFound('Data mahasiswa')
  return id
}

export const eventResolvers = {
  async events(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const { page, perPage } = pageArgs(args)
    const filter = {
      status: args.status ?? undefined,
      tanggalDari: args.tanggalDari ?? undefined,
      tanggalSampai: args.tanggalSampai ?? undefined,
      caller: eventActor(ctx),
    }
    const [items, total] = await Promise.all([
      listEvents({ ...filter, limit: perPage, offset: (page - 1) * perPage }),
      countEvents(filter),
    ])
    return paged({ items, total }, page, perPage)
  },

  async eventById(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const mahasiswaId = ctx.activeRole === 'mahasiswa' ? await resolveMahasiswaId(getSql(), ctx.user.id) : null
    const r = await getEventDetail(String(args.id), {
      userId: ctx.user.id,
      mahasiswaId,
      roles: [ctx.activeRole],
    })
    return toGql(r)
  },

  async registrasiEvent(args: Args, ctx: GqlContext) {
    requireRole(ctx, PANITIA_READ)
    const { page, perPage } = pageArgs(args)
    const items = await listRegistrations(eventActor(ctx), String(args.eventId))
    const filtered = args.status ? items.filter((r) => r.status === args.status) : items
    return pagedMemory(filtered, page, perPage)
  },

  async qrToken(args: Args, ctx: GqlContext) {
    requireRole(ctx, PANITIA_READ)
    const r = await getQrToken(eventActor(ctx), String(args.eventId))
    return toGql(r)
  },

  async rekapEvent(args: Args, ctx: GqlContext) {
    requireRole(ctx, PANITIA_READ)
    const r = await getEventRecap(eventActor(ctx), String(args.eventId))
    return toGql(r)
  },

  async sertifikatSaya(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const { page, perPage } = pageArgs(args)
    const mahasiswaId = await mahasiswaIdOf(ctx)
    const items = await listMyCertificates(mahasiswaId)
    return pagedMemory(items, page, perPage)
  },

  async sertifikatUnduhUrl(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa', 'panitia_event', 'super_admin'])
    const r = await getCertificateDownload(eventActor(ctx), String(args.id))
    return toGql(r)
  },

  async createEvent(args: Args, ctx: GqlContext) {
    requireRole(ctx, PANITIA)
    const i = args.input as Record<string, any>
    const r = await createEvent(eventActor(ctx), {
      judul: i.judul,
      deskripsi: i.deskripsi ?? undefined,
      posterUrl: i.posterUrl ?? undefined,
      ruanganId: i.ruanganId ?? undefined,
      lokasiTeks: i.lokasiTeks ?? undefined,
      tanggal: i.tanggal,
      jamMulai: i.jamMulai,
      jamSelesai: i.jamSelesai,
      kuota: i.kuota,
    })
    return toGql(r)
  },

  async updateEvent(args: Args, ctx: GqlContext) {
    requireRole(ctx, PANITIA)
    const i = args.input as Record<string, any>
    const r = await updateEvent(eventActor(ctx), String(args.id), {
      judul: i.judul ?? undefined,
      deskripsi: i.deskripsi ?? undefined,
      posterUrl: i.posterUrl ?? undefined,
      ruanganId: i.ruanganId ?? undefined,
      lokasiTeks: i.lokasiTeks ?? undefined,
      tanggal: i.tanggal ?? undefined,
      jamMulai: i.jamMulai ?? undefined,
      jamSelesai: i.jamSelesai ?? undefined,
      kuota: i.kuota ?? undefined,
      status: i.status ?? undefined,
    })
    return toGql(r)
  },

  async publishEvent(args: Args, ctx: GqlContext) {
    requireRole(ctx, PANITIA)
    const r = await publishEvent(eventActor(ctx), String(args.id))
    return toGql(r)
  },

  async registerForEvent(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const mahasiswaId = await mahasiswaIdOf(ctx)
    const r = await registerForEvent(
      eventActor(ctx),
      String(args.eventId),
      mahasiswaId,
      ctx.idempotencyKey ?? undefined,
    )
    return toGql(r)
  },

  async cancelRegistration(args: Args, ctx: GqlContext) {
    requireRole(ctx, ['mahasiswa'])
    const mahasiswaId = await mahasiswaIdOf(ctx)
    const r = await cancelRegistration(eventActor(ctx), String(args.eventId), mahasiswaId)
    return toGql(r)
  },

  async recordAttendance(args: Args, ctx: GqlContext) {
    requireRole(ctx, PRESENSI)
    const actor = eventActor(ctx)
    let mahasiswaId: string
    if (ctx.activeRole === 'mahasiswa') {
      mahasiswaId = await mahasiswaIdOf(ctx)
    } else {
      if (!args.registrasiId) throw notFound('Registrasi')
      const resolved = await getMahasiswaIdByRegistrasi(String(args.registrasiId))
      if (!resolved) throw notFound('Registrasi')
      mahasiswaId = resolved
    }
    const r = await recordAttendance({
      eventId: String(args.eventId),
      code: String(args.code),
      mahasiswaId,
      dicatatOleh: actor,
      metode: 'kode_manual_demo',
    })
    return toGql(r)
  },

  async createQrToken(args: Args, ctx: GqlContext) {
    requireRole(ctx, PANITIA)
    const r = await getOrCreateQrToken(eventActor(ctx), String(args.eventId))
    return toGql(r)
  },

  async rotateQrToken(args: Args, ctx: GqlContext) {
    requireRole(ctx, PANITIA)
    const r = await rotateQrToken(eventActor(ctx), String(args.eventId))
    return toGql(r)
  },

  async revokeQrToken(args: Args, ctx: GqlContext) {
    requireRole(ctx, PANITIA)
    const current = await getQrToken(eventActor(ctx), String(args.eventId))
    const r = await revokeQrToken(eventActor(ctx), String(args.eventId), current.id)
    return toGql(r)
  },

  async issueCertificates(args: Args, ctx: GqlContext) {
    requireRole(ctx, PANITIA)
    const r = await issueCertificatesForEvent(eventActor(ctx), String(args.eventId))
    return toGql(r)
  },
}
