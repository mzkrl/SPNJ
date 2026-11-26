// SuperPNJ — lib/auth.test.ts — test guard route + normalisasi /auth/me.
// Bun test (bawaan Bun) — JANGAN Jest/Vitest/Mocha.
// TIDAK ada jsdom/testing-library terinstal (dan tugas melarang bun install),
// jadi yang diuji adalah keputusan guard MURNI (getGuardDecision) — logika
// yang dipakai RequireAuth/RequireRole — plus normalisasi profil. Render
// komponen guard dicatat sebagai VERIFIKASI MANUAL (lihat laporan): buka
// /dashboard tanpa login di browser → redirect /login.
import { describe, expect, test } from 'bun:test'
import { unwrapData } from '@/api/client'
import { AUTH_CHANNEL, getGuardDecision, normalizeMe, type Me } from './auth'

const meMahasiswa: Me = {
  id: 'u1',
  nama: 'Rani',
  email: 'rani@demo.superpnj',
  role_aktif: 'mahasiswa',
  peran_dimiliki: ['mahasiswa', 'pengurus_ormawa'],
  profil: { nim: 'DUMMY-24001', kelas: 'TI-3A', prodi: 'Teknik Informatika dan Komputer' },
}

describe('AUTH_CHANNEL', () => {
  test('nama channel multi-tab adalah superpnj-auth', () => {
    expect(AUTH_CHANNEL).toBe('superpnj-auth')
  })
})

describe('getGuardDecision — route terproteksi', () => {
  test('masih memuat /auth/me → loading (bukan redirect)', () => {
    expect(getGuardDecision(null, true)).toBe('loading')
    expect(getGuardDecision(meMahasiswa, true)).toBe('loading')
  })

  test('tanpa login → login (redirect /login)', () => {
    expect(getGuardDecision(null, false)).toBe('login')
  })

  test('login tanpa syarat peran → allow', () => {
    expect(getGuardDecision(meMahasiswa, false)).toBe('allow')
  })

  test('login + peran aktif cocok → allow', () => {
    expect(getGuardDecision(meMahasiswa, false, ['mahasiswa', 'dosen'])).toBe('allow')
  })

  test('login + peran aktif TIDAK cocok → forbidden (/forbidden)', () => {
    expect(getGuardDecision(meMahasiswa, false, ['dosen', 'admin_jurusan'])).toBe('forbidden')
  })

  test('tanpa login + syarat peran → login dulu (bukan forbidden)', () => {
    expect(getGuardDecision(null, false, ['dosen'])).toBe('login')
  })
})

describe('normalizeMe — profil dari GET /auth/me', () => {
  test('bentuk kontrak snake_case (role_aktif, peran_dimiliki)', () => {
    const raw: Me = {
      id: 'u1',
      nama: 'Rani',
      email: 'rani@demo.superpnj',
      role_aktif: 'mahasiswa',
      peran_dimiliki: ['mahasiswa'],
      profil: { nim: 'DUMMY-24001', kelas: 'TI-3A' },
    }
    expect(normalizeMe(raw)).toEqual(raw)
  })

  test('bentuk camelCase lama (activeRole, roles) tetap diterima', () => {
    const raw = { id: 'u1', nama: 'Rani', email: 'r@x', activeRole: 'dosen', roles: ['dosen'] }
    const me = normalizeMe(raw)
    expect(me?.role_aktif).toBe('dosen')
    expect(me?.peran_dimiliki).toEqual(['dosen'])
  })

  test('peran_dimiliki kosong → diisi peran aktif (satu peran)', () => {
    const me = normalizeMe({ id: 'u1', nama: 'R', email: 'r@x', role_aktif: 'dosen', peran_dimiliki: [] })
    expect(me?.role_aktif).toBe('dosen')
    expect(me?.peran_dimiliki).toEqual([])
  })

  test('input tidak valid → null', () => {
    expect(normalizeMe(null)).toBeNull()
    expect(normalizeMe(undefined)).toBeNull()
    expect(normalizeMe('bukan-objek')).toBeNull()
    expect(normalizeMe({ nama: 'Rani' })).toBeNull()
    expect(normalizeMe({ id: 'u1', nama: 'Rani', role_aktif: 'mahasiswa' })).not.toBeNull()
  })

  test('rantai penuh backend → getData → normalizeMe (bentuk /auth/me 26 Nov 2026)', () => {
    // Persis yang dikembalikan backend me(): amplop { data: User datar }.
    const responsBackend = {
      data: {
        id: 'u1',
        nama: 'Rani',
        email: 'rani@demo.pnj.ac.id',
        role_aktif: 'mahasiswa',
        peran_dimiliki: ['mahasiswa', 'pengurus_ormawa'],
        profil: null,
      },
    }
    const me = normalizeMe(unwrapData(responsBackend))
    expect(me?.id).toBe('u1')
    expect(me?.nama).toBe('Rani')
    expect(me?.role_aktif).toBe('mahasiswa')
    expect(me?.peran_dimiliki).toEqual(['mahasiswa', 'pengurus_ormawa'])
  })

  test('token di respons login TIDAK disimpan di Me (cookie yang dipakai)', () => {
    const me = normalizeMe({
      id: 'u1',
      nama: 'Rani',
      email: 'r@x',
      role_aktif: 'mahasiswa',
      peran_dimiliki: ['mahasiswa'],
      token: 'seharusnya-diabaikan',
      refresh_token: 'seharusnya-diabaikan',
    })
    expect(me).not.toHaveProperty('token')
    expect(me).not.toHaveProperty('refresh_token')
  })
})
