# Modul A — Akademik (frontend)

Layar di `src/routes/academic/` — tugas sempit: jadwal kuliah, detail kelas,
ubah jadwal dosen (K-02), kalender akademik. Alur A01–A08, endpoint A01–A11
(OpenAPI) + C07/C08 (Kalender Terpadu / cek bentrok).

## File

| File | Isi |
|---|---|
| `JadwalPage.tsx` | A-01 Jadwal Mingguan (A01 + A04 + A05): filter kelas/hari, navigasi minggu, lencana Berubah/Diliburkan, klik slot → detail (matkul, SKS, dosen, ruangan, pekan, status, alasan, hitungan tugas terkait) |
| `KelasDetailPage.tsx` | A11 Detail Kelas: wali kelas, jumlah mahasiswa, daftar pertemuan |
| `UbahJadwalPage.tsx` | A-07/A03 Ubah Jadwal (K-02): form + alasan wajib + pre-flight cek bentrok (C08) + 409 → pesan bentrok + `alternatives[]` + tombol "Pakai slot ini" |
| `KalenderPage.tsx` | Kalender Akademik (C07): minggu Senin–Sabtu, filter kelas, hari ini ditandai, item kuliah menaut ke detail slot |
| `api.ts` | Semua panggilan via SATU wrapper `@/api/client` (A01, A03, A04, A05, A11, C07, C08) |
| `types.ts` | Tipe dari OpenAPI §3 + `database-schema.sql` |
| `helpers.ts` | Fungsi murni tanggal/jam/error (diuji di `helpers.test.ts`) |
| `shared.tsx` | Potongan bersama: `StatusBadge`, `JenisBadge`, `ErrorBox` (error_code + request_id), `EmptyState`, `ListSkeleton` |
| `index.ts` | Barrel + tabel `ACADEMIC_ROUTES` untuk wiring |

## Wiring (dilakukan pemilik App.tsx — file ini TIDAK disentuh pekerja modul)

```tsx
// App.tsx — tambah lazy import + Route (pola HealthPage yang sudah ada)
const JadwalPage = lazy(() => import('@/routes/academic/JadwalPage'))
const UbahJadwalPage = lazy(() => import('@/routes/academic/UbahJadwalPage'))
const KelasDetailPage = lazy(() => import('@/routes/academic/KelasDetailPage'))
const KalenderPage = lazy(() => import('@/routes/academic/KalenderPage'))

<Route path="/academic/jadwal" element={<JadwalPage />} />
<Route path="/academic/jadwal/:id/ubah" element={<UbahJadwalPage />} />
<Route path="/academic/kelas/:kelasId" element={<KelasDetailPage />} />
<Route path="/academic/kalender" element={<KalenderPage />} />
```

## Perilaku yang diimplementasikan

- **K-02:** tombol "Ubah jadwal" hanya tampil untuk peran aktif `dosen` /
  `admin_jurusan`. Dosen tidak dipaksa memilih pengganti; form hanya meminta
  alasan (wajib — dicatat di `audit_log` server) dan menampilkan catatan bahwa
  tindak lanjut (kelas pengganti / sesi minggu depan lebih lama) menjadi
  tanggung jawab dosen. Server tetap penegak akhir (403 bila bukan kelas yang
  ia ampu → ditampilkan dengan `error_code` + `request_id`).
- **Bentrok:** sebelum simpan, layar memanggil `GET /calendar/conflicts`
  (C08) untuk slot baru. Bila `bentrok: true`, tampilkan penabrak +
  `alternatives[]` + "Pakai slot ini" (mengisi jam + hari dari tanggal
  alternatif). Bila server menjawab 409 `CONFLICT_DETECTED` saat PATCH, layar
  menampilkan pesan server + kode + `request_id`, lalu menjalankan ulang C08
  untuk mengambil `alternatives[]` terbaru.
