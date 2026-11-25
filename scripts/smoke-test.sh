#!/usr/bin/env bash
# SuperPNJ — scripts/smoke-test.sh — 7 curl check keamanan.
# Dijalankan SETELAH backend jalan + seed dimuat (Sprint 0 langkah 9+).
# Semua konfigurasi lewat env — JANGAN tulis password/secret di file ini:
#   BASE_URL      (default http://localhost:3000)
#   DEMO_EMAIL    (default mahasiswa@demo.pnj.ac.id — akun seed)
#   DEMO_PASSWORD (kosong = check 2/6/7 dilewati; isi dari .env VPS, bukan repo)
#   DATABASE_URL  (untuk check 4 — role superpnj_app)
# Harapan: 401, 403, 429, error, 404, 409, 415 — berurutan.
# Check yang endpoint-nya BELUM ADA (auth/modul belum dibangun) dilaporkan
# [LEWAT] — bukan [GAGAL] — supaya smoke test tidak merah karena fitur yang
# memang belum dijadwalkan (Sprint 0 langkah 8/9, Sprint 1).
set -u
BASE_URL="${BASE_URL:-http://localhost:3000}"
DEMO_EMAIL="${DEMO_EMAIL:-mahasiswa@demo.pnj.ac.id}"
DEMO_PASSWORD="${DEMO_PASSWORD:-}"
# Fasilitas demo dari db/seed.sql (LAB-TI-01) — untuk check bentrok.
DEMO_FASILITAS_ID="${DEMO_FASILITAS_ID:-66666666-6666-4666-8666-666666666666}"
FAIL=0
COOKIE_JAR="$(mktemp /tmp/superpnj-smoke-cookie.XXXXXX)"
trap 'rm -f "$COOKIE_JAR" /tmp/superpnj-fake.png' EXIT

check() { # check <nama> <kode-harapan> <kode-aktual>
  if [ "$2" = "$3" ]; then printf '  [LOLOS] %s -> %s\n' "$1" "$3";
  else printf '  [GAGAL] %s -> %s (harap %s)\n' "$1" "$3" "$2"; FAIL=1; fi
}
skip() { printf '  [LEWAT] %s — %s\n' "$1" "$2"; }

# login_demo: login sebagai DEMO_EMAIL; 0 bila sesi didapat, 1 bila tidak.
login_demo() {
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' -c "$COOKIE_JAR" -X POST "$BASE_URL/api/v1/auth/login" \
    -H 'Content-Type: application/json' -d "{\"email\":\"$DEMO_EMAIL\",\"password\":\"$DEMO_PASSWORD\"}")
  [ "$code" = 200 ] || [ "$code" = 201 ]
}

echo "== SuperPNJ — smoke test keamanan (7 check) =="
echo "BASE_URL: $BASE_URL"

# Preflight: backend harus menjawab /health dulu; bila tidak, semua check percuma.
HEALTH=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE_URL/api/v1/health" || echo 000)
if [ "$HEALTH" != 200 ]; then
  echo "  [GAGAL] Backend tidak menjawab GET /api/v1/health (HTTP $HEALTH) — jalankan backend dulu"
  exit 1
fi

# 1. Tanpa token -> 401 (GET /api/v1/admin/metrics — Super Admin saja)
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$BASE_URL/api/v1/admin/metrics")
if [ "$CODE" = 404 ]; then skip "1. Tanpa token -> 401" "route /api/v1/admin/metrics belum ada (Sprint 0 langkah 9)";
else check "1. Tanpa token -> 401" 401 "$CODE"; fi

# 2. Role salah -> 403 (login demo mahasiswa, lalu akses route Super Admin)
if [ -z "$DEMO_PASSWORD" ]; then
  skip "2. Role salah -> 403" "isi DEMO_PASSWORD dulu"
elif ! login_demo; then
  # Bedakan: route belum ada (404 saat login) vs kredensial belum siap.
  PROBE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE_URL/api/v1/auth/login" \
    -H 'Content-Type: application/json' -d '{"email":"x@demo.pnj.ac.id","password":"x"}')
  if [ "$PROBE" = 404 ]; then skip "2. Role salah -> 403" "route POST /api/v1/auth/login belum ada (Sprint 0 langkah 8)";
  else skip "2. Role salah -> 403" "login demo gagal (HTTP $PROBE) — seed/password demo belum siap"; fi
else
  CODE=$(curl -s -o /dev/null -w '%{http_code}' -b "$COOKIE_JAR" "$BASE_URL/api/v1/admin/metrics")
  if [ "$CODE" = 404 ]; then skip "2. Role salah -> 403" "route /api/v1/admin/metrics belum ada (Sprint 0 langkah 9)";
  else check "2. Role salah -> 403" 403 "$CODE"; fi
fi

# 3. 5x login salah -> 429 (lockout 15 menit, panduan langkah 8)
PROBE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE_URL/api/v1/auth/login" \
  -H 'Content-Type: application/json' -d '{"email":"lock-test@demo.pnj.ac.id","password":"salah"}')
if [ "$PROBE" = 404 ]; then
  skip "3. Login ke-6 setelah 5x salah -> 429" "route POST /api/v1/auth/login belum ada (Sprint 0 langkah 8)"
