# SAVDOX

Telegram-based multi-vendor commerce platform: stores run digital storefronts, customers browse, order (cash, seller delivery) and track orders through a Telegram Bot and Mini App.

> **Status: Phase 3 — cart and orders.** Implemented:
> - **Phase 1 foundation:** Express 5 API, configuration, MongoDB, error handling, validation, health check, secure Telegram Mini App authentication, users.
> - **Phase 2 catalog:** categories, stores, products, image uploads (local or Cloudinary), the admin module, rate limiting.
> - **Phase 3 cart and orders:**
>   - single-store cart enforced on the server;
>   - transactional checkout: server-side prices, atomic stock reservation, product snapshots, `Idempotency-Key` protection;
>   - order status flow for sellers, customer and seller cancellation with stock restoration.
>
> The bot, notifications and the Mini App frontend are **not** built yet. See [docs/roadmap.md](docs/roadmap.md).

## Repository layout

```
.
├── apps/
│   └── api/                 # Node.js + Express 5 REST API (modular monolith)
│       ├── src/
│       │   ├── config/      # env validation, MongoDB connection
│       │   ├── middlewares/ # validation, 404, central error handler
│       │   ├── modules/     # auth, users, health, categories, stores, products, media, admin, cart, orders
│       │   ├── utils/       # AppError, response envelopes, logger
│       │   ├── app.js       # Express app factory (no side effects)
│       │   └── server.js    # process entry point: config, DB, listen, shutdown
│       ├── scripts/         # dev tools (signed initData generator, category seed)
│       └── tests/           # node:test unit + integration tests
├── docs/                    # architecture, database, API, roadmap, Postman
└── docker-compose.yml       # local MongoDB replica set (dev only)
```

## Requirements

- Node.js **22.9+** (uses built-in `--env-file-if-exists`, `node --test`, `node --watch`; no dotenv/nodemon/jest)
- MongoDB **7+**, run as a **replica set** (single node is fine). Checkout and cancellation run in transactions: on a standalone server they return 503 `TRANSACTIONS_UNAVAILABLE`, and the API logs a warning at startup.
- A Telegram bot token from [@BotFather](https://t.me/BotFather)

## Setup

```bash
npm install
```

```bash
docker compose up -d mongo
```

```bash
cp apps/api/.env.example apps/api/.env
```

Then edit `apps/api/.env` and set at least `TELEGRAM_BOT_TOKEN` and `MONGODB_URI`, and set your own Telegram id in `ADMIN_TELEGRAM_IDS` to approve stores. Seed the categories once:

```bash
npm run seed:categories --workspace=@savdox/api
```

 When connecting from the host to the compose container, use:

```
MONGODB_URI=mongodb://127.0.0.1:27017/savdox?replicaSet=rs0&directConnection=true
```

## Environment variables (`apps/api/.env`)

| Variable | Required | Default | Description |
|---|---|---|---|
| `NODE_ENV` | no | `development` | `development` \| `test` \| `production` |
| `PORT` | no | `4000` | HTTP port |
| `MONGODB_URI` | **yes** | — | `mongodb://` or `mongodb+srv://` connection string |
| `MONGODB_SERVER_SELECTION_TIMEOUT_MS` | no | `10000` | Fail-fast timeout when MongoDB is unreachable |
| `TELEGRAM_BOT_TOKEN` | **yes** | — | Bot token; server-side only, used to verify Mini App `initData` |
| `TELEGRAM_AUTH_MAX_AGE_SECONDS` | no | `86400` | Max age of `initData.auth_date` before it is rejected |
| `CORS_ORIGINS` | no | *(none)* | Comma-separated origins allowed to call the API (Mini App URL) |
| `TRUST_PROXY` | no | `false` | Enable only behind a trusted reverse proxy |
| `JSON_BODY_LIMIT` | no | `100kb` | Max JSON request body size |
| `ADMIN_TELEGRAM_IDS` | no | *(none)* | Comma-separated Telegram user ids with admin rights |
| `MAX_STORES_PER_OWNER` | no | `3` | Stores one user may own |
| `STORAGE_DRIVER` | no | `local` | `local` (dev) or `cloudinary` |
| `LOCAL_UPLOAD_DIR` | no | `uploads` | Upload directory for the local driver (served at `/uploads`) |
| `PUBLIC_BASE_URL` | no | `http://localhost:4000` | Public URL used to build local image URLs |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | when `cloudinary` | — | Cloudinary credentials (server-side only) |
| `UPLOAD_MAX_BYTES` | no | `5242880` | Max size of one image |
| `RATE_LIMIT_ENABLED` | no | `true` | In-memory per-process rate limiting |

Configuration is validated at startup with Zod. Invalid or missing values stop the process with a clear message (secret values are never printed).

## Commands

Run from the repository root:

| Command | What it does |
|---|---|
| `npm run dev:api` | Start the API with auto-reload (`node --watch`) |
| `npm run start:api` | Start the API |
| `npm test` | Run all tests (MongoDB integration tests run only if `MONGODB_URI_TEST` is set) |
| `npm run lint` | ESLint |
| `npm run initdata --workspace=@savdox/api -- --id 123 --first-name Ali` | Print signed `initData` for local testing (dev only) |
| `npm run seed:categories --workspace=@savdox/api` | Create the default category tree (idempotent) |

### Running the MongoDB integration tests

```bash
cp apps/api/.env.test.example apps/api/.env.test
```

Set `MONGODB_URI_TEST` in that file. The database it names is **dropped** by the tests, and the tests refuse to run unless the database name contains `test`.

## Trying the API

```bash
curl http://localhost:4000/api/v1/health
```

Telegram authentication requires `initData` signed with your bot token. Inside the Mini App this is `Telegram.WebApp.initData`. For local testing without Telegram:

```bash
INIT_DATA=$(npm run -s initdata --workspace=@savdox/api)
```

```bash
curl -H "Authorization: tma $INIT_DATA" http://localhost:4000/api/v1/users/me
```

A Postman collection is in [`docs/postman/SAVDOX-API.postman_collection.json`](docs/postman/SAVDOX-API.postman_collection.json). Set its `initData` (seller), `adminInitData` (a user listed in `ADMIN_TELEGRAM_IDS`) and `customerInitData` (a different user who places orders) variables to generator output, each with a different `--id`, then run the folders in order. The requests save the created ids automatically. With newman, pass these as environment variables (`--env-var initData=…`), because collection variables take precedence over `--global-var`.

## Documentation

- [Architecture](docs/architecture.md)
- [Database design](docs/database.md)
- [API reference](docs/api.md)
- [Roadmap](docs/roadmap.md)

## Security notes

- Never commit `.env` files (they are git-ignored). Only `.env.example` files with empty or local placeholder values are tracked.
- The bot token never leaves the server. Clients prove their identity only with Telegram-signed `initData`. Client-supplied user IDs, roles, prices or ownership are never trusted.
