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
 * Tanggal + jam tanpa detik, zona Asia/Jakarta: "28 Nov 2026, 08.51 WIB".
 * `toLocaleString('id-ID')` menyertakan detik ("15/12/2026, 23.59.00") —
 * pakai ini untuk semua tampilan tanggal-waktu ke user (riwayat, deadline).
 * Kosong -> "—"; tak valid -> "Tanggal tidak valid".
 */
export function formatTanggalWaktu(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Tanggal tidak valid'
  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d) + ' WIB'
  )
}

/**
 * "13:00" / "13:00:00" (TIME Postgres) -> "13.00". Potong ke HH:MM dulu:
 * `replace(':', '.')` hanya mengganti titik dua pertama sehingga
 * "13:00:00" jadi "13.00:00" (akar defect walkthrough 28 Nov 2026 D5).
 * Nilai tak berbentuk jam dikembalikan apa adanya.
 */
export function formatJam(hhmm: string): string {
  const [h, m] = hhmm.split(':')
  if (h === undefined || m === undefined || h === '' || m === '') return hhmm
  return `${h}.${m}`
}

/**
 * Rentang jam KANONIK dengan spasi sebelum WIB: "13:00"–"15:00" ->
 * "13.00–15.00 WIB". Spasi HIDUP DI DALAM string hasil — call site
 * TIDAK BOLEH menempel " WIB" sendiri (`{x} WIB` di JSX rapuh: spasi
 * JSX hilang bila baris dirapikan ulang, itulah "13.00–15.00WIB" di
 * verifikasi ulang walkthrough 28 Nov 2026). Satu sumber: helper lokal
 * lain (facility/format, Dashboard, academic) harus mengembalikan
 * rentang TANPA " WIB" lalu memakai helper ini, atau mendelegasikan ke
 * helper ini — jangan ada dua perumus "…WIB" yang berbeda.
 */
export function formatRentangJam(mulai: string, selesai: string): string {
  return `${formatJam(mulai)}–${formatJam(selesai)} WIB`
}

/**
 * Jumlah orang KANONIK dengan spasi sebelum satuan: 1 -> "1 orang".
 * Alasan sama seperti formatRentangJam: `{n} orang` di JSX rapuh
 * ("1orang" di verifikasi ulang walkthrough 28 Nov 2026).
 */
export function formatJumlahOrang(n: number): string {
  return `${n} orang`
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
