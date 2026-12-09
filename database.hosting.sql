-- =====================================================================
-- KosKu Database Schema untuk Hosting (InfinityFree / Shared Hosting)
-- =====================================================================
-- Cara pakai di InfinityFree:
-- 1. Buat database MySQL terlebih dahulu di Control Panel InfinityFree.
-- 2. Klik "phpMyAdmin" pada database tersebut (database otomatis terpilih).
-- 3. Buka tab "Import" atau "SQL", lalu jalankan file ini.
--    (Tanpa CREATE DATABASE / USE agar tidak error #1044 Access Denied).
-- =====================================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(80) NOT NULL,
  email VARCHAR(254) NOT NULL,
  role ENUM('pencari', 'pemilik', 'admin') NOT NULL DEFAULT 'pencari',
  password_hash VARCHAR(255) NOT NULL,
  recovery_code_hash VARCHAR(255) NULL DEFAULT NULL,
  blocked_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY users_email_unique (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS app_data (
  owner_key VARCHAR(100) NOT NULL,
  data_key VARCHAR(40) NOT NULL,
  value_json LONGTEXT NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (owner_key, data_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS auth_attempts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ip_address VARCHAR(45) NOT NULL,
  email VARCHAR(254) NOT NULL,
  attempted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX auth_attempt_lookup (ip_address, email, attempted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- OPSIONAL: Menjadikan akun terdaftar sebagai Admin
-- Daftar akun biasa dulu lewat register.html, lalu jalankan query ini
-- di tab SQL phpMyAdmin (ganti dengan email akun Anda):
--
-- UPDATE users SET role = 'admin' WHERE email = 'admin@domainanda.com';
-- =====================================================================
