# Deploying SAVDOX on Railway

One Railway service runs everything: the REST API, the Telegram bot (webhook) and the notification worker. The same service also serves the built Mini App, on one HTTPS domain. The database is MongoDB Atlas (free M0 tier), because ordering needs a **replica set**. Uploaded images are kept on a Railway volume.

```
Telegram ──► https://<your-app>.up.railway.app
               ├── /                      Mini App (apps/web, built into the image)
               ├── /api/v1/...            REST API
               ├── /api/v1/telegram/webhook  bot updates (secret header required)
               └── /uploads/...           images (Railway volume)
             └──► MongoDB Atlas (replica set)
```

Railway builds the root `Dockerfile` (configured in `railway.json`, with a health check on `/api/v1/health`). Railway's screens change over time, so menu names below may differ slightly.

> **Cost:** Railway is a paid service after its trial credit (check railway.com/pricing). MongoDB Atlas M0 is free.

## 1. Create the bot

1. In Telegram, open **@BotFather** and send `/newbot`. Choose a name and a username ending in `bot`.
2. BotFather replies with the **token**. Treat it like a password: do not send it to anyone or put it in a chat or in git. You will paste it only into Railway's Variables.

## 2. Create the database (MongoDB Atlas)

1. Sign up at mongodb.com/atlas and create a free **M0** cluster.
2. **Database Access:** add a database user with a generated password.
3. **Network Access:** allow `0.0.0.0/0`. Railway has no fixed outgoing IP on regular plans; the password protects the database.
4. **Connect → Drivers:** copy the `mongodb+srv://…` string, put the password in it, and add the database name before `?`, for example:
   `mongodb+srv://savdox:<password>@cluster0.xxxxx.mongodb.net/savdox?retryWrites=true&w=majority`

## 3. Create the Railway service

1. railway.com → **New Project → Deploy from GitHub repo** → choose `S1pmLe010/savdox` (branch `main`).
2. Open the service → **Settings → Networking → Generate Domain**. You get e.g. `https://savdox-production.up.railway.app`. This is `PUBLIC_BASE_URL`.
3. **Add a Volume** to the service, mounted at `/data` (stores uploaded images). Keep the service at **1 replica** while using a volume.

## 4. Variables

Service → **Variables** → add:

| Variable | Value |
|---|---|
| `MONGODB_URI` | the Atlas string from step 2 |
| `TELEGRAM_BOT_TOKEN` | the BotFather token |
| `PUBLIC_BASE_URL` | `https://<your-domain>.up.railway.app` (no trailing slash) |
| `TRUST_PROXY` | `true` (Railway runs a proxy in front of the app) |
| `ADMIN_TELEGRAM_IDS` | your Telegram user id (e.g. from @userinfobot); comma-separated for several |
| `BOT_MODE` | `webhook` |
| `TELEGRAM_WEBHOOK_SECRET` | 32–64 random letters/digits (a password generator or `openssl rand -hex 32`) |
| `BOT_AUTO_SETUP` | `true` (registers webhook, commands and menu button on start) |
| `NOTIFICATIONS_ENABLED` | `true` |
| `LOCAL_UPLOAD_DIR` | `/data/uploads` |
| `SEED_CATEGORIES_ON_START` | `true` (creates the default categories; harmless to leave on) |

Optional:

| Variable | Value |
|---|---|
| `VITE_TELEGRAM_APP_LINK` | `https://t.me/<bot>/<app>` after creating a Mini App with `/newapp` in BotFather. Enables store share links. Used at **build** time: redeploy after setting it. |
| `STORAGE_DRIVER` + `CLOUDINARY_*` | Use Cloudinary instead of the volume (needed to run more than one replica). |

`MINI_APP_URL` is not needed: it defaults to `PUBLIC_BASE_URL` because the same service serves the Mini App. `CORS_ORIGINS` is not needed either (same origin).

## 5. Deploy and check

1. Deploy (Railway redeploys automatically when variables change). In **Deploy Logs** you should see:
   - `MongoDB connected`
   - `Default categories ensured`
   - `Notification worker started`
   - `SAVDOX API listening`
   - `Bot auto-setup: webhook ok`, `commands ok`, `menu button ok`
2. Open `https://<your-domain>/api/v1/health`: it should return `"status":"ok"` and `"database":"connected"`.
3. In Telegram, open your bot and press **Start**. The reply has an **"🛍 Do'konni ochish"** button, and the chat's menu button opens the Mini App.
4. In the Mini App, go to **Profile → Seller** and create a store. Then, as the admin user, open **Profile → Admin panel** and approve it.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Deploy fails with `Invalid environment configuration` | A variable is missing or malformed; the log names it (values are never printed). |
| Health says `database: disconnected` | Wrong `MONGODB_URI` / password, or Atlas Network Access does not allow `0.0.0.0/0`. |
| Ordering returns `TRANSACTIONS_UNAVAILABLE` | The database is not a replica set. Atlas clusters are; Railway's MongoDB template is not. |
| `Bot auto-setup: webhook failed` | Wrong token, or `PUBLIC_BASE_URL` is not the service's https domain. |
| Bot does not answer | Check that `BOT_MODE=webhook` and the webhook was set (logs). Do not run another copy of the bot in polling mode with the same token. |
| A user gets no notifications | They have not pressed **Start** in the bot (Telegram rule); the notification is recorded as `failed` ("chat not found"). |
| Images disappear after a redeploy | No volume mounted at `/data`, or `LOCAL_UPLOAD_DIR` is not `/data/uploads`. |

## Updating

Push to `main`; Railway rebuilds and redeploys automatically. The health check must pass before traffic switches to the new version.
