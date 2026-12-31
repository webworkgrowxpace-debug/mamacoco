# Mama Coco on Hostinger (Node.js + MySQL)

The live site is one Node.js app: `server.js` serves the built pages and the API in `server/live`. Every push to `main` on GitHub deploys by itself.

## 1. Create the Web App

hPanel -> Websites -> Add website -> deploy from Git -> repository `mamacoco`, branch `main`.

| Setting | Value |
| --- | --- |
| Framework preset | **Express** (not Vite: Vite is served as static files, without login or orders) |
| Node version | 22.x |
| Runtime | Node.js |
| Root directory | empty |
| Build command | `npm run build` |
| Package manager | npm |
| Entry file | `server.js` |

Environment variables: paste the settings from `.env.example` with real values. Every key needs a value, or remove it.

- `SITE_URL` is the public address without a slash at the end.
- `ADMIN_PASSWORD` must be new and strong. The example passwords are refused.
- `RAZORPAY_WEBHOOK_SECRET` and `WHATSAPP_APP_SECRET` must be set, or their webhooks are refused.
- Do not set `PORT`. Hostinger gives it.

## 2. Connect the database

Web App dashboard -> Connect a database -> Hostinger MySQL. It sets `DATABASE_URL` and deploys again. On the first start the app makes the tables and adds the products. Nothing has to be imported.

Check: `https://mamacoco-foods.com/api/health` answers `{"ok":true}`. If not, the reason is in Runtime logs.

## 3. Make the admin account

On the site: Account -> Email sign in, with `ADMIN_EMAIL` and `ADMIN_PASSWORD`. The first sign-in makes the admin account. Changing `ADMIN_PASSWORD` later does not change the password of an account that already exists.

## 4. Webhooks

- Razorpay: `https://mamacoco-foods.com/api/razorpay-webhook`, event `payment.captured`, secret = `RAZORPAY_WEBHOOK_SECRET`.
- Meta WhatsApp: `https://mamacoco-foods.com/api/whatsapp-webhook`, field `messages`, verify token = `WHATSAPP_VERIFY_TOKEN`.

## Later changes

- A changed database table is not updated by itself. Run the matching file from `database/` in phpMyAdmin.
- Changing `RAZORPAY_KEY_SECRET` makes old receipt links stop working. Customers can still open orders after signing in.
- The first visit after a quiet time can be slower: Hostinger stops an unused app and starts it again.
- `php-backup/` is the earlier PHP version, kept for reference. It is not used.
