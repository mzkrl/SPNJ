// SuperPNJ — src/core/discord.ts — alert Discord webhook (OBS-03, DIPUTUSKAN).
// HANYA 2 alert (observabilitas §5.3) — supaya tidak ada alert fatigue di demo:
//   AL-1 error rate naik (M1 > 5% / > 10 error 5xx dalam 5 menit)
//   AL-2 health down (readiness gagal 3x berturut-turut — dikirim cron/VPS,
//       lewat `notifyHealthDown()` di sini)
// Plus: onError status >= 500 juga mengirim alert (§2k butir 7).
//
// Aturan keras:
// - Fire-and-forget: `AbortSignal.timeout(2000)` + `.catch(() => {})` —
//   webhook yang lambat/mati TIDAK BOLEH memperlambat atau menggagalkan request.
// - Deduplikasi: maks. 1 alert per path+errName (AL-1: per jenis) per 60 detik.
// - Tanpa data sensitif di isi alert: hanya route, kode error, nama error,
//   request_id terakhir, dan angka agregat. BUKAN pesan error mentah,
//   BUKAN nama user, BUKAN isi request.
// - Webhook URL HANYA dari env DISCORD_WEBHOOK_URL (placeholder di .env.example
//   — JANGAN tulis URL asli di repo/chat). Bila env kosong -> diam saja
//   (alert otomatis adalah P1; halaman status manual tetap jalan).

export const DISCORD_DEDUP_WINDOW_MS = 60_000
export const DISCORD_TIMEOUT_MS = 2000

export type DiscordAlertKind = 'server-error' | 'error-rate' | 'health-down'

export interface ServerErrorAlert {
  route: string
  method: string
  status: number
  errorName: string
  errorCode: string
  requestId: string
}

export interface ErrorRateAlert {
  errorRatePct: number
  errors5m: number
  requests5m: number
  topRoute?: string
  lastRequestId?: string
}

export interface HealthDownAlert {
  component: 'db' | 'minio' | 'disk' | 'backend'
  detail?: string
}

export interface DiscordSendResult {
  sent: boolean
  reason: 'sent' | 'no-webhook' | 'deduped' | 'not-5xx' | 'failed'
}

export interface DiscordNotifierOptions {
  /** URL webhook, atau fungsi yang membacanya (dibaca tiap pengiriman). */
  webhookUrl?: string | (() => string)
  /** Implementasi fetch — diisi mock di test; default fetch global (Bun). */
  fetchImpl?: typeof fetch
  /** Jam (ms) — diisi di test untuk menguji dedup; default Date.now(). */
  now?: () => number
  dedupWindowMs?: number
}

function readEnv(name: string): string {
  try {
    const bunEnv = (globalThis as unknown as { Bun?: { env?: Record<string, string | undefined> } }).Bun?.env
    if (bunEnv?.[name]) return bunEnv[name] as string
  } catch {
    // abaikan — lanjut ke process.env
  }
  return process.env[name] ?? ''
}

export function getDiscordWebhookUrl(): string {
  return readEnv('DISCORD_WEBHOOK_URL')
}

export class DiscordNotifier {
  private readonly lastSent = new Map<string, number>()
  private readonly dedupWindowMs: number

  constructor(private readonly opts: DiscordNotifierOptions = {}) {
    this.dedupWindowMs = opts.dedupWindowMs ?? DISCORD_DEDUP_WINDOW_MS
  }

  private webhookUrl(): string {
    const v = this.opts.webhookUrl
    if (typeof v === 'function') return v()
    if (typeof v === 'string') return v
    return getDiscordWebhookUrl()
  }

  private nowMs(): number {
    return this.opts.now ? this.opts.now() : Date.now()
  }

  /** Boleh kirim untuk kunci ini? (dedup 60 detik per kunci). */
  canSend(key: string, nowMs?: number): boolean {
    const now = nowMs ?? this.nowMs()
    const last = this.lastSent.get(key)
    return last === undefined || now - last >= this.dedupWindowMs
  }

  /**
   * Kirim satu pesan Discord. Fire-and-forget: promise TIDAK PERNAH reject
   * (semua kegagalan ditelan — pengamat tidak boleh merusak aplikasi).
   * Pemanggil TIDAK BOLEH `await` ini di jalur request.
   */
  async send(kind: DiscordAlertKind, key: string, content: string): Promise<DiscordSendResult> {
    const url = this.webhookUrl()
    if (!url) return { sent: false, reason: 'no-webhook' }
    const now = this.nowMs()
    if (!this.canSend(key, now)) return { sent: false, reason: 'deduped' }
    this.lastSent.set(key, now)
    try {
      const fetchImpl = this.opts.fetchImpl ?? fetch
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: content.slice(0, 2000) }),
        signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS),
      })
      if (!res.ok) return { sent: false, reason: 'failed' }
      return { sent: true, reason: 'sent' }
    } catch {
      return { sent: false, reason: 'failed' }
    }
  }

  /**
   * Alert error server — HANYA status >= 500 (§2k butir 7). Dipanggil dari
   * onError. Kunci dedup: path + nama error (1 alert per path+errName/60 dtk).
   */
  notifyServerError(alert: ServerErrorAlert): Promise<DiscordSendResult> {
    if (alert.status < 500) return Promise.resolve({ sent: false, reason: 'not-5xx' })
    const key = `server-error:${alert.method} ${alert.route}:${alert.errorName}`
    const content =
      `ALERT SuperPNJ — Error ${alert.status}\n` +
      `Route: ${alert.method} ${alert.route}\n` +
      `Error: ${alert.errorName} (${alert.errorCode})\n` +
      `Request ID: ${alert.requestId}`
    return this.send('server-error', key, content)
  }

  /** AL-1 — error rate naik (§5.3). Kunci dedup: satu per jenis alert. */
  notifyErrorRate(alert: ErrorRateAlert): Promise<DiscordSendResult> {
    const content =
      `ALERT SuperPNJ — Error rate naik: ${alert.errorRatePct}% ` +
      `(${alert.errors5m} error 5xx dari ${alert.requests5m} request, 5 menit terakhir).\n` +
      (alert.topRoute ? `Route terbanyak: ${alert.topRoute}.\n` : '') +
      (alert.lastRequestId ? `Request ID terakhir: ${alert.lastRequestId}.` : '')
    return this.send('error-rate', 'error-rate', content)
  }

  /** AL-2 — health down (§5.3). Dikirim cron readiness bila gagal 3x berturut-turut. */
  notifyHealthDown(alert: HealthDownAlert): Promise<DiscordSendResult> {
    const content =
      `ALERT SuperPNJ — Health down: komponen ${alert.component} gagal.` +
      (alert.detail ? `\nDetail: ${alert.detail}` : '')
    return this.send('health-down', `health-down:${alert.component}`, content)
  }

  /** Hanya untuk test: kosongkan catatan dedup. */
  resetDedup(): void {
    this.lastSent.clear()
  }
}

/** Singleton proses — webhook URL dibaca dari env tiap pengiriman. */
export const discord = new DiscordNotifier()

export const notifyServerError = (a: ServerErrorAlert): Promise<DiscordSendResult> =>
  discord.notifyServerError(a)
export const notifyErrorRate = (a: ErrorRateAlert): Promise<DiscordSendResult> =>
  discord.notifyErrorRate(a)
export const notifyHealthDown = (a: HealthDownAlert): Promise<DiscordSendResult> =>
  discord.notifyHealthDown(a)
