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
| 409 | Conflicts (duplicate keys; later: cart store conflict, stock conflicts) |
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

## Authorization model (planned, partly in place)

- **No single `role` field.** A user may be a customer and a store owner at once.
- **Store owner** = `Store.ownerId === req.user._id`, checked in services for every seller operation (Phase 2).
- **Customer** access to carts/orders is scoped by `customerId === req.user._id` in every query.
- **Platform admin**: an explicit grant on the server side, never derivable from client input. The simplest safe option is an `ADMIN_TELEGRAM_IDS` env allow-list checked by a `requireAdmin` middleware; it will be introduced together with the admin module.
- The frontend hiding buttons is never a security control.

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
