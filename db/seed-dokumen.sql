-- SuperPNJ — FRAGMEN seed Modul Dokumen (dokumen).
-- BUKAN bagian dari db/seed.sql — dijalankan terpisah SETELAH migrasi 012,
-- mis. `psql "$DATABASE_URL" -f db/seed-dokumen.sql` (role superpnj_app).
-- Idempotent (ON CONFLICT (id) DO NOTHING) supaya aman dijalankan ulang.
--
-- 8 dokumen: 2 peraturan, 2 SOP mutu, 2 arsip, 2 ketetapan Senat.
-- `tautan` terisi untuk 2 dokumen yang URL resminya terverifikasi langsung
-- 28 Nov 2026 (Peraturan Akademik + Statuta — lihat barisnya); 6 dokumen
-- lain tetap NULL (belum ada URL terverifikasi — jangan ditebak, admin dapat
-- mengisinya lewat PATCH /api/v1/dokumen/:id begitu URL aslinya diketahui).

INSERT INTO dokumen (id, judul, kategori, unit, deskripsi, tautan, nomor_dokumen, tahun) VALUES
  ('b5600000-0000-4000-8000-000000000001', 'Peraturan Akademik Politeknik Negeri Jakarta', 'peraturan', 'Rektorat', 'Peraturan akademik yang mengatur penyelenggaraan pendidikan di Politeknik Negeri Jakarta: kalender akademik, sistem kredit semester, evaluasi hasil belajar, dan ketentuan kelulusan.', 'https://akademik.pnj.ac.id/upload/artikel/files/Peraturan%20Pendidikan%20PNJ%20TA2023-2024-REV20032023_1681111048.pdf', 'PERATURAN-AKADEMIK-PNJ', 2023),
  ('b5200000-0000-4000-8000-000000000002', 'Peraturan Rektor tentang Kode Etik Civitas Academica', 'peraturan', 'Rektorat', 'Kode etik bagi seluruh civitas academica PNJ — dosen, tenaga kependidikan, dan mahasiswa — beserta sanksi atas pelanggarannya.', NULL, 'PER-REKTOR-KODE-ETIK', 2022),
  ('b5200000-0000-4000-8000-000000000003', 'SOP Penyusunan Rencana Pembelajaran Semester (RPS)', 'sop_mutu', 'SPM', 'Prosedur baku penyusunan Rencana Pembelajaran Semester: alur pengajuan, peninjauan oleh ketua program studi, hingga pengesahan dan pengarsipan RPS.', NULL, 'SOP-SPM-RPS-001', 2024),
  ('b5200000-0000-4000-8000-000000000004', 'SOP Penjaminan Mutu Pembelajaran', 'sop_mutu', 'SPM', 'Prosedur penjaminan mutu pembelajaran: monitoring perkuliahan, evaluasi dosen oleh mahasiswa, audit mutu internal, dan tindak lanjut temuan.', NULL, 'SOP-SPM-MUTU-002', 2024),
  ('b5200000-0000-4000-8000-000000000005', 'Arsip Statuta Politeknik Negeri Jakarta', 'arsip', 'UPATIK', 'Statuta Politeknik Negeri Jakarta sebagai dokumen dasar penyelenggaraan institusi: visi, misi, struktur organisasi, dan kewenangan organ kampus.', 'https://spm.pnj.ac.id/upload/artikel/files/STATUTA PNJ tahun 2018.pdf', 'STATUTA-PNJ', 2021),
  ('b5200000-0000-4000-8000-000000000006', 'Arsip Rencana Strategis (Renstra) PNJ', 'arsip', 'UPATIK', 'Rencana strategis Politeknik Negeri Jakarta: arah pengembangan pendidikan, penelitian, dan pengabdian kepada masyarakat untuk periode berjalan.', NULL, 'RENSTRA-PNJ', 2024),
  ('b5200000-0000-4000-8000-000000000007', 'Ketetapan Senat tentang Kurikulum Program Studi', 'ketetapan_senat', 'Senat', 'Ketetapan Senat Politeknik Negeri Jakarta tentang pemberlakuan kurikulum program studi, termasuk struktur mata kuliah dan capaian pembelajaran lulusan.', NULL, 'TAP-SENAT-KURIKULUM', 2023),
  ('b5200000-0000-4000-8000-000000000008', 'Ketetapan Senat tentang Pelaksanaan Wisuda', 'ketetapan_senat', 'Senat', 'Ketetapan Senat Politeknik Negeri Jakarta tentang tata cara pelaksanaan wisuda: syarat peserta, prosesi, dan penetapan lulusan terbaik.', NULL, 'TAP-SENAT-WISUDA', 2025)
ON CONFLICT (id) DO NOTHING;
