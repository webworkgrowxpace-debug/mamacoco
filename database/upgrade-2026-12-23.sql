-- Only for a database that was created before 23 Dec 2026.
-- New installs: skip this, schema.sql already has everything. Safe to run twice (MariaDB, as on Hostinger).
SET NAMES utf8mb4;

ALTER TABLE users ADD COLUMN IF NOT EXISTS verified_phone CHAR(10) DEFAULT NULL UNIQUE AFTER phone;
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS request_id VARCHAR(64) DEFAULT NULL UNIQUE AFTER order_number,
  ADD COLUMN IF NOT EXISTS confirm_sent_at DATETIME DEFAULT NULL AFTER razorpay_signature,
  ADD INDEX IF NOT EXISTS idx_orders_phone (phone);

-- Old orders were already announced, so do not announce them again.
UPDATE orders SET confirm_sent_at = created_at WHERE confirm_sent_at IS NULL AND status <> 'pending';

CREATE TABLE IF NOT EXISTS whatsapp_usage (
  month CHAR(7) PRIMARY KEY, -- e.g. 2026-12
  sent INT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS shipping_rate_cache (
  cache_key CHAR(64) PRIMARY KEY,
  payload TEXT NOT NULL,
  fetched_at INT UNSIGNED NOT NULL,
  INDEX idx_rate_cache_time (fetched_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_attempts (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  attempt_key CHAR(64) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_attempts_key (attempt_key, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
