FROM oven/bun:1.3.14-slim AS bun
FROM node:24.24.0-bookworm-slim AS build
WORKDIR /app
COPY . .
# workerd needs a trust store,
# so export Node's bundled public roots for the slim runtime.
RUN --mount=type=bind,from=bun,source=/usr/local/bin/bun,target=/usr/local/bin/bun \
    corepack enable && pnpm install --frozen-lockfile && bun run build:catalog && \
    mkdir -p /runtime/apps /runtime/data /runtime/state && \
    mv dist node_modules packages package.json tsconfig.json /runtime/ && \
    mv apps/api /runtime/apps/ && mv data/packs data/modeler-build-limits.json /runtime/data/ && \
    node -p "require('node:tls').rootCertificates.join('\n')" > /runtime/roots.pem && \
    chmod -R a+rX /runtime && chown node:node /runtime/state

FROM node:24.24.0-bookworm-slim
WORKDIR /app
COPY --from=build /runtime/ ./
ENV SSL_CERT_FILE=/app/roots.pem
USER node
EXPOSE 8787
CMD ["node", "--import", "tsx", "apps/api/local.ts", "container"]
