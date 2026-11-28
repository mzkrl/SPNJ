// Modul E — alias check-in TANPA event id: POST /api/v1/attendance/checkin.
// Frontend /attend (QR `?c=KODE` / ketik manual) memanggil endpoint ini bila
// event id belum diketahui; token menyelesaikan event di sisi server
// (panduan §2i butir 1b; qrPayload.ts checkinPath).
//
// Delegasi PENUH ke eventService.recordAttendance — SATU validasi token/kode
// + jendela presensi + registrasi (jangan duplikasi logika itu di sini):
// resolve event_id dari qr_token_event.token, lalu recordAttendance dengan
// mahasiswa dari sesi (self check-in). Peran: mahasiswa saja (panitia
// mencatat untuk peserta lewat E09 kanonik, yang butuh registrasi_id).
// - Kode tidak dikenal -> 404 NOT_FOUND (bukan 409: kode salah bukan bentrok).
// - Token kedaluwarsa / di luar jendela -> 422 (dari recordAttendance).
// - Sudah hadir -> 409 DUPLICATE. Tanpa login -> 401; peran lain -> 403.
// - GET ke path ini TIDAK ADA (hanya POST) — tidak pernah mutasi di GET (Q-T14).
import { Elysia, t } from 'elysia'
import { auth, type Role } from '../../core/auth'
import { sha256Hex } from '../../core/crypto'
import { getSql } from '../../core/db'
import { AppError, notFound } from '../../errors'
import * as eventService from './service'
import { normalizeCode } from './internal/codes'
import type { Actor, PresensiOut } from './service'
import {
  DataEnvelope,
  ErrorResponse,
  Presensi,
} from '../../lib/response-schemas'
import { rateLimitedResponseBody } from '../../lib/error-responses'
import { RATE_WINDOW_MAX_ENTRIES, createRateWindow } from '../../lib/rate-window'

/** Kode manual 6 karakter, tanpa huruf ambigu 0/O/1/I/L (panduan §2i butir 7). */
const KODE_MANUAL_RE = /^[A-HJ-KM-NP-Z2-9]{6}$/

// --- Rate limit lokal (cermin E09: 30/menit per pengguna, OpenAPI §5.4) ---
// Implementasi di lib/rate-window.ts (putaran 5: dulu diduplikasi verbatim
// di sini + modules/event/routes.ts). Store ini milik modul ini sendiri.
const { takeFromWindow, rateWindowEntryCount } = createRateWindow()

/** Diekspor hanya untuk test (cap entri — lihat RATE_WINDOW_MAX_ENTRIES). */
export { RATE_WINDOW_MAX_ENTRIES, rateWindowEntryCount, takeFromWindow }

function clientIp(request: Request): string {
  const cf = request.headers.get('cf-connecting-ip')
  if (cf) return cf.trim()
  const real = request.headers.get('x-real-ip')
  if (real) return real.trim()
  const fwd = request.headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0]?.trim() || 'unknown'
  return 'unknown'
}

function requestIdOf(request: Request): string {
  return (request as unknown as { _reqId?: string })._reqId ?? 'req_unknown'
}

/** Bentuk presensi snake_case — SAMA dengan toSnakePresensi di routes.ts (E09). */
function toSnakePresensi(p: PresensiOut) {
  return {
    id: p.id,
    registrasi_id: p.registrasiId,
    event_id: p.eventId,
    mahasiswa_id: p.mahasiswaId,
    metode: p.metode,
    waktu_scan: p.waktuScan,
  }
}

export const attendanceCheckinRoutes = new Elysia({ name: 'attendance-checkin' })
  .use(auth)
  .post(
    '/api/v1/attendance/checkin',
    {
      // Guard peran via macro `role` (core/auth.ts) — SAMA seperti E09:
      // beforeHandle-nya ditandai __rbacGuard sehingga auditRoutes
      // default-deny mengenalinya (guard onBeforeHandle sendiri TIDAK
      // dikenali auditor). Bukan mahasiswa -> 403 FORBIDDEN.
      role: ['mahasiswa'],
      body: t.Object({
        token_qr: t.Optional(t.String({ minLength: 1, maxLength: 6 })),
        kode_manual: t.Optional(t.String({ minLength: 1, maxLength: 6 })),
      }),
      response: { 200: DataEnvelope(Presensi), 429: ErrorResponse },
      beforeHandle({ user, request, set, status }) {
        const u = user as { id?: string } | undefined
        const check = takeFromWindow(`checkin:${u?.id ?? clientIp(request)}`, 30, 60_000)
        if (!check.allowed) {
          set.headers['retry-after'] = String(check.retryAfterSec)
          return status(429, rateLimitedResponseBody(request, 'Terlalu banyak check-in, coba lagi sebentar.'))
        }
      },
      detail: { summary: 'Check-in QR / kode manual (tanpa event id)', tags: ['Event'] },
    },
    async ({ user, activeRole, body }) => {
          const tokenQr = body.token_qr?.trim() || undefined
          // Format kode manual dicek pada input ASLI (sebelum uppercase):
          // 'abcdef' (huruf kecil) adalah format salah -> 400 (cermin E09).
          const kodeManualRaw = !tokenQr ? body.kode_manual?.trim() || undefined : undefined
          const kodeManual = kodeManualRaw?.toUpperCase()
          if (!tokenQr && !kodeManual) {
            throw new AppError(400, 'VALIDATION_ERROR', 'Isi token_qr atau kode_manual')
          }
          if (kodeManualRaw && !KODE_MANUAL_RE.test(kodeManualRaw)) {
            throw new AppError(
              400,
              'VALIDATION_ERROR',
              'kode_manual harus 6 karakter alfanumerik tanpa 0/O/1/I/L',
            )
          }
          const code = (tokenQr ?? kodeManual) as string
          const sql = getSql()
          // Token menyelesaikan event (token UNIQUE di qr_token_event).
          // Putaran 12 (RENDAH-1): lookup memakai HASH (token_hash, migrasi
          // 018) — sama seperti recordAttendance; fallback plaintext hanya
          // untuk baris yang token_hash-nya NULL (DB belum di-backfill).
          // normalizeCode: kode di-uppercase dulu (recordAttendance juga
          // begitu) supaya hash-nya cocok dengan yang disimpan saat create.
          const tokenRows = (await sql`
            SELECT event_id FROM qr_token_event
            WHERE token_hash = ${sha256Hex(normalizeCode(code))}
               OR (token_hash IS NULL AND token = ${normalizeCode(code)})`) as unknown as Array<{
            event_id: string
          }>
          if (!tokenRows[0]) throw notFound('Kode presensi')
          const mahasiswaId = await eventService.resolveMahasiswaId(sql, (user as { id: string }).id)
          if (!mahasiswaId) throw notFound('Data mahasiswa')
          const actor: Actor = {
            userId: (user as { id: string }).id,
            nama: (user as { nama?: string | null }).nama ?? null,
            roles: [activeRole as Role],
            roleAktif: activeRole as Role,
          }
          const result = await eventService.recordAttendance({
            eventId: tokenRows[0].event_id,
            code,
            mahasiswaId,
            dicatatOleh: actor,
            metode: tokenQr ? 'qr_scan' : 'kode_manual_demo',
          })
          return { data: toSnakePresensi(result) }
        },
      )
  .as('plugin')
