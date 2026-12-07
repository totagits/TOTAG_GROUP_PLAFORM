FROM node:24-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build:staging && npm prune --omit=dev --no-audit --no-fund

FROM node:24-alpine AS runner
WORKDIR /app
LABEL totag.codex.isolation-required="1"
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
RUN apk add --no-cache curl && mkdir -p /app/run /app/isolation && chown node:node /app/run && chmod 700 /app/run
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist/public ./dist/public
COPY --from=builder --chown=node:node /app/staging ./staging
COPY --from=builder --chown=node:node /app/shared/merchandiseCheckout.ts ./shared/merchandiseCheckout.ts
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 CMD curl --fail --silent http://127.0.0.1:3000/health/ready || exit 1
CMD ["node","staging/entry.mjs"]
