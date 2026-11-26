-- SuperPNJ — migrasi 004 — tabel idempotency_keys (P-API-07).
-- Memindahkan store Idempotency-Key dari Map in-memory (core/idempotency.ts,
-- Sprint 0) ke tabel DB supaya replay bertahan saat proses backend restart
-- dan berlaku bila backend dijalankan multi-proses.
-- Kunci: (scope, user_id, resource_id, idempotency_key) — satu kunci hanya
-- berlaku untuk user + resource yang sama (klik ganda user lain / resource
-- lain tidak tertukar). TTL 24 jam (expires_at); baris kedaluwarsa dihapus
-- oportunistik saat PUT (bukan cron — tidak ada scheduler di MVP).
-- Body respons disimpan sebagai JSONB (status + body hasil pertama).
-- Unik (scope, user_id, resource_id, idempotency_key) via PRIMARY KEY —
-- INSERT ... ON CONFLICT DO NOTHING dipakai penulis untuk lomba tulis.

CREATE TABLE IF NOT EXISTS idempotency_keys (
  scope           TEXT        NOT NULL,
  user_id         UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  resource_id     TEXT        NOT NULL,
  idempotency_key TEXT        NOT NULL,
  status          INT         NOT NULL,
  body            JSONB       NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at      TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (scope, user_id, resource_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_expires_at
  ON idempotency_keys (expires_at);
