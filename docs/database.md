# Database design

MongoDB via Mongoose. **Implemented in Phase 1: `users` only.** The other collections are designed here and will be implemented in their phases.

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

## Planned collections

### categories
`name`, `slug` (unique), `parentId` (→ categories, null for root), `icon`, `isActive`, `sortOrder`. Indexes: `{ slug: 1 }` unique, `{ parentId: 1, isActive: 1 }`.

### stores
`ownerId` (→ users), `name`, `slug` (unique), `description`, `logo` ({ url, publicId }), `phone`, `categoryIds[]`, `address` ({ city, district, street, landmark, location? }), `delivery` ({ sellerDelivery: { enabled, fee, freeFrom?, areas? }, pickup: { enabled } }), `status`: `pending | active | suspended`, timestamps.
Indexes: `{ slug: 1 }` unique, `{ ownerId: 1 }`, `{ status: 1, categoryIds: 1 }`, text index on `name`/`description`.

### products
`storeId`, `categoryId`, `name`, `description`, `images[]` ({ url, publicId }), `price` (integer, smallest currency unit, UZS), `oldPrice`, `stock` (integer ≥ 0), `attributes` (key/value list), `status`: `active | draft | archived`, timestamps.
Indexes: `{ storeId: 1, status: 1 }`, `{ categoryId: 1, status: 1, price: 1 }`, text index on `name`/`description`.
Money is stored as integers to avoid floating-point errors.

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
