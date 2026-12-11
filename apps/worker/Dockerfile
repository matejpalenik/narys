FROM node:26.10.0-trixie-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@10.32.1
WORKDIR /app
ENV HUSKY=0

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/worker/package.json apps/worker/package.json
COPY packages/ontology/package.json packages/ontology/package.json
COPY packages/semantic-model/package.json packages/semantic-model/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm --filter @narys/worker... install --frozen-lockfile

COPY apps/worker/scripts/install-jena.sh /tmp/install-jena.sh
RUN sh /tmp/install-jena.sh /opt/jena

COPY apps/worker apps/worker
COPY packages/ontology packages/ontology
COPY packages/semantic-model packages/semantic-model
COPY packages/shared packages/shared
COPY .agents/skills/extract-semantic-model .agents/skills/extract-semantic-model

FROM node:26.10.0-trixie-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git openjdk-21-jre-headless \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node /data
COPY --from=build /opt/jena /opt/jena
COPY --from=build --chown=node:node /app /app
ENV NODE_ENV=production NARYS_MANAGED_EXTRACTION_ROOT=/app NARYS_JENA_BIN=/opt/jena/bin
WORKDIR /app/apps/worker
USER node
CMD ["node", "--import", "tsx", "src/main.ts", "--watch"]
