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

/**
 * "13:00" -> "13.00". AKAR DEFECT walkthrough 28 Nov 2026 D5/D8/D10:
 * `hhmm.replace(':', '.')` hanya mengganti titik dua PERTAMA — bila backend
 * mengirim "HH:MM:SS" ("13:00:00", tipe TIME Postgres), hasilnya "13.00:00"
 * dan rentang jadi "13.00:00–15.00:00 WIB". Di sini jam dipotong ke HH:MM
 * dulu (split ':'), jadi "13:00" maupun "13:00:00" sama-sama "13.00".
 */
export function formatJam(hhmm: string): string {
  const [h, m] = hhmm.split(':')
  if (h === undefined || m === undefined || h === '' || m === '') return hhmm
  return `${h}.${m}`
}

/** "13:00"–"15:00" -> "13.00–15.00 WIB". */
export function formatRentangJam(mulai: string, selesai: string): string {
  return `${formatJam(mulai)}–${formatJam(selesai)} WIB`
}

/**
 * "Gedung Utama" -> "Gedung Utama"; "Gedung Gedung Utama" tidak pernah
 * terjadi karena nilai gedung di DB sudah berawalan "Gedung " — pemanggil
 * lama menempel prefiks itu lagi ("Gedung ${gedung}"). Fungsi ini menelan
 * prefiks ganda: strip "Gedung " bila sudah ada, lalu pasang sekali.
 * null/kosong -> ''.
 */
export function formatGedung(gedung: string | null | undefined): string {
  if (!gedung) return ''
  const nama = gedung.trim().replace(/^gedung\s+/i, '')
  return nama ? `Gedung ${nama}` : ''
}

/** Jam sekarang "HH:MM" di Asia/Jakarta (WIB). */
export function jamWibSekarang(sekarang: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(sekarang)
}

/** Tanggal "YYYY-MM-DD" di Asia/Jakarta (WIB) untuk suatu waktu. */
export function tanggalWib(sekarang: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(sekarang)
}

/**
 * Slot sudah lewat bila tanggalnya sebelum hari ini (WIB), atau hari ini dan
 * jam selesainya sudah lewat dari jam sekarang (WIB). Slot kemarin/lusa tidak
 * pernah ditawarkan; slot hari ini yang jam selesainya == jam sekarang
 * dianggap lewat (tidak ada sisa waktu pakai).
 * (walkthrough 28 Nov 2026 defect #20/D3: slot 07.00–08.00 ditawarkan pukul
 * 19.05 lalu ditolak server "Tidak bisa meminjam slot yang sudah lewat".)
 * Dipindah ke sini dari Detail.tsx (wave 3) supaya Ajukan.tsx memakai
 * fungsi yang sama persis; Detail.tsx mengekspor ulang.
 */
export function isSlotLewat(tanggal: string, jamSelesai: string, sekarang: Date = new Date()): boolean {
  const hariIni = tanggalWib(sekarang)
  if (tanggal < hariIni) return true
  if (tanggal > hariIni) return false
  return jamSelesai <= jamWibSekarang(sekarang)
}

/** Tanggal lokal hari ini sebagai "YYYY-MM-DD" (zona Asia/Jakarta). */
export function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
}
