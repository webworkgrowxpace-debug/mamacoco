-- ============================================================================
-- Mama Coco Hostinger MySQL Database Schema
-- Import this file first in Hostinger hPanel -> Databases -> phpMyAdmin,
-- then import database/seed.sql.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+05:30';

CREATE TABLE IF NOT EXISTS products (
  sku VARCHAR(80) PRIMARY KEY,
  parent_id VARCHAR(80) DEFAULT NULL,
  name VARCHAR(160) NOT NULL,
  category VARCHAR(40) NOT NULL DEFAULT 'cookies',
  weight_label VARCHAR(50) NOT NULL DEFAULT '150g',
  price INT DEFAULT NULL,
  made TEXT DEFAULT NULL,
  line VARCHAR(255) NOT NULL DEFAULT '',
  note VARCHAR(255) NOT NULL DEFAULT '',
  veg TINYINT(1) NOT NULL DEFAULT 0,
  egg TINYINT(1) NOT NULL DEFAULT 0,
  weight_grams INT UNSIGNED NOT NULL DEFAULT 180,
  length_cm DECIMAL(5,1) NOT NULL DEFAULT 14.0,
  breadth_cm DECIMAL(5,1) NOT NULL DEFAULT 10.0,
  height_cm DECIMAL(5,1) NOT NULL DEFAULT 6.0,
  in_stock TINYINT(1) NOT NULL DEFAULT 1,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  image_url VARCHAR(255) DEFAULT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_products_cat_active (category, is_active, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('customer', 'admin') NOT NULL DEFAULT 'customer',
  full_name VARCHAR(120) NOT NULL DEFAULT '',
  phone VARCHAR(30) NOT NULL DEFAULT '',
  verified_phone CHAR(10) DEFAULT NULL UNIQUE, -- proven by WhatsApp OTP; only this unlocks orders by phone
  address TEXT DEFAULT NULL,
  town VARCHAR(120) NOT NULL DEFAULT '',
  pin CHAR(6) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_addresses (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  label VARCHAR(40) NOT NULL DEFAULT 'Home',
  full_name VARCHAR(120) NOT NULL,
  phone VARCHAR(30) NOT NULL DEFAULT '',
  address TEXT NOT NULL,
  town VARCHAR(120) NOT NULL,
  state VARCHAR(80) NOT NULL DEFAULT 'Kerala',
  pin CHAR(6) NOT NULL,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_addresses_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_addresses_user (user_id, is_default)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS whatsapp_otps (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  phone VARCHAR(15) NOT NULL,
  otp_hash VARCHAR(255) NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_otp_phone_created (phone, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS whatsapp_usage (
  month CHAR(7) PRIMARY KEY, -- e.g. 2026-12
  sent INT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_sessions_user (user_id),
  INDEX idx_sessions_exp (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS orders (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_number VARCHAR(32) NOT NULL UNIQUE,
  request_id VARCHAR(64) DEFAULT NULL UNIQUE, -- same id twice = same order (double taps, retries)
  user_id INT UNSIGNED DEFAULT NULL,
  customer_name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL DEFAULT '',
  phone VARCHAR(30) NOT NULL DEFAULT '',
  address TEXT DEFAULT NULL,
  town VARCHAR(120) NOT NULL,
  state VARCHAR(80) NOT NULL DEFAULT 'Kerala',
  pin CHAR(6) NOT NULL,
  gift_tag VARCHAR(160) NOT NULL DEFAULT '',
  note TEXT DEFAULT NULL,
  items_json JSON NOT NULL,
  subtotal INT NOT NULL DEFAULT 0,
  unpriced_count INT NOT NULL DEFAULT 0,
  shipping_fee INT DEFAULT NULL,
  courier_company_id INT UNSIGNED DEFAULT NULL,
  courier_name VARCHAR(120) DEFAULT NULL,
  estimated_etd VARCHAR(60) DEFAULT NULL,
  applied_weight_kg DECIMAL(5,2) NOT NULL DEFAULT 0.50,
  parcel_length_cm DECIMAL(5,1) NOT NULL DEFAULT 14.0,
  parcel_breadth_cm DECIMAL(5,1) NOT NULL DEFAULT 10.0,
  parcel_height_cm DECIMAL(5,1) NOT NULL DEFAULT 6.0,
  payment_mode ENUM('prepaid', 'cod') NOT NULL DEFAULT 'prepaid',
  payment_status ENUM('pending', 'paid', 'cod_confirmed', 'failed', 'refunded') NOT NULL DEFAULT 'pending',
  razorpay_order_id VARCHAR(64) DEFAULT NULL,
  razorpay_payment_id VARCHAR(64) DEFAULT NULL,
  razorpay_signature VARCHAR(128) DEFAULT NULL,
  confirm_sent_at DATETIME DEFAULT NULL,
  whatsapp_msg_id VARCHAR(128) DEFAULT NULL,
  whatsapp_notified_at DATETIME DEFAULT NULL,
  shiprocket_order_id BIGINT UNSIGNED DEFAULT NULL,
  shiprocket_shipment_id BIGINT UNSIGNED DEFAULT NULL,
  awb_code VARCHAR(64) DEFAULT NULL,
  pickup_status VARCHAR(64) DEFAULT NULL,
  pickup_scheduled_date VARCHAR(64) DEFAULT NULL,
  label_url VARCHAR(512) DEFAULT NULL,
  grand_total INT DEFAULT NULL,
  status ENUM('pending', 'confirmed', 'ready_to_pickup', 'shipped', 'delivered', 'cancelled') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_orders_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_orders_user (user_id, created_at),
  INDEX idx_orders_status (status, created_at),
  INDEX idx_orders_phone (phone),
  INDEX idx_orders_rzp (razorpay_order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS shipping_settings (
  id TINYINT UNSIGNED PRIMARY KEY DEFAULT 1,
  pickup_pincode CHAR(6) NOT NULL DEFAULT '683550',
  packaging_tare_grams INT UNSIGNED NOT NULL DEFAULT 60,
  free_shipping_threshold INT UNSIGNED NOT NULL DEFAULT 0,
  courier_mode ENUM('cheapest', 'recommended') NOT NULL DEFAULT 'cheapest',
  cod_enabled TINYINT(1) NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO shipping_settings
  (id, pickup_pincode, packaging_tare_grams, free_shipping_threshold, courier_mode, cod_enabled)
VALUES
  (1, '683550', 60, 0, 'cheapest', 1);

CREATE TABLE IF NOT EXISTS shiprocket_tokens (
  id TINYINT UNSIGNED PRIMARY KEY DEFAULT 1,
  token TEXT NOT NULL,
  expires_at DATETIME NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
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

CREATE TABLE IF NOT EXISTS product_reviews (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  product_id VARCHAR(80) NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  order_id INT UNSIGNED DEFAULT NULL,
  order_number VARCHAR(32) NOT NULL DEFAULT '',
  author_name VARCHAR(120) NOT NULL,
  rating TINYINT UNSIGNED NOT NULL,
  title VARCHAR(140) NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_mc_reviews_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_mc_reviews_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL,
  UNIQUE KEY uniq_mc_review_user_product (user_id, product_id),
  INDEX idx_mc_reviews_product_created (product_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
