# СПК «ХОРОШОВО-1»

Цифровая платформа и сайт СПК «ХОРОШОВО-1».

**Местоположение:** Московская область, Коломенский округ, вблизи с. Чанки и с. Нижнее Хорошово.

## Возможности

- **Публичная главная** — `apps/web/src/components/PublicLanding.tsx`: открытая информация о кооперативе, инфраструктуре, смете и собраниях. Поддерживается режим повышенной контрастности и увеличенного отображения.
- **Внутренний портал** — авторизация и ролевые кабинеты, реестры, обращения, собрания, чат, погода и аудио-/видеозвонки на базе LiveKit.
- **Рассылка повесток и уведомлений** — интеграции с `max`, `vk`, `telegram` и `whatsapp`; серверная логика находится в `apps/api/src/services/messengers.ts`.
- **Журнал аудита** — записи защищены на уровне PostgreSQL: триггеры запрещают `UPDATE`, `DELETE` и `TRUNCATE`. Проверка неизменяемости включена в CI.

Публичная главная не должна выдавать неподтверждённые сведения за фактические: статусы инфраструктуры и финансовые показатели публикуются после подтверждения и подключения соответствующих данных.

## Структура монорепозитория

### Приложения

- `apps/web` — фронтенд на React, Vite 6 и Ant Design; пакет `@spk/web`.
- `apps/api` — серверное API на TypeScript и Fastify; пакет `@spk/api`.

### Общие пакеты

- `packages/db` — Prisma Client, схема и миграции PostgreSQL; пакет `@spk/db`.
- `packages/audit` — журналирование аудита; пакет `@spk/audit`.
- `packages/auth` — общая логика аутентификации; пакет `@spk/auth`.
- `packages/config` — общая конфигурация; пакет `@spk/config`.
- `packages/contracts` — общие контракты; пакет `@spk/contracts`.
- `packages/permissions` — матрица разрешений и общие проверки; пакет `@spk/permissions`.

Рабочее пространство pnpm описано в `pnpm-workspace.yaml`; задачи монорепозитория управляются через Turbo (`turbo.json`).

## Команды разработки и проверки

Требуются Node.js 22 и pnpm 9.15.0 (версия pnpm зафиксирована в корневом `package.json`).

Установка зависимостей:

```bash
pnpm install
```

Команды корневого `package.json`:

```bash
pnpm dev
pnpm build
pnpm lint
pnpm db:format
pnpm db:validate
pnpm db:generate
```

Проверки и сборка отдельных приложений:

```bash
pnpm --filter @spk/api test
pnpm --filter @spk/api build
pnpm --filter @spk/web build
```

Команды пакета базы данных:

```bash
pnpm --filter @spk/db lint
pnpm --filter @spk/db seed
```

Для локальной разработки приложений также доступны:

```bash
pnpm --filter @spk/api dev
pnpm --filter @spk/web dev
```

## CI

GitHub Actions запускает проверки при push в `main`, при pull request и вручную через `workflow_dispatch`.

- **`.github/workflows/ci-build-check.yml`** — устанавливает зависимости, генерирует Prisma Client, выполняет TypeScript/lint-проверки пакетов, запускает тесты API командой `pnpm --filter @spk/api test` и собирает веб-фронтенд командой `pnpm --filter @spk/web build`.
- **`.github/workflows/ci-db-check.yml`** — поднимает PostgreSQL 16, форматирует и валидирует Prisma-схему, применяет миграции и проверяет, что для журнала аудита отклоняются операции `UPDATE`, `DELETE` и `TRUNCATE`.

Результаты конкретных запусков доступны во вкладке **Actions** репозитория.
