// SuperPNJ — apps/backend/src/graphql/handler.ts — eksekusi satu request
// GraphQL (POST /api/v2/graphql) di atas graphql-js murni.
// Auth transport (401 tanpa kredensial / sesi tidak valid) SUDAH ditangani
// sebelum handler ini: pra-cek onRequest app.ts + derive `auth` — bentuknya
// envelope REST, SAMA seperti route REST lain. Yang ditangani di sini:
// - body bukan objek / `query` bukan string -> 400 bentuk GraphQL
// - query terlalu panjang (>10.000 karakter) -> 400 (penahan banjir murah)
// - error parse/validasi dokumen -> 400 bentuk GraphQL
// - error field (AppError dari resolver) -> errors[] dengan
//   extensions.code dari daftar tertutup yang sama seperti REST; bila SELURUH
//   operasi gagal (data null) dan semua error punya satu status AppError,
//   status HTTP itu dipakai (mis. FORBIDDEN -> 403); bila ada data parsial,
//   HTTP 200 (perilaku GraphQL standar).
// Setiap respons membawa `request_id` top-level, sama seperti REST.

import { graphql, parse, validate, specifiedRules, type GraphQLError } from 'graphql'
import { AppError } from '../errors'
import { env } from '../env'
import { schema } from './schema'
import { rootValue } from './resolvers'
import type { GqlContext } from './context'

const MAX_QUERY_LENGTH = 10_000

export interface GqlRequestBody {
  query?: unknown
  variables?: unknown
  operationName?: unknown
}

export interface GqlHandlerInput {
  body: unknown
  ctx: GqlContext
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function formatError(err: GraphQLError, requestId: string): Record<string, unknown> {
  const original = (err as unknown as { originalError?: unknown }).originalError
  if (original instanceof AppError) {
    return {
      message: original.message,
      extensions: { code: original.code, requestId },
    }
  }
  // graphql-js inti TIDAK mengisi extensions.code (v17: extensions = {}).
  // Kode untuk error fase eksekusi yang bukan AppError selalu INTERNAL_ERROR;
  // pesan 5xx disembunyikan di production seperti REST (errors.ts).
  return {
    message: env.nodeEnv === 'production' ? 'Terjadi kesalahan di server' : err.message,
    extensions: { code: 'INTERNAL_ERROR', requestId },
  }
}

function httpStatusForErrors(
  errors: ReadonlyArray<GraphQLError>,
  data: unknown,
): number | null {
  if (data !== null && data !== undefined) return null // data parsial -> 200
  const statuses = errors.map((e) => {
    const original = (e as unknown as { originalError?: unknown }).originalError
    if (original instanceof AppError) return original.status
    return 200
  })
  if (statuses.length === 0) return null
  const first = statuses[0]
  // Satu status AppError yang sama untuk semua error -> pakai status itu.
  if (statuses.every((s) => s === first) && first !== 200) return first
  return null
}

export async function handleGraphQL({ body, ctx }: GqlHandlerInput): Promise<{
  status: number
  json: Record<string, unknown>
}> {
  const requestId = ctx.requestId
  const badRequest = (message: string): { status: number; json: Record<string, unknown> } => ({
    status: 400,
    json: {
      errors: [{ message, extensions: { code: 'VALIDATION_ERROR', requestId } }],
      request_id: requestId,
    },
  })

  if (!isRecord(body)) return badRequest('Body harus objek JSON { query, variables?, operationName? }')
  const { query, variables, operationName } = body as GqlRequestBody
  if (typeof query !== 'string' || query.trim() === '') {
    return badRequest('Field `query` wajib berupa string GraphQL')
  }
  if (query.length > MAX_QUERY_LENGTH) {
    return badRequest('Query terlalu panjang')
  }
  if (variables !== undefined && !isRecord(variables)) {
    return badRequest('Field `variables` harus berupa objek')
  }
  if (operationName !== undefined && typeof operationName !== 'string') {
    return badRequest('Field `operationName` harus berupa string')
  }

  let document
  try {
    document = parse(query)
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Query tidak bisa diparse'
    return {
      status: 400,
      json: {
        errors: [{ message, extensions: { code: 'GRAPHQL_PARSE_FAILED', requestId } }],
        request_id: requestId,
      },
    }
  }
  const validationErrors = validate(schema, document, specifiedRules)
  if (validationErrors.length > 0) {
    return {
      status: 400,
      json: {
        // Kode diisi manual — graphql-js inti tidak mengisi extensions.code.
        errors: validationErrors.map((e) => ({
          message: e.message,
          extensions: { code: 'GRAPHQL_VALIDATION_FAILED', requestId },
        })),
        request_id: requestId,
      },
    }
  }

  const result = await graphql({
    schema,
    source: query,
    rootValue,
    contextValue: ctx,
    variableValues: (variables as Record<string, unknown> | undefined) ?? undefined,
    operationName: (operationName as string | undefined) ?? undefined,
  })

  const json: Record<string, unknown> = { request_id: requestId }
  if (result.data !== undefined) json.data = result.data
  if (result.errors && result.errors.length > 0) {
    json.errors = result.errors.map((e) => formatError(e, requestId))
  }
  const status = result.errors
    ? (httpStatusForErrors(result.errors, result.data) ?? 200)
    : 200
  return { status, json }
}
