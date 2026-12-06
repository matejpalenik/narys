FROM node:26.10.0-trixie-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl python3 make g++ \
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

RUN (curl --fail --silent --show-error --location \
       https://downloads.apache.org/jena/binaries/apache-jena-6.3.0.tar.gz -o /tmp/jena.tar.gz \
     || curl --fail --silent --show-error --location \
       https://archive.apache.org/dist/jena/binaries/apache-jena-6.3.0.tar.gz -o /tmp/jena.tar.gz) \
    && echo '828ac4bc3b377eacbadd888de5558039688a28eb5357fc741c2eb833582447f53455f75857bd1c832114c9d58beb671d581bad84ea5f0f31d3aff74fe805f0ce  /tmp/jena.tar.gz' | sha512sum -c - \
    && mkdir -p /opt/jena \
    && tar -xzf /tmp/jena.tar.gz --strip-components=1 -C /opt/jena \
    && rm /tmp/jena.tar.gz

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
