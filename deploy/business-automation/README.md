# СПК — каркас бизнес-автоматизации (dry-run)

Отдельный файловый контур без подключения к PostgreSQL, без изменений Prisma schema, существующих таблиц и API. Python 3.11+, только стандартная библиотека.

Все команды по умолчанию выводят preview JSON в stdout. Запись в файл возможна только с явным `--output` (права файла 0600). Нет интеграций с банком, рассылками или бухгалтерскими проводками. Суммы — Decimal с округлением до копеек. Входные данные — проверенные CSV-экспорты; примеры содержат только заголовки.

## Команды

```bash
python3 deploy/business-automation/spk_automation.py accruals --members members.csv --rates rates.csv --period 2026-12
python3 deploy/business-automation/spk_automation.py reconcile --bank statement.csv --accounts accounts.csv
python3 deploy/business-automation/spk_automation.py debts --accruals accruals.csv --payments matched-payments.csv
python3 deploy/business-automation/spk_automation.py report --accruals accruals.csv --payments matched-payments.csv
python3 deploy/business-automation/spk_automation.py decisions --decisions decisions.csv --as-of 2026-12-20
python3 deploy/business-automation/spk_automation.py reminders --items reminders.csv --as-of 2026-12-20
```

CSV headers:
- accruals: `account_id,status`; rates: `rate_id,amount,effective_from,effective_to`
- bank: `transaction_id,date,amount,payment_reference`; accounts: `account_id,payment_reference`
- accrual/payments ledger exports: `account_id,period,amount`; payments additionally `transaction_id`
- decisions: `decision_id,protocol_ref,task,responsible,due_date,status,evidence`
- reminders: `item_id,kind,description,due_date,recipient_ref,status,lead_days`

Сверка допускает только точное совпадение платёжного reference и блокирует дубли/неоднозначные справочники. Сумма сама по себе не используется для идентификации плательщика. Никакие тарифы/права/штрафы не предполагаются.

До production: утвердить ставки и даты действия по протоколам, справочник лицевых счетов, владельца процесса, правила обработки персональных данных, сверку на тестовой выписке, аудит и отдельный план утверждения/отката. Модуль не умеет проводить начисления, юридически взыскивать долги или отправлять напоминания.
