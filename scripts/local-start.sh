#!/usr/bin/env bash
# SuperPNJ — scripts/local-start.sh — nyalakan SEMUA service lokal (VM ini).
# Urutan: Postgres 16 -> MinIO 2023-05-04 -> backend Elysia 2 -> frontend Vite.
# Semua nilai di sini LOKAL (dummy) — BUKAN credential VPS/produksi.
# Pakai: bash scripts/local-start.sh  (dari root sprint0/)
set -u
cd "$(dirname "$0")/.."
ROOT="$PWD"
LOGDIR="$ROOT/local"
mkdir -p "$LOGDIR"

echo "== 1/4 Postgres 16 (127.0.0.1:5433, cluster /var/lib/superpnj-local/pgdata) =="
if /usr/lib/postgresql/16/bin/pg_isready -h 127.0.0.1 -p 5433 >/dev/null 2>&1; then
  echo "Postgres sudah jalan."
else
  su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /var/lib/superpnj-local/pgdata -l /var/lib/superpnj-local/pglog/server.log start"
  /usr/lib/postgresql/16/bin/pg_isready -h 127.0.0.1 -p 5433
fi

echo "== 2/4 MinIO RELEASE.2023-05-04T21-44-30Z (127.0.0.1:9000, console 9001) =="
if curl -fsS http://127.0.0.1:9000/minio/health/ready >/dev/null 2>&1; then
  echo "MinIO sudah jalan."
else
  # TANPA env MINIO_ROOT_USER/PASSWORD — rilis lama memakai default minioadmin/minioadmin.
  env -i HOME=/root PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    nohup "$ROOT/local/bin/minio" server --address 127.0.0.1:9000 --console-address 127.0.0.1:9001 \
    "$ROOT/local/minio-data" > "$LOGDIR/minio.log" 2>&1 &
  for _ in $(seq 1 15); do
    curl -fsS http://127.0.0.1:9000/minio/health/ready >/dev/null 2>&1 && break
    sleep 1
  done
  curl -fsS http://127.0.0.1:9000/minio/health/ready >/dev/null && echo "MinIO ready (200)." || { echo "MinIO GAGAL start — lihat $LOGDIR/minio.log"; tail -20 "$LOGDIR/minio.log"; exit 1; }
fi

echo "== 3/4 Backend Elysia 2 (:3000) =="
if curl -fsS http://127.0.0.1:3000/api/v1/health >/dev/null 2>&1; then
  echo "Backend sudah jalan."
else
  # .env di root sprint0 (DATABASE_URL lokal :5433, MINIO lokal :9000). Bun memuat .env otomatis.
  nohup bun run apps/backend/src/index.ts > "$LOGDIR/backend.log" 2>&1 &
  sleep 4
  curl -fsS http://127.0.0.1:3000/api/v1/health >/dev/null && echo "Backend OK: http://127.0.0.1:3000/api/v1/health" || { echo "Backend GAGAL start — lihat $LOGDIR/backend.log"; tail -20 "$LOGDIR/backend.log"; exit 1; }
fi

echo "== 4/4 Frontend Vite dev (:5173) =="
if curl -fsS http://127.0.0.1:5173/ >/dev/null 2>&1; then
  echo "Frontend sudah jalan."
else
  (cd apps/frontend && nohup bun run dev -- --host 127.0.0.1 --port 5173 > "$LOGDIR/frontend.log" 2>&1 &)
  sleep 5
  curl -fsS http://127.0.0.1:5173/ >/dev/null && echo "Frontend OK: http://127.0.0.1:5173/" || { echo "Frontend belum merespons — lihat $LOGDIR/frontend.log"; tail -20 "$LOGDIR/frontend.log"; }
fi

echo "== Semua service lokal jalan. Cek: bash scripts/local-status.sh =="
