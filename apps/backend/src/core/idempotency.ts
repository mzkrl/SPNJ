// Idempotency-Key (P-API-07) — store IN-MEMORY untuk Sprint 0.
//
// Satu proses backend (demo + test in-process) sehingga Map proses-lokal
// sudah cukup untuk mengulang hasil request pertama bila klien mengirim
// Idempotency-Key yang sama (klik ganda / retry jaringan) — TANPA membuat
// baris kedua. Kunci mencakup (scope, user, resource, key) supaya kunci yang
// sama oleh user/resource berbeda tidak tertukar.
//
// BATASAN (dicatat, bukan disembunyikan): store ini HILANG saat proses
// restart dan tidak berlaku bila backend dijalankan multi-proses. Sprint 1:
// pindahkan ke tabel `idempotency_keys` (UNIQUE key + response JSON + TTL)
// agar bertahan restart. Sampai saat itu, efek terburuk dari restart adalah
// retry membuat baris kedua — yang untuk E06 tetap dicegah UNIQUE
// registrasi_event (409 DUPLICATE), bukan baris ganda.
//
// Dipakai: POST /api/v1/events/:id/registrasi (E06). E02/E12 TIDAK memakai
// store ini (E02 double-create masih membuat dua draft; E12 idempotent
// karena melewati yang sudah terbit) — lihat header routes.ts modul event.

export interface IdempotentResponse {
  status: number
  body: unknown
}

const TTL_MS = 24 * 3600_000 // 24 jam
const MAX_ENTRIES = 10_000

const store = new Map<string, { at: number; res: IdempotentResponse }>()

function keyFor(scope: string, userId: string, resourceId: string, key: string): string {
  return `${scope}:${userId}:${resourceId}:${key}`
}

/** Ambil respons tersimpan (null bila belum ada / sudah kedaluwarsa). */
export function idempotencyGet(
  scope: string,
  userId: string,
  resourceId: string,
  key: string,
): IdempotentResponse | null {
  const k = keyFor(scope, userId, resourceId, key)
  const hit = store.get(k)
  if (!hit) return null
  if (Date.now() - hit.at > TTL_MS) {
    store.delete(k)
    return null
  }
  return hit.res
}

/** Simpan respons request pertama (hanya respons sukses yang disimpan). */
export function idempotencyPut(
  scope: string,
  userId: string,
  resourceId: string,
  key: string,
  res: IdempotentResponse,
): void {
  if (store.size >= MAX_ENTRIES) {
    // Eviksi entri tertua (FIFO kasar — cukup untuk skala demo).
    const oldest = store.keys().next().value
    if (oldest !== undefined) store.delete(oldest)
  }
  store.set(keyFor(scope, userId, resourceId, key), { at: Date.now(), res })
}
