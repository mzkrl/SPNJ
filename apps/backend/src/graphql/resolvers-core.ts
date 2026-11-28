// SuperPNJ — apps/backend/src/graphql/resolvers-core.ts — resolver
// Kalender / Dashboard / Pencarian (core/calendar-view.ts) + Notifikasi.
// Kalender/dashboard/search memakai `resolveScope` + fungsi Core yang sama
// seperti REST — lingkup TIDAK PERNAH dari argumen client. Notifikasi tidak
// punya fungsi service list — SQL-nya disalin dari notificationsPlugin
// (SELECT/UPDATE milik user sendiri saja; bukan milik -> 404).
// Semua peran login boleh memakai keempat kelompok ini (sama seperti REST).

import { getSql } from '../core/db'
import { notFound } from '../errors'
import {
  checkConflicts,
  getCalendar,
  getDashboard,
  resolveScope,
  searchGlobal,
  type SqlExec,
} from '../core/calendar-view'
import { requireRole, type GqlContext } from './context'
import { pageArgs, paged, toGql } from './map'

type Args = Record<string, any>

const ALL = ['mahasiswa', 'dosen', 'admin_jurusan', 'pengelola_fasilitas', 'pengurus_ormawa', 'panitia_event', 'super_admin'] as const

const execDefault: SqlExec = (text, values) =>
  getSql().unsafe(text, values as never[]) as Promise<Array<Record<string, unknown>>>

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const coreResolvers = {
  async kalender(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const scope = await resolveScope(execDefault, ctx.user.id, ctx.activeRole)
    const r = await getCalendar(execDefault, {
      dari: args.dari ?? undefined,
      sampai: args.sampai ?? undefined,
      fasilitasId: args.fasilitasId ?? null,
      kelasId: args.kelasId ?? null,
      scope,
    })
    return toGql(r)
  },

  async konflikKalender(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const r = await checkConflicts(execDefault, {
      fasilitasId: String(args.fasilitasId),
      tanggal: String(args.tanggal),
      jamMulai: String(args.jamMulai),
      jamSelesai: String(args.jamSelesai),
      excludePeminjamanId: args.excludePeminjamanId ?? null,
    })
    return toGql(r)
  },

  async dashboard(_args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const scope = await resolveScope(execDefault, ctx.user.id, ctx.activeRole)
    const r = await getDashboard(execDefault, scope)
    return toGql(r)
  },

  async search(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const scope = await resolveScope(execDefault, ctx.user.id, ctx.activeRole)
    const r = await searchGlobal(execDefault, scope, String(args.q))
    return toGql(r)
  },

  async notifikasi(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const { page, perPage } = pageArgs(args)
    const sql = getSql()
    const sudahDibaca = args.sudahDibaca ?? null
    const whereRead = sudahDibaca === null ? sql`` : sql`AND sudah_dibaca = ${sudahDibaca}`
    const [countRow] = (await sql`
      SELECT count(*)::int AS total FROM notifikasi
      WHERE user_id = ${ctx.user.id} ${whereRead}`) as Array<{ total: number }>
    const rows = (await sql`
      SELECT id, judul, isi, tipe, referensi_modul, referensi_id, sudah_dibaca, dibaca_at, created_at
      FROM notifikasi
      WHERE user_id = ${ctx.user.id} ${whereRead}
      ORDER BY created_at DESC
      LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`) as Array<Record<string, unknown>>
    return paged({ items: rows, total: countRow?.total ?? 0 }, page, perPage)
  },

  async notifikasiUnreadCount(_args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const sql = getSql()
    const [row] = (await sql`
      SELECT count(*)::int AS unread_count FROM notifikasi
      WHERE user_id = ${ctx.user.id} AND sudah_dibaca = FALSE`) as Array<{ unread_count: number }>
    return row?.unread_count ?? 0
  },

  async tandaiNotifikasiDibaca(args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    if (!UUID_RE.test(String(args.id))) throw notFound('Notifikasi')
    const sql = getSql()
    const rows = (await sql`
      UPDATE notifikasi SET sudah_dibaca = TRUE, dibaca_at = now(), updated_at = now()
      WHERE id = ${String(args.id)} AND user_id = ${ctx.user.id}
      RETURNING id, judul, isi, tipe, referensi_modul, referensi_id, sudah_dibaca, dibaca_at, created_at`) as Array<
      Record<string, unknown>
    >
    if (!rows[0]) throw notFound('Notifikasi')
    return toGql(rows[0])
  },

  async tandaiSemuaNotifikasiDibaca(_args: Args, ctx: GqlContext) {
    requireRole(ctx, ALL)
    const sql = getSql()
    const rows = (await sql`
      UPDATE notifikasi SET sudah_dibaca = TRUE, dibaca_at = now(), updated_at = now()
      WHERE user_id = ${ctx.user.id} AND sudah_dibaca = FALSE
      RETURNING id`) as Array<{ id: string }>
    return { updated: rows.length }
  },
}
