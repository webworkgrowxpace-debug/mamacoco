# Deploying Mama Coco on Hostinger Unlimited (PHP 8 + MySQL)

Runs natively on your Hostinger ₹249/mo Unlimited Shared Hosting plan — **₹0 extra monthly cost** (can even be hosted as a second website on the exact same Unlimited hosting plan alongside JiaJan!).

## 1. Create MySQL Database in Hostinger hPanel
1. Go to **hPanel → Databases → Management** and create a database for Mama Coco (e.g. `u123456789_mamacoco`).
2. Open **phpMyAdmin**:
   - Import **`database/schema.sql`** first.
   - Import **`database/seed.sql`** second (loads all 20 Mama Coco snack SKUs, prices, weights, and box dimensions).
   - Already had a database from before 23 Dec 2026? Import **`database/upgrade-2026-12-23.sql`** once instead.
   - Products already in that database? Also import **`database/upgrade-2026-12-23-labels.sql`** once: it adds the products from the label PDFs and keeps your prices, stock and orders.

## 2. Create Server-Only Config File (Outside `public_html/`)
One level above `public_html/` (e.g. `/domains/mamacoco.in/`), create **`mamacoco-config.env`** using `.env.example` with your real MySQL, Shiprocket, Razorpay, Meta WhatsApp Cloud API, and Hostinger SMTP credentials.

Set a strong `ADMIN_PASSWORD`. The admin account is made on the site's "Create account" page with `ADMIN_EMAIL` and that same password. `RAZORPAY_WEBHOOK_SECRET` and `WHATSAPP_APP_SECRET` must be set, or their webhooks are refused.

## 3. Build & Upload `dist/`
1. Run `npm run build` locally.
2. Upload everything inside **`dist/`** into Hostinger's **`public_html/`** (includes `.htaccess` and all `api/*.php` endpoints).
3. Ensure PHP version is **PHP 8.1+**.

## 4. Connect Webhooks
- **Razorpay Webhook:** `https://yourdomain.com/api/razorpay-webhook.php` (`payment.captured`)
- **Meta WhatsApp Webhook:** `https://yourdomain.com/api/whatsapp-webhook.php` (`messages`, verify token = `WHATSAPP_VERIFY_TOKEN`)
