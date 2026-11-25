// Modul C — Complaint (UC-22–UC-26, C101–C106).
// Plugin: new Elysia({ prefix: '/api/v1/laporan' }).
// Routes + validasi + RBAC ada di routes.ts; service milik agen lain.
//
// SEMENTARA (Sprint 0): service.ts BELUM ADA, jadi index.ts memasang stub
// yang melempar 500 INTERNAL_ERROR di tiap handler. Aplikasi tetap boot,
// route tetap terdaftar, dan auth (401) + guard peran (403) + validasi
// TypeBox (400) tetap bisa diuji tanpa service.
// PENGGANTI SATU BARIS saat service.ts sudah ada:
//   import { complaintService } from './service'
//   export const complaintModule = createComplaintRoutes(complaintService).as('plugin')
//   (dan hapus blok stub di bawah ini).
// Upload lampiran HANYA lewat core/upload.ts (magic bytes + nama acak UUID).
import { Elysia } from 'elysia'
import { AppError } from '../../errors'
import { createComplaintRoutes, type ComplaintService } from './routes'

const unimplemented = (): never => {
  throw new AppError(500, 'INTERNAL_ERROR', 'Service pengaduan belum tersedia')
}

const complaintServiceStub: ComplaintService = {
  listReports: async () => unimplemented(),
  createReport: async () => unimplemented(),
  getReportDetail: async () => unimplemented(),
  changeStatus: async () => unimplemented(),
  addUpdate: async () => unimplemented(),
  getAnalytics: async () => unimplemented(),
}

/**
 * True bila service asli sudah dipasang (false selama stub Sprint 0).
 * Dipakai complaint.test.ts sebagai skip-gate: test yang butuh service
 * di-skip (bukan fail) selama stub — keputusan rekonsiliasi 25 Nov 2026
 * (task keputusan 12: test yang butuh route Sprint 1 WAJIB skip dengan
 * alasan tertulis). HAPUS export ini bersama blok stub saat service.ts
 * mendarat — import di test akan gagal keras (typecheck) dan memaksa
 * penghapusan gate-nya, bukan skip diam-diam.
 */
export const complaintServiceReady = false

export const complaintModule = createComplaintRoutes(complaintServiceStub).as('plugin')
