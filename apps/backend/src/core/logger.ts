// SuperPNJ — core/logger.ts — SATU-SATUNYA tempat menulis log.
// Format: JSON Lines ke stdout (satu baris = satu event). Wajib ada:
// request_id (juga tampil di halaman error sebagai "Kode: req_…").
// JANGAN PERNAH log: password/hash, token/Authorization, X-Api-Key,
// NIM/email massal, isi laporan sensitif, kode verifikasi/QR, isi file, .env.
// Level `debug` MATI di production. Rotasi via Docker (max-size 10m, max-file 3).

export type LogLevel = 'info' | 'warn' | 'error'

export interface LogFields {
  request_id?: string
  user_id?: string
  role_aktif?: string
  route?: string
  status?: number
  duration_ms?: number
  module?: string
  error_code?: string
  [key: string]: unknown
}

const SENSITIVE_KEYS = ['password', 'password_hash', 'token', 'authorization', 'x-api-key', 'cookie', 'set-cookie']

function scrub(meta: LogFields): LogFields {
  const out: LogFields = {}
  for (const [k, v] of Object.entries(meta)) {
    if (SENSITIVE_KEYS.includes(k.toLowerCase())) continue
    out[k] = v
  }
  return out
}

export function log(level: LogLevel, msg: string, meta: LogFields = {}) {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    msg,
    ...scrub(meta),
  })
  if (level === 'error') console.error(line)
  else console.log(line)
}

/** Ring buffer 50 error terakhir (observabilitas — tanpa Sentry). */
export const lastErrors: Array<{ ts: string; path: string; code: string; message: string }> = []

export function recordError(path: string, code: string, message: string) {
  lastErrors.push({ ts: new Date().toISOString(), path, code, message: message.slice(0, 200) })
  if (lastErrors.length > 50) lastErrors.shift()
}
