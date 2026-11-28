# Modul C — Pengaduan (frontend)

Layar P0 design-system §6.4 (C-01–C-04) mengikuti alur C01–C07
(`alur-pemakaian.md` §4) dan endpoint C101–C105 (`openapi-integrasi.md`).
**C106 analitik (C-07) P2 — dipotong pertama, TIDAK dibuat** (panduan §3.5).

## Rute

| Rute | Layar | Alur |
|---|---|---|
| `/pengaduan` | Daftar — judul ikut peran aktif (`ListPage`) | C-02 Laporan Saya · C-03 Antrean · C-06 Terkait Fasilitas |
| `/pengaduan/baru` | Form buat laporan (`ComplaintForm`) | C-01 (prefill `?lokasi=&fasilitas_id=` dari B-03) |
| `/pengaduan/:id` | Detail + timeline + triase (`ComplaintDetail`) | C-02 tracking · C-03/C-04 verifikasi & tugaskan · C-05 selesai · C-06 update |

## Wiring (koordinator — `App.tsx` DI LUAR area Modul C)

```tsx
const ComplaintRoutes = lazy(() => import('@/routes/complaint/routes'))
// di dalam <Routes>:
<Route path="/pengaduan/*" element={<ComplaintRoutes />} />
```

## File

- `types.ts` — enum + tipe + label + mesin transisi `NEXT_STATUS`.
- `api.ts` — C101–C105 + `uploadPhoto()` (proxy backend).
- `photo.ts` — validasi foto klien: JPEG/PNG/WebP, maks 2 MB, **magic bytes**.
- `StatusBadge.tsx`, `ErrorBox.tsx` — lencana status; kotak error (selalu
  menampilkan pesan + "Kode laporan" dari `ApiError`).
- `ComplaintForm.tsx`, `ComplaintList.tsx`, `ComplaintDetail.tsx` — layar.
- `ListPage.tsx`, `CreatePage.tsx`, `DetailPage.tsx`, `routes.tsx` — halaman + wiring.
- `photo.test.ts`, `types.test.ts` — test unit (`bun test src/routes/complaint/`).

## Kontrak yang dipakai

- C101 `GET /api/v1/laporan?kategori=&status=&sort=-created_at` — filter
  `lokasi` dilakukan di klien (spec live `GET /api/v1/laporan/` memang punya
  query param `lokasi`). Daftar dipaginasikan `{ data, meta }` atau array telanjang.
- C102 `POST /api/v1/laporan` `{ kategori, lokasi, fasilitas_id?, deskripsi, foto_url? }` → status awal `diajukan`.
- C103 `GET /api/v1/laporan/{id}` → `{ data: LaporanDetail }` (`riwayat[]`).
- C104 `PATCH /api/v1/laporan/{id}/status` `{ status, pesan*, petugas_id?, eta?, alasan_penolakan? }` —
  `pesan` wajib (satu `laporan_update` per perubahan status, P0-05);
  `ditolak` wajib `alasan_penolakan`; `ditindaklanjuti` wajib `petugas_id`.
- C105 `POST /api/v1/laporan/{id}/updates` `{ pesan, eta?, lampiran_url? }`.
- Upload foto: `POST /api/v1/uploads` multipart (field `file`, via
  `api.upload` di `src/api/client.ts` — tanpa header JSON, tanpa fetch
  mentah) → `{ data: { url | file_url | key } }`. **Tidak pernah langsung ke MinIO.**

## Asumsi & penyimpangan (butuh keputusan backend/koordinator)

1. **Backend Modul C LIVE** — C101–C105 sudah diimplementasikan di `/api/v1/laporan` (6 path di spec live). Layar sudah bisa diuji end-to-end.
2. **Endpoint upload generik belum ada** di OpenAPI maupun backend — path
   `/api/v1/uploads` + bentuk jawaban adalah ASUMSI dari pola panduan §2h.
   Bila backend memakai path/bentuk lain, ubah `uploadPhoto()` di `api.ts`.
   Fallback sudah sesuai P0-10: bila upload 404/501, laporan tetap dibuat
   tanpa foto + pemberitahuan ke pengguna.
3. **Enum `LAPORAN_STATUS` di `@superpnj/shared` BASI** (`baru/diproses/...`,
   tidak cocok DB/OpenAPI/panduan) — Modul C mendefinisikan enum sendiri di
   `types.ts`. Perbaiki shared (di luar area ini) lalu hapus duplikasi.
