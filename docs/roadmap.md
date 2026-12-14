# Roadmap

MVP constraints (fixed): cash only, seller-handled delivery or pickup, single-store cart, Telegram Bot + Mini App, modular monolith (Express 5 + MongoDB), REST under `/api/v1`. No online payments, courier network or microservices in the MVP.

## Phase 1 — Backend foundation ✅
Express 5 + ESM skeleton, Zod env config, MongoDB connection with replica-set detection, central error handling and response envelopes, Zod validation middleware, `GET /health`, secure Telegram `initData` auth (`POST /auth/telegram`, `authenticate` middleware), User model, `GET /users/me`, tests, Postman collection, docs.

## Phase 2 — Catalog and stores ✅
- `categories`: two-level tree, seed script, public list/tree/detail, admin create/update/deactivate.
- `stores`: seller onboarding (`pending`), ownership-checked management, logo upload, per-owner limit, admin approve/suspend (with reason), public list/search/detail of active stores only.
- `products`: seller CRUD (draft/active/archived) with ownership checks, pricing rules, up to 8 images with an atomic limit; public browse with category (incl. subcategories), price, stock, store and text-search filters, sorting and pagination; only active products of active stores are public.
- `media`: storage abstraction with `local` and `cloudinary` drivers; raw-body uploads validated by magic bytes.
- `admin`: `requireAdmin` via `ADMIN_TELEGRAM_IDS`; user block/unblock.
- In-memory rate limiting for auth, writes and uploads.

Deferred from Phase 2 (small follow-ups): Telegram notification to the owner when a store is approved/suspended (needs the bot, Phase 5); a Redis-backed rate limiter if the API runs on several instances; denormalised store status on products if the number of active stores grows large (see docs/architecture.md).

## Phase 3 — Cart and orders ✅ (this phase)
- `cart`: one cart per user, server-enforced single-store rule (409 `CART_STORE_CONFLICT`, explicit `replaceCart`), quantities capped at stock, live prices and availability flags, optimistic concurrency.
- `orders`:
  - checkout in one MongoDB transaction: cart → current products and store → validation → server-side totals and delivery fee → conditional stock decrement → order with snapshots → cart cleared;
  - `Idempotency-Key` required, unique per customer, safe under concurrent retries;
  - human-readable order numbers;
  - status machine (pending → confirmed → preparing → delivering/ready_for_pickup → completed, or cancelled);
  - customer cancellation while pending, seller cancellation with a reason, stock restored exactly once;
  - completion marks the cash payment as paid.
- `PATCH /users/me` to save a contact phone.
- Concurrency tests: no overselling, single order per idempotency key, single stock restoration.

Deferred from Phase 3: admin order overview (`/admin/orders`); order event notifications to the seller and customer (Phase 5); an automatic expiry of long-pending orders (needs a scheduler).

## Phase 4 — Telegram Mini App (React + Vite)
Customer flows (stores, products, search, cart, checkout, order tracking) and seller flows (store setup, products, orders) using `Telegram.WebApp.initData` for auth; Uzbek/Russian localisation.

## Phase 5 — Bot and notifications
Telegraf bot (`/start`, Mini App launch button, deep links via `start_param`); `notifications` module storing in-app notifications and sending Telegram messages on order events (new order → seller, status change → customer), with retry-safe delivery.

## Phase 6 — Reviews and analytics
Reviews for completed orders (`/products/:id/reviews`); seller analytics (`/seller/analytics`: revenue, order counts, top products) via aggregation pipelines.

## Phase 7 — Production readiness
CI (lint + tests with a MongoDB service), structured logging/monitoring, production index management, backups, deployment configuration (only with explicit approval), security review.
