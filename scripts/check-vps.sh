#!/usr/bin/env bash
# SuperPNJ — scripts/check-vps.sh — cek kondisi VPS SEBELUM Sprint 0.
# Dijalankan DI VPS (bukan di laptop). Hanya MEMBACA — tidak mengubah apa pun.
# Keluar 0 bila semua cek dasar lolos; 1 bila ada yang perlu diperbaiki.
set -u
FAIL=0

say() { printf '%-58s %s\n' "$1" "$2"; }
ok()  { say "$1" "OK"; }
bad() { say "$1" "GAGAL: $2"; FAIL=1; }

echo "== SuperPNJ — cek VPS =="
echo "Waktu: $(date '+%A, %d %b %Y %H:%M:%S %Z')"

# --- RAM / swap (VPS 2 GB, swap 4 GB — tekanan memori sudah terjadi) ---
echo "--- RAM / swap ---"
free -m
SWAP_USED=$(free -m | awk '/Swap:/ {print $3}')
[ "${SWAP_USED:-0}" -gt 2000 ] && bad "Swap terpakai ${SWAP_USED} MB" "di atas 2 GB — waspada OOM saat load test" || ok "Swap terpakai ${SWAP_USED} MB"

# --- Bun ---
echo "--- Bun ---"
if command -v bun >/dev/null 2>&1; then
  BUN_V=$(bun --version)
  ok "Bun $BUN_V"
  # elysia-rate-limit@^5.1.2 butuh Bun >= 1.4.4
  [ "$(printf '%s\n1.4.4\n' "$BUN_V" | sort -V | head -n1)" = "1.4.4" ] \
    && ok "Bun >= 1.4.4 (syarat elysia-rate-limit 5.1.2)" \
    || bad "Bun $BUN_V" "di bawah 1.4.4 — upgrade dulu"
else
  bad "Bun" "tidak ditemukan — install Bun dulu"
fi

# --- Docker ---
echo "--- Docker ---"
if command -v docker >/dev/null 2>&1; then
  ok "Docker $(docker --version | awk '{print $3}' | tr -d ',')"
  docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}' 2>/dev/null || bad "docker stats" "tidak bisa dibaca (butuh akses docker?)"
else
  bad "Docker" "tidak ditemukan"
fi

# --- Postgres & MinIO (service bersama — HANYA cek, JANGAN ubah) ---
echo "--- Postgres / MinIO (hanya localhost) ---"
if command -v psql >/dev/null 2>&1; then ok "psql $(psql --version | awk '{print $3}')"; else bad "psql" "tidak ditemukan — install postgresql-client"; fi
if ss -ltn 2>/dev/null | grep -q ':5432'; then ok "Port 5432 mendengarkan"; else bad "Port 5432" "tidak mendengarkan — Postgres belum jalan?"; fi
if ss -ltn 2>/dev/null | grep -q ':9000'; then ok "Port 9000 mendengarkan"; else bad "Port 9000" "tidak mendengarkan — MinIO belum jalan?"; fi
# Port 5432/9000 TIDAK BOLEH publik — cek dari luar (di VPS: hanya 127.0.0.1).
if ss -ltn 2>/dev/null | grep -E ':5432|:9000' | grep -qv '127.0.0.1'; then
  bad "Port 5432/9000" "mendengarkan di IP publik — TUTUP (hanya localhost)"
else
  ok "Port 5432/9000 hanya localhost"
fi

# --- Disk ---
echo "--- Disk ---"
df -h / | tail -1

echo "== Hasil: $([ "$FAIL" = 0 ] && echo 'SEMUA CEK LOLOS' || echo 'ADA YANG GAGAL — perbaiki dulu sebelum spike test') =="
exit "$FAIL"
