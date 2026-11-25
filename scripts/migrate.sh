#!/usr/bin/env bash
# SuperPNJ — scripts/migrate.sh — jalankan skema + migrasi + seed (Sprint 0).
# Dijalankan DI VPS (atau laptop dengan tunnel SSH — JANGAN dari internet).
# Urutan: 001 skema kanonik (29 tabel) -> 002 reservasi/sessions -> seed demo.
# MIGRATION_DATABASE_URL = role superpnj_owner (migrasi saja).
# DATABASE_URL = role superpnj_app (runtime). Keduanya dari .env (JANGAN commit).
set -euo pipefail
cd "$(dirname "$0")/.."

: "${MIGRATION_DATABASE_URL:?Isi MIGRATION_DATABASE_URL di .env (role superpnj_owner)}"
: "${DATABASE_URL:?Isi DATABASE_URL di .env (role superpnj_app)}"

echo "== 1/3 skema kanonik (29 tabel) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/database-schema.sql

echo "== 2/3 migrasi 002 (room_reservations + class_sessions + sessions) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/002-reservations-sessions.sql

echo "== 3/3 seed demo (scripts/seed.sh: seed.sql + hash password demo) =="
./scripts/seed.sh

echo "== Verifikasi =="
psql "$DATABASE_URL" -c "SELECT count(*) AS tabel FROM information_schema.tables WHERE table_schema='public';"
psql "$DATABASE_URL" -c "SELECT email, role_aktif FROM users ORDER BY email;"
echo "Migrasi selesai."
