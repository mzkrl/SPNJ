#!/usr/bin/env bash
# SuperPNJ — scripts/endpoint-test.sh — test ENDPOINT BENERAN (HTTP via curl).
# BUKAN app.handle in-process: skrip ini menembak http://127.0.0.1:3000 yang
# sedang jalan (via PM2 / bun start), memakai cookie sesi sungguhan.
# Pakai: bash scripts/endpoint-test.sh  (dari root sprint0/)
# Prasyarat: Postgres dockerized :5434 + MinIO dockerized :9002 jalan,
#   migrasi + seed sudah dijalankan (8 akun demo, password Demo1234!).
#   Bila server belum jalan, skrip mencoba `pm2 start ecosystem.config.cjs`.
set -u
cd "$(dirname "$0")/.."

BASE_URL="${BASE_URL:-http://127.0.0.1:3000}"
DEMO_EMAIL="${DEMO_EMAIL:-mahasiswa@demo.pnj.ac.id}"
DEMO_PASSWORD="${DEMO_PASSWORD:-Demo1234!}"
FAIL=0
JAR="$(mktemp)"
trap 'rm -f "$JAR"' EXIT

pass() { printf '  [LOLOS] %s\n' "$1"; }
fail() { printf '  [GAGAL] %s\n' "$1"; FAIL=1; }
check() { # check <nama> <kode-harapan> <kode-aktual> [catatan]
  if [ "$2" = "$3" ]; then pass "$1 ($3)"; else fail "$1 — harap $2, dapat $3${4:+ ($4)}"; fi
}
body_has() { # body_has <nama> <body> <pola>
  if printf '%s' "$2" | grep -q "$3"; then pass "$1"; else fail "$1 — pola '$3' tidak ada di body: $(printf '%s' "$2" | head -c 200)"; fi
}

echo "== 0. Server harus jalan =="
if ! curl -fsS --max-time 3 "$BASE_URL/api/v1/health" >/dev/null 2>&1; then
  echo "  Server belum jalan — mencoba pm2 start ecosystem.config.cjs ..."
  if command -v pm2 >/dev/null 2>&1; then
    pm2 start ecosystem.config.cjs >/dev/null 2>&1 || true
  fi
  for _ in $(seq 1 30); do
    curl -fsS --max-time 3 "$BASE_URL/api/v1/health" >/dev/null 2>&1 && break
    sleep 1
  done
fi
curl -fsS --max-time 5 "$BASE_URL/api/v1/health" >/dev/null 2>&1 \
  && pass "server jalan: GET /api/v1/health 200" \
  || { fail "server TIDAK jalan di $BASE_URL (nyalakan dulu: bun run start:pm2)"; exit 1; }

echo "== (a) GET /api/v1/health 200 =="
CODE=$(curl -s -o /tmp/e2e-health.json -w '%{http_code}' "$BASE_URL/api/v1/health")
check "GET /api/v1/health" 200 "$CODE"

echo "== (b) GET /openapi/json 200 =="
# KOREKSI: spec OpenAPI ada di /openapi/json (bukan /api/v1/openapi/json) —
# openapi() dipasang dengan path '/openapi' di app.ts.
CODE=$(curl -s -o /tmp/e2e-openapi.json -w '%{http_code}' "$BASE_URL/openapi/json")
check "GET /openapi/json" 200 "$CODE"
body_has "spec berisi paths" "$(cat /tmp/e2e-openapi.json)" '"paths"'

echo "== (c) Route terproteksi tanpa token -> 401 =="
CODE=$(curl -s -o /tmp/e2e-401.json -w '%{http_code}' "$BASE_URL/api/v1/fasilitas")
check "GET /api/v1/fasilitas tanpa cookie" 401 "$CODE"
body_has "body 401 berkode UNAUTHORIZED" "$(cat /tmp/e2e-401.json)" 'UNAUTHORIZED'

echo "== (d) POST /api/v1/auth/login (akun demo) -> 200 + cookie __Host-sid =="
# Cookie __Host-sid diset Secure+HttpOnly — curl TIDAK mengirim cookie Secure
# lewat HTTP polos dari jar, jadi token diambil dari header Set-Cookie dan
# dikirim manual sebagai header Cookie di check-check berikut.
LOGIN_HEADERS=$(curl -s -D - -o /tmp/e2e-login.json -w '%{http_code}' -X POST "$BASE_URL/api/v1/auth/login" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$DEMO_EMAIL\",\"password\":\"$DEMO_PASSWORD\"}")
LOGIN_CODE=$(printf '%s' "$LOGIN_HEADERS" | tail -n 1)
check "POST /api/v1/auth/login" 200 "$LOGIN_CODE"
TOKEN=$(printf '%s' "$LOGIN_HEADERS" | grep -i '^set-cookie:' | grep -o '__Host-sid=[^;]*' | cut -d= -f2 | head -n 1)
if [ -n "$TOKEN" ]; then pass "cookie __Host-sid ter-set"; else fail "cookie __Host-sid TIDAK ada di Set-Cookie"; fi
body_has "body login berisi user + role_aktif" "$(cat /tmp/e2e-login.json)" 'role_aktif'
AUTH_HEADER="Cookie: __Host-sid=$TOKEN"

