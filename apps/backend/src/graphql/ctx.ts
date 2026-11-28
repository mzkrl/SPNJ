// SuperPNJ — apps/backend/src/graphql/ctx.ts — pembangun konteks auth
// per modul dari GqlContext. Bentuk auth BERBEDA per modul (lihat
// inventaris Fase 3) — tiap pembangun mengikuti pemakaian routes.ts modul
// itu persis, supaya resolver tidak mengarang bentuk baru.

import type { GqlContext } from './context'

/** ServiceAuth { userId, activeRole } — facility, library, academia,
 *  repository, elearning, surat, beasiswa, dokumen, access-logs. */
export function svcAuth(ctx: GqlContext): { userId: string; activeRole: GqlContext['activeRole'] } {
  return { userId: ctx.user.id, activeRole: ctx.activeRole }
}

/** AcademicContext { userId, userName, activeRole } — academic. */
export function academicCtx(ctx: GqlContext): {
  userId: string
  userName: string
  activeRole: GqlContext['activeRole']
} {
  return { userId: ctx.user.id, userName: ctx.user.nama, activeRole: ctx.activeRole }
}

/** Actor Event { userId, nama, roles: [activeRole], roleAktif } — sama
 *  seperti toActor di event/routes.ts (roles = peran aktif saja). */
export function eventActor(ctx: GqlContext): {
  userId: string
  nama: string | null
  roles: GqlContext['activeRole'][]
  roleAktif: GqlContext['activeRole']
} {
  return { userId: ctx.user.id, nama: ctx.user.nama ?? null, roles: [ctx.activeRole], roleAktif: ctx.activeRole }
}

/** Actor Organization { id, nama, activeRole } — sama seperti toActor di
 *  organization/routes.ts. */
export function orgActor(ctx: GqlContext): {
  id: string
  nama: string
  activeRole: GqlContext['activeRole']
} {
  return { id: ctx.user.id, nama: ctx.user.nama, activeRole: ctx.activeRole }
}
