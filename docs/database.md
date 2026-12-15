# Database design

MongoDB via Mongoose. **Implemented:** `users` (Phase 1), `categories`, `stores`, `products` (Phase 2), `carts`, `orders` (Phase 3). The remaining collections are designed here and will be implemented in their phases.

## Replica set requirement

Multi-document transactions (needed for order creation and cancellation with stock changes) work only on a **replica set** or sharded cluster.

- Local: `docker compose up -d mongo` starts a single-node replica set `rs0`. Connect from the host with `?replicaSet=rs0&directConnection=true`.
- Production: MongoDB Atlas (any tier is a replica set) or a self-managed replica set.
- On startup the API checks this (`supportsTransactions()`) and logs a warning if transactions are unavailable.

## Indexes

`autoIndex` is enabled in development/test and disabled in production. Create production indexes deliberately (e.g. `Model.syncIndexes()` in a release step) so index builds don't run unexpectedly on boot.

## users (implemented)

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `telegramId` | Number | required, **unique**, immutable, positive safe integer. Comes only from verified `initData` |
| `firstName` | String | required, ≤256 |
| `lastName` | String | optional |
| `username` | String | optional, ≤64; sparse index |
| `languageCode` | String | from Telegram (`uz`, `ru`, …), for future localisation |
| `photoUrl` | String | from Telegram, optional |
| `phone` | String | optional; `^\+?[0-9]{7,15}$`. Never taken from login data; collected explicitly later |
| `isBlocked` | Boolean | default `false`; blocked users get 403 |
| `lastLoginAt` | Date | set on `POST /auth/telegram` |
| `createdAt`, `updatedAt` | Date | timestamps |

There is intentionally no `role` field. Store ownership is derived from `stores.ownerId`; admin rights will be an explicit server-side grant.

## categories (implemented)

| Field | Type | Notes |
|---|---|---|
| `name` | String | required, 2–100 |
| `slug` | String | required, **unique**; derived from the name (Uzbek/Russian transliteration) unless given |
| `parentId` | ObjectId → categories | `null` for root. **Two levels only** (root → subcategory) |
| `icon` | String | emoji or URL, optional |
| `isActive` | Boolean | default `true`. Inactive categories (and children of inactive roots) are hidden publicly and cannot be assigned to new stores/products |
| `sortOrder` | Number | display order |
| timestamps | | |

Indexes: `{ slug: 1 }` unique, `{ parentId: 1, isActive: 1, sortOrder: 1 }`. Default tree: `npm run seed:categories`.

## stores (implemented)

| Field | Type | Notes |
|---|---|---|
| `ownerId` | ObjectId → users | required, immutable; **always the authenticated user**, never client input |
| `name` | String | 2–80 |
| `slug` | String | **unique**, generated from the name at creation (random suffix on collision), stable afterwards |
| `description` | String | ≤2000 |
| `logo` | `{ url, publicId }` \| null | set only via the upload endpoint |
| `phone` | String | `^\+?[0-9]{7,15}$` |
| `categoryIds` | ObjectId[] → categories | 1–5 active categories |
| `address` | `{ city, district?, street?, landmark?, location?: { lat, lng } }` | |
| `delivery` | `{ sellerDelivery: { enabled, fee, freeFrom?, note? }, pickup: { enabled } }` | at least one option enabled; amounts in UZS (integers) |
| `status` | `pending \| active \| suspended` | new stores are `pending`; only admins change status |
| `statusReason` | String | required when suspending; cleared on activation |
| timestamps | | |

Indexes: `{ slug: 1 }` unique, `{ ownerId: 1, createdAt: -1 }`, `{ status: 1, categoryIds: 1, createdAt: -1 }`, text index on `name` (weight 5) and `description` (language `none`, so Uzbek text is not stemmed as English).

Rules: only `active` stores are public. Suspended stores are read-only for their owner. The per-owner limit (`MAX_STORES_PER_OWNER`) is checked before insert. Two simultaneous creations by the same owner could exceed it by one; this is acceptable for the MVP.

## products (implemented)

| Field | Type | Notes |
|---|---|---|
| `storeId` | ObjectId → stores | required, immutable |
| `categoryId` | ObjectId → categories | active category |
| `name` | String | 2–200 |
| `description` | String | ≤5000 |
| `images` | `[{ _id, url, publicId }]` | ≤8; managed only via upload/delete endpoints |
| `price` | Integer | UZS, ≥0; must be >0 for `active` products |
| `oldPrice` | Integer \| null | must be greater than `price` (shown as a discount) |
| `stock` | Integer | ≥0; Phase 3 decrements it atomically inside order transactions |
| `attributes` | `[{ name, value }]` | ≤30 (size, colour, brand, …) |
| `status` | `draft \| active \| archived` | default `draft`. There is no hard delete: orders will reference products |
| timestamps | | |

