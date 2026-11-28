#!/usr/bin/env bash
# SuperPNJ — test DENGAN fixture harness: reset + seed test-DB, export env
# harness, lalu jalankan `bun test`.
#
#   bash scripts/test-with-fixtures.sh                 # seluruh suite (backend + frontend)
#   bash scripts/test-with-fixtures.sh apps/backend/src/modules/academic/
#   bash scripts/test-with-fixtures.sh apps/backend/src/modules/organization/
#
# Tanpa argumen: menjalankan `bun test ./apps/backend ./apps/frontend/src`
# (sama seperti script `test` di package.json). Argumen diteruskan apa adanya
# ke `bun test` (path / filter).
#
# PENTING: harness (scripts/test-fixtures.ts) HANYA mau jalan terhadap DB
# `superpnj_test` di localhost — ia menolak DB demo/VPS. Pastikan Postgres
# lokal jalan (scripts/local-start.sh) sebelum memakai script ini.
# PORT (putaran 7, L-3): SUPERPNJ_TEST_PGPORT, default 5432 (sama dengan
# CI — service Postgres di 5432). Stack lokal di VM ini jalan di 5434,
# jadi lokal pakai SUPERPNJ_TEST_PGPORT=5434. Port yang sama dipakai
# DATABASE_URL (di atas) + URL owner di bawah.
# Token sesi yang dicetak harness adalah DUMMY LOKAL — jangan commit outputnya.
set -euo pipefail
cd "$(dirname "$0")/.."

# MUTUAL EXCLUSION (putaran 16, SEDANG-1): harness TIDAK BOLEH jalan dua
# kali bersamaan. Reset fixture (scripts/test-fixtures.ts) me-TRUNCATE
# semua tabel data + rotasi sesi membunuh cookie fixture run lain — dua
# run bersamaan saling menghancurkan: scanner putaran 16 mendapat 260
# fail 401 palsu dari nol perubahan kode. Satu run dalam satu waktu; run
# kedua MENUNGGU sampai SUPERPNJ_TEST_LOCK_TIMEOUT detik (default 600),
# lalu GAGAL dengan pesan jelas (bukan fail palsu). Lock dipegang FD 9
# sampai script selesai — termasuk `exec bun test` di akhir (FD 9
# diwariskan melewati exec, jadi lock tetap berlaku selama test jalan).
# File lock di $HOME/.cache (persisten, bukan /tmp yang bisa hilang di VM
# ini); flock wajib ada — tanpa flock, gagal keras daripada jalan tanpa
# lock (fail-closed). Di CI (satu job) lock langsung didapat: no-op.
if ! command -v flock >/dev/null 2>&1; then
  echo "test-with-fixtures: 'flock' tidak ditemukan (util-linux) — harness BERHENTI." >&2
  echo "  Tanpa flock, dua run bersamaan saling menghancurkan (260 fail 401 palsu)." >&2
  exit 1
fi
_lock_file="${XDG_CACHE_HOME:-$HOME/.cache}/superpnj-test.lock"
mkdir -p "$(dirname "$_lock_file")"
exec 9>"$_lock_file"
_lock_timeout="${SUPERPNJ_TEST_LOCK_TIMEOUT:-600}"
if ! flock -w "$_lock_timeout" 9; then
  echo "test-with-fixtures: harness lain sedang berjalan (lock $_lock_file)." >&2
  echo "  Lock tidak didapat dalam ${_lock_timeout} detik — Harness BERHENTI." >&2
  echo "  Tunggu run itu selesai lalu jalankan lagi; JANGAN jalankan dua harness bersamaan." >&2
  exit 1
fi
unset _lock_file _lock_timeout

export SUPERPNJ_TEST_PGPORT="${SUPERPNJ_TEST_PGPORT:-5432}"
export DATABASE_URL="${DATABASE_URL:-postgres://superpnj_test:superpnj_test@127.0.0.1:${SUPERPNJ_TEST_PGPORT}/superpnj_test}"
# URL owner test-DB (untuk TRUNCATE reset): diturunkan dari .env — ambil
# MIGRATION_DATABASE_URL (owner, DB demo `superpnj`) lalu ganti nama DB-nya
# menjadi `superpnj_test`. Bila .env tidak punya, harness memakai
# DATABASE_URL (peran test) dan reset akan gagal dengan pesan yang jelas.
if [ -f .env ]; then
  _owner_url="$(grep -E '^MIGRATION_DATABASE_URL=' .env | cut -d= -f2- | tr -d '\r')"
  case "$_owner_url" in
    */superpnj)
      export MIGRATION_DATABASE_URL="${_owner_url%/superpnj}/superpnj_test"
      # Samakan port URL owner dengan SUPERPNJ_TEST_PGPORT (tanpa ini,
      # DATABASE_URL :5432 + owner :5434 dari .env tidak konsisten).
      MIGRATION_DATABASE_URL="$(printf '%s' "$MIGRATION_DATABASE_URL" | sed -E "s#^(.*):[0-9]+/#\1:${SUPERPNJ_TEST_PGPORT}/#")"
      export MIGRATION_DATABASE_URL
      ;;
  esac
  unset _owner_url
