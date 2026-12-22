FROM node:22-bookworm-slim

WORKDIR /app
RUN apt-get update -y \\\n && apt-get install -y --no-install-recommends openssl tesseract-ocr tesseract-ocr-rus tesseract-ocr-eng poppler-utils \\\n && tesseract --list-langs | grep -Fxq rus \\\n && tesseract --list-langs | grep -Fxq eng \\\n && command -v pdftoppm >/dev/null \\\n && command -v pdfinfo >/dev/null \\\n && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

COPY . .
RUN pnpm install --no-frozen-lockfile \
 && pnpm --filter @spk/db exec prisma generate --schema prisma/schema.prisma \
 && pnpm --filter @spk/api build

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4000
ENV API_HOST=0.0.0.0
ENV API_PORT=4000
EXPOSE 4000

# tsx is resolved from the @spk/api workspace symlink; no pnpm-version-specific path.
# node is PID 1. Production migrations are run once by deploy-dual.yml, never at container startup.
CMD ["node", "--import", "./apps/api/node_modules/tsx/dist/loader.mjs", "apps/api/src/index.ts"]
