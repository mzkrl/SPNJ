// Modul I — E-Learning: eksekusi kode client-side (di browser user) untuk lab.
// DECISION: GO (spike 27 Nov 2026) — JavaScript via Web Worker (Blob URL,
// tanpa dependensi, tanpa ubah vite config), Python via Pyodide v0.27.5 yang
// dimuat MALAS dari CDN jsDelivr hanya saat user menekan "Jalankan" pada lab
// Python (unduhan pertama ~12,5 MB: pyodide.js 15 KB + wasm 10,1 MB +
// python_stdlib.zip 2,4 MB; terukur ~4,7 dtk di VM ini, lalu di-cache
// browser). TIDAK ada eksekusi server-side, TIDAK ada perubahan backend.
// Keamanan: kode jalan di Web Worker terpisah (tanpa DOM); timeout wajib
// (JS 5 dtk, Python 10 dtk — worker di-terminate, bukan sekadar race);
// output dibatasi 10.000 karakter SELAMA eksekusi (bukan hanya setelahnya).
// Bahasa lain (java/c/cpp/sql/dll) TIDAK dieksekusi — pesan jujur di UI.
// Worker mewarisi origin halaman, jadi kode bisa memanggil API dengan sesi
// yang login — karena itu "Jalankan" HANYA untuk kode sendiri (editor +
// pengumpulan sendiri); tampilan dosen TIDAK menjalankan kode mahasiswa
// (audit 27 Nov 2026, commit 7536955). Verifikasi live: 27 Nov 2026 —
// klik Jalankan di browser, output Python 30 ✓.

import { BAHASA_LABEL } from './types'

export interface HasilJalankan {
  /** Status akhir eksekusi. 'timeout' = worker di-terminate paksa. */
  status: 'selesai' | 'error' | 'timeout'
  /** stdout yang ditangkap (sudah dibatasi panjangnya). */
  stdout: string
  /** stderr + pesan error runtime (sudah dibatasi panjangnya). */
  stderr: string
  /** True bila eksekusi melewati batas waktu. */
  timedOut: boolean
  /** Durasi eksekusi (ms), TIDAK termasuk waktu muat Pyodide. */
  durasiMs: number
}

export const JS_TIMEOUT_MS = 5000
export const PY_TIMEOUT_MS = 10000
/** Batas waktu memuat Pyodide dari CDN (di luar timeout eksekusi). */
export const PY_LOAD_TIMEOUT_MS = 60000
export const MAX_OUTPUT_CHARS = 10000

const PYODIDE_VERSION = '0.27.5'
const PYODIDE_BASE = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`

/** Bahasa yang bisa dieksekusi otomatis di browser pada demo ini. */
export function bahasaBisaDijalankan(bahasa: string): boolean {
  return bahasa === 'javascript' || bahasa === 'python'
}

/** Potong output agar panel hasil tidak membanjiri halaman. */
export function batasiOutput(teks: string): string {
  if (teks.length < MAX_OUTPUT_CHARS) return teks
  return `${teks.slice(0, MAX_OUTPUT_CHARS)}\n…(output dipotong, maks ${MAX_OUTPUT_CHARS.toLocaleString('id-ID')} karakter)`
}

function hasilAkhir(
  status: HasilJalankan['status'],
  stdout: string,
  stderr: string,
  timedOut: boolean,
  durasiMs: number,
): HasilJalankan {
  return {
    status,
    stdout: batasiOutput(stdout.trimEnd()),
    stderr: batasiOutput(stderr.trimEnd()),
    timedOut,
    durasiMs,
  }
}

// ---------------------------------------------------------------------------
// JavaScript — Web Worker dari Blob URL (tanpa dependensi eksternal).
// ---------------------------------------------------------------------------

/** Skrip worker JS: override console.* lalu eval kode user di try/catch.
 * Output dibatasi SELAMA eksekusi (audit #3): loop tanpa akhir yang
 * mencetak jutaan baris tidak sempat membengkakkan memori sebelum timeout. */
export function buatSkripWorkerJS(kode: string): string {
  return `
