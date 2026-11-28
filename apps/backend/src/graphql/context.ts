// SuperPNJ — apps/backend/src/graphql/context.ts — konteks resolver GraphQL.
// Identitas berasal dari derive `auth` yang SAMA seperti REST (core/auth.ts):
// cookie `__Host-sid` dulu, Bearer `spnj_…` bila tidak ada cookie valid.
// Kunci API TIDAK bisa ganti peran (activeRole = users.role_aktif saat ini)
// dan TIDAK berlaku untuk seed-reset — sama seperti REST.

import { AppError } from '../errors'
import type { Role } from '../core/auth/types'

export interface GqlContext {
  user: { id: string; nama: string }
  activeRole: Role
  requestId: string
  /** Header Idempotency-Key mentah (bila ada) — diteruskan ke service yang
   *  sudah menangani idempotensi sendiri (createPeminjaman, createReport,
   *  registerForEvent); handler TIDAK double-store untuk ketiganya. */
  idempotencyKey?: string | null
}

/** Guard peran di dalam resolver — melempar AppError FORBIDDEN (403). */
export function requireRole(ctx: GqlContext, roles: readonly Role[]): void {
  if (!roles.includes(ctx.activeRole)) {
    throw new AppError(403, 'FORBIDDEN', `peran ${ctx.activeRole} tidak berhak`)
  }
}
