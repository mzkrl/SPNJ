// SuperPNJ — routes/settings/ApiKeys.tsx — bagian "Kunci API" DI DALAM Profil.
// Ditampilkan lewat routes/Profile.tsx — BUKAN halaman/route terpisah.
// Kunci API = kata sandi khusus untuk program / automasi milik pengguna
// sendiri (mis. MCP, skrip) — BUKAN untuk dibagikan ke orang lain.
// - Key lengkap HANYA ditampilkan sekali, tepat setelah dibuat. Sesudah
//   halaman ditinggalkan, key itu tidak bisa dilihat lagi — harus dibuat
//   ulang bila hilang. Key TIDAK PERNAH disimpan di localStorage.
// - Daftar hanya menampilkan nama, awalan key (mis. spnj_abc1234), tanggal
//   dibuat, terakhir dipakai, dan status — tidak pernah nilai key.
// - Key memakai peran aktif pengguna SAAT INI dan semua aturan peran yang
//   sama seperti login web. Key tidak bisa dipakai untuk ganti peran.
// - Mencabut key langsung membuatnya tidak bisa dipakai lagi.

import { useEffect, useState } from 'react'
import { ApiError, api } from '@/api/client'
import ConfirmDialog from './ConfirmDialog'

interface ApiKeyMeta {
  id: string
  nama: string
  key_prefix: string
  expires_at: string | null
  last_used_at: string | null
  revoked_at: string | null
  created_at: string
}

interface ApiKeyCreated extends ApiKeyMeta {
  key: string
}

