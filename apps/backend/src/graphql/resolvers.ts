// SuperPNJ — apps/backend/src/graphql/resolvers.ts — rootValue untuk
// buildSchema: rootValue adalah SATU objek datar yang field-nya fungsi
// resolver (args, context, info) — pola standar graphql-js dengan SDL.
// (Bukan { Query: {...}, Mutation: {...} } — default field resolver
// graphql-js mencari field LANGSUNG di rootValue; objek bersarang membuat
// semua field null + "Cannot return null for non-nullable field".)
// Query dan Mutation berbagi satu namespace datar. Resolver MEMANGGIL
// service yang sudah ada (bukan logika bisnis baru) dan menegakkan peran
// yang sama dengan endpoint REST padanannya; tiap kelompok modul tinggal
// di file resolvers-*.ts-nya sendiri.

import type { GqlContext } from './context'
import { academicResolvers } from './resolvers-academic'
import { academiaResolvers } from './resolvers-academia'
import { complaintResolvers } from './resolvers-complaint'
import { coreResolvers } from './resolvers-core'
import { elearningResolvers } from './resolvers-elearning'
import { eventResolvers } from './resolvers-event'
import { facilityResolvers } from './resolvers-facility'
import { libraryResolvers } from './resolvers-library'
import { miscResolvers } from './resolvers-misc'
import { organizationResolvers } from './resolvers-organization'
import { repositoryResolvers } from './resolvers-repository'

export const rootValue = {
  ping: () => 'pong',
  me: (_args: unknown, ctx: GqlContext) => ({
    id: ctx.user.id,
    nama: ctx.user.nama,
    activeRole: ctx.activeRole,
  }),
  ...academicResolvers,
  ...facilityResolvers,
  ...complaintResolvers,
  ...organizationResolvers,
  ...eventResolvers,
  ...libraryResolvers,
  ...academiaResolvers,
  ...repositoryResolvers,
  ...elearningResolvers,
  ...miscResolvers,
  ...coreResolvers,
}
