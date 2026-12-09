CREATE DATABASE IF NOT EXISTS kosku_workspace
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE kosku_workspace;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(80) NOT NULL,
  email VARCHAR(254) NOT NULL,
  role ENUM('pencari', 'pemilik', 'admin') NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  recovery_code_hash VARCHAR(255) NULL DEFAULT NULL,
  blocked_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY users_email_unique (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE users
  MODIFY role ENUM('pencari', 'pemilik', 'admin') NOT NULL;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS blocked_at TIMESTAMP NULL DEFAULT NULL AFTER password_hash;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS recovery_code_hash VARCHAR(255) NULL DEFAULT NULL AFTER password_hash;

CREATE TABLE IF NOT EXISTS app_data (
  owner_key VARCHAR(100) NOT NULL,
  data_key VARCHAR(40) NOT NULL,
  value_json LONGTEXT NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (owner_key, data_key),
  CONSTRAINT app_data_json_valid CHECK (JSON_VALID(value_json))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS auth_attempts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ip_address VARCHAR(45) NOT NULL,
  email VARCHAR(254) NOT NULL,
  attempted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  INDEX auth_attempt_lookup (ip_address, email, attempted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
