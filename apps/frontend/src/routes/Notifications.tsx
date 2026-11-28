// SuperPNJ — routes/Notifications.tsx — halaman daftar notifikasi (Core C09–C11).
// Dibuat 26 Nov 2026 (Sprint 1 — menutup gap route /notifikasi): sebelumnya
// route ini tidak ada di App.tsx, sehingga tautan "Lihat Semua Notifikasi"
// di Dashboard jatuh ke halaman 404 dan sub-test e2e 03-modules selalu skip.
// Endpoint: GET /api/v1/notifications (C09, filter sudah_dibaca + paginasi),
// GET /api/v1/notifications/unread-count (lencana), PATCH /:id/read (C10),
// POST /read-all (C11). Semua dibatasi server ke notifikasi milik user
// yang login (ownership user_id = user.id di handler).
//
// SUMBER KANONIK (walkthrough 28 Nov 2026 putaran 2, item 8): halaman ini,
// popover lonceng (AppShell.tsx) dan kartu + lencana Dashboard HARUS membaca
// dari endpoint/query yang SAMA di bawah — `fetchNotifikasiRingkasan` +
// `fetchUnreadCount`. Root cause perbedaan yang terlihat di walkthrough:
// popover TIDAK PERNAH fetch (teks statis, tanpa lencana/list), sementara
// Dashboard mengambil hitungan dari `meta.total` C09 saat mount saja dan
// diam-diam jadi 0 bila fetch gagal — jadi dashboard bisa menampilkan
// hitungan basi (mis. "2 Belum Dibaca") sementara /notifikasi sudah 0, lalu
// "hilang sendiri" begitu dashboard me-remount dan fetch ulang. Backend
// sendiri konsisten: C09 dan unread-count membaca tabel `notifikasi` yang
// sama dengan filter yang sama (user_id pemanggil + sudah_dibaca = FALSE);
// yang tidak sinkron adalah cara frontend mengambilnya.
import { useCallback, useEffect, useState } from 'react'
import { api, ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { ErrorBox } from '@/routes/complaint/ErrorBox'

export interface NotifikasiItem {
  id: string
  judul?: string | null
  isi?: string | null
  tipe?: string | null
  referensi_modul?: string | null
  referensi_id?: string | null
  sudah_dibaca?: boolean | null
  dibaca_at?: string | null
  created_at?: string | null
}

export type NotifikasiFilter = 'semua' | 'belum' | 'sudah'

/** Query C09 dari filter + halaman (fungsi murni — diuji di Notifications.test.ts). */
export function buildNotificationsQuery(filter: NotifikasiFilter, page: number, perPage = 20): string {
  const params = new URLSearchParams({ page: String(page), per_page: String(perPage) })
  if (filter === 'belum') params.set('sudah_dibaca', 'false')
  if (filter === 'sudah') params.set('sudah_dibaca', 'true')
  return `/api/v1/notifications?${params.toString()}`
}

/** Jumlah belum dibaca — SATU endpoint yang dipakai halaman ini, popover
 *  lonceng, dan Dashboard (jangan hitung dari `meta.total` C09 — lihat
 *  komentar sumber kanonik di atas). */
export async function fetchUnreadCount(): Promise<number> {
  const count = await api.getData<{ unread_count: number }>('/api/v1/notifications/unread-count')
  return count.unread_count ?? 0
}

export interface NotifikasiRingkasan {
  /** 5 terbaru (sudah + belum dibaca), terbaru dulu — isi popover lonceng. */
  items: NotifikasiItem[]
  /** Jumlah belum dibaca — dari endpoint yang sama dengan halaman ini. */
  unread: number
}

/**
 * Ringkasan untuk popover lonceng (AppShell.tsx): list + unread count dari
 * SUMBER YANG SAMA dengan halaman /notifikasi (C09 + unread-count, satu
 * Promise.all — bukan endpoint/query lain).
 */
export async function fetchNotifikasiRingkasan(): Promise<NotifikasiRingkasan> {
  const [list, unread] = await Promise.all([
    api.getList<NotifikasiItem>(buildNotificationsQuery('semua', 1, 5)),
    fetchUnreadCount(),
  ])
  return { items: list.items, unread }
}

/** Format waktu tampil (WIB) — fungsi murni. */
export function formatWaktuNotifikasi(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d)
}

