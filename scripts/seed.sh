#!/usr/bin/env bash
# SuperPNJ — scripts/seed.sh — jalankan db/seed.sql + hash password demo.
# Dijalankan DI VPS (atau laptop dengan tunnel SSH — JANGAN dari internet).
# Urutan: 1) psql db/seed.sql (password masih PLACEHOLDER), 2) hash password
# demo via bun scripts/hash-demo-passwords.ts, 3) UPDATE users dengan hash
# bcrypt cost 10 ASLI. Hash TIDAK PERNAH ditulis ke file / repo — dibuat
# saat seed dijalankan, langsung masuk ke database.
#
# Password demo default: 'Demo1234!' (semua akun demo). Ubah lewat env:
#   DEMO_PASSWORD='<password-demo-min-8-karakter>' ./scripts/seed.sh
# Akun demo diumumkan ke juri hanya saat demo; ganti password demo sebelum
# final bila perlu (security.md §6.3). JANGAN pakai password akun pribadi.
#
# DATABASE_URL = role superpnj_app (runtime). Dari .env (JANGAN commit).
set -euo pipefail
cd "$(dirname "$0")/.."

: "${DATABASE_URL:?Isi DATABASE_URL di .env (role superpnj_app)}"
command -v psql >/dev/null || { echo "psql tidak ditemukan — instal postgresql-client dulu." >&2; exit 1; }
command -v bun >/dev/null || { echo "bun tidak ditemukan — hash password demo butuh bun (scripts/hash-demo-passwords.ts)." >&2; exit 1; }

DEMO_PASSWORD="${DEMO_PASSWORD:-Demo1234!}"
if [ "${#DEMO_PASSWORD}" -lt 8 ]; then
  echo "DEMO_PASSWORD minimal 8 karakter." >&2
  exit 1
fi

echo "== 1/3 seed demo (db/seed.sql) =="
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/seed.sql

echo "== 2/3 hash password demo (bcrypt cost 10, dibuat saat ini — tidak disimpan ke file) =="
HASH="$(bun scripts/hash-demo-passwords.ts "$DEMO_PASSWORD" | head -n 1)"
if [ -z "$HASH" ]; then
  echo "Gagal membuat hash password demo." >&2
  exit 1
fi

echo "== 3/3 UPDATE users SET password_hash = <hash> =="
# psql 16 TIDAK menginterpolasi variabel -v lewat `-c` (syntax error di
# ':hash') — interpolasi hanya jalan lewat stdin/heredoc (diperbaiki
# rekonsiliasi 25 Nov 2026; lihat local/README-LOCAL.md §6 butir 2).
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v hash="$HASH" <<'SQL'
UPDATE users SET password_hash = :'hash' WHERE password_hash = 'REPLACE_ME_IN_SPRINT_0';
SQL

echo "== Verifikasi =="
psql "$DATABASE_URL" -c "SELECT email, role_aktif FROM users ORDER BY email;"
REMAINING="$(psql "$DATABASE_URL" -tA -c "SELECT count(*) FROM users WHERE password_hash = 'REPLACE_ME_IN_SPRINT_0';")"
if [ "$REMAINING" != "0" ]; then
  echo "PERINGATAN: masih ada $REMAINING akun demo dengan password PLACEHOLDER." >&2
  exit 1
fi
echo "Seed selesai — semua akun demo bisa login."
