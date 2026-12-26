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

test('operator identifiers are not embedded in source defaults', () => {
  assert.equal(pdnOperatorConfigured({}), false);
  const config = pdnOperatorConfig({});
  assert.equal(config.name, '');
  assert.equal(config.inn, '');
  assert.equal(config.ogrn, '');
  assert.equal(config.address, '');
  assert.equal(config.contact, '');
  assert.equal(config.responsible, '');
  assert.equal(config.retention, '');
  assert.equal(config.processors, '');
  assert.equal(pdnConsentPurposes({}).length, 0);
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

test('SPK ConsentOperatorProfile defaults contain no operator identifiers and allow secure overrides', () => {
  const defaults = pdnConsentOperatorProfileDefaults({});
  assert.equal(defaults.legalName, '');
  assert.equal(defaults.inn, '');
  assert.equal(defaults.ogrn, '');
  assert.equal(defaults.address, '');
  assert.equal(defaults.contact, '');
  assert.equal(defaults.policyUrl, '/privacy');
  assert.equal(defaults.responsible, '');
  assert.equal(defaults.responsibleBasis, '');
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
