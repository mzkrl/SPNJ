// SuperPNJ — apps/backend/src/graphql/index.ts — plugin Elysia GraphQL v2.
// POST /api/v2/graphql (hanya POST — introspeksi lewat POST; GET tidak
// didaftarkan sehingga GET /api/v2/graphql -> 404, konsisten dengan route
// tak dikenal). Auth: `.use(auth)` — derive yang SAMA seperti REST
// (cookie `__Host-sid` dulu, Bearer `spnj_…` bila tidak ada cookie valid);
// tanpa kredensial, pra-cek onRequest app.ts sudah 401 sebelum derive.
// Error auth transport (401/403 dari derive) memakai envelope REST, sama
// seperti route REST lain; error di dalam eksekusi GraphQL memakai bentuk
// GraphQL { data, errors[] } + request_id top-level (lihat handler.ts).
// Dipasang PALING AKHIR di app.ts (setelah accessLogsModule) supaya derive
// auth plugin ini tidak bisa bocor ke route parent sesudahnya — aturan yang
// sama seperti authRoutes/notificationsPlugin/calendarViewPlugin.

import { Elysia } from 'elysia'
import { auth } from '../core/auth'
import { getRequestId } from '../core/request-id'
import { handleGraphQL } from './handler'

export const graphqlModule = new Elysia({ name: 'graphql' })
  .use(auth)
  .post(
    '/api/v2/graphql',
    // Disembunyikan dari OpenAPI: spec /openapi/json adalah kontrak REST v1
    // (133 path / 162 operasi — diverifikasi putaran 28); GraphQL v2 punya
    // dokumentasi sendiri (API.md §13) + introspeksi. Tanpa ini, plugin
    // OpenAPI ikut mendokumentasikan route ini dan spec jadi 134/163.
    // (Bentuk .post(path, opsi, handler) — sama seperti seed.ts:90.)
    { detail: { hide: true } },
    async ({ body, user, activeRole, request, set }) => {
      const requestId = getRequestId(request) ?? 'req_unknown'
      const { status, json } = await handleGraphQL({
        body,
        ctx: { user, activeRole, requestId, idempotencyKey: request.headers.get('idempotency-key') },
      })
      set.status = status
      return json
    },
  )
