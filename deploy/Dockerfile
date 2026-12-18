# Build from repository root: docker build -f deploy/Dockerfile -t spk-api .
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm db:generate \
 && pnpm --filter @spk/api build
EXPOSE 4000
ENV HOST=0.0.0.0 PORT=4000
CMD ["node", "--import", "tsx", "apps/api/src/index.ts"]
