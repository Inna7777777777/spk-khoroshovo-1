FROM node:22-bookworm-slim

WORKDIR /app
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

COPY . .
RUN pnpm install --no-frozen-lockfile \
 && pnpm --filter @spk/db exec prisma generate --schema prisma/schema.prisma \
 && pnpm --filter @spk/api build

ENV NODE_ENV=production
ENV API_HOST=0.0.0.0
ENV API_PORT=4000
EXPOSE 4000

CMD ["sh", "-c", "pnpm --filter @spk/db exec prisma migrate deploy --schema prisma/schema.prisma && node --import tsx apps/api/src/index.ts"]
