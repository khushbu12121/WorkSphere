# syntax=docker/dockerfile:1.7
# Multi-stage image for the Express API and the BullMQ worker (same code, different entrypoint).
#   docker build --target api    -t worksphere-api    apps/api
#   docker build --target worker -t worksphere-worker apps/api

FROM node:25-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY tsconfig.json drizzle.config.ts ./
COPY src ./src
COPY drizzle ./drizzle
RUN npm run build

FROM node:25-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

FROM node:25-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN apk add --no-cache tini wget
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node drizzle ./drizzle
COPY --chown=node:node package.json ./
RUN mkdir -p /app/storage && chown node:node /app/storage
USER node
ENTRYPOINT ["/sbin/tini", "--"]

FROM runtime AS api
ENV SERVICE_NAME=worksphere-api PORT=4000
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 CMD wget -qO- http://127.0.0.1:4000/health || exit 1
CMD ["node", "dist/server.js"]

FROM runtime AS worker
ENV SERVICE_NAME=worksphere-worker
# The worker has no HTTP port; liveness = process alive (tini restarts are handled by the orchestrator).
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD pgrep -f "dist/jobs/worker.js" > /dev/null || exit 1
CMD ["node", "dist/jobs/worker.js"]
