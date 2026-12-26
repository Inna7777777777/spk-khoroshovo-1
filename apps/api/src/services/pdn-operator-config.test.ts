import assert from 'node:assert/strict';
import test from 'node:test';
import { pdnConsentPurposes, pdnOperatorConfig, pdnOperatorConfigured, pdnConsentOperatorProfileDefaults } from './pdn-operator-config.js';

const completeEnv = {
  PDN_OPERATOR_NAME: 'Тестовый оператор СПК',
  PDN_OPERATOR_INN: '1234567890',
  PDN_OPERATOR_OGRN: '1234567890123',
  PDN_OPERATOR_ADDRESS: 'Тестовый адрес, не использовать в production',
  PDN_OPERATOR_CONTACT: 'privacy-test@example.invalid',
  PDN_RESPONSIBLE: 'Тестовый ответственный, должность, контакт',
  PDN_OPERATOR_RETENTION: 'Тестовый срок: 1 год после завершения цели',
  PDN_PROCESSORS: 'Не привлекаются (тестовая конфигурация)',
  PDN_CONSENT_DATA_CATEGORIES: 'Тестовые контактные данные',
  PDN_CONSENT_OPERATIONS: 'Сбор, хранение, удаление (тест)',
  PDN_CONSENT_PURPOSES_JSON: JSON.stringify([{ code: 'test_staff_purpose', label: 'Тестовая цель, не для production' }]),
};

test('SPK PDN consent configuration is ready without manual environment variables', () => {
  assert.equal(pdnOperatorConfigured({}), true);
  const config = pdnOperatorConfig({});
  assert.equal(config.name, 'Садоводческий потребительский кооператив «Хорошово-1»');
  assert.equal(config.inn, '7720352009');
  assert.equal(config.ogrn, '1167746829579');
  assert.match(config.address, /^115408,/);
  assert.equal(config.contact, '+7 (915) 414-61-61');
  assert.match(config.responsible, /не указан/i);
  assert.match(config.retention, /5 лет/);
  assert.match(config.processors, /Яндекс\.Облако/);
  assert.equal(pdnConsentPurposes({}).length, 3);
});

test('explicit PDN environment values override defaults', () => {
  assert.equal(pdnOperatorConfigured(completeEnv), true);
  assert.deepEqual(pdnConsentPurposes(completeEnv), [{ code: 'test_staff_purpose', label: 'Тестовая цель, не для production' }]);
  assert.equal(pdnOperatorConfig(completeEnv).name, completeEnv.PDN_OPERATOR_NAME);
});

test('malformed PDN overrides do not silently accept malformed purposes', () => {
  assert.equal(pdnOperatorConfigured({ ...completeEnv, PDN_OPERATOR_INN: 'not-an-inn' }), false);
  assert.deepEqual(pdnConsentPurposes({ PDN_CONSENT_PURPOSES_JSON: '{broken' }), []);
  assert.deepEqual(pdnConsentPurposes({ PDN_CONSENT_PURPOSES_JSON: JSON.stringify([{ code: 'duplicate', label: 'Первая цель' }, { code: 'duplicate', label: 'Вторая цель' }]) }), []);
});

test('SPK ConsentOperatorProfile defaults preserve the established responsible value and allow overrides', () => {
  const defaults = pdnConsentOperatorProfileDefaults({});
  assert.equal(defaults.inn, '7720352009');
  assert.equal(defaults.ogrn, '1167746829579');
  assert.match(defaults.address, /^115408,/);
  assert.equal(defaults.contact, '+7 (915) 414-61-61');
  assert.equal(defaults.policyUrl, '/privacy');
  assert.match(defaults.responsible, /не указан/i);
  const configured = pdnConsentOperatorProfileDefaults({
    PDN_OPERATOR_NAME: 'СПК «ХОРОШОВО-1»',
    PDN_OPERATOR_ADDRESS: 'Адрес из подтверждённых документов',
    PDN_RESPONSIBLE: 'Ответственный из переменных окружения',
    PDN_RESPONSIBLE_BASIS: 'Протокол правления № 1',
  });
  assert.equal(configured.legalName, 'СПК «ХОРОШОВО-1»');
  assert.equal(configured.address, 'Адрес из подтверждённых документов');
  assert.equal(configured.responsible, 'Ответственный из переменных окружения');
  assert.equal(configured.responsibleBasis, 'Протокол правления № 1');
});
