# Modul B — Fasilitas (frontend)

Layar B01–B07 (alur-pemakaian.md) + endpoint B01–B12 (openapi-integrasi.md §2).
Panduan menang atas skill bila bertentangan.

## Route

| Path | Layar | Alur |
|---|---|---|
| `/fasilitas` | Katalog + filter (foto, kapasitas, status) | B-01 |
| `/fasilitas/:id` | Detail + availability per jam + maintenance + riwayat | B-01, B-06, B-07 |
| `/fasilitas/:id/ajukan` | Form ajukan peminjaman | B-02 |
| `/peminjaman` | Peminjaman Saya (daftar + filter status) | B-02/B-03/B-04 |
| `/peminjaman/:id` | Detail + riwayat status + batal / mulai pakai / kembalikan | B-03/B-04/B-06 |
| `/fasilitas/antrean` | Antrean Persetujuan pengelola | B-05 |

Pasang di `App.tsx` (di luar area ini): `import { facilityRoutes } from '@/routes/facility/facilityRoutes'`
lalu `{facilityRoutes}` di dalam `<Routes>`.

## Perilaku kunci

- **Availability (B03):** slot `Terisi` menampilkan label `penyebab` (kuliah/peminjaman/event/maintenance); slot `Kosong` bisa diketik → form B-02 terisi fasilitas + tanggal + jam.
- **Ajukan (B05):** kirim `Idempotency-Key: <uuid>` (satu kunci per pengajuan, `crypto.randomUUID()`). Bentrok → `409 CONFLICT_DETECTED`, baris TIDAK disimpan; `alternatives[]` dirender sebagai tombol pengisi ulang tanggal/jam.
- **Keputusan (B07):** sebelum Setujui, frontend cek ulang bentrok via `GET /api/v1/calendar/conflicts?exclude_peminjaman_id=` (C08) dan memperingatkan bila kini bentrok; server tetap otoritas akhir (cek ulang dalam transaksi). Tolak wajib `catatan_pengelola` — tombol Tolak nonaktif tanpa alasan.
- **Error:** semua tampilan error menunjukkan pesan server + `error_code` + `request_id` ("Kode: req_…").
- **Foto:** `foto_url` dipakai apa adanya; path relatif dinormalisasi ke origin API (streaming backend, panduan §2h). Tidak ada fetch langsung ke MinIO. Bila `foto_url` kosong → placeholder.
- **Scope daftar:** server yang membatasi (mahasiswa: miliknya; pengelola: fasilitasnya; admin: jurusannya) — frontend tidak mengirim `peminjam_id` eksplisit di "Peminjaman Saya".

## File

- `types.ts` — tipe mirror skema OpenAPI Fasilitas/Peminjaman/Availability.
- `api.ts` — helper fetch lokal (B01–B12 + C08) + `FacilityApiError` (code/request_id/details/alternatives).
- `format.ts` — tanggal/jam Indonesia + `todayIso()` (Asia/Jakarta).
- `ui.tsx` — ErrorAlert, StatusBadge, FacilityPhoto, SlotGrid, AccessDenied, PageShell.
- `Katalog.tsx`, `Detail.tsx`, `Ajukan.tsx`, `PeminjamanSaya.tsx`, `PeminjamanDetail.tsx`, `Antrean.tsx`, `facilityRoutes.tsx`.

## Penyimpangan / catatan

1. **TanStack Query tidak dipakai** — skill menganjurkan `useSuspenseQuery`, tapi paket `@tanstack/react-query` tidak ada di `package.json` dan pekerja dilarang `bun install`. Dipakai pola `useEffect` + state seperti `routes/Health.tsx` yang sudah ada.
2. **TanStack Router tidak dipakai** — skill menganjurkan, tapi `App.tsx` memakai `react-router-dom` v7; panduan menang, jadi route memakai react-router.
3. **Helper fetch lokal di `api.ts`** — `src/api/client.ts` (di luar area) tidak mendukung header kustom (`Idempotency-Key`) dan membuang `details`/`alternatives` dari error 409. Bila client.ts nanti diperluas, `api.ts` bisa diganti tanpa mengubah layar (signature fungsi sama).
4. **Komponen `components/ui/` yang kurang** (hanya `Button` yang ada): Card, Badge, Input, Label, Select, Dialog, Skeleton, Tabs. Dipakai HTML/Tailwind polos + Button. Perlu `bunx shadcn@latest add ...` (di luar area/izin pekerja).
5. **`lib/format.ts` sudah ada** di repo — helper format tetap ditaruh lokal di `format.ts` karena fungsinya berbeda (bukan duplikat, lihat komentar di `format.ts`).
6. **Peran B08/B09 bertentangan antar dokumen:** alur B-03 menugaskan "Mulai pakai"/"Kembalikan" ke peminjam; OpenAPI §2 menulis peran B08/B09 = Pengelola Fasilitas (dan B-07 mencatat pengelola boleh mencatat pengembalian atas nama peminjam). Tombol ditampilkan ke peminjam maupun pengelola; server yang memutuskan (403 ditampilkan).
7. **Backend Modul B LIVE** — endpoint B01–B12 sudah diimplementasikan (B05 POST peminjaman mengembalikan 201; 6 path `/api/v1/peminjaman/*` + 6 path `/api/v1/fasilitas/*` di spec live). Layar sudah bisa diuji end-to-end.
8. **B12 riwayat** di Detail memakai `GET /api/v1/fasilitas/{id}/riwayat`; bila gagal, layar detail tetap jalan (riwayat dikosongkan) — sesuai panduan, B12 boleh dipotong.
9. **Bentuk auth saat ini:** `useAuth().me` memakai skema OpenAPI snake_case — peran aktif dibaca dari `me.role_aktif` (bukan `activeRole`); `lib/auth.tsx` sudah dinormalisasi begitu oleh pekerja lain saat layar ini ditulis. Modul lain (event/organization/complaint) masih memakai `activeRole` dan gagal typecheck — di luar area Modul B, perlu penyelarasan oleh koordinator.
