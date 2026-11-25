-- SuperPNJ — migrasi 002-reservations-sessions.down.sql (DOWN / rollback)
-- Pasangan reversibel dari 002-reservations-sessions.sql (database-designer
-- skill: setiap migrasi UP wajib punya DOWN; uji DOWN di database kosong
-- SEBELUM menjalankan UP di VPS).
-- URUTAN: hapus yang bergantung dulu (room_reservations -> class_sessions),
-- lalu sessions + login_attempts. Ekstensi btree_gist TIDAK di-drop (dipakai
-- juga oleh skema lain; drop hanya bila benar-benar tidak ada yang memakai).

DROP TABLE IF EXISTS room_reservations;
DROP TABLE IF EXISTS class_sessions;
DROP TABLE IF EXISTS login_attempts;
DROP TABLE IF EXISTS sessions;
