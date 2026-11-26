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
echo "  (laporan: service Modul C selesai Sprint 1 — harap 200 + envelope data)"
CODE=$(curl -s -o /tmp/e2e-lap.json -w '%{http_code}' -H "$AUTH_HEADER" "$BASE_URL/api/v1/laporan")
check "Complaint GET /api/v1/laporan" 200 "$CODE"
body_has "body laporan berisi data" "$(cat /tmp/e2e-lap.json)" '"data"'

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

echo "== (j) Check-in QR tanpa event id (alias E09, Sprint 1) =="
# Alur: login panitia -> buat event BERLANGSUNG (jendela -1j..+2j, dijepit
# satu hari kalender WIB seperti windowSatuHari di test) -> publish ->
# daftar sebagai mahasiswa -> ambil token QR sebagai panitia -> check-in
# via /api/v1/attendance/checkin sebagai mahasiswa -> 200, lalu ulangi -> 409.
PANITIA_EMAIL="${PANITIA_EMAIL:-panitia@demo.pnj.ac.id}"
PANITIA_PASSWORD="${PANITIA_PASSWORD:-Demo1234!}"
PANITIA_HEADERS=$(curl -s -D - -o /tmp/e2e-login-panitia.json -w '%{http_code}' -X POST "$BASE_URL/api/v1/auth/login" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$PANITIA_EMAIL\",\"password\":\"$PANITIA_PASSWORD\"}")
PANITIA_CODE=$(printf '%s' "$PANITIA_HEADERS" | tail -n 1)
check "POST /api/v1/auth/login (panitia)" 200 "$PANITIA_CODE"
PANITIA_TOKEN=$(printf '%s' "$PANITIA_HEADERS" | grep -i '^set-cookie:' | grep -o '__Host-sid=[^;]*' | cut -d= -f2 | head -n 1)
PANITIA_HEADER="Cookie: __Host-sid=$PANITIA_TOKEN"
TODAY=$(TZ=Asia/Jakarta date +%F)
START_D=$(TZ=Asia/Jakarta date -d '-1 hour' +%F); JM=$(TZ=Asia/Jakarta date -d '-1 hour' +%H:%M)
END_D=$(TZ=Asia/Jakarta date -d '+2 hours' +%F); JS=$(TZ=Asia/Jakarta date -d '+2 hours' +%H:%M)
[ "$START_D" = "$TODAY" ] || JM="00:00"
[ "$END_D" = "$TODAY" ] || JS="23:59"
CODE=$(curl -s -o /tmp/e2e-ev-create.json -w '%{http_code}' -X POST "$BASE_URL/api/v1/events" \
  -H "$PANITIA_HEADER" -H 'Content-Type: application/json' \
  -d "{\"judul\":\"Event Uji Check-in $(date +%s)\",\"deskripsi\":\"Event untuk endpoint-test check-in\",\"tanggal\":\"$TODAY\",\"jam_mulai\":\"$JM\",\"jam_selesai\":\"$JS\",\"kuota\":10}")
check "POST /api/v1/events (panitia, berlangsung)" 201 "$CODE"
EVENT_ID=$(grep -o '"id":"[^"]*"' /tmp/e2e-ev-create.json | head -n 1 | cut -d'"' -f4)
if [ -n "$EVENT_ID" ]; then pass "event id terbaca: $EVENT_ID"; else fail "event id TIDAK terbaca dari respons"; fi
CODE=$(curl -s -o /tmp/e2e-ev-pub.json -w '%{http_code}' -X POST "$BASE_URL/api/v1/events/$EVENT_ID/publish" -H "$PANITIA_HEADER")
check "POST /api/v1/events/:id/publish" 200 "$CODE"
CODE=$(curl -s -o /tmp/e2e-ev-reg.json -w '%{http_code}' -X POST "$BASE_URL/api/v1/events/$EVENT_ID/registrasi" -H "$AUTH_HEADER")
check "POST /api/v1/events/:id/registrasi (mahasiswa)" 201 "$CODE"
CODE=$(curl -s -o /tmp/e2e-qr.json -w '%{http_code}' -H "$PANITIA_HEADER" "$BASE_URL/api/v1/events/$EVENT_ID/qr-token")
check "GET /api/v1/events/:id/qr-token (panitia)" 200 "$CODE"
QR_TOKEN=$(grep -o '"token":"[^"]*"' /tmp/e2e-qr.json | head -n 1 | cut -d'"' -f4)
if [ -n "$QR_TOKEN" ]; then pass "token QR terbaca"; else fail "token QR TIDAK terbaca dari respons"; fi
CODE=$(curl -s -o /tmp/e2e-checkin.json -w '%{http_code}' -X POST "$BASE_URL/api/v1/attendance/checkin" \
  -H "$AUTH_HEADER" -H 'Content-Type: application/json' \
  -d "{\"token_qr\":\"$QR_TOKEN\"}")
check "POST /api/v1/attendance/checkin (token_qr valid)" 200 "$CODE"
body_has "body check-in bermetode qr_scan" "$(cat /tmp/e2e-checkin.json)" 'qr_scan'
CODE=$(curl -s -o /tmp/e2e-checkin2.json -w '%{http_code}' -X POST "$BASE_URL/api/v1/attendance/checkin" \
  -H "$AUTH_HEADER" -H 'Content-Type: application/json' \
  -d "{\"token_qr\":\"$QR_TOKEN\"}")
check "POST /api/v1/attendance/checkin kedua (duplikat)" 409 "$CODE"
body_has "body check-in kedua berkode DUPLICATE" "$(cat /tmp/e2e-checkin2.json)" 'DUPLICATE'

echo "== Endpoint test selesai: $([ "$FAIL" = 0 ] && echo 'SEMUA CHECK LOLOS' || echo 'ADA CHECK GAGAL') =="
exit "$FAIL"
