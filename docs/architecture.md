# Architecture

## Overview

SAVDOX is a **modular monolith**: one deployable Node.js API process, internally split into feature modules with clear boundaries. This keeps operations simple for the MVP. Well-separated modules can later be extracted into services if ever needed.

```
Telegram client ──► Mini App (React + Vite)          ──HTTPS──► API (Express 5) ──► MongoDB (replica set)
       │                                                          ▲
       └──────────────► Bot (Telegraf, same process) ─────────────┘  (same services; notification worker)
```

## Tech stack (MVP, fixed)

| Concern | Choice |
|---|---|
| Runtime | Node.js ≥ 22.9, ES Modules (`"type": "module"`) |
| HTTP | Express 5 (native async error propagation, so no `asyncHandler` wrappers) |
| Database | MongoDB + Mongoose 9 |
| Validation | Zod 4 (env config and request input) |
| Telegram | Mini App `initData` verification (Phase 1); Telegraf bot (later phase) |
| Images | Cloudinary-compatible storage abstraction (later phase) |
| Tests | `node:test` + `supertest` (no Jest, so no ESM transpilation issues) |
| Lint | ESLint flat config |

Runtime dependencies are deliberately minimal: `express`, `mongoose`, `zod`, `helmet`, `cors`. Environment files are loaded with Node's built-in `--env-file-if-exists`, so there is no `dotenv`.

## Layering inside a module

```
routes      → wires HTTP method + path + middlewares → controller
validation  → Zod schemas for params / query / body
controller  → reads validated input, calls service, shapes the HTTP response (no business logic)
service     → business rules, authorization checks, transactions
model       → Mongoose schema, indexes, schema-level validation
repository  → only when query logic gets complex enough to be worth isolating
```

Modules expose **factory functions** (`createAuthRouter({ authService })`) instead of reading globals. `createApp(config)` builds an app from injected configuration and has no side effects (no DB connection, no `listen`). Tests therefore create isolated apps, and `server.js` is the only place that touches the process.

## Request lifecycle

1. `helmet` security headers, `cors` (allow-list from `CORS_ORIGINS`), `express.json` with a size limit.
2. Router under `/api/v1`.
3. `validate({ body, query, params })` parses input with Zod. Unknown keys are stripped. Parsed values go to `req.validated` (and `req.body`). Express 5's `req.query` is read-only, so controllers read `req.validated.query`.
4. `authenticate` (protected routes) verifies Telegram `initData` and loads `req.user` from the database.
5. Controller → service. Services throw `AppError`s.
6. `notFoundHandler`, then the central `errorHandler` maps every error to the JSON envelope.

## Response format

```json
{ "success": true, "data": { } }
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [ ] } }
```

| Status | When |
|---|---|
| 400 | Validation errors, malformed JSON, invalid IDs |
| 401 | Missing/invalid/expired Telegram authentication |
| 403 | Authenticated but not allowed (e.g. blocked user, not the store owner) |
| 404 | Missing resource or route |
| 409 | Conflicts (duplicate slug, store/image limits, cart store conflict, insufficient stock, invalid status transition) |
| 503 | Ordering without a replica set (`TRANSACTIONS_UNAVAILABLE`) |
| 415 | Upload with a non-image `Content-Type` |
| 429 | Rate limit exceeded |
| 413 | Body too large |
| 500 | Unexpected errors. The message is generic; details are only logged server-side |

## Authentication decision

**Decision: verify Telegram `initData` on every request** (`Authorization: tma <initData>`) instead of issuing our own JWT session.

- `initData` is already a server-verifiable, Telegram-signed, time-limited credential. Re-verifying it is one HMAC computation.
- No extra signing secret, token storage, refresh flow or `jsonwebtoken` dependency.
- Expiry is controlled by `TELEGRAM_AUTH_MAX_AGE_SECONDS`. The Mini App gets fresh `initData` every time it is opened.
- Trade-off: a Mini App left open longer than the max age gets 401s and must be reopened. If that becomes a UX problem, a short-lived session token can be added behind the same `authenticate` middleware without changing route code.

Verification (in `modules/auth/telegram-init-data.js`):

1. Reject empty, oversized (>8 KB) or duplicate-field input.
2. Signature: `HMAC_SHA256(HMAC_SHA256("WebAppData", botToken), data_check_string)`, compared in constant time. This is checked **before** any payload is parsed or trusted.
3. Freshness: `auth_date` must be within the max age and at most 60 s in the future (clock skew).
4. `user` must be valid JSON matching a strict schema; bot accounts are rejected.

`POST /auth/telegram` creates or refreshes the user profile. The `authenticate` middleware resolves the user read-first (no write per request) and creates the account on first sight using an upsert, which is race-safe through the unique `telegramId` index. Blocked users get 403.

## Authorization model

