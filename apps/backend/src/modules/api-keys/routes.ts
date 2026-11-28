// SuperPNJ — Modul API Keys per-user — ROUTES ONLY.
// Kontrak: kelola kunci API sendiri — 3 endpoint.
//
// BATAS FILE INI (routes + validasi saja):
// - TIDAK ADA query SQL / Drizzle di sini — semua logika bisnis ada di
//   service.ts (termasuk penulisan audit_log dalam transaksi yang sama
//   dengan mutasi — aksi API_KEY_CREATED / API_KEY_REVOKED).
// - Endpoint manajemen ini HANYA lewat cookie session (.use(auth) +
//   guard onBeforeHandle di bawah yang menolak request Bearer — lihat
//   `request._apiKey`): pembuatan / pencabutan key adalah aksi akun yang
//   sensitif — key yang sudah ada TIDAK BISA membuat key baru (tidak ada
//   eskalasi lewat key).
//   Pemakaian key sebagai Bearer di endpoint LAIN ditangani derive
//   core/auth.ts + pra-cek app.ts (wiring koordinator, lihat laporan).
//
// SERVICE YANG DIASUMSIKAN (service.ts): mengekspor
//   export const apiKeysService: ApiKeysService
// dengan interface persis seperti di bawah.
// Kontrak perilaku per method:
// - createApiKey: nama 1–100 karakter; >10 pembuatan/jam/user -> 429
//   RATE_LIMITED; >=5 key aktif -> 409 CONFLICT_DETECTED. Mengembalikan
//   metadata + key LENGKAP — key lengkap HANYA ADA di respons ini.
// - listApiKeys: HANYA milik user pemanggil, terbaru dulu; TIDAK PERNAH
//   memuat key / key_hash (bahkan di DTO service).
// - revokeApiKey: null bila baris tidak ada ATAU bukan milik pemanggil
//   (kecuali super_admin) — route mengubahnya menjadi 404. Sudah dicabut
//   -> kembalikan baris apa adanya (idempotent).

import { Elysia, t } from 'elysia'
import { auth, type Role } from '../../core/auth'
import { AppError, notFound } from '../../errors'
import { apiKeysService } from './service'
import { DataEnvelope, ErrorResponse, PagedEnvelope } from '../../lib/response-schemas'
import { takeWriteSlot } from '../../lib/write-throttle'
import { rateLimitedResponseBody } from '../../lib/error-responses'

// ---------------------------------------------------------------------------
// DTO + kontrak service
// ---------------------------------------------------------------------------

/** Metadata key — SATU-SATUNYA bentuk key yang boleh keluar selain create. */
export interface ApiKeyMetaDTO {
  id: string
  nama: string
  key_prefix: string
  expires_at: string | null
  last_used_at: string | null
  revoked_at: string | null
  created_at: string // ISO 8601 UTC
}

/** Respons create — meta + key LENGKAP (hanya sekali, hanya di sini). */
export interface ApiKeyCreatedDTO extends ApiKeyMetaDTO {
  key: string
}

/** Konteks auth minimal yang diteruskan ke service. */
export interface ServiceAuth {
  userId: string
  activeRole: Role
}

export interface ApiKeysService {
  createApiKey(
    auth: ServiceAuth,
    input: { nama: string; expiresAt?: string | null },
  ): Promise<ApiKeyCreatedDTO>
  listApiKeys(auth: ServiceAuth): Promise<ApiKeyMetaDTO[]>
  revokeApiKey(auth: ServiceAuth, id: string): Promise<ApiKeyMetaDTO | null>
}

// ---------------------------------------------------------------------------
// TypeBox — body / params + skema respons (lokal: TIDAK ADA di
// lib/response-schemas.ts — file itu di luar area modul ini).
// ---------------------------------------------------------------------------

const Uuid = t.String({ format: 'uuid' })
const IdParam = t.Object({ id: Uuid })
const NullableString = t.Union([t.String(), t.Null()])

const ApiKeyMeta = t.Object({
  id: t.String(),
  nama: t.String(),
  key_prefix: t.String(),
  expires_at: NullableString,
  last_used_at: NullableString,
  revoked_at: NullableString,
  created_at: t.String(),
})

const ApiKeyDibuat = t.Object({
  id: t.String(),
  nama: t.String(),
  key_prefix: t.String(),
  expires_at: NullableString,
  last_used_at: NullableString,
  revoked_at: NullableString,
  created_at: t.String(),
  key: t.String(),
})

const ApiKeyCreateBody = t.Object({
  nama: t.String({ minLength: 1, maxLength: 100 }),
  // Kedaluwarsa opsional (putaran 10, temuan security #3): ISO 8601.
  // Bila diisi harus tanggal masa depan, maks 1 tahun dari sekarang
  // (validasi di service — 400 bila tidak memenuhi). Bila kosong/null,
  // key TIDAK PERNAH kedaluwarsa — key lama tanpa expires_at tetap
  // berlaku (keputusan desain yang didokumentasikan, bukan bug).
  expires_at: t.Optional(t.Union([t.String(), t.Null()])),
})

// ---------------------------------------------------------------------------
// Routes — semua peran login boleh mengelola key-nya sendiri.
// ---------------------------------------------------------------------------

