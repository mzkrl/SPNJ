// SuperPNJ — main.tsx — entry + Error Boundary + router (App).
// Error Boundary menangkap crash render di SELURUH aplikasi dan menampilkan
// halaman error yang jelas (bukan layar putih) + "Kode: req_…" bila errornya
// ApiError (panduan §4.2). Telemetry client-error (POST /telemetry/client-error,
// observabilitas §2k) BUKAN bagian tugas shell ini — dicatat untuk agen Core.

import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { GenericErrorPage } from './routes/ErrorPages'
import './index.css'

interface BoundaryState {
  error: unknown
}

class ErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null }

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { error }
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    // JANGAN log token/secret — error render tidak mengandung kredensial.
    if (import.meta.env.DEV) {
      console.error('[SuperPNJ] Error Boundary menangkap:', error, info.componentStack)
    }
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <GenericErrorPage
          error={this.state.error}
          onReset={() => window.location.reload()}
        />
      )
    }
    return this.props.children as ReactNode
  }
}

// Hapus penanda "root kosong" bila ada (mencegah flash sebelum React mount).
const rootEl = document.getElementById('root')
if (!rootEl) {
  throw new Error('SuperPNJ: elemen #root tidak ditemukan di index.html')
}

createRoot(rootEl).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
