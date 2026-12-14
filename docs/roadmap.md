# Roadmap

MVP constraints (fixed): cash only, seller-handled delivery or pickup, single-store cart, Telegram Bot + Mini App, modular monolith (Express 5 + MongoDB), REST under `/api/v1`. No online payments, courier network or microservices in the MVP.

## Phase 1 — Backend foundation ✅ (this phase)
Express 5 + ESM skeleton, Zod env config, MongoDB connection with replica-set detection, central error handling and response envelopes, Zod validation middleware, `GET /health`, secure Telegram `initData` auth (`POST /auth/telegram`, `authenticate` middleware), User model, `GET /users/me`, tests, Postman collection, docs.

## Phase 2 — Catalog and stores
- `categories` module: seeded tree, public listing (`GET /categories`), admin management.
- `stores` module: public listing/detail by slug (`/stores`), seller onboarding and management (`/seller/stores`) with ownership checks; status `pending → active` by admin.
- `products` module: public browse/search/filter/pagination (`/products`), seller CRUD (`/seller/products`), stock and status management.
- Image upload through a storage abstraction (Cloudinary adapter + local/dev adapter), with file type/size validation.
- `admin` module: `requireAdmin` via server-side allow-list; store approval/suspension, user blocking.
- Rate limiting on auth and write endpoints.

## Phase 3 — Cart and orders
- `cart` module with server-enforced single-store rule (409 `CART_STORE_CONFLICT`) and live price/stock reads.
- `orders` module: transactional checkout (conditional stock decrement, snapshots, server-side totals), `Idempotency-Key` duplicate protection, order numbers, status machine, seller order management (`/seller/orders`), customer cancellation with stock restoration.
- Concurrency tests for stock (parallel orders never oversell).

## Phase 4 — Telegram Mini App (React + Vite)
Customer flows (stores, products, search, cart, checkout, order tracking) and seller flows (store setup, products, orders) using `Telegram.WebApp.initData` for auth; Uzbek/Russian localisation.

## Phase 5 — Bot and notifications
Telegraf bot (`/start`, Mini App launch button, deep links via `start_param`); `notifications` module storing in-app notifications and sending Telegram messages on order events (new order → seller, status change → customer), with retry-safe delivery.

## Phase 6 — Reviews and analytics
Reviews for completed orders (`/products/:id/reviews`); seller analytics (`/seller/analytics`: revenue, order counts, top products) via aggregation pipelines.

## Phase 7 — Production readiness
CI (lint + tests with a MongoDB service), structured logging/monitoring, production index management, backups, deployment configuration (only with explicit approval), security review.
