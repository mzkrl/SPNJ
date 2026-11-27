-- SuperPNJ — migrasi 008-elearning.down.sql — rollback Modul I E-Learning.
-- HATI-HATI: menghapus semua data kursus/materi/kuis/lab Modul I.
-- Dijalankan manual dengan role superpnj_owner bila modul dibatalkan.

DROP TABLE IF EXISTS pengumpulan_lab CASCADE;
DROP TABLE IF EXISTS lab CASCADE;
DROP TABLE IF EXISTS percobaan_kuis CASCADE;
DROP TABLE IF EXISTS soal_kuis CASCADE;
DROP TABLE IF EXISTS kuis CASCADE;
DROP TABLE IF EXISTS materi_kursus CASCADE;
DROP TABLE IF EXISTS kursus CASCADE;
DROP TYPE IF EXISTS pengumpulan_status_enum;
DROP TYPE IF EXISTS percobaan_status_enum;
DROP TYPE IF EXISTS kuis_status_enum;
DROP TYPE IF EXISTS materi_tipe_enum;
DROP TYPE IF EXISTS kursus_status_enum;