Indexes: `{ storeId: 1, status: 1, createdAt: -1 }`, `{ status: 1, categoryId: 1, price: 1 }`, `{ status: 1, createdAt: -1 }`, text index on `name` (weight 5) / `description` (language `none`).

Public visibility = `status: active` **and** the store is `active`. Money is stored as integers to avoid floating-point errors.

## notifications (implemented — transactional outbox)

One row per Telegram message to send. Rows are inserted **in the same transaction** as the change they announce, so a notification exists if and only if that change committed.

| Field | Notes |
|---|---|
| `type` | `order_created` (→ seller), `order_status` (→ customer), `order_cancelled_by_customer` (→ seller), `store_status` (→ store owner) |
| `userId`, `chatId` | Recipient; `chatId` is the Telegram user id (private chat) |
| `payload` | Snapshot needed to render the message (order number, items, totals, reason…); rendered at send time in the recipient's language |
| `dedupeKey` | Unique, e.g. `order_status:<orderId>:<status>`, so one event is never queued twice |
| `status` | `pending` → `sending` → `sent` / `failed` / `expired` |
| `attempts`, `nextAttemptAt`, `lockedUntil`, `lastError` | Retry and lease bookkeeping for the worker |
| `sentAt`, `telegramMessageId` | Set on delivery |

Indexes: `{ dedupeKey: 1 }` unique; `{ status: 1, nextAttemptAt: 1 }` (worker queue); `{ userId: 1, createdAt: -1 }`.

Store moderation notifications are written right after the status update (not in a transaction: moderation does not require a replica set); a failure there is logged and never fails the admin request.

Old rows are not deleted yet. A TTL cleanup of `sent`/`failed`/`expired` rows is a Phase 7 item.

## Planned collections

## carts (implemented)

| Field | Type | Notes |
|---|---|---|
| `userId` | ObjectId → users | **unique** (one cart per user), immutable |
| `storeId` | ObjectId → stores \| null | the single store of all items; `null` when empty |
| `items` | `[{ productId, quantity }]` | ≤50 products, quantity 1–999 |
| `__v` | Number | version for optimistic concurrency (concurrent edits retry instead of overwriting) |
| timestamps | | |

Prices are **never** stored in the cart. They are read from products when the cart is shown and again at checkout.

## orders (implemented)

| Field | Type | Notes |
|---|---|---|
| `orderNumber` | String | **unique**, e.g. `SVD-261214-7KQ2MX` |
| `customerId` | ObjectId → users | immutable |
| `storeId` + `store` | ObjectId + `{ name, slug, phone }` snapshot | |
| `items` | `[{ productId, name, imageUrl, unitPrice, quantity, lineTotal }]` | **immutable snapshots** taken at checkout |
| `contact` | `{ name, phone }` | from the user profile / checkout body |
| `deliveryMethod` | `seller_delivery \| pickup` | must be enabled by the store |
| `deliveryAddress` | `{ city, district?, street, landmark?, location? }` \| null | required for seller delivery |
| `subtotal`, `deliveryFee`, `total` | Integer (UZS) | computed on the server, immutable |
| `paymentMethod` | `cash` | |
| `paymentStatus` | `unpaid \| paid` | becomes `paid` when the order is completed |
| `status` | `pending \| confirmed \| preparing \| delivering \| ready_for_pickup \| completed \| cancelled` | see docs/architecture.md |
| `statusHistory` | `[{ status, at, by: customer\|seller\|system, note? }]` | audit trail |
| `customerNote`, `cancelReason` | String | ≤500 |
| `idempotencyKey` | String | from the `Idempotency-Key` header |
| timestamps | | |

Indexes:
- `{ orderNumber: 1 }` unique;
- `{ customerId: 1, idempotencyKey: 1 }` unique (duplicate-submission protection);
- `{ customerId: 1, createdAt: -1 }`;
- `{ storeId: 1, status: 1, createdAt: -1 }`.

### reviews
`customerId`, `storeId`, `productId`, `orderId`, `rating` (1–5), `comment`, `createdAt`. Only for completed orders. Unique `{ orderId: 1, productId: 1 }`; index `{ productId: 1, createdAt: -1 }`, `{ storeId: 1 }`.
