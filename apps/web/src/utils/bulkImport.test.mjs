import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPersonalData, parseBudgetRows, parseCsv } from './bulkImport.ts';

test('CSV maps estimate columns and preserves empty actuals as null', () => {
  const rows = parseCsv('Статья;План;Факт;Примечание\nДорога;1000;;Не подтверждено\nКанава;500;250;Акт');
  assert.equal(rows.length, 2);
  const accountant = parseBudgetRows(rows, 'ACCOUNTANT');
  assert.equal(accountant.lines[0].spentRub, null);
  assert.equal(accountant.lines[1].spentRub, 250);
});
test('chairman and board cannot import spentRub', () => {
  const rows = parseCsv('Статья;План;Факт\nДорога;1000;300');
  for (const role of ['CHAIRMAN', 'BOARD']) {
    const parsed = parseBudgetRows(rows, role);
    assert.equal(parsed.lines[0].spentRub, null);
    assert.ok(parsed.warnings.some(w => w.code === 'FACT_SKIPPED'));
  }
});
test('detects Russian phone, email, passport and bank-card-like values', () => {
  const warnings = detectPersonalData('Телефон +7 916 123-45-67; email test@example.ru; паспорт 4510 123456; карта 4111 1111 1111 1111');
  for (const code of ['RU_PHONE', 'EMAIL', 'PASSPORT', 'BANK_CARD']) {
    assert.ok(warnings.some(w => w.code === code), 'missing warning '+code);
  }
});
