# Isolated browser-verification runtime. No host env files or credentials.
FROM node:22-alpine
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
COPY packages/ /app/packages/
COPY frontend/modules/thryft-media-export/src/ /app/frontend/modules/thryft-media-export/src/
COPY frontend/modules/thryft-media-export/assets/ /app/frontend/modules/thryft-media-export/assets/
COPY frontend/src/creator/tools/effects/AIEffectRegistry.ts frontend/src/creator/tools/effects/EffectTypes.ts /app/frontend/src/creator/tools/effects/
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_DATA_MODE=live \
    NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4400 \
    NEXT_PUBLIC_MEDIA_HOSTNAMES=http://127.0.0.1:59000
RUN npm run build
USER node
EXPOSE 3101
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3101"]
