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

import { graphql, getOperationAST, parse, validate, specifiedRules } from 'graphql'
import type {
  DocumentNode,
  FragmentDefinitionNode,
  GraphQLError,
  OperationDefinitionNode,
  SelectionSetNode,
} from 'graphql'
import { AppError } from '../errors'
import { env } from '../env'
import { idempotencyGet, idempotencyPutBestEffort } from '../core/idempotency'
import { takeWriteSlot } from '../lib/write-throttle'
import { schema } from './schema'
import { rootValue } from './resolvers'
import type { GqlContext } from './context'

const MAX_QUERY_LENGTH = 10_000

/** Mutasi yang service-nya SUDAH menangani Idempotency-Key sendiri
 *  (klaim di dalam tx) — handler TIDAK boleh double-store untuk ketiganya;
 *  kunci diteruskan ke service lewat ctx.idempotencyKey. */
const SERVICE_IDEMPOTENT_FIELDS = new Set(['createPeminjaman', 'createReport', 'registerForEvent'])

/** Kumpulkan identitas field mutasi top-level dari sebuah operation,
 *  menembus FragmentSpread (`...F`) dan InlineFragment
 *  (`... on Mutation { ... }`). Identitas berbentuk `nama` bila tanpa
 *  alias, `alias:nama` bila ada alias — alias WAJIB masuk identitas:
 *  respons GraphQL memakai alias sebagai response name, jadi dokumen
 *  dengan field sama tapi alias berbeda menghasilkan respons berbeda
 *  (tanpa alias di resourceId, replay mengembalikan respons berkunci
 *  alias dokumen pertama — putaran 30 security, TERBUKTI live).
 *  Urutan dokumen dipertahankan dan tanpa dedup — dokumen yang sama
 *  persis (urutan + alias sama) tetap replay, himpunan field berbeda
 *  tidak pernah berbagi resourceId. Guard `visited` melindungi dari
 *  fragment siklik (validasi sudah menolaknya, tapi handler tidak
 *  boleh loop selamanya). */
/** Nama field polos dari identitas `alias:nama` atau `nama` (untuk
 *  pengecekan SERVICE_IDEMPOTENT_FIELDS — alias bukan nama field). */
function fieldNameOf(identity: string): string {
  const i = identity.indexOf(':')
  return i === -1 ? identity : identity.slice(i + 1)
}

function collectMutationFields(document: DocumentNode, operation: OperationDefinitionNode): string[] {
  const fragments = new Map<string, FragmentDefinitionNode>()
  for (const def of document.definitions) {
    if (def.kind === 'FragmentDefinition') fragments.set(def.name.value, def)
  }
  const fields: string[] = []
  const visited = new Set<string>()
  const walk = (selectionSet: SelectionSetNode): void => {
    for (const sel of selectionSet.selections) {
      if (sel.kind === 'Field') {
        fields.push(sel.alias ? `${sel.alias.value}:${sel.name.value}` : sel.name.value)
      } else if (sel.kind === 'InlineFragment') {
        walk(sel.selectionSet)
      } else if (sel.kind === 'FragmentSpread') {
        const name = sel.name.value
        if (visited.has(name)) continue
        visited.add(name)
        const frag = fragments.get(name)
        if (frag) walk(frag.selectionSet)
      }
    }
  }
  walk(operation.selectionSet)
  return fields
}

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

  // --- Mutasi: replay idempotensi + throttle tulis (sebelum eksekusi) ---
  const operation = getOperationAST(document, (operationName as string | undefined) ?? undefined)
  const isMutation = operation?.operation === 'mutation'
  // SEMUA identitas field mutasi top-level (nama + alias) — penentu
  // resourceId replay dan apakah idempotensi ditangani service atau
  // handler. Dulu hanya field pertama yang dibaca: dokumen fragment-first jatuh ke 'mutation:unknown'
  // (tabrakan antar-mutasi berbeda — putaran 29 security, TERBUKTI live),
  // dan dokumen multi-field dengan field service-handled di posisi pertama
  // mematikan replay handler-level untuk field lain (putaran 29 backend:
  // retry mengeksekusi ulang field kedua, mis. createEvent -> duplikat).
  const mutationFields = isMutation && operation ? collectMutationFields(document, operation) : []
  const idempotencyKey = ctx.idempotencyKey?.trim() ? ctx.idempotencyKey.trim() : null
  // resourceId HARUS memuat SEMUA identitas field mutasi (nama + alias):
  // semua mutasi handler-level berbagi satu endpoint + satu scope
  // 'graphql' — kunci yang sama tanpa operationName akan bertabrakan
  // antar-mutasi berbeda (Fase 4). Dokumen yang sama persis -> resourceId
  // sama -> replay; himpunan field/alias berbeda -> resourceId berbeda ->
  // dieksekusi sendiri.
  const resourceId = `mutation:${mutationFields.length > 0 ? mutationFields.join('+') : 'unknown'}`
  // Handler menyimpan replay bila dokumen mengandung field handler-level
  // APA PUN (bukan hanya field pertama): bila field pertama service-handled
  // dan field kedua handler-level, retry tanpa simpanan handler akan
  // mengeksekusi ulang field kedua. Dokumen yang SEMUA field-nya
  // service-handled tetap diserahkan ke service (tidak double-store).
  const handlerIdempotent =
    isMutation && idempotencyKey !== null && mutationFields.some((f) => !SERVICE_IDEMPOTENT_FIELDS.has(fieldNameOf(f)))

  if (handlerIdempotent && idempotencyKey) {
    const stored = await idempotencyGet('graphql', ctx.user.id, resourceId, idempotencyKey)
    if (stored) {
      const body = stored.body as Record<string, unknown>
      return { status: stored.status, json: { ...body, request_id: requestId } }
    }
  }

  if (isMutation) {
    const throttle = takeWriteSlot(ctx.user.id, 'graphql')
    if (!throttle.allowed) {
      return {
        status: 429,
        json: {
          errors: [{ message: 'Terlalu banyak mutasi, coba lagi sebentar.', extensions: { code: 'RATE_LIMITED', requestId } }],
          request_id: requestId,
        },
      }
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

  // Simpan replay handler-level HANYA untuk mutasi sukses yang idempotensi-
  // nya belum ditangani service (TTL 24 jam; best-effort — gagal PUT tidak
  // boleh mengubah respons sukses menjadi 500).
  if (handlerIdempotent && idempotencyKey && (!result.errors || result.errors.length === 0)) {
    await idempotencyPutBestEffort('graphql', ctx.user.id, resourceId, idempotencyKey, {
      status,
      body: json,
    })
  }

  return { status, json }
}
