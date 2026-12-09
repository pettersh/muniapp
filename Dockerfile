# syntax=docker/dockerfile:1

# Build stage: install, then build the shared package, the web app and the server.
FROM node:24-slim AS build
ENV CI=true
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile
COPY packages/shared packages/shared
COPY apps/server apps/server
COPY apps/web apps/web
RUN pnpm --filter @muni/shared build \
  && pnpm --filter @muni/web build \
  && pnpm --filter @muni/server build \
  && pnpm --filter @muni/server deploy --prod /out

# Runtime stage: production dependencies, the server and the web app only (research R16).
FROM node:24-slim
ENV NODE_ENV=production \
  PORT=8080 \
  DATABASE_PATH=/data/muni.db \
  WEB_DIST_PATH=/app/web
WORKDIR /app
COPY --from=build /out ./
COPY --from=build /repo/apps/web/dist ./web
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 8080
CMD ["node", "dist/main.js"]
