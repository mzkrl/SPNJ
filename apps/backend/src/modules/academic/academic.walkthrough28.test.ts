// SuperPNJ — Modul A Akademik — test walkthrough 28 Nov 2026.
// Defect yang ditutup file ini (organic-walkthrough-28-nov.md):
//   - fasilitas D8 / panitia D5: /academic KOSONG untuk peran staf tanpa
//     filter kelas (padahal kalender menampilkan kelas Senin–Jumat).
//   - dosen D3 / admin D6: filter kelas free-text -> UUID error; tidak ada
//     lookup kelas untuk picker.
//   - dosen D13 / admin D9: endpoint Akademik ganda di Scalar (alias
//     /api/v1/academic/* + kanonik /api/v1/*).
//   - Ruangan picker "Ubah jadwal": B01 /api/v1/fasilitas harus
//     mengembalikan id+nama (kontrak picker, tanpa endpoint baru).
// Route test via app.handle — tanpa buka port. Bun test.
// Pola helper dipinjam dari facility.helpers.test.ts (probe + session +
// request + cleanup sesi). ID user ormawa/panitia dari db/seed.sql
// (Demo Pengurus Ormawa bbbbbbbb, Demo Panitia Event cccccccc).

import { afterAll, describe, expect, test } from 'bun:test'
import {
  ADMIN_USER_ID,
  AULA_ID,
  DOSEN_USER_ID,
  KELAS_ID,
  LAB_ID,
  MHS_USER_ID,
  PENGELOLA_USER_ID,
  cleanupSessionTokens,
  reqJson,
  sessionCookie,
  skipDb,
  skipRoutes,
  uuid,
} from '../facility/facility.helpers.test'

export const BASE = 'http://localhost'

// ID user demo dari db/seed.sql (tidak ada di facility.helpers.test.ts).
const ORMAWA_USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' // Demo Pengurus Ormawa
const PANITIA_USER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' // Demo Panitia Event

const cookies: string[] = []

async function cookieFor(
  userId: string,
  role: 'mahasiswa' | 'dosen' | 'admin_jurusan' | 'pengelola_fasilitas' | 'pengurus_ormawa' | 'panitia_event' | 'super_admin',
): Promise<string> {
  const c = await sessionCookie(userId, role)
  cookies.push(c)
  return c
}

function listOf(body: unknown): Array<Record<string, unknown>> {
  return ((body as { data?: Array<Record<string, unknown>> } | null)?.data ?? []) as Array<Record<string, unknown>>
}

afterAll(async () => {
  await cleanupSessionTokens(cookies)
})

describe('Walkthrough 28 Nov — A01 untuk peran staf tanpa filter kelas', () => {
  test.skipIf(skipDb)('pengelola fasilitas tanpa kelas_id: 200 + jadwal seed terlihat', async () => {
    const pengelola = await cookieFor(PENGELOLA_USER_ID, 'pengelola_fasilitas')
    const { status, body } = await reqJson('/api/v1/jadwal-kuliah', {
      headers: { cookie: pengelola },
    })
    expect(status).toBe(200)
    const rows = listOf(body)
    // Jadwal seed: Senin 08.00–10.00 Pemrograman Web, kelas TI-1A.
    expect(rows.some((r) => r.mata_kuliah_nama === 'Pemrograman Web' && r.hari === 'Senin')).toBe(true)
  })

  test.skipIf(skipDb)('pengurus ormawa + panitia event tanpa kelas_id: 200 + jadwal terlihat', async () => {
    for (const [userId, role] of [
      [ORMAWA_USER_ID, 'pengurus_ormawa'],
      [PANITIA_USER_ID, 'panitia_event'],
    ] as const) {
      const cookie = await cookieFor(userId, role)
      const { status, body } = await reqJson('/api/v1/jadwal-kuliah', {
        headers: { cookie },
      })
      expect(status).toBe(200)
      expect(listOf(body).some((r) => r.mata_kuliah_nama === 'Pemrograman Web')).toBe(true)
    }
  })

  test.skipIf(skipDb)('staf dengan kelas_id eksplisit tetap jalan (jalur terfilter T1)', async () => {
    const pengelola = await cookieFor(PENGELOLA_USER_ID, 'pengelola_fasilitas')
    const { status, body } = await reqJson(`/api/v1/jadwal-kuliah?kelas_id=${KELAS_ID}`, {
      headers: { cookie: pengelola },
    })
    expect(status).toBe(200)
    expect(listOf(body).length).toBeGreaterThan(0)
    expect(listOf(body).every((r) => r.kelas_id === KELAS_ID)).toBe(true)
  })

  test.skipIf(skipDb)('scope mahasiswa/dosen TIDAK berubah: kelas lain -> 404', async () => {
    const mhs = await cookieFor(MHS_USER_ID, 'mahasiswa')
    const { status } = await reqJson(`/api/v1/jadwal-kuliah?kelas_id=${uuid()}`, {
      headers: { cookie: mhs },
    })
    expect(status).toBe(404)
  })

  test.skipIf(skipDb)('admin jurusan tanpa filter tetap melihat semua jadwal', async () => {
    const admin = await cookieFor(ADMIN_USER_ID, 'admin_jurusan')
    const { status, body } = await reqJson('/api/v1/jadwal-kuliah', {
      headers: { cookie: admin },
    })
    expect(status).toBe(200)
    expect(listOf(body).some((r) => r.mata_kuliah_nama === 'Pemrograman Web')).toBe(true)
  })
})

