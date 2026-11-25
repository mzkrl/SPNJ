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
# Token sesi yang dicetak harness adalah DUMMY LOKAL — jangan commit outputnya.
set -euo pipefail
cd "$(dirname "$0")/.."

export DATABASE_URL="${DATABASE_URL:-postgres://superpnj_test:superpnj_test@127.0.0.1:5433/superpnj_test}"
# URL owner test-DB (untuk TRUNCATE reset): diturunkan dari .env — ambil
# MIGRATION_DATABASE_URL (owner, DB demo `superpnj`) lalu ganti nama DB-nya
# menjadi `superpnj_test`. Bila .env tidak punya, harness memakai
# DATABASE_URL (peran test) dan reset akan gagal dengan pesan yang jelas.
if [ -f .env ]; then
  _owner_url="$(grep -E '^MIGRATION_DATABASE_URL=' .env | cut -d= -f2- | tr -d '\r')"
  case "$_owner_url" in
    */superpnj)
      export MIGRATION_DATABASE_URL="${_owner_url%/superpnj}/superpnj_test"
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
export MINIO_ENDPOINT="${MINIO_ENDPOINT:-http://127.0.0.1:9000}"
export MINIO_BUCKET="${MINIO_BUCKET:-private-docs}"
export MINIO_ACCESS_KEY="${MINIO_ACCESS_KEY:-minioadmin}"
export MINIO_SECRET_KEY="${MINIO_SECRET_KEY:-minioadmin}"
export STATUS_KEY=test-status-key-dummy
export APP_ORIGIN=http://localhost:5173
export NODE_ENV=test
export SEED_RESET_KEY=0123456789abcdef0123456789abcdef

# Harness: stdout HANYA berisi baris `export ...` (progres ke stderr).
eval "$(bun scripts/test-fixtures.ts)"

if [ "$#" -eq 0 ]; then
  set -- ./apps/backend ./apps/frontend/src
fi
exec bun test "$@"
