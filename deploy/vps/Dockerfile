# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3300
ENV HOSTNAME=0.0.0.0
RUN useradd --system --uid 1001 --create-home nextjs \
    && install -d -m 700 -o nextjs /var/lib/mythe2 \
    && command -v flock
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nextjs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nextjs /app/.next/static ./.next/static
USER nextjs
EXPOSE 3300
CMD ["node", "server.js"]

FROM node:22-bookworm-slim AS mcp
WORKDIR /app
ENV NODE_ENV=production
ENV MYTHE2_DATA_DIR=/var/lib/mythe2
ENV MYTHE2_MCP_HOST=0.0.0.0
ENV MYTHE2_MCP_PORT=3310
RUN useradd --system --uid 1001 --create-home nextjs \
    && install -d -m 700 -o nextjs /var/lib/mythe2 \
    && apt-get update \
    && apt-get install -y --no-install-recommends util-linux \
    && rm -rf /var/lib/apt/lists/* \
    && command -v flock
COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json tsconfig.json ./
COPY src ./src
COPY docs ./docs
USER nextjs
EXPOSE 3310
CMD ["npx", "tsx", "src/mcp/http.ts"]