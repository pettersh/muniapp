# syntax=docker/dockerfile:1

# Litestream, pinned with its checksum (research R2). Keep in step with
# apps/server/scripts/install-litestream.sh.
ARG TARGETARCH=amd64
FROM scratch AS litestream-amd64
ADD --checksum=sha256:4e1688865b0b3e064de9ca3c6b4145389c4835b05c416e584f034b9c3bf424f6 \
  https://github.com/benbjohnson/litestream/releases/download/v0.5.20/litestream-0.5.20-linux-x86_64.tar.gz \
  /litestream.tar.gz
FROM scratch AS litestream-arm64
ADD --checksum=sha256:3d6161620c67fbaa040e17a3cc829216199ecb6b0e0773d77ea93b0c75230328 \
  https://github.com/benbjohnson/litestream/releases/download/v0.5.20/litestream-0.5.20-linux-arm64.tar.gz \
  /litestream.tar.gz
FROM litestream-${TARGETARCH} AS litestream-archive

FROM node:24-slim AS litestream
COPY --from=litestream-archive /litestream.tar.gz /tmp/litestream.tar.gz
RUN tar -xzf /tmp/litestream.tar.gz -C /usr/local/bin litestream && litestream version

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

# Runtime stage: production dependencies, the server with its migrations and Litestream
# configuration template, the web app, and Litestream (research R16).
FROM node:24-slim
ENV NODE_ENV=production \
  PORT=8080 \
  DATABASE_PATH=/data/muni.db \
  WEB_DIST_PATH=/app/web \
  LITESTREAM_PATH=/usr/local/bin/litestream
COPY --from=litestream /usr/local/bin/litestream /usr/local/bin/litestream
WORKDIR /app
COPY --from=build /out ./
COPY --from=build /repo/apps/web/dist ./web
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 8080
CMD ["node", "--import", "./dist/telemetry.js", "dist/main.js"]
