// Modul B — format tanggal/jam Indonesia (design-system: "Selasa, 25 Nov 2026",
// jam "13.00–15.00 WIB"). Helper lokal khusus Modul B — lib/format.ts kini ada
// di repo, tapi fungsinya berbeda (bukan duplikat).

const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

/** "2026-11-26" -> "Kamis, 26 Nov 2026"; tanggal tak valid -> "Tanggal tidak valid". */
export function formatTanggal(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d) || m < 1 || m > 12 || d < 1) {
    return 'Tanggal tidak valid'
  }
  const dt = new Date(y, m - 1, d)
  // Tolak tanggal yang digeser JS (mis. 30 Feb -> 2 Mar) dan nilai NaN.
  if (isNaN(dt.getTime()) || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
    return 'Tanggal tidak valid'
  }
  return `${HARI[dt.getDay()]}, ${d} ${BULAN[m - 1]} ${y}`
}

/** "13:00" -> "13.00". */
export function formatJam(hhmm: string): string {
  return hhmm.replace(':', '.')
}

/** "13:00"–"15:00" -> "13.00–15.00 WIB". */
export function formatRentangJam(mulai: string, selesai: string): string {
  return `${formatJam(mulai)}–${formatJam(selesai)} WIB`
}

/** Tanggal lokal hari ini sebagai "YYYY-MM-DD" (zona Asia/Jakarta). */
export function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
}