else
  for _ in 2 3 4 5; do
    curl -s -o /dev/null -X POST "$BASE_URL/api/v1/auth/login" \
      -H 'Content-Type: application/json' -d '{"email":"lock-test@demo.pnj.ac.id","password":"salah"}'
  done
  CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE_URL/api/v1/auth/login" \
    -H 'Content-Type: application/json' -d '{"email":"lock-test@demo.pnj.ac.id","password":"salah"}')
  check "3. Login ke-6 setelah 5x salah -> 429" 429 "$CODE"
fi

# 4. UPDATE audit_log sebagai superpnj_app -> error (REVOKE, BUKAN trigger).
#    Kolom kanonik `aksi` (bukan `action` — skema memakai nama Indonesia;
#    dengan kolom yang salah, psql gagal "column does not exist" dan check
#    LOLOS untuk alasan yang salah). WHERE false dipertahankan: UPDATE tidak
#    menyentuh baris apa pun, jadi trigger immutable TIDAK PERNAH menyala —
#    yang diuji HANYA REVOKE (penolakan di level statement). Bila REVOKE
#    belum ada di skema (catatan: saat ini BELUM ada — lihat
#    apps/backend/src/core/audit.ts butir (c)), check ini GAGAL dengan benar
#    sampai pemilik skema menambahkannya; trigger tetap jadi satu-satunya
#    lapis sampai saat itu.
if [ -n "${DATABASE_URL:-}" ]; then
  if psql "$DATABASE_URL" -c "UPDATE audit_log SET aksi='x' WHERE false;" 2>&1 | grep -qi "error\|permission\|append-only"; then
    echo "  [LOLOS] 4. UPDATE audit_log ditolak"
  else
    echo "  [GAGAL] 4. UPDATE audit_log TIDAK ditolak — cek trigger + REVOKE"
    FAIL=1
  fi
else
  skip "4. UPDATE audit_log ditolak" "isi DATABASE_URL dulu"
fi

# 5. Reset tanpa key -> 404 (route sengaja disembunyikan — SEC-09)
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE_URL/api/v1/admin/seed/reset")
check "5. Reset tanpa key -> 404" 404 "$CODE"
# 5b. Reset dengan key salah -> 404 (bukan 403 — jangan bocorkan keberadaan route)
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE_URL/api/v1/admin/seed/reset" -H 'X-Api-Key: kunci-salah')
check "5b. Reset key salah -> 404" 404 "$CODE"

# 6. Booking bentrok -> 409 (POST /api/v1/peminjaman 2x slot sama — P0-04)
#    Booking pertama yang LOLOS tetap tersimpan di DB demo (dihapus via seed/reset).
if [ -z "$DEMO_PASSWORD" ]; then
  skip "6. Booking bentrok -> 409" "isi DEMO_PASSWORD dulu"
elif ! login_demo; then
  skip "6. Booking bentrok -> 409" "login demo gagal — seed/password demo belum siap"
else
  TANGGAL="$(date -d 'tomorrow' +%F)"
  BODY="{\"fasilitas_id\":\"$DEMO_FASILITAS_ID\",\"tanggal\":\"$TANGGAL\",\"jam_mulai\":\"10:00\",\"jam_selesai\":\"12:00\",\"keperluan\":\"smoke-test bentrok\"}"
  CODE1=$(curl -s -o /dev/null -w '%{http_code}' -b "$COOKIE_JAR" -X POST "$BASE_URL/api/v1/peminjaman" \
    -H 'Content-Type: application/json' -H "Idempotency-Key: smoke-1-$RANDOM-$RANDOM" -d "$BODY")
  if [ "$CODE1" = 404 ]; then
    skip "6. Booking bentrok -> 409" "route POST /api/v1/peminjaman belum ada (Sprint 1, Modul Facility)"
  elif [ "$CODE1" != 201 ]; then
    echo "  [GAGAL] 6. Booking pertama -> $CODE1 (harap 201)"
    FAIL=1
  else
    CODE=$(curl -s -o /dev/null -w '%{http_code}' -b "$COOKIE_JAR" -X POST "$BASE_URL/api/v1/peminjaman" \
      -H 'Content-Type: application/json' -H "Idempotency-Key: smoke-2-$RANDOM-$RANDOM" -d "$BODY")
    check "6. Booking bentrok kedua -> 409" 409 "$CODE"
  fi
fi

# 7. File .exe yang dinamai .png -> 415 (magic bytes, J-08; POST /api/v1/uploads)
if [ -z "$DEMO_PASSWORD" ]; then
  skip "7. Upload .exe->.png -> 415" "isi DEMO_PASSWORD dulu"
elif ! login_demo; then
  skip "7. Upload .exe->.png -> 415" "login demo gagal — seed/password demo belum siap"
else
  printf 'MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff' > /tmp/superpnj-fake.png
  CODE=$(curl -s -o /dev/null -w '%{http_code}' -b "$COOKIE_JAR" -X POST "$BASE_URL/api/v1/uploads" \
    -F "file=@/tmp/superpnj-fake.png;filename=foto.png;type=image/png")
  if [ "$CODE" = 404 ]; then
    skip "7. Upload .exe->.png -> 415" "route POST /api/v1/uploads belum ada (Sprint 1, Modul Complaint)"
  else
    check "7. Upload .exe->.png -> 415" 415 "$CODE"
  fi
fi

echo "== Smoke test selesai: $([ "$FAIL" = 0 ] && echo 'SEMUA CHECK YANG BISA DIJALANKAN LOLOS' || echo 'ADA CHECK GAGAL') =="
exit "$FAIL"