const __stdout = [];
const __stderr = [];
let __panjang = 0;
const __BATAS = ${MAX_OUTPUT_CHARS};
const __tambah = (arr, teks) => {
  if (__panjang >= __BATAS) return;
  const sisa = __BATAS - __panjang;
  const potong = teks.length > sisa ? teks.slice(0, sisa) : teks;
  arr.push(potong);
  __panjang += potong.length + 1;
};
const __format = (a) => a.map((x) => {
  if (typeof x === 'string') return x;
  try { return JSON.stringify(x); } catch { return String(x); }
}).join(' ');
console.log = (...a) => { __tambah(__stdout, __format(a)); };
console.info = (...a) => { __tambah(__stdout, __format(a)); };
console.warn = (...a) => { __tambah(__stdout, __format(a)); };
console.error = (...a) => { __tambah(__stderr, __format(a)); };
try {
  eval(${JSON.stringify(kode)});
  postMessage({ ok: true, stdout: __stdout.join('\\n'), stderr: __stderr.join('\\n') });
} catch (e) {
  postMessage({ ok: false, stdout: __stdout.join('\\n'), stderr: __stderr.join('\\n') + (__stderr.length ? '\\n' : '') + String((e && e.stack) || e) });
}
`
}

export function jalankanJavaScript(kode: string, timeoutMs = JS_TIMEOUT_MS): Promise<HasilJalankan> {
  const mulai = Date.now()
  return new Promise((resolve) => {
    const blob = new Blob([buatSkripWorkerJS(kode)], { type: 'text/javascript' })
    const url = URL.createObjectURL(blob)
    const worker = new Worker(url)
    let selesai = false

    const bersihkan = () => {
      worker.terminate()
      URL.revokeObjectURL(url)
    }
    const timer = setTimeout(() => {
      if (selesai) return
      selesai = true
      bersihkan()
      resolve(
        hasilAkhir(
          'timeout',
          '',
          `Kode dihentikan: melewati batas ${timeoutMs / 1000} detik (kemungkinan loop tanpa akhir).`,
          true,
          Date.now() - mulai,
        ),
      )
    }, timeoutMs)

    worker.onmessage = (e: MessageEvent) => {
      if (selesai) return
      selesai = true
      clearTimeout(timer)
      bersihkan()
      const data = e.data as { ok: boolean; stdout: string; stderr: string }
      resolve(
        hasilAkhir(data.ok ? 'selesai' : 'error', data.stdout ?? '', data.stderr ?? '', false, Date.now() - mulai),
      )
    }
    worker.onerror = (e: ErrorEvent) => {
      if (selesai) return
      selesai = true
      clearTimeout(timer)
      bersihkan()
      resolve(hasilAkhir('error', '', 'Terjadi kesalahan. Coba lagi.', false, Date.now() - mulai))
    }
  })
}

// ---------------------------------------------------------------------------
// Python — Pyodide di Web Worker (lazy load dari CDN, worker dipakai ulang).
// Worker di-terminate paksa saat timeout, jadi loop tanpa akhir di Python
// benar-benar berhenti (tidak bisa hanya mengandalkan race promise karena
// Pyodide jalan sinkron di thread worker). Setelah terminate, worker dibuat
// ulang pada eksekusi berikutnya (Pyodide dimuat lagi dari cache browser).
// ---------------------------------------------------------------------------

type PesanPython =
  | { tipe: 'siap' }
  | { tipe: 'gagal-muat'; error: string }
  | { tipe: 'selesai'; id: number; stdout: string; stderr: string; ok: boolean }

function buatSkripWorkerPython(): string {
  return `