- **Error:** setiap kegagalan menampilkan pesan server + `Kode error: …` +
  `Kode permintaan: req_…` (panduan §4.2). `VALIDATION_ERROR` memetakan
  `details[]` ke pesan di bawah field yang salah.
- **RBAC baca:** mahasiswa hanya melihat jadwal kelasnya (server memfilter);
  tombol ubah disembunyikan untuk peran lain (design-system: menu/aksi yang
  tidak boleh dibuka disembunyikan, bukan dinonaktifkan tanpa penjelasan).

## Penyimpangan / batasan (jujur, untuk koordinator)

1. **`class_sessions` TIDAK ADA.** Tidak ada entitas/endpoint/tabel
   `class_sessions` di OpenAPI, `database-schema.sql`, maupun alur A01–A08.
   "Daftar pertemuan" di `KelasDetailPage` = baris `jadwal_kuliah` mingguan
   kelas itu (A01 `?kelas_id=`). Bila backend menambah `class_sessions`,
   tambah tipenya di `types.ts` — bentuk layar tidak berubah.
2. **Tidak ada `GET /jadwal-kuliah/{id}`** di OpenAPI. `UbahJadwalPage`
   memuat jadwal dari `location.state` (saat dibuka dari Jadwal/KelasDetail)
   atau dari daftar A01 lalu dicari by id.
3. **Tidak ada endpoint daftar kelas** (A11 hanya detail by id) dan **tidak
   ada daftar ruangan** di scope ini (daftar fasilitas = Modul B). Filter
   kelas dan field ruangan memakai input teks ID. Form ubah jadwal tidak bisa
   "hanya menawarkan ruangan yang tersedia" (A-07 langkah 1) sampai Modul B
   menyediakan daftar fasilitas — tertulis sebagai catatan di form.
4. **Wrapper error membuang `details`/`alternatives`.** `src/api/client.ts`
   (`ApiError`) dan `packages/shared` (`ApiErrorBody`) hanya membawa
   status/code/requestId/message, padahal OpenAPI §1.4 menetapkan
   `details[]`/`alternatives[]` pada error. Layar ini membaca keduanya secara
   defensif (`helpers.readErrorExtras`) bila wrapper diperbaiki, dan untuk
   saat ini mengambil `alternatives[]` dari pre-flight C08 (200 OK — tidak
   melewati jalur error). Minta pekerja Core memperbaiki `ApiError` +
   `ApiErrorBody` agar 409 membawa `alternatives[]` langsung.
5. **Skill vs panduan:** skill `frontend-development` meminta TanStack Router,
   MUI v7, dan `useSuspenseQuery`. Panduan menang (per instruksi tugas) dan
   kode yang sudah ada memakai react-router-dom + shadcn `Button` + wrapper
   `fetch` + `useEffect` (pola `Health.tsx`); `@tanstack/react-query` bahkan
   tidak terinstal. Layar ini mengikuti pola kode yang ada.
6. **Komponen `ui/` yang kurang:** `components/ui/` hanya berisi
   `button.tsx`. Yang dipakai tapi belum ada: Card, Badge, Select, Input,
   Label, Dialog, Skeleton, Table, Tabs, Toast. Layar ini memakai `Button`
   dari `ui/` + HTML/Tailwind polos dengan pola yang sama di `shared.tsx`
   (bukan komponen baru per layar). Bila `bunx shadcn add …` dijalankan,
   ganti isi `shared.tsx` — layar tidak berubah.
7. **Backend Akademik masih stub** (`apps/backend/src/modules/academic/`
   hanya `/_stub`). Validasi di sini: `tsc --noEmit` + `bun test` + `vite
   build` saja; uji live A01/A03/C07/C08 belum bisa dilakukan sampai backend
   Modul A jalan.

## Validasi

```sh
cd sprint0/apps/frontend
./node_modules/.bin/tsc --noEmit
bun test src/routes/academic/helpers.test.ts
./node_modules/.bin/vite build   # atau: bun run build (tsc + vite)
```
