# API reference — implemented endpoints (Phases 1–2)

Base URL: `http://localhost:4000/api/v1`. All bodies are JSON.

## Conventions

Success: `{ "success": true, "data": { … } }`
Error: `{ "success": false, "error": { "code": "…", "message": "…", "details": [ … ]? } }`

### Authentication

Protected endpoints require the raw Telegram Mini App `initData` string (`Telegram.WebApp.initData`):

```
Authorization: tma <initData>
```

The server verifies Telegram's HMAC signature and `auth_date` freshness on every request. The user identity is taken **only** from verified `initData`.

| Code | Status | Meaning |
|---|---|---|
| `UNAUTHORIZED` | 401 | Header missing or not `tma …` |
| `INIT_DATA_MISSING` | 401 | Empty `initData` |
| `INIT_DATA_INVALID` | 401 | Malformed: no/bad hash, duplicate fields, bad `auth_date`, missing or invalid user, bot account, too long |
| `INIT_DATA_SIGNATURE_INVALID` | 401 | Signature does not match (forged/tampered, or a different bot) |
| `INIT_DATA_EXPIRED` | 401 | `auth_date` older than `TELEGRAM_AUTH_MAX_AGE_SECONDS` |
| `USER_BLOCKED` | 403 | Account blocked |

Other common errors: `VALIDATION_ERROR` (400), `INVALID_JSON` (400), `INVALID_ID` (400), `PAYLOAD_TOO_LARGE` (413), `UNSUPPORTED_MEDIA_TYPE` (415), `ROUTE_NOT_FOUND` (404), `DUPLICATE_KEY` (409), `RATE_LIMITED` (429, with `Retry-After`), `INTERNAL_ERROR` (500).

### Pagination

List endpoints accept `?page=1&limit=20` (`limit` ≤ 50) and return:

```json
{ "success": true, "data": { "stores": [ ] }, "meta": { "page": 1, "limit": 20, "total": 42, "totalPages": 3 } }
```

### Money

All amounts (`price`, `oldPrice`, `fee`, `freeFrom`) are **integers in UZS**.

### Endpoint index

| Method | Path | Auth |
|---|---|---|
| GET | `/health` | — |
| POST | `/auth/telegram` | — |
| GET | `/users/me` | user |
| GET | `/categories`, `/categories/:slug` | — |
| GET | `/stores`, `/stores/:slug` | — |
| GET | `/products`, `/products/:productId` | — |
| POST, GET | `/seller/stores` | user |
| GET, PATCH | `/seller/stores/:storeId` | owner |
| PUT | `/seller/stores/:storeId/logo` | owner |
| POST, GET | `/seller/products` | owner of the store |
| GET, PATCH | `/seller/products/:productId` | owner |
| POST | `/seller/products/:productId/images` | owner |
| DELETE | `/seller/products/:productId/images/:imageId` | owner |
| GET, POST | `/admin/categories` | admin |
| PATCH | `/admin/categories/:categoryId` | admin |
| GET | `/admin/stores` | admin |
| PATCH | `/admin/stores/:storeId/status` | admin |
| PATCH | `/admin/users/:userId/block` | admin |

---

## GET /health

Liveness/readiness check. No auth.

**200 OK** (database connected)
```json
{
  "success": true,
  "data": {
    "status": "ok",
    "version": "0.1.0",
    "uptimeSeconds": 3,
    "timestamp": "2026-12-14T15:10:55.135Z",
    "services": { "database": "connected" }
  }
}
```

**503 Service Unavailable** (database not connected)
```json
{
  "success": false,
  "data": {
    "status": "degraded",
    "version": "0.1.0",
    "uptimeSeconds": 12,
    "timestamp": "2026-12-14T15:11:00.000Z",
    "services": { "database": "disconnected" }
  }
}
```

---

## POST /auth/telegram

Verifies `initData`, creates the user on first login or refreshes their Telegram profile, and records `lastLoginAt`. Afterwards, call protected endpoints with `Authorization: tma <initData>`; this endpoint does not issue a separate token (see docs/architecture.md).