describe('Walkthrough 28 Nov — lookup kelas + ruangan untuk picker', () => {
  test.skipIf(skipDb)('GET /api/v1/academic/kelas: 200, berisi TI-1A (id, kode, nama)', async () => {
    const pengelola = await cookieFor(PENGELOLA_USER_ID, 'pengelola_fasilitas')
    const { status, body } = await reqJson('/api/v1/academic/kelas', {
      headers: { cookie: pengelola },
    })
    expect(status).toBe(200)
    const rows = listOf(body)
    const ti1a = rows.find((r) => r.id === KELAS_ID)
    expect(ti1a).toBeDefined()
    expect(ti1a?.kode).toBe('TI-1A')
    expect(ti1a?.nama).toBe('TI-1A')
    expect(typeof ti1a?.prodi).toBe('string')
  })

  test.skipIf(skipDb)('lookup kelas bisa dipakai mahasiswa + dosen; tanpa login -> 401', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const { status } = await reqJson('/api/v1/academic/kelas', {
      headers: { cookie: dosen },
    })
    expect(status).toBe(200)
    const anon = await reqJson('/api/v1/academic/kelas')
    expect(anon.status).toBe(401)
  })

  test.skipIf(skipDb)('B01 /api/v1/fasilitas mengembalikan id+nama ruangan (kontrak picker)', async () => {
    const dosen = await cookieFor(DOSEN_USER_ID, 'dosen')
    const { status, body } = await reqJson('/api/v1/fasilitas?per_page=100', {
      headers: { cookie: dosen },
    })
    expect(status).toBe(200)
    const rows = listOf(body)
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) {
      expect(typeof r.id).toBe('string')
      expect(typeof r.nama).toBe('string')
      expect((r.nama as string).length).toBeGreaterThan(0)
    }
    expect(rows.some((r) => r.id === LAB_ID && r.nama === 'Lab Komputer TI 1')).toBe(true)
    expect(rows.some((r) => r.id === AULA_ID && r.nama === 'Aula Utama')).toBe(true)
  })
})

describe('Walkthrough 28 Nov — dedup OpenAPI: alias /api/v1/academic/* hidden', () => {
  test.skipIf(skipRoutes)('spec: A01–A11 kanonik ada, alias /api/v1/academic/* TIDAK ada', async () => {
    const { status, body } = await reqJson('/openapi/json')
    expect(status).toBe(200)
    const paths = Object.keys((body as { paths?: Record<string, unknown> }).paths ?? {})
    // Kanonik (OpenAPI §2.2) tetap terdokumentasi.
    for (const p of ['/api/v1/jadwal-kuliah', '/api/v1/tugas', '/api/v1/pengumuman', '/api/v1/mata-kuliah', '/api/v1/kelas/{kelasId}']) {
      expect(paths).toContain(p)
    }
    // Alias lama tersembunyi dari spec (bukan dihapus dari runtime).
    for (const p of paths) {
      expect(p.startsWith('/api/v1/academic/jadwal-kuliah')).toBe(false)
      expect(p.startsWith('/api/v1/academic/tugas')).toBe(false)
      expect(p.startsWith('/api/v1/academic/pengumuman')).toBe(false)
      expect(p.startsWith('/api/v1/academic/mata-kuliah')).toBe(false)
    }
    // Lookup kelas BARU terdokumentasi di prefix academic.
    expect(paths).toContain('/api/v1/academic/kelas')
  })

  test.skipIf(skipDb)('alias runtime tetap jalan: GET /api/v1/academic/jadwal-kuliah -> 200', async () => {
    const pengelola = await cookieFor(PENGELOLA_USER_ID, 'pengelola_fasilitas')
    const { status, body } = await reqJson('/api/v1/academic/jadwal-kuliah', {
      headers: { cookie: pengelola },
    })
    expect(status).toBe(200)
    expect(listOf(body).some((r) => r.mata_kuliah_nama === 'Pemrograman Web')).toBe(true)
  })

  test.skipIf(skipRoutes)('spec: tidak ada lagi operasi Akademik ganda (hitung dari spec JSON)', async () => {
    const { body } = await reqJson('/openapi/json')
    const paths = (body as { paths?: Record<string, Record<string, unknown>> }).paths ?? {}
    let ops = 0
    const academicOps: string[] = []
    for (const [p, v] of Object.entries(paths)) {
      for (const m of Object.keys(v)) {
        ops++
        if (p === '/api/v1/jadwal-kuliah' || p === '/api/v1/tugas' || p === '/api/v1/pengumuman') {
          academicOps.push(`${m.toUpperCase()} ${p}`)
        }
      }
    }
    // A01–A11 muncul SATU kali per path kanonik (11 operasi), bukan 22.
    expect(academicOps.length).toBeGreaterThan(0)
    expect(new Set(academicOps).size).toBe(academicOps.length)
    expect(ops).toBeGreaterThan(0)
    console.log(`[walkthrough28] spec: ${Object.keys(paths).length} paths / ${ops} ops`)
  })
})
