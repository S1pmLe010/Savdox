# Architecture

## Overview

SAVDOX is a **modular monolith**: one deployable Node.js API process, internally split into feature modules with clear boundaries. This keeps operations simple for the MVP. Well-separated modules can later be extracted into services if ever needed.

```
Telegram client ──► Mini App (React + Vite, Phase 4) ──HTTPS──► API (Express 5) ──► MongoDB (replica set)
       │                                                          ▲
       └──────────────► Bot (Telegraf, Phase 5) ──────────────────┘  (shared services / notifications)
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
| 409 | Conflicts (duplicate slug, store limit, image limit; later: cart store conflict, stock) |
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

## Order integrity (design for Phase 3)

Order creation will run in a MongoDB transaction:

1. Read cart from DB.
2. Fetch current products.
3. Verify store and availability.
4. Compute totals server-side.
5. Decrement stock with a conditional update (`{ _id, stock: { $gte: qty } }`), so it can never go negative.
6. Insert the order with snapshots.
7. Clear the cart.

Duplicate submissions are prevented with an `Idempotency-Key` header stored with a unique index (the header is already allowed by CORS). Cancellation restores stock in the same kind of transaction and is only allowed from defined statuses.

## Operational notes

- `server.js` fails fast on invalid config or unreachable DB, and handles `SIGTERM`/`SIGINT` gracefully (stop accepting requests, close DB, force-exit after 10 s).
- Logs are single-line JSON (`utils/logger.js`); internal error details are logged, never returned.
- `GET /api/v1/health` returns 503 when MongoDB is not connected, so it can be used as a readiness probe.
