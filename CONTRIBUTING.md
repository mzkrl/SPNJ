# CONTRIBUTING — SuperPNJ

## Aturan batas modul L1–L6 (mengikat)

- **L1** — Jangan baca/tulis tabel modul lain langsung. Lewat service publik
  modul itu, atau lewat Core (`calendar`, `reservations`).
- **L2** — Jangan impor kode di `internal/` modul lain. Yang boleh diimpor
  dari modul lain: `index.ts` (plugin) + `service.ts` (fungsi publik) saja.
- **L3** — Jangan ubah status/data milik modul lain. Minta lewat service
  publiknya, atau terbitkan domain event.
- **L4** — Jangan memanggil modul lain lewat jalur belakang (HTTP ke diri
  sendiri, tulis langsung ke `notifikasi`/`audit_log`). Audit & notifikasi
  hanya lewat helper Core.
- **L5** — Jangan taruh logika bisnis kampus di Core. Core hanya: auth, RBAC,
  audit, kalender/reservasi, notifikasi, health, observability.
- **L6** — Jangan membuat dependensi sirkular (A↔B). Keduanya memanggil
  Calendar di Core.

Penegakan: struktur folder + `bun run check:boundaries` (lihat
`scripts/check-boundaries.ts`) + checklist code review.

## Contoh route emas (Elysia 2 rc.4 — bentuk yang BENAR)

```ts
import { Elysia, t } from 'elysia'
import { rbac } from '../../core/auth'

// Urutan: (path, hook/schema, handler). BUKAN (path, handler, hook).
// Hook: prefix `on` (.onRequest, .onBeforeHandle, .onError).
// Auth: .derive, BUKAN .resolve (dihapus di 2.x).
// Guard: schema 'standalone' eksplisit — default 2.x adalah `override`.
export const facilityModule = new Elysia({ prefix: '/api/v1/facility' })
  .use(rbac)
  .guard({ schema: 'standalone' }, (app) =>
    app.post('/bookings',
      { can: 'room.book', body: t.Object({ fasilitas_id: t.String({ format: 'uuid' }) }) },
      async ({ body, user }) => {
        // ... service.createBooking(tx, body, user) — cek bentrok di Postgres
        // (EXCLUDE USING gist), BUKAN hanya SELECT pre-check.
        return { ok: true }
      },
    ),
  )
```

## Daftar jebakan Elysia 2 rc.4 (jangan lakukan ini)

- `.resolve(...)` → pakai `.derive(...)`.
- `.beforeHandle` / `.error` / `.request` tanpa prefix `on` → pakai
  `.onBeforeHandle` / `.onError` / `.onRequest`.
- `{ as: 'scoped' }` → pakai `.as('plugin')`.
- `guard({ body })` tanpa `schema: 'standalone'` → guard bisa hilang diam-diam.
- `aot: false` → opsi dihapus.
- `t.File({ type })` tanpa `setFileTypeDetector` → cek magic bytes manual.
- Build-time AOT (`elysia/plugin/aot/bun`) → bug #2024, jalan langsung via Bun.
- `additionalProperties: false` ketat → bug #2051 (422/500).
- Return error/auth dari `onRequest` → bug #2037 (jadi 500); taruh di
  `derive` / `onBeforeHandle` / macro.
- Koneksi DB di top-level saat import → AOT dry-run bisa hang; koneksi LAZY.
- Jangan upgrade versi apa pun selama sprint. Jangan buka port 5432/9000 publik.

## AI menulis kode

AI (termasuk Luna/Claude/Gemini) **wajib** memakai skill resmi Elysia v2 +
contoh route emas di atas. Contoh blog beta Elysia 2 (tanpa prefix `on`)
tidak boleh disalin mentah ke rc.4. Bila ragu, cek spike test E-01/E-05.