function formatTanggal(iso: string | null): string {
  if (!iso) return '—'
  const dt = new Date(iso)
  if (isNaN(dt.getTime())) return 'Tanggal tidak valid'
  return dt.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * Cabut satu kunci API lalu muat ulang daftar. Diekspor supaya alur
 * konfirmasi → DELETE → refresh bisa diuji tanpa DOM (bun test di repo ini
 * tanpa jsdom/testing-library). Mengembalikan pesan error, atau null bila
 * berhasil. `muatUlang` TIDAK dipanggil bila DELETE gagal.
 */
export async function cabutKunci(
  keyId: string,
  hapus: (path: string) => Promise<unknown>,
  muatUlang: () => Promise<void>,
): Promise<string | null> {
  try {
    await hapus(`/api/v1/api-keys/${keyId}`)
    await muatUlang()
    return null
  } catch (err) {
    return err instanceof ApiError ? err.message : 'Gagal mencabut kunci API'
  }
}

/**
 * Banner "Kunci baru dibuat" hanya boleh menampilkan secret kunci yang
 * MASIH AKTIF. AKAR DEFECT verifikasi ulang walkthrough 28 Nov 2026:
 * `cabut()` tidak pernah membersihkan `createdKey`, jadi setelah kunci
 * dicabut banner tetap menampilkan nilai penuh secret yang sudah mati —
 * dan guard turunan ini (bukan state mentah) yang dipakai render/salin,
 * supaya secret yang dicabut tidak bisa tampil lagi lewat jalur apa pun
 * (cabut dari tab/sesi lain, refresh daftar, kembalinya halaman dari
 * bfcache). Secret TIDAK PERNAH disimpan di localStorage/sessionStorage
 * (grep: file ini tidak memakainya) — yang bertahan adalah state
 * `createdKey` di memori selama komponen hidup.
 * Kunci yang belum ada di daftar (baru dibuat, daftar belum refresh)
 * tetap tampil — hanya yang tercatat `revoked_at` yang disembunyikan.
 */
export function bannerKunciMasihBerlaku(
  created: ApiKeyCreated | null,
  keys: ApiKeyMeta[],
): ApiKeyCreated | null {
  if (!created) return null
  const dicabut = keys.some((k) => k.id === created.id && k.revoked_at)
  return dicabut ? null : created
}

export default function ApiKeys() {
  const [keys, setKeys] = useState<ApiKeyMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [nama, setNama] = useState('')
  const [creating, setCreating] = useState(false)
  const [createdKey, setCreatedKey] = useState<ApiKeyCreated | null>(null)
  const [copied, setCopied] = useState(false)
  const [revokingId, setRevokingId] = useState<string | null>(null)
  // Kunci yang menunggu konfirmasi cabut di dialog in-app. window.confirm
  // DILARANG di file ini: dialog native auto-dismiss di browser headless,
  // sehingga cabut batal diam-diam tanpa error (defect walkthrough 28 Nov 2026).
  const [pendingKey, setPendingKey] = useState<ApiKeyMeta | null>(null)

  async function muat() {
    setError(null)
    try {
      const { items } = await api.getList<ApiKeyMeta>('/api/v1/api-keys')
      setKeys(items)
      // Secret kunci yang sudah dicabut keluar dari state — banner tidak
      // bisa menampilkannya lagi, apa pun jalur cabutnya (lihat
      // bannerKunciMasihBerlaku di atas).
      setCreatedKey((prev) => bannerKunciMasihBerlaku(prev, items))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat kunci API')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void muat()
  }, [])

  async function buat() {
    const namaBersih = nama.trim()
    if (!namaBersih) {
      setError('Isi dulu nama kunci, misalnya "Asisten AI di laptop".')
      return
    }
    setError(null)
    setCreating(true)
    try {
      const body = await api.post<{ data: ApiKeyCreated }>('/api/v1/api-keys', {
        nama: namaBersih,
      })
      setCreatedKey(body.data)
      setCopied(false)
      setNama('')
      await muat()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal membuat kunci API')
    } finally {
      setCreating(false)
    }
  }

  async function salin() {
    if (!kunciBaru) return
    try {
      await navigator.clipboard.writeText(kunciBaru.key)
      setCopied(true)
    } catch {
      setError('Gagal menyalin otomatis — salin manual dari kotak di atas.')
    }
  }

  // Orkestrasi cabut kunci: DELETE lalu muat ulang daftar. Dipisah dari
  // komponen supaya alurnya bisa diuji tanpa DOM (repo ini tanpa jsdom /
  // testing-library). Mengembalikan pesan error, atau null bila berhasil.
  // HANYA dipanggil dari dialog konfirmasi in-app — tombol "Cabut" sendiri
  // tidak pernah memanggil API langsung.
  async function cabut() {
    if (!pendingKey) return
    const key = pendingKey
    setError(null)
    setRevokingId(key.id)
    const gagal = await cabutKunci(key.id, (path) => api.del(path), muat)
    if (gagal) setError(gagal)
    else {
      // Secret kunci yang baru dicabut keluar dari state SEKARANG juga —
      // jangan tunggu refresh daftar selesai (lihat
      // bannerKunciMasihBerlaku).
      setCreatedKey((prev) => (prev?.id === key.id ? null : prev))
    }
    setRevokingId(null)
    setPendingKey(null)
    // Kembalikan fokus ke tombol yang membuka dialog.
    document.getElementById(`cabut-${key.id}`)?.focus()
  }

  function batalCabut() {
    if (!pendingKey) return
    const key = pendingKey
    setPendingKey(null)
    document.getElementById(`cabut-${key.id}`)?.focus()
  }

  const aktif = keys.filter((k) => !k.revoked_at)
  // Banner HANYA menampilkan secret kunci yang masih aktif — secret
  // kunci yang dicabut tidak pernah dirender (lihat
  // bannerKunciMasihBerlaku). `createdKey` mentah tidak dipakai di JSX.
  const kunciBaru = bannerKunciMasihBerlaku(createdKey, keys)

  return (
    <div className="max-w-2xl">
      <h2 className="text-2xl font-bold">Kunci API</h2>
      <p className="mt-2 text-slate-600">
        Kunci ini seperti kata sandi untuk program / automasi kamu sendiri — misalnya
        supaya asisten AI atau skrip bisa memakai SuperPNJ atas namamu. Kunci hanya
        bisa melakukan hal yang memang boleh dilakukan oleh peranmu saat ini, dan
        tidak bisa dipakai untuk ganti peran. Jangan bagikan kunci ke orang lain:
        siapa pun yang memegangnya bisa masuk sebagai kamu.
      </p>

      {error ? (
        <p role="alert" className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-red-700">
          {error}
        </p>
      ) : null}

      {kunciBaru ? (
        <section className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <h3 className="font-semibold">Kunci baru dibuat — salin sekarang</h3>
          <p className="mt-1 text-slate-700">
            Ini satu-satunya kesempatan melihat kunci ini. Setelah halaman ini
            ditutup atau dimuat ulang, kunci tidak bisa ditampilkan lagi. Simpan di
            tempat yang aman (mis. pengelola kata sandi), jangan di chat atau
            tangkapan layar yang dibagikan.
          </p>
          <p className="mt-3 break-all rounded-lg bg-white px-3 py-2 font-mono text-base">
            {kunciBaru.key}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => void salin()}
              className="rounded-lg bg-primary-700 px-4 py-2 font-medium text-white hover:bg-primary-800"
            >
              {copied ? 'Tersalin' : 'Salin kunci'}
            </button>
            <button
              type="button"
              onClick={() => setCreatedKey(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700 hover:bg-slate-100"
            >
              Saya sudah menyimpannya
            </button>
          </div>
        </section>
      ) : null}

      <section className="mt-6 rounded-xl border border-slate-200 p-4">
        <h3 className="font-semibold">Buat kunci baru</h3>
        <p className="mt-1 text-slate-600">
          Maksimal {5} kunci aktif. Beri nama yang jelas supaya kamu ingat program
          apa yang memakainya.
        </p>
        <div className="mt-3 flex gap-2">
          <label className="sr-only" htmlFor="nama-kunci">
            Nama kunci
          </label>
          <input
            id="nama-kunci"
            type="text"
            value={nama}
            maxLength={100}
            placeholder='Contoh: "Asisten AI di laptop"'
            onChange={(e) => setNama(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-base"
          />
          <button
            type="button"
            disabled={creating || aktif.length >= 5}
            onClick={() => void buat()}
            className="rounded-lg bg-primary-700 px-4 py-2 font-medium text-white hover:bg-primary-800 disabled:opacity-50"
          >
            {creating ? 'Membuat…' : 'Buat kunci'}
          </button>
        </div>
        {aktif.length >= 5 ? (
          <p className="mt-2 text-slate-600">
            Kamu sudah punya 5 kunci aktif. Cabut kunci yang tidak dipakai dulu untuk
            membuat yang baru.
          </p>
        ) : null}
      </section>

      <section className="mt-6">
        <h3 className="font-semibold">Kunci saya ({keys.length})</h3>
        {loading ? (
          <p className="mt-2 text-slate-600">Memuat…</p>
        ) : keys.length === 0 ? (
          <p className="mt-2 text-slate-600">
            Belum ada kunci API. Buat kunci pertama di atas bila kamu butuh automasi.
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {keys.map((k) => (
              <li key={k.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{k.nama}</p>
                    <p className="font-mono text-sm text-slate-600">{k.key_prefix}…</p>
                    <p className="mt-1 text-sm text-slate-600">
                      Dibuat {formatTanggal(k.created_at)}
                      {' · '}
                      Terakhir dipakai{' '}
                      {k.last_used_at ? formatTanggal(k.last_used_at) : 'belum pernah'}
                    </p>
                    <p className="mt-1 text-sm">
                      Status:{' '}
                      {k.revoked_at ? (
                        <span className="font-medium text-red-700">
                          Dicabut {formatTanggal(k.revoked_at)}
                        </span>
                      ) : (
                        <span className="font-medium text-green-700">Aktif</span>
                      )}
                    </p>
                  </div>
                  {!k.revoked_at ? (
                    <button
                      id={`cabut-${k.id}`}
                      type="button"
                      disabled={revokingId === k.id}
                      onClick={() => setPendingKey(k)}
                      className="shrink-0 rounded-lg border border-red-300 px-3 py-2 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                    >
                      {revokingId === k.id ? 'Mencabut…' : 'Cabut'}
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {pendingKey ? (
        <ConfirmDialog
          judul="Cabut kunci API?"
          deskripsi={`Cabut kunci "${pendingKey.nama}" (${pendingKey.key_prefix}…)? Program yang memakai kunci ini langsung tidak bisa masuk lagi.`}
          labelKonfirmasi="Ya, cabut"
          sibuk={revokingId === pendingKey.id}
          onKonfirmasi={() => void cabut()}
          onBatal={batalCabut}
        />
      ) : null}
    </div>
  )
}