let pyodide = null;
onmessage = async (e) => {
  const data = e.data;
  if (data.tipe === 'muat') {
    try {
      importScripts(${JSON.stringify(`${PYODIDE_BASE}pyodide.js`)});
      pyodide = await loadPyodide({ indexURL: ${JSON.stringify(PYODIDE_BASE)} });
      postMessage({ tipe: 'siap' });
    } catch (err) {
      postMessage({ tipe: 'gagal-muat', error: String((err && err.message) || err) });
    }
    return;
  }
  if (data.tipe === 'jalankan') {
    let stdout = '';
    let stderr = '';
    // Output dibatasi SELAMA eksekusi (audit #3) + flag ok (audit #8:
    // stderr saja tidak berarti gagal — mis. warning atau print ke stderr).
    let __panjang = 0;
    const __BATAS = ${MAX_OUTPUT_CHARS};
    const __tambah = (teks) => {
      if (__panjang >= __BATAS) return '';
      const sisa = __BATAS - __panjang;
      const potong = teks.length > sisa ? teks.slice(0, sisa) : teks;
      __panjang += potong.length;
      return potong;
    };
    pyodide.setStdout({ batched: (s) => { stdout += __tambah(s + '\\n'); } });
    pyodide.setStderr({ batched: (s) => { stderr += __tambah(s + '\\n'); } });
    try {
      await pyodide.runPythonAsync(data.kode);
      postMessage({ tipe: 'selesai', id: data.id, stdout, stderr, ok: true });
    } catch (err) {
      postMessage({ tipe: 'selesai', id: data.id, stdout, stderr: stderr + String((err && err.message) || err), ok: false });
    }
  }
};
`
}

let pyWorker: Worker | null = null
let pySiapPromise: Promise<void> | null = null
let pyRunSeq = 0
// Guard run bersamaan (audit #2): satu worker dipakai ulang untuk semua run,
// jadi run kedua yang masuk saat run pertama jalan akan menimpa penangkap
// output + pending-nya. Run kedua ditolak dengan pesan yang jelas.
let pySibuk = false
const pyPending = new Map<number, (msg: PesanPython & { tipe: 'selesai' }) => void>()

function hancurkanPyWorker() {
  if (pyWorker) pyWorker.terminate()
  pyWorker = null
  pySiapPromise = null
  pyPending.clear()
}

/**
 * Muat Pyodide secara malas (sekali per sesi; janji tunggal mencegah muat
 * ganda bila tombol ditekan berkali-kali). `onStatus` dipanggil untuk pesan
 * progres ("Memuat Pyodide…") di UI.
 */
export function pastikanPyodideSiap(onStatus?: (pesan: string) => void): Promise<void> {
  if (pySiapPromise) return pySiapPromise
  pySiapPromise = new Promise<void>((resolve, reject) => {
    onStatus?.('Menyiapkan Python di perangkat kamu (unduhan pertama ±12 MB, sekali saja)…')
    const blob = new Blob([buatSkripWorkerPython()], { type: 'text/javascript' })
    const url = URL.createObjectURL(blob)
    const worker = new Worker(url)
    pyWorker = worker

    const timer = setTimeout(() => {
      hancurkanPyWorker()
      URL.revokeObjectURL(url)
      reject(new Error(`Gagal menyiapkan Python: melewati batas ${PY_LOAD_TIMEOUT_MS / 1000} detik. Periksa koneksi internet lalu coba lagi.`))
    }, PY_LOAD_TIMEOUT_MS)

    worker.onmessage = (e: MessageEvent<PesanPython>) => {
      const data = e.data
      if (data.tipe === 'siap') {
        clearTimeout(timer)
        URL.revokeObjectURL(url)
        resolve()
      } else if (data.tipe === 'gagal-muat') {
        clearTimeout(timer)
        hancurkanPyWorker()
        URL.revokeObjectURL(url)
        reject(new Error('Gagal menyiapkan Python. Periksa koneksi internet lalu coba lagi.'))
      } else if (data.tipe === 'selesai') {
        const cb = pyPending.get(data.id)
        if (cb) {
          pyPending.delete(data.id)
          cb(data)
        }
      }
    }
    worker.onerror = (e: ErrorEvent) => {
      clearTimeout(timer)
      hancurkanPyWorker()
      URL.revokeObjectURL(url)
      reject(new Error('Gagal menyiapkan Python. Periksa koneksi internet lalu coba lagi.'))
    }
    worker.postMessage({ tipe: 'muat' })
  })
  // Bila gagal, janji berikutnya boleh mencoba lagi dari nol.
  pySiapPromise.catch(() => {
    pySiapPromise = null
  })
  return pySiapPromise
}

export async function jalankanPython(
  kode: string,
  timeoutMs = PY_TIMEOUT_MS,
  onStatus?: (pesan: string) => void,
): Promise<HasilJalankan> {
  // Waktu muat TIDAK dihitung ke durasi eksekusi.
  await pastikanPyodideSiap(onStatus)
  if (!pyWorker) {
    return hasilAkhir('error', '', 'Python di perangkat kamu tidak tersedia. Coba lagi.', false, 0)
  }
  if (pySibuk) {
    return hasilAkhir('error', '', 'Masih ada kode Python yang berjalan — tunggu sampai selesai lalu coba lagi.', false, 0)
  }
  pySibuk = true
  const mulai = Date.now()
  const id = ++pyRunSeq
  const worker = pyWorker
  return new Promise((resolve) => {
    let selesai = false
    const timer = setTimeout(() => {
      if (selesai) return
      selesai = true
      pyPending.delete(id)
      pySibuk = false
      // Terminate paksa: satu-satunya cara menghentikan loop Python.
      hancurkanPyWorker()
      resolve(
        hasilAkhir(
          'timeout',
          '',
          `Kode dihentikan: melewati batas ${timeoutMs / 1000} detik (kemungkinan loop tanpa akhir). Python akan disiapkan ulang pada saat dijalankan berikutnya.`,
          true,
          Date.now() - mulai,
        ),
      )
    }, timeoutMs)

    pyPending.set(id, (msg) => {
      if (selesai) return
      selesai = true
      clearTimeout(timer)
      pySibuk = false
      resolve(
        hasilAkhir(
          msg.ok ? 'selesai' : 'error',
          msg.stdout,
          msg.stderr,
          false,
          Date.now() - mulai,
        ),
      )
    })
    worker.postMessage({ tipe: 'jalankan', id, kode })
  })
}

// ---------------------------------------------------------------------------
// Dispatcher.
// ---------------------------------------------------------------------------

export async function jalankanKode(
  bahasa: string,
  kode: string,
  onStatus?: (pesan: string) => void,
): Promise<HasilJalankan> {
  if (bahasa === 'javascript') return jalankanJavaScript(kode)
  if (bahasa === 'python') return jalankanPython(kode, PY_TIMEOUT_MS, onStatus)
  throw new Error(`Kode hanya dijalankan otomatis untuk JavaScript & Python di demo ini (bahasa lab: ${BAHASA_LABEL[bahasa] ?? 'Tidak diketahui'}).`)
}
