import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPersonalData, parseBudgetRows, parseBulkFile, parseCsv, splitSections } from './bulkImport.ts';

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

test('text headings are split into landing sections', () => {
  const sections = splitSections('Инфраструктура\nОсмотр сети\n\nОбъявления\nПлановые работы');
  assert.equal(sections.infrastructure.items[0].detail, 'Осмотр сети');
  assert.equal(sections.announcements.items[0].body, 'Плановые работы');
});
test('text document receives Moscow upload timestamp and private-by-default metadata', async () => {
  const file = new File(['Ревизия\nПроверить документы'], 'revizia.txt', { type: 'text/plain' });
  const result = await parseBulkFile(file, 'CHAIRMAN');
  assert.equal(result.document.isPublic, false);
  assert.equal(result.document.showTextPreview, true);
  assert.ok(result.document.uploadedAt.endsWith('+03:00'));
  assert.equal(result.sections.revisionNotes.items[0].body, 'Проверить документы');
});
test('image-only PDF sends the scan to server OCR and uses recognized text', async () => {
  const file = new File(['%PDF-1.4\n%%EOF'], 'scan.pdf', { type: 'application/pdf' });
  let called = false;
  const result = await parseBulkFile(file, 'CHAIRMAN', async () => { called = true; return { text: 'Собрания\nПротокол № 4', pagesCount: 1, engine: 'tesseract-rus-eng' }; });
  assert.equal(called, true);
  assert.equal(result.document.extractedText, 'Собрания\nПротокол № 4');
  assert.equal(result.sections.meetings.items[0].body, 'Протокол № 4');
});


test('CSV supports quoted delimiters and empty actuals remain null', () => {
  const rows = parseCsv('Статья;План;Факт;Примечание\n"Дорога; подъезд";1200;;"Смета; уточнить"');
  const result = parseBudgetRows(rows, 'ACCOUNTANT');
  assert.equal(result.lines[0].label, 'Дорога; подъезд');
  assert.equal(result.lines[0].spentRub, null);
  assert.equal(result.lines[0].note, 'Смета; уточнить');
});

test('personal-data detector warns about 20-digit personal account numbers', () => {
  assert.ok(detectPersonalData('Счёт 40817810000001234567').some(w => w.code === 'BANK_ACCOUNT'));
});

test('JSON package imports named sections without treating the package as a public document', async () => {
  const file = new File([JSON.stringify({ sections: { infrastructure: { items: [{ id: 'i1', title: 'Освещение' }] } } })], 'sections.json', { type: 'application/json' });
  const result = await parseBulkFile(file, 'ADMIN');
  assert.equal(result.sections.infrastructure.items[0].title, 'Освещение');
  assert.equal(result.document, undefined);
});

test('empty text PDF is sent to OCR and recognized content is returned', async () => {
  const file = new File(['%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n%%EOF'], 'empty-layer.pdf', { type: 'application/pdf' });
  const result = await parseBulkFile(file, 'CHAIRMAN', async () => ({ text: 'Протокол\nРешили утвердить', pagesCount: 2, engine: 'tesseract-rus-eng' }));
  assert.equal(result.document.extractedText, 'Протокол\nРешили утвердить');
});


test('image scans use the OCR callback and become downloadable document text', async () => {
  const file = new File([new Uint8Array([0xff,0xd8,0xff,0,1])], 'protocol.jpeg', { type: 'image/jpeg' });
  let called = false;
  const result = await parseBulkFile(file, 'CHAIRMAN', async source => { called = source === file; return { text: 'Протокол\nРешение принято', pagesCount: 1, engine: 'tesseract-rus-eng' }; });
  assert.equal(called, true);
  assert.equal(result.document.extractedText, 'Протокол\nРешение принято');
});

test('OCR estimate headings map tabular rows into accountant budget sections', () => {
  const sections = splitSections('Членская смета\nДорога   1200   300\n', 'ACCOUNTANT');
  assert.equal(sections.membershipBudget.lines[0].label, 'Дорога');
  assert.equal(sections.membershipBudget.lines[0].planRub, 1200);
  assert.equal(sections.membershipBudget.lines[0].spentRub, 300);
});

test('budget import defaults to 267 plots and honors an explicit document count', () => {
  const fallback = parseBudgetRows(parseCsv('Статья;План\nДорога;1200'), 'ACCOUNTANT');
  assert.equal(fallback.ownerPlots, 267);
  const explicit = parseBudgetRows(parseCsv('Статья;План;Количество участков\nДорога;1200;251'), 'ACCOUNTANT');
  assert.equal(explicit.ownerPlots, 251);
});