4. **C105 tanpa skema request di OpenAPI** — body `{ pesan, eta?, lampiran_url? }`
   adalah asumsi dari field `LaporanUpdate` + deskripsi katalog.
5. **Direktori petugas untuk assign (C-04) — TERSELESAIKAN putaran 2
   walkthrough 28 Nov 2026 (#3):** backend menambah
   `GET /api/v1/laporan/petugas` (admin_jurusan + super_admin saja) dan
   form assign kini memakai Select berisi UUID staf — input nama bebas
   sebelumnya tidak pernah lolos validasi UUID C104.
6. **Foto sesudah (C-05):** skema C104 OpenAPI tidak punya field lampiran —
   foto diunggah lalu dilampirkan lewat C105 kedua setelah status berubah.
   Bila server menolak C105 pada laporan terminal, foto tidak terlampir
   (status `selesai` tetap sah). Idealnya backend menambah `foto_sesudah_url`
   ke C104.
7. **"Konfirmasi selesai" pelapor (C-02 langkah 3) TIDAK dibuat** — tidak ada
   endpointnya di OpenAPI.
8. **Peringatan duplikat (C-01 catatan) TIDAK dibuat** — P2, dicatat QA.
9. **Nama penulis/petugas di timeline:** skema `LaporanUpdate` hanya punya
   `penulis_id` — UI menampilkan nama bila backend menyertakan
   `penulis_nama`/`petugas_nama`/`pelapor_nama` (opsional), kalau tidak tampil
   ID singkat (`…abcd1234`).
10. **`Idempotency-Key` (P-API-07) belum terkirim** — wrapper `api.post`
    (`src/api/client.ts`, di luar area) tidak menerima header tambahan.
    Koordinator bisa menambah parameter header ke wrapper tanpa mengubah
    layar ini.
11. **Drift antar-pekerja saat penulisan:** `src/lib/auth.tsx` dan
    `src/api/client.ts` ditulis ulang pekerja Core ketika Modul C sedang
    dibangun (peran aktif kini `me.role_aktif` + helper `hasRole()`;
    wrapper kini punya `api.upload`/`api.getList`/`api.getData` dan
    normalisasi error RFC 9457). Modul C sudah disesuaikan (memakai
    `hasRole()`/`role_aktif` dan `api.upload`/`api.getList`); `tsc`
    untuk `routes/complaint/` bersih. Error `tsc` repo-wide yang tersisa
    ada di modul lain (academic/event/facility/organization memakai
    `activeRole` lama; `src/api/eden.ts`; `src/lib/auth.tsx` sendiri) —
    di luar area Modul C.
11. **Skill vs kode nyata:** skill frontend-development mengasumsikan MUI v7 +
    TanStack Query/Router — repo ini memakai **Tailwind v4 + react-router-dom
    v7 tanpa TanStack Query** (lihat `App.tsx`, `Health.tsx`, `package.json`).
    Mengikuti panduan + konvensi repo yang ada (pola `useEffect`/`useState`
    seperti `Health.tsx`, `Button` shadcn, Suspense/lazy di `App.tsx`).
12. **Triase super_admin + gate panitia (putaran 2 walkthrough 28 Nov 2026,
    #3 + #15):** form ubah status (C104) kini tampil untuk admin_jurusan +
    super_admin; form kabar terbaru (C105) untuk admin_jurusan +
    pengelola_fasilitas + super_admin (C105 backend kini mengizinkan
    super_admin). Helper peran di `types.ts` (`bolehMelihatDaftarLaporan` /
    `bolehMembuatLaporan` / `bolehMengubahStatusLaporan` /
    `bolehMenulisUpdateLaporan`) adalah satu sumber kebenaran UI — ubah
    hanya bersamaan dengan guard backend. Peran tanpa akses baca (panitia)
    tidak memanggil C101/C103 sama sekali: list + detail menampilkan pesan
    peran, bukan error merah mentah; tombol "Buat Laporan" hanya untuk
    mahasiswa.

## Komponen `components/ui/` yang KURANG (di luar area — hanya `button.tsx` yang ada)

Layar ini memakai `Button` dari `components/ui/` + HTML/Tailwind polos untuk
sisanya. Bila koordinator menambah via `bunx shadcn@latest add`, yang
dibutuhkan: `input`, `label`, `select`, `textarea`, `badge`, `card`,
`alert`, `skeleton`, `dialog` (sesuai daftar tertutup design-system §2.5).
