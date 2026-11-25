#!/usr/bin/env bash
# SuperPNJ — scripts/local-stop.sh — matikan semua service lokal (VM ini).
# Urutan terbalik: frontend -> backend -> MinIO -> Postgres.
set -u
cd "$(dirname "$0")/.."

echo "== Frontend (vite) =="
pkill -f "vite.*5173" 2>/dev/null || true
pkill -f "apps/frontend" 2>/dev/null || true

echo "== Backend (bun src/index.ts) =="
pkill -f "apps/backend/src/index.ts" 2>/dev/null || true

echo "== MinIO =="
pkill -f "local/bin/minio server" 2>/dev/null || true

echo "== Postgres =="
if /usr/lib/postgresql/16/bin/pg_isready -h 127.0.0.1 -p 5433 >/dev/null 2>&1; then
  su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /var/lib/superpnj-local/pgdata -l /var/lib/superpnj-local/pglog/server.log stop" 2>&1 | tail -2
else
  echo "Postgres sudah mati."
fi

sleep 1
echo "== Sisa proses: =="
pgrep -af "minio server|apps/backend/src/index|vite" || echo "(tidak ada)"
