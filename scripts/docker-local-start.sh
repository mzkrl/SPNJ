#!/usr/bin/env bash
# SuperPNJ — scripts/docker-local-start.sh — nyalakan Postgres + MinIO DOCKERIZED (lokal).
# Memakai `podman run` (bukan `docker compose up`): di VM ini dockerd TIDAK
# BISA start container (runc setns ditolak di user namespace; bridge juga
# mati karena iptables ditolak). Yang terbukti jalan: Podman + crun +
# cgroupfs + storage vfs + --network host (lihat local/README-DOCKER.md).
# Deklarasi setara compose: local/docker-compose.local.yml.
# Port: Postgres :5434, MinIO API :9002, console :9003.
# Semua nilai DUMMY LOKAL — bukan credential VPS/produksi.
set -u
cd "$(dirname "$0")/.."
ROOT="$PWD"

podman() { command podman --storage-driver vfs --cgroup-manager cgroupfs --runtime /usr/bin/crun "$@"; }

echo "== 1/2 Postgres 16.15 dockerized (127.0.0.1:5434) =="
if /usr/lib/postgresql/16/bin/pg_isready -h 127.0.0.1 -p 5434 >/dev/null 2>&1; then
  echo "Postgres dockerized sudah jalan."
else
  podman rm -f superpnj-pg-docker >/dev/null 2>&1 || true
  podman run -d --name superpnj-pg-docker --network host \
    -e POSTGRES_USER=postgres \
    -e POSTGRES_PASSWORD=local-postgres-dummy-only \
    -e POSTGRES_DB=superpnj \
    -v superpnj-pgdata-docker:/var/lib/postgresql/data \
    docker.io/library/postgres:16.15 \
    postgres -p 5434 -c shared_buffers=128MB -c work_mem=4MB \
    -c max_connections=30 -c listen_addresses=127.0.0.1
  for _ in $(seq 1 30); do
    /usr/lib/postgresql/16/bin/pg_isready -h 127.0.0.1 -p 5434 >/dev/null 2>&1 && break
    sleep 1
  done
  /usr/lib/postgresql/16/bin/pg_isready -h 127.0.0.1 -p 5434 || { echo "Postgres dockerized GAGAL start."; podman logs superpnj-pg-docker 2>&1 | tail -20; exit 1; }
  echo "Postgres dockerized OK: 127.0.0.1:5434"
fi

echo "== 2/2 MinIO RELEASE.2023-05-04T21-44-30Z dockerized (:9002, console :9003) =="
if curl -fsS http://127.0.0.1:9002/minio/health/ready >/dev/null 2>&1; then
  echo "MinIO dockerized sudah jalan."
else
  podman rm -f superpnj-minio-docker >/dev/null 2>&1 || true
  # TANPA env MINIO_ROOT_USER/PASSWORD — rilis lama memakai default minioadmin/minioadmin.
  podman run -d --name superpnj-minio-docker --network host \
    -v superpnj-minio-data-docker:/data \
    localhost/superpnj/minio:RELEASE.2023-05-04T21-44-30Z \
    server /data --address :9002 --console-address :9003
  for _ in $(seq 1 30); do
    curl -fsS http://127.0.0.1:9002/minio/health/ready >/dev/null 2>&1 && break
    sleep 1
  done
  curl -fsS http://127.0.0.1:9002/minio/health/ready >/dev/null && echo "MinIO dockerized ready (200)." || { echo "MinIO dockerized GAGAL start."; podman logs superpnj-minio-docker 2>&1 | tail -20; exit 1; }
fi

echo "== Stack dockerized jalan. Cek: bash scripts/docker-local-status.sh =="
echo "   Postgres :5434 | MinIO API :9002 | MinIO console :9003"