fi
# MinIO: baca dari .env bila ada (stack lokal yang sedang jalan), fallback ke
# nilai default stack binary lokal. JANGAN pakai kredensial dummy
# (`test-access-key` dsb.): MinIO lokal menolaknya (403) sehingga upload
# sertifikat E12 gagal diam-diam (masuk `gagal`, diterbitkan kosong) —
# ditemukan rekonsiliasi 25 Nov 2026. Bucket test memakai bucket yang sama
# dengan .env (objek sertifikat memakai key UUID, tidak bertabrakan).
if [ -f .env ]; then
  _minio_endpoint="$(grep -E '^MINIO_ENDPOINT=' .env | cut -d= -f2- | tr -d '\r')"
  _minio_bucket="$(grep -E '^MINIO_BUCKET=' .env | cut -d= -f2- | tr -d '\r')"
  _minio_access="$(grep -E '^MINIO_ACCESS_KEY=' .env | cut -d= -f2- | tr -d '\r')"
  _minio_secret="$(grep -E '^MINIO_SECRET_KEY=' .env | cut -d= -f2- | tr -d '\r')"
  [ -n "$_minio_endpoint" ] && export MINIO_ENDPOINT="$_minio_endpoint"
  [ -n "$_minio_bucket" ] && export MINIO_BUCKET="$_minio_bucket"
  [ -n "$_minio_access" ] && export MINIO_ACCESS_KEY="$_minio_access"
  [ -n "$_minio_secret" ] && export MINIO_SECRET_KEY="$_minio_secret"
  unset _minio_endpoint _minio_bucket _minio_access _minio_secret
fi
export MINIO_ENDPOINT="${MINIO_ENDPOINT:-http://127.0.0.1:9002}"
export MINIO_BUCKET="${MINIO_BUCKET:-private-docs}"
export MINIO_ACCESS_KEY="${MINIO_ACCESS_KEY:-minioadmin}"
export MINIO_SECRET_KEY="${MINIO_SECRET_KEY:-minioadmin}"
export STATUS_KEY=test-status-key-dummy
export APP_ORIGIN=http://localhost:5173
export NODE_ENV=test
export SEED_RESET_KEY=0123456789abcdef0123456789abcdef

# GATE (putaran 7, L-3): Postgres test HARUS merespons di port DATABASE_URL
# SEBELUM fixture jalan. Dulu, DB yang mati membuat semua test DB diam-diam
# SKIP dan suite terlihat hijau palsu (scanner putaran 7: `bun test` polos
# 29 pass / 4 skip karena port 5432 mati). Kini harness GAGAL KERAS dengan
# pesan yang jelas — jangan ubah gate ini menjadi warning.
_db_port="$(printf '%s' "$DATABASE_URL" | sed -E 's#^.*@[^:]*:([0-9]+)/.*$#\1#')"
if command -v pg_isready >/dev/null 2>&1; then
  if ! pg_isready -h 127.0.0.1 -p "$_db_port" -q 2>/dev/null; then
    echo "test-with-fixtures: Postgres TIDAK merespons di 127.0.0.1:${_db_port} (port dari DATABASE_URL)." >&2
    echo "  Stack lokal di VM ini jalan di 5434 -> jalankan dengan SUPERPNJ_TEST_PGPORT=5434," >&2
    echo "  atau nyalakan Postgres di port ${_db_port} dulu (scripts/local-start.sh)." >&2
    echo "  Harness BERHENTI di sini supaya test DB tidak diam-diam jadi skip." >&2
    exit 1
  fi
elif ! (exec 3<>/dev/tcp/127.0.0.1/"$_db_port") 2>/dev/null; then
  echo "test-with-fixtures: tidak bisa memeriksa Postgres di 127.0.0.1:${_db_port} (pg_isready tidak ada, /dev/tcp gagal) — berhenti." >&2
  exit 1
fi
unset _db_port

# Harness: stdout HANYA berisi baris `export ...` (progres ke stderr).
eval "$(bun scripts/test-fixtures.ts)"

if [ "$#" -eq 0 ]; then
  set -- ./apps/backend ./apps/frontend/src
fi
exec bun test "$@"
