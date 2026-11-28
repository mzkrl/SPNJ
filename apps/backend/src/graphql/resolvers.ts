// SuperPNJ — apps/backend/src/graphql/resolvers.ts — rootValue untuk
// buildSchema: rootValue adalah SATU objek datar yang field-nya fungsi
// resolver (args, context, info) — pola standar graphql-js dengan SDL.
// (Bukan { Query: {...}, Mutation: {...} } — default field resolver
// graphql-js mencari field LANGSUNG di rootValue; objek bersarang membuat
// semua field null + "Cannot return null for non-nullable field".)
// Resolver MEMANGGIL service yang sudah ada (bukan logika bisnis baru) dan
// menegakkan peran yang sama dengan endpoint REST padanannya.
// Versi spike: ping + me. Ekspansi per modul menyusul dari inventaris
// service (mapper Fase 3) — tiap field baru ditambah di sini + SDL-nya di
// schema.ts, dengan tes di graphql.test.ts.

import type { GqlContext } from './context'

export const rootValue = {
  ping: () => 'pong',
  me: (_args: unknown, ctx: GqlContext) => ({
    id: ctx.user.id,
    nama: ctx.user.nama,
    activeRole: ctx.activeRole,
  }),
}
