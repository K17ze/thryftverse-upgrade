FROM node:22-alpine AS builder

WORKDIR /app/backend/api

COPY backend/api/package*.json ./
RUN npm ci

COPY backend/api/tsconfig.json ./
COPY backend/api/src ./src
COPY packages/contracts /app/packages/contracts
COPY packages/domain /app/packages/domain

RUN npm run build

FROM node:22-alpine AS runtime

WORKDIR /app/backend/api

COPY backend/api/package*.json ./
RUN npm ci --omit=dev

# Keep dependency ownership unchanged so source builds do not copy every
# node_modules inode into a recursive chown layer. The runtime user can read
# dependencies, owns its work directory, and owns the application artifacts.
RUN addgroup -S -g 10001 app && adduser -S -u 10001 -G app app && chown app:app /app/backend/api

COPY --from=builder --chown=10001:10001 /app/backend/api/dist ./dist
COPY --from=builder --chown=10001:10001 /app/packages /app/packages
COPY --chown=10001:10001 backend/api/assets/creator-fonts ./assets/creator-fonts
COPY --chown=10001:10001 backend/api/assets/creator-emoji ./assets/creator-emoji

# Copy migration SQL files so the compiled migrate.js can read them at runtime.
COPY --from=builder --chown=10001:10001 /app/backend/api/src/db/migrations ./dist/db/migrations

USER app

EXPOSE 4000

# Run migrations using compiled JS (no tsx in runtime image), then start the server.
# MIGRATE_DATABASE_URL bypasses PgBouncer for DDL statements that need a direct connection.
CMD ["sh", "-c", "DATABASE_URL=${MIGRATE_DATABASE_URL:-$DATABASE_URL} node dist/db/migrate.js && node --enable-source-maps dist/index.js"]
