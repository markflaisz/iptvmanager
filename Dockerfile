# syntax=docker/dockerfile:1

##############################
# Multi-arch (arm64 + amd64) build.
# Build stage: teljes eszközkészlet (TypeScript, Vite, native build)
# Runtime stage: csak a minimális produkciós dépek.
#
# Építés: docker buildx build --platform linux/amd64,linux/arm64 -t <user>/iptv-app:latest .
##############################

FROM node:20-alpine AS base
WORKDIR /app

# --- Függőségek (native modulokhoz: python3, make, g++) ---
# Itt NEM állítunk NODE_ENV=production-t, hogy az npm ci a devDependencies-t
# (tsc, vite, react) is telepítse a buildhez.
FROM base AS deps
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
ENV PUPPETEER_SKIP_DOWNLOAD=true
RUN npm ci

# --- Build (backend tsc + frontend vite) ---
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json tsconfig.base.json tsconfig.server.json tsconfig.client.json vite.config.mts index.html ./
COPY src ./src
# Produkciós függőségekre szűkítünk (react/vite stb. kikerül).
RUN npm run build && npm prune --omit=dev

# --- Runtime ---
FROM base AS runtime
ENV NODE_ENV=production
RUN apk add --no-cache tini su-exec chromium nss freetype harfbuzz ca-certificates ttf-freefont \
    && addgroup -S app \
    && adduser -S app -G app

# Entrypoint rootként indít, de leveszi a jogosultságot a /data chown-jához,
# az alkalmazás pedig nem-root userként fut (su-exec).
COPY docker/entrypoint.sh /usr/local/bin/iptv-entrypoint.sh
RUN chmod +x /usr/local/bin/iptv-entrypoint.sh

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-server ./dist-server
COPY docker/data-template ./data-template

# A /data kötet a perzisztenciára (SQLite + generált fájlok + cache).
RUN mkdir -p /data \
    && chown -R app:app /data /app

ENV PORT=9898 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    CHROMIUM_PATH=/usr/bin/chromium

EXPOSE 9898
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||9898)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/sbin/tini", "--", "/usr/local/bin/iptv-entrypoint.sh"]
CMD ["node", "dist-server/server/index.js"]
