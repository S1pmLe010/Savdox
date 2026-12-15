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

## Phase 3 — Cart and orders ✅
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

## Phase 4 — Telegram Mini App (React + Vite) ✅
- `apps/web`: React 19, React Router (hash routing, works inside Telegram), TanStack Query, plain CSS on Telegram theme variables.
- Auth: `Telegram.WebApp.initData` sent as `Authorization: tma …` on every request; the server verifies it. Dev-only `VITE_DEV_INIT_DATA` fallback, never in production builds.
- Customer: home (categories, stores, new products), search with filters and sorting, store page, product page with gallery, single-store cart (with replace-cart confirmation), checkout (delivery or pickup, server-calculated totals, `Idempotency-Key` per attempt), order list, order tracking with progress and history, cancellation while pending, profile (phone, language).
- Seller: my stores, create/edit store (categories, address, delivery settings), logo upload, product create/edit (price, old price, stock, status, attributes, up to 8 images), order list by status, order processing with valid next actions only, cancellation with reason.
- Admin: store moderation (approve, suspend with reason, reactivate).
- Uzbek and Russian UI (auto-detected from Telegram, switchable in profile).
- Tests: Vitest (formatting, API client, i18n parity, order helpers, form payloads, auth gate, seller order actions) and a Playwright E2E against the real API.



## Phase 5 — Bot and notifications ✅ (this phase)
- **Telegraf bot** in the API process: `/start` (Mini App button), `/orders` (last 5 orders), `/seller` (own stores with pending-order counts), `/help`. Private chats only; blocked users are refused. Updates arrive by long polling (`BOT_MODE=polling`, one process) or by webhook (`BOT_MODE=webhook`, verified with Telegram's secret header).
- **Seller quick actions:** new-order messages carry buttons for the next valid status (confirm → preparing → delivering / ready → completed). Pressing one calls the same order service as the HTTP API, so ownership and transitions are enforced identically; stale or foreign buttons are refused. Cancelling needs a reason and stays in the Mini App.
- **Transactional outbox** (`notifications` collection): new order → seller, status change and seller cancellation → customer, customer cancellation → seller, store approved/suspended → owner. Rows are written in the same transaction as the change.
- **Delivery worker:** atomic claim with a lease (safe with several API processes, crash-recoverable), retries with exponential backoff, honours Telegram's `retry_after`, gives up permanently on blocked/unknown chats, expires messages older than `NOTIFICATION_MAX_AGE_SECONDS`, paced below Telegram's rate limit. Messages are rendered in the recipient's language (uz/ru) with HTML escaping of all user content.
- **Deep links:** `https://t.me/<bot>/<app>?startapp=s_<slug>|p_<id>|o_<id>` opens a store, product or order in the Mini App; sellers get a "Share" button for active stores (needs `VITE_TELEGRAM_APP_LINK`).
- `npm run bot:setup` (explicit, never automatic): commands, menu button, webhook registration, info.
- Tests against a fake Bot API server through real Telegraf: outbox atomicity (nothing queued on a failed checkout, once on idempotent replay), bot permissions, worker retries/expiry/concurrency/lease recovery, webhook secret.

Not in this phase: an in-app notification inbox (Telegram messages are the notifications for the MVP), cleanup of old notification rows, deployment.

## Phase 6 — Reviews and analytics
Reviews for completed orders (`/products/:id/reviews`); seller analytics (`/seller/analytics`: revenue, order counts, top products) via aggregation pipelines.

## Phase 7 — Production readiness
CI (lint + tests with a MongoDB service), structured logging/monitoring, production index management, backups, deployment configuration (only with explicit approval), security review.
