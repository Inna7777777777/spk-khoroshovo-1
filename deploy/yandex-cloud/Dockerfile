FROM node:22-bookworm-slim

WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

COPY . .
RUN pnpm install --no-frozen-lockfile \
 && pnpm --filter @spk/db exec prisma generate --schema prisma/schema.prisma \
 && pnpm --filter @spk/api build

ENV NODE_ENV=production
ENV API_HOST=0.0.0.0
ENV PORT=8080
ENV API_PORT=8080
EXPOSE 8080

CMD ["node", "--import", "tsx", "apps/api/src/index.ts"]