- **No single `role` field.** A user may be a customer, a store owner and an admin at once.
- **Store owner** = `Store.ownerId equals req.user._id`. Every seller operation loads the store (or the product's store) and checks this in the service via `getOwnedStoreOrThrow`. A missing store returns 404 and someone else's store returns 403 `STORE_FORBIDDEN`. Suspended stores are read-only for their owner (403 `STORE_SUSPENDED`).
- **Server-controlled fields:** `ownerId`, `slug`, `status`, `logo`, `images` and a product's `storeId` are never accepted from clients. Zod schemas strip them, and tests verify this.
- **Customer** access to carts/orders (Phase 3) will be scoped by `customerId === req.user._id` in every query.
- **Platform admin:** granted only by the `ADMIN_TELEGRAM_IDS` env allow-list and checked by `requireAdmin` on every `/admin` route. Admins cannot be blocked through the API, and nobody can block themselves. `/users/me` returns `permissions.isAdmin` for the UI only.
- The frontend hiding buttons is never a security control.

## Image uploads and storage

- Clients send the image as the **raw request body** with an image `Content-Type` (`image/jpeg`, `image/png`, `image/webp`), so no multipart dependency is needed. The body size is capped by `UPLOAD_MAX_BYTES`.
- The declared type is not trusted. The real type is detected from **magic bytes**, which rejects SVG, HTML and other content renamed as an image.
- Storage sits behind a two-method interface (`upload(buffer, { folder, ext, mime })` → `{ url, publicId }`, and `remove(publicId)`):
  - `local` (development): writes under `LOCAL_UPLOAD_DIR`, served read-only at `/uploads` with path-traversal protection.
  - `cloudinary` (production): signed REST uploads with no SDK; the API secret never leaves the server.
- **Consistency:**
  - If the database update fails after an upload, the new file is removed.
  - A replaced logo or deleted image is removed best-effort; failures are logged, not returned.
  - The 8-image limit is enforced with a conditional atomic `$push`, so concurrent uploads cannot exceed it.

## Rate limiting

An in-memory fixed-window limiter (`middlewares/rate-limit.js`, no dependency):

| Scope | Limit |
|---|---|
| `/auth` | 30 requests/min per IP |
| Seller and admin writes | 60 requests/min per user |
| Uploads | 20 requests/min per user |

Responses carry `RateLimit-*` headers, and over-limit requests get 429 `RATE_LIMITED` with `Retry-After`. Counters are per process. When running several instances, swap in a Redis store behind the same interface. Set `TRUST_PROXY=true` behind a reverse proxy so per-IP limits see the real client IP.

## Public catalog queries

Public product listings only include active products of active stores. The current implementation resolves active store ids first (`distinct`) and filters with `$in`, which is simple and always consistent. If the number of active stores grows into the tens of thousands, denormalise a `storeActive` flag onto products, updated when a store's status changes. Category filters include the category's active subcategories. Text search uses MongoDB text indexes with language `none`, which match whole words, not prefixes.

## Cart

- **One cart per user**, holding products of **one store**. Adding a product from another store returns **409 `CART_STORE_CONFLICT`** with both store ids. The client must resend with `replaceCart: true` to empty the cart and switch stores.
- **No prices in the cart.** `GET /cart` reads current prices, stock and statuses. Items that became unavailable stay visible but are flagged (`available: false`, `unavailableReason`), and `isCheckoutReady` is false.
- **Quantities** are capped at current stock when adding or changing them. This is a convenience check; the authoritative check happens at checkout.
- **Concurrency:** carts use Mongoose optimistic concurrency (`__v`). A concurrent read-modify-write fails with a version error and is retried, so simultaneous edits are not lost.

## Order integrity (implemented)

`POST /orders` runs entirely inside **one MongoDB transaction** (`mongoose.connection.transaction`, which retries transient errors):

1. Re-check the idempotency key, then read the cart.
2. Read the store (must be `active`, and the delivery method must be enabled) and the current products (must exist, be `active` and belong to the cart's store).
3. For every item, decrement stock with a **conditional update**: `updateOne({ _id, status: 'active', stock: { $gte: qty } }, { $inc: { stock: -qty } })`. If it matches nothing, the order fails with 409 `INSUFFICIENT_STOCK`, and everything already done in the transaction is rolled back.
4. Compute `subtotal`, `deliveryFee` (store fee unless `subtotal ≥ freeFrom`) and `total` on the server from database prices. The checkout body contains no items, prices or totals.
5. Insert the order with immutable product and store snapshots.
6. Clear the cart, inside the same transaction.

**Concurrency.** Competing checkouts for the same product cause write conflicts, and the driver retries the losing transaction. On retry, the conditional decrement sees the new stock and fails cleanly, so stock never goes negative. A test places 10 concurrent orders for 5 units: exactly 5 orders are created and stock ends at 0.

**Idempotency.**
- Clients send an `Idempotency-Key` header (8–100 characters, e.g. a UUID per checkout attempt). The key is unique per customer through a unique index.
- Repeating a request with the same key returns the original order with **200** and the `Idempotent-Replayed: true` header.
- Concurrent duplicates also resolve to the single order, whether they are rejected by the unique index or fail on the already-cleared cart.

**Replica set required.** Without transaction support, checkout and cancellation return **503 `TRANSACTIONS_UNAVAILABLE`** rather than running without rollback guarantees. Atlas and the bundled docker-compose MongoDB are replica sets.

### Order status machine

```
pending ──► confirmed ──► preparing ──► delivering ─────────► completed
   │            │             │     └─► ready_for_pickup ───► completed
   └────────────┴─────────────┴──► cancelled
```

- `delivering` applies only to `seller_delivery` orders, and `ready_for_pickup` only to `pickup` orders.
- **Sellers** may cancel up to `preparing`, and must give a reason.
- **Customers** may cancel only `pending` orders. After that they contact the store.
- `completed` sets `paymentStatus: paid`, because cash is collected on hand-over.
- **No lost or double updates:** every transition is a conditional update on the current status. Two concurrent updates cannot both apply; the loser gets 409 `ORDER_STATUS_CHANGED`.
- **Stock is restored exactly once:** cancellation changes the status and restores stock in one transaction, so concurrent cancel requests cannot restore stock twice.
- **Known limitation:** sellers set `stock` as an absolute value through `PATCH /seller/products/:id`. If a seller edits stock at the same moment a checkout reserves it, the seller's value wins. This is acceptable for the MVP; relative adjustments can be added later.

## Bot and notifications

The bot (`modules/telegram`) and the notification worker (`modules/notifications`) run **inside the API process**; there is no separate service.

```
order/store change ──(same MongoDB transaction)──► notifications (outbox, status=pending)
                                                          │  claimed atomically with a lease
                                   worker (poll + wake) ──┴──► Bot API sendMessage ──► Telegram
```

- **Why an outbox:** the HTTP request never waits for Telegram, a Telegram outage never fails an order, and a notification cannot exist for a change that was rolled back (or be lost for one that committed).
- **Delivery:** at-least-once. Each row is claimed by one worker (`findOneAndUpdate` to `sending` with `lockedUntil`); a crashed worker's lease expires and the row is retried. A crash between Telegram accepting a message and the `sent` update can rarely duplicate a message; it can never lose one.
- **Errors:** 403/400 (blocked bot, user never pressed Start, bad markup) → `failed`, no retry. 429 → retry after Telegram's `retry_after`. Network/5xx → exponential backoff (5 s, 10 s, 20 s … max 15 min, 6 attempts). Older than `NOTIFICATION_MAX_AGE_SECONDS` → `expired`.
- **Users who never started the bot** cannot receive messages (Telegram rule); their notifications end as `failed` with "chat not found". The Mini App still shows everything.
- **Bot identity:** bot updates come only from Telegram (long polling, or the webhook protected by `X-Telegram-Bot-Api-Secret-Token`, compared in constant time), so `ctx.from` is trusted there. Button presses reuse the order service, so a seller can only act on their own store's orders, through valid transitions.
- **Modes:** `BOT_MODE=off` (default) runs neither; `polling` must run in exactly one process; `webhook` works with any number of processes. The worker runs only when `NOTIFICATIONS_ENABLED=true`; otherwise rows are still queued and are sent (or expire) once it is enabled.

## Mini App (frontend)

`apps/web` is a static single-page app (React + Vite) opened by Telegram as a Mini App.

- **Auth:** no login form and no tokens stored in the browser. On start it posts `Telegram.WebApp.initData` to `/auth/telegram`, then sends `Authorization: tma <initData>` on every request. The API re-verifies the signature each time, so the frontend never asserts its own identity.
- **Data:** TanStack Query hooks in `src/hooks/queries.js` own all server state; mutations update or invalidate the affected queries. The cart is read from the server after every change, and prices are never stored on the client.
- **Checkout:** the screen shows an *estimate*; the server recalculates every amount. One `Idempotency-Key` per checkout attempt is reused on retries (so a double tap or a lost response cannot create two orders) and regenerated after a 4xx error.
- **Authorization in the UI is cosmetic:** seller buttons follow `sellerNextStatuses()` and the admin screen checks `permissions.isAdmin`, but the API enforces every rule; hidden buttons are not a security measure.
- **Routing:** `HashRouter`, so deep links work from any static host without server rewrites. Telegram's native Back button is wired to router history.
- **i18n:** flat `uz` / `ru` dictionaries with identical keys (enforced by a test); API error codes map to `error.<CODE>` messages.
- **Theme:** CSS custom properties from Telegram (`--tg-theme-*`) with light fallbacks, so light and dark Telegram themes both work.

## Operational notes

- `server.js` fails fast on invalid config or unreachable DB, and handles `SIGTERM`/`SIGINT` gracefully (stop accepting requests, close DB, force-exit after 10 s).
- Logs are single-line JSON (`utils/logger.js`); internal error details are logged, never returned.
- `GET /api/v1/health` returns 503 when MongoDB is not connected, so it can be used as a readiness probe.
