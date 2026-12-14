# API reference — implemented endpoints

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

Other common errors: `VALIDATION_ERROR` (400), `INVALID_JSON` (400), `PAYLOAD_TOO_LARGE` (413), `ROUTE_NOT_FOUND` (404), `DUPLICATE_KEY` (409), `INTERNAL_ERROR` (500).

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
    }
  }
}
```

**401 Unauthorized** (no header)
```json
{ "success": false, "error": { "code": "UNAUTHORIZED", "message": "Missing or malformed Authorization header. Expected: \"tma <initData>\"" } }
```

---

## Postman

Import `docs/postman/SAVDOX-API.postman_collection.json`. Set the `baseUrl` and `initData` collection variables. Each request has test assertions.
