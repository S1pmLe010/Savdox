# SAVDOX production image: API + Telegram bot + built Mini App in one service.
# Build:  docker build -t savdox .
# Railway builds this automatically (see railway.json).

# ---- build the Mini App ----------------------------------------------------
FROM node:22-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY apps/web apps/web
# Optional, public (baked into the JS): https://t.me/<bot>/<app> for store share links.
ARG VITE_TELEGRAM_APP_LINK=
ENV VITE_TELEGRAM_APP_LINK=$VITE_TELEGRAM_APP_LINK
RUN npm run build --workspace=@savdox/web

# ---- runtime -----------------------------------------------------------------
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --workspace=@savdox/api --no-audit --no-fund && npm cache clean --force
COPY apps/api/src apps/api/src
COPY apps/api/scripts apps/api/scripts
COPY --from=web /app/apps/web/dist apps/web/dist
ENV WEB_DIST_DIR=/app/apps/web/dist
EXPOSE 4000
# Runs as root so it can write to a mounted volume (Railway volumes are root-owned).
CMD ["node", "apps/api/src/server.js"]
