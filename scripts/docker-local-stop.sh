#!/usr/bin/env bash
# SuperPNJ — scripts/docker-local-stop.sh — matikan Postgres + MinIO DOCKERIZED.
# Hanya mematikan container dockerized (:5434/:9002). Stack BINARY lokal
# (:5433/:9000) TIDAK disentuh. Volume named (data) TIDAK dihapus — hapus
# manual bila mau reset total: `podman volume rm superpnj-pgdata-docker
# superpnj-minio-data-docker`.
set -u
podman() { command podman --storage-driver vfs --cgroup-manager cgroupfs --runtime /usr/bin/crun "$@"; }
podman rm -f superpnj-pg-docker superpnj-minio-docker 2>&1 | tail -2
echo "Stack dockerized dimatikan (data di volume tetap ada)."
