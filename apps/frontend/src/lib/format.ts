// SuperPNJ — lib/format.ts — pemformat durasi (detik) yang manusiawi.
// Dipakai untuk angka detik user-visible (uptime /status, retry-after login):
// "259200 detik" tidak bermakna bagi non-dev, "3 hari" bermakna.

/** Format durasi dari detik ke "45 detik" / "1 menit" / "1 jam 30 menit" / "3 hari". */
export function formatDurasi(totalDetik: number): string {
  const detik = Math.max(0, Math.round(totalDetik))
  if (detik < 60) return `${detik} detik`
  const menit = Math.floor(detik / 60)
  if (menit < 60) return `${menit} menit`
  const jam = Math.floor(menit / 60)
  const sisaMenit = menit % 60
  if (jam < 24) return sisaMenit === 0 ? `${jam} jam` : `${jam} jam ${sisaMenit} menit`
  const hari = Math.floor(jam / 24)
  const sisaJam = jam % 24
  return sisaJam === 0 ? `${hari} hari` : `${hari} hari ${sisaJam} jam`
}

/**
 * Tampilkan request_id ke user sebagai "Kode laporan" TANPA prefiks mentah
 * `req_` (de-slop putaran 10 Fase 2). Nilai yang tidak berawalan `req_`
 * dikembalikan apa adanya; `req_unknown` tidak pernah sampai ke sini
 * (call site menyembunyikannya sebelum menampilkan).
 */
export function tampilKodeLaporan(requestId: string): string {
  return requestId.startsWith('req_') ? requestId.slice(4) : requestId
}
