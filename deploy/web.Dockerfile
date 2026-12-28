FROM node:22-bookworm-slim AS build

WORKDIR /app
RUN apt-get update -y && apt-get install -y --no-install-recommends webp imagemagick librsvg2-bin \
 && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

# Серверная сборка по умолчанию; для автономной сборки передавайте ARG static.
ARG VITE_BASE_PATH=/
ARG VITE_USE_API=true
ARG VITE_DATA_SOURCE=api
ARG VITE_API_URL=/api
ARG PUBLIC_ORIGIN=
ARG VITE_ALLOW_INDEX=false
ARG PUBLIC_SITE_URL=http://localhost:3000
ARG SEO_INDEXING=false
ENV VITE_BASE_PATH=${VITE_BASE_PATH}
ENV VITE_USE_API=${VITE_USE_API}
ENV VITE_DATA_SOURCE=${VITE_DATA_SOURCE}
ENV VITE_API_URL=${VITE_API_URL}
ENV PUBLIC_ORIGIN=${PUBLIC_ORIGIN}
ENV VITE_ALLOW_INDEX=${VITE_ALLOW_INDEX}
ENV PUBLIC_SITE_URL=${PUBLIC_SITE_URL}
ENV SEO_INDEXING=${SEO_INDEXING}

COPY . .
RUN bash scripts/generate-public-webp.sh \
 && bash apps/web/scripts/generate-brand-icons.sh \
 && pnpm install --frozen-lockfile \
 && pnpm --filter @spk/web build

FROM nginx:1.27-alpine
# Fail the image build if the BusyBox wget applet used by the Compose healthcheck is absent.
RUN command -v wget >/dev/null 2>&1
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
