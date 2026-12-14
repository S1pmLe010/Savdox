# Database design

MongoDB via Mongoose. **Implemented:** `users` (Phase 1), `categories`, `stores`, `products` (Phase 2). The remaining collections are designed here and will be implemented in their phases.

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

## Planned collections

### carts
`userId` (**unique**, one cart per user), `storeId`, `items[]` ({ productId, quantity ≥ 1 }), `updatedAt`.
The single-store rule is enforced in the cart service: adding a product whose `storeId` differs from `cart.storeId` returns **409 `CART_STORE_CONFLICT`** unless the client explicitly asks to replace the cart. Prices are never stored in the cart; they are read from products at checkout.

### orders
`orderNumber` (unique, human-friendly), `customerId`, `storeId`, `items[]` ({ productId, name, image, unitPrice, quantity, lineTotal } as **snapshots**), `deliveryAddress`, `deliveryMethod`: `seller_delivery | pickup`, `deliveryFee`, `subtotal`, `total`, `paymentMethod`: `cash`, `paymentStatus`: `unpaid | paid`, `status` (`pending → confirmed → preparing → delivering/ready_for_pickup → completed`, or `cancelled`), `statusHistory[]`, `customerNote`, `idempotencyKey`, timestamps.
Indexes: `{ orderNumber: 1 }` unique, `{ customerId: 1, createdAt: -1 }`, `{ storeId: 1, status: 1, createdAt: -1 }`, `{ customerId: 1, idempotencyKey: 1 }` unique (partial, when key present).

### notifications
`userId`, `type`, `title`, `message`, `data`, `isRead`, `createdAt`. Index: `{ userId: 1, isRead: 1, createdAt: -1 }`.

### reviews
`customerId`, `storeId`, `productId`, `orderId`, `rating` (1–5), `comment`, `createdAt`. Only for completed orders. Unique `{ orderId: 1, productId: 1 }`; index `{ productId: 1, createdAt: -1 }`, `{ storeId: 1 }`.
