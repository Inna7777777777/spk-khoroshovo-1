# СПК «ХОРОШОВО-1»

Цифровая платформа и сайт СПК «ХОРОШОВО-1».

**Местоположение:** Московская область, Коломенский округ, вблизи с. Чанки и с. Нижнее Хорошово.

## Возможности

- **Публичная главная** — `apps/web/src/components/PublicLanding.tsx`: открытая информация о кооперативе, инфраструктуре, смете и собраниях. Предусмотрен режим крупного и контрастного отображения.
- **Внутренний портал** — авторизация и ролевые кабинеты, реестры, обращения, собрания, чат, погода и аудио-/видеозвонки на базе LiveKit.
- **Уведомления** — предусмотрен выбор каналов MAX, ВКонтакте, Telegram и WhatsApp; серверная логика интеграций находится в `apps/api/src/services/messengers.ts`.
- **Журнал аудита** — операции `UPDATE`, `DELETE` и `TRUNCATE` для журнала блокируются на уровне PostgreSQL. Проверка неизменяемости включена в CI.

Публичная главная не должна выдавать неподтверждённые сведения за факты. Статусы инфраструктуры и финансовые показатели публикуются после подтверждения и подключения соответствующих данных.

## Структура монорепозитория

### Приложения

- `apps/web` — веб-интерфейс на React, Vite 6 и Ant Design; пакет `@spk/web`.
- `apps/api` — серверное API на TypeScript и Fastify; пакет `@spk/api`.

### Общие пакеты

- `packages/db` — Prisma Client, схема и миграции PostgreSQL; пакет `@spk/db`.
- `packages/audit` — журналирование аудита; пакет `@spk/audit`.
- `packages/auth` — общая логика аутентификации; пакет `@spk/auth`.
- `packages/config` — общая конфигурация; пакет `@spk/config`.
- `packages/contracts` — общие контракты; пакет `@spk/contracts`.
- `packages/permissions` — матрица разрешений и общие проверки; пакет `@spk/permissions`.

Рабочее пространство pnpm описано в `pnpm-workspace.yaml`, где подключены каталоги `apps/*` и `packages/*`. Задачи монорепозитория управляются через Turbo (`turbo.json`).

## Команды разработки и проверки

Требуются Node.js 22 и pnpm 9.15.0 (версия pnpm зафиксирована в корневом `package.json`).

Установка зависимостей:

```bash
pnpm install
```

Команды из корневого `package.json`:

```bash
pnpm dev
pnpm build
pnpm lint
pnpm db:format
pnpm db:validate
pnpm db:generate
```

Проверки и сборка приложений:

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

Запуск приложений в режиме разработки:

```bash
pnpm --filter @spk/api dev
pnpm --filter @spk/web dev
```

## CI

GitHub Actions запускает проверки при push в `main`, при pull request и вручную через `workflow_dispatch`.

- **`.github/workflows/ci-build-check.yml`** — получает исходный код, настраивает Node.js 22 и pnpm 9.15.0, устанавливает зависимости, генерирует Prisma Client, выполняет lint/type-check доступных workspace-пакетов, запускает тесты API командой `pnpm --filter @spk/api test` и собирает веб-интерфейс командой `pnpm --filter @spk/web build`.
- **`.github/workflows/ci-db-check.yml`** — запускает PostgreSQL 16, устанавливает зависимости, форматирует и валидирует Prisma-схему, применяет миграции командой `prisma migrate deploy` и проверяет блокировку операций `UPDATE`, `DELETE` и `TRUNCATE` для журнала аудита.

Результаты запусков доступны во вкладке **Actions** репозитория.
