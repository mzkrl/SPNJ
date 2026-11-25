#!/usr/bin/env bash
# SuperPNJ — scripts/spike-test.sh — spike test E-01–E-08 (go/no-go Sprint 0).
# Dijalankan DI VPS, di root repo, SETELAH `bun install` + `cp .env.example .env`
# + database `superpnj` + user `superpnj_app`/`superpnj_owner` + bucket dibuat.
# Total timebox: 90 menit (gates 45 menit di bawah + buffer). Bila SATU gate
# gagal dan tidak bisa diperbaiki dalam timebox -> Plan B (tech-stack-v2 §5.2),
# tenggat fallback keras: Kamis 26 Nov 12.00 WIB.
# Variabel: BASE_URL (default http://localhost:3000), DB_URL (DATABASE_URL).
set -u
set -o pipefail
# .env lokal (DATABASE_URL dll.) — bash TIDAK memuat .env otomatis (Bun iya),
# jadi muat di sini supaya psql Gate 2 memakai URL yang sama dengan backend
# (diperbaiki 25 Nov 2026: sebelumnya DATABASE_URL unset -> fallback :5432).
set -a
[ -f .env ] && source .env
set +a
BASE_URL="${BASE_URL:-http://localhost:3000}"
FAIL=0
pass() { printf '  [LOLOS] %s\n' "$1"; }
fail() { printf '  [GAGAL] %s\n' "$1"; FAIL=1; }
gate() { echo "== GATE $1 — $2 =="; }

# ---------- GATE 1 (5 mnt) — Boot & plugin matrix ----------
gate 1 "Boot & plugin matrix (E-01, E-07, S-1, S-2, S-4)"
echo "Bun: $(bun --version)"
bun -e 'import { Elysia } from "elysia"; console.log("elysia OK")' || fail "import elysia"
# Verifikasi 60 detik hook prefix on* (D-1):
# .d.ts hook ada di base.d.ts (BUKAN index.d.ts — diperbaiki 25 Nov 2026).
HOOKS=$(grep -oE "on[A-Z][A-Za-z]+" apps/backend/node_modules/elysia/dist/base.d.ts 2>/dev/null | sort -u | tr '\n' ' ')
echo "Hook on* di base.d.ts: $HOOKS"
echo "$HOOKS" | grep -q "onBeforeHandle" && pass "hook onBeforeHandle ada" || fail "hook onBeforeHandle TIDAK ada di base.d.ts"
echo "$HOOKS" | grep -q "onError" && pass "hook onError ada" || fail "hook onError TIDAK ada di base.d.ts"
# Metode 1.x `app.beforeHandle(` (tanpa prefix) TIDAK BOLEH ada sebagai
# deklarasi metode — `beforeHandle` sebagai KUNCI objek hook (macro/route)
# tetap ada di tipe dan BUKAN masalah, jadi cek pola deklarasi metode saja.
if grep -qE "^\s*beforeHandle\(" apps/backend/node_modules/elysia/dist/base.d.ts; then fail "metode tanpa prefix 'beforeHandle' masih ada — JANGAN pakai"; else pass "tidak ada metode tanpa prefix"; fi
# Probe runtime tanpa buka port (app.handle) — dijalankan DARI apps/backend
# (diperbaiki 25 Nov 2026: `bun -e` dari root tidak me-resolve 'elysia').
(cd apps/backend && bun -e '
import { Elysia } from "elysia";
const app = new Elysia()
  .onRequest(() => {})
  .onBeforeHandle(() => {})
  .onError(({ code }) => ({ code }));
const r = await app.handle(new Request("http://localhost/"));
console.log("probe status:", r.status);
') || fail "probe app.handle"
# Boot server di background:
bun run apps/backend/src/index.ts > /tmp/superpnj-spike.log 2>&1 &
SRV_PID=$!
trap 'kill $SRV_PID 2>/dev/null || true' EXIT
sleep 3
curl -fsS "$BASE_URL/api/v1/health" >/dev/null && pass "GET /api/v1/health 200" || fail "GET /api/v1/health"
curl -fsS "$BASE_URL/openapi/json" >/dev/null && pass "GET /openapi/json 200" || fail "GET /openapi/json (S-2: @elysia/openapi)"
# 11 hit cepat -> 429 (rate limit, S-4):
HITS_429=0
for _ in $(seq 1 11); do
  CODE=$(curl -s -o /dev/null -w '%{http_code}' "$BASE_URL/api/v1/health")
  [ "$CODE" = "429" ] && HITS_429=$((HITS_429 + 1))
done
[ "$HITS_429" -ge 1 ] && pass "rate limit memicu 429 ($HITS_429 kali)" || echo "  [INFO] rate limit belum memicu 429 di /health (cek generator CF-Connecting-IP, S-4)"

# ---------- GATE 2 (10 mnt) — DB + EXCLUDE ----------
gate 2 "DB + EXCLUDE (E-02, S-7)"
psql "${DATABASE_URL:-postgres://superpnj_app@localhost:5432/superpnj}" -c "SELECT 1" >/dev/null 2>&1 \
  && pass "koneksi Postgres" || fail "koneksi Postgres (cek DATABASE_URL)"
# 2 booking tumpang tindih paralel -> tepat 1x201 + 1x409 (dijalankan via bun):
bun scripts/spike-exclude.ts 2>&1 | tail -5 || fail "uji EXCLUDE paralel (lihat scripts/spike-exclude.ts)"

# ---------- GATE 3 (5 mnt) — Auth + RAM ----------
gate 3 "Auth + RAM (E-05, S-5)"
# Hash bcrypt cost 10 harus < 300 ms:
bun -e '
const t0 = performance.now();
await Bun.password.hash("uji-hash-pendek", { algorithm: "bcrypt", cost: 10 });
console.log("bcrypt cost 10:", Math.round(performance.now() - t0), "ms");
' || fail "ukur bcrypt cost 10"
echo "RAM saat 5 login paralel (ukur manual): free -m"
free -m | head -2

# ---------- GATE 4 (10 mnt) — MinIO upload & read ----------
gate 4 "MinIO upload & read (E-03)"
bun scripts/spike-minio.ts 2>&1 | tail -5 || fail "upload 1 MB via Elysia -> MinIO + presigned GET"

# ---------- GATE 5 (10 mnt) — FE <-> BE ----------
gate 5 "FE <-> BE (E-04, E-07)"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X OPTIONS "$BASE_URL/api/v1/health" \
  -H "Origin: https://app.<domain-demo>" -H "Access-Control-Request-Method: POST")
echo "Preflight OPTIONS: $CODE (harap 204 bila CORS aktif; 404 bila CORS belum dipasang — cek S-1)"
# Eden smoke test (maks 10 menit, monorepo saja — S-3):
bun --filter frontend build >/dev/null 2>&1 && pass "vite build frontend" || echo "  [INFO] vite build gagal — cek Eden (S-3) / build di laptop, JANGAN di VPS"

kill $SRV_PID 2>/dev/null || true
trap - EXIT
echo "== Spike test selesai: $([ "$FAIL" = 0 ] && echo 'SEMUA GATE LOLOS — lanjut Sprint 1' || echo 'ADA GATE GAGAL — putuskan Plan B sebelum menulis modul') =="
exit "$FAIL"