export const apiKeysRoutes = new Elysia({ name: 'api-keys-routes' })
  .use(auth)
  // Manajemen key HANYA lewat cookie session (Fase 2, putaran 1 — dulu
  // kontrak ini hanya tertulis di header, tidak ditegakkan: Bearer spnj_…
  // bisa membuat/mencabut key baru dan key turunan hidup setelah induk
  // dicabut). Derive core/auth.ts menandai request Bearer lewat
  // `request._apiKey` (hanya diset bila key VALID); guard ini menolaknya
  // dengan 401 sebelum handler mana pun jalan — berlaku untuk POST, GET,
  // dan DELETE (daftar juga cookie-only, demi konsistensi: key tidak boleh
  // mengintip key lain). Cookie valid + Bearer (valid/invalid) tetap lolos:
  // derive sudah mendahulukan cookie (item 13) sehingga _apiKey tidak diset.
  // Guard HARUS di dalam .guard() — .onBeforeHandle di level plugin BOCOR
  // ke route parent yang didaftarkan SETELAH .use(apiKeysModule) di app.ts
  // (surat/beasiswa/dokumen ikut 401 untuk Bearer — terbukti 28 Nov 2026);
  // di dalam guard, hook hanya berlaku untuk 3 route modul ini.
  .guard({ schema: 'merge' }, (app) =>
    app
      .onBeforeHandle(({ request, status }) => {
        if ((request as unknown as { _apiKey?: unknown })._apiKey) {
          const reqId = (request as unknown as { _reqId?: string })._reqId ?? 'req_unknown'
          return status(401, {
            error: {
              code: 'UNAUTHORIZED',
              message:
                'Manajemen kunci API hanya lewat sesi web (cookie) — kunci API tidak bisa membuat atau mencabut kunci lain',
            },
            request_id: reqId,
          })
        }
      })
      // POST /api/v1/api-keys — buat key baru (key lengkap hanya di respons ini)
      .post(
    '/api-keys',
    {
      detail: {
        tags: ['Kunci API'],
        summary: 'Buat kunci API baru (key lengkap hanya tampil sekali di sini)',
        description:
          'Body: { nama, expires_at? }. expires_at (ISO 8601 KETAT, opsional): tanggal kedaluwarsa key — harus ' +
          'masa depan dan maks 1 tahun dari sekarang; key yang kedaluwarsa ditolak 401 di verifikasi. ' +
          'Format: YYYY-MM-DD (diartikan akhir hari WIB 23:59:59) ATAU datetime lengkap dengan zona ' +
          '(mis. 2026-12-31T23:59:59Z); format lain (mis. tanpa zona, 2026/12/31) ditolak 400. ' +
          'Bila tidak diisi, key TIDAK PERNAH kedaluwarsa (key lama tanpa expires_at tetap berlaku).',
        security: [{ cookieAuth: [] }],
      },
      body: ApiKeyCreateBody,
      response: { 201: DataEnvelope(ApiKeyDibuat) },
    },
    async ({ user, activeRole, body, set }) => {
      try {
        const created = await apiKeysService.createApiKey(
          { userId: user.id, activeRole },
          { nama: body.nama, expiresAt: body.expires_at ?? null },
        )
        set.status = 201
        return { data: created }
      } catch (err) {
        // Rate-limit: beri tahu klien kapan boleh mencoba lagi.
        if (err instanceof AppError && err.status === 429) {
          set.headers['retry-after'] = '3600'
        }
        throw err
      }
    },
  )
  // GET /api/v1/api-keys — daftar key sendiri (metadata saja, tanpa key)
  .get(
    '/api-keys',
    {
      detail: {
        tags: ['Kunci API'],
        summary: 'Daftar kunci API saya (metadata saja — tanpa nilai key)',
        security: [{ cookieAuth: [] }],
      },
      response: { 200: PagedEnvelope(ApiKeyMeta) },
    },
    async ({ user, activeRole }) => {
      const items = await apiKeysService.listApiKeys({ userId: user.id, activeRole })
      return {
        data: items,
        meta: { page: 1, per_page: 100, total: items.length, total_pages: 1 },
      }
    },
  )
  // DELETE /api/v1/api-keys/:id — cabut key (langsung efektif)
  .delete(
    '/api-keys/:id',
    {
      detail: {
        tags: ['Kunci API'],
        summary: 'Cabut kunci API (langsung tidak bisa dipakai lagi)',
        security: [{ cookieAuth: [] }],
      },
      params: IdParam,
      response: { 429: ErrorResponse,  200: DataEnvelope(ApiKeyMeta) },
    },
    async ({ user, activeRole, params, set, request, status }) => {
      // Throttle tulis per-user (putaran 12, SEDANG-1): maks 100/menit/user — selebihnya 429.
      const throttle = takeWriteSlot(user.id, 'api-key-hapus')
      if (!throttle.allowed) {
        set.headers['retry-after'] = String(throttle.retryAfterSec)
        return status(429, rateLimitedResponseBody(request, 'Terlalu banyak penghapusan API key, coba lagi sebentar.'))
      }
      const revoked = await apiKeysService.revokeApiKey(
        { userId: user.id, activeRole },
        params.id,
      )
      if (!revoked) throw notFound('Kunci API')
      return { data: revoked }
    },
  )
  )
  .as('plugin')
