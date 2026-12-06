FROM node:26-bookworm-slim AS base
RUN npm install --global pnpm@12.24.0
WORKDIR /app

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm build

FROM base AS runtime
ENV NODE_ENV=production DATABASE_URL=/data/fridgedoor.db
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY packages/carousel/package.json packages/carousel/package.json
COPY packages/dnd/package.json packages/dnd/package.json
COPY apps/server/ apps/server/
COPY packages/calendar/ packages/calendar/
COPY packages/domain/ packages/domain/
COPY --from=build /app/apps/web/dist apps/web/dist
RUN pnpm install --prod --frozen-lockfile --filter @fridgedoor/server... \
    && mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
VOLUME ["/data"]
CMD ["node", "apps/server/src/node/main.ts"]