export const TIPE_LABEL: Record<string, string> = {
  sistem: 'Sistem',
  tugas: 'Tugas',
  pengumuman: 'Pengumuman',
  jadwal: 'Jadwal',
  peminjaman: 'Peminjaman',
  // Enum notifikasi_tipe_enum (db/database-schema.sql + packages/shared):
  // 'laporan' | 'proker' | 'event' — sebelumnya tidak ada di map sehingga
  // badge tampil "Tidak diketahui" (walkthrough 28 Nov D8).
  laporan: 'Laporan',
  proker: 'Proker',
  event: 'Event',
}

const selectCls =
  'rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base focus:border-primary-700 focus:outline-2 focus:outline-primary-700'

export default function Notifications() {
  const [filter, setFilter] = useState<NotifikasiFilter>('semua')
  const [page, setPage] = useState(1)
  const [items, setItems] = useState<NotifikasiItem[]>([])
  const [totalPages, setTotalPages] = useState(1)
  const [unread, setUnread] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [actionError, setActionError] = useState<unknown>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [list, unread] = await Promise.all([
        api.getList<NotifikasiItem>(buildNotificationsQuery(filter, page)),
        fetchUnreadCount(),
      ])
      setItems(list.items)
      setTotalPages(list.meta?.total_pages ?? 1)
      setUnread(unread)
    } catch (err) {
      setError(err)
    } finally {
      setLoading(false)
    }
  }, [filter, page])

  useEffect(() => {
    void load()
  }, [load])

  const tandaiSatu = useCallback(
    async (id: string) => {
      setActionError(null)
      try {
        await api.patch(`/api/v1/notifications/${id}/read`, {})
        await load()
      } catch (err) {
        setActionError(err)
      }
    },
    [load],
  )

  const tandaiSemua = useCallback(async () => {
    setActionError(null)
    try {
      await api.post('/api/v1/notifications/read-all', {})
      await load()
    } catch (err) {
      setActionError(err)
    }
  }, [load])

  return (
    <main className="mx-auto max-w-4xl px-4 py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Notifikasi</h1>
          <p className="mt-1 text-base text-slate-600">
            {unread > 0 ? `${unread} belum dibaca — ` : ''}
            Pemberitahuan dari semua modul: jadwal, peminjaman, laporan, organisasi, dan event.
          </p>
        </div>
        <Button onClick={() => void tandaiSemua()} disabled={loading || unread === 0}>
          Tandai Semua Dibaca
        </Button>
      </div>

      <div className="mt-5 flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-label="Filter notifikasi">
        <label className="flex flex-col text-base font-medium">
          Status
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value as NotifikasiFilter)
              setPage(1)
            }}
            className={selectCls}
          >
            <option value="semua">Semua</option>
            <option value="belum">Belum dibaca</option>
            <option value="sudah">Sudah dibaca</option>
          </select>
        </label>
      </div>

      <ErrorBox error={actionError} className="mt-4" />

      {loading ? (
        <p className="mt-6 text-base text-slate-500" role="status">
          Memuat notifikasi…
        </p>
      ) : error ? (
        <ErrorBox error={error} className="mt-6" />
      ) : items.length === 0 ? (
        <p className="mt-6 rounded-xl border border-slate-200 bg-white p-6 text-center text-base text-slate-600">
          Tidak ada notifikasi{filter === 'belum' ? ' yang belum dibaca' : filter === 'sudah' ? ' yang sudah dibaca' : ''}.
        </p>
      ) : (
        <>
          <ul className="mt-6 space-y-3">
            {items.map((n) => (
              <li
                key={n.id}
                className={`rounded-xl border bg-white p-4 shadow-sm ${n.sudah_dibaca ? 'border-slate-200' : 'border-primary-700'}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="text-base font-semibold text-slate-900">{n.judul ?? 'Notifikasi'}</p>
                  <time className="text-sm text-slate-500">{formatWaktuNotifikasi(n.created_at)}</time>
                </div>
                {n.isi ? <p className="mt-1 text-base text-slate-600">{n.isi}</p> : null}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {n.tipe ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-sm text-slate-600">{TIPE_LABEL[n.tipe] ?? 'Tidak diketahui'}</span> : null}
                  {!n.sudah_dibaca ? (
                    <Button variant="outline" size="sm" onClick={() => void tandaiSatu(n.id)}>
                      Tandai Dibaca
                    </Button>
                  ) : (
                    <span className="text-sm text-slate-500">Sudah dibaca</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {totalPages > 1 ? (
            <div className="mt-5 flex items-center justify-between">
              <Button variant="outline" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                Sebelumnya
              </Button>
              <p className="text-base text-slate-600">
                Halaman {page} dari {totalPages}
              </p>
              <Button variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                Berikutnya
              </Button>
            </div>
          ) : null}
        </>
      )}
    </main>
  )
}
