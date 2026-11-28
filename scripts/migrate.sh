#!/usr/bin/env bash
# SuperPNJ — scripts/migrate.sh — jalankan skema + migrasi + seed (Sprint 0).
# Dijalankan DI VPS (atau laptop dengan tunnel SSH — JANGAN dari internet).
# Urutan: 001 skema kanonik (29 tabel) -> 002 reservasi/sessions ->
# 003 login-throttle -> 004 idempotency_keys -> 005 library -> 006 academia ->
# 007 repository -> 008 elearning -> 009 api-keys -> 010 surat ->
# 011 beasiswa -> 012 dokumen -> 013 api-access-logs ->
# 014 audit-log nullable actor -> 015 audit-log no-truncate ->
# 016 audit-log no-truncate (cabut pengecualian owner, putaran 7) ->
# 017 maintenance EXCLUDE + satu token QR aktif (putaran 10) ->
# 018 hash SHA-256 token QR + kode verifikasi sertifikat (putaran 12) -> seed demo.
# (Wiring Fase 1, 28 Nov 2026: penomoran dirapikan — sebelumnya 1/8…5/8 lalu
# 6/9…9/9, tidak konsisten.)
# MIGRATION_DATABASE_URL = role superpnj_owner (migrasi saja).
# DATABASE_URL = role superpnj_app (runtime). Keduanya dari .env (JANGAN commit).
set -euo pipefail
cd "$(dirname "$0")/.."

: "${MIGRATION_DATABASE_URL:?Isi MIGRATION_DATABASE_URL di .env (role superpnj_owner)}"
: "${DATABASE_URL:?Isi DATABASE_URL di .env (role superpnj_app)}"

echo "== 1/19 skema kanonik (29 tabel) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/database-schema.sql

echo "== 2/19 migrasi 002 (room_reservations + class_sessions + sessions) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/002-reservations-sessions.sql

echo "== 3/19 migrasi 003 (login-throttle) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/003-login-throttle.sql

echo "== 4/19 migrasi 004 (idempotency_keys) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/004-idempotency-keys.sql

echo "== 5/19 migrasi 005 (library: buku + peminjaman_buku + usulan_buku) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/005-library.sql

echo "== 6/19 migrasi 006 (academia: presensi + nilai + edom + wisuda) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/006-academia.sql

echo "== 7/19 migrasi 007 (repository: karya_ilmiah) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/007-repository.sql
echo "== 8/19 migrasi 008 (elearning: kursus + materi_kursus + kuis + soal_kuis + percobaan_kuis + lab + pengumpulan_lab) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/008-elearning.sql

echo "== 9/19 migrasi 009 (api-keys: api_keys) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/009-api-keys.sql

echo "== 10/19 migrasi 010 (surat: surat_keterangan) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/010-surat.sql

echo "== 11/19 migrasi 011 (beasiswa: beasiswa + pengajuan_beasiswa) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/011-beasiswa.sql

echo "== 12/19 migrasi 012 (dokumen: dokumen) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/012-dokumen.sql

echo "== 13/19 migrasi 013 (api-access-logs: api_access_logs) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/013-api-access-logs.sql

echo "== 14/19 migrasi 014 (audit-log: aktor_id/entitas_id nullable + lepas FK) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/014-audit-log-nullable-actor.sql

echo "== 15/19 migrasi 015 (audit-log: blokir TRUNCATE + cabut hak mutasi peran app) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/015-audit-log-no-truncate.sql

echo "== 16/19 migrasi 016 (audit-log: cabut pengecualian owner dari penolak TRUNCATE, putaran 7) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/016-audit-log-no-truncate-owner.sql

echo "== 17/19 migrasi 017 (maintenance EXCLUDE tumpang tindih + satu token QR aktif per event, putaran 10) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/017-maintenance-exclude-qr-aktif.sql

echo "== 18/19 migrasi 018 (hash SHA-256 token QR + kode verifikasi sertifikat, putaran 12) =="
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/018-qr-token-sertifikat-hash.sql

echo "== 19/19 seed demo (scripts/seed.sh: seed.sql + hash password demo) =="
./scripts/seed.sh

echo "== Verifikasi =="
psql "$DATABASE_URL" -c "SELECT count(*) AS tabel FROM information_schema.tables WHERE table_schema='public';"
psql "$DATABASE_URL" -c "SELECT email, role_aktif FROM users ORDER BY email;"
echo "Migrasi selesai."
