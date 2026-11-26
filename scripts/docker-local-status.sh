#!/usr/bin/env bash
# SuperPNJ — scripts/docker-local-status.sh — status stack DOCKERIZED (:5434/:9002).
# Keluar 0 bila Postgres + MinIO dockerized sehat.
set -u
FAIL=0
podman() { command podman --storage-driver vfs --cgroup-manager cgroupfs --runtime /usr/bin/crun "$@"; }

echo "== Container dockerized =="
podman ps --format 'table {{.Names}}\t{{.Status}}\t{{.Image}}' --filter 'name=superpnj-.*-docker' 2>&1 || FAIL=1

echo "== Postgres 16.15 dockerized (127.0.0.1:5434) =="
/usr/lib/postgresql/16/bin/pg_isready -h 127.0.0.1 -p 5434 || FAIL=1
PGPASSWORD=local-owner-dummy-only psql -h 127.0.0.1 -p 5434 -U superpnj_owner -d superpnj -t \
  -c "SELECT 'tabel=' || count(*) FROM information_schema.tables WHERE table_schema='public';" 2>&1 || FAIL=1

echo "== MinIO 2023-05-04 dockerized (127.0.0.1:9002) =="
curl -s -o /dev/null -w "health/ready: %{http_code}\n" http://127.0.0.1:9002/minio/health/ready
curl -s -o /dev/null -w "console: %{http_code}\n" http://127.0.0.1:9003/ || true

echo "== RAM =="
free -m | head -2
exit "$FAIL"