echo "== (e0) GET /api/v1/auth/me dengan cookie -> 200 =="
CODE=$(curl -s -o /tmp/e2e-me.json -w '%{http_code}' -H "$AUTH_HEADER" "$BASE_URL/api/v1/auth/me")
check "GET /api/v1/auth/me" 200 "$CODE"

echo "== (e) Satu endpoint per modul dengan cookie -> 200 =="
CODE=$(curl -s -o /tmp/e2e-ak.json -w '%{http_code}' -H "$AUTH_HEADER" "$BASE_URL/api/v1/jadwal-kuliah")
check "Akademik GET /api/v1/jadwal-kuliah" 200 "$CODE"
CODE=$(curl -s -o /tmp/e2e-fa.json -w '%{http_code}' -H "$AUTH_HEADER" "$BASE_URL/api/v1/fasilitas")
check "Facility GET /api/v1/fasilitas" 200 "$CODE"
CODE=$(curl -s -o /tmp/e2e-ev.json -w '%{http_code}' -H "$AUTH_HEADER" "$BASE_URL/api/v1/events")
check "Event GET /api/v1/events" 200 "$CODE"
CODE=$(curl -s -o /tmp/e2e-org.json -w '%{http_code}' -H "$AUTH_HEADER" "$BASE_URL/api/v1/organisasi")
check "Organization GET /api/v1/organisasi" 200 "$CODE"
echo "  (laporan: service masih STUB Sprint 1 — harap 500 INTERNAL_ERROR, bukan 200)"
CODE=$(curl -s -o /tmp/e2e-lap.json -w '%{http_code}' -H "$AUTH_HEADER" "$BASE_URL/api/v1/laporan")
check "Complaint GET /api/v1/laporan (stub -> 500)" 500 "$CODE"
body_has "body laporan berkode INTERNAL_ERROR" "$(cat /tmp/e2e-lap.json)" 'INTERNAL_ERROR'

echo "== (f) Role salah -> 403 =="
CODE=$(curl -s -o /tmp/e2e-403.json -w '%{http_code}' -H "$AUTH_HEADER" "$BASE_URL/api/v1/audit-log")
check "GET /api/v1/audit-log sebagai mahasiswa" 403 "$CODE"
body_has "body 403 berkode FORBIDDEN" "$(cat /tmp/e2e-403.json)" 'FORBIDDEN'

echo "== (g) POST seed-reset tanpa X-Api-Key -> 404 =="
CODE=$(curl -s -o /tmp/e2e-seed.json -w '%{http_code}' -X POST "$BASE_URL/api/v1/admin/seed/reset" -H 'Content-Type: application/json' -d '{}')
check "POST /api/v1/admin/seed/reset tanpa key" 404 "$CODE"

echo "== (h) Route tak dikenal -> 404 bentuk OpenAPI §1.4 =="
CODE=$(curl -s -o /tmp/e2e-404.json -w '%{http_code}' "$BASE_URL/api/v1/tidak-ada")
check "GET /api/v1/tidak-ada" 404 "$CODE"
body_has "body 404 punya error.code" "$(cat /tmp/e2e-404.json)" '"code"'
body_has "body 404 punya request_id top-level" "$(cat /tmp/e2e-404.json)" '"request_id"'

echo "== (i) Booking bentrok via endpoint facility -> 409 =="
# Seed: Aula 77777777-7777-4777-8777-777777777777, 2026-11-28 13:00-15:00 (disetujui).
# Ajukan 13:30-14:30 di slot yang sama sebagai mahasiswa -> harus 409.
CODE=$(curl -s -o /tmp/e2e-409.json -w '%{http_code}' -X POST "$BASE_URL/api/v1/peminjaman" \
  -H "$AUTH_HEADER" -H 'Content-Type: application/json' \
  -d '{"fasilitas_id":"77777777-7777-4777-8777-777777777777","tanggal":"2026-11-28","jam_mulai":"13:30","jam_selesai":"14:30","keperluan":"Uji bentrok endpoint-test","jumlah_orang":5}')
check "POST /api/v1/peminjaman tumpang tindih" 409 "$CODE"
body_has "body 409 menyebut konflik" "$(cat /tmp/e2e-409.json)" 'CONFLICT'

echo "== Endpoint test selesai: $([ "$FAIL" = 0 ] && echo 'SEMUA CHECK LOLOS' || echo 'ADA CHECK GAGAL') =="
exit "$FAIL"
