// SuperPNJ — routes/organization/index.ts — barrel Modul D.
// PENDAFTARAN ROUTE BUKAN DI SINI: App.tsx ada di luar area Modul D, jadi
// koordinator (Luna/agen induk) yang mendaftarkan route berikut di App.tsx
// (lazy import seperti HealthPage):
//
//   const OrganizationList   = lazy(() => import('@/routes/organization/OrganizationList'))
//   const OrganizationDetail = lazy(() => import('@/routes/organization/OrganizationDetail'))
//   const ProkerForm         = lazy(() => import('@/routes/organization/ProkerForm'))
//   const ProkerDetail       = lazy(() => import('@/routes/organization/ProkerDetail'))
//   const ProposalForm       = lazy(() => import('@/routes/organization/ProposalForm'))
//   const ProposalQueue      = lazy(() => import('@/routes/organization/ProposalQueue'))
//   <Route path="/organisasi" element={<OrganizationList />} />
//   <Route path="/organisasi/:id" element={<OrganizationDetail />} />
//   <Route path="/organisasi/:id/proker/baru" element={<ProkerForm />} />
//   <Route path="/organisasi/proker/:prokerId" element={<ProkerDetail />} />
//   <Route path="/organisasi/proker/:prokerId/proposal" element={<ProposalForm />} />
//   <Route path="/organisasi/proposal" element={<ProposalQueue />} />
//
// Urutan penting: /organisasi/proposal dan /organisasi/proker/* harus
// didaftarkan SEBELUM /organisasi/:id agar tidak ditelan param :id.

export { default as OrganizationList } from './OrganizationList'
export { default as OrganizationDetail } from './OrganizationDetail'
export { default as ProkerForm } from './ProkerForm'
export { default as ProkerDetail } from './ProkerDetail'
export { default as ProposalForm } from './ProposalForm'
export { default as ProposalQueue } from './ProposalQueue'

export const ORGANIZATION_ROUTES = [
  { path: '/organisasi', page: 'OrganizationList' },
  { path: '/organisasi/:id', page: 'OrganizationDetail' },
  { path: '/organisasi/:id/proker/baru', page: 'ProkerForm' },
  { path: '/organisasi/proker/:prokerId', page: 'ProkerDetail' },
  { path: '/organisasi/proker/:prokerId/proposal', page: 'ProposalForm' },
  { path: '/organisasi/proposal', page: 'ProposalQueue' },
] as const
