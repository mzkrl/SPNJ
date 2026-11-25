#!/usr/bin/env bash
# SuperPNJ — scripts/local-status.sh — status semua service lokal (VM ini).
# Keluar 0 bila Postgres + MinIO + backend sehat; frontend best-effort.
set -u
cd "$(dirname "$0")/.."
FAIL=0

echo "== Postgres 16 (127.0.0.1:5433) =="
/usr/lib/postgresql/16/bin/pg_isready -h 127.0.0.1 -p 5433 || FAIL=1
PGPASSWORD='local-app-dummy-only' /usr/lib/postgresql/16/bin/psql -h 127.0.0.1 -p 5433 -U superpnj_app -d superpnj -tA \
  -c "SELECT 'tabel=' || count(*) FROM information_schema.tables WHERE table_schema='public';" 2>&1 || FAIL=1

echo "== MinIO 2023-05-04 (127.0.0.1:9000) =="
curl -s -o /dev/null -w "health/ready: %{http_code}\n" http://127.0.0.1:9000/minio/health/ready
curl -s -o /dev/null -w "console: %{http_code}\n" http://127.0.0.1:9001/

echo "== Backend Elysia 2 (:3000) =="
curl -s -o /dev/null -w "health: %{http_code}\n" http://127.0.0.1:3000/api/v1/health || FAIL=1
curl -s -o /dev/null -w "openapi/json: %{http_code}\n" http://127.0.0.1:3000/openapi/json || FAIL=1

echo "== Frontend Vite (:5173) =="
curl -s -o /dev/null -w "frontend: %{http_code}\n" http://127.0.0.1:5173/ || true

echo "== RAM =="
free -m | head -2

exit "$FAIL"
