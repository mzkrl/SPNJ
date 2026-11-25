// SuperPNJ — modules/event/internal/events.ts — bus domain event in-process
// Modul E (sementara, sampai Core menyediakan pendengar notifikasi).
//
// Aturan L4 (panduan §2j butir 6): modul bisnis HANYA MENERBITKAN event;
// tabel `notifikasi` ditulis HANYA oleh Core (pendengar event). Service Modul E
// TIDAK PERNAH INSERT langsung ke `notifikasi` — ia memanggil
// `emitDomainEvent(s)` dan Core (agen Core) berlangganan lewat
// `onDomainEvent()` lalu menulis `notifikasi` di sana.
// Selama pendengar Core belum ada, event tidak punya efek samping —
// promosi waiting list / pembatalan / penerbitan sertifikat TETAP terjadi
// (itu perubahan status di DB), hanya notifikasinya yang menunggu Core.
//
// Domain event yang diterbitkan Modul E:
// - EventPublished      — event draft -> publikasi (notifikasi "event baru").
// - EventCancelled      — event dibatalkan (notifikasi ke semua pendaftar).
// - WaitingListPromoted — kursi kosong -> waiting list teratas naik.
// - AttendanceRecorded  — presensi sah (audit trail ringan + pemicu sertifikat).
// - CertificateIssued   — sertifikat terbit (notifikasi ke peserta).

export type DomainEvent =
  | { type: 'EventPublished'; eventId: string; judul: string; penyelenggaraId: string }
  | { type: 'EventCancelled'; eventId: string; judul: string; registrantUserIds: string[] }
  | {
      type: 'WaitingListPromoted'
      eventId: string
      judul: string
      registrasiId: string
      mahasiswaId: string
      userId: string
    }
  | { type: 'AttendanceRecorded'; eventId: string; registrasiId: string; mahasiswaId: string; userId: string }
  | {
      type: 'CertificateIssued'
      eventId: string
      registrasiId: string
      mahasiswaId: string
      userId: string
      kodeVerifikasi: string
    }

type Handler = (e: DomainEvent) => void

const handlers = new Set<Handler>()

/** Daftarkan pendengar (dipanggil sekali oleh Core saat boot). Kembalikan unsubscribe. */
export function onDomainEvent(h: Handler): () => void {
  handlers.add(h)
  return () => {
    handlers.delete(h)
  }
}

/** Terbitkan satu event ke semua pendengar (sinkron, in-process; tanpa antrean — panduan §3.1 keputusan 3). */
export function emitDomainEvent(e: DomainEvent): void {
  for (const h of [...handlers]) {
    try {
      h(e)
    } catch {
      // Satu pendengar yang gagal tidak boleh menggagalkan mutasi pemanggil.
    }
  }
}

/** Terbitkan banyak event berurutan. */
export function emitDomainEvents(list: DomainEvent[]): void {
  for (const e of list) emitDomainEvent(e)
}
