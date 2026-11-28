// SuperPNJ — apps/backend/src/graphql/schema.ts — skema GraphQL v2 (SDL).
// Dipakai `buildSchema` (graphql-js murni, tanpa server GraphQL tambahan):
// satu-satunya dependensi baru adalah paket `graphql` itu sendiri.
// REST v1 TIDAK berubah — v2 hidup berdampingan di /api/v2/graphql.
// Cakupan: lihat dokumen API.md bagian GraphQL (ditulis setelah resolver
// lengkap). Versi spike ini hanya ping + me; ekspansi menyusul dari
// inventaris service (mapper Fase 3).

import { buildSchema, type GraphQLSchema } from 'graphql'

export const typeDefs = /* GraphQL */ `
  type Me {
    id: ID!
    nama: String!
    activeRole: String!
  }

  type Query {
    "Pemeriksaan hidup endpoint GraphQL (butuh auth, seperti route lain)."
    ping: String!
    "Identitas pemanggil dari sesi cookie / API key yang sama seperti REST."
    me: Me!
  }
`

export const schema: GraphQLSchema = buildSchema(typeDefs)
