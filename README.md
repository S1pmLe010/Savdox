# SAVDOX

Telegram-based multi-vendor commerce platform: stores run digital storefronts, customers browse, order (cash, seller delivery) and track orders through a Telegram Bot and Mini App.

> **Status: Phase 5 — bot and notifications.** Implemented:
> - **Phase 1 foundation:** Express 5 API, configuration, MongoDB, error handling, validation, health check, secure Telegram Mini App authentication, users.
> - **Phase 2 catalog:** categories, stores, products, image uploads (local or Cloudinary), the admin module, rate limiting.
> - **Phase 3 cart and orders:**
>   - single-store cart enforced on the server;
>   - transactional checkout: server-side prices, atomic stock reservation, product snapshots, `Idempotency-Key` protection;
>   - order status flow for sellers, customer and seller cancellation with stock restoration.
> - **Phase 4 Mini App** (`apps/web`, React + Vite): customer flows (stores, products, search, cart, checkout, order tracking), seller flows (store setup, products and images, order processing), an admin store-moderation screen, and Uzbek/Russian UI.
>- **Phase 5 bot and notifications:** Telegraf bot (`/start`, `/orders`, `/seller`, quick seller actions on new orders), Telegram notifications for order and store events through a transactional outbox with a retrying worker, and Mini App deep links.
>
> Nothing is deployed. See [docs/roadmap.md](docs/roadmap.md).

## Repository layout

```
.
├── apps/
│   └── api/                 # Node.js + Express 5 REST API (modular monolith)
│       ├── src/
│       │   ├── config/      # env validation, MongoDB connection
│       │   ├── middlewares/ # validation, 404, central error handler
│       │   ├── modules/     # auth, users, health, categories, stores, products, media, admin, cart, orders, notifications, telegram
│       │   ├── utils/       # AppError, response envelopes, logger
│       │   ├── app.js       # Express app factory (no side effects)
│       │   └── server.js    # process entry point: config, DB, listen, shutdown
│       ├── scripts/         # dev tools (initData generator, category seed, bot setup)
│       └── tests/           # node:test unit + integration tests
│   └── web/                 # Telegram Mini App (React + Vite)
│       ├── src/
│       │   ├── lib/         # API client, Telegram WebApp helpers, formatting, order helpers
│       │   ├── i18n/        # uz / ru dictionaries and provider
│       │   ├── hooks/       # TanStack Query data hooks, Telegram back button
│       │   ├── components/  # UI kit, layout, cards, toast, image picker
│       │   └── pages/       # customer, seller/, admin/ screens
│       ├── tests/           # Vitest unit + component tests
│       └── e2e/             # Playwright end-to-end script (real API, simulated Telegram)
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
| `BOT_MODE` | no | `off` | `off`, `polling` (one process only) or `webhook` |
| `TELEGRAM_WEBHOOK_SECRET` | when `webhook` | — | 32–256 chars `A-Za-z0-9_-`; Telegram sends it in `X-Telegram-Bot-Api-Secret-Token` |
| `MINI_APP_URL` | no | — | Public **https** URL of the Mini App, used for "Open" buttons |
| `TELEGRAM_API_ROOT` | no | `https://api.telegram.org` | Change only for a self-hosted Bot API server |
| `NOTIFICATIONS_ENABLED` | no | `false` | Send queued notifications (the outbox is written either way) |
| `NOTIFICATION_POLL_INTERVAL_MS` | no | `2000` | Worker poll interval (new orders also wake it immediately) |
| `NOTIFICATION_MAX_AGE_SECONDS` | no | `86400` | Older queued notifications are marked `expired` instead of sent |
| `WEB_DIST_DIR` | no | — | Serve the built Mini App at `/` (set by the Dockerfile); `MINI_APP_URL` then defaults to an https `PUBLIC_BASE_URL` |
| `BOT_AUTO_SETUP` | no | `false` | Webhook mode: register webhook, commands and menu button on start |
| `SEED_CATEGORIES_ON_START` | no | `false` | Create missing default categories on start (idempotent) |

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
| `npm run bot:setup --workspace=@savdox/api -- <info\|commands\|menu\|webhook --url …\|delete-webhook>` | Configure the real bot (explicit; the API never changes bot settings itself) |
| `npm run dev:web` | Start the Mini App dev server on http://localhost:5173 (proxies `/api` and `/uploads` to :4000) |
| `npm run build:web` | Production build of the Mini App into `apps/web/dist` |
| `npm run test --workspace=@savdox/web` | Mini App unit and component tests (Vitest) |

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