**Request**
```json
{ "initData": "query_id=AAH…&user=%7B%22id%22%3A777%2C%22first_name%22%3A%22Dilnoza%22%7D&auth_date=1765725055&hash=5f1c…" }
```
Any other body fields (e.g. `telegramId`, `role`) are ignored.

**200 OK**
```json
{
  "success": true,
  "data": {
    "user": {
      "id": "6b2006ff18595449c56619b9",
      "telegramId": 777,
      "firstName": "Dilnoza",
      "lastName": null,
      "username": "savdox_dev",
      "languageCode": "uz",
      "photoUrl": null,
      "phone": null,
      "createdAt": "2026-12-14T15:10:55.356Z",
      "updatedAt": "2026-12-14T15:10:55.356Z"
    },
    "auth": {
      "scheme": "tma",
      "authDate": "2026-12-14T15:10:55.000Z",
      "expiresAt": "2026-12-15T15:10:55.000Z"
    }
  }
}
```

**400 Bad Request** (missing `initData`)
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "location": "body", "path": "initData", "message": "initData is required" }]
  }
}
```

**401 Unauthorized** (forged)
```json
{ "success": false, "error": { "code": "INIT_DATA_SIGNATURE_INVALID", "message": "Telegram init data signature is invalid" } }
```

**401 Unauthorized** (expired)
```json
{ "success": false, "error": { "code": "INIT_DATA_EXPIRED", "message": "Telegram init data has expired" } }
```

**403 Forbidden** (blocked)
```json
{ "success": false, "error": { "code": "USER_BLOCKED", "message": "This account has been blocked" } }
```

---

## GET /users/me

Returns the authenticated user. Requires `Authorization: tma <initData>`. If a valid user has never called `/auth/telegram`, the account is created on this first request.

**200 OK**
```json
{
  "success": true,
  "data": {
    "user": {
      "id": "6b2006ff18595449c56619b9",
      "telegramId": 777,
      "firstName": "Dilnoza",
      "lastName": null,
      "username": "savdox_dev",
      "languageCode": "uz",
      "photoUrl": null,
      "phone": null,
      "createdAt": "2026-12-14T15:10:55.356Z",
      "updatedAt": "2026-12-14T15:10:55.356Z"
    },
    "permissions": { "isAdmin": false }
  }
}
```
`permissions` is informational for the UI; the server enforces every check itself.

**401 Unauthorized** (no header)
```json
{ "success": false, "error": { "code": "UNAUTHORIZED", "message": "Missing or malformed Authorization header. Expected: \"tma <initData>\"" } }
```

---

# Phase 2 — Catalog

## Categories (public)

### GET /categories
Active categories, sorted by `sortOrder`, then `name`. `?tree=true` nests subcategories under `children`.

**200 OK** (`?tree=true`)
```json
{
  "success": true,
  "data": {
    "categories": [
      {
        "id": "6b20132fcb2f0352cd17e431",
        "name": "Kiyim-kechak",
        "slug": "kiyim-kechak",
        "parentId": null,
        "icon": "👕",
        "sortOrder": 0,
        "children": [
          { "id": "6b20132fcb2f0352cd17e435", "name": "Ayollar kiyimi", "slug": "ayollar-kiyimi", "parentId": "6b20132fcb2f0352cd17e431", "icon": null, "sortOrder": 10, "children": [] }
        ]
      }
    ]
  }
}
```

### GET /categories/:slug
**200** `{ "success": true, "data": { "category": { … } } }`. **404** `CATEGORY_NOT_FOUND` (unknown or inactive).

## Stores (public)

### GET /stores
Active stores only. Query: `q` (text search), `categoryId`, `page`, `limit`.

**200 OK**
```json
{
  "success": true,
  "data": {
    "stores": [
      {
        "id": "6b201333c6efcad2833cdaed",
        "name": "Malika Moda",
        "slug": "malika-moda",
        "description": "Ayollar kiyimlari",
        "logoUrl": "http://localhost:4000/uploads/stores/6b201333c6efcad2833cdaed/3b14….png",
        "phone": "+998901234567",
        "categoryIds": ["6b20132fcb2f0352cd17e431"],
        "address": { "city": "Toshkent", "district": "Chilonzor", "street": "Bunyodkor 1" },
        "delivery": { "sellerDelivery": { "enabled": true, "fee": 15000, "freeFrom": 300000 }, "pickup": { "enabled": true } },
        "createdAt": "2026-12-14T16:02:59.660Z"
      }
    ]
  },
  "meta": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

### GET /stores/:slug
**200** `{ "data": { "store": { … } } }`. **404** `STORE_NOT_FOUND` (unknown, pending or suspended).

## Products (public)

### GET /products
Only `active` products of `active` stores.

| Query | Description |
|---|---|
| `q` | Text search in name/description (whole words) |
| `categoryId` | Category; includes its active subcategories |
| `storeSlug` | Only this store's products (empty list if the store is not active) |
| `minPrice`, `maxPrice` | Integer UZS bounds (`minPrice` ≤ `maxPrice`) |
| `inStock` | `true` → `stock > 0` |
| `sort` | `newest` (default), `price_asc`, `price_desc`, `relevance` (default when `q` is set; requires `q`) |
| `page`, `limit` | Pagination |

**200 OK**
```json
{
  "success": true,
  "data": {
    "products": [
      {
        "id": "6b2014a1c6efcad2833cdb10",
        "storeId": "6b201333c6efcad2833cdaed",
        "categoryId": "6b20132fcb2f0352cd17e435",
        "name": "Ayollar ko'ylagi",
        "description": "Paxta matodan yozgi ko‘ylak",
        "images": [{ "id": "6b2014b2c6efcad2833cdb15", "url": "http://localhost:4000/uploads/products/…/a1.png" }],
        "price": 250000,
        "oldPrice": 300000,
        "stock": 5,
        "inStock": true,
        "attributes": [{ "name": "O'lcham", "value": "M" }],
        "createdAt": "2026-12-14T16:05:00.000Z"
      }
    ]
  },
  "meta": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```
**400** `VALIDATION_ERROR` (e.g. `minPrice > maxPrice`, `limit > 50`).

### GET /products/:productId
Like a list item, plus `store: { id, name, slug, logoUrl }`. **404** `PRODUCT_NOT_FOUND` if the product is not active or its store is not active.

## Seller — stores

All `/seller/*` routes require `Authorization: tma <initData>`. Ownership is verified on the server for every request.

### POST /seller/stores
Creates a store owned by the caller with status `pending` (an admin must approve it). `ownerId`, `slug`, `status` and `logo` are ignored if sent.

**Request**
```json
{
  "name": "Malika Moda",
  "description": "Ayollar kiyimlari",
  "phone": "+998901234567",
  "categoryIds": ["6b20132fcb2f0352cd17e431"],
  "address": { "city": "Toshkent", "district": "Chilonzor", "street": "Bunyodkor 1", "landmark": "Metro yonida", "location": { "lat": 41.28, "lng": 69.2 } },
  "delivery": {
    "sellerDelivery": { "enabled": true, "fee": 15000, "freeFrom": 300000, "note": "Toshkent bo'ylab" },
    "pickup": { "enabled": true }
  }
}
```
**201 Created** `{ "data": { "store": { …public fields, "ownerId": "…", "status": "pending", "statusReason": null, "updatedAt": "…" } } }`

Errors: **400** `VALIDATION_ERROR` (e.g. both delivery options disabled), **400** `INVALID_CATEGORY` (unknown/inactive category), **409** `STORE_LIMIT_REACHED`.

### GET /seller/stores
The caller's stores (owner view, any status).

### GET /seller/stores/:storeId · PATCH /seller/stores/:storeId
PATCH accepts any subset of the create fields; `delivery` and `address` are replaced as a whole. The slug does not change when the name does.
Errors: **403** `STORE_FORBIDDEN` (not the owner), **403** `STORE_SUSPENDED` (PATCH on a suspended store), **404** `STORE_NOT_FOUND`.

### PUT /seller/stores/:storeId/logo
Body: raw image bytes, `Content-Type: image/jpeg | image/png | image/webp`, max `UPLOAD_MAX_BYTES`.

```bash
curl -X PUT "$API/seller/stores/$STORE_ID/logo" -H "Authorization: tma $INIT_DATA" \
  -H "Content-Type: image/png" --data-binary @logo.png
```
**200** `{ "data": { "store": { …, "logoUrl": "…" } } }`. The previous logo file is deleted.
Errors: **400** `IMAGE_REQUIRED`, **400** `INVALID_IMAGE` (content is not a real JPEG/PNG/WebP), **413** `PAYLOAD_TOO_LARGE`, **415** `UNSUPPORTED_MEDIA_TYPE`, **403**, **404**.

## Seller — products

### POST /seller/products
```json
{
  "storeId": "6b201333c6efcad2833cdaed",
  "categoryId": "6b20132fcb2f0352cd17e435",
  "name": "Ayollar ko'ylagi",
  "description": "Paxta matodan yozgi ko‘ylak",
  "price": 250000,
  "oldPrice": 300000,
  "stock": 5,
  "attributes": [{ "name": "O'lcham", "value": "M" }],
  "status": "draft"
}
```
`status` defaults to `draft`. `images` are ignored (use the upload endpoint).
**201** `{ "data": { "product": { …public fields, "status": "draft", "updatedAt": "…" } } }`.
Errors: **400** `INVALID_OLD_PRICE` (`oldPrice` ≤ `price`), **400** `INVALID_PRICE` (active with price 0), **400** `INVALID_CATEGORY`, **403** `STORE_FORBIDDEN` / `STORE_SUSPENDED`, **404** `STORE_NOT_FOUND`.

### GET /seller/products?storeId=…
Required `storeId` (must be the caller's store). Optional `status`, `q`, `page`, `limit`. Includes drafts and archived products.

### GET /seller/products/:productId · PATCH /seller/products/:productId
PATCH accepts any subset of `categoryId, name, description, price, oldPrice (nullable), stock, attributes, status`. `storeId` cannot be changed. `stock` is set to the given absolute value. To hide a product, set `status` to `archived` (there is no hard delete).

### POST /seller/products/:productId/images
Raw image body as for the logo. **201** with the updated product. **409** `PRODUCT_IMAGE_LIMIT` when the product already has 8 images.

### DELETE /seller/products/:productId/images/:imageId
**200** with the updated product; the file is deleted from storage. **404** `IMAGE_NOT_FOUND`.

## Admin

All `/admin/*` routes require authentication **and** the caller's Telegram id in `ADMIN_TELEGRAM_IDS`. Otherwise: **401** / **403** `ADMIN_REQUIRED`.

### GET /admin/categories · POST /admin/categories · PATCH /admin/categories/:categoryId
```json
{ "name": "Sport tovarlari", "slug": "sport-tovarlari", "parentId": null, "icon": "⚽", "sortOrder": 60, "isActive": true }
```
Only `name` is required on create (the slug is derived). Admin views include `isActive`, `createdAt` and `updatedAt`.
Errors: **409** `CATEGORY_SLUG_TAKEN`, **400** `INVALID_PARENT` (unknown parent, self-parent, third level), **404** `CATEGORY_NOT_FOUND`.

### GET /admin/stores?status=pending&q=…
Paginated owner views of all stores.

### PATCH /admin/stores/:storeId/status
```json
{ "status": "suspended", "reason": "Ko'p shikoyatlar" }
```
`reason` is required for `suspended`; activation clears it. **200** with the store.

### PATCH /admin/users/:userId/block
```json
{ "isBlocked": true }
```
**200** `{ "data": { "user": { …, "isBlocked": true } } }`. Errors: **403** `CANNOT_BLOCK_SELF`, **403** `CANNOT_BLOCK_ADMIN`, **404** `USER_NOT_FOUND`.

## Uploaded files (local driver)

`GET /uploads/<path>` serves stored images when `STORAGE_DRIVER=local`. Path traversal is rejected (403) and missing files return 404. With Cloudinary, image URLs point to Cloudinary directly.

---

## Postman

Import `docs/postman/SAVDOX-API.postman_collection.json`. Set the `baseUrl` and `initData` collection variables. Each request has test assertions.
