# RESTOZA27

RESTOZA is a multi-restaurant starter application with separate restaurant accounts, menu management, POS order entry, order status management and a daily sales summary.

## Included
- Restaurant self-registration and login
- Password hashing with bcrypt
- Separate restaurant data scopes
- Menu item creation, availability and deletion
- POS order entry for dine-in, takeaway and delivery
- Order list and status updates
- SQLite database, PWA manifest and service worker

## Run locally
1. Install Node.js 20 or newer.
2. Extract this project.
3. In the project folder run `npm install`.
4. Copy `.env.example` to `.env`.
5. Set `SESSION_SECRET` to a long random secret.
6. Run `npm start`.
7. Open `http://localhost:3000`.

## Deploy
Use a Node.js hosting provider that supports persistent disk storage. Set `SESSION_SECRET` in the provider's environment settings and keep the `data/` directory on persistent storage. Use HTTPS. Do not commit `.env`, database files or customer data.

## Important limitations
This is a functional MVP/starter, not a production-audited commercial SaaS. It does not yet include customer self-service ordering, online payment gateway integration, delivery rider tracking, subscription billing, support ticketing, staff roles/permissions, advanced inventory, or automated backups. SQLite is suitable for a small initial deployment; evaluate PostgreSQL and managed sessions before scaling. The service worker caches only the app shell; POS writes require an internet connection. GitHub Pages cannot run this Node.js backend.