A Postman collection is in [`docs/postman/SAVDOX-API.postman_collection.json`](docs/postman/SAVDOX-API.postman_collection.json). Set its `initData` (seller), `adminInitData` (a user listed in `ADMIN_TELEGRAM_IDS`) and `customerInitData` (a different user who places orders) variables to generator output, each with a different `--id`, then run the folders in order. The requests save the created ids automatically. With newman, pass these as environment variables (`--env-var initData=…`), because collection variables take precedence over `--global-var`. The two upload requests have an empty file field: choose an image in Postman (or set `body.file.src` in a copy of the collection for newman).

## Running the bot

The bot runs inside the API process. With a **real** bot token in `apps/api/.env`:

Development (long polling, no public URL needed):

```bash
npm run bot:setup --workspace=@savdox/api -- delete-webhook
```

```bash
npm run bot:setup --workspace=@savdox/api -- commands
```

Then set `BOT_MODE=polling`, `NOTIFICATIONS_ENABLED=true` and `MINI_APP_URL=https://…` in `apps/api/.env` and start the API. Run polling in **one** process only.

Production (webhook): set `BOT_MODE=webhook` and a generated `TELEGRAM_WEBHOOK_SECRET` (e.g. `openssl rand -hex 32`), deploy the API behind HTTPS, then register the webhook and the menu button:

```bash
npm run bot:setup --workspace=@savdox/api -- webhook --url https://<api-host>/api/v1/telegram/webhook
```

```bash
npm run bot:setup --workspace=@savdox/api -- menu
```

Users receive notifications only after pressing **Start** in the bot (a Telegram rule). The seller's "new order" message has buttons to move the order forward; cancelling (which needs a reason) is done in the Mini App.

For share links, create a Mini App in @BotFather (`/newapp`) and set `VITE_TELEGRAM_APP_LINK=https://t.me/<bot>/<app>` when building `apps/web`. Links like `…?startapp=s_<store-slug>` open that store.

## Running the Mini App

The Mini App authenticates **only** with Telegram-signed `initData` (`Authorization: tma <initData>` on every request); the API verifies it. Opened outside Telegram, it shows an "open in Telegram" screen.

For local development in a normal browser, put generator output into `apps/web/.env.local` (git-ignored). It is used **only** by the Vite dev server (`import.meta.env.DEV`) and is never part of a production build:

```bash
echo "VITE_DEV_INIT_DATA=$(npm run -s initdata --workspace=@savdox/api -- --id 200000001 --first-name Seller)" > apps/web/.env.local
```

```bash
npm run dev:web
```

`initData` expires after `TELEGRAM_AUTH_MAX_AGE_SECONDS`; regenerate it when the API starts answering 401.

Inside Telegram: build the app (`npm run build:web`), serve `apps/web/dist` over **HTTPS** and set that URL as the bot's Mini App / menu button URL in @BotFather. If the app and API are on different origins, set `VITE_API_BASE_URL` at build time and add the app's origin to the API's `CORS_ORIGINS`.

End-to-end test (needs the API on :4000 with a replica-set MongoDB, seeded categories and `RATE_LIMIT_ENABLED=false`, plus `npm run build && npm run preview` in `apps/web`):

```bash
node apps/web/e2e/mini-app.e2e.mjs /tmp/savdox-e2e-screenshots
```

It drives a seller, an admin and a customer through the full flow (store → approval → product with image → cart → checkout → order processing → completion) with real signed `initData`, and fails on any browser error.

## Deployment

Production runs as **one container** (root `Dockerfile`): API + bot (webhook) + notification worker + the built Mini App, on one HTTPS domain. Step-by-step guide for Railway with MongoDB Atlas: [docs/deploy-railway.md](docs/deploy-railway.md).

## Documentation

- [Architecture](docs/architecture.md)
- [Database design](docs/database.md)
- [API reference](docs/api.md)
- [Roadmap](docs/roadmap.md)
- [Deploying on Railway](docs/deploy-railway.md)

## Security notes

- Never commit `.env` files (they are git-ignored). Only `.env.example` files with empty or local placeholder values are tracked.
- Bot settings and the webhook are changed only by running `bot:setup` explicitly. The webhook is rejected without the secret header, and bot buttons go through the same permission checks as the API.
- The Mini App hides seller/admin controls only for convenience; every permission is enforced by the API.
- The bot token never leaves the server. Clients prove their identity only with Telegram-signed `initData`. Client-supplied user IDs, roles, prices or ownership are never trusted.
