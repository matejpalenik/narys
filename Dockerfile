FROM node:26.10.0-bookworm-slim AS base
RUN npm install --global pnpm@10.32.1
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 HUSKY=0

FROM base AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml turbo.json ./
COPY eslint.typescript.config.mjs ./
COPY apps/narys/package.json apps/narys/package.json
COPY packages/ontology/package.json packages/ontology/package.json
COPY packages/projection/package.json packages/projection/package.json
COPY packages/semantic-model/package.json packages/semantic-model/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm --filter @narys/app... install --frozen-lockfile
COPY apps/narys apps/narys
COPY packages/ontology packages/ontology
COPY packages/projection packages/projection
COPY packages/semantic-model packages/semantic-model
COPY packages/ui packages/ui
COPY packages/shared packages/shared
RUN pnpm build --filter=@narys/app

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app /app
RUN install -d -o node -g node /data
USER node
EXPOSE 3000
CMD ["pnpm", "--filter", "@narys/app", "start", "--hostname", "0.0.0.0"]
